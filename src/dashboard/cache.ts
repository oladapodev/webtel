import type { QueryClient } from '@tanstack/react-query';
import type { AdminConfig, Message, SessionSummary, Site } from '../shared/contract.ts';
import { api } from './api.ts';

export interface ThreadData {
  session: SessionSummary;
  messages: Message[];
}

export const queryKeys = {
  config: ['config'] as const,
  sites: ['sites'] as const,
  sessions: ['sessions'] as const,
  thread: (id: string) => ['thread', id] as const,
};

export async function fetchConfig(): Promise<AdminConfig> {
  return api<AdminConfig>('config');
}

export async function fetchSites(): Promise<Site[]> {
  const data = await api<{ sites: Site[] }>('sites');
  return data.sites;
}

export async function fetchSessions(): Promise<SessionSummary[]> {
  const data = await api<{ sessions: SessionSummary[] }>('sessions');
  return data.sessions;
}

export function upsertSiteCache(client: QueryClient, site: Site): void {
  client.setQueryData<Site[]>(queryKeys.sites, (old) => {
    if (!old) return [site];
    return old.some((item) => item.id === site.id)
      ? old.map((item) => (item.id === site.id ? site : item))
      : [...old, site];
  });
}

export function removeSiteCache(client: QueryClient, id: string): void {
  client.setQueryData<Site[]>(queryKeys.sites, (old) => old?.filter((item) => item.id !== id));
}

export function upsertSession(client: QueryClient, session: SessionSummary): void {
  client.setQueryData<SessionSummary[]>(queryKeys.sessions, (old) => {
    if (!old) return old;
    const next = [session, ...old.filter((item) => item.id !== session.id)];
    next.sort((a, b) => b.updated_at - a.updated_at);
    return next.slice(0, 200);
  });
}

export function updateThreadSession(client: QueryClient, session: SessionSummary): void {
  client.setQueriesData<ThreadData>({ queryKey: ['thread'] }, (old) =>
    old && old.session.id === session.id ? { ...old, session } : old,
  );
}

export function mergeMessages(
  existing: readonly Message[],
  incoming: readonly Message[],
): Message[] {
  const byId = new Map<string, Message>();
  for (const message of existing) byId.set(message.id, message);
  for (const message of incoming) {
    if (!byId.has(message.id)) byId.set(message.id, message);
  }
  return Array.from(byId.values()).sort(
    (a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id),
  );
}

const inFlightThreads = new Map<string, Promise<ThreadData>>();

export function fetchThread(client: QueryClient, id: string): Promise<ThreadData> {
  const pending = inFlightThreads.get(id);
  if (pending) return pending;

  const key = queryKeys.thread(id);
  const run = (async () => {
    const existing = client.getQueryData<ThreadData>(key);
    const last =
      existing?.messages.reduce((max, message) => Math.max(max, message.created_at), 0) ?? 0;
    const after = last > 0 ? `?after=${Math.max(0, last - 10_000)}` : '';
    const result = await api<{ session: SessionSummary; messages: Message[] }>(
      `sessions/${encodeURIComponent(id)}/messages${after}`,
    );
    const current = client.getQueryData<ThreadData>(key);
    const base = current?.messages ?? existing?.messages ?? [];
    return { session: result.session, messages: mergeMessages(base, result.messages) };
  })();

  const tracked = run.finally(() => {
    inFlightThreads.delete(id);
  });
  inFlightThreads.set(id, tracked);
  return tracked;
}

export async function syncThread(client: QueryClient, id: string): Promise<ThreadData> {
  // A request already in flight may have read the database before the change we were told about.
  await inFlightThreads.get(id)?.catch(() => {});
  const data = await fetchThread(client, id);
  client.setQueryData<ThreadData>(queryKeys.thread(id), (old) =>
    old ? { session: data.session, messages: mergeMessages(old.messages, data.messages) } : data,
  );
  upsertSession(client, data.session);
  return data;
}
