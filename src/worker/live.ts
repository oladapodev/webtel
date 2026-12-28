import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env.ts';

export const SUMMARY = 'id,name,email,site_id,page_url,status,created_at,updated_at,last_message';

export type Summary = {
  id: string;
  name: string;
  email: string;
  site_id: string;
  page_url: string;
  status: string;
  created_at: number;
  updated_at: number;
  last_message: string;
};

// One hibernating object holds every live connection. It stores nothing: D1 is the source of truth.
export class LiveHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(r: Request) {
    const tag = new URL(r.url).searchParams.get('tag') || '';
    const existing = this.ctx.getWebSockets(tag);
    if (existing.length >= (tag === 'admin' ? 20 : 5))
      existing[0]?.close(1008, 'Too many connections');
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [tag]);
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': 'webtel' },
    });
  }

  async publish(session: Summary, messageId: string | null) {
    this.send(`s:${session.id}`, { status: session.status, messageId });
    this.send('admin', { session, messageId });
  }

  private send(tag: string, data: unknown) {
    const payload = JSON.stringify(data);
    for (const ws of this.ctx.getWebSockets(tag))
      try {
        ws.send(payload);
      } catch {
        /* already closing */
      }
  }

  // Clients only send pings, which are answered without waking this object.
  async webSocketMessage(ws: WebSocket) {
    ws.close(1008, 'Unexpected message');
  }

  async webSocketClose(ws: WebSocket) {
    try {
      ws.close();
    } catch {
      /* already closed */
    }
  }
}

const hub = (env: Env) => env.HUB.get(env.HUB.idFromName('hub'));

export const connectLive = (env: Env, tag: string) =>
  hub(env).fetch(`https://hub/?tag=${encodeURIComponent(tag)}`, {
    headers: { Upgrade: 'websocket' },
  });

export async function publish(env: Env, sessionId: string, messageId: string | null = null) {
  try {
    const s = await env.DB.prepare(`SELECT ${SUMMARY} FROM sessions WHERE id=?`)
      .bind(sessionId)
      .first<Summary>();
    if (s) await hub(env).publish(s, messageId);
  } catch {
    console.error('Live update failed');
  }
}
