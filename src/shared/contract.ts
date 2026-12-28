// The API contract shared by the worker, the inbox and the widget.
// The widget must import types only, so Zod never ends up in its bundle.
import { z } from 'zod';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_MESSAGE = 3000;

const origin = z
  .string()
  .trim()
  .max(255)
  .transform((value, ctx) => {
    try {
      const url = new URL(value);
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password)
        return url.origin;
    } catch {}
    ctx.addIssue({ code: 'custom', message: 'Enter a full address, such as https://example.com.' });
    return z.NEVER;
  });

export const widgetSettings = z.object({
  accent: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a color such as #4f46e5.'),
  position: z.enum(['right', 'left']),
  theme: z.enum(['light', 'dark', 'auto']),
  launcherLabel: z.string().trim().max(30),
  title: z.string().trim().min(1).max(60),
  greeting: z.string().trim().min(1).max(120),
  intro: z.string().trim().max(300),
  email: z.enum(['hidden', 'optional', 'required']),
  sound: z.boolean(),
});
export type WidgetSettings = z.infer<typeof widgetSettings>;

export const defaultWidget: WidgetSettings = {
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

export const createSite = z.object({
  name: z.string().trim().min(1).max(60),
  origins: z.array(origin).min(1).max(20),
  widget: widgetSettings.partial().optional(),
});
export const updateSite = createSite.partial().extend({ enabled: z.boolean().optional() });
export type CreateSite = z.input<typeof createSite>;
export type UpdateSite = z.input<typeof updateSite>;

export interface Site {
  id: string;
  name: string;
  origins: string[];
  enabled: boolean;
  widget: WidgetSettings;
  created_at: number;
}

/** GET /api/widget/:siteId */
export type WidgetConfig = { enabled: false } | { enabled: true; widget: WidgetSettings };

export const sessionStatus = z.enum(['open', 'pending', 'resolved']);
export type SessionStatus = z.infer<typeof sessionStatus>;

export interface SessionSummary {
  id: string;
  name: string;
  email: string;
  site_id: string;
  page_url: string;
  status: SessionStatus;
  created_at: number;
  updated_at: number;
  last_message: string;
}

export interface Attachment {
  name: string;
  mime: string;
  size: number;
  url: string;
}

export interface Message {
  id: string;
  role: 'visitor' | 'agent';
  body: string;
  created_at: number;
  attachment?: Attachment;
}

/** GET /api/admin/config */
export interface AdminConfig {
  publicUrl: string;
  telegram: { configured: boolean; mode: 'notify' | 'chat' };
  usage: { visitorEventsToday: number; dailyVisitorLimit: number; retentionDays: number };
}

/** Pushed on /api/admin/live. messageId is null when only the status changed. */
export interface AdminEvent {
  session: SessionSummary;
  messageId: string | null;
}

/** Pushed on /api/sessions/:id/live. */
export interface VisitorEvent {
  status: SessionStatus;
  messageId: string | null;
}
