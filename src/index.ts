export interface Env {
    DB: D1Database;
    ASSETS: Fetcher;
    SITES: string;
    ADMIN_TOKEN: string;
    TELEGRAM_BOT_TOKEN?: string;
    TELEGRAM_CHAT_ID?: string;
    TELEGRAM_WEBHOOK_SECRET?: string;
    TELEGRAM_AGENT_IDS?: string;
}
type Site = {
    id: string;
    name: string;
    origins: string[];
};
type Session = {
    id: string;
    token_hash: string;
    site_id: string;
    origin: string;
    name: string;
    email: string;
    page_url: string;
    status: string;
    created_at: number;
    updated_at: number;
};
class HttpError extends Error {
    constructor(public status: number, message: string) { super(message); }
}
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
export const sites = (env: Env): Site[] => JSON.parse(env.SITES || '[]');
export async function hash(value: string) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))).map(x => x.toString(16).padStart(2, '0')).join(''); }
async function equal(a: string, b: string) { return !!a && !!b && (await hash(a)) === (await hash(b)); }
const bearer = (r: Request) => r.headers.get('Authorization')?.replace(/^Bearer /, '') || '';
export function text(value: unknown, label: string, max: number, optional = false) { if (optional && (value === undefined || value === ''))
    return ''; if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    throw new HttpError(400, `${label} must be 1–${max} characters.`); return value.trim(); }
async function body(r: Request, maximum = 16384) { if (!r.headers.get('content-type')?.includes('application/json'))
    throw new HttpError(415, 'Use application/json.'); const reader = r.body?.getReader(); if (!reader)
    throw new HttpError(400, 'Missing request body.'); let size = 0; const parts: Uint8Array[] = []; while (true) {
    const { done, value } = await reader.read();
    if (done)
        break;
    size += value.length;
    if (size > maximum) {
        await reader.cancel();
        throw new HttpError(413, 'Request too large.');
    }
    parts.push(value);
} const bytes = new Uint8Array(size); let offset = 0; for (const p of parts) {
    bytes.set(p, offset);
    offset += p.length;
} try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new Error();
    return parsed;
}
catch {
    throw new HttpError(400, 'Invalid JSON.');
} }
async function rate(env: Env, key: string, limit: number, seconds: number) { const bucket = Math.floor(Date.now() / 1000 / seconds); const row = await env.DB.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(`${key}:${bucket}`, (bucket + 1) * seconds).first<{
    count: number;
}>(); if (row!.count > limit)
    throw new HttpError(429, 'Too many requests. Please try again shortly.'); }
function publicSession(s: Session) { const { token_hash, origin, ...safe } = s; return safe; }
export async function telegram(env: Env, method: string, data: unknown): Promise<any> {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), signal: AbortSignal.timeout(10000)
    });
    const result = await response.json() as { ok: boolean; result: unknown };
    if (!response.ok || !result.ok) throw new Error('Telegram delivery failed');
    return result.result;
}
function conversationButtons(id: string) {
    return { inline_keyboard: [
        [{ text: 'Connect / Switch to this chat', callback_data: `connect:${id}` }],
        [{ text: 'Open', callback_data: `open:${id}` }, { text: 'Pending', callback_data: `pending:${id}` }, { text: 'Resolve', callback_data: `resolve:${id}` }],
        [{ text: 'Switch conversation', callback_data: 'chats' }, { text: 'Disconnect', callback_data: 'stop' }]
    ] };
}
export async function flushOutbox(env: Env) {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID)
        return;
    const rows = await env.DB.prepare(`SELECT o.message_id,m.body,s.id,s.name,s.site_id FROM telegram_outbox o JOIN messages m ON m.id=o.message_id JOIN sessions s ON s.id=m.session_id WHERE o.state='pending' AND o.lease_until<? ORDER BY m.created_at LIMIT 20`).bind(Date.now()).all<{
        message_id: string;
        body: string;
        id: string;
        name: string;
        site_id: string;
    }>();
    for (const row of rows.results) {
        const lock = await env.DB.prepare("UPDATE telegram_outbox SET lease_until=?,attempts=attempts+1 WHERE message_id=? AND state='pending' AND lease_until<?").bind(Date.now() + 60000, row.message_id, Date.now()).run();
        if (!lock.meta.changes)
            continue;
        try {
            const sent = await telegram(env, 'sendMessage', { chat_id: env.TELEGRAM_CHAT_ID, text: `${row.name} • ${row.site_id}\nConversation ${row.id.slice(0, 8)}\n\n${row.body}\n\nConnect using the button, wait for Connected confirmation, then send messages or files normally. Explicit replies also work.`, reply_markup: conversationButtons(row.id) });
            await env.DB.batch([env.DB.prepare('INSERT OR IGNORE INTO telegram_routes(telegram_message_id,session_id) VALUES(?,?)').bind(sent.message_id, row.id), env.DB.prepare("UPDATE telegram_outbox SET state='sent',lease_until=0 WHERE message_id=?").bind(row.message_id)]);
        }
        catch {
            console.error('Telegram outbox delivery failed', row.message_id);
        }
    }
}
const MAX_ATTACHMENT = 10 * 1024 * 1024;
const ACTIVE_TTL = 12 * 60 * 60 * 1000;
type Attachment = { fileId: string; name: string; mime: string; size: number };
function attachmentName(value: unknown, fallback = 'attachment') {
    if (typeof value !== 'string' || !value.trim()) return fallback;
    return Array.from(value.replace(/[\uD800-\uDFFF]/gu, '_').replace(/[\u0000-\u001f\u007f/\\]/g, '_').replace(/[\u202a-\u202e\u2066-\u2069]/g, '').trim()).slice(0, 180).join('') || fallback;
}
function attachmentMime(value: unknown) {
    return typeof value === 'string' && value.length <= 120 && /^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(value) ? value.toLowerCase() : 'application/octet-stream';
}
function fileIdentifier(value: unknown): string {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(value)) throw new HttpError(400, 'Invalid Telegram file.');
    return value;
}
function incomingAttachment(m: any): Attachment | null {
    const photo = Array.isArray(m.photo) ? [...m.photo].sort((a, b) => (b?.file_size || 0) - (a?.file_size || 0))[0] : undefined;
    const value = m.animation || m.document || m.video || m.audio || m.voice || photo;
    if (!value) throw new HttpError(400, 'Invalid Telegram attachment metadata.');
    if (!Number.isSafeInteger(value.file_size) || value.file_size < 1 || value.file_size > MAX_ATTACHMENT) throw new HttpError(400, 'Files must be non-empty and at most 10 MiB. Please send a smaller file.');
    const fallback = photo === value ? 'photo.jpg' : m.animation === value ? 'animation.mp4' : m.video === value ? 'video.mp4' : m.voice === value ? 'voice.ogg' : m.audio === value ? 'audio.mp3' : 'attachment';
    const mime = photo === value ? 'image/jpeg' : m.animation === value ? 'video/mp4' : m.video === value ? 'video/mp4' : m.voice === value ? 'audio/ogg' : m.audio === value ? 'audio/mpeg' : 'application/octet-stream';
    return { fileId: fileIdentifier(value.file_id), name: attachmentName(value.file_name, fallback), mime: attachmentMime(value.mime_type || mime), size: value.file_size };
}
function telegramReady(env: Env) {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) throw new HttpError(503, 'Configure Telegram to enable attachments.');
}
function authorizedAgent(env: Env, chat: any, agent: any) {
    const agents = (env.TELEGRAM_AGENT_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
    return String(chat?.id) === env.TELEGRAM_CHAT_ID && Number.isSafeInteger(agent?.id) && !agent.is_bot && (!agents.length || agents.includes(String(agent.id)));
}
async function notice(env: Env, message: string, markup?: unknown) {
    try { await telegram(env, 'sendMessage', { chat_id: env.TELEGRAM_CHAT_ID, text: message, ...(markup ? { reply_markup: markup } : {}) }); }
    catch { console.error('Telegram notification failed'); }
}
async function chatChoices(env: Env, lead = 'Choose a conversation to connect. Your selection is personal and expires after 12 hours of inactivity.') {
    const rows = await env.DB.prepare("SELECT id,name,site_id,status FROM sessions WHERE status IN ('open','pending') ORDER BY updated_at DESC LIMIT 20").all<{ id: string; name: string; site_id: string; status: string }>();
    await notice(env, rows.results.length ? lead : 'No open conversations. New visitor messages will appear here with Connect buttons.', {
        inline_keyboard: [...rows.results.map(s => [{ text: `${s.name} [${s.id.slice(0, 8)}] • ${s.site_id}`.slice(0, 64), callback_data: `connect:${s.id}` }]), [{ text: 'Disconnect', callback_data: 'stop' }]]
    });
}
// Every local effect is guarded by the same receipt, written last in one atomic D1 batch.
async function applyUpdate(env: Env, updateId: number, statements: D1PreparedStatement[] = []) {
    const results = await env.DB.batch([...statements, env.DB.prepare('INSERT OR IGNORE INTO telegram_updates(id,created_at) VALUES(?,?)').bind(updateId, Date.now())]);
    return !!results.at(-1)!.meta.changes;
}
async function webhook(r: Request, env: Env) {
    if (!env.TELEGRAM_WEBHOOK_SECRET || !await equal(r.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', env.TELEGRAM_WEBHOOK_SECRET)) throw new HttpError(401, 'Unauthorized webhook.');
    const update = await body(r, 65536);
    if (!Number.isSafeInteger(update.update_id)) throw new HttpError(400, 'Invalid update.');
    const receipt = update.update_id;
    const callback = update.callback_query;
    if (callback) {
        if (!authorizedAgent(env, callback.message?.chat, callback.from) || typeof callback.id !== 'string' || callback.id.length > 200 || typeof callback.data !== 'string' || callback.data.length > 64) return json({ ok: true });
        try { await telegram(env, 'answerCallbackQuery', { callback_query_id: callback.id }); } catch { console.error('Telegram callback acknowledgement failed'); }
        if (await env.DB.prepare('SELECT 1 FROM telegram_updates WHERE id=?').bind(receipt).first()) return json({ ok: true });
        const agent = String(callback.from.id), now = Date.now();
        if (callback.data === 'chats') { if (await applyUpdate(env, receipt)) await chatChoices(env); return json({ ok: true }); }
        if (callback.data === 'stop') {
            const changed = await applyUpdate(env, receipt, [env.DB.prepare('DELETE FROM telegram_active_sessions WHERE chat_id=? AND agent_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(env.TELEGRAM_CHAT_ID!, agent, receipt)]);
            if (changed) await notice(env, 'Disconnected. Use /chats or a Connect button to choose a conversation.');
            return json({ ok: true });
        }
        const match = callback.data.match(/^(connect|open|pending|resolve):([a-f0-9-]{36})$/);
        if (!match) return json({ ok: true });
        const s = await env.DB.prepare('SELECT id,name FROM sessions WHERE id=?').bind(match[2]).first<{ id: string; name: string }>();
        if (!s) { if (await applyUpdate(env, receipt)) await notice(env, 'This conversation no longer exists. Use /chats.'); return json({ ok: true }); }
        const statements: D1PreparedStatement[] = [];
        if (match[1] === 'connect') {
            statements.push(env.DB.prepare('INSERT INTO telegram_active_sessions(chat_id,agent_id,session_id,expires_at) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?) ON CONFLICT(chat_id,agent_id) DO UPDATE SET session_id=excluded.session_id,expires_at=excluded.expires_at').bind(env.TELEGRAM_CHAT_ID!, agent, s.id, now + ACTIVE_TTL, receipt));
        } else {
            const status = match[1] === 'resolve' ? 'resolved' : match[1];
            statements.push(env.DB.prepare('UPDATE sessions SET status=?,updated_at=? WHERE id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(status, now, s.id, receipt));
            if (status === 'resolved') statements.push(env.DB.prepare('DELETE FROM telegram_active_sessions WHERE session_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(s.id, receipt));
        }
        if (await applyUpdate(env, receipt, statements)) await notice(env, match[1] === 'connect' ? `Connected to ${s.name} [${s.id.slice(0, 8)}]. Send messages or files normally. This connection is only for your Telegram account.` : `${s.name} [${s.id.slice(0, 8)}]: ${match[1] === 'resolve' ? 'resolved and disconnected' : match[1]}.`, conversationButtons(s.id));
        return json({ ok: true });
    }
    const m = update.message;
    if (!m || !authorizedAgent(env, m.chat, m.from) || !Number.isSafeInteger(m.message_id)) return json({ ok: true });
    if (await env.DB.prepare('SELECT 1 FROM telegram_updates WHERE id=?').bind(receipt).first()) return json({ ok: true });
    const agent = String(m.from.id), now = Date.now();
    const rawText = typeof m.text === 'string' ? m.text.trim() : '';
    const command = rawText.match(/^\/(start|help|chats|stop)(?:@[A-Za-z0-9_]+)?(?:\s|$)/)?.[1];
    if (command) {
        const statements = command === 'stop' ? [env.DB.prepare('DELETE FROM telegram_active_sessions WHERE chat_id=? AND agent_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(env.TELEGRAM_CHAT_ID!, agent, receipt)] : [];
        if (await applyUpdate(env, receipt, statements)) {
            if (command === 'chats') await chatChoices(env);
            else if (command === 'stop') await notice(env, 'Disconnected. Use /chats to connect again.');
            else await notice(env, 'Click Connect on a visitor notification, or /chats to switch conversations. Wait for Connected confirmation, then send messages, photos, documents, video, audio or voice normally (up to 10 MiB). Explicit replies override your selected conversation. /stop disconnects. Connections are personal and expire after 12 hours of inactivity.', { inline_keyboard: [[{ text: 'Choose conversation', callback_data: 'chats' }]] });
        }
        return json({ ok: true });
    }
    if (rawText.startsWith('/') && !['/open', '/pending', '/resolve'].includes(rawText)) {
        if (await applyUpdate(env, receipt)) await notice(env, 'Unknown command. Use /chats to connect, /stop to disconnect, or /help.');
        return json({ ok: true });
    }
    let target: { session_id: string } | null;
    if (m.reply_to_message?.message_id) {
        target = Number.isSafeInteger(m.reply_to_message.message_id) ? await env.DB.prepare('SELECT session_id FROM telegram_routes WHERE telegram_message_id=?').bind(m.reply_to_message.message_id).first<{ session_id: string }>() : null;
    } else {
        target = await env.DB.prepare('SELECT session_id FROM telegram_active_sessions WHERE chat_id=? AND agent_id=? AND expires_at>?').bind(env.TELEGRAM_CHAT_ID!, agent, now).first<{ session_id: string }>();
    }
    const hasMedia = !!(m.animation || m.document || m.video || m.audio || m.voice || Array.isArray(m.photo) && m.photo.length);
    if (typeof m.text !== 'string' && !hasMedia) return json({ ok: true });
    if (!target) {
        if (await applyUpdate(env, receipt)) await chatChoices(env, 'No active conversation, or that reply is not mapped. Choose a chat, then resend your message or file.');
        return json({ ok: true });
    }
    let attachment: Attachment | null = null;
    if (hasMedia) {
        try { attachment = incomingAttachment(m); }
        catch { if (await applyUpdate(env, receipt)) await notice(env, 'File not delivered. Send a non-empty photo, document, video, audio or voice file of at most 10 MiB with valid file metadata.'); return json({ ok: true }); }
    }
    const statusCommands: Record<string, string> = { '/open': 'open', '/pending': 'pending', '/resolve': 'resolved' };
    const status = !attachment && Object.hasOwn(statusCommands, rawText) ? statusCommands[rawText] : undefined;
    let content = '';
    if (!status) {
        try { content = attachment ? text(m.caption, 'Caption', 3000, true) : text(m.text, 'Reply', 4096); }
        catch (e) { if (!attachment) throw e; if (await applyUpdate(env, receipt)) await notice(env, 'File not delivered. Please shorten its caption to 3000 characters.'); return json({ ok: true }); }
    }
    const statements: D1PreparedStatement[] = [];
    if (!status) statements.push(env.DB.prepare("INSERT OR IGNORE INTO messages(id,session_id,role,body,created_at,client_id,attachment_file_id,attachment_name,attachment_mime,attachment_size) SELECT ?,?,'agent',?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)").bind(crypto.randomUUID(), target.session_id, content, now, `telegram:${receipt}`, attachment?.fileId ?? null, attachment?.name ?? null, attachment?.mime ?? null, attachment?.size ?? null, receipt));
    statements.push(env.DB.prepare('UPDATE sessions SET status=?,updated_at=? WHERE id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(status || 'pending', now, target.session_id, receipt));
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO telegram_routes(telegram_message_id,session_id) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(m.message_id, target.session_id, receipt));
    if (status === 'resolved') statements.push(env.DB.prepare('DELETE FROM telegram_active_sessions WHERE session_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(target.session_id, receipt));
    else statements.push(env.DB.prepare('UPDATE telegram_active_sessions SET expires_at=? WHERE chat_id=? AND agent_id=? AND session_id=? AND expires_at>? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)').bind(now + ACTIVE_TTL, env.TELEGRAM_CHAT_ID!, agent, target.session_id, now, receipt));
    const applied = await applyUpdate(env, receipt, statements);
    if (applied && !m.reply_to_message?.message_id && !status) {
        const destination = await env.DB.prepare('SELECT name FROM sessions WHERE id=?').bind(target.session_id).first<{ name: string }>();
        await notice(env, `Sent to ${destination?.name || 'Visitor'} [${target.session_id.slice(0, 8)}].`, {
            inline_keyboard: [[{ text: 'Switch conversation', callback_data: 'chats' }, { text: 'Disconnect', callback_data: 'stop' }]]
        });
    }
    return json({ ok: true });
}
async function uploadAttachment(r: Request, env: Env, s: Session, admin: boolean, ctx: ExecutionContext) {
    telegramReady(env);
    if (!r.headers.get('Content-Type')?.toLowerCase().startsWith('multipart/form-data;')) throw new HttpError(415, 'Use multipart/form-data.');
    const maxBody = MAX_ATTACHMENT + 65536;
    const declared = Number(r.headers.get('Content-Length'));
    if (Number.isFinite(declared) && declared > maxBody) throw new HttpError(413, 'Files must be at most 10 MiB.');
    if (!r.body) throw new HttpError(400, 'Missing upload.');
    const reader = r.body.getReader(), parts: Uint8Array[] = [];
    let size = 0;
    while (true) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.length;
        if (size > maxBody) { await reader.cancel(); throw new HttpError(413, 'Files must be at most 10 MiB.'); }
        parts.push(next.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.length; }
    let form: FormData;
    try { form = await new Request(r.url, { method: 'POST', headers: { 'Content-Type': r.headers.get('Content-Type')! }, body: bytes }).formData(); }
    catch { throw new HttpError(400, 'Invalid multipart upload.'); }
    if (form.getAll('file').length !== 1 || form.getAll('clientId').length !== 1 || form.getAll('caption').length > 1) throw new HttpError(400, 'Provide one file and one clientId.');
    const file = form.get('file') as unknown as File | string | null;
    if (!file || typeof file === 'string' || file.size < 1) throw new HttpError(400, 'Select a non-empty file.');
    if (file.size > MAX_ATTACHMENT) throw new HttpError(413, 'Files must be at most 10 MiB.');
    const clientId = text(form.get('clientId'), 'Message ID', 100);
    if (!/^[\w-]+$/.test(clientId)) throw new HttpError(400, 'Invalid message ID.');
    const caption = text(form.get('caption') ?? undefined, 'Caption', 3000, true);
    const role = admin ? 'agent' : 'visitor', key = `${role}:${clientId}`;
    const existing = await env.DB.prepare('SELECT id FROM messages WHERE session_id=? AND client_id=?').bind(s.id, key).first<{ id: string }>();
    if (existing) return json({ ok: true, id: existing.id });
    await rate(env, `message:${s.id}`, 30, 60);
    const owner = crypto.randomUUID(), now = Date.now();
    const claim = await env.DB.prepare('INSERT INTO attachment_uploads(session_id,client_id,owner,expires_at) VALUES(?,?,?,?) ON CONFLICT(session_id,client_id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE attachment_uploads.expires_at<?').bind(s.id, key, owner, now + 120000, now).run();
    if (!claim.meta.changes) throw new HttpError(409, 'This upload is already in progress. Please retry shortly.');
    try {
        // A completed concurrent upload may have removed its claim between the first lookup and ours.
        const done = await env.DB.prepare('SELECT id FROM messages WHERE session_id=? AND client_id=?').bind(s.id, key).first<{ id: string }>();
        if (done) return json({ ok: true, id: done.id });
        const name = attachmentName(file.name), mime = attachmentMime(file.type);
        const mediaField = ['image/jpeg', 'image/png', 'image/webp'].includes(mime) ? 'photo'
            : mime === 'image/gif' ? 'animation' : mime === 'video/mp4' ? 'video'
            : ['audio/mpeg', 'audio/mp4', 'audio/x-m4a'].includes(mime) ? 'audio'
            : mime === 'audio/ogg' ? 'voice' : 'document';
        const method = { photo: 'sendPhoto', animation: 'sendAnimation', video: 'sendVideo', audio: 'sendAudio', voice: 'sendVoice', document: 'sendDocument' }[mediaField];
        const blob = new Blob([await file.arrayBuffer()], { type: mime });
        const outbound = new FormData();
        outbound.set('chat_id', env.TELEGRAM_CHAT_ID!);
        outbound.set(mediaField, blob, name);
        if (mediaField === 'video') outbound.set('supports_streaming', 'true');
        const heading = `${s.name} • ${s.site_id} [${s.id.slice(0, 8)}]\n${admin ? 'Dashboard agent attachment' : 'Visitor attachment'}`;
        const formattedCaption = `${heading}${caption ? `\n\n${caption}` : ''}`;
        const fullCaptionFollows = !admin && formattedCaption.length > 1024;
        outbound.set('caption', fullCaptionFollows ? `${heading.slice(0, 900)}\n\nFull caption follows in a separate message.` : formattedCaption.slice(0, 1024));
        outbound.set('reply_markup', JSON.stringify(conversationButtons(s.id)));
        let response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, { method: 'POST', body: outbound, signal: AbortSignal.timeout(45000) });
        let result = await response.json() as any;
        // Telegram may reject otherwise valid media due to dimensions/encoding.
        // Fall back only on an explicit rejection, never an ambiguous network failure.
        if (mediaField !== 'document' && response.status === 400 && result.ok === false) {
            outbound.delete(mediaField);
            outbound.delete('supports_streaming');
            outbound.set('document', blob, name);
            response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendDocument`, { method: 'POST', body: outbound, signal: AbortSignal.timeout(45000) });
            result = await response.json() as any;
        }
        if (!response.ok || !result.ok || !Number.isSafeInteger(result.result?.message_id)) throw new Error('Telegram upload failed');
        const deliveredPhoto = Array.isArray(result.result.photo) ? result.result.photo.at(-1) : null;
        const deliveredMedia = deliveredPhoto || result.result.animation || result.result.video || result.result.audio || result.result.voice || result.result.document;
        const fileId = fileIdentifier(deliveredMedia?.file_id);
        // Telegram normalizes photos to JPEG, so web previews must use its metadata.
        const storedMime = deliveredPhoto ? 'image/jpeg' : attachmentMime(deliveredMedia?.mime_type || (result.result.animation ? 'video/mp4' : mime));
        const storedName = deliveredPhoto ? name.replace(/\.[^.]+$/, '') + '.jpg' : result.result.animation && storedMime === 'video/mp4' ? name.replace(/\.[^.]+$/, '') + '.mp4' : name;
        const storedSize = deliveredMedia && Number.isSafeInteger(deliveredMedia.file_size) ? deliveredMedia.file_size : file.size;
        const id = crypto.randomUUID();
        await env.DB.batch([
            env.DB.prepare('INSERT OR IGNORE INTO messages(id,session_id,role,body,created_at,client_id,attachment_file_id,attachment_name,attachment_mime,attachment_size) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM attachment_uploads WHERE session_id=? AND client_id=? AND owner=?)').bind(id, s.id, role, caption, Date.now(), key, fileId, storedName, storedMime, storedSize, s.id, key, owner),
            env.DB.prepare('UPDATE sessions SET status=?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM messages WHERE id=?)').bind(admin ? 'pending' : 'open', Date.now(), s.id, id),
            env.DB.prepare('INSERT OR IGNORE INTO telegram_routes(telegram_message_id,session_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?)').bind(result.result.message_id, s.id, id),
            ...(fullCaptionFollows ? [env.DB.prepare('INSERT OR IGNORE INTO telegram_outbox(message_id) SELECT id FROM messages WHERE id=?').bind(id)] : [])
        ]);
        if (fullCaptionFollows) ctx.waitUntil(flushOutbox(env));
        const stored = await env.DB.prepare('SELECT id FROM messages WHERE session_id=? AND client_id=?').bind(s.id, key).first<{ id: string }>();
        if (!stored) throw new Error('Upload claim expired');
        return json({ ok: true, id: stored.id });
    } catch (e) {
        if (e instanceof HttpError && e.status !== 400) throw e;
        throw new HttpError(502, 'Attachment delivery failed. Please retry with the same message ID.');
    } finally {
        await env.DB.prepare('DELETE FROM attachment_uploads WHERE session_id=? AND client_id=? AND owner=?').bind(s.id, key, owner).run();
    }
}
async function downloadAttachment(env: Env, sessionId: string, messageId: string) {
    telegramReady(env);
    const attachment = await env.DB.prepare('SELECT attachment_file_id,attachment_name,attachment_mime,attachment_size FROM messages WHERE id=? AND session_id=? AND attachment_file_id IS NOT NULL').bind(messageId, sessionId).first<{ attachment_file_id: string; attachment_name: string; attachment_mime: string; attachment_size: number }>();
    if (!attachment) throw new HttpError(404, 'Attachment not found.');
    try {
        const file = await telegram(env, 'getFile', { file_id: attachment.attachment_file_id });
        if (typeof file.file_path !== 'string' || file.file_path.length > 1024 || !/^[A-Za-z0-9_./-]+$/.test(file.file_path) || file.file_path.split('/').some((part: string) => !part || part === '.' || part === '..')) throw new Error('Invalid file path');
        const upstream = await fetch(`https://api.telegram.org/file/bot${env.TELEGRAM_BOT_TOKEN}/${file.file_path}`, { redirect: 'manual', signal: AbortSignal.timeout(45000) });
        if (!upstream.ok || !upstream.body) throw new Error('File download failed');
        const declared = Number(upstream.headers.get('Content-Length'));
        if (declared > MAX_ATTACHMENT) { await upstream.body.cancel(); throw new Error('File too large'); }
        let received = 0;
        const bounded = upstream.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, controller) { received += chunk.length; if (received > MAX_ATTACHMENT) { controller.error(new Error('File exceeds maximum size')); return; } controller.enqueue(chunk); } }));
        const name = attachmentName(attachment.attachment_name);
        const ascii = name.replace(/[^a-zA-Z0-9._ -]/g, '_');
        return new Response(bounded, { headers: {
            'Content-Type': attachmentMime(attachment.attachment_mime),
            'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
            'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox"
        } });
    } catch { throw new HttpError(502, 'Attachment download unavailable. Please retry.'); }
}

async function route(r: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(r.url), path = url.pathname, origin = r.headers.get('Origin') || url.origin;
    if (path === '/api/telegram/webhook' && r.method === 'POST')
        return webhook(r, env);
    const admin = path.startsWith('/api/admin/');
    if (admin) {
        await rate(env, `admin:${r.headers.get('CF-Connecting-IP') || 'local'}`, 180, 60);
        if (!env.ADMIN_TOKEN || env.ADMIN_TOKEN.length < 32)
            throw new HttpError(503, 'Set a strong ADMIN_TOKEN to enable the dashboard.');
        if (!await equal(bearer(r), env.ADMIN_TOKEN))
            throw new HttpError(401, 'Invalid admin token.');
    }
    if (path === '/api/admin/config' && r.method === 'GET')
        return json({ sites: sites(env), origin: url.origin, telegramConfigured: !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID && env.TELEGRAM_WEBHOOK_SECRET) });
    if (path === '/api/admin/sessions' && r.method === 'GET') {
        const rows = await env.DB.prepare("SELECT s.id,s.name,s.email,s.site_id,s.page_url,s.status,s.created_at,s.updated_at,(SELECT COALESCE(NULLIF(body,''),'Attachment: '||attachment_name) FROM messages WHERE session_id=s.id ORDER BY created_at DESC,rowid DESC LIMIT 1) AS last_message FROM sessions s ORDER BY updated_at DESC LIMIT 200").all();
        return json({ sessions: rows.results });
    }
    if (path === '/api/sessions' && r.method === 'POST') {
        const data = await body(r);
        const site = sites(env).find(s => s.id === data.siteId);
        if (!site || !site.origins.includes(origin))
            throw new HttpError(403, 'This website is not allowed.');
        await rate(env, `create:${r.headers.get('CF-Connecting-IP') || 'local'}`, 10, 3600);
        const name = text(data.name, 'Name', 80), email = text(data.email, 'Email', 254, true);
        let pageUrl = text(data.pageUrl, 'Page URL', 2048, true);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            throw new HttpError(400, 'Enter a valid email.');
        if (pageUrl) {
            try {
                const page = new URL(pageUrl);
                if (page.origin !== origin || page.username || page.password)
                    throw new Error();
                page.search = '';
                page.hash = '';
                pageUrl = page.href;
            }
            catch {
                throw new HttpError(400, 'Page URL must match the website.');
            }
        }
        const id = crypto.randomUUID(), token = crypto.randomUUID() + crypto.randomUUID(), now = Date.now();
        await env.DB.prepare('INSERT INTO sessions(id,token_hash,site_id,origin,name,email,page_url,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').bind(id, await hash(token), site.id, origin, name, email, pageUrl, now, now).run();
        return json({ id, token, status: 'open' }, 201);
    }
    const match = path.match(/^\/api\/(admin\/)?sessions\/([a-f0-9-]+)(\/messages|\/attachments(?:\/([a-f0-9-]+))?)?$/);
    if (match) {
        const s = await env.DB.prepare('SELECT * FROM sessions WHERE id=?').bind(match[2]).first<Session>();
        if (!s)
            throw new HttpError(404, 'Conversation not found.');
        if (!admin && (!await equal(await hash(bearer(r)), s.token_hash) || origin !== s.origin))
            throw new HttpError(401, 'Invalid conversation credentials.');
        if (match[3] === '/attachments' && r.method === 'POST') return uploadAttachment(r, env, s, admin, ctx);
        if (match[4] && r.method === 'GET') return downloadAttachment(env, s.id, match[4]);
        if (match[3] === '/messages' && r.method === 'GET') {
            const messages = await env.DB.prepare('SELECT id,role,body,created_at,attachment_name,attachment_mime,attachment_size FROM messages WHERE session_id=? ORDER BY created_at,rowid').bind(s.id).all<{ id: string; role: string; body: string; created_at: number; attachment_name: string | null; attachment_mime: string | null; attachment_size: number | null }>();
            return json({ session: publicSession(s), messages: messages.results.map(m => ({
                id: m.id, role: m.role, body: m.body, created_at: m.created_at,
                ...(m.attachment_name !== null ? { attachment: { name: m.attachment_name, mime: m.attachment_mime, size: m.attachment_size, url: `/api/${admin ? 'admin/' : ''}sessions/${s.id}/attachments/${m.id}` } } : {})
            })) });
        }
        if (match[3] === '/messages' && r.method === 'POST') {
            const data = await body(r), content = text(data.body, 'Message', 3000), clientId = text(data.clientId, 'Message ID', 100);
            if (!/^[\w-]+$/.test(clientId))
                throw new HttpError(400, 'Invalid message ID.');
            await rate(env, `message:${s.id}`, 30, 60);
            const id = crypto.randomUUID(), now = Date.now(), role = admin ? 'agent' : 'visitor', key = `${role}:${clientId}`;
            const existing = await env.DB.prepare('SELECT id FROM messages WHERE session_id=? AND client_id=?').bind(s.id, key).first();
            if (existing)
                return json({ ok: true });
            const statements = [env.DB.prepare('INSERT OR IGNORE INTO messages(id,session_id,role,body,created_at,client_id) VALUES(?,?,?,?,?,?)').bind(id, s.id, role, content, now, key), env.DB.prepare('UPDATE sessions SET status=?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM messages WHERE id=?)').bind(admin ? 'pending' : 'open', now, s.id, id)];
            if (!admin)
                statements.push(env.DB.prepare('INSERT OR IGNORE INTO telegram_outbox(message_id) SELECT id FROM messages WHERE id=?').bind(id));
            await env.DB.batch(statements);
            if (!admin)
                ctx.waitUntil(flushOutbox(env));
            return json({ ok: true });
        }
        if (admin && !match[3] && r.method === 'PATCH') {
            const data = await body(r);
            if (!['open', 'pending', 'resolved'].includes(data.status))
                throw new HttpError(400, 'Invalid status.');
            const changes = [env.DB.prepare('UPDATE sessions SET status=?,updated_at=? WHERE id=?').bind(data.status, Date.now(), s.id)];
            if (data.status === 'resolved') changes.push(env.DB.prepare('DELETE FROM telegram_active_sessions WHERE session_id=?').bind(s.id));
            await env.DB.batch(changes);
            return json({ ok: true });
        }
    }
    if (path.startsWith('/api/'))
        throw new HttpError(404, 'Endpoint not found.');
    return env.ASSETS.fetch(r);
}
export default {
    async fetch(r: Request, env: Env, ctx: ExecutionContext) {
        const origin = r.headers.get('Origin') || '';
        const allowed = sites(env).some(s => s.origins.includes(origin));
        let response: Response;
        try {
            if (r.method === 'OPTIONS') {
                response = new Response(null, { status: 204 });
            }
            else
                response = await route(r, env, ctx);
        }
        catch (e) {
            if (e instanceof HttpError)
                response = json({ error: e.message }, e.status);
            else {
                console.error('Request failed');
                response = json({ error: 'Something went wrong. Please try again.' }, 500);
            }
        }
        response = new Response(response.body, response);
        response.headers.set('X-Content-Type-Options', 'nosniff');
        if (new URL(r.url).pathname === '/widget.js') response.headers.set('Content-Type', 'text/javascript; charset=utf-8');
        response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
        if (allowed) {
            response.headers.set('Access-Control-Allow-Origin', origin);
            response.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
            response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
            response.headers.append('Vary', 'Origin');
        }
        return response;
    },
    async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) { ctx.waitUntil(Promise.all([flushOutbox(env), env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?').bind(Math.floor(Date.now() / 1000)).run(), env.DB.prepare('DELETE FROM telegram_active_sessions WHERE expires_at<?').bind(Date.now()).run(), env.DB.prepare('DELETE FROM attachment_uploads WHERE expires_at<?').bind(Date.now()).run()])); }
} satisfies ExportedHandler<Env>;
