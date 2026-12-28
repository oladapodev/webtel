import type { WidgetConfig, WidgetSettings } from '../shared/contract.ts';
import { deadline } from './api.ts';
import type { WebtelLabels, WebtelOptions } from './types.ts';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_MESSAGE = 3000;

const MAX_NAME = 80;
const MAX_EMAIL = 254;
const ACCENT = /^#[0-9a-f]{6}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FONT = /^[\p{L}\p{N}\s,'"_.-]+$/u;

export const DEFAULT_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

export const defaultSettings: WidgetSettings = {
  accent: '#4f46e5',
  position: 'right',
  theme: 'auto',
  launcherLabel: 'Chat with us',
  title: 'Support',
  greeting: 'Hi there. How can we help?',
  intro: 'Leave us a message and we will get back to you here.',
  email: 'optional',
  sound: true,
};

export const defaultLabels: WebtelLabels = {
  launcher: 'Open support chat',
  close: 'Close support chat',
  unread: 'unread',
  statusStart: 'A real conversation starts here.',
  conversation: 'Conversation',
  statusOpen: 'Open',
  statusPending: 'Pending',
  statusResolved: 'Resolved',
  nameLabel: 'Your name',
  namePlaceholder: 'Name',
  emailLabel: 'Email',
  emailOptional: '(optional)',
  emailRequired: '(required)',
  emailPlaceholder: 'you@example.com',
  begin: 'Start a conversation',
  nameRequired: 'Please enter your name.',
  emailRequiredError: 'Please enter your email.',
  emailInvalid: 'Enter a valid email.',
  empty: 'You’re connected. Tell us what’s on your mind.',
  messages: 'Support messages',
  you: 'You',
  support: 'Support',
  messageLabel: 'Your message',
  messagePlaceholder: 'Write your message…',
  captionPlaceholder: 'Add a caption (optional)…',
  send: 'Send message',
  attach: 'Attach file',
  attachHint: 'Up to 10 MB',
  removeFile: 'Remove attachment',
  fileTooLarge: 'Choose a file no larger than 10 MB.',
  attachment: 'Attachment',
  imageAttachment: 'Image attachment',
  loadingAttachment: 'Loading attachment…',
  download: 'Download',
  retryDownload: 'Retry download',
  retry: 'Retry',
  sessionExpired: 'Your session expired. Start a new conversation.',
  timeout: 'Request timed out. Please retry.',
  networkError: 'Could not connect. Please try again.',
  downloadFailed: 'Download failed. Please try again.',
  unsafeUrl: 'Unsafe attachment URL blocked.',
  messageRequired: 'Write a message or attach a file.',
  messageTooLong: 'Message must be 3000 characters or fewer.',
};

export interface ResolvedOptions extends WidgetSettings {
  hideLauncher: boolean;
  autoOpen: boolean;
  zIndex: number;
  offset: { x: number; y: number };
  width: number;
  height: number;
  radius: number;
  fontFamily: string;
  css: string;
  labels: WebtelLabels;
  user: { name?: string; email?: string };
  launcherIcon: Node | (() => Node) | null;
}

const DEFAULTS: ResolvedOptions = {
  ...defaultSettings,
  hideLauncher: false,
  autoOpen: false,
  zIndex: 2147483000,
  offset: { x: 20, y: 20 },
  width: 380,
  height: 600,
  radius: 16,
  fontFamily: DEFAULT_FONT,
  css: '',
  labels: defaultLabels,
  user: {},
  launcherIcon: null,
};

const SETTING_KEYS = new Set<string>([
  'accent',
  'position',
  'theme',
  'launcherLabel',
  'title',
  'greeting',
  'intro',
  'email',
  'hideLauncher',
  'autoOpen',
  'sound',
  'zIndex',
  'offset',
  'width',
  'height',
  'radius',
  'fontFamily',
  'css',
  'labels',
  'user',
  'launcherIcon',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function warnInvalid(keys: string[]): void {
  if (keys.length) console.warn(`[Webtel] Ignoring invalid option(s): ${keys.join(', ')}`);
}

function text(value: unknown, min: number, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length >= min && trimmed.length <= max ? trimmed : undefined;
}

function positive(value: unknown, allowZero = false): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return allowZero ? (value >= 0 ? value : undefined) : value > 0 ? value : undefined;
}

function collectNested(
  input: Record<string, unknown>,
  out: WebtelOptions,
  invalid: string[],
): void {
  const offsetValue = Object.hasOwn(input, 'offset') ? input.offset : undefined;
  if (offsetValue !== undefined) {
    if (!isRecord(offsetValue)) invalid.push('offset');
    else {
      const offset: { x?: number; y?: number } = {};
      for (const axis of ['x', 'y'] as const) {
        const value = offsetValue[axis];
        if (value === undefined) continue;
        const number = positive(value, true);
        if (number === undefined) invalid.push(`offset.${axis}`);
        else offset[axis] = number;
      }
      if (Object.keys(offset).length) out.offset = offset;
    }
  }
  const labelsValue = Object.hasOwn(input, 'labels') ? input.labels : undefined;
  if (labelsValue !== undefined) {
    if (!isRecord(labelsValue)) invalid.push('labels');
    else {
      const labels: Partial<WebtelLabels> = {};
      for (const key of Object.keys(defaultLabels) as (keyof WebtelLabels)[]) {
        const entry = labelsValue[key];
        if (entry === undefined) continue;
        if (typeof entry === 'string' && entry.length <= 500) labels[key] = entry;
        else invalid.push(`labels.${key}`);
      }
      for (const key of Object.keys(labelsValue)) {
        if (!Object.hasOwn(defaultLabels, key)) invalid.push(`labels.${key}`);
      }
      if (Object.keys(labels).length) out.labels = labels;
    }
  }
  const userValue = Object.hasOwn(input, 'user') ? input.user : undefined;
  if (userValue !== undefined) {
    if (!isRecord(userValue)) invalid.push('user');
    else {
      const user: { name?: string; email?: string } = {};
      if (userValue.name !== undefined) {
        if (typeof userValue.name === 'string' && userValue.name.trim().length <= MAX_NAME)
          user.name = userValue.name.trim();
        else invalid.push('user.name');
      }
      if (userValue.email !== undefined) {
        if (typeof userValue.email === 'string' && userValue.email.trim().length <= MAX_EMAIL)
          user.email = userValue.email.trim();
        else invalid.push('user.email');
      }
      if (Object.keys(user).length) out.user = user;
    }
  }
  const icon = Object.hasOwn(input, 'launcherIcon') ? input.launcherIcon : undefined;
  if (icon !== undefined) {
    if (typeof icon === 'function' || (typeof Node !== 'undefined' && icon instanceof Node))
      out.launcherIcon = icon as Node | (() => Node);
    else invalid.push('launcherIcon');
  }
}

function collect(input: unknown, out: WebtelOptions, invalid: string[]): void {
  if (!isRecord(input)) {
    invalid.push('options');
    return;
  }
  try {
    const get = (key: string): unknown => (Object.hasOwn(input, key) ? input[key] : undefined);
    for (const key of Object.keys(input)) {
      if (!SETTING_KEYS.has(key)) invalid.push(key);
    }
    const accent = get('accent');
    if (accent !== undefined) {
      if (typeof accent === 'string' && ACCENT.test(accent)) out.accent = accent;
      else invalid.push('accent');
    }
    const position = get('position');
    if (position !== undefined) {
      if (position === 'left' || position === 'right') out.position = position;
      else invalid.push('position');
    }
    const theme = get('theme');
    if (theme !== undefined) {
      if (theme === 'light' || theme === 'dark' || theme === 'auto') out.theme = theme;
      else invalid.push('theme');
    }
    const launcherLabel = get('launcherLabel');
    if (launcherLabel !== undefined) {
      const value = text(launcherLabel, 0, 30);
      if (value !== undefined) out.launcherLabel = value;
      else invalid.push('launcherLabel');
    }
    for (const key of ['title', 'greeting', 'intro'] as const) {
      const value = get(key);
      if (value === undefined) continue;
      const parsed = text(
        value,
        key === 'intro' ? 0 : 1,
        key === 'title' ? 60 : key === 'greeting' ? 120 : 300,
      );
      if (parsed !== undefined) out[key] = parsed;
      else invalid.push(key);
    }
    const email = get('email');
    if (email !== undefined) {
      if (email === 'hidden' || email === 'optional' || email === 'required') out.email = email;
      else invalid.push('email');
    }
    for (const key of ['hideLauncher', 'autoOpen', 'sound'] as const) {
      const value = get(key);
      if (value === undefined) continue;
      if (typeof value === 'boolean') out[key] = value;
      else invalid.push(key);
    }
    const zIndex = get('zIndex');
    if (zIndex !== undefined) {
      const value = positive(zIndex, true);
      if (value !== undefined) out.zIndex = Math.trunc(value);
      else invalid.push('zIndex');
    }
    for (const key of ['width', 'height'] as const) {
      const value = get(key);
      if (value === undefined) continue;
      const parsed = positive(value);
      if (parsed !== undefined) out[key] = parsed;
      else invalid.push(key);
    }
    const radius = get('radius');
    if (radius !== undefined) {
      const value = positive(radius, true);
      if (value !== undefined) out.radius = value;
      else invalid.push('radius');
    }
    const fontFamily = get('fontFamily');
    if (fontFamily !== undefined) {
      const value = text(fontFamily, 1, 200);
      if (value !== undefined && FONT.test(value)) out.fontFamily = value;
      else invalid.push('fontFamily');
    }
    const css = get('css');
    if (css !== undefined) {
      if (typeof css === 'string') out.css = css;
      else invalid.push('css');
    }
    collectNested(input, out, invalid);
  } catch {
    invalid.push('options');
  }
}

export function sanitizeOptions(input: unknown): WebtelOptions {
  const invalid: string[] = [];
  const out: WebtelOptions = {};
  collect(input, out, invalid);
  warnInvalid(invalid);
  return out;
}

function parseBooleanAttribute(raw: string): boolean | undefined {
  const value = raw.trim().toLowerCase();
  if (value === '' || value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

export function readPageOptions(script: HTMLScriptElement, settings: unknown): WebtelOptions {
  const out: WebtelOptions = {};
  const invalid: string[] = [];
  const raw: Record<string, unknown> = {};
  const attributes: Array<[string, keyof WebtelOptions]> = [
    ['data-accent', 'accent'],
    ['data-position', 'position'],
    ['data-theme', 'theme'],
    ['data-launcher-label', 'launcherLabel'],
    ['data-title', 'title'],
    ['data-greeting', 'greeting'],
    ['data-intro', 'intro'],
    ['data-email', 'email'],
  ];
  for (const [attribute, key] of attributes) {
    const value = script.getAttribute(attribute);
    if (value !== null) raw[key] = value;
  }
  const booleans: Array<[string, 'hideLauncher' | 'autoOpen' | 'sound']> = [
    ['data-hide-launcher', 'hideLauncher'],
    ['data-auto-open', 'autoOpen'],
    ['data-sound', 'sound'],
  ];
  for (const [attribute, key] of booleans) {
    const value = script.getAttribute(attribute);
    if (value === null) continue;
    const parsed = parseBooleanAttribute(value);
    if (parsed === undefined) invalid.push(key);
    else raw[key] = parsed;
  }
  collect(raw, out, invalid);
  if (settings !== undefined) {
    const parsed: WebtelOptions = {};
    collect(settings, parsed, invalid);
    Object.assign(out, parsed);
  }
  warnInvalid(invalid);
  return out;
}

export function mergePageOptions(base: WebtelOptions, next: WebtelOptions): WebtelOptions {
  const merged: WebtelOptions = { ...base };
  const { offset, labels, user, ...plain } = next;
  Object.assign(merged, plain);
  if (offset) merged.offset = { ...(base.offset ?? {}), ...offset };
  if (labels) merged.labels = { ...(base.labels ?? {}), ...labels };
  if (user) merged.user = { ...(base.user ?? {}), ...user };
  return merged;
}

export function resolveOptions(
  apiWidget: WidgetSettings | null,
  page: WebtelOptions,
): ResolvedOptions {
  const resolved = { ...DEFAULTS, ...(apiWidget ?? {}), ...page } as ResolvedOptions;
  resolved.labels = { ...defaultLabels, ...(page.labels ?? {}) };
  resolved.offset = {
    x: page.offset?.x ?? DEFAULTS.offset.x,
    y: page.offset?.y ?? DEFAULTS.offset.y,
  };
  resolved.user = { ...(page.user ?? {}) };
  resolved.launcherIcon = page.launcherIcon ?? null;
  return resolved;
}

function settingsFrom(input: Record<string, unknown>): WidgetSettings {
  const options: WebtelOptions = {};
  collect(input, options, []);
  return {
    accent: options.accent ?? defaultSettings.accent,
    position: options.position ?? defaultSettings.position,
    theme: options.theme ?? defaultSettings.theme,
    launcherLabel: options.launcherLabel ?? defaultSettings.launcherLabel,
    title: options.title ?? defaultSettings.title,
    greeting: options.greeting ?? defaultSettings.greeting,
    intro: options.intro ?? defaultSettings.intro,
    email: options.email ?? defaultSettings.email,
    sound: options.sound ?? defaultSettings.sound,
  };
}

function sanitizeConfig(value: unknown): WidgetConfig | null {
  if (!isRecord(value) || typeof value.enabled !== 'boolean') return null;
  if (!value.enabled) return { enabled: false };
  if (!isRecord(value.widget)) return null;
  return { enabled: true, widget: settingsFrom(value.widget) };
}

function readStored(key: string): WidgetConfig | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return sanitizeConfig(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

function storeConfig(key: string, config: WidgetConfig): void {
  try {
    localStorage.setItem(key, JSON.stringify(config));
  } catch {}
}

export async function fetchConfig(
  origin: string,
  siteId: string,
  parent?: AbortSignal,
): Promise<WidgetConfig> {
  const key = `webtel-config:${origin}:${siteId}`;
  let fetched: WidgetConfig | null = null;
  const timer = deadline(10000, parent);
  try {
    const response = await fetch(`${origin}/api/widget/${encodeURIComponent(siteId)}`, {
      signal: timer.signal,
    });
    if (response.ok) fetched = sanitizeConfig(await response.json());
  } catch {
  } finally {
    timer.clear();
  }
  if (fetched) {
    storeConfig(key, fetched);
    return fetched;
  }
  return readStored(key) ?? { enabled: true, widget: { ...defaultSettings } };
}

export function validEmail(value: string): boolean {
  return value.length <= MAX_EMAIL && EMAIL.test(value);
}

export function validName(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length >= 1 && trimmed.length <= MAX_NAME ? trimmed : null;
}
