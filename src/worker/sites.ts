import type { Context } from 'hono';
import {
  createSite,
  defaultWidget,
  type Site,
  updateSite,
  type WidgetConfig,
  type WidgetSettings,
  widgetSettings,
} from '../shared/contract.ts';
import { publicOrigin } from './auth.ts';
import type { HonoEnv } from './env.ts';
import { body, HttpError, invalidRequest, json } from './http.ts';

const SITE_CACHE_MS = 30_000;
let cache: { at: number; sites: Site[] } | null = null;

export function clearSiteCache() {
  cache = null;
}

type SiteRow = {
  id: string;
  name: string;
  origins: string;
  enabled: number;
  widget: string;
  created_at: number;
};

export function parseWidget(raw: string): WidgetSettings {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaultWidget;
    const result = widgetSettings.safeParse({ ...defaultWidget, ...parsed });
    return result.success ? result.data : defaultWidget;
  } catch {
    return defaultWidget;
  }
}

function parseOrigins(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed))
      return parsed.filter((value): value is string => typeof value === 'string');
  } catch {
    /* fall through to empty list */
  }
  return [];
}

function normalizeOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value.trim());
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password)
      return url.origin;
  } catch {
    /* invalid origin */
  }
  return null;
}

function rowToSite(row: SiteRow): Site {
  return {
    id: row.id,
    name: row.name,
    origins: parseOrigins(row.origins),
    enabled: Boolean(row.enabled),
    widget: parseWidget(row.widget),
    created_at: row.created_at,
  };
}

function newSiteId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let value = '';
  for (const byte of bytes) value += byte.toString(36).padStart(2, '0');
  return value.slice(0, 10);
}

async function importLegacySites(env: HonoEnv['Bindings']) {
  if (!env.SITES) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(env.SITES);
  } catch {
    return;
  }
  if (!Array.isArray(parsed)) return;
  const now = Date.now();
  const statements: D1PreparedStatement[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    if (typeof raw.id !== 'string' || !raw.id) continue;
    if (typeof raw.name !== 'string' || !raw.name) continue;
    if (!Array.isArray(raw.origins)) continue;
    const origins = raw.origins.map(normalizeOrigin).filter((v): v is string => v !== null);
    if (!origins.length) continue;
    statements.push(
      env.DB.prepare(
        'INSERT OR IGNORE INTO sites(id,name,origins,enabled,widget,created_at) VALUES(?,?,?,1,?,?)',
      ).bind(raw.id, raw.name, JSON.stringify(origins), JSON.stringify(defaultWidget), now),
    );
  }
  if (statements.length) await env.DB.batch(statements);
}

export async function getSites(env: HonoEnv['Bindings']): Promise<Site[]> {
  if (cache && Date.now() - cache.at < SITE_CACHE_MS) return cache.sites;
  let rows = await env.DB.prepare(
    'SELECT id,name,origins,enabled,widget,created_at FROM sites',
  ).all<SiteRow>();
  if (rows.results.length === 0 && env.SITES) {
    await importLegacySites(env);
    rows = await env.DB.prepare(
      'SELECT id,name,origins,enabled,widget,created_at FROM sites',
    ).all<SiteRow>();
  }
  const sites = rows.results.map(rowToSite);
  cache = { at: Date.now(), sites };
  return sites;
}

export async function findSite(env: HonoEnv['Bindings'], id: string): Promise<Site | null> {
  const row = await env.DB.prepare(
    'SELECT id,name,origins,enabled,widget,created_at FROM sites WHERE id=?',
  )
    .bind(id)
    .first<SiteRow>();
  return row ? rowToSite(row) : null;
}

export async function siteForRequest(
  env: HonoEnv['Bindings'],
  siteId: unknown,
  origin: string,
): Promise<Site | null> {
  if (typeof siteId !== 'string') return null;
  const site = (await getSites(env)).find((s) => s.id === siteId);
  if (!site?.enabled) return null;
  const publicUrlOrigin = publicOrigin(env);
  if (publicUrlOrigin && origin === publicUrlOrigin) return site;
  return site.origins.includes(origin) ? site : null;
}

export async function corsOriginAllowed(env: HonoEnv['Bindings'], origin: string) {
  if (!origin) return false;
  if (origin === publicOrigin(env)) return true;
  const sites = await getSites(env);
  return sites.some((site) => site.origins.includes(origin));
}

function mergeWidget(base: WidgetSettings, patch: Partial<WidgetSettings> | undefined) {
  if (!patch) return base;
  const parsed = widgetSettings.safeParse({ ...base, ...patch });
  return parsed.success ? parsed.data : base;
}

export async function listSites(c: Context<HonoEnv>) {
  return json({ sites: await getSites(c.env) });
}

export async function createSiteHandler(c: Context<HonoEnv>) {
  const data = await body(c.req.raw);
  const parsed = createSite.safeParse(data);
  if (!parsed.success) throw invalidRequest(parsed.error);
  const now = Date.now();
  const base = {
    name: parsed.data.name,
    origins: parsed.data.origins,
    enabled: true,
    widget: mergeWidget(defaultWidget, parsed.data.widget),
    created_at: now,
  };
  for (let attempt = 0; attempt < 5; attempt++) {
    const site: Site = { id: newSiteId(), ...base };
    const result = await c.env.DB.prepare(
      'INSERT OR IGNORE INTO sites(id,name,origins,enabled,widget,created_at) VALUES(?,?,?,1,?,?)',
    )
      .bind(
        site.id,
        site.name,
        JSON.stringify(site.origins),
        JSON.stringify(site.widget),
        site.created_at,
      )
      .run();
    if (result.meta.changes) {
      clearSiteCache();
      return json({ site }, 201);
    }
  }
  throw new HttpError(500, 'Could not create site.');
}

export async function updateSiteHandler(c: Context<HonoEnv>) {
  const id = c.req.param('id') || '';
  const existing = await findSite(c.env, id);
  if (!existing) throw new HttpError(404, 'Site not found.');
  const data = await body(c.req.raw);
  const parsed = updateSite.safeParse(data);
  if (!parsed.success) throw invalidRequest(parsed.error);
  const site: Site = {
    ...existing,
    name: parsed.data.name ?? existing.name,
    origins: parsed.data.origins ?? existing.origins,
    enabled: parsed.data.enabled ?? existing.enabled,
    widget: mergeWidget(existing.widget, parsed.data.widget),
  };
  await c.env.DB.prepare('UPDATE sites SET name=?,origins=?,enabled=?,widget=? WHERE id=?')
    .bind(
      site.name,
      JSON.stringify(site.origins),
      site.enabled ? 1 : 0,
      JSON.stringify(site.widget),
      id,
    )
    .run();
  clearSiteCache();
  return json({ site });
}

export async function deleteSiteHandler(c: Context<HonoEnv>) {
  const id = c.req.param('id') || '';
  const existing = await findSite(c.env, id);
  if (!existing) throw new HttpError(404, 'Site not found.');
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM sessions WHERE site_id=?')
    .bind(id)
    .first<{ n: number }>();
  if ((count?.n ?? 0) > 0)
    throw new HttpError(409, 'This site has conversations. Disable it instead of deleting it.');
  await c.env.DB.prepare('DELETE FROM sites WHERE id=?').bind(id).run();
  clearSiteCache();
  return json({ ok: true });
}

export async function widgetConfig(c: Context<HonoEnv>) {
  const siteId = c.req.param('siteId') || '';
  const site = (await getSites(c.env)).find((s) => s.id === siteId);
  const payload: WidgetConfig = site?.enabled
    ? { enabled: true, widget: site.widget }
    : { enabled: false };
  return Response.json(payload, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}
