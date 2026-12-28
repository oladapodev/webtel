import type { AdminConfig } from '../shared/contract.ts';

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let tokenProvider: () => string = () => '';
let unauthorizedHandler: () => void = () => {};

export function configureApi(handlers: {
  getToken: () => string;
  onUnauthorized: () => void;
}): void {
  tokenProvider = handlers.getToken;
  unauthorizedHandler = handlers.onUnauthorized;
}

export function notifyUnauthorized(): void {
  unauthorizedHandler();
}

interface RequestOptions {
  method?: string;
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
  token?: string;
  suppressUnauthorized?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = options.token ?? tokenProvider();
  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = options.form ? 60_000 : 12_000;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const external = options.signal;
  const abortFromExternal = () => controller.abort();
  if (external?.aborted) controller.abort();
  else external?.addEventListener('abort', abortFromExternal);

  try {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let body: BodyInit | undefined;
    if (options.form) {
      body = options.form;
    } else if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.json);
    }

    let response: Response;
    try {
      response = await fetch(`/api/admin/${path}`, {
        method: options.method ?? (body ? 'POST' : 'GET'),
        headers,
        body,
        signal: controller.signal,
        redirect: 'error',
      });
    } catch (error) {
      if (timedOut) throw new ApiError(0, 'Request timed out. Please retry.');
      if (external?.aborted) throw error;
      throw new ApiError(0, 'Network error. Please retry.');
    }

    if (!response.ok) {
      let message = '';
      try {
        const detail = (await response.json()) as { error?: unknown };
        if (typeof detail?.error === 'string') message = detail.error;
      } catch {}
      if (!message) {
        message =
          response.status === 401
            ? 'Sign in with a valid admin password.'
            : `Request failed (${response.status}). Please retry.`;
      }
      if (response.status === 401 && !options.suppressUnauthorized) unauthorizedHandler();
      throw new ApiError(response.status, message);
    }

    return (await response.json()) as T;
  } finally {
    window.clearTimeout(timer);
    external?.removeEventListener('abort', abortFromExternal);
  }
}

export function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return request<T>(path, options);
}

export function fetchAdminConfig(options: { token?: string; suppressUnauthorized?: boolean } = {}) {
  return api<AdminConfig>('config', options);
}
