import type { Context } from 'hono';
import { MAX_MESSAGE, sessionStatus } from '../shared/contract.ts';
import { downloadAttachment, preview, uploadAttachment } from './attachments.ts';
import { bearer, equal, hash, isUpgrade } from './auth.ts';
import type { HonoEnv } from './env.ts';
import { body, HttpError, json, text } from './http.ts';
import { visitorBudget } from './limits.ts';
import { connectLive, publish, SUMMARY } from './live.ts';
import { siteForRequest } from './sites.ts';
import { flushOutbox, isNewChat, notifyOnly } from './telegram.ts';

export type Session = {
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
  last_message: string;
};

function publicSession(s: Session) {
  const { token_hash, origin, ...safe } = s;
  return safe;
}

export async function createSession(c: Context<HonoEnv>) {
  const r = c.req.raw;
  const url = new URL(r.url);
  const origin = r.headers.get('Origin') || url.origin;
  const data = await body(r);
  const site = await siteForRequest(c.env, data.siteId, origin);
  if (!site) throw new HttpError(403, 'This website is not allowed.');
  const name = text(data.name, 'Name', 80);
  const email = text(data.email, 'Email', 254, true);
  let pageUrl = text(data.pageUrl, 'Page URL', 2048, true);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new HttpError(400, 'Enter a valid email.');
  if (pageUrl) {
    try {
      const page = new URL(pageUrl);
      if (page.origin !== origin || page.username || page.password) throw new Error();
      page.search = '';
      page.hash = '';
      pageUrl = page.href;
    } catch {
      throw new HttpError(400, 'Page URL must match the website.');
    }
  }
  await visitorBudget(c.env, `create:${r.headers.get('CF-Connecting-IP') || 'local'}`, 10, 3600);
  const id = crypto.randomUUID();
  const token = crypto.randomUUID() + crypto.randomUUID();
  const now = Date.now();
  await c.env.DB.prepare(
    'INSERT INTO sessions(id,token_hash,site_id,origin,name,email,page_url,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
  )
    .bind(id, await hash(token), site.id, origin, name, email, pageUrl, now, now)
    .run();
  c.executionCtx.waitUntil(publish(c.env, id));
  return json({ id, token, status: 'open' }, 201);
}

export async function loadSession(c: Context<HonoEnv>, admin: boolean): Promise<Session> {
  const id = c.req.param('id') || '';
  const s = await c.env.DB.prepare('SELECT * FROM sessions WHERE id=?').bind(id).first<Session>();
  if (!s) throw new HttpError(404, 'Conversation not found.');
  if (!admin) {
    const url = new URL(c.req.url);
    const origin = c.req.raw.headers.get('Origin') || url.origin;
    if (!(await equal(await hash(bearer(c.req.raw)), s.token_hash)) || origin !== s.origin)
      throw new HttpError(401, 'Invalid conversation credentials.');
  }
  return s;
}

export async function listSessions(c: Context<HonoEnv>) {
  const rows = await c.env.DB.prepare(
    `SELECT ${SUMMARY} FROM sessions ORDER BY updated_at DESC LIMIT 200`,
  ).all();
  return json({ sessions: rows.results });
}

type MessageRow = {
  id: string;
  role: string;
  body: string;
  created_at: number;
  attachment_name: string | null;
  attachment_mime: string | null;
  attachment_size: number | null;
};

export async function listMessages(c: Context<HonoEnv>, admin: boolean) {
  const s = await loadSession(c, admin);
  const url = new URL(c.req.url);
  // Clients pass ?after= to read only new rows; a full load returns the most recent messages.
  const after = Number(url.searchParams.get('after') || 0);
  if (!Number.isSafeInteger(after)) throw new HttpError(400, 'Invalid after value.');
  const messages = await c.env.DB.prepare(
    'SELECT * FROM (SELECT id,role,body,created_at,attachment_name,attachment_mime,attachment_size,rowid AS position FROM messages WHERE session_id=? AND created_at>=? ORDER BY created_at DESC,rowid DESC LIMIT ?) ORDER BY created_at,position',
  )
    .bind(s.id, after, admin ? 1000 : 200)
    .all<MessageRow>();
  return json({
    session: publicSession(s),
    messages: messages.results.map((m) => ({
      id: m.id,
      role: m.role,
      body: m.body,
      created_at: m.created_at,
      ...(m.attachment_name !== null
        ? {
            attachment: {
              name: m.attachment_name,
              mime: m.attachment_mime,
              size: m.attachment_size,
              url: `/api/${admin ? 'admin/' : ''}sessions/${s.id}/attachments/${m.id}`,
            },
          }
        : {}),
    })),
  });
}

export async function postMessage(c: Context<HonoEnv>, admin: boolean) {
  const s = await loadSession(c, admin);
  const data = await body(c.req.raw);
  const content = text(data.body, 'Message', MAX_MESSAGE);
  const clientId = text(data.clientId, 'Message ID', 100);
  if (!/^[\w-]+$/.test(clientId)) throw new HttpError(400, 'Invalid message ID.');
  const id = crypto.randomUUID();
  const now = Date.now();
  const role = admin ? 'agent' : 'visitor';
  const key = `${role}:${clientId}`;
  const existing = await c.env.DB.prepare(
    'SELECT id FROM messages WHERE session_id=? AND client_id=?',
  )
    .bind(s.id, key)
    .first();
  if (existing) return json({ ok: true });
  if (!admin) await visitorBudget(c.env, `message:${s.id}`, 30, 60);
  const quiet = notifyOnly(c.env);
  const newChat = !admin && quiet ? await isNewChat(c.env, s) : false;
  const announce = !admin;
  const statements = [
    c.env.DB.prepare(
      'INSERT OR IGNORE INTO messages(id,session_id,role,body,created_at,client_id) VALUES(?,?,?,?,?,?)',
    ).bind(id, s.id, role, content, now, key),
    c.env.DB.prepare(
      'UPDATE sessions SET status=?,updated_at=?,last_message=? WHERE id=? AND EXISTS(SELECT 1 FROM messages WHERE id=?)',
    ).bind(admin ? 'pending' : 'open', now, preview(content), s.id, id),
  ];
  if (announce)
    statements.push(
      c.env.DB.prepare(
        'INSERT OR IGNORE INTO telegram_outbox(message_id,new_chat) SELECT id,? FROM messages WHERE id=?',
      ).bind(newChat ? 1 : 0, id),
    );
  const results = await c.env.DB.batch(statements);
  if (results[0]?.meta.changes) c.executionCtx.waitUntil(publish(c.env, s.id, id));
  if (announce) c.executionCtx.waitUntil(flushOutbox(c.env));
  return json({ ok: true });
}

export async function updateSessionStatus(c: Context<HonoEnv>) {
  const s = await loadSession(c, true);
  const data = await body(c.req.raw);
  const parsed = sessionStatus.safeParse(data.status);
  if (!parsed.success) throw new HttpError(400, 'Invalid status.');
  const changes = [
    c.env.DB.prepare('UPDATE sessions SET status=?,updated_at=? WHERE id=?').bind(
      parsed.data,
      Date.now(),
      s.id,
    ),
  ];
  if (parsed.data === 'resolved')
    changes.push(
      c.env.DB.prepare('DELETE FROM telegram_active_sessions WHERE session_id=?').bind(s.id),
    );
  await c.env.DB.batch(changes);
  c.executionCtx.waitUntil(publish(c.env, s.id));
  return json({ ok: true });
}

export async function uploadAttachmentHandler(c: Context<HonoEnv>, admin: boolean) {
  const s = await loadSession(c, admin);
  return uploadAttachment(c.req.raw, c.env, s, admin, c.executionCtx);
}

export async function downloadAttachmentHandler(c: Context<HonoEnv>, admin: boolean) {
  const s = await loadSession(c, admin);
  const messageId = c.req.param('messageId') || '';
  return downloadAttachment(c.env, s.id, messageId);
}

export async function visitorLive(c: Context<HonoEnv>) {
  const s = await loadSession(c, false);
  if (!isUpgrade(c.req.raw)) throw new HttpError(404, 'Endpoint not found.');
  return connectLive(c.env, `s:${s.id}`);
}
