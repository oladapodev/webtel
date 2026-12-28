import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { MAX_FILE_BYTES } from '../shared/contract.ts';
import { api } from './api.ts';
import { queryKeys, syncThread } from './cache.ts';
import { useRealtime } from './realtime.tsx';

export type HintTone = 'muted' | 'error' | 'success';

export interface ComposerHint {
  text: string;
  tone: HintTone;
}

export interface ComposerFailure {
  message: string;
  body: string;
  file: File | null;
  clientId: string;
}

export interface ComposerSnapshot {
  text: string;
  file: File | null;
  sending: boolean;
  failure: ComposerFailure | null;
  hint: ComposerHint | null;
}

const EMPTY_SNAPSHOT: ComposerSnapshot = {
  text: '',
  file: null,
  sending: false,
  failure: null,
  hint: null,
};

interface Draft {
  text: string;
  file: File | null;
}

class ComposerStore {
  private drafts = new Map<string, Draft>();
  private failures = new Map<string, ComposerFailure>();
  private hints = new Map<string, ComposerHint>();
  private sending = new Map<string, AbortController>();
  private snapshots = new Map<string, ComposerSnapshot>();
  private listeners = new Map<string, Set<() => void>>();

  getSnapshot(id: string): ComposerSnapshot {
    return this.snapshots.get(id) ?? EMPTY_SNAPSHOT;
  }

  subscribe(id: string, listener: () => void): () => void {
    let group = this.listeners.get(id);
    if (!group) {
      group = new Set();
      this.listeners.set(id, group);
    }
    group.add(listener);
    return () => {
      group?.delete(listener);
      if (group?.size === 0) this.listeners.delete(id);
    };
  }

  private emit(id: string): void {
    const draft = this.drafts.get(id);
    const failure = this.failures.get(id) ?? null;
    const hint = this.hints.get(id) ?? null;
    const isSending = this.sending.has(id);
    const empty = !isSending && !failure && !hint && !draft?.text && draft?.file == null;
    if (empty) {
      this.snapshots.delete(id);
    } else {
      this.snapshots.set(id, {
        text: draft?.text ?? '',
        file: draft?.file ?? null,
        sending: isSending,
        failure,
        hint,
      });
    }
    const group = this.listeners.get(id);
    if (group) for (const listener of group) listener();
  }

  private ensureDraft(id: string): Draft {
    let draft = this.drafts.get(id);
    if (!draft) {
      draft = { text: '', file: null };
      this.drafts.set(id, draft);
    }
    return draft;
  }

  getDraft(id: string): Draft {
    const draft = this.drafts.get(id);
    return draft ? { text: draft.text, file: draft.file } : { text: '', file: null };
  }

  getFailure(id: string): ComposerFailure | null {
    return this.failures.get(id) ?? null;
  }

  isSending(id: string): boolean {
    return this.sending.has(id);
  }

  setText(id: string, text: string): void {
    this.ensureDraft(id).text = text;
    this.hints.delete(id);
    this.emit(id);
  }

  setFile(id: string, file: File | null): void {
    this.ensureDraft(id).file = file;
    this.hints.delete(id);
    this.emit(id);
  }

  setHint(id: string, text: string, tone: HintTone = 'muted'): void {
    this.hints.set(id, { text, tone });
    this.emit(id);
  }

  dismissFailure(id: string): void {
    if (!this.failures.delete(id)) return;
    this.emit(id);
  }

  startSending(id: string, controller: AbortController): void {
    this.failures.delete(id);
    this.hints.delete(id);
    this.sending.set(id, controller);
    this.emit(id);
  }

  fail(id: string, failure: ComposerFailure, controller: AbortController): void {
    this.failures.set(id, failure);
    if (this.sending.get(id) === controller) this.sending.delete(id);
    this.emit(id);
  }

  complete(id: string, body: string, file: File | null, controller: AbortController): void {
    const draft = this.drafts.get(id);
    if (draft && draft.text.trim() === body && draft.file === file) {
      this.drafts.delete(id);
    }
    this.failures.delete(id);
    this.hints.set(id, { text: 'Reply sent.', tone: 'success' });
    if (this.sending.get(id) === controller) this.sending.delete(id);
    this.emit(id);
  }

  finishSending(id: string, controller: AbortController): void {
    if (this.sending.get(id) !== controller) return;
    this.sending.delete(id);
    this.emit(id);
  }

  reset(): void {
    for (const controller of this.sending.values()) controller.abort();
    this.drafts.clear();
    this.failures.clear();
    this.hints.clear();
    this.sending.clear();
    this.snapshots.clear();
    const groups = Array.from(this.listeners.values());
    for (const group of groups) {
      for (const listener of group) listener();
    }
  }
}

const store = new ComposerStore();

interface ComposerActions {
  setText: (id: string, text: string) => void;
  removeFile: (id: string) => void;
  pickFile: (id: string, file: File | null | undefined) => void;
  setHint: (id: string, text: string, tone?: HintTone) => void;
  dismissFailure: (id: string) => void;
  send: (id: string) => void;
  retry: (id: string) => void;
}

const ComposerContext = createContext<ComposerActions | null>(null);

interface SendPayload {
  body: string;
  file: File | null;
  clientId: string;
}

export function ComposerProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { connected } = useRealtime();
  const connectedRef = useRef(connected);
  connectedRef.current = connected;

  const sendPayload = useCallback(
    async (id: string, payload: SendPayload): Promise<void> => {
      if (store.isSending(id)) return;
      const controller = new AbortController();
      store.startSending(id, controller);
      try {
        if (payload.file) {
          const form = new FormData();
          form.append('file', payload.file, payload.file.name);
          form.append('clientId', payload.clientId);
          if (payload.body) form.append('caption', payload.body);
          await api(`sessions/${encodeURIComponent(id)}/attachments`, {
            method: 'POST',
            form,
            signal: controller.signal,
          });
        } else {
          await api(`sessions/${encodeURIComponent(id)}/messages`, {
            method: 'POST',
            json: { body: payload.body, clientId: payload.clientId },
            signal: controller.signal,
          });
        }
        if (controller.signal.aborted) return;
        store.complete(id, payload.body, payload.file, controller);
        await syncThread(queryClient, id).catch(() => {});
        if (!connectedRef.current) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.sessions,
            refetchType: 'active',
          });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : 'Message could not be sent.';
        store.fail(
          id,
          { message, body: payload.body, file: payload.file, clientId: payload.clientId },
          controller,
        );
      } finally {
        store.finishSending(id, controller);
      }
    },
    [queryClient],
  );

  const send = useCallback(
    (id: string) => {
      const draft = store.getDraft(id);
      const body = draft.text.trim();
      const file = draft.file;
      if (!body && !file) return;
      const failure = store.getFailure(id);
      const sameFailure = failure && failure.body === body && failure.file === file;
      const clientId = sameFailure ? failure.clientId : crypto.randomUUID();
      void sendPayload(id, { body, file, clientId });
    },
    [sendPayload],
  );

  const retry = useCallback(
    (id: string) => {
      const failure = store.getFailure(id);
      if (!failure) return;
      void sendPayload(id, {
        body: failure.body,
        file: failure.file,
        clientId: failure.clientId,
      });
    },
    [sendPayload],
  );

  useEffect(
    () => () => {
      store.reset();
    },
    [],
  );

  const actions = useMemo<ComposerActions>(
    () => ({
      setText: (id, text) => store.setText(id, text),
      removeFile: (id) => store.setFile(id, null),
      pickFile: (id, file) => {
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) {
          store.setHint(id, 'Choose a file no larger than 10 MB.', 'error');
          return;
        }
        store.setFile(id, file);
      },
      setHint: (id, text, tone) => store.setHint(id, text, tone),
      dismissFailure: (id) => store.dismissFailure(id),
      send,
      retry,
    }),
    [send, retry],
  );

  return <ComposerContext.Provider value={actions}>{children}</ComposerContext.Provider>;
}

export function useComposerActions(): ComposerActions {
  const actions = useContext(ComposerContext);
  if (!actions) throw new Error('useComposerActions must be used inside ComposerProvider');
  return actions;
}

export function useSendFailed(id: string): boolean {
  const subscribe = useCallback((listener: () => void) => store.subscribe(id, listener), [id]);
  return useSyncExternalStore(subscribe, () => store.getFailure(id) !== null);
}

export function useComposerState(id: string): ComposerSnapshot {
  const subscribe = useCallback((listener: () => void) => store.subscribe(id, listener), [id]);
  const getSnapshot = useCallback(() => store.getSnapshot(id), [id]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
