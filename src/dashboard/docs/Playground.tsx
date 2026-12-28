import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { WidgetSettings } from '../../shared/contract.ts';
import { defaultSettings } from '../../widget/config.ts';
import { SitePreview } from '../screens/SitePreview.tsx';
import { CodeBlock } from './CodeBlock.tsx';

const DEFAULT_RADIUS = 16;
const SNIPPET_KEYS = [
  'accent',
  'position',
  'theme',
  'launcherLabel',
  'title',
  'greeting',
  'email',
] as const;

type PlaygroundValues = WidgetSettings & { radius: number };

export function Playground({ origin, siteId }: { origin: string; siteId: string | null }) {
  const [values, setValues] = useState<PlaygroundValues>(() => ({
    ...defaultSettings,
    radius: DEFAULT_RADIUS,
  }));
  const update = (patch: Partial<PlaygroundValues>) => {
    setValues((previous) => ({ ...previous, ...patch }));
  };

  const changed: Record<string, string | number> = {};
  for (const key of SNIPPET_KEYS) {
    if (values[key] !== defaultSettings[key]) changed[key] = values[key];
  }
  if (values.radius !== DEFAULT_RADIUS) changed.radius = values.radius;

  const json = JSON.stringify(changed, null, 2).replace(/</g, '\\u003c');
  const settingsBlock =
    Object.keys(changed).length > 0
      ? `<script>\nwindow.webtelSettings = ${json};\n</script>\n`
      : '';
  const site = siteId ?? 'YOUR_SITE_ID';
  const snippet = `${settingsBlock}<script async src="${origin}/widget.js" data-site="${site}"></script>`;

  const settings: WidgetSettings = {
    accent: values.accent,
    position: values.position,
    theme: values.theme,
    launcherLabel: values.launcherLabel,
    title: values.title,
    greeting: values.greeting,
    intro: defaultSettings.intro,
    email: values.email,
    sound: values.sound,
  };

  return (
    <section
      aria-labelledby="try-it-heading"
      className="my-8 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5"
    >
      <div className="mb-4">
        <h2 id="try-it-heading" className="scroll-mt-24 text-xl font-semibold tracking-tight">
          Try it
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Change the settings and copy the snippet.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="playground-accent" className="text-xs">
                Accent color
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="playground-accent"
                  type="color"
                  value={values.accent}
                  onChange={(event) => update({ accent: event.target.value })}
                  className="h-8 w-12 cursor-pointer p-1"
                />
                <span className="font-mono text-xs text-muted-foreground">{values.accent}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="playground-radius" className="text-xs">
                Corner radius
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  id="playground-radius"
                  type="number"
                  min={0}
                  step={1}
                  value={values.radius}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    update({ radius: Number.isFinite(next) && next >= 0 ? next : 0 });
                  }}
                  className="w-24"
                />
                <span className="text-xs text-muted-foreground">px</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Position</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
                value={values.position}
                aria-label="Launcher position"
                className="w-full"
                onValueChange={(value) => {
                  if (value === 'right' || value === 'left') update({ position: value });
                }}
              >
                <ToggleGroupItem value="right" className="flex-1 text-xs">
                  Right
                </ToggleGroupItem>
                <ToggleGroupItem value="left" className="flex-1 text-xs">
                  Left
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Theme</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
                value={values.theme}
                aria-label="Widget theme"
                className="w-full"
                onValueChange={(value) => {
                  if (value === 'auto' || value === 'light' || value === 'dark') {
                    update({ theme: value });
                  }
                }}
              >
                <ToggleGroupItem value="auto" className="flex-1 text-xs">
                  Auto
                </ToggleGroupItem>
                <ToggleGroupItem value="light" className="flex-1 text-xs">
                  Light
                </ToggleGroupItem>
                <ToggleGroupItem value="dark" className="flex-1 text-xs">
                  Dark
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Email field</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                spacing={0}
                value={values.email}
                aria-label="Email field"
                className="w-full"
                onValueChange={(value) => {
                  if (value === 'hidden' || value === 'optional' || value === 'required') {
                    update({ email: value });
                  }
                }}
              >
                <ToggleGroupItem value="hidden" className="flex-1 text-xs">
                  Hidden
                </ToggleGroupItem>
                <ToggleGroupItem value="optional" className="flex-1 text-xs">
                  Optional
                </ToggleGroupItem>
                <ToggleGroupItem value="required" className="flex-1 text-xs">
                  Required
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="playground-launcher" className="text-xs">
                Launcher label
              </Label>
              <Input
                id="playground-launcher"
                value={values.launcherLabel}
                maxLength={30}
                onChange={(event) => update({ launcherLabel: event.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="playground-title" className="text-xs">
                Title
              </Label>
              <Input
                id="playground-title"
                value={values.title}
                maxLength={60}
                onChange={(event) => update({ title: event.target.value })}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="playground-greeting" className="text-xs">
                Greeting
              </Label>
              <Input
                id="playground-greeting"
                value={values.greeting}
                maxLength={120}
                onChange={(event) => update({ greeting: event.target.value })}
              />
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className="mb-2 text-xs font-medium text-muted-foreground">Live preview</div>
          <SitePreview settings={settings} siteName="" radius={values.radius} />
        </div>
      </div>

      <div className="mt-5 min-w-0">
        <div className="mb-2 text-sm font-medium">Generated snippet</div>
        <CodeBlock code={snippet} language="html" />
        <p className="text-xs text-muted-foreground">
          Only settings that differ from the defaults are included.
        </p>
      </div>
    </section>
  );
}
