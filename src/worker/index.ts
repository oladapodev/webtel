import { Hono } from 'hono';
import type { AdminConfig } from '../shared/contract.ts';
import { adminAuth, isUpgrade } from './auth.ts';
import type { Env, HonoEnv } from './env.ts';
import { HttpError, json } from './http.ts';
import { setting, visitorEventsToday } from './limits.ts';
import { connectLive } from './live.ts';
import { handleScheduled } from './scheduled.ts';
import {
  createSession,
  downloadAttachmentHandler,
  listMessages,
  listSessions,
  postMessage,
  updateSessionStatus,
  uploadAttachmentHandler,
  visitorLive,
} from './sessions.ts';
import {
  corsOriginAllowed,
  createSiteHandler,
  deleteSiteHandler,
  listSites,
  updateSiteHandler,
  widgetConfig,
} from './sites.ts';
import { notifyOnly } from './telegram.ts';
import { handleWebhook } from './webhook.ts';

export { LiveHub } from './live.ts';

const app = new Hono<HonoEnv>();

app.onError((err) => {
  if (err instanceof HttpError) return json({ error: err.message }, err.status);
  console.error('Request failed');
  return json({ error: 'Something went wrong. Please try again.' }, 500);
});

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) return json({ error: 'Endpoint not found.' }, 404);
  return c.env.ASSETS.fetch(c.req.raw);
});

app.post('/api/telegram/webhook', (c) => handleWebhook(c.req.raw, c.env, c.executionCtx));

app.use('/api/admin/*', adminAuth);

app.get('/api/admin/live', (c) => {
  if (!isUpgrade(c.req.raw)) throw new HttpError(404, 'Endpoint not found.');
  return connectLive(c.env, 'admin');
});

app.get('/api/admin/config', async (c) => {
  const config: AdminConfig = {
    publicUrl: c.env.PUBLIC_URL || '',
    telegram: {
      configured: !!(
        c.env.TELEGRAM_BOT_TOKEN &&
        c.env.TELEGRAM_CHAT_ID &&
        c.env.TELEGRAM_WEBHOOK_SECRET
      ),
      mode: notifyOnly(c.env) ? 'notify' : 'chat',
    },
    usage: {
      visitorEventsToday: await visitorEventsToday(c.env),
      dailyVisitorLimit: setting(c.env.DAILY_VISITOR_LIMIT, 3000),
      retentionDays: setting(c.env.RETENTION_DAYS, 90),
    },
  };
  return json(config);
});

app.get('/api/admin/sites', listSites);
app.post('/api/admin/sites', createSiteHandler);
app.patch('/api/admin/sites/:id', updateSiteHandler);
app.delete('/api/admin/sites/:id', deleteSiteHandler);
app.get('/api/widget/:siteId', widgetConfig);

app.get('/api/admin/sessions', listSessions);
app.patch('/api/admin/sessions/:id', updateSessionStatus);
app.get('/api/admin/sessions/:id/messages', (c) => listMessages(c, true));
app.post('/api/admin/sessions/:id/messages', (c) => postMessage(c, true));
app.post('/api/admin/sessions/:id/attachments', (c) => uploadAttachmentHandler(c, true));
app.get('/api/admin/sessions/:id/attachments/:messageId', (c) =>
  downloadAttachmentHandler(c, true),
);

app.post('/api/sessions', createSession);
app.get('/api/sessions/:id/messages', (c) => listMessages(c, false));
app.post('/api/sessions/:id/messages', (c) => postMessage(c, false));
app.post('/api/sessions/:id/attachments', (c) => uploadAttachmentHandler(c, false));
app.get('/api/sessions/:id/attachments/:messageId', (c) => downloadAttachmentHandler(c, false));
app.get('/api/sessions/:id/live', visitorLive);

export default {
  async fetch(r: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(r.url);
    const widget = url.pathname.startsWith('/api/widget/');
    const origin = r.headers.get('Origin') || '';
    let allowed = false;
    if (!widget && origin) {
      try {
        allowed = await corsOriginAllowed(env, origin);
      } catch {
        allowed = false;
      }
    }
    let response: Response;
    try {
      if (r.method === 'OPTIONS') response = new Response(null, { status: 204 });
      else response = await app.fetch(r, env, ctx);
    } catch (error) {
      console.error('Request failed', error);
      response = json({ error: 'Something went wrong. Please try again.' }, 500);
    }
    if (response.webSocket) return response;
    const wrapped = new Response(response.body, response);
    wrapped.headers.set('X-Content-Type-Options', 'nosniff');
    wrapped.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (widget) {
      wrapped.headers.set('Access-Control-Allow-Origin', '*');
      wrapped.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      wrapped.headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    } else if (allowed) {
      wrapped.headers.set('Access-Control-Allow-Origin', origin);
      wrapped.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      wrapped.headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      wrapped.headers.append('Vary', 'Origin');
    }
    return wrapped;
  },
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    await handleScheduled(event, env, ctx);
  },
} satisfies ExportedHandler<Env>;
