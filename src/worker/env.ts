import type { LiveHub } from './live.ts';

export interface Env {
  DB: D1Database;
  HUB: DurableObjectNamespace<LiveHub>;
  ASSETS: Fetcher;
  SITES?: string;
  ADMIN_TOKEN: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_AGENT_IDS?: string;
  TELEGRAM_MODE?: string;
  PUBLIC_URL?: string;
  DAILY_VISITOR_LIMIT?: string;
  RETENTION_DAYS?: string;
}

export type HonoEnv = { Bindings: Env };

export type ExecCtx = { waitUntil(promise: Promise<unknown>): void };
