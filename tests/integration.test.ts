import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { after, before, beforeEach, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

const ORIGIN = 'https://shop.example';
const OTHER = 'https://other.example';
const ADMIN = 'integration-admin-token-at-least-32-characters';
const SECRET = 'integration-webhook-secret';
const CHAT = '-100123';
const AGENT = 42;
type Session = { id: string; token: string; status: string };
let mf: Miniflare;
let db: Awaited<ReturnType<Miniflare['getD1Database']>>;
let sent: { id: number; payload: any }[] = [];
let apiCalls: { method: string; payload: any }[] = [];
let failDocument = false;
let rejectPhoto = false;
let animationAsDocument = false;
let filePath = 'documents/private-file.html';
let fileRedirect = false;
let nextTelegramId = 1000;
let nextIP = 0;
let rateLimitSendMessage: number | null = null;

async function request(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    raw?: string;
    token?: string;
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    'CF-Connecting-IP': `192.0.2.${++nextIP}`,
    ...options.headers,
  };
  if (options.origin !== null) headers.Origin = options.origin ?? ORIGIN;
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined || options.raw !== undefined)
    headers['Content-Type'] ??= 'application/json';
  return mf.dispatchFetch(`https://worker.example${path}`, {
    method:
      options.method ?? (options.body !== undefined || options.raw !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
}
async function create(name = 'Visitor', origin = ORIGIN): Promise<Session> {
  const response = await request('/api/sessions', {
    origin,
    body: { siteId: origin === OTHER ? 'other' : 'shop', name, pageUrl: `${origin}/product` },
  });
  assert.equal(response.status, 201, await response.clone().text());
  return response.json() as Promise<Session>;
}
const messagesPath = (s: Session, admin = false) =>
  `/api/${admin ? 'admin/' : ''}sessions/${s.id}/messages`;
async function send(s: Session, clientId: string, body = 'Hello', admin = false) {
  return request(messagesPath(s, admin), {
    token: admin ? ADMIN : s.token,
    body: { clientId, body },
  });
}
async function history(s: Session) {
  const response = await request(messagesPath(s), { token: s.token });
  assert.equal(response.status, 200);
  return response.json() as Promise<any>;
}
async function status(s: Session, value: string) {
  return request(`/api/admin/sessions/${s.id}`, {
    method: 'PATCH',
    token: ADMIN,
    body: { status: value },
  });
}
async function eventually(check: () => Promise<boolean>) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(20);
  }
  assert.fail('Background Worker operation did not finish within 5 seconds');
}
async function delivered(s: Session, clientId = 'telegram-outbound') {
  assert.equal((await send(s, clientId)).status, 200);
  await eventually(
    async () =>
      !(await db.prepare("SELECT 1 FROM telegram_outbox WHERE state='pending' LIMIT 1").first()),
  );
  const route = await db
    .prepare(
      'SELECT telegram_message_id FROM telegram_routes WHERE session_id=? ORDER BY telegram_message_id DESC LIMIT 1',
    )
    .bind(s.id)
    .first<any>();
  assert.ok(route);
  return route.telegram_message_id as number;
}
function update(
  id: number,
  replyTo: number,
  text = 'Agent response',
  changes: Record<string, unknown> = {},
) {
  return {
    update_id: id,
    message: {
      message_id: id + 10000,
      chat: { id: Number(CHAT) },
      from: { id: AGENT, is_bot: false },
      reply_to_message: { message_id: replyTo },
      text,
      ...changes,
    },
  };
}
async function webhook(payload: unknown, secret = SECRET) {
  return request('/api/telegram/webhook', {
    body: payload,
    headers: { 'X-Telegram-Bot-Api-Secret-Token': secret },
  });
}

function plain(id: number, text: string, agent = AGENT) {
  return {
    update_id: id,
    message: {
      message_id: id + 10000,
      chat: { id: Number(CHAT) },
      from: { id: agent, is_bot: false },
      text,
    },
  };
}
function callbackUpdate(id: number, data: string, agent = AGENT, chat = Number(CHAT)) {
  return {
    update_id: id,
    callback_query: {
      id: `callback-${id}`,
      from: { id: agent, is_bot: false },
      message: { message_id: id + 20000, chat: { id: chat } },
      data,
    },
  };
}
async function callback(id: number, data: string, agent = AGENT) {
  const r = await webhook(callbackUpdate(id, data, agent));
  assert.equal(r.status, 200, await r.clone().text());
}
const attachmentsPath = (s: Session, admin = false) =>
  `/api/${admin ? 'admin/' : ''}sessions/${s.id}/attachments`;
async function upload(
  s: Session,
  clientId: string,
  options: {
    admin?: boolean;
    token?: string;
    origin?: string;
    caption?: string;
    size?: number;
    mime?: string;
    omitFile?: boolean;
    clientId?: string;
  } = {},
) {
  const form = new FormData();
  if (!options.omitFile)
    form.append(
      'file',
      new Blob([new Uint8Array(options.size ?? 5)], { type: options.mime ?? 'text/html' }),
      options.mime ? 'proof.png' : 'proof.html',
    );
  form.append('clientId', options.clientId ?? clientId);
  if (options.caption !== undefined) form.append('caption', options.caption);
  // Serialize through Node's native Request first: Miniflare uses a separate undici realm.
  const encoded = new Request(`https://worker.example${attachmentsPath(s, options.admin)}`, {
    method: 'POST',
    body: form,
  });
  return mf.dispatchFetch(encoded.url, {
    method: 'POST',
    headers: {
      'Content-Type': encoded.headers.get('Content-Type')!,
      Origin: options.origin ?? ORIGIN,
      Authorization: `Bearer ${options.token ?? (options.admin ? ADMIN : s.token)}`,
      'CF-Connecting-IP': `192.0.2.${++nextIP}`,
    },
    body: await encoded.arrayBuffer(),
  });
}

describe('actual Worker HTTP integration (workerd + D1)', { concurrency: false }, () => {
  async function start(extra: Record<string, string> = {}) {
    const bundled = await build({
      entryPoints: [fileURLToPath(new URL('../src/worker/index.ts', import.meta.url))],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      external: ['cloudflare:workers'],
      write: false,
    });
    const output = bundled.outputFiles[0];
    if (!output) throw new Error('esbuild produced no output');
    const script = output.text;
    mf = new Miniflare(
      convertV4MiniflareOptions({
        modules: true,
        script,
        compatibilityDate: '2026-06-01',
        d1Databases: ['DB'],
        durableObjects: { HUB: { className: 'LiveHub', useSQLite: true } },
        bindings: {
          SITES: JSON.stringify([
            { id: 'shop', name: 'Shop', origins: [ORIGIN] },
            { id: 'other', name: 'Other', origins: [OTHER] },
          ]),
          ADMIN_TOKEN: ADMIN,
          TELEGRAM_BOT_TOKEN: 'test-bot',
          TELEGRAM_CHAT_ID: CHAT,
          TELEGRAM_WEBHOOK_SECRET: SECRET,
          TELEGRAM_AGENT_IDS: `${AGENT},44`,
          TELEGRAM_MODE: 'chat',
          ...extra,
        },
        serviceBindings: { ASSETS: async () => new Response('fake static asset') },
        outboundService: async (r) => {
          const url = new URL(r.url);
          assert.equal(url.hostname, 'api.telegram.org');
          if (url.pathname.startsWith('/file/bottest-bot/')) {
            apiCalls.push({ method: 'file', payload: url.pathname });
            if (fileRedirect)
              return new Response(null, {
                status: 302,
                headers: { Location: 'https://evil.example/stolen' },
              });
            return new Response('<script>alert(1)</script>', {
              headers: { 'Content-Type': 'text/html' },
            });
          }
          assert.equal(r.method, 'POST');
          const method = url.pathname.split('/').at(-1)!;
          const payload = r.headers.get('content-type')?.includes('multipart/form-data')
            ? Object.fromEntries(await r.formData())
            : await r.json();
          apiCalls.push({ method, payload });
          if (['sendVideo', 'sendAudio', 'sendVoice', 'sendAnimation'].includes(method)) {
            const field = {
              sendVideo: 'video',
              sendAudio: 'audio',
              sendVoice: 'voice',
              sendAnimation: 'animation',
            }[method]!;
            assert.ok(payload[field]);
            if (field === 'animation' && animationAsDocument)
              return Response.json({
                ok: true,
                result: {
                  message_id: ++nextTelegramId,
                  document: { file_id: 'gif-document', mime_type: 'image/gif', file_size: 100 },
                },
              });
            return Response.json({
              ok: true,
              result: {
                message_id: ++nextTelegramId,
                [field]: {
                  file_id: `native-${field}`,
                  file_size: 100,
                  mime_type: field === 'animation' ? 'video/mp4' : payload[field].type,
                },
              },
            });
          }
          if (method === 'sendPhoto' && rejectPhoto)
            return Response.json({ ok: false }, { status: 400 });
          if (method === 'sendPhoto')
            return Response.json({
              ok: true,
              result: {
                message_id: ++nextTelegramId,
                photo: [
                  { file_id: 'small-photo', file_size: 50 },
                  { file_id: 'large-photo', file_size: 100 },
                ],
              },
            });
          if (method === 'sendDocument' && failDocument)
            return Response.json({ ok: false }, { status: 502 });
          if (method === 'sendMessage' && rateLimitSendMessage !== null) {
            const retryAfter = rateLimitSendMessage;
            rateLimitSendMessage = null;
            return Response.json(
              { ok: false, error_code: 429, parameters: { retry_after: retryAfter } },
              { status: 429 },
            );
          }
          if (method === 'answerCallbackQuery') return Response.json({ ok: true, result: true });
          if (method === 'getFile')
            return Response.json({
              ok: true,
              result: { file_id: payload.file_id, file_path: filePath },
            });
          assert.ok(
            ['sendMessage', 'sendDocument', 'editMessageReplyMarkup'].includes(method),
            `Unexpected Telegram API: ${method}`,
          );
          const id = ++nextTelegramId;
          if (method === 'sendMessage') sent.push({ id, payload });
          return Response.json({
            ok: true,
            result: {
              message_id: id,
              document: { file_id: `private-file-${id}`, file_unique_id: `unique-${id}` },
            },
          });
        },
      }),
    );
    db = await mf.getD1Database('DB');
    const directory = new URL('../migrations/', import.meta.url);
    for (const file of (await readdir(directory)).filter((x) => x.endsWith('.sql')).sort()) {
      const sql = await readFile(new URL(file, directory), 'utf8');
      await db.exec(sql);
    }
  }
  before(() => start());
  beforeEach(async () => {
    // All tests drain visitor outbox work before returning, so cleanup cannot race waitUntil.
    await eventually(
      async () =>
        !(await db.prepare("SELECT 1 FROM telegram_outbox WHERE state='pending' LIMIT 1").first()),
    );
    for (const table of [
      'telegram_active_sessions',
      'attachment_uploads',
      'telegram_updates',
      'telegram_routes',
      'telegram_outbox',
      'messages',
      'sessions',
      'rate_limits',
    ])
      await db.prepare(`DELETE FROM ${table}`).run();
    sent = [];
    apiCalls = [];
    rateLimitSendMessage = null;
    failDocument = false;
    rejectPhoto = false;
    animationAsDocument = false;
    filePath = 'documents/private-file.html';
    fileRedirect = false;
  });
  after(async () => {
    await mf?.dispose();
  });

  it('strips query strings and fragments before storing visitor page URLs', async () => {
    const response = await request('/api/sessions', {
      body: { siteId: 'shop', name: 'Visitor', pageUrl: ORIGIN + '/product?token=private#secret' },
    });
    assert.equal(response.status, 201);
    const session = (await response.json()) as any;
    const row = await db
      .prepare('SELECT page_url FROM sessions WHERE id=?')
      .bind(session.id)
      .first<any>();
    assert.equal(row.page_url, ORIGIN + '/product');
  });

  it('serves widget JavaScript as UTF-8 on sites using other encodings', async () => {
    // Static files bypass the Worker so they never use the request quota.
    const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8');
    assert.match(
      headers,
      /\/widget\.js\s+! Content-Type\s+Content-Type: text\/javascript; charset=utf-8/,
    );
    const config = await readFile(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
    assert.match(config, /"run_worker_first": \["\/api\/\*"\]/);
  });

  it('renders visitor and dashboard image uploads as Telegram photos with JPEG preview metadata', async () => {
    const s = await create();
    for (const admin of [false, true]) {
      const response = await upload(s, `photo-${admin}`, { admin, mime: 'image/png' });
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal((await upload(s, `photo-${admin}`, { admin, mime: 'image/png' })).status, 200);
    }
    const calls = apiCalls.filter((x) => x.method === 'sendPhoto');
    assert.equal(calls.length, 2);
    assert.ok(calls.every((x) => x.payload.photo && !x.payload.document && x.payload.reply_markup));
    const rows = (await history(s)).messages;
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((m: any) => m.role),
      ['visitor', 'agent'],
    );
    for (const row of rows) {
      assert.equal(row.attachment.mime, 'image/jpeg');
      assert.equal(row.attachment.name, 'proof.jpg');
      assert.equal(row.attachment.size, 100);
    }
    const stored = await db.prepare('SELECT attachment_file_id FROM messages').all<any>();
    assert.ok(stored.results.every((r: any) => r.attachment_file_id === 'large-photo'));
  });

  it('falls back to documents on explicit Telegram photo rejection without losing web image previews', async () => {
    const s = await create();
    rejectPhoto = true;
    assert.equal((await upload(s, 'rejected-photo', { mime: 'image/png' })).status, 200);
    assert.deepEqual(
      apiCalls.filter((x) => ['sendPhoto', 'sendDocument'].includes(x.method)).map((x) => x.method),
      ['sendPhoto', 'sendDocument'],
    );
    assert.equal((await history(s)).messages[0].attachment.mime, 'image/png');
  });

  it('sends video, music, voice and animations as native Telegram media while keeping documents', async () => {
    const s = await create();
    for (const [mime, method] of [
      ['video/mp4', 'sendVideo'],
      ['audio/mpeg', 'sendAudio'],
      ['audio/mp4', 'sendAudio'],
      ['audio/ogg', 'sendVoice'],
      ['image/gif', 'sendAnimation'],
      ['application/pdf', 'sendDocument'],
    ]) {
      const before = apiCalls.length;
      const r = await upload(s, method + mime.replace(/\W/g, ''), { mime });
      assert.equal(r.status, 200, await r.clone().text());
      assert.equal(apiCalls[before].method, method);
    }
    const rows = (await history(s)).messages;
    assert.equal(rows.length, 6);
    assert.equal(rows[4].attachment.mime, 'video/mp4');
    assert.equal(rows[4].attachment.name, 'proof.mp4');
    assert.equal(rows[5].attachment.mime, 'application/pdf');
  });

  it('preserves GIF image metadata when Telegram accepts sendAnimation but returns a document', async () => {
    const s = await create();
    animationAsDocument = true;
    assert.equal((await upload(s, 'gif-document', { mime: 'image/gif' })).status, 200);
    assert.equal(apiCalls[0].method, 'sendAnimation');
    const attachment = (await history(s)).messages[0].attachment;
    assert.equal(attachment.mime, 'image/gif');
    assert.equal(attachment.name, 'proof.png');
    assert.equal(attachment.size, 100);
  });

  it('creates sessions only for the configured site/origin and emits scoped CORS', async () => {
    const s = await create();
    assert.equal(s.status, 'open');
    assert.ok(s.token.length >= 64);
    const stored = await db.prepare('SELECT * FROM sessions WHERE id=?').bind(s.id).first<any>();
    assert.notEqual(stored.token_hash, s.token);
    assert.match(stored.token_hash, /^[a-f0-9]{64}$/);
    for (const origin of [null, 'https://evil.example', OTHER, `${ORIGIN}.evil.example`]) {
      const r = await request('/api/sessions', {
        origin,
        body: { siteId: 'shop', name: 'Visitor' },
      });
      assert.equal(r.status, 403);
      if (origin !== OTHER) assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
    }
    assert.equal(
      (await request('/api/sessions', { body: { siteId: 'missing', name: 'Visitor' } })).status,
      403,
    );
    const preflight = await request('/api/sessions', { method: 'OPTIONS' });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), ORIGIN);
    assert.match(preflight.headers.get('Access-Control-Allow-Headers')!, /Authorization/);
    assert.equal((await request('/')).status, 200);
  });

  it('authenticates same-origin widget GET requests when browsers omit the Origin header', async () => {
    const created = await mf.dispatchFetch(`${ORIGIN}/api/sessions`, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        siteId: 'shop',
        name: 'Same-origin visitor',
        pageUrl: `${ORIGIN}/product`,
      }),
    });
    assert.equal(created.status, 201);
    const session = (await created.json()) as Session;
    const headers = { Authorization: `Bearer ${session.token}` };
    const response = await mf.dispatchFetch(`${ORIGIN}${messagesPath(session)}`, { headers });
    assert.equal(response.status, 200);
    const result = (await response.json()) as any;
    assert.equal(result.session.id, session.id);
    assert.deepEqual(result.messages, []);
    // The fallback must not weaken cross-origin credentials or accept a mismatched host.
    assert.equal(
      (await mf.dispatchFetch(`${OTHER}${messagesPath(session)}`, { headers })).status,
      401,
    );
    assert.equal(
      (
        await mf.dispatchFetch(`${ORIGIN}${messagesPath(session)}`, {
          headers: { ...headers, Origin: OTHER },
        })
      ).status,
      401,
    );
    assert.equal((await mf.dispatchFetch(`${ORIGIN}${messagesPath(session)}`)).status, 401);
  });

  it('isolates two visitor sessions and rejects missing/wrong admin authentication', async () => {
    const a = await create('Alice'),
      b = await create('Bob');
    await delivered(a);
    assert.equal((await history(b)).messages.length, 0);
    for (const method of ['GET', 'POST']) {
      const body = method === 'POST' ? { body: 'stolen', clientId: 'stolen' } : undefined;
      assert.equal((await request(messagesPath(a), { method, body, token: b.token })).status, 401);
      assert.equal(
        (await request(messagesPath(a), { method, body, token: a.token, origin: OTHER })).status,
        401,
      );
      assert.equal((await request(messagesPath(a), { method, body })).status, 401);
    }
    for (const token of [undefined, 'wrong-token'])
      for (const path of ['/api/admin/config', '/api/admin/sessions', messagesPath(a, true)])
        assert.equal((await request(path, { token })).status, 401);
    assert.equal(
      (
        await request(`/api/admin/sessions/${a.id}`, {
          method: 'PATCH',
          token: 'wrong',
          body: { status: 'resolved' },
        })
      ).status,
      401,
    );
    const config = await request('/api/admin/config', { token: ADMIN });
    assert.equal(config.status, 200);
    const configBody = (await config.json()) as any;
    assert.equal(configBody.telegram.configured, true);
    assert.equal(configBody.telegram.mode, 'chat');
    assert.equal(configBody.publicUrl, '');
    assert.equal(configBody.usage.dailyVisitorLimit, 3000);
    assert.equal(configBody.usage.retentionDays, 90);
    const list = await request('/api/admin/sessions', { token: ADMIN });
    assert.equal(((await list.json()) as any).sessions.length, 2);
    const h = await history(a);
    assert.equal(h.session.token_hash, undefined);
    assert.equal(h.session.origin, undefined);
  });

  it('deduplicates messages per session and role, marks agent replies pending, and reopens resolved conversations', async () => {
    const a = await create(),
      b = await create();
    await delivered(a, 'same');
    assert.equal((await send(a, 'same', 'Changed duplicate')).status, 200);
    assert.equal((await history(a)).messages.length, 1);
    assert.equal((await history(a)).messages[0].body, 'Hello');
    assert.equal(sent.length, 1);
    assert.equal((await send(a, 'same', 'Agent answer', true)).status, 200);
    assert.equal((await history(a)).session.status, 'pending');
    assert.deepEqual(
      (await history(a)).messages.map((m: any) => m.role),
      ['visitor', 'agent'],
    );
    assert.equal((await status(a, 'resolved')).status, 200);
    assert.equal((await send(a, 'same', 'Retry', true)).status, 200);
    assert.equal(
      (await history(a)).session.status,
      'resolved',
      'duplicate agent reply must not change status',
    );
    assert.equal((await send(a, 'same')).status, 200);
    assert.equal(
      (await history(a)).session.status,
      'resolved',
      'duplicate visitor message must not reopen',
    );
    await delivered(a, 'new-message');
    assert.equal((await history(a)).session.status, 'open');
    await delivered(b, 'same');
    assert.equal((await history(b)).messages.length, 1);
    assert.equal((await status(a, 'invalid')).status, 400);
  });

  it('handles simultaneous visitor retries atomically without duplicate messages or Telegram sends', async () => {
    const s = await create();
    const responses = await Promise.all([
      send(s, 'concurrent'),
      send(s, 'concurrent'),
      send(s, 'concurrent'),
    ]);
    assert.deepEqual(
      responses.map((r) => r.status),
      [200, 200, 200],
    );
    await eventually(
      async () =>
        !(await db.prepare("SELECT 1 FROM telegram_outbox WHERE state='pending' LIMIT 1").first()),
    );
    assert.equal((await history(s)).messages.length, 1);
    assert.equal(sent.length, 1);
    assert.equal(
      (await db.prepare('SELECT COUNT(*) AS n FROM telegram_routes').first<any>())!.n,
      1,
    );
  });

  it('sends Telegram messages with persistent per-conversation routing and follows reply chains', async () => {
    const a = await create('Alice'),
      b = await create('Bob');
    const routeA = await delivered(a),
      routeB = await delivered(b);
    assert.notEqual(routeA, routeB);
    assert.equal(sent[0].payload.chat_id, CHAT);
    assert.match(sent[0].payload.text, /Alice • shop/);
    assert.ok(sent[0].payload.text.includes(a.id.slice(0, 8)));
    assert.ok(
      sent[0].payload.reply_markup.inline_keyboard
        .flat()
        .some((b: any) => b.callback_data === `connect:${a.id}`),
    );
    assert.equal((await webhook(update(1, routeA))).status, 200);
    assert.equal((await history(a)).session.status, 'pending');
    assert.equal((await history(a)).messages.at(-1).body, 'Agent response');
    assert.equal((await history(b)).messages.length, 1);
    assert.equal((await webhook(update(2, routeB, 'For Bob'))).status, 200);
    assert.equal((await history(b)).messages.at(-1).body, 'For Bob');
    assert.equal((await webhook(update(3, 10001, 'Chained response'))).status, 200);
    assert.equal((await history(a)).messages.at(-1).body, 'Chained response');
    assert.equal(sent.length, 2, 'agent replies are not echoed to Telegram');
  });

  it('enforces Telegram secret, chat, user, bot and reply-route restrictions', async () => {
    const s = await create(),
      route = await delivered(s);
    for (const secret of ['', 'wrong'])
      assert.equal((await webhook(update(10, route), secret)).status, 401);
    const ignored = [
      update(11, route, 'bad chat', { chat: { id: 999 } }),
      update(12, route, 'bad user', { from: { id: 43 } }),
      update(13, route, 'bot', { from: { id: AGENT, is_bot: true } }),
      update(14, route, 'no sender', { from: undefined }),
      update(15, 999999),
      update(16, route, 'no reply', { reply_to_message: undefined }),
      update(17, route, 'not text', { text: undefined }),
      { update_id: 18 },
    ];
    for (const payload of ignored) assert.equal((await webhook(payload)).status, 200);
    assert.equal((await history(s)).messages.length, 1);
    assert.ok(
      sent.some((m) => m.payload.reply_markup?.inline_keyboard),
      'unselected replies offer a chat menu',
    );
  });

  it('deduplicates Telegram updates and routes status commands without inserting messages', async () => {
    const s = await create(),
      route = await delivered(s);
    const reply = update(20, route);
    const responses = await Promise.all([webhook(reply), webhook(reply)]);
    assert.deepEqual(
      responses.map((r) => r.status),
      [200, 200],
    );
    assert.equal((await history(s)).messages.length, 2);
    for (const [id, command, expected] of [
      [21, '/resolve', 'resolved'],
      [22, '/open', 'open'],
      [23, '/pending', 'pending'],
    ] as const) {
      assert.equal((await webhook(update(id, route, ` ${command} `))).status, 200);
      assert.equal((await history(s)).session.status, expected);
      assert.equal((await history(s)).messages.length, 2);
    }
    assert.equal((await status(s, 'resolved')).status, 200);
    assert.equal((await webhook(reply)).status, 200);
    assert.equal(
      (await history(s)).session.status,
      'resolved',
      'duplicate reply cannot reset status',
    );
    assert.equal((await webhook(update(22, route, '/open'))).status, 200);
    assert.equal(
      (await history(s)).session.status,
      'resolved',
      'duplicate command cannot reset status',
    );
  });

  it('treats JavaScript prototype property names as Telegram reply text, not status commands', async () => {
    const s = await create(),
      route = await delivered(s);
    for (const [i, text] of ['constructor', '__proto__', 'toString'].entries()) {
      assert.equal((await webhook(update(50 + i, route, text))).status, 200);
      assert.equal((await history(s)).messages.at(-1).body, text);
      assert.equal((await history(s)).session.status, 'pending');
    }
  });

  it('rejects invalid JSON, content types, oversized bodies and invalid visitor fields', async () => {
    assert.equal((await request('/api/sessions', { raw: '{' })).status, 400);
    assert.equal(
      (await request('/api/sessions', { raw: '{}', headers: { 'Content-Type': 'text/plain' } }))
        .status,
      415,
    );
    assert.equal((await request('/api/sessions', { raw: 'x'.repeat(16385) })).status, 413);
    for (const fields of [
      { name: '' },
      { name: 12 },
      { name: 'x'.repeat(81) },
      { email: 'bad' },
      { email: 'x'.repeat(255) },
      { pageUrl: 'not-url' },
      { pageUrl: `${OTHER}/page` },
      { pageUrl: `${ORIGIN}/${'x'.repeat(2048)}` },
    ]) {
      assert.equal(
        (await request('/api/sessions', { body: { siteId: 'shop', name: 'Valid', ...fields } }))
          .status,
        400,
      );
    }
    const s = await create();
    for (const fields of [
      { body: '' },
      { body: 42 },
      { body: 'x'.repeat(3001) },
      { clientId: '' },
      { clientId: 'bad id' },
      { clientId: 'x'.repeat(101) },
    ])
      assert.equal(
        (
          await request(messagesPath(s), {
            token: s.token,
            body: { body: 'Hello', clientId: 'valid', ...fields },
          })
        ).status,
        400,
      );
    assert.equal((await webhook({ update_id: 'bad' })).status, 400);
    assert.equal((await webhook({ update_id: Number.MAX_SAFE_INTEGER + 1 })).status, 400);
    assert.equal((await request('/api/not-found')).status, 404);
    assert.equal(
      (
        await request('/api/sessions/00000000-0000-0000-0000-000000000000/messages', {
          token: s.token,
        })
      ).status,
      404,
    );
    await delivered(s);
    const route = sent[0].id;
    assert.equal((await webhook(update(30, route, 'x'.repeat(4097)))).status, 400);
    assert.equal((await webhook(update(31, route, '   '))).status, 400);
    assert.equal((await webhook(update(32, route, 'x'.repeat(4096)))).status, 200);
  });

  it('rejects null and non-object JSON payloads instead of returning server errors', async () => {
    const s = await create();
    for (const body of [null, [], 'string', 42, true]) {
      assert.equal((await request('/api/sessions', { body })).status, 400);
      assert.equal((await request(messagesPath(s), { token: s.token, body })).status, 400);
      assert.equal(
        (await request(`/api/admin/sessions/${s.id}`, { method: 'PATCH', token: ADMIN, body }))
          .status,
        400,
      );
      assert.equal((await webhook(body)).status, 400);
    }
  });

  it('accepts maximum message and client ID lengths and enforces create/message/admin rate limits', async () => {
    const headers = { 'CF-Connecting-IP': '198.51.100.1' };
    for (let i = 0; i < 10; i++)
      assert.equal(
        (
          await request('/api/sessions', {
            headers,
            body: { siteId: 'shop', name: 'x'.repeat(80) },
          })
        ).status,
        201,
      );
    assert.equal(
      (await request('/api/sessions', { headers, body: { siteId: 'shop', name: 'Visitor' } }))
        .status,
      429,
    );
    const s = await create();
    const clientId = 'x'.repeat(100);
    assert.equal((await send(s, clientId, 'x'.repeat(3000))).status, 200);
    assert.equal((await send(s, clientId)).status, 200, 'retries are free');
    let messagesLimited = false;
    for (let i = 0; i <= 60; i++) {
      const response = await send(s, `flood-${i}`);
      if (response.status === 429) {
        messagesLimited = true;
        break;
      }
      assert.equal(response.status, 200);
    }
    assert.ok(messagesLimited, 'visitor requests must hit the configured rate limit');
    const messageCounter = await db
      .prepare('SELECT MAX(count) AS n FROM rate_limits WHERE key LIKE ?')
      .bind(`message:${s.id}:%`)
      .first<any>();
    assert.equal(messageCounter!.n, 31, 'the 31st message request in a bucket is rejected');
    assert.equal((await send(s, clientId)).status, 200, 'retries never hit the limit');
    await eventually(async () => !(await db.prepare('SELECT 1 FROM telegram_outbox').first()));
    const adminHeaders = { 'CF-Connecting-IP': '198.51.100.2' };
    // Allow one wall-clock bucket rollover on slower machines, but verify the exact limit in D1.
    let limited = false;
    for (let i = 0; i <= 360; i++) {
      const response = await request('/api/admin/config', {
        token: 'invalid',
        headers: adminHeaders,
      });
      if (response.status === 429) {
        limited = true;
        break;
      }
      assert.equal(response.status, 401);
    }
    assert.ok(limited, 'admin requests must hit the configured rate limit');
    const counter = await db
      .prepare("SELECT MAX(count) AS n FROM rate_limits WHERE key LIKE 'admin:198.51.100.2:%'")
      .first<any>();
    assert.equal(counter!.n, 21, 'the 21st failed login in a bucket is rejected');
    assert.equal(
      (await request('/api/admin/config', { token: ADMIN, headers: adminHeaders })).status,
      200,
      'a valid token is never locked out',
    );
  });
  it('connects, switches and isolates per-agent selections with reply mapping taking precedence', async () => {
    const a = await create('Alice'),
      b = await create('Bob');
    const routeA = await delivered(a),
      routeB = await delivered(b);
    await callback(100, `connect:${a.id}`);
    await webhook(plain(101, 'Selected Alice'));
    assert.match(sent.at(-1)!.payload.text, /Sent to Alice/);
    const receipts = sent.length;
    await webhook(plain(101, 'Selected Alice'));
    assert.equal(sent.length, receipts, 'duplicate updates do not repeat destination receipts');
    assert.equal((await history(a)).messages.at(-1).body, 'Selected Alice');
    assert.equal((await history(b)).messages.length, 1);
    await webhook(plain(102, 'Other agent unselected', 44));
    assert.equal((await history(a)).messages.length, 2);
    await callback(103, `connect:${b.id}`, 44);
    await webhook(plain(104, 'Agent 44 Bob', 44));
    await webhook(update(105, routeB, 'Explicit Bob overrides Alice'));
    assert.equal((await history(b)).messages.at(-1).body, 'Explicit Bob overrides Alice');
    await webhook(update(109, 999999, 'Unknown reply must not fall back'));
    assert.equal((await history(a)).messages.length, 2);
    assert.equal((await history(b)).messages.length, 3);
    await callback(106, `connect:${b.id}`);
    await webhook(plain(107, 'Switched Bob'));
    assert.equal((await history(b)).messages.at(-1).body, 'Switched Bob');
    await webhook(update(108, routeA, 'Explicit Alice overrides Bob'));
    assert.equal((await history(a)).messages.at(-1).body, 'Explicit Alice overrides Bob');
    assert.ok(apiCalls.some((c) => c.method === 'answerCallbackQuery'));
  });

  it('shows menus without selection, supports start/chats/stop and expires selected conversations', async () => {
    const s = await create();
    for (const [i, text] of ['Unselected text', '/start', '/chats'].entries()) {
      const before = sent.length;
      await webhook(plain(120 + i, text));
      assert.ok(sent.length > before);
      assert.ok(
        sent
          .at(-1)!
          .payload.reply_markup.inline_keyboard.flat()
          .some((b: any) => b.callback_data === (text === '/start' ? 'chats' : `connect:${s.id}`)),
      );
    }
    assert.equal((await history(s)).messages.length, 0);
    await callback(123, `connect:${s.id}`);
    await webhook(plain(124, '/stop'));
    await webhook(plain(125, 'Stopped text'));
    assert.equal((await history(s)).messages.length, 0);
    await callback(126, `connect:${s.id}`);
    await db
      .prepare('UPDATE telegram_active_sessions SET expires_at=?')
      .bind(Date.now() - 1)
      .run();
    await webhook(plain(127, 'Expired text'));
    assert.equal((await history(s)).messages.length, 0);
  });

  it('authenticates callbacks and deduplicates connect/status actions', async () => {
    const a = await create(),
      b = await create();
    const valid = callbackUpdate(140, `connect:${a.id}`);
    for (const secret of ['', 'wrong']) assert.equal((await webhook(valid, secret)).status, 401);
    const attackers = [
      callbackUpdate(141, `connect:${a.id}`, 43),
      callbackUpdate(142, `connect:${a.id}`, AGENT, 999),
      {
        ...valid,
        update_id: 143,
        callback_query: { ...valid.callback_query, from: { id: AGENT, is_bot: true } },
      },
      { ...valid, update_id: 144, callback_query: { ...valid.callback_query, from: undefined } },
      callbackUpdate(145, 'connect:not-a-session'),
      callbackUpdate(146, 'connect:00000000-0000-0000-0000-000000000000'),
      callbackUpdate(147, `constructor:${a.id}`),
    ];
    for (const u of attackers) assert.equal((await webhook(u)).status, 200);
    assert.equal(
      (await db.prepare('SELECT COUNT(*) AS n FROM telegram_active_sessions').first<any>())!.n,
      0,
    );
    await webhook(valid);
    await callback(148, `connect:${b.id}`);
    await webhook(valid);
    await webhook(plain(149, 'Still Bob'));
    assert.equal((await history(a)).messages.length, 0);
    assert.equal((await history(b)).messages.at(-1).body, 'Still Bob');
    for (const [i, command, expected] of [
      [150, 'resolve', 'resolved'],
      [151, 'open', 'open'],
      [152, 'pending', 'pending'],
    ] as const) {
      await callback(i, `${command}:${a.id}`);
      assert.equal((await history(a)).session.status, expected);
    }
    await callback(150, `resolve:${a.id}`);
    assert.equal((await history(a)).session.status, 'pending');
    assert.equal((await history(a)).messages.length, 0);
  });

  it('uploads visitor/admin documents, deduplicates and exposes only protected attachment metadata', async () => {
    const s = await create();
    for (const admin of [false, true]) {
      const clientId = admin ? 'admin-file' : 'visitor-file';
      const response = await upload(s, clientId, { admin, caption: 'Attached proof' });
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal((await upload(s, clientId, { admin })).status, 200);
      const path = messagesPath(s, admin);
      const h = await request(path, { token: admin ? ADMIN : s.token });
      const raw = await h.text();
      assert.doesNotMatch(raw, /private-file|test-bot|api\.telegram\.org|file_id/);
      const m = JSON.parse(raw).messages.at(-1);
      assert.equal(m.role, admin ? 'agent' : 'visitor');
      assert.equal(m.body, 'Attached proof');
      assert.deepEqual(Object.keys(m.attachment).sort(), ['mime', 'name', 'size', 'url']);
      assert.equal(m.attachment.name, 'proof.html');
      assert.equal(m.attachment.mime, 'text/html');
      assert.equal(m.attachment.size, 5);
      assert.equal(
        m.attachment.url,
        `/api/${admin ? 'admin/' : ''}sessions/${s.id}/attachments/${m.id}`,
      );
    }
    assert.equal((await history(s)).messages.length, 2);
    assert.equal(apiCalls.filter((c) => c.method === 'sendDocument').length, 2);
  });

  it('rejects unauthenticated, cross-session and invalid/oversized uploads before Telegram I/O', async () => {
    const a = await create(),
      b = await create();
    for (const options of [
      { token: '' },
      { token: b.token },
      { origin: OTHER },
      { admin: true, token: '' },
      { admin: true, token: 'wrong' },
    ]) {
      assert.equal((await upload(a, 'forbidden', options)).status, 401);
    }
    assert.equal((await request(attachmentsPath(a), { token: a.token, body: {} })).status, 415);
    for (const options of [
      { omitFile: true },
      { size: 0 },
      { clientId: '' },
      { clientId: 'bad id' },
      { caption: 'x'.repeat(3001) },
    ]) {
      const r = await upload(a, 'invalid', options);
      assert.equal(r.status, 400, await r.clone().text());
    }
    assert.equal((await upload(a, 'too-large', { size: 10 * 1024 * 1024 + 1 })).status, 413);
    assert.equal(apiCalls.filter((c) => c.method === 'sendDocument').length, 0);
    assert.equal((await history(a)).messages.length, 0);
  });

  it('streams protected downloads without Telegram URL/token leakage and forces dangerous MIME downloads', async () => {
    const a = await create(),
      b = await create();
    assert.equal((await upload(a, 'download')).status, 200);
    const message = (await history(a)).messages[0];
    const url = message.attachment.url;
    for (const options of [{}, { token: b.token }, { token: a.token, origin: OTHER }])
      assert.equal((await request(url, options)).status, 401);
    assert.equal((await request(url.replace(a.id, b.id), { token: b.token })).status, 404);
    assert.equal((await request(url.replace('/api/', '/api/admin/'))).status, 401);
    assert.equal(apiCalls.filter((c) => c.method === 'getFile').length, 0);
    for (const admin of [false, true]) {
      const r = await request(admin ? url.replace('/api/', '/api/admin/') : url, {
        token: admin ? ADMIN : a.token,
      });
      assert.equal(
        r.status,
        200,
        `${await r.clone().text()} Calls: ${JSON.stringify(apiCalls.map((c) => ({ method: c.method, payload: c.method === 'sendDocument' ? 'upload' : c.payload })))}`,
      );
      assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.match(r.headers.get('Content-Disposition')!, /^attachment;/);
      assert.match(r.headers.get('Cache-Control')!, /no-store/);
      assert.equal(r.headers.get('Location'), null);
      assert.doesNotMatch(
        JSON.stringify([...r.headers]),
        /test-bot|api\.telegram\.org|private-file/,
      );
      assert.equal(await r.text(), '<script>alert(1)</script>');
    }
    assert.equal(apiCalls.filter((c) => c.method === 'getFile').length, 2);
    assert.equal(apiCalls.filter((c) => c.method === 'file').length, 2);
  });

  it('routes and deduplicates incoming document/photo/video/audio/voice/animation with reply overrides', async () => {
    const a = await create(),
      b = await create();
    const routeB = await delivered(b);
    const media = [
      {
        document: {
          file_id: 'in-doc',
          file_name: 'report.pdf',
          mime_type: 'application/pdf',
          file_size: 123,
        },
      },
      {
        photo: [
          { file_id: 'in-small', width: 10, height: 10, file_size: 20 },
          { file_id: 'in-large', width: 100, height: 100, file_size: 200 },
        ],
      },
      {
        video: {
          file_id: 'in-video',
          file_name: 'clip.mp4',
          mime_type: 'video/mp4',
          file_size: 300,
        },
      },
      {
        audio: {
          file_id: 'in-audio',
          file_name: 'sound.mp3',
          mime_type: 'audio/mpeg',
          file_size: 400,
        },
      },
      { voice: { file_id: 'in-voice', mime_type: 'audio/ogg', file_size: 500 } },
      {
        animation: {
          file_id: 'in-animation',
          file_name: 'animation.mp4',
          mime_type: 'video/mp4',
          file_size: 600,
        },
        document: { file_id: 'legacy-document', file_size: 600 },
      },
    ];
    await webhook({
      ...plain(200, ''),
      message: { ...plain(200, '').message, text: undefined, ...media[0] },
    });
    assert.equal((await history(a)).messages.length, 0);
    await callback(201, `connect:${a.id}`);
    for (const [i, attachment] of media.entries()) {
      const u = {
        update_id: 202 + i,
        message: {
          ...plain(202 + i, '').message,
          text: undefined,
          caption: `Media ${i}`,
          ...attachment,
        },
      };
      assert.equal((await webhook(u)).status, 200);
      assert.equal((await webhook(u)).status, 200);
      const h = await history(a),
        m = h.messages.at(-1);
      assert.equal(h.messages.length, i + 1);
      assert.equal(m.body, `Media ${i}`);
      assert.equal(m.role, 'agent');
      assert.ok(m.attachment.url.startsWith(attachmentsPath(a)));
      assert.doesNotMatch(JSON.stringify(m), /file_id|in-doc|in-large|in-video|in-audio|in-voice/);
    }
    assert.equal((await history(a)).messages[1].attachment.size, 200, 'largest photo is selected');
    await webhook(update(210, routeB, undefined as any, { text: undefined, ...media[0] }));
    assert.equal((await history(b)).messages.at(-1).attachment.name, 'report.pdf');
    assert.equal((await history(a)).messages.length, 6);
    assert.equal((await history(a)).messages[5].attachment.mime, 'video/mp4');
  });

  it('accepts the 10 MiB boundary and atomically deduplicates concurrent upload retries', async () => {
    const s = await create();
    const responses = await Promise.all([
      upload(s, 'concurrent-file'),
      upload(s, 'concurrent-file'),
      upload(s, 'concurrent-file'),
    ]);
    assert.ok(responses.some((r) => r.status === 200));
    assert.ok(responses.every((r) => [200, 409].includes(r.status)));
    assert.equal((await upload(s, 'concurrent-file')).status, 200);
    assert.equal(apiCalls.filter((c) => c.method === 'sendDocument').length, 1);
    assert.equal((await history(s)).messages.length, 1);
    assert.equal((await upload(s, 'maximum-file', { size: 10 * 1024 * 1024 })).status, 200);
    assert.equal((await history(s)).messages.at(-1).attachment.size, 10 * 1024 * 1024);
  });

  it('does not persist failed Telegram uploads and releases claims for safe retries', async () => {
    const s = await create();
    failDocument = true;
    const failed = await upload(s, 'retry-file');
    assert.equal(failed.status, 502);
    assert.doesNotMatch(await failed.text(), /test-bot|api\.telegram\.org/);
    assert.equal((await history(s)).messages.length, 0);
    assert.equal(
      (await db.prepare('SELECT COUNT(*) AS n FROM attachment_uploads').first<any>())!.n,
      0,
    );
    failDocument = false;
    rejectPhoto = false;
    animationAsDocument = false;
    assert.equal((await upload(s, 'retry-file')).status, 200);
    assert.equal((await history(s)).messages.length, 1);
  });

  it('disconnects resolved sessions and supports inline Switch and Disconnect actions', async () => {
    const s = await create();
    await callback(250, `connect:${s.id}`);
    await callback(251, 'chats');
    assert.ok(
      sent
        .at(-1)!
        .payload.reply_markup.inline_keyboard.flat()
        .some((b: any) => b.callback_data === `connect:${s.id}`),
    );
    await callback(252, 'stop');
    await webhook(plain(253, 'Disconnected'));
    assert.equal((await history(s)).messages.length, 0);
    await callback(254, `connect:${s.id}`);
    await callback(255, `resolve:${s.id}`);
    await webhook(plain(256, 'Resolved selection'));
    assert.equal((await history(s)).messages.length, 0);
    await callback(257, `connect:${s.id}`);
    assert.equal((await status(s, 'resolved')).status, 200);
    await webhook(plain(258, 'Dashboard resolved selection'));
    assert.equal((await history(s)).messages.length, 0);
  });

  it('rejects invalid inbound media with helpful notices and no public attachment records', async () => {
    const s = await create();
    await callback(270, `connect:${s.id}`);
    for (const [i, document] of [
      { file_id: 'valid', file_size: 10 * 1024 * 1024 + 1 },
      { file_id: '../unsafe', file_size: 10 },
      { file_id: 'valid', file_size: 0 },
      { file_id: 'valid' },
    ].entries()) {
      const before = sent.length;
      const u = plain(271 + i, '');
      assert.equal(
        (await webhook({ ...u, message: { ...u.message, text: undefined, document } })).status,
        200,
      );
      assert.ok(sent.length > before);
      assert.match(sent.at(-1)!.payload.text, /File not delivered/);
    }
    const malformed = plain(280, '');
    await webhook({
      ...malformed,
      message: { ...malformed.message, text: undefined, photo: [null] },
    });
    assert.match(sent.at(-1)!.payload.text, /File not delivered/);
    assert.equal((await history(s)).messages.length, 0);
  });

  it('rejects unsafe Telegram getFile paths and redirects without following external URLs', async () => {
    const s = await create();
    assert.equal((await upload(s, 'safe-download')).status, 200);
    const url = (await history(s)).messages[0].attachment.url;
    for (const invalid of [
      '../secret',
      'documents/../secret',
      'https://evil.example/file',
      '/absolute',
      'documents//file',
    ]) {
      filePath = invalid;
      assert.equal((await request(url, { token: s.token })).status, 502);
    }
    assert.equal(apiCalls.filter((c) => c.method === 'file').length, 0);
    filePath = 'documents/private-file.html';
    fileRedirect = true;
    assert.equal((await request(url, { token: s.token })).status, 502);
    assert.equal(apiCalls.filter((c) => c.method === 'file').length, 1);
  });

  it('preserves a 3000-character visitor attachment caption without duplicate Telegram sends', async () => {
    const s = await create();
    const caption = 'Long caption '.repeat(230) + 'x'.repeat(10);
    assert.equal(caption.length, 3000);
    const response = await upload(s, 'long-caption', { caption });
    assert.equal(response.status, 200, await response.clone().text());
    await eventually(
      async () =>
        !(await db.prepare("SELECT 1 FROM telegram_outbox WHERE state='pending' LIMIT 1").first()),
    );
    const documents = apiCalls.filter((c) => c.method === 'sendDocument');
    assert.equal(documents.length, 1);
    assert.ok(documents[0].payload.caption.length <= 1024);
    assert.match(documents[0].payload.caption, /Full caption follows/);
    assert.ok(
      sent.some((m) => m.payload.text.includes(caption)),
      'complete caption is delivered in a follow-up Telegram text',
    );
    const stored = (await history(s)).messages;
    assert.equal(stored.length, 1);
    assert.equal(stored[0].body, caption);
    assert.ok(stored[0].attachment);
    const sendCount = sent.length;
    assert.equal((await upload(s, 'long-caption', { caption })).status, 200);
    await eventually(
      async () =>
        !(await db.prepare("SELECT 1 FROM telegram_outbox WHERE state='pending' LIMIT 1").first()),
    );
    assert.equal(apiCalls.filter((c) => c.method === 'sendDocument').length, 1);
    assert.equal(sent.length, sendCount);
    assert.equal((await history(s)).messages.length, 1);
    assert.equal(
      (await db.prepare('SELECT COUNT(*) AS n FROM telegram_outbox').first<any>())!.n,
      0,
      'delivered rows leave the outbox',
    );
  });

  async function connect(path: string, token: string, origin = ORIGIN) {
    const auth = Buffer.from(token).toString('base64url');
    return mf.dispatchFetch(`https://worker.example${path}`, {
      headers: {
        Upgrade: 'websocket',
        Origin: origin,
        'Sec-WebSocket-Protocol': `webtel, auth.${auth}`,
        'CF-Connecting-IP': `192.0.2.${++nextIP}`,
      },
    });
  }
  async function listen(path: string, token: string) {
    const response = await connect(path, token);
    assert.equal(response.status, 101);
    assert.equal(response.headers.get('Sec-WebSocket-Protocol'), 'webtel');
    const ws = response.webSocket!,
      events: any[] = [];
    ws.accept();
    ws.addEventListener('message', (e) => {
      events.push(e.data === 'pong' ? 'pong' : JSON.parse(e.data as string));
    });
    return { ws, events };
  }

  it('authenticates live connections and pushes updates only to that visitor and the dashboard', async () => {
    const a = await create('Alice'),
      b = await create('Bob');
    const live = (s: Session) => `/api/sessions/${s.id}/live`;
    assert.equal((await connect(live(a), b.token)).status, 401);
    assert.equal((await connect(live(a), a.token, OTHER)).status, 401);
    assert.equal((await connect('/api/admin/live', a.token)).status, 401);
    assert.equal((await connect('/api/admin/live', '')).status, 401);
    assert.equal(
      (await request(live(a), { token: a.token })).status,
      404,
      'plain requests are not upgraded',
    );
    const alice = await listen(live(a), a.token),
      bob = await listen(live(b), b.token),
      admin = await listen('/api/admin/live', ADMIN);
    alice.ws.send('ping');
    await eventually(async () => alice.events.includes('pong'));
    const route = await delivered(a);
    await webhook(update(300, route, 'Pushed reply'));
    await eventually(async () => alice.events.length === 3 && admin.events.length === 2);
    const last = (await history(a)).messages.at(-1);
    assert.deepEqual(alice.events.at(-1), { status: 'pending', messageId: last.id });
    assert.equal(admin.events.at(-1).session.last_message, 'Pushed reply');
    assert.equal(admin.events.at(-1).session.name, 'Alice');
    assert.doesNotMatch(JSON.stringify([...alice.events, ...admin.events]), /token|origin/);
    assert.equal((await status(a, 'resolved')).status, 200);
    await eventually(async () => alice.events.at(-1).status === 'resolved');
    assert.deepEqual(bob.events, []);
    for (const c of [alice, bob, admin]) c.ws.close();
  });

  it('limits live connections per conversation', async () => {
    const s = await create(),
      sockets = [];
    const first = await listen(`/api/sessions/${s.id}/live`, s.token);
    for (let i = 0; i < 5; i++) sockets.push(await listen(`/api/sessions/${s.id}/live`, s.token));
    await delivered(s);
    await eventually(async () => sockets.every((c) => c.events.length === 1));
    assert.deepEqual(first.events, [], 'the oldest connection is replaced');
    first.ws.close();
    for (const c of sockets) c.ws.close();
  });

  it('returns only new messages for incremental reads', async () => {
    const s = await create();
    await delivered(s, 'one');
    const [one] = (await history(s)).messages;
    await delay(5);
    await delivered(s, 'two');
    const response = await request(`${messagesPath(s)}?after=${one.created_at + 1}`, {
      token: s.token,
    });
    assert.equal(((await response.json()) as any).messages.length, 1);
    assert.equal((await request(`${messagesPath(s)}?after=abc`, { token: s.token })).status, 400);
  });

  it('caps visitor activity per day without blocking agents or retries', async () => {
    const s = await create();
    await delivered(s, 'before');
    await db.prepare("UPDATE rate_limits SET count=3000 WHERE key LIKE 'visitor-day:%'").run();
    const blocked = await send(s, 'over');
    assert.equal(blocked.status, 429);
    assert.match(((await blocked.json()) as any).error, /limit for today/);
    assert.equal((await upload(s, 'over-file')).status, 429);
    assert.equal(
      (await request('/api/sessions', { body: { siteId: 'shop', name: 'New' } })).status,
      429,
    );
    assert.equal((await send(s, 'before')).status, 200, 'retries of stored messages still succeed');
    assert.equal((await send(s, 'reply', 'Agent reply', true)).status, 200);
    const counter = await db
      .prepare("SELECT count FROM rate_limits WHERE key LIKE 'visitor-day:%'")
      .first<any>();
    assert.equal(counter!.count, 3000, 'blocked requests do not write');
  });

  it('keeps agent replies working when a visitor hits the message limit', async () => {
    const s = await create();
    await db
      .prepare(
        'INSERT INTO rate_limits(key,count,expires_at) VALUES(?,31,9999999999),(?,31,9999999999)',
      )
      .bind(
        `message:${s.id}:${Math.floor(Date.now() / 60000)}`,
        `message:${s.id}:${Math.floor(Date.now() / 60000) + 1}`,
      )
      .run();
    assert.equal((await send(s, 'flood')).status, 429);
    assert.equal((await send(s, 'reply', 'Still here', true)).status, 200);
  });

  it('notifies every visitor message with its text in notify mode and never relays Telegram replies', async () => {
    const original = { mf, db };
    await start({ TELEGRAM_MODE: 'notify', PUBLIC_URL: 'https://chats.example' });
    try {
      const link = (s: Session) => `https://chats.example/#chat=${s.id}`;
      const settle = async () => {
        await delay(150);
        await eventually(async () => !(await db.prepare('SELECT 1 FROM telegram_outbox').first()));
      };
      const s = await create('Alice');
      assert.equal(sent.length, 0, 'opening the form is not a chat yet');
      await send(s, 'one', 'First');
      await settle();
      assert.equal(sent.length, 1);
      assert.equal(sent[0].payload.text, 'New chat: Alice • Shop\n\nFirst');
      assert.deepEqual(sent[0].payload.reply_markup.inline_keyboard, [
        [{ text: 'Open chat', url: link(s) }],
      ]);
      await send(s, 'two', 'Second');
      await send(s, 'reply', 'Hi', true);
      await send(s, 'three', 'Third');
      await settle();
      assert.equal(sent.length, 3, 'every visitor message is notified, agent replies are not');
      assert.equal(sent[1].payload.text, 'Alice • Shop\n\nSecond');
      assert.equal(sent[2].payload.text, 'Alice • Shop\n\nThird');
      assert.deepEqual(sent[1].payload.reply_markup.inline_keyboard, [
        [{ text: 'Open chat', url: link(s) }],
      ]);
      await status(s, 'resolved');
      await send(s, 'four', 'Back again');
      await settle();
      assert.equal(sent.length, 4, 'a returning visitor starts a new chat');
      assert.equal(sent[3].payload.text, 'New chat: Alice • Shop\n\nBack again');
      assert.equal((await upload(s, 'file', { mime: 'image/png' })).status, 200);
      assert.equal((await upload(s, 'file', { mime: 'image/png', admin: true })).status, 200);
      const fresh = await create('Bob');
      const caption = 'x'.repeat(3000);
      assert.equal((await upload(fresh, 'file', { mime: 'image/png', caption })).status, 200);
      await settle();
      const photos = apiCalls.filter((c) => c.method === 'sendPhoto').map((c) => c.payload);
      assert.deepEqual(
        photos.map((p) => p.disable_notification),
        [undefined, 'true', undefined],
        'visitor files ring, agent uploads stay silent',
      );
      assert.equal(JSON.parse(photos[2].reply_markup).inline_keyboard[0][0].url, link(fresh));
      assert.ok(photos[2].caption.length <= 1024);
      assert.equal(sent.length, 5, 'the long caption is delivered as a follow-up message');
      assert.ok(sent[4].payload.text.includes(caption));
      const beforeAfterFile = sent.length;
      await send(fresh, 'after-file', 'After file');
      await settle();
      assert.equal(sent.length, beforeAfterFile + 1);
      assert.equal(sent.at(-1)!.payload.text, 'Bob • Shop\n\nAfter file');
      assert.equal(
        (await db.prepare('SELECT COUNT(*) AS n FROM telegram_routes').first<any>())!.n,
        0,
      );
      const before = (await history(s)).messages.length;
      const human = { chat: { id: Number(CHAT) }, from: { id: AGENT, is_bot: false } };
      const baseline = sent.length;
      await webhook({ update_id: 1, message: { message_id: 1, ...human, text: 'team talk' } });
      assert.equal(sent.length, baseline, 'group conversation is ignored');
      const reply = {
        update_id: 2,
        message: {
          message_id: 2,
          ...human,
          text: 'typed here',
          reply_to_message: { message_id: sent[0].id, from: { id: 1, is_bot: true } },
        },
      };
      await webhook(reply);
      await webhook(reply);
      assert.equal(sent.length, baseline + 1);
      assert.match(sent.at(-1)!.payload.text, /Nothing you send here reaches visitors/);
      await callback(3, `resolve:${s.id}`);
      const afterCallback = sent.length;
      await webhook({
        ...reply,
        update_id: 4,
        message: { ...reply.message, from: { id: 43, is_bot: false } },
      });
      assert.equal(sent.length, afterCallback, 'strangers get no answer');
      const after = await history(s);
      assert.equal(after.messages.length, before);
      assert.equal(after.session.status, 'pending');
    } finally {
      await mf.dispose();
      ({ mf, db } = original);
    }
  });

  it('deletes only old resolved conversations, once a day', async () => {
    const old = await create('Old'),
      open = await create('Open'),
      recent = await create('Recent');
    await send(old, 'reply', 'Bye', true);
    const past = Date.now() - 91 * 86400000;
    await db
      .prepare("UPDATE sessions SET status='resolved',updated_at=? WHERE id=?")
      .bind(past, old.id)
      .run();
    await db.prepare('UPDATE sessions SET updated_at=? WHERE id=?').bind(past, open.id).run();
    await db.prepare("UPDATE sessions SET status='resolved' WHERE id=?").bind(recent.id).run();
    const names = async () =>
      (await db.prepare('SELECT name FROM sessions ORDER BY name').all<any>()).results.map(
        (r: any) => r.name,
      );
    const worker = await mf.getWorker();
    await worker.scheduled({ scheduledTime: new Date('2026-06-02T12:00:00Z') });
    await delay(200);
    assert.deepEqual(await names(), ['Old', 'Open', 'Recent']);
    await worker.scheduled({ scheduledTime: new Date('2026-06-02T00:00:00Z') });
    await eventually(async () => (await names()).length === 2);
    assert.deepEqual(await names(), ['Open', 'Recent']);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM messages').first<any>())!.n, 0);
  });

  it('manages sites with admin auth, validation, merged widget updates, widget config and caching headers', async () => {
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      const path =
        method === 'GET' || method === 'POST' ? '/api/admin/sites' : '/api/admin/sites/shop';
      const options = {
        method,
        token: 'wrong',
        ...(method === 'POST' || method === 'PATCH' ? { body: {} } : {}),
      };
      assert.equal((await request(path, options)).status, 401);
    }
    for (const body of [
      { name: '', origins: ['https://blog.example'] },
      { name: 'Blog', origins: [] },
      { name: 'Blog', origins: ['not-a-url'] },
      { name: 'Blog', origins: ['https://blog.example'], widget: { accent: 'red' } },
    ]) {
      const response = await request('/api/admin/sites', { token: ADMIN, body });
      assert.equal(response.status, 400);
      assert.equal(typeof ((await response.json()) as any).error, 'string');
    }
    const created = await request('/api/admin/sites', {
      token: ADMIN,
      body: {
        name: 'Blog',
        origins: ['https://Blog.example/path', 'https://www.blog.example'],
        widget: { accent: '#112233', title: 'Help' },
      },
    });
    assert.equal(created.status, 201);
    const { site } = (await created.json()) as any;
    assert.match(site.id, /^[a-z0-9]{10}$/);
    assert.equal(site.name, 'Blog');
    assert.deepEqual(site.origins, ['https://blog.example', 'https://www.blog.example']);
    assert.equal(site.enabled, true);
    assert.equal(typeof site.created_at, 'number');
    assert.equal(site.widget.accent, '#112233');
    assert.equal(site.widget.title, 'Help');
    assert.equal(site.widget.position, 'right');
    assert.equal(site.widget.theme, 'auto');
    const listed = await request('/api/admin/sites', { token: ADMIN });
    assert.ok(((await listed.json()) as any).sites.some((s: any) => s.id === site.id));
    const patched = await request(`/api/admin/sites/${site.id}`, {
      method: 'PATCH',
      token: ADMIN,
      body: { enabled: false, widget: { position: 'left' } },
    });
    assert.equal(patched.status, 200);
    const updated = ((await patched.json()) as any).site;
    assert.equal(updated.enabled, false);
    assert.equal(updated.widget.position, 'left');
    assert.equal(updated.widget.accent, '#112233');
    const disabledWidget = await mf.dispatchFetch(`https://worker.example/api/widget/${site.id}`, {
      headers: { Origin: 'https://any.example' },
    });
    assert.equal(disabledWidget.status, 200);
    assert.equal(disabledWidget.headers.get('Cache-Control'), 'public, max-age=3600');
    assert.equal(disabledWidget.headers.get('Access-Control-Allow-Origin'), '*');
    assert.deepEqual(await disabledWidget.json(), { enabled: false });
    const missing = await request('/api/widget/missing-site');
    assert.equal(missing.status, 200);
    assert.equal(missing.headers.get('Cache-Control'), 'public, max-age=3600');
    assert.deepEqual(await missing.json(), { enabled: false });
    assert.equal(
      (
        await request(`/api/admin/sites/${site.id}`, {
          method: 'PATCH',
          token: ADMIN,
          body: { enabled: true },
        })
      ).status,
      200,
    );
    const liveWidget = await request(`/api/widget/${site.id}`);
    assert.equal(liveWidget.status, 200);
    const widgetBody = (await liveWidget.json()) as any;
    assert.equal(widgetBody.enabled, true);
    assert.equal(widgetBody.widget.accent, '#112233');
    assert.equal(widgetBody.widget.position, 'left');
    await db
      .prepare('INSERT INTO sites(id,name,origins,enabled,widget,created_at) VALUES(?,?,?,?,?,?)')
      .bind(
        'badwidget1',
        'Bad',
        JSON.stringify(['https://bad.example']),
        1,
        '{not json',
        Date.now(),
      )
      .run();
    await db
      .prepare('INSERT INTO sites(id,name,origins,enabled,widget,created_at) VALUES(?,?,?,?,?,?)')
      .bind(
        'badwidget2',
        'Bad2',
        JSON.stringify(['https://bad.example']),
        1,
        JSON.stringify({ unexpected: true }),
        Date.now(),
      )
      .run();
    assert.equal(
      (
        await request(`/api/admin/sites/${site.id}`, {
          method: 'PATCH',
          token: ADMIN,
          body: { name: 'Blog2' },
        })
      ).status,
      200,
    );
    for (const id of ['badwidget1', 'badwidget2']) {
      const body = (await (await request(`/api/widget/${id}`)).json()) as any;
      assert.equal(body.enabled, true);
      assert.equal(body.widget.accent, '#4f46e5');
      assert.equal(body.widget.title, 'Support');
    }
    const deleted = await request(`/api/admin/sites/${site.id}`, {
      method: 'DELETE',
      token: ADMIN,
    });
    assert.equal(deleted.status, 200);
    assert.deepEqual(await deleted.json(), { ok: true });
    assert.equal(
      (await request(`/api/admin/sites/${site.id}`, { method: 'DELETE', token: ADMIN })).status,
      404,
    );
    await db.prepare("DELETE FROM sites WHERE id IN ('badwidget1','badwidget2')").run();
    const temp = await request('/api/admin/sites', {
      token: ADMIN,
      body: { name: 'Temp', origins: ['https://temp.example'] },
    });
    const tempSite = ((await temp.json()) as any).site;
    await request(`/api/admin/sites/${tempSite.id}`, { method: 'DELETE', token: ADMIN });
  });

  it('refuses deleting a site with conversations and only blocks new chats when a site is disabled', async () => {
    const DISABLED = 'https://disabled.example';
    const created = await request('/api/admin/sites', {
      token: ADMIN,
      body: { name: 'Disabled', origins: [DISABLED] },
    });
    const { site } = (await created.json()) as any;
    const sessionResponse = await request('/api/sessions', {
      origin: DISABLED,
      body: { siteId: site.id, name: 'Visitor', pageUrl: `${DISABLED}/page` },
    });
    assert.equal(sessionResponse.status, 201);
    const session = (await sessionResponse.json()) as Session;
    const blocked = await request(`/api/admin/sites/${site.id}`, {
      method: 'DELETE',
      token: ADMIN,
    });
    assert.equal(blocked.status, 409);
    assert.match(((await blocked.json()) as any).error, /Disable/);
    assert.equal(
      (
        await request(`/api/admin/sites/${site.id}`, {
          method: 'PATCH',
          token: ADMIN,
          body: { enabled: false },
        })
      ).status,
      200,
    );
    assert.equal(
      (await request('/api/sessions', { origin: DISABLED, body: { siteId: site.id, name: 'New' } }))
        .status,
      403,
    );
    assert.equal(
      (
        await request(messagesPath(session), {
          token: session.token,
          origin: DISABLED,
          body: { clientId: 'after-disable', body: 'Still works' },
        })
      ).status,
      200,
    );
    await eventually(
      async () =>
        !(await db.prepare("SELECT 1 FROM telegram_outbox WHERE state='pending' LIMIT 1").first()),
    );
    const historyResponse = await request(messagesPath(session), {
      token: session.token,
      origin: DISABLED,
    });
    assert.equal(((await historyResponse.json()) as any).messages.length, 1);
    await db.prepare('DELETE FROM sessions WHERE site_id=?').bind(site.id).run();
    assert.equal(
      (await request(`/api/admin/sites/${site.id}`, { method: 'DELETE', token: ADMIN })).status,
      200,
    );
  });

  it('uses Telegram 429 retry_after for the outbox lease instead of the normal backoff', async () => {
    const s = await create();
    rateLimitSendMessage = 7;
    const before = Date.now();
    assert.equal((await send(s, 'limited', 'Rate limited')).status, 200);
    await eventually(async () => {
      const current = await db
        .prepare("SELECT attempts,lease_until FROM telegram_outbox WHERE state='pending'")
        .first<any>();
      return current?.attempts === 1 && current.lease_until < before + 30000;
    });
    const row = await db
      .prepare("SELECT attempts,lease_until FROM telegram_outbox WHERE state='pending'")
      .first<any>();
    assert.ok(row.lease_until >= before + 5000, 'the lease uses retry_after seconds');
    assert.ok(
      row.lease_until <= Date.now() + 8000,
      'the lease does not use the 60s normal backoff',
    );
    await db.prepare("UPDATE telegram_outbox SET lease_until=0 WHERE state='pending'").run();
    assert.equal((await send(s, 'after-limit', 'Again')).status, 200);
    await eventually(
      async () =>
        !(await db.prepare("SELECT 1 FROM telegram_outbox WHERE state='pending' LIMIT 1").first()),
    );
  });

  it('stops the outbox run when Telegram throttles the bot', async () => {
    const s = await create();
    await delivered(s);
    const now = Date.now();
    await db.batch(
      [1, 2, 3].flatMap((i) => [
        db
          .prepare(
            "INSERT INTO messages(id,session_id,role,body,created_at,client_id) VALUES(?,?,'visitor','x',?,?)",
          )
          .bind(`queued-${i}`, s.id, now + i, `queued-${i}`),
        db.prepare('INSERT INTO telegram_outbox(message_id) VALUES(?)').bind(`queued-${i}`),
      ]),
    );
    rateLimitSendMessage = 5;
    const calls = apiCalls.length;
    const worker = await mf.getWorker();
    await worker.scheduled({ scheduledTime: new Date('2026-06-02T12:00:00Z') });
    await delay(300);
    assert.equal(apiCalls.length - calls, 1, 'one throttled request, not one per message');
    await db.prepare('DELETE FROM telegram_outbox').run();
  });

  it('keeps saved widget settings when a stored key is no longer known', async () => {
    const widget = JSON.stringify({ accent: '#112233', removedSetting: true });
    await db
      .prepare(
        "INSERT INTO sites(id,name,origins,widget,created_at) VALUES('oldwidget1','Old','[]',?,1)",
      )
      .bind(widget)
      .run();
    // Any site write clears the worker's site cache.
    const created = await request('/api/admin/sites', {
      token: ADMIN,
      body: { name: 'Temp', origins: ['https://temp.example'] },
    });
    assert.equal(created.status, 201);
    const config = (await (await request('/api/widget/oldwidget1')).json()) as any;
    assert.equal(config.widget.accent, '#112233');
    assert.equal(config.widget.position, 'right');
    assert.equal(config.widget.removedSetting, undefined);
  });

  it('imports legacy SITES into D1 once with defaults', async () => {
    const original = { mf, db };
    await start({
      SITES: JSON.stringify([
        { id: 'legacy', name: 'Legacy', origins: ['https://legacy.example'] },
      ]),
    });
    try {
      const listed = await request('/api/admin/sites', { token: ADMIN });
      assert.equal(listed.status, 200);
      const sites = ((await listed.json()) as any).sites;
      assert.equal(sites.length, 1);
      assert.equal(sites[0].id, 'legacy');
      assert.equal(sites[0].name, 'Legacy');
      assert.deepEqual(sites[0].origins, ['https://legacy.example']);
      assert.equal(sites[0].enabled, true);
      assert.equal(sites[0].widget.accent, '#4f46e5');
      assert.equal(sites[0].widget.greeting, 'Hi there. How can we help?');
      const created = await request('/api/sessions', {
        origin: 'https://legacy.example',
        body: { siteId: 'legacy', name: 'Visitor' },
      });
      assert.equal(created.status, 201);
      assert.equal(
        (
          await request('/api/admin/sites/legacy', {
            method: 'PATCH',
            token: ADMIN,
            body: { name: 'Renamed' },
          })
        ).status,
        200,
      );
      const again = await request('/api/admin/sites', { token: ADMIN });
      const after = ((await again.json()) as any).sites;
      assert.equal(after.length, 1);
      assert.equal(after[0].name, 'Renamed');
    } finally {
      await mf.dispose();
      ({ mf, db } = original);
    }
  });
});
