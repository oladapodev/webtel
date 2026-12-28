import type { Env } from './env.ts';
import { HttpError } from './http.ts';

export function setting(value: string | undefined, fallback: number) {
  const n = Number(value);
  return value?.trim() && Number.isFinite(n) && n >= 0 ? n : fallback;
}

// Buckets start at 00:00 UTC, when Cloudflare's daily quotas reset.
export const DAY_FULL = 'Chat has reached its limit for today. Please try again tomorrow.';

// Once a bucket is over its limit it is no longer written, so floods cannot drain the D1 write quota.
export async function rate(
  env: Env,
  key: string,
  limit: number,
  seconds: number,
  message = 'Too many requests. Please try again shortly.',
) {
  const bucket = Math.floor(Date.now() / 1000 / seconds);
  const row = await env.DB.prepare(
    'INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 WHERE count<=? RETURNING count',
  )
    .bind(`${key}:${bucket}`, (bucket + 1) * seconds, limit)
    .first<{ count: number }>();
  if (!row || row.count > limit) throw new HttpError(429, message);
}

export function visitorDayKey() {
  return `visitor-day:${Math.floor(Date.now() / 86400000)}`;
}

export async function visitorBudget(env: Env, key: string, limit: number, seconds: number) {
  const daily = setting(env.DAILY_VISITOR_LIMIT, 3000);
  // Check without writing first: once the day is full, further attempts must not cost any writes.
  const used = await env.DB.prepare('SELECT count FROM rate_limits WHERE key=?')
    .bind(visitorDayKey())
    .first<{ count: number }>();
  if ((used?.count ?? 0) >= daily) throw new HttpError(429, DAY_FULL);
  await rate(env, key, limit, seconds);
  await rate(env, 'visitor-day', daily, 86400, DAY_FULL);
}

export async function visitorEventsToday(env: Env) {
  const used = await env.DB.prepare('SELECT count FROM rate_limits WHERE key=?')
    .bind(visitorDayKey())
    .first<{ count: number }>();
  return used?.count ?? 0;
}
