import type { Attachment, Message, SessionStatus } from '../shared/contract.ts';
import type { WebtelLabels } from './types.ts';

export interface SessionCreds {
  id: string;
  token: string;
  status: SessionStatus;
  /** Time of the newest reply the visitor has seen. Missing in sessions saved by older versions. */
  read?: number;
  unread?: number;
}

export interface Deadline {
  signal: AbortSignal;
  timedOut: () => boolean;
  clear: () => void;
}

export class ApiError extends Error {
  declare status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export function isExpired(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403 || error.status === 404)
  );
}

export function deadline(ms: number, parent?: AbortSignal): Deadline {
  const controller = new AbortController();
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    controller.abort();
  }, ms);
  const onAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) onAbort();
    else parent.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => expired,
    clear() {
      clearTimeout(timer);
      parent?.removeEventListener('abort', onAbort);
    },
  };
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseStatus(value: unknown): SessionStatus | null {
  return value === 'open' || value === 'pending' || value === 'resolved' ? value : null;
}

export function parseSession(raw: string | null): SessionCreds | null {
  try {
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return null;
    if (
      typeof value.id !== 'string' ||
      !value.id ||
      typeof value.token !== 'string' ||
      !value.token
    )
      return null;
    return {
      id: value.id,
      token: value.token,
      status: parseStatus(value.status) ?? 'open',
      ...(typeof value.read === 'number' ? { read: value.read } : {}),
      ...(typeof value.unread === 'number' ? { unread: value.unread } : {}),
    };
  } catch {
    return null;
  }
}

export function loadSession(key: string): SessionCreds | null {
  try {
    return parseSession(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function saveSession(key: string, session: SessionCreds | null): void {
  try {
    if (session) localStorage.setItem(key, JSON.stringify(session));
    else localStorage.removeItem(key);
  } catch {}
}

function errorText(detail: unknown): string | null {
  if (!isRecord(detail)) return null;
  const error = detail.error;
  if (typeof error === 'string' && error.trim()) return error;
  if (isRecord(error) && typeof error.message === 'string') return error.message;
  if (typeof detail.message === 'string') return detail.message;
  return null;
}

function buildHeaders(session: SessionCreds | null, form: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!form) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session.token}`;
  return headers;
}

async function jsonRequest(
  origin: string,
  session: SessionCreds | null,
  method: string,
  path: string,
  body: string | FormData | undefined,
  timeout: number,
  labels: WebtelLabels,
  parent?: AbortSignal,
): Promise<unknown> {
  const timer = deadline(timeout, parent);
  try {
    let response: Response;
    try {
      response = await fetch(`${origin}/api/${path}`, {
        method,
        headers: buildHeaders(session, body instanceof FormData),
        body,
        signal: timer.signal,
      });
    } catch (error) {
      if (timer.timedOut()) throw new Error(labels.timeout);
      if (parent?.aborted) throw error;
      throw new Error(labels.networkError);
    }
    if (!response.ok) {
      let detail: unknown = null;
      try {
        detail = await response.json();
      } catch {}
      const message = errorText(detail) ?? labels.networkError;
      throw new ApiError(response.status, message);
    }
    try {
      return await response.json();
    } catch (error) {
      if (timer.timedOut()) throw new Error(labels.timeout);
      if (parent?.aborted) throw error;
      throw new Error(labels.networkError);
    }
  } finally {
    timer.clear();
  }
}

export async function createSession(
  origin: string,
  siteId: string,
  name: string,
  email: string,
  pageUrl: string,
  labels: WebtelLabels,
  parent?: AbortSignal,
): Promise<SessionCreds> {
  const payload: Record<string, string> = { siteId, name };
  if (email) payload.email = email;
  if (pageUrl) payload.pageUrl = pageUrl;
  const result = await jsonRequest(
    origin,
    null,
    'POST',
    'sessions',
    JSON.stringify(payload),
    12000,
    labels,
    parent,
  );
  if (!isRecord(result) || typeof result.id !== 'string' || typeof result.token !== 'string')
    throw new Error(labels.networkError);
  return { id: result.id, token: result.token, status: parseStatus(result.status) ?? 'open' };
}

function parseAttachment(value: unknown): Attachment | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.name !== 'string' ||
    typeof value.mime !== 'string' ||
    typeof value.size !== 'number' ||
    !Number.isFinite(value.size) ||
    typeof value.url !== 'string'
  )
    return null;
  return { name: value.name, mime: value.mime, size: value.size, url: value.url };
}

function parseMessage(value: unknown): Message | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== 'string' ||
    (value.role !== 'visitor' && value.role !== 'agent') ||
    typeof value.body !== 'string' ||
    typeof value.created_at !== 'number' ||
    !Number.isFinite(value.created_at)
  )
    return null;
  const attachment = value.attachment === undefined ? null : parseAttachment(value.attachment);
  if (value.attachment !== undefined && !attachment) return null;
  return {
    id: value.id,
    role: value.role,
    body: value.body,
    created_at: value.created_at,
    ...(attachment ? { attachment } : {}),
  };
}

export interface MessagesPage {
  status: SessionStatus;
  messages: Message[];
}

export async function fetchMessages(
  origin: string,
  session: SessionCreds,
  after: number | null,
  labels: WebtelLabels,
  parent?: AbortSignal,
): Promise<MessagesPage> {
  const query = after === null ? '' : `?after=${after}`;
  const path = `sessions/${encodeURIComponent(session.id)}/messages${query}`;
  const result = await jsonRequest(origin, session, 'GET', path, undefined, 12000, labels, parent);
  if (!isRecord(result) || !Array.isArray(result.messages)) throw new Error(labels.networkError);
  const status = isRecord(result.session) ? parseStatus(result.session.status) : null;
  const messages: Message[] = [];
  for (const item of result.messages) {
    const message = parseMessage(item);
    if (message) messages.push(message);
  }
  return { status: status ?? session.status, messages };
}

export interface SendResult {
  id: string | null;
}

function resultId(result: unknown): string | null {
  return isRecord(result) && typeof result.id === 'string' ? result.id : null;
}

export async function postMessage(
  origin: string,
  session: SessionCreds,
  body: string,
  clientId: string,
  labels: WebtelLabels,
  parent?: AbortSignal,
): Promise<SendResult> {
  const path = `sessions/${encodeURIComponent(session.id)}/messages`;
  const result = await jsonRequest(
    origin,
    session,
    'POST',
    path,
    JSON.stringify({ body, clientId }),
    12000,
    labels,
    parent,
  );
  return { id: resultId(result) };
}

export async function postAttachment(
  origin: string,
  session: SessionCreds,
  file: File,
  clientId: string,
  caption: string,
  labels: WebtelLabels,
  parent?: AbortSignal,
): Promise<SendResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('clientId', clientId);
  if (caption) form.append('caption', caption);
  const path = `sessions/${encodeURIComponent(session.id)}/attachments`;
  const result = await jsonRequest(origin, session, 'POST', path, form, 60000, labels, parent);
  return { id: resultId(result) };
}

export function attachmentUrl(
  origin: string,
  sessionId: string,
  messageId: string,
  url: string,
): string | null {
  try {
    const expected = `/api/sessions/${encodeURIComponent(sessionId)}/attachments/${encodeURIComponent(messageId)}`;
    const endpoint = new URL(url, origin);
    if (
      endpoint.origin !== origin ||
      endpoint.pathname !== expected ||
      endpoint.search ||
      endpoint.hash ||
      endpoint.username ||
      endpoint.password
    )
      return null;
    return endpoint.href;
  } catch {
    return null;
  }
}

export async function downloadAttachment(
  session: SessionCreds,
  href: string,
  labels: WebtelLabels,
  parent?: AbortSignal,
): Promise<Blob> {
  const timer = deadline(60000, parent);
  try {
    let response: Response;
    try {
      response = await fetch(href, {
        headers: { Authorization: `Bearer ${session.token}` },
        signal: timer.signal,
        redirect: 'error',
      });
    } catch (error) {
      if (timer.timedOut()) throw new Error(labels.timeout);
      if (parent?.aborted) throw error;
      throw new Error(labels.networkError);
    }
    if (!response.ok) throw new ApiError(response.status, labels.downloadFailed);
    try {
      return await response.blob();
    } catch (error) {
      if (timer.timedOut()) throw new Error(labels.timeout);
      if (parent?.aborted) throw error;
      throw new Error(labels.networkError);
    }
  } finally {
    timer.clear();
  }
}
