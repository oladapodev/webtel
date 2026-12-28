import { type IncomingAttachment, incomingAttachment, preview } from './attachments.ts';
import { equal } from './auth.ts';
import type { Env, ExecCtx } from './env.ts';
import { body, HttpError, json, text } from './http.ts';
import { publish } from './live.ts';
import {
  applyUpdate,
  authorizedAgent,
  chatChoices,
  conversationButtons,
  inboxButton,
  notice,
  notifyOnly,
  type TelegramChat,
  type TelegramUser,
  telegram,
} from './telegram.ts';

type TelegramMedia = {
  file_id?: unknown;
  file_name?: unknown;
  mime_type?: unknown;
  file_size?: unknown;
};

type TelegramMessage = {
  message_id?: unknown;
  chat?: TelegramChat;
  from?: TelegramUser;
  text?: unknown;
  caption?: unknown;
  reply_to_message?: { message_id?: unknown; from?: TelegramUser };
  photo?: unknown;
  animation?: TelegramMedia;
  document?: TelegramMedia;
  video?: TelegramMedia;
  audio?: TelegramMedia;
  voice?: TelegramMedia;
};

type TelegramCallbackQuery = {
  id?: unknown;
  from?: TelegramUser;
  message?: TelegramMessage;
  data?: unknown;
};

type TelegramUpdate = {
  update_id?: unknown;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
};

const ACTIVE_TTL = 12 * 60 * 60 * 1000;

export async function handleWebhook(r: Request, env: Env, ctx: ExecCtx) {
  if (
    !env.TELEGRAM_WEBHOOK_SECRET ||
    !(await equal(
      r.headers.get('X-Telegram-Bot-Api-Secret-Token') || '',
      env.TELEGRAM_WEBHOOK_SECRET,
    ))
  )
    throw new HttpError(401, 'Unauthorized webhook.');
  const update = (await body(r, 65536)) as unknown as TelegramUpdate;
  if (typeof update.update_id !== 'number' || !Number.isSafeInteger(update.update_id))
    throw new HttpError(400, 'Invalid update.');
  const receipt = update.update_id;
  if (notifyOnly(env)) {
    const button = update.callback_query;
    const m = button ? button.message : update.message;
    const from = button ? button.from : m?.from;
    // Answer only what is aimed at the bot, so it stays quiet when a team talks in the group.
    const textValue = typeof m?.text === 'string' ? m.text : '';
    const direct =
      !!button ||
      m?.reply_to_message?.from?.is_bot === true ||
      m?.chat?.id === from?.id ||
      /^\/(start|help)\b/.test(textValue);
    if (direct && authorizedAgent(env, m?.chat, from) && (await applyUpdate(env, receipt)))
      await notice(
        env,
        'This bot only sends notifications. Nothing you send here reaches visitors. Please reply in the web inbox.',
        inboxButton(env),
      );
    return json({ ok: true });
  }
  const callback = update.callback_query;
  if (callback) {
    if (
      !authorizedAgent(env, callback.message?.chat, callback.from) ||
      typeof callback.id !== 'string' ||
      callback.id.length > 200 ||
      typeof callback.data !== 'string' ||
      callback.data.length > 64
    )
      return json({ ok: true });
    try {
      await telegram(env, 'answerCallbackQuery', { callback_query_id: callback.id });
    } catch {
      console.error('Telegram callback acknowledgement failed');
    }
    if (await env.DB.prepare('SELECT 1 FROM telegram_updates WHERE id=?').bind(receipt).first())
      return json({ ok: true });
    const chatId = env.TELEGRAM_CHAT_ID ?? '';
    const agent = String(callback.from?.id);
    const now = Date.now();
    if (callback.data === 'chats') {
      if (await applyUpdate(env, receipt)) await chatChoices(env);
      return json({ ok: true });
    }
    if (callback.data === 'stop') {
      const changed = await applyUpdate(env, receipt, [
        env.DB.prepare(
          'DELETE FROM telegram_active_sessions WHERE chat_id=? AND agent_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
        ).bind(chatId, agent, receipt),
      ]);
      if (changed)
        await notice(env, 'Disconnected. Use /chats or a Connect button to choose a conversation.');
      return json({ ok: true });
    }
    const match = callback.data.match(/^(connect|open|pending|resolve):([a-f0-9-]{36})$/);
    if (!match) return json({ ok: true });
    const action = match[1] ?? '';
    const sessionId = match[2] ?? '';
    if (!action || !sessionId) return json({ ok: true });
    const s = await env.DB.prepare('SELECT id,name FROM sessions WHERE id=?')
      .bind(sessionId)
      .first<{ id: string; name: string }>();
    if (!s) {
      if (await applyUpdate(env, receipt))
        await notice(env, 'This conversation no longer exists. Use /chats.');
      return json({ ok: true });
    }
    const statements: D1PreparedStatement[] = [];
    if (action === 'connect') {
      statements.push(
        env.DB.prepare(
          'INSERT INTO telegram_active_sessions(chat_id,agent_id,session_id,expires_at) SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?) ON CONFLICT(chat_id,agent_id) DO UPDATE SET session_id=excluded.session_id,expires_at=excluded.expires_at',
        ).bind(chatId, agent, s.id, now + ACTIVE_TTL, receipt),
      );
    } else {
      const status = action === 'resolve' ? 'resolved' : action;
      statements.push(
        env.DB.prepare(
          'UPDATE sessions SET status=?,updated_at=? WHERE id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
        ).bind(status, now, s.id, receipt),
      );
      if (status === 'resolved')
        statements.push(
          env.DB.prepare(
            'DELETE FROM telegram_active_sessions WHERE session_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
          ).bind(s.id, receipt),
        );
    }
    const applied = await applyUpdate(env, receipt, statements);
    if (applied && action !== 'connect') ctx.waitUntil(publish(env, s.id));
    if (applied)
      await notice(
        env,
        action === 'connect'
          ? `Connected to ${s.name} [${s.id.slice(0, 8)}]. Send messages or files normally. This connection is only for your Telegram account.`
          : `${s.name} [${s.id.slice(0, 8)}]: ${action === 'resolve' ? 'resolved and disconnected' : action}.`,
        conversationButtons(s.id),
      );
    return json({ ok: true });
  }
  const m = update.message;
  if (
    !m ||
    !authorizedAgent(env, m.chat, m.from) ||
    typeof m.message_id !== 'number' ||
    !Number.isSafeInteger(m.message_id)
  )
    return json({ ok: true });
  if (await env.DB.prepare('SELECT 1 FROM telegram_updates WHERE id=?').bind(receipt).first())
    return json({ ok: true });
  const chatId = env.TELEGRAM_CHAT_ID ?? '';
  const agent = String(m.from?.id);
  const now = Date.now();
  const rawText = typeof m.text === 'string' ? m.text.trim() : '';
  const command = rawText.match(/^\/(start|help|chats|stop)(?:@[A-Za-z0-9_]+)?(?:\s|$)/)?.[1];
  if (command) {
    const statements =
      command === 'stop'
        ? [
            env.DB.prepare(
              'DELETE FROM telegram_active_sessions WHERE chat_id=? AND agent_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
            ).bind(chatId, agent, receipt),
          ]
        : [];
    if (await applyUpdate(env, receipt, statements)) {
      if (command === 'chats') await chatChoices(env);
      else if (command === 'stop') await notice(env, 'Disconnected. Use /chats to connect again.');
      else
        await notice(
          env,
          'Click Connect on a visitor notification, or /chats to switch conversations. Wait for Connected confirmation, then send messages, photos, documents, video, audio or voice normally (up to 10 MiB). Explicit replies override your selected conversation. /stop disconnects. Connections are personal and expire after 12 hours of inactivity.',
          { inline_keyboard: [[{ text: 'Choose conversation', callback_data: 'chats' }]] },
        );
    }
    return json({ ok: true });
  }
  if (rawText.startsWith('/') && !['/open', '/pending', '/resolve'].includes(rawText)) {
    if (await applyUpdate(env, receipt))
      await notice(env, 'Unknown command. Use /chats to connect, /stop to disconnect, or /help.');
    return json({ ok: true });
  }
  let target: { session_id: string } | null;
  if (m.reply_to_message?.message_id) {
    const replyId = m.reply_to_message.message_id;
    target =
      typeof replyId === 'number' && Number.isSafeInteger(replyId)
        ? await env.DB.prepare('SELECT session_id FROM telegram_routes WHERE telegram_message_id=?')
            .bind(replyId)
            .first<{ session_id: string }>()
        : null;
  } else {
    target = await env.DB.prepare(
      'SELECT session_id FROM telegram_active_sessions WHERE chat_id=? AND agent_id=? AND expires_at>?',
    )
      .bind(chatId, agent, now)
      .first<{ session_id: string }>();
  }
  const hasMedia = Boolean(
    m.animation ||
      m.document ||
      m.video ||
      m.audio ||
      m.voice ||
      (Array.isArray(m.photo) && m.photo.length),
  );
  if (typeof m.text !== 'string' && !hasMedia) return json({ ok: true });
  if (!target) {
    if (await applyUpdate(env, receipt))
      await chatChoices(
        env,
        'No active conversation, or that reply is not mapped. Choose a chat, then resend your message or file.',
      );
    return json({ ok: true });
  }
  let attachment: IncomingAttachment | null = null;
  if (hasMedia) {
    try {
      attachment = incomingAttachment(m);
    } catch {
      if (await applyUpdate(env, receipt))
        await notice(
          env,
          'File not delivered. Send a non-empty photo, document, video, audio or voice file of at most 10 MiB with valid file metadata.',
        );
      return json({ ok: true });
    }
  }
  const statusCommands: Record<string, string> = {
    '/open': 'open',
    '/pending': 'pending',
    '/resolve': 'resolved',
  };
  const status =
    !attachment && Object.hasOwn(statusCommands, rawText) ? statusCommands[rawText] : undefined;
  let content = '';
  if (!status) {
    try {
      content = attachment ? text(m.caption, 'Caption', 3000, true) : text(m.text, 'Reply', 4096);
    } catch (e) {
      if (!attachment) throw e;
      if (await applyUpdate(env, receipt))
        await notice(env, 'File not delivered. Please shorten its caption to 3000 characters.');
      return json({ ok: true });
    }
  }
  const statements: D1PreparedStatement[] = [];
  const messageId = crypto.randomUUID();
  if (!status)
    statements.push(
      env.DB.prepare(
        "INSERT OR IGNORE INTO messages(id,session_id,role,body,created_at,client_id,attachment_file_id,attachment_name,attachment_mime,attachment_size) SELECT ?,?,'agent',?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)",
      ).bind(
        messageId,
        target.session_id,
        content,
        now,
        `telegram:${receipt}`,
        attachment?.fileId ?? null,
        attachment?.name ?? null,
        attachment?.mime ?? null,
        attachment?.size ?? null,
        receipt,
      ),
    );
  statements.push(
    env.DB.prepare(
      'UPDATE sessions SET status=?,updated_at=?,last_message=COALESCE(?,last_message) WHERE id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
    ).bind(
      status || 'pending',
      now,
      status ? null : preview(content, attachment?.name),
      target.session_id,
      receipt,
    ),
  );
  statements.push(
    env.DB.prepare(
      'INSERT OR IGNORE INTO telegram_routes(telegram_message_id,session_id) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
    ).bind(m.message_id, target.session_id, receipt),
  );
  if (status === 'resolved')
    statements.push(
      env.DB.prepare(
        'DELETE FROM telegram_active_sessions WHERE session_id=? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
      ).bind(target.session_id, receipt),
    );
  else
    statements.push(
      env.DB.prepare(
        'UPDATE telegram_active_sessions SET expires_at=? WHERE chat_id=? AND agent_id=? AND session_id=? AND expires_at>? AND NOT EXISTS(SELECT 1 FROM telegram_updates WHERE id=?)',
      ).bind(now + ACTIVE_TTL, chatId, agent, target.session_id, now, receipt),
    );
  const applied = await applyUpdate(env, receipt, statements);
  if (applied) ctx.waitUntil(publish(env, target.session_id, status ? null : messageId));
  if (applied && !m.reply_to_message?.message_id && !status) {
    const destination = await env.DB.prepare('SELECT name FROM sessions WHERE id=?')
      .bind(target.session_id)
      .first<{ name: string }>();
    await notice(
      env,
      `Sent to ${destination?.name || 'Visitor'} [${target.session_id.slice(0, 8)}].`,
      {
        inline_keyboard: [
          [
            { text: 'Switch conversation', callback_data: 'chats' },
            { text: 'Disconnect', callback_data: 'stop' },
          ],
        ],
      },
    );
  }
  return json({ ok: true });
}
