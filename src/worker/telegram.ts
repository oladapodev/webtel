import type { Env } from './env.ts';
import { HttpError } from './http.ts';
import { getSites } from './sites.ts';

export class TelegramError extends Error {
  constructor(
    message: string,
    public readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export async function telegram<T = unknown>(env: Env, method: string, data: unknown): Promise<T> {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(10000),
  });
  const result = (await response.json()) as {
    ok?: boolean;
    result?: unknown;
    parameters?: { retry_after?: unknown };
  };
  if (!response.ok || !result.ok) {
    const retryAfter =
      response.status === 429 &&
      typeof result.parameters?.retry_after === 'number' &&
      Number.isFinite(result.parameters.retry_after) &&
      result.parameters.retry_after > 0
        ? result.parameters.retry_after
        : undefined;
    throw new TelegramError('Telegram delivery failed', retryAfter);
  }
  return result.result as T;
}

export function telegramReady(env: Env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID)
    throw new HttpError(503, 'Configure Telegram to enable attachments.');
  return { botToken: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID };
}

export function conversationButtons(id: string) {
  return {
    inline_keyboard: [
      [{ text: 'Connect / Switch to this chat', callback_data: `connect:${id}` }],
      [
        { text: 'Open', callback_data: `open:${id}` },
        { text: 'Pending', callback_data: `pending:${id}` },
        { text: 'Resolve', callback_data: `resolve:${id}` },
      ],
      [
        { text: 'Switch conversation', callback_data: 'chats' },
        { text: 'Disconnect', callback_data: 'stop' },
      ],
    ],
  };
}

// 'notify' is the default: Telegram announces visitor messages and every reply happens in the web inbox.
export const notifyOnly = (env: Env) => env.TELEGRAM_MODE !== 'chat';

export function inboxButton(env: Env, id?: string) {
  if (!env.PUBLIC_URL?.startsWith('https://')) return undefined;
  const url = new URL('/', env.PUBLIC_URL);
  if (id) url.hash = `chat=${id}`;
  return { inline_keyboard: [[{ text: id ? 'Open chat' : 'Open inbox', url: url.href }]] };
}

// A chat is new on its first visitor message, or when the visitor returns after it was resolved.
export async function isNewChat(env: Env, s: { id: string; status: string }) {
  return (
    s.status === 'resolved' ||
    !(await env.DB.prepare("SELECT 1 FROM messages WHERE session_id=? AND role='visitor' LIMIT 1")
      .bind(s.id)
      .first())
  );
}

type OutboxRow = {
  message_id: string;
  attempts: number;
  new_chat: number;
  body: string;
  role: string;
  id: string;
  name: string;
  site_id: string;
};

export async function flushOutbox(env: Env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const rows = await env.DB.prepare(
    "SELECT o.message_id,o.attempts,o.new_chat,m.body,m.role,s.id,s.name,s.site_id FROM telegram_outbox o JOIN messages m ON m.id=o.message_id JOIN sessions s ON s.id=m.session_id WHERE o.state='pending' AND o.lease_until<? ORDER BY m.created_at LIMIT 20",
  )
    .bind(Date.now())
    .all<OutboxRow>();
  const notify = notifyOnly(env);
  const siteNames = notify
    ? new Map((await getSites(env)).map((site) => [site.id, site.name]))
    : new Map<string, string>();
  for (const row of rows.results) {
    const lock = await env.DB.prepare(
      "UPDATE telegram_outbox SET lease_until=?,attempts=attempts+1 WHERE message_id=? AND state='pending' AND lease_until<?",
    )
      .bind(Date.now() + Math.min(60000 * 2 ** row.attempts, 3600000), row.message_id, Date.now())
      .run();
    if (!lock.meta.changes) continue;
    try {
      if (notify) {
        const siteName = siteNames.get(row.site_id) ?? row.site_id;
        const prefix = row.new_chat ? 'New chat: ' : '';
        const payload: Record<string, unknown> = {
          chat_id: env.TELEGRAM_CHAT_ID,
          text: `${prefix}${row.name} • ${siteName}\n\n${row.body}`,
          reply_markup: inboxButton(env, row.id),
        };
        if (row.role === 'agent') payload.disable_notification = true;
        await telegram(env, 'sendMessage', payload);
        await env.DB.prepare('DELETE FROM telegram_outbox WHERE message_id=?')
          .bind(row.message_id)
          .run();
        continue;
      }
      const sent = await telegram<{ message_id?: unknown }>(env, 'sendMessage', {
        chat_id: env.TELEGRAM_CHAT_ID,
        text: `${row.name} • ${row.site_id}\nConversation ${row.id.slice(0, 8)}\n\n${row.body}\n\nConnect using the button, wait for Connected confirmation, then send messages or files normally. Explicit replies also work.`,
        reply_markup: conversationButtons(row.id),
      });
      if (typeof sent?.message_id !== 'number' || !Number.isSafeInteger(sent.message_id))
        throw new TelegramError('Telegram delivery failed');
      await env.DB.batch([
        env.DB.prepare(
          'INSERT OR IGNORE INTO telegram_routes(telegram_message_id,session_id) VALUES(?,?)',
        ).bind(sent.message_id, row.id),
        env.DB.prepare('DELETE FROM telegram_outbox WHERE message_id=?').bind(row.message_id),
      ]);
    } catch (error) {
      if (error instanceof TelegramError && error.retryAfter) {
        await env.DB.prepare('UPDATE telegram_outbox SET lease_until=? WHERE message_id=?')
          .bind(Date.now() + error.retryAfter * 1000, row.message_id)
          .run();
        // Telegram is throttling the bot, so the other messages would fail too.
        break;
      }
      console.error('Telegram outbox delivery failed', row.message_id);
    }
  }
}

export async function notice(env: Env, message: string, markup?: unknown) {
  try {
    await telegram(env, 'sendMessage', {
      chat_id: env.TELEGRAM_CHAT_ID,
      text: message,
      ...(markup ? { reply_markup: markup } : {}),
    });
  } catch {
    console.error('Telegram notification failed');
  }
}

export async function chatChoices(
  env: Env,
  lead = 'Choose a conversation to connect. Your selection is personal and expires after 12 hours of inactivity.',
) {
  const rows = await env.DB.prepare(
    "SELECT id,name,site_id,status FROM sessions WHERE status IN ('open','pending') ORDER BY updated_at DESC LIMIT 20",
  ).all<{ id: string; name: string; site_id: string; status: string }>();
  await notice(
    env,
    rows.results.length
      ? lead
      : 'No open conversations. New visitor messages will appear here with Connect buttons.',
    {
      inline_keyboard: [
        ...rows.results.map((s) => [
          {
            text: `${s.name} [${s.id.slice(0, 8)}] • ${s.site_id}`.slice(0, 64),
            callback_data: `connect:${s.id}`,
          },
        ]),
        [{ text: 'Disconnect', callback_data: 'stop' }],
      ],
    },
  );
}

// Every local effect is guarded by the same receipt, written last in one atomic D1 batch.
export async function applyUpdate(
  env: Env,
  updateId: number,
  statements: D1PreparedStatement[] = [],
) {
  const results = await env.DB.batch([
    ...statements,
    env.DB.prepare('INSERT OR IGNORE INTO telegram_updates(id,created_at) VALUES(?,?)').bind(
      updateId,
      Date.now(),
    ),
  ]);
  return !!results.at(-1)?.meta.changes;
}

export interface TelegramUser {
  id?: unknown;
  is_bot?: unknown;
}

export interface TelegramChat {
  id?: unknown;
}

export function authorizedAgent(
  env: Env,
  chat: TelegramChat | undefined,
  agent: TelegramUser | undefined,
) {
  const agents = (env.TELEGRAM_AGENT_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    String(chat?.id) === env.TELEGRAM_CHAT_ID &&
    typeof agent?.id === 'number' &&
    Number.isSafeInteger(agent.id) &&
    !agent.is_bot &&
    (!agents.length || agents.includes(String(agent.id)))
  );
}
