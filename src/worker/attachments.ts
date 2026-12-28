import { MAX_FILE_BYTES } from '../shared/contract.ts';
import type { Env, ExecCtx } from './env.ts';
import { HttpError, json, text } from './http.ts';
import { visitorBudget } from './limits.ts';
import { publish } from './live.ts';
import type { Session } from './sessions.ts';
import { getSites } from './sites.ts';
import {
  conversationButtons,
  flushOutbox,
  inboxButton,
  isNewChat,
  notifyOnly,
  telegram,
  telegramReady,
} from './telegram.ts';

const MAX_ATTACHMENT = MAX_FILE_BYTES;

export function attachmentName(value: unknown, fallback = 'attachment') {
  if (typeof value !== 'string' || !value.trim()) return fallback;
  return (
    Array.from(
      value
        .replace(/[\uD800-\uDFFF]/gu, '_')
        // biome-ignore lint/suspicious/noControlCharactersInRegex: untrusted file names must not keep control characters
        .replace(/[\u0000-\u001f\u007f/\\]/g, '_')
        .replace(/[\u202a-\u202e\u2066-\u2069]/g, '')
        .trim(),
    )
      .slice(0, 180)
      .join('') || fallback
  );
}

export function attachmentMime(value: unknown) {
  return typeof value === 'string' &&
    value.length <= 120 &&
    /^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(value)
    ? value.toLowerCase()
    : 'application/octet-stream';
}

export function fileIdentifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(value))
    throw new HttpError(400, 'Invalid Telegram file.');
  return value;
}

type TelegramMedia = {
  file_id?: unknown;
  file_name?: unknown;
  mime_type?: unknown;
  file_size?: unknown;
};

export type IncomingAttachment = { fileId: string; name: string; mime: string; size: number };

export type IncomingMediaMessage = {
  photo?: unknown;
  animation?: TelegramMedia;
  document?: TelegramMedia;
  video?: TelegramMedia;
  audio?: TelegramMedia;
  voice?: TelegramMedia;
};

function mediaSize(value: TelegramMedia | undefined) {
  return typeof value?.file_size === 'number' ? value.file_size : 0;
}

export function incomingAttachment(m: IncomingMediaMessage): IncomingAttachment {
  const photoList = Array.isArray(m.photo)
    ? m.photo.filter((p): p is TelegramMedia => !!p && typeof p === 'object')
    : [];
  const photo = [...photoList].sort((a, b) => mediaSize(b) - mediaSize(a))[0];
  const candidate = m.animation || m.document || m.video || m.audio || m.voice || photo;
  const value = candidate && typeof candidate === 'object' ? candidate : undefined;
  if (!value) throw new HttpError(400, 'Invalid Telegram attachment metadata.');
  if (
    typeof value.file_size !== 'number' ||
    !Number.isSafeInteger(value.file_size) ||
    value.file_size < 1 ||
    value.file_size > MAX_ATTACHMENT
  )
    throw new HttpError(
      400,
      'Files must be non-empty and at most 10 MiB. Please send a smaller file.',
    );
  const isPhoto = photo !== undefined && photo === value;
  const fallback = isPhoto
    ? 'photo.jpg'
    : value === m.animation
      ? 'animation.mp4'
      : value === m.video
        ? 'video.mp4'
        : value === m.voice
          ? 'voice.ogg'
          : value === m.audio
            ? 'audio.mp3'
            : 'attachment';
  const mime = isPhoto
    ? 'image/jpeg'
    : value === m.animation
      ? 'video/mp4'
      : value === m.video
        ? 'video/mp4'
        : value === m.voice
          ? 'audio/ogg'
          : value === m.audio
            ? 'audio/mpeg'
            : 'application/octet-stream';
  return {
    fileId: fileIdentifier(value.file_id),
    name: attachmentName(value.file_name, fallback),
    mime: attachmentMime(value.mime_type || mime),
    size: value.file_size,
  };
}

type DeliveredMedia = { file_id?: unknown; mime_type?: unknown; file_size?: unknown };

type UploadResult = {
  ok?: boolean;
  result?: {
    message_id?: unknown;
    photo?: unknown;
    animation?: DeliveredMedia;
    video?: DeliveredMedia;
    audio?: DeliveredMedia;
    voice?: DeliveredMedia;
    document?: DeliveredMedia;
  };
};

export async function uploadAttachment(
  r: Request,
  env: Env,
  s: Session,
  admin: boolean,
  ctx: ExecCtx,
) {
  const { botToken, chatId } = telegramReady(env);
  if (!r.headers.get('Content-Type')?.toLowerCase().startsWith('multipart/form-data;'))
    throw new HttpError(415, 'Use multipart/form-data.');
  const maxBody = MAX_ATTACHMENT + 65536;
  const declared = Number(r.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > maxBody)
    throw new HttpError(413, 'Files must be at most 10 MiB.');
  if (!r.body) throw new HttpError(400, 'Missing upload.');
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    size += next.value.length;
    if (size > maxBody) {
      await reader.cancel();
      throw new HttpError(413, 'Files must be at most 10 MiB.');
    }
    parts.push(next.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  let form: FormData;
  try {
    form = await new Request(r.url, {
      method: 'POST',
      headers: { 'Content-Type': r.headers.get('Content-Type') || '' },
      body: bytes,
    }).formData();
  } catch {
    throw new HttpError(400, 'Invalid multipart upload.');
  }
  if (
    form.getAll('file').length !== 1 ||
    form.getAll('clientId').length !== 1 ||
    form.getAll('caption').length > 1
  )
    throw new HttpError(400, 'Provide one file and one clientId.');
  const file = form.get('file');
  if (!file || typeof file === 'string' || file.size < 1)
    throw new HttpError(400, 'Select a non-empty file.');
  if (file.size > MAX_ATTACHMENT) throw new HttpError(413, 'Files must be at most 10 MiB.');
  const clientId = text(form.get('clientId'), 'Message ID', 100);
  if (!/^[\w-]+$/.test(clientId)) throw new HttpError(400, 'Invalid message ID.');
  const caption = text(form.get('caption') ?? undefined, 'Caption', 3000, true);
  const role = admin ? 'agent' : 'visitor';
  const key = `${role}:${clientId}`;
  const existing = await env.DB.prepare(
    'SELECT id FROM messages WHERE session_id=? AND client_id=?',
  )
    .bind(s.id, key)
    .first<{ id: string }>();
  if (existing) return json({ ok: true, id: existing.id });
  if (!admin) await visitorBudget(env, `message:${s.id}`, 30, 60);
  const quiet = notifyOnly(env);
  const newChat = quiet && !admin && (await isNewChat(env, s));
  const owner = crypto.randomUUID();
  const now = Date.now();
  const claim = await env.DB.prepare(
    'INSERT INTO attachment_uploads(session_id,client_id,owner,expires_at) VALUES(?,?,?,?) ON CONFLICT(session_id,client_id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE attachment_uploads.expires_at<?',
  )
    .bind(s.id, key, owner, now + 120000, now)
    .run();
  if (!claim.meta.changes)
    throw new HttpError(409, 'This upload is already in progress. Please retry shortly.');
  try {
    // A completed concurrent upload may have removed its claim between the first lookup and ours.
    const done = await env.DB.prepare('SELECT id FROM messages WHERE session_id=? AND client_id=?')
      .bind(s.id, key)
      .first<{ id: string }>();
    if (done) return json({ ok: true, id: done.id });
    const name = attachmentName(file.name);
    const mime = attachmentMime(file.type);
    const mediaField = ['image/jpeg', 'image/png', 'image/webp'].includes(mime)
      ? 'photo'
      : mime === 'image/gif'
        ? 'animation'
        : mime === 'video/mp4'
          ? 'video'
          : ['audio/mpeg', 'audio/mp4', 'audio/x-m4a'].includes(mime)
            ? 'audio'
            : mime === 'audio/ogg'
              ? 'voice'
              : 'document';
    const method =
      mediaField === 'photo'
        ? 'sendPhoto'
        : mediaField === 'animation'
          ? 'sendAnimation'
          : mediaField === 'video'
            ? 'sendVideo'
            : mediaField === 'audio'
              ? 'sendAudio'
              : mediaField === 'voice'
                ? 'sendVoice'
                : 'sendDocument';
    const blob = new Blob([await file.arrayBuffer()], { type: mime });
    const outbound = new FormData();
    outbound.set('chat_id', chatId);
    outbound.set(mediaField, blob, name);
    if (mediaField === 'video') outbound.set('supports_streaming', 'true');
    const siteName = (await getSites(env)).find((site) => site.id === s.site_id)?.name ?? s.site_id;
    const heading = `${s.name} • ${siteName} [${s.id.slice(0, 8)}]\n${admin ? 'Dashboard agent attachment' : newChat ? 'New chat with an attachment' : 'Visitor attachment'}`;
    const formattedCaption = `${heading}${caption ? `\n\n${caption}` : ''}`;
    const fullCaptionFollows = !admin && formattedCaption.length > 1024;
    outbound.set(
      'caption',
      fullCaptionFollows
        ? `${heading.slice(0, 900)}\n\nFull caption follows in a separate message.`
        : formattedCaption.slice(0, 1024),
    );
    const markup = quiet ? inboxButton(env, s.id) : conversationButtons(s.id);
    if (markup) outbound.set('reply_markup', JSON.stringify(markup));
    // Telegram stores the files, so they still arrive there. Only agent uploads should stay quiet.
    if (quiet && admin) outbound.set('disable_notification', 'true');
    let response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      body: outbound,
      signal: AbortSignal.timeout(45000),
    });
    let result = (await response.json()) as UploadResult;
    // Telegram may reject otherwise valid media due to dimensions/encoding.
    // Fall back only on an explicit rejection, never an ambiguous network failure.
    if (mediaField !== 'document' && response.status === 400 && result.ok === false) {
      outbound.delete(mediaField);
      outbound.delete('supports_streaming');
      outbound.set('document', blob, name);
      response = await fetch(`https://api.telegram.org/bot${botToken}/sendDocument`, {
        method: 'POST',
        body: outbound,
        signal: AbortSignal.timeout(45000),
      });
      result = (await response.json()) as UploadResult;
    }
    const messageResult = result.result;
    const telegramMessageId = messageResult?.message_id;
    if (
      !response.ok ||
      !result.ok ||
      !messageResult ||
      typeof telegramMessageId !== 'number' ||
      !Number.isSafeInteger(telegramMessageId)
    )
      throw new Error('Telegram upload failed');
    const photoList = Array.isArray(messageResult.photo) ? messageResult.photo : [];
    const lastPhoto = photoList.at(-1);
    const deliveredPhoto =
      lastPhoto && typeof lastPhoto === 'object' ? (lastPhoto as DeliveredMedia) : undefined;
    const deliveredMedia =
      deliveredPhoto ||
      messageResult.animation ||
      messageResult.video ||
      messageResult.audio ||
      messageResult.voice ||
      messageResult.document;
    const fileId = fileIdentifier(deliveredMedia?.file_id);
    // Telegram normalizes photos to JPEG, so web previews must use its metadata.
    const storedMime = deliveredPhoto
      ? 'image/jpeg'
      : attachmentMime(deliveredMedia?.mime_type || (messageResult.animation ? 'video/mp4' : mime));
    const baseName = name.replace(/\.[^.]+$/, '');
    const storedName = deliveredPhoto
      ? `${baseName}.jpg`
      : messageResult.animation && storedMime === 'video/mp4'
        ? `${baseName}.mp4`
        : name;
    const storedSize =
      deliveredMedia &&
      typeof deliveredMedia.file_size === 'number' &&
      Number.isSafeInteger(deliveredMedia.file_size)
        ? deliveredMedia.file_size
        : file.size;
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        'INSERT OR IGNORE INTO messages(id,session_id,role,body,created_at,client_id,attachment_file_id,attachment_name,attachment_mime,attachment_size) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM attachment_uploads WHERE session_id=? AND client_id=? AND owner=?)',
      ).bind(
        id,
        s.id,
        role,
        caption,
        Date.now(),
        key,
        fileId,
        storedName,
        storedMime,
        storedSize,
        s.id,
        key,
        owner,
      ),
      env.DB.prepare(
        'UPDATE sessions SET status=?,updated_at=?,last_message=? WHERE id=? AND EXISTS(SELECT 1 FROM messages WHERE id=?)',
      ).bind(admin ? 'pending' : 'open', Date.now(), preview(caption, storedName), s.id, id),
      ...(quiet
        ? []
        : [
            env.DB.prepare(
              'INSERT OR IGNORE INTO telegram_routes(telegram_message_id,session_id) SELECT ?,? WHERE EXISTS(SELECT 1 FROM messages WHERE id=?)',
            ).bind(telegramMessageId, s.id, id),
          ]),
      ...(fullCaptionFollows
        ? [
            env.DB.prepare(
              'INSERT OR IGNORE INTO telegram_outbox(message_id,new_chat) SELECT id,0 FROM messages WHERE id=?',
            ).bind(id),
          ]
        : []),
    ]);
    if (fullCaptionFollows) ctx.waitUntil(flushOutbox(env));
    const stored = await env.DB.prepare(
      'SELECT id FROM messages WHERE session_id=? AND client_id=?',
    )
      .bind(s.id, key)
      .first<{ id: string }>();
    if (!stored) throw new Error('Upload claim expired');
    ctx.waitUntil(publish(env, s.id, stored.id));
    return json({ ok: true, id: stored.id });
  } catch (e) {
    if (e instanceof HttpError && e.status !== 400) throw e;
    throw new HttpError(502, 'Attachment delivery failed. Please retry with the same message ID.');
  } finally {
    await env.DB.prepare(
      'DELETE FROM attachment_uploads WHERE session_id=? AND client_id=? AND owner=?',
    )
      .bind(s.id, key, owner)
      .run();
  }
}

export async function downloadAttachment(env: Env, sessionId: string, messageId: string) {
  const { botToken } = telegramReady(env);
  const attachment = await env.DB.prepare(
    'SELECT attachment_file_id,attachment_name,attachment_mime,attachment_size FROM messages WHERE id=? AND session_id=? AND attachment_file_id IS NOT NULL',
  )
    .bind(messageId, sessionId)
    .first<{
      attachment_file_id: string;
      attachment_name: string;
      attachment_mime: string;
      attachment_size: number;
    }>();
  if (!attachment) throw new HttpError(404, 'Attachment not found.');
  try {
    const file = await telegram<{ file_path?: unknown }>(env, 'getFile', {
      file_id: attachment.attachment_file_id,
    });
    const filePath = file?.file_path;
    if (
      typeof filePath !== 'string' ||
      filePath.length > 1024 ||
      !/^[A-Za-z0-9_./-]+$/.test(filePath) ||
      filePath.split('/').some((part) => !part || part === '.' || part === '..')
    )
      throw new Error('Invalid file path');
    const upstream = await fetch(`https://api.telegram.org/file/bot${botToken}/${filePath}`, {
      redirect: 'manual',
      signal: AbortSignal.timeout(45000),
    });
    if (!upstream.ok || !upstream.body) throw new Error('File download failed');
    const declared = Number(upstream.headers.get('Content-Length'));
    if (declared > MAX_ATTACHMENT) {
      await upstream.body.cancel();
      throw new Error('File too large');
    }
    let received = 0;
    const bounded = upstream.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.length;
          if (received > MAX_ATTACHMENT) {
            controller.error(new Error('File exceeds maximum size'));
            return;
          }
          controller.enqueue(chunk);
        },
      }),
    );
    const name = attachmentName(attachment.attachment_name);
    const ascii = name.replace(/[^a-zA-Z0-9._ -]/g, '_');
    return new Response(bounded, {
      headers: {
        'Content-Type': attachmentMime(attachment.attachment_mime),
        'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch {
    throw new HttpError(502, 'Attachment download unavailable. Please retry.');
  }
}

export function preview(content: string, attachment?: string | null) {
  return Array.from(content || `Attachment: ${attachment}`)
    .slice(0, 200)
    .join('');
}
