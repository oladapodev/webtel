import type { SessionStatus, VisitorEvent } from '../shared/contract.ts';

export interface LiveInput {
  origin: string;
  sessionId: string;
  token: string;
  sync: () => void;
  /** Whether to check on a timer while the connection is down. */
  polls: () => boolean;
  event: (event: VisitorEvent) => void;
}

function encodeToken(token: string): string {
  const bytes = new TextEncoder().encode(token);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function parseEvent(data: unknown): VisitorEvent | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const status = record.status;
  if (status !== 'open' && status !== 'pending' && status !== 'resolved') return null;
  const messageId = record.messageId;
  if (messageId !== null && typeof messageId !== 'string') return null;
  return { status: status as SessionStatus, messageId };
}

export function startLive(input: LiveInput): () => void {
  let ws: WebSocket | null = null;
  let up = false;
  let stopped = false;
  let synced = false;
  let delay = 2000;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let waiting: ReturnType<typeof setTimeout> | null = null;

  function load(): void {
    synced = true;
    input.sync();
  }

  function drop(reconnect = true): void {
    clearTimeout(waiting ?? undefined);
    clearTimeout(retry ?? undefined);
    waiting = null;
    retry = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        ws.close();
      } catch {}
    }
    ws = null;
    up = false;
    if (stopped) return;
    if (!synced) load();
    if (reconnect && !document.hidden) {
      retry = setTimeout(connect, delay * (0.5 + Math.random()));
      delay = Math.min(delay * 2, 300000);
    }
  }

  function connect(): void {
    if (stopped || ws) return;
    clearTimeout(retry ?? undefined);
    retry = null;
    try {
      const url = `${input.origin}/api/sessions/${encodeURIComponent(input.sessionId)}/live`;
      ws = new WebSocket(url.replace(/^http/, 'ws'), [
        'webtel',
        `auth.${encodeToken(input.token)}`,
      ]);
    } catch {
      drop();
      return;
    }
    waiting = setTimeout(() => drop(), 8000);
    ws.onopen = () => {
      clearTimeout(waiting ?? undefined);
      waiting = null;
      up = true;
      load();
    };
    ws.onmessage = (event) => {
      if (event.data === 'pong') {
        clearTimeout(waiting ?? undefined);
        waiting = null;
        delay = 2000;
        return;
      }
      if (typeof event.data !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      const message = parseEvent(parsed);
      if (message) input.event(message);
    };
    // 1008: replaced by a newer tab. Reconnecting would make tabs evict each other forever.
    ws.onclose = (event) => drop(event.code !== 1008);
  }

  function ping(): void {
    if (!up || waiting || !ws) return;
    try {
      ws.send('ping');
    } catch {}
    waiting = setTimeout(() => drop(), 10000);
  }

  function visible(): void {
    if (document.hidden) return;
    if (up) ping();
    else connect();
  }

  // An open socket would stop browsers from restoring the page instantly on Back.
  function suspend(): void {
    synced = true;
    drop(false);
  }

  function restore(event: PageTransitionEvent): void {
    if (event.persisted) connect();
  }

  const pingTimer = setInterval(ping, 60000);
  const pollTimer = setInterval(() => {
    if (!up && !document.hidden && input.polls()) load();
  }, 30000);
  document.addEventListener('visibilitychange', visible);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', restore);
  connect();

  return () => {
    stopped = true;
    clearInterval(pingTimer);
    clearInterval(pollTimer);
    document.removeEventListener('visibilitychange', visible);
    window.removeEventListener('pagehide', suspend);
    window.removeEventListener('pageshow', restore);
    drop();
  };
}
