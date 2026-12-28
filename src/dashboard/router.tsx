import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { createContext, useContext, useEffect, useState } from 'react';

export type Route =
  | { name: 'inbox' }
  | { name: 'chat'; id: string }
  | { name: 'sites' }
  | { name: 'site'; id: string }
  | { name: 'site-new' }
  | { name: 'settings' };

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '').replace(/^\/+/, '');
  if (!path) return { name: 'inbox' };
  const parts = path.split('/').filter(Boolean);
  const head = parts[0];
  if (head === 'chat' && parts[1]) return { name: 'chat', id: safeDecode(parts[1]) };
  if (head === 'sites') {
    if (!parts[1]) return { name: 'sites' };
    if (parts[1] === 'new') return { name: 'site-new' };
    return { name: 'site', id: safeDecode(parts[1]) };
  }
  if (head === 'settings') return { name: 'settings' };
  return { name: 'inbox' };
}

/** Reads the current hash, translating legacy `#chat=<id>` links from Telegram. */
export function readRoute(): Route {
  const hash = window.location.hash;
  const legacy = /^#chat=([a-f0-9-]{36})$/i.exec(hash);
  if (legacy?.[1]) {
    const id = legacy[1];
    const next = `#/chat/${id}`;
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${window.location.search}${next}`,
    );
    return { name: 'chat', id };
  }
  return parseHash(hash);
}

export function navigate(path: string): void {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const target = `#${normalized}`;
  if (window.location.hash === target) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  window.location.hash = target;
}

const RouteContext = createContext<Route>({ name: 'inbox' });

export function RouterProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>(() => readRoute());

  useEffect(() => {
    const onHashChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return <RouteContext.Provider value={route}>{children}</RouteContext.Provider>;
}

export function useRoute(): Route {
  return useContext(RouteContext);
}

interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
}

export function Link({ to, ...props }: LinkProps) {
  const normalized = to.startsWith('/') ? to : `/${to}`;
  return <a href={`#${normalized}`} {...props} />;
}
