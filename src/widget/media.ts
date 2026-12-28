import type { Message } from '../shared/contract.ts';
import { attachmentUrl, downloadAttachment, errorMessage, type SessionCreds } from './api.ts';
import type { WebtelLabels } from './types.ts';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const VIDEO_TYPES = ['video/mp4', 'video/webm'];
const AUDIO_TYPES = [
  'audio/ogg',
  'audio/mpeg',
  'audio/wav',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
];
const SAFE_TYPES = new Set([...IMAGE_TYPES, ...VIDEO_TYPES, ...AUDIO_TYPES]);

export interface MediaDeps {
  origin: string;
  labels: () => WebtelLabels;
  onError?: (message: string) => void;
}

interface CacheEntry {
  controller: AbortController;
  url: string | null;
  promise: Promise<{ url: string; mime: string }>;
}

export interface MediaManager {
  view(message: Message, session: SessionCreds): HTMLElement;
  clear(): void;
}

export function createMedia(deps: MediaDeps): MediaManager {
  const cache = new Map<string, CacheEntry>();
  let generation = 0;

  function clear(): void {
    generation++;
    for (const entry of cache.values()) {
      entry.controller.abort();
      if (entry.url) URL.revokeObjectURL(entry.url);
    }
    cache.clear();
  }

  function cacheEntry(href: string, session: SessionCreds): CacheEntry {
    const existing = cache.get(href);
    if (existing) return existing;
    const controller = new AbortController();
    const captured = generation;
    const entry: CacheEntry = {
      controller,
      url: null,
      promise: Promise.resolve({ url: '', mime: '' }),
    };
    entry.promise = (async () => {
      const blob = await downloadAttachment(session, href, deps.labels(), controller.signal);
      if (controller.signal.aborted || captured !== generation)
        throw new DOMException('Cancelled', 'AbortError');
      const mime = blob.type.split(';')[0]?.toLowerCase() ?? '';
      const safe = SAFE_TYPES.has(mime);
      const url = URL.createObjectURL(
        safe ? blob : new Blob([blob], { type: 'application/octet-stream' }),
      );
      entry.url = url;
      return { url, mime };
    })();
    cache.set(href, entry);
    return entry;
  }

  function view(message: Message, session: SessionCreds): HTMLElement {
    const attachment = message.attachment;
    const labels = deps.labels();
    const name = attachment?.name || labels.attachment;
    const box = document.createElement('div');
    box.className = 'attachment';
    box.setAttribute('part', 'attachment');
    const label = document.createElement('span');
    label.setAttribute('part', 'attachment-name');
    label.textContent = name;
    const status = document.createElement('span');
    status.setAttribute('part', 'attachment-status');
    status.setAttribute('role', 'status');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.setAttribute('part', 'retry-download');
    retry.textContent = labels.retryDownload;
    retry.hidden = true;
    box.append(label, status, retry);
    const captured = generation;

    async function load(): Promise<void> {
      const current = deps.labels();
      retry.hidden = true;
      status.hidden = false;
      box.setAttribute('aria-busy', 'true');
      status.textContent = current.loadingAttachment;
      try {
        if (!attachment) throw new Error(current.attachment);
        const href = attachmentUrl(deps.origin, session.id, message.id, attachment.url);
        if (!href) throw new Error(current.unsafeUrl);
        const ready = await cacheEntry(href, session).promise;
        if (captured !== generation) return;
        status.textContent = '';
        status.hidden = true;
        box.setAttribute('aria-busy', 'false');
        let preview: HTMLElement | null = null;
        if (IMAGE_TYPES.includes(ready.mime)) {
          const image = document.createElement('img');
          image.alt = attachment.name || current.imageAttachment;
          preview = image;
        } else if (VIDEO_TYPES.includes(ready.mime)) {
          const video = document.createElement('video');
          video.controls = true;
          video.preload = 'metadata';
          preview = video;
        } else if (AUDIO_TYPES.includes(ready.mime)) {
          const audio = document.createElement('audio');
          audio.controls = true;
          audio.preload = 'metadata';
          preview = audio;
        }
        if (preview) {
          preview.setAttribute('part', 'preview');
          preview.setAttribute('src', ready.url);
          box.append(preview);
        }
        const download = document.createElement('a');
        download.setAttribute('part', 'download');
        download.href = ready.url;
        download.download = name;
        download.textContent = `${current.download} ${name}`;
        box.append(download);
      } catch (error) {
        if (captured !== generation) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        status.hidden = false;
        box.setAttribute('aria-busy', 'false');
        const message = errorMessage(error, current.networkError);
        status.textContent = message;
        deps.onError?.(message);
        retry.hidden = false;
      }
    }

    retry.onclick = () => {
      if (!attachment) return;
      const href = attachmentUrl(deps.origin, session.id, message.id, attachment.url);
      if (href) {
        const old = cache.get(href);
        if (old) {
          old.controller.abort();
          if (old.url) URL.revokeObjectURL(old.url);
          cache.delete(href);
        }
      }
      void load();
    };
    void load();
    return box;
  }

  return { view, clear };
}
