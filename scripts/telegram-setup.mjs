const { TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, WEBTEL_URL, TELEGRAM_MODE } = process.env;
if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_WEBHOOK_SECRET || !WEBTEL_URL) {
  console.error(
    'Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, and WEBTEL_URL in your environment.',
  );
  process.exit(1);
}
const url = new URL('/api/telegram/webhook', WEBTEL_URL);
if (url.protocol !== 'https:' || !/^[A-Za-z0-9_-]{1,256}$/.test(TELEGRAM_WEBHOOK_SECRET)) {
  console.error('Use an HTTPS URL and a webhook secret containing only letters, digits, _ and -.');
  process.exit(1);
}
try {
  const currentResponse = await fetch(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo`,
    { signal: AbortSignal.timeout(15000) },
  );
  const current = await currentResponse.json();
  if (!currentResponse.ok || !current.ok || typeof current.result?.url !== 'string')
    throw new Error('Cannot inspect webhook.');
  if (current.result.url && current.result.url !== url.href) {
    console.error(
      'This bot already has another webhook. Use a dedicated bot; nothing was changed.',
    );
    process.exit(1);
  }
  const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url: url.href,
      secret_token: TELEGRAM_WEBHOOK_SECRET,
      allowed_updates: ['message', 'callback_query'],
      max_connections: 1,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok)
    throw new Error('Telegram rejected webhook setup. Check your bot token.');
  const commandsResponse = await fetch(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setMyCommands`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commands:
          TELEGRAM_MODE !== 'chat'
            ? [{ command: 'help', description: 'Open the web inbox' }]
            : [
                { command: 'chats', description: 'Connect or switch conversation' },
                { command: 'stop', description: 'Disconnect from current conversation' },
                { command: 'help', description: 'How to reply and send attachments' },
              ],
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  const commands = await commandsResponse.json();
  if (!commandsResponse.ok || !commands.ok) throw new Error('Telegram command setup failed.');
  console.log(`Webhook connected: ${url.href}`);
} catch {
  console.error('Webhook setup failed. Check your configuration and connection.');
  process.exit(1);
}
