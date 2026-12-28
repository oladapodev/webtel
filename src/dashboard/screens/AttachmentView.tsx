import { Download, FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import type { Attachment } from '../../shared/contract.ts';
import { notifyUnauthorized } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { ErrorAlert } from '../components/ErrorAlert.tsx';
import { cx, errorMessage, formatBytes } from '../lib/format.ts';

type PreviewKind = 'image' | 'video' | 'audio';
type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; url: string; preview: PreviewKind | null }
  | { status: 'error'; message: string };

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm']);
const AUDIO_TYPES = new Set([
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
]);

function previewKind(mime: string): PreviewKind | null {
  if (IMAGE_TYPES.has(mime)) return 'image';
  if (VIDEO_TYPES.has(mime)) return 'video';
  if (AUDIO_TYPES.has(mime)) return 'audio';
  return null;
}

export function AttachmentView({
  attachment,
  messageId,
  sessionId,
}: {
  attachment: Attachment;
  messageId: string;
  sessionId: string;
}) {
  const { token } = useAuth();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const name = attachment.name || 'Attachment';

  // biome-ignore lint/correctness/useExhaustiveDependencies: retrying increments attempt to rerun the download.
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 60_000);
    setState({ status: 'loading' });

    const load = async () => {
      try {
        const base = window.location.origin;
        const expected = `/api/admin/sessions/${encodeURIComponent(sessionId)}/attachments/${encodeURIComponent(messageId)}`;
        const endpoint = new URL(attachment.url, base);
        if (
          endpoint.origin !== base ||
          endpoint.pathname !== expected ||
          endpoint.search ||
          endpoint.hash ||
          endpoint.username ||
          endpoint.password
        ) {
          throw new Error('Unsafe attachment URL blocked.');
        }
        const response = await fetch(endpoint.href, {
          headers: { Authorization: `Bearer ${token ?? ''}` },
          signal: controller.signal,
          redirect: 'error',
        });
        if (!response.ok) {
          if (response.status === 401) notifyUnauthorized();
          throw new Error(`Download failed (${response.status}).`);
        }
        const blob = await response.blob();
        if (cancelled) return;
        const mime = (blob.type.split(';')[0] ?? '').trim().toLowerCase();
        const preview = previewKind(mime);
        objectUrl = URL.createObjectURL(
          preview ? blob : new Blob([blob], { type: 'application/octet-stream' }),
        );
        setState({ status: 'ready', url: objectUrl, preview });
      } catch (caught) {
        if (cancelled) return;
        if (caught instanceof DOMException && caught.name === 'AbortError') {
          setState({ status: 'error', message: 'Download timed out. Please retry.' });
          return;
        }
        setState({ status: 'error', message: errorMessage(caught) });
      } finally {
        window.clearTimeout(timer);
      }
    };
    void load();

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.url, messageId, sessionId, token, attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  };

  return (
    <div
      aria-busy={state.status === 'loading'}
      className={cx(
        'w-72 max-w-full overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-sm',
      )}
    >
      {state.status === 'loading' && (
        <div
          role="status"
          className="flex items-center gap-2 border-b border-border px-3 py-3 text-xs text-muted-foreground"
        >
          <Spinner aria-hidden="true" className="size-3.5" />
          Loading attachment…
        </div>
      )}
      {state.status === 'error' && (
        <ErrorAlert
          message={state.message}
          onRetry={retry}
          className="rounded-none border-x-0 border-t-0"
        />
      )}
      {state.status === 'ready' && state.preview === 'image' && (
        <img
          src={state.url}
          alt={attachment.name || 'Image attachment'}
          className="block max-h-64 w-full bg-muted object-contain"
        />
      )}
      {state.status === 'ready' && state.preview === 'video' && (
        // biome-ignore lint/a11y/useMediaCaption: Attachments are provided media without caption tracks.
        <video
          src={state.url}
          controls
          preload="metadata"
          className="block max-h-72 w-full bg-black"
        />
      )}
      {state.status === 'ready' && state.preview === 'audio' && (
        // biome-ignore lint/a11y/useMediaCaption: Attachments are provided media without caption tracks.
        <audio src={state.url} controls preload="metadata" className="w-full p-2" />
      )}
      <div className="flex items-center gap-2.5 px-3 py-2">
        {!(state.status === 'ready' && state.preview) && (
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-foreground" title={name}>
            {name}
          </p>
          <p className="text-[11px] text-muted-foreground">{formatBytes(attachment.size)}</p>
        </div>
        {state.status === 'ready' && (
          <Button asChild variant="outline" size="xs">
            <a
              href={state.url}
              download={attachment.name || 'attachment'}
              aria-label={`Download ${name}`}
            >
              <Download aria-hidden="true" />
              <span>Download</span>
            </a>
          </Button>
        )}
      </div>
    </div>
  );
}
