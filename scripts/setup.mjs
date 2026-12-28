// One command to create, deploy and connect everything. Safe to run again: it reuses what exists.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const BASE = 'wrangler.jsonc',
  CONFIG = 'wrangler.local.jsonc',
  STATE = 'deploy.local.json',
  VARS = '.dev.vars';
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
function save(values) {
  Object.assign(state, values);
  writeFileSync(STATE, JSON.stringify(state, null, 2));
}
const step = (text) => console.log(`\n▸ ${text}`);

function wrangler(args, { capture = false } = {}) {
  const result = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
  });
  return {
    ok: result.status === 0,
    out: result.stdout || '',
    all: `${result.stdout || ''}${result.stderr || ''}`,
  };
}
function run(args, failure, options) {
  const result = wrangler(args, options);
  if (!result.ok) throw new Error(`${failure}${options?.capture ? `\n${result.all.trim()}` : ''}`);
  return result.out;
}
async function ask(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await prompt.question(question)).trim();
  } finally {
    prompt.close();
  }
}
const confirm = async (question) => /^y(es)?$/i.test(await ask(`${question} [y/N] `));
async function askFor(label, pattern) {
  while (true) {
    const value = await ask(`${label}: `);
    if (!value || pattern.test(value)) return value;
    console.log('That does not look right. Try again, or press Enter to skip.');
  }
}

async function domainName() {
  if (state.domain) return state.domain;
  console.log(
    'Choose a subdomain of a domain in your Cloudflare account, for example chats.example.com.',
  );
  const domain = (await askFor('Chat domain', /^([a-z0-9-]+\.)+[a-z]{2,}$/i)).toLowerCase();
  if (!domain) throw new Error('A domain is required.');
  save({ domain });
  return domain;
}

// Deployment details stay out of the tracked config, so updates never conflict and nothing personal is committed.
function writeConfig(base) {
  const config = structuredClone(base);
  config.d1_databases[0].database_id = state.databaseId;
  config.routes = [{ pattern: state.domain, custom_domain: true }];
  config.vars = {
    ...config.vars,
    PUBLIC_URL: `https://${state.domain}`,
    ...(state.sites ? { SITES: state.sites } : {}),
  };
  writeFileSync(CONFIG, JSON.stringify(config, null, 2));
}

async function secrets() {
  let file = readFileSync(existsSync(VARS) ? VARS : '.dev.vars.example', 'utf8');
  const values = parseEnv(file);
  const set = (key, value) => {
    const line = new RegExp(`^${key}=.*$`, 'm');
    file = line.test(file)
      ? file.replace(line, () => `${key}=${value}`)
      : `${file.trimEnd()}\n${key}=${value}\n`;
    values[key] = value;
    writeFileSync(VARS, file, { mode: 0o600 });
  };
  if (!values.ADMIN_TOKEN || values.ADMIN_TOKEN.startsWith('replace-with'))
    set('ADMIN_TOKEN', randomBytes(32).toString('hex'));
  if (values.ADMIN_TOKEN.length < 32)
    throw new Error(`ADMIN_TOKEN in ${VARS} must be at least 32 characters.`);
  if (!values.TELEGRAM_WEBHOOK_SECRET)
    set('TELEGRAM_WEBHOOK_SECRET', randomBytes(32).toString('hex'));
  if (!values.TELEGRAM_BOT_TOKEN) {
    console.log(
      'Create a dedicated bot with @BotFather and press Start in it. Press Enter to skip Telegram for now.',
    );
    const token = await askFor('Bot token', /^\d+:[\w-]{30,}$/);
    if (token) set('TELEGRAM_BOT_TOKEN', token);
  }
  if (values.TELEGRAM_BOT_TOKEN && !values.TELEGRAM_CHAT_ID) {
    const chat = await askFor(
      'Your Telegram user ID, or the support group ID (@userinfobot shows yours)',
      /^-?\d+$/,
    );
    if (!chat)
      throw new Error('A chat ID is required with a bot token. Run this again when you have it.');
    set('TELEGRAM_CHAT_ID', chat);
    // In a private chat, only that person may reply.
    if (!values.TELEGRAM_AGENT_IDS && !chat.startsWith('-')) set('TELEGRAM_AGENT_IDS', chat);
  }
  return Object.fromEntries(
    [
      'ADMIN_TOKEN',
      'TELEGRAM_BOT_TOKEN',
      'TELEGRAM_CHAT_ID',
      'TELEGRAM_WEBHOOK_SECRET',
      'TELEGRAM_AGENT_IDS',
    ]
      .filter((key) => values[key])
      .map((key) => [key, values[key]]),
  );
}

async function account(domain) {
  let who = wrangler(['whoami', '--json'], { capture: true });
  if (!who.ok) {
    run(['login'], 'Cloudflare login failed.');
    who = wrangler(['whoami', '--json'], { capture: true });
    if (!who.ok) throw new Error('Not signed in to Cloudflare.');
  }
  const accounts = JSON.parse(who.out).accounts || [];
  const chosen = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (chosen || accounts.length === 1) {
    const name = accounts.find((a) => a.id === (chosen || accounts[0].id))?.name || chosen;
    console.log(`Using ${name}.`);
    // Ask before anything is created: a machine can hold logins for several accounts.
    if (!state.databaseId && !(await confirm(`Is ${domain} managed in this account?`)))
      throw new Error('Run "npx wrangler login" with the right account, then run this again.');
    return;
  }
  for (const [i, a] of accounts.entries()) console.log(`  ${i + 1}. ${a.name}`);
  const choice = accounts[Number(await ask('Which account has your domain? Number: ')) - 1];
  if (!choice) throw new Error('No account selected.');
  process.env.CLOUDFLARE_ACCOUNT_ID = choice.id;
}

async function database(worker, name) {
  if (state.databaseId) return console.log('Already configured.');
  // First run: never take over something that belongs to another project.
  const existing = wrangler(['deployments', 'list', '--name', worker, '--json'], { capture: true });
  if (existing.ok && !(await confirm(`A Worker named "${worker}" already exists. Replace it?`)))
    throw new Error(`Change "name" in ${BASE}, then run this again.`);
  if (!existing.ok && !/10007|does not exist/i.test(existing.all))
    throw new Error(`Could not check for an existing Worker.\n${existing.all.trim()}`);
  const find = () =>
    JSON.parse(run(['d1', 'list', '--json'], 'Could not list databases.', { capture: true })).find(
      (d) => d.name === name,
    );
  let found = find();
  if (found) {
    if (!(await confirm(`A database named "${name}" already exists. Use it for this chat?`)))
      throw new Error(`Change "database_name" in ${BASE}, then run this again.`);
  } else {
    run(['d1', 'create', name, '--update-config=false'], 'Could not create the database.', {
      capture: true,
    });
    found = find();
  }
  if (!/^[0-9a-f-]{36}$/.test(found?.uuid || ''))
    throw new Error('Could not read the database ID.');
  save({ databaseId: found.uuid });
  console.log(`Using database ${name} (${found.uuid}).`);
}

function deploy(values) {
  const directory = mkdtempSync(join(tmpdir(), 'webtel-'));
  try {
    const file = join(directory, 'secrets.json');
    writeFileSync(file, JSON.stringify(values), { mode: 0o600 });
    run(['deploy', '--config', CONFIG, '--secrets-file', file], 'Deploy failed.');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function online(url) {
  const deadline = Date.now() + Number(process.env.WEBTEL_WAIT_MS || 300000);
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/api/health-check`, {
        signal: AbortSignal.timeout(10000),
      });
      if (response.status === 404 && (await response.json()).error === 'Endpoint not found.')
        return true;
    } catch {
      /* DNS and certificate are still being created */
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  return false;
}

try {
  // Without a terminal, Wrangler replaces conflicting DNS records without asking.
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error('Run this in an interactive terminal.');
  if (!existsSync('node_modules/wrangler')) throw new Error('Run npm ci first.');
  const { experimental_readRawConfig: readRawConfig } = await import('wrangler');
  const config = readRawConfig({ config: BASE }).rawConfig;
  if (!existsSync('dist/widget.js')) throw new Error('Run this with: npm run setup');
  step('Domain');
  const domain = await domainName();
  console.log(domain);
  const url = `https://${domain}`,
    name = config.d1_databases[0].database_name;

  step('Secrets');
  const values = await secrets();
  console.log(`Saved in ${VARS}. Keep this file private.`);
  step('Cloudflare account');
  await account(domain);
  step('Database');
  await database(config.name, name);
  writeConfig(config);
  step('Database tables');
  run(['d1', 'migrations', 'apply', name, '--remote', '--config', CONFIG], 'Migrations failed.');
  step(`Deploy to ${domain}`);
  deploy(values);
  step(`Waiting for ${url} (a new domain can take a few minutes)`);
  if (!(await online(url)))
    throw new Error(
      `Deployed, but ${url} is not reachable yet. Run this again in a few minutes to finish.`,
    );
  if (values.TELEGRAM_BOT_TOKEN) {
    step('Telegram webhook');
    const result = spawnSync(process.execPath, ['scripts/telegram-setup.mjs'], {
      stdio: 'inherit',
      env: {
        ...process.env,
        ...values,
        WEBTEL_URL: url,
        TELEGRAM_MODE: config.vars.TELEGRAM_MODE || '',
      },
    });
    if (result.status !== 0)
      throw new Error(
        'The chat is deployed, but Telegram is not connected. Fix the problem above and run this again.',
      );
  } else console.log('\nTelegram skipped. Run this again to add it.');
  console.log(
    `\nDone. Dashboard: ${url}\nSign in with ADMIN_TOKEN from ${VARS}, then open Websites to add a site and copy its snippet.`,
  );
} catch (e) {
  console.error(`\n${e.message}`);
  process.exitCode = 1;
}
