import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AdminEvent } from '../shared/contract.ts';
import { useAuth } from './auth.tsx';
import {
  queryKeys,
  syncThread,
  type ThreadData,
  updateThreadSession,
  upsertSession,
} from './cache.ts';
import { useRoute } from './router.tsx';
import { playMessageSound, unlockSoundOnInteraction } from './sound.ts';

interface RealtimeValue {
  connected: boolean;
  replaced: boolean;
  unread: ReadonlySet<string>;
  markRead: (id?: string) => void;
}

const RealtimeContext = createContext<RealtimeValue | null>(null);

function base64Url(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function isAdminEvent(value: unknown): value is AdminEvent {
  if (!value || typeof value !== 'object') return false;
  const record = value as { session?: unknown; messageId?: unknown };
  if (!record.session || typeof record.session !== 'object') return false;
  const session = record.session as { id?: unknown };
  return (
    typeof session.id === 'string' &&
    (record.messageId === null || typeof record.messageId === 'string')
  );
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { token } = useAuth();
  const route = useRoute();
  const queryClient = useQueryClient();
  const routeRef = useRef(route);
  routeRef.current = route;

  const [connected, setConnected] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [unread, setUnread] = useState<Set<string>>(() => new Set());
  const connectedRef = useRef(false);
  const replacedRef = useRef(false);

  useEffect(() => unlockSoundOnInteraction(), []);

  const markRead = useCallback((id?: string) => {
    if (document.hidden) return;
    const current = routeRef.current;
    const target = id ?? (current.name === 'chat' ? current.id : null);
    if (!target) return;
    setUnread((previous) => {
      if (!previous.has(target)) return previous;
      const next = new Set(previous);
      next.delete(target);
      return next;
    });
  }, []);

  useEffect(() => {
    if (route.name === 'chat') markRead(route.id);
  }, [route, markRead]);

  useEffect(() => {
    const onVisibility = () => {
      const current = routeRef.current;
      if (!document.hidden && current.name === 'chat') markRead(current.id);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [markRead]);

  useEffect(() => {
    document.title = `${unread.size ? `(${unread.size}) ` : ''}Webtel · Support inbox`;
  }, [unread]);

  useEffect(
    () => () => {
      document.title = 'Webtel · Support inbox';
    },
    [],
  );

  const resync = useCallback(
    (includeStatic = true) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.sessions,
        refetchType: 'active',
      });
      const current = routeRef.current;
      if (current.name === 'chat') {
        void syncThread(queryClient, current.id).catch(() => {});
      }
      if (includeStatic) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.sites, refetchType: 'active' });
        void queryClient.invalidateQueries({ queryKey: queryKeys.config, refetchType: 'active' });
      }
    },
    [queryClient],
  );

  useEffect(() => {
    if (!token) return;
    let ws: WebSocket | null = null;
    let stopped = false;
    let up = false;
    let delay = 2000;
    let waiting: number | undefined;
    let retry: number | undefined;

    const setConn = (next: boolean) => {
      connectedRef.current = next;
      setConnected(next);
    };
    const setRep = (next: boolean) => {
      replacedRef.current = next;
      setReplaced(next);
    };

    const scheduleReconnect = () => {
      const wait = Math.min(300_000, Math.max(2000, delay * (0.5 + Math.random())));
      delay = Math.min(delay * 2, 300_000);
      retry = window.setTimeout(() => {
        retry = undefined;
        connect();
      }, wait);
    };

    const drop = (reconnect = true) => {
      window.clearTimeout(waiting);
      window.clearTimeout(retry);
      waiting = undefined;
      retry = undefined;
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {}
      }
      ws = null;
      up = false;
      if (stopped) return;
      setConn(false);
      if (!reconnect) {
        setRep(true);
        return;
      }
      if (!document.hidden) scheduleReconnect();
    };

    const handleEvent = (raw: string) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }
      if (!isAdminEvent(parsed)) return;
      const event = parsed;
      const session = event.session;
      upsertSession(queryClient, session);
      updateThreadSession(queryClient, session);

      // Visitor messages leave a chat open; replies make it pending.
      if (event.messageId && session.status === 'open') playMessageSound();

      const current = routeRef.current;
      const selectedVisible =
        current.name === 'chat' && current.id === session.id && !document.hidden;
      setUnread((previous) => {
        const shouldBeUnread = Boolean(event.messageId) && session.status === 'open';
        const shouldRemove = !shouldBeUnread || selectedVisible;
        if (shouldRemove) {
          if (!previous.has(session.id)) return previous;
          const next = new Set(previous);
          next.delete(session.id);
          return next;
        }
        if (previous.has(session.id)) return previous;
        const next = new Set(previous);
        next.add(session.id);
        return next;
      });

      if (event.messageId && current.name === 'chat' && current.id === session.id) {
        const cached = queryClient.getQueryData<ThreadData>(queryKeys.thread(session.id));
        const exists = cached?.messages.some((message) => message.id === event.messageId) ?? false;
        if (!exists) void syncThread(queryClient, session.id).catch(() => {});
      }
    };

    const connect = () => {
      if (stopped || ws || replacedRef.current) return;
      window.clearTimeout(retry);
      retry = undefined;
      const url = new URL('/api/admin/live', window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      let socket: WebSocket;
      try {
        socket = new WebSocket(url.href, ['webtel', `auth.${base64Url(token)}`]);
      } catch {
        drop();
        return;
      }
      ws = socket;
      waiting = window.setTimeout(() => {
        if (ws === socket) drop();
      }, 8000);

      socket.onopen = () => {
        if (ws !== socket) return;
        window.clearTimeout(waiting);
        waiting = undefined;
        up = true;
        setConn(true);
        resync();
      };
      socket.onmessage = (event) => {
        if (ws !== socket) return;
        if (event.data === 'pong') {
          window.clearTimeout(waiting);
          waiting = undefined;
          delay = 2000;
          return;
        }
        if (typeof event.data === 'string') handleEvent(event.data);
      };
      socket.onclose = (event) => {
        if (ws !== socket) return;
        drop(event.code !== 1008);
      };
    };

    const ping = () => {
      if (!up || waiting !== undefined) return;
      try {
        ws?.send('ping');
      } catch {
        return;
      }
      waiting = window.setTimeout(() => drop(), 10_000);
    };

    const onVisible = () => {
      if (document.hidden || replacedRef.current) return;
      if (up) ping();
      else connect();
    };

    const timers = [
      window.setInterval(ping, 60_000),
      window.setInterval(() => {
        if (!connectedRef.current && !replacedRef.current && !document.hidden) resync(false);
      }, 30_000),
    ];
    document.addEventListener('visibilitychange', onVisible);
    connect();

    return () => {
      stopped = true;
      for (const timer of timers) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearTimeout(waiting);
      window.clearTimeout(retry);
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        try {
          ws.close();
        } catch {}
      }
      ws = null;
    };
  }, [token, queryClient, resync]);

  const value = useMemo<RealtimeValue>(
    () => ({ connected, replaced, unread, markRead }),
    [connected, replaced, unread, markRead],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeValue {
  const value = useContext(RealtimeContext);
  if (!value) throw new Error('useRealtime must be used inside RealtimeProvider');
  return value;
}
