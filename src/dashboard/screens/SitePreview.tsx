import { useEffect, useRef } from 'react';
import type { WidgetSettings } from '../../shared/contract.ts';
import { resolveOptions } from '../../widget/config.ts';
import { effectiveTheme } from '../../widget/styles.ts';
import { createView, type View, type ViewHandlers } from '../../widget/view.ts';

const ignore = () => {};
const handlers: ViewHandlers = {
  launcherClick: ignore,
  close: ignore,
  start: ignore,
  send: ignore,
  fileChanged: ignore,
  fileError: ignore,
  mediaError: ignore,
};

// Sized to fit the preview card; everything else is what visitors get.
function previewOptions(settings: WidgetSettings, radius: number) {
  return resolveOptions(settings, { width: 280, height: 430, offset: { x: 14, y: 14 }, radius });
}

/** Renders the real widget, so the preview can never drift from what visitors see. */
export function SitePreview({
  settings,
  siteName,
  radius = 16,
}: {
  settings: WidgetSettings;
  siteName: string;
  radius?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<View | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const radiusRef = useRef(radius);
  radiusRef.current = radius;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const initial = settingsRef.current;
    const view = createView(
      window.location.origin,
      previewOptions(initial, radiusRef.current),
      effectiveTheme(initial.theme),
      handlers,
    );
    container.append(view.host);
    const panel = view.root.querySelector<HTMLElement>('.panel');
    if (panel) panel.hidden = false;
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  useEffect(() => {
    viewRef.current?.applyOptions(previewOptions(settings, radius), effectiveTheme(settings.theme));
  }, [settings, radius]);

  return (
    <div
      role="img"
      aria-label="Live preview of the chat widget"
      className="h-[540px] w-full overflow-hidden rounded-lg border bg-muted"
    >
      {/* The transform makes the widget's fixed positioning relative to this box. */}
      <div ref={containerRef} inert className="relative h-full transform-[translateZ(0)]">
        <div className="flex items-center justify-between border-b bg-card px-4 py-2.5">
          <span className="truncate text-xs font-medium">{siteName.trim() || 'Your website'}</span>
          <div className="flex gap-2">
            <span className="h-1.5 w-8 rounded-full bg-muted-foreground/20" />
            <span className="h-1.5 w-8 rounded-full bg-muted-foreground/20" />
          </div>
        </div>
      </div>
    </div>
  );
}
