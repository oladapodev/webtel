import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const script = await readFile(new URL('../scripts/telegram-setup.mjs', import.meta.url), 'utf8');
async function run(existing: string, inspectOK = true) {
  const calls: { method: string; body?: any }[] = [];
  let exitCode = 0;
  const stop = new Error('process exit');
  try {
    await runInNewContext(`(async () => { ${script} })()`, {
      URL,
      AbortSignal,
      process: {
        env: {
          TELEGRAM_BOT_TOKEN: 'test-bot',
          TELEGRAM_WEBHOOK_SECRET: 'test-secret',
          WEBTEL_URL: 'https://support.example',
        },
        exit(code: number) {
          exitCode = code;
          throw stop;
        },
      },
      console: { log() {}, error() {} },
      fetch: async (url: string, options: any = {}) => {
        const method = url.split('/').at(-1)!;
        calls.push({ method, body: options.body ? JSON.parse(options.body) : undefined });
        return {
          ok: method !== 'getWebhookInfo' || inspectOK,
          json: async () => ({
            ok: method !== 'getWebhookInfo' || inspectOK,
            result: method === 'getWebhookInfo' ? { url: existing } : true,
          }),
        };
      },
    });
  } catch (error) {
    if (error !== stop) throw error;
  }
  return { calls, exitCode };
}

test('setup registers message/callback updates and native commands for a dedicated bot', async () => {
  const { calls, exitCode } = await run('');
  assert.equal(exitCode, 0);
  assert.deepEqual(
    calls.map((c) => c.method),
    ['getWebhookInfo', 'setWebhook', 'setMyCommands'],
  );
  assert.deepEqual(calls[1].body.allowed_updates, ['message', 'callback_query']);
  assert.equal(calls[1].body.max_connections, 1);
  assert.equal(calls[1].body.url, 'https://support.example/api/telegram/webhook');
});
test('setup refuses to replace a different application webhook', async () => {
  const { calls, exitCode } = await run('https://another-app.example/webhook');
  assert.equal(exitCode, 1);
  assert.deepEqual(
    calls.map((c) => c.method),
    ['getWebhookInfo'],
  );
});
test('setup can safely repeat registration for this deployment', async () => {
  const { calls, exitCode } = await run('https://support.example/api/telegram/webhook');
  assert.equal(exitCode, 0);
  assert.equal(calls[1].method, 'setWebhook');
});
test('setup makes no changes if it cannot check the current webhook', async () => {
  const { calls, exitCode } = await run('', false);
  assert.equal(exitCode, 1);
  assert.deepEqual(
    calls.map((c) => c.method),
    ['getWebhookInfo'],
  );
});
