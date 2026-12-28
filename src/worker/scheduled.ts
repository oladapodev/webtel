import type { Env, ExecCtx } from './env.ts';
import { setting } from './limits.ts';
import { flushOutbox } from './telegram.ts';

export async function handleScheduled(event: ScheduledController, env: Env, ctx: ExecCtx) {
  const now = Date.now();
  const work: Promise<unknown>[] = [
    flushOutbox(env),
    env.DB.prepare('DELETE FROM rate_limits WHERE expires_at<?')
      .bind(Math.floor(now / 1000))
      .run(),
    env.DB.prepare('DELETE FROM telegram_active_sessions WHERE expires_at<?').bind(now).run(),
    env.DB.prepare('DELETE FROM attachment_uploads WHERE expires_at<?').bind(now).run(),
  ];
  // Clean up once a day, in the first run after the quotas reset at 00:00 UTC.
  const time = new Date(event.scheduledTime);
  if (time.getUTCHours() === 0 && time.getUTCMinutes() < 5) {
    work.push(
      env.DB.prepare('DELETE FROM telegram_updates WHERE created_at<?')
        .bind(now - 7 * 86400000)
        .run(),
    );
    const days = setting(env.RETENTION_DAYS, 90);
    if (days > 0)
      work.push(
        env.DB.prepare(
          "DELETE FROM sessions WHERE id IN (SELECT id FROM sessions WHERE status='resolved' AND updated_at<? ORDER BY updated_at LIMIT 100)",
        )
          .bind(now - days * 86400000)
          .run(),
      );
  }
  ctx.waitUntil(Promise.all(work));
}
