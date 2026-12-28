import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Copy, ExternalLink, Plus, Trash2, X } from 'lucide-react';
import type { FormEvent } from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { Site, WidgetSettings } from '../../shared/contract.ts';
import { defaultWidget } from '../../shared/contract.ts';
import { api } from '../api.ts';
import { fetchConfig, fetchSites, queryKeys, removeSiteCache, upsertSiteCache } from '../cache.ts';
import { ColorSwatch } from '../components/ColorSwatch.tsx';
import { ErrorAlert } from '../components/ErrorAlert.tsx';
import { cx, errorMessage } from '../lib/format.ts';
import { Link, navigate } from '../router.tsx';
import { SitePreview } from './SitePreview.tsx';

const PRESET_ACCENTS = [
  { label: 'Indigo', value: '#4f46e5' },
  { label: 'Blue', value: '#1d4ed8' },
  { label: 'Sky', value: '#0369a1' },
  { label: 'Emerald', value: '#047857' },
  { label: 'Amber', value: '#b45309' },
  { label: 'Rose', value: '#be123c' },
  { label: 'Violet', value: '#6d28d9' },
  { label: 'Slate', value: '#334155' },
] as const;

interface SiteFormValues {
  name: string;
  origins: string[];
  enabled: boolean;
  widget: WidgetSettings;
}

function validateSite(values: SiteFormValues): string | null {
  if (!values.name.trim()) return 'Enter a website name.';
  if (values.origins.length === 0) return 'Add at least one allowed address.';
  for (const raw of values.origins) {
    const trimmed = raw.trim();
    if (!trimmed) return 'Enter a full address, such as https://example.com.';
    try {
      const url = new URL(trimmed);
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
        throw new Error('Invalid origin');
      }
    } catch {
      return 'Enter a full address, such as https://example.com.';
    }
  }
  return null;
}

function SiteForm({ siteId, initial }: { siteId: string | null; initial: SiteFormValues }) {
  const queryClient = useQueryClient();
  const configQuery = useQuery({ queryKey: queryKeys.config, queryFn: fetchConfig });
  const [name, setName] = useState(initial.name);
  const [origins, setOrigins] = useState<Array<{ key: string; value: string }>>(() =>
    (initial.origins.length > 0 ? initial.origins : ['']).map((value) => ({
      key: crypto.randomUUID(),
      value,
    })),
  );
  const [enabled, setEnabled] = useState(initial.enabled);
  const [widget, setWidget] = useState<WidgetSettings>(initial.widget);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(
    () => () => {
      window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const updateWidget = <K extends keyof WidgetSettings>(key: K, value: WidgetSettings[K]) => {
    setWidget((previous) => {
      const next = { ...previous };
      next[key] = value;
      return next;
    });
  };

  const applySite = (site: Site) => {
    setName(site.name);
    setOrigins(
      (site.origins.length > 0 ? site.origins : ['']).map((value) => ({
        key: crypto.randomUUID(),
        value,
      })),
    );
    setEnabled(site.enabled);
    setWidget(site.widget);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSavedMessage(null);
    setFormError(null);
    const originValues = origins.map((item) => item.value);
    const validation = validateSite({ name, origins: originValues, enabled, widget });
    if (validation) {
      setFormError(validation);
      return;
    }
    const payload = {
      name: name.trim(),
      origins: originValues.map((item) => item.trim()),
      widget,
    };
    setSaving(true);
    try {
      if (siteId) {
        const data = await api<{ site: Site }>(`sites/${encodeURIComponent(siteId)}`, {
          method: 'PATCH',
          json: { ...payload, enabled },
        });
        upsertSiteCache(queryClient, data.site);
        applySite(data.site);
        setSavedMessage('Saved. Returning visitors may see changes within an hour.');
      } else {
        const data = await api<{ site: Site }>('sites', {
          method: 'POST',
          json: payload,
        });
        upsertSiteCache(queryClient, data.site);
        // The admin may have moved on while this was saving.
        if (window.location.hash === '#/sites/new') navigate(`/sites/${data.site.id}`);
      }
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const baseUrl = (configQuery.data?.publicUrl || window.location.origin).replace(/\/+$/, '');
  const snippet =
    siteId !== null
      ? `<script src="${baseUrl}/widget.js" data-site="${siteId}" async></script>`
      : '';

  const copySnippet = async () => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError('Copy unavailable. Select and copy the snippet.');
    }
  };

  const closeDelete = () => {
    if (deleting) return;
    setDeleteOpen(false);
    setDeleteError(null);
  };

  const confirmDelete = async () => {
    if (!siteId || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api<{ ok: true }>(`sites/${encodeURIComponent(siteId)}`, { method: 'DELETE' });
      removeSiteCache(queryClient, siteId);
      setDeleteOpen(false);
      navigate('/sites');
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <form
        onSubmit={onSubmit}
        className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]"
      >
        <div className="min-w-0 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Website</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field>
                <FieldLabel htmlFor="site-name">Name</FieldLabel>
                <Input
                  id="site-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={60}
                  placeholder="My website"
                />
              </Field>

              <Field>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <FieldLabel>Allowed addresses</FieldLabel>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setOrigins((previous) => [
                        ...previous,
                        { key: crypto.randomUUID(), value: '' },
                      ])
                    }
                  >
                    <Plus aria-hidden="true" />
                    Add address
                  </Button>
                </div>
                <FieldDescription className="text-xs">
                  Full addresses where the widget may load, such as https://example.com.
                </FieldDescription>
                <div className="space-y-2">
                  {origins.map((origin, index) => (
                    <div key={origin.key} className="flex items-center gap-2">
                      <Input
                        type="url"
                        value={origin.value}
                        onChange={(event) =>
                          setOrigins((previous) =>
                            previous.map((item) =>
                              item.key === origin.key
                                ? { ...item, value: event.target.value }
                                : item,
                            ),
                          )
                        }
                        aria-label={`Allowed address ${index + 1}`}
                        placeholder="https://example.com"
                      />
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove address ${index + 1}`}
                            disabled={origins.length === 1}
                            onClick={() =>
                              setOrigins((previous) =>
                                previous.length > 1
                                  ? previous.filter((item) => item.key !== origin.key)
                                  : previous,
                              )
                            }
                          >
                            <X aria-hidden="true" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{`Remove address ${index + 1}`}</TooltipContent>
                      </Tooltip>
                    </div>
                  ))}
                </div>
              </Field>

              {siteId !== null && (
                <Field
                  orientation="horizontal"
                  className="items-start justify-between border-t border-border pt-4"
                >
                  <FieldContent>
                    <FieldLabel htmlFor="site-enabled">Enabled</FieldLabel>
                    <FieldDescription className="text-xs">
                      Turn off to hide the widget on this website. You can still read its chats.
                    </FieldDescription>
                  </FieldContent>
                  <Switch id="site-enabled" checked={enabled} onCheckedChange={setEnabled} />
                </Field>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Widget</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field>
                <FieldLabel htmlFor="widget-accent">Accent color</FieldLabel>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="widget-accent"
                    type="color"
                    value={widget.accent}
                    onChange={(event) => updateWidget('accent', event.target.value)}
                    aria-label="Accent color picker"
                    className="h-8 w-11 cursor-pointer rounded-lg border border-input bg-transparent p-1"
                  />
                  <span className="font-mono text-xs text-muted-foreground">{widget.accent}</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {PRESET_ACCENTS.map((preset) => {
                      const active = widget.accent.toLowerCase() === preset.value;
                      return (
                        <Tooltip key={preset.value}>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-xs"
                              aria-label={`Use ${preset.label} accent`}
                              aria-pressed={active}
                              onClick={() => updateWidget('accent', preset.value)}
                              className={cx(
                                'rounded-full',
                                active && 'border-primary ring-2 ring-primary/30',
                              )}
                            >
                              <ColorSwatch color={preset.value} className="size-3 border-0" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>{`Use ${preset.label} accent`}</TooltipContent>
                        </Tooltip>
                      );
                    })}
                  </div>
                </div>
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Position</FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    spacing={0}
                    value={widget.position}
                    onValueChange={(value) => {
                      if (value === 'right' || value === 'left') updateWidget('position', value);
                    }}
                    aria-label="Launcher position"
                    className="w-full"
                  >
                    <ToggleGroupItem value="right" className="flex-1 text-xs">
                      Right
                    </ToggleGroupItem>
                    <ToggleGroupItem value="left" className="flex-1 text-xs">
                      Left
                    </ToggleGroupItem>
                  </ToggleGroup>
                </Field>
                <Field>
                  <FieldLabel>Theme</FieldLabel>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    spacing={0}
                    value={widget.theme}
                    onValueChange={(value) => {
                      if (value === 'auto' || value === 'light' || value === 'dark') {
                        updateWidget('theme', value);
                      }
                    }}
                    aria-label="Widget theme"
                    className="w-full"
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
                </Field>
              </div>

              <Field>
                <FieldLabel>Email field</FieldLabel>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  spacing={0}
                  value={widget.email}
                  onValueChange={(value) => {
                    if (value === 'hidden' || value === 'optional' || value === 'required') {
                      updateWidget('email', value);
                    }
                  }}
                  aria-label="Email field"
                  className="w-full"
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
              </Field>

              <Field orientation="horizontal">
                <FieldLabel htmlFor="widget-sound">Play a sound when you reply</FieldLabel>
                <Switch
                  id="widget-sound"
                  checked={widget.sound}
                  onCheckedChange={(checked) => updateWidget('sound', checked)}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="widget-launcher">Launcher label</FieldLabel>
                <Input
                  id="widget-launcher"
                  value={widget.launcherLabel}
                  onChange={(event) => updateWidget('launcherLabel', event.target.value)}
                  maxLength={30}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="widget-title">Title</FieldLabel>
                <Input
                  id="widget-title"
                  value={widget.title}
                  onChange={(event) => updateWidget('title', event.target.value)}
                  maxLength={60}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="widget-greeting">Greeting</FieldLabel>
                <Input
                  id="widget-greeting"
                  value={widget.greeting}
                  onChange={(event) => updateWidget('greeting', event.target.value)}
                  maxLength={120}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor="widget-intro">Intro</FieldLabel>
                <Textarea
                  id="widget-intro"
                  value={widget.intro}
                  onChange={(event) => updateWidget('intro', event.target.value)}
                  maxLength={300}
                  rows={2}
                  className="resize-y"
                />
              </Field>
            </CardContent>
          </Card>

          {formError && <ErrorAlert message={formError} />}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={saving}>
              {saving && <Spinner className="size-4" aria-hidden="true" />}
              {saving ? 'Saving…' : siteId ? 'Save changes' : 'Create website'}
            </Button>
            <Button asChild variant="ghost">
              <Link to="/sites">Cancel</Link>
            </Button>
            {savedMessage && (
              <span role="status" className="text-xs text-success">
                {savedMessage}
              </span>
            )}
          </div>

          {siteId !== null && (
            <Card className="ring-destructive/25">
              <CardHeader>
                <CardTitle className="text-sm">Delete website</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">
                  Remove this website and its widget settings. Websites with conversations cannot be
                  deleted; disable them instead.
                </p>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="mt-3"
                  disabled={saving || deleting}
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  Delete website
                </Button>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-4 lg:sticky lg:top-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Live preview</CardTitle>
            </CardHeader>
            <CardContent>
              <SitePreview settings={widget} siteName={name} />
            </CardContent>
          </Card>

          {siteId !== null && (
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="text-sm">Install snippet</CardTitle>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      Paste this before the closing body tag on {name.trim() || 'your website'}.
                    </p>
                  </div>
                  <Button asChild variant="ghost" size="sm" className="-mr-2 shrink-0">
                    <a
                      href={`/docs?site=${encodeURIComponent(siteId)}`}
                      target="_blank"
                      rel="noopener"
                    >
                      Documentation
                      <ExternalLink aria-hidden="true" />
                    </a>
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <pre className="overflow-x-auto rounded-lg border border-border bg-muted p-3 text-xs text-foreground">
                  <code className="break-all font-mono">{snippet}</code>
                </pre>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copySnippet()}
                  >
                    {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                    {copied ? 'Copied' : 'Copy snippet'}
                  </Button>
                  {copyError && <FieldError className="text-xs">{copyError}</FieldError>}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </form>

      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open) closeDelete();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{`Delete ${name.trim() || 'this website'}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the website and its widget settings. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && <ErrorAlert message={deleteError} />}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmDelete()}
              disabled={deleting}
            >
              {deleting && <Spinner className="size-4" aria-hidden="true" />}
              {deleting ? 'Deleting…' : 'Delete website'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export function SiteEditorScreen({ siteId }: { siteId: string | null }) {
  const query = useQuery({ queryKey: queryKeys.sites, queryFn: fetchSites });

  if (siteId !== null && query.isPending) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">
        <div
          role="status"
          className="flex items-center justify-center gap-2 px-4 py-12 text-sm text-muted-foreground"
        >
          <Spinner aria-hidden="true" />
          Loading website…
        </div>
      </div>
    );
  }

  if (siteId !== null && query.isError) {
    return (
      <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">
        <ErrorAlert message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const site = siteId !== null ? query.data?.find((item) => item.id === siteId) : undefined;

  if (siteId !== null && !site) {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center px-4 py-16 text-center md:px-8">
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Website not found</EmptyTitle>
            <EmptyDescription>This website may have been deleted.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild size="sm" variant="outline">
              <Link to="/sites">
                <ArrowLeft aria-hidden="true" />
                Back to websites
              </Link>
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    );
  }

  const initial: SiteFormValues = site
    ? {
        name: site.name,
        origins: site.origins.length > 0 ? [...site.origins] : [''],
        enabled: site.enabled,
        widget: { ...site.widget },
      }
    : {
        name: '',
        origins: [''],
        enabled: true,
        widget: { ...defaultWidget },
      };

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-8">
      <div className="mb-5">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
          <Link to="/sites">
            <ArrowLeft aria-hidden="true" />
            Websites
          </Link>
        </Button>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
          {site ? site.name || 'Website' : 'New website'}
        </h1>
      </div>
      <SiteForm key={site?.id ?? 'new'} siteId={siteId} initial={initial} />
    </div>
  );
}
