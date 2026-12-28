import type { Context, Next } from 'hono';
import type { Env, HonoEnv } from './env.ts';
import { HttpError } from './http.ts';
import { rate } from './limits.ts';

export async function hash(value: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
  )
    .map((x) => x.toString(16).padStart(2, '0'))
    .join('');
}

export async function equal(a: string, b: string) {
  return !!a && !!b && (await hash(a)) === (await hash(b));
}

export const isUpgrade = (r: Request) => r.headers.get('Upgrade')?.toLowerCase() === 'websocket';

// Browsers cannot set headers on WebSockets, so the token travels as a subprotocol, never in the URL.
export function bearer(r: Request) {
  if (!isUpgrade(r)) return r.headers.get('Authorization')?.replace(/^Bearer /, '') || '';
  const encoded =
    r.headers
      .get('Sec-WebSocket-Protocol')
      ?.split(',')
      .map((p) => p.trim())
      .find((p) => p.startsWith('auth.'))
      ?.slice(5) || '';
  try {
    return new TextDecoder().decode(
      Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
    );
  } catch {
    return '';
  }
}

export function publicOrigin(env: Env): string | null {
  if (!env.PUBLIC_URL) return null;
  try {
    const url = new URL(env.PUBLIC_URL);
    return url.origin;
  } catch {
    return null;
  }
}

export async function adminAuth(c: Context<HonoEnv>, next: Next) {
  const r = c.req.raw;
  if (!c.env.ADMIN_TOKEN || c.env.ADMIN_TOKEN.length < 32)
    throw new HttpError(503, 'Set a strong ADMIN_TOKEN to enable the dashboard.');
  if (!(await equal(bearer(r), c.env.ADMIN_TOKEN))) {
    // Only failures are counted: signed-in dashboards should not spend D1 writes.
    await rate(c.env, `admin:${r.headers.get('CF-Connecting-IP') || 'local'}`, 20, 600);
    throw new HttpError(401, 'Invalid admin token.');
  }
  await next();
}
