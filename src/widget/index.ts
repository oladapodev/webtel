import type { Message, SessionStatus, WidgetConfig, WidgetSettings } from '../shared/contract.ts';
import {
  createSession,
  errorMessage,
  fetchMessages,
  isExpired,
  loadSession,
  parseSession,
  postAttachment,
  postMessage,
  type SessionCreds,
  saveSession,
} from './api.ts';
import {
  defaultLabels,
  fetchConfig,
  MAX_FILE_BYTES,
  MAX_MESSAGE,
  mergePageOptions,
  type ResolvedOptions,
  readPageOptions,
  resolveOptions,
  sanitizeOptions,
  validEmail,
  validName,
} from './config.ts';
import { startLive } from './live.ts';
import { createChime } from './sound.ts';
import { effectiveTheme } from './styles.ts';
import type {
  WebtelApi,
  WebtelEventName,
  WebtelEvents,
  WebtelLabels,
  WebtelOptions,
} from './types.ts';
import { createView, type View, type ViewHandlers } from './view.ts';

const LOADED_API = Symbol.for('webtel.api');
const DOCUMENT_EVENTS: Record<WebtelEventName, string> = {
  ready: 'webtel:ready',
  open: 'webtel:opened',
  close: 'webtel:closed',
  'session:start': 'webtel:session:start',
  'message:sent': 'webtel:message:sent',
  'message:received': 'webtel:message:received',
  status: 'webtel:status',
  unread: 'webtel:unread',
  error: 'webtel:error',
};

interface PendingSend {
  body: string;
  file: File | null;
  clientId: string;
}

interface AwaitingSent {
  ids: Set<string>;
  body: string;
  hasFile: boolean;
  expectedId: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEventName(value: unknown): value is WebtelEventName {
  return typeof value === 'string' && Object.hasOwn(DOCUMENT_EVENTS, value);
}

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function initWidget(): void {
  const existing: unknown = (window as unknown as { Webtel?: unknown }).Webtel;
  if (isRecord(existing) && Object.hasOwn(existing, LOADED_API)) return;
  if (document.querySelector('[data-webtel-host]')) return;
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement)) return;

  let stubQueue: unknown[] | null = null;
  if (isRecord(existing)) {
    const queue = existing.q;
    if (Array.isArray(queue)) stubQueue = queue.slice();
  }

  let origin: string;
  try {
    origin = new URL(script.src, location.href).origin;
  } catch {
    return;
  }
  const siteId = script.dataset.site?.trim() || 'default';
  const sessionKey = `webtel-session:${origin}:${siteId}`;

  let pageOptions: WebtelOptions = {};
  try {
    pageOptions = readPageOptions(
      script,
      (window as unknown as { webtelSettings?: unknown }).webtelSettings,
    );
  } catch (error) {
    console.warn('[Webtel] Could not read page options.', error);
  }

  let options: ResolvedOptions | null = null;
  let apiWidget: WidgetSettings | null = null;
  let configEnabled = false;
  let view: View | null = null;
  let session: SessionCreds | null = loadSession(sessionKey);
  let initialized = false;
  let destroyed = false;
  let openState = false;
  let visibleState = true;
  let stopLive: (() => void) | null = null;
  let pending: PendingSend | null = null;
  let awaitingSent: AwaitingSent[] = [];
  const emittedSentIds = new Set<string>();
  let pendingActions: Array<() => void> = [];
  let historyLoaded = false;
  let unread = 0;
  let latestReply = 0;
  const knownReplies = new Set<string>();
  const unreadReplies = new Set<string>();
  let retryKind: 'sync' | 'send' | 'start' | null = null;
  let sending = false;
  // Changes on reset, so a chat still being created cannot bring back a visitor who signed out.
  let epoch = 0;
  let themeQuery: MediaQueryList | null = null;
  let syncing: Promise<Message[] | null> | null = null;
  let syncAgain = false;
  let syncWaiters: Array<(messages: Message[] | null) => void> = [];
  let syncResult: Message[] | null = null;
  const listeners = new Map<WebtelEventName, Set<(payload: unknown) => void>>();
  const destroyController = new AbortController();
  const chime = createChime();

  function unlockSound(): void {
    if (options?.sound && (session || openState)) chime.unlock();
  }

  function playSound(): void {
    if (!options?.sound || !chime.ready()) return;
    if (!navigator.locks) {
      chime.play();
      return;
    }
    // Several tabs of the same website receive the reply, but only one should be heard.
    navigator.locks
      .request(`webtel-chime:${sessionKey}`, { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        chime.play();
        await new Promise((resolve) => setTimeout(resolve, 1000));
      })
      .catch(() => {});
  }

  function currentLabels(): WebtelLabels {
    return options ? options.labels : defaultLabels;
  }

  function schedule(action: () => void): void {
    if (destroyed) return;
    if (initialized) {
      try {
        action();
      } catch (error) {
        console.error('[Webtel] Action failed', error);
      }
    } else {
      pendingActions.push(action);
    }
  }

  function addListener(event: WebtelEventName, handler: (payload: unknown) => void): void {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(handler);
  }

  function removeListener(event: WebtelEventName, handler: (payload: unknown) => void): void {
    const set = listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (!set.size) listeners.delete(event);
  }

  function on<K extends WebtelEventName>(
    event: K,
    handler: (payload: WebtelEvents[K]) => void,
  ): () => void {
    const candidate: unknown = handler;
    if (!isEventName(event) || typeof candidate !== 'function') {
      console.warn('[Webtel] Invalid event listener.');
      return () => {};
    }
    const stored = candidate as (payload: unknown) => void;
    let active = true;
    schedule(() => {
      if (active && !destroyed) addListener(event, stored);
    });
    return () => {
      active = false;
      schedule(() => removeListener(event, stored));
    };
  }

  function off<K extends WebtelEventName>(
    event: K,
    handler: (payload: WebtelEvents[K]) => void,
  ): void {
    const candidate: unknown = handler;
    if (!isEventName(event) || typeof candidate !== 'function') return;
    const stored = candidate as (payload: unknown) => void;
    schedule(() => removeListener(event, stored));
  }

  function emit<K extends WebtelEventName>(event: K, payload: WebtelEvents[K]): void {
    const set = listeners.get(event);
    if (set) {
      for (const handler of Array.from(set)) {
        try {
          handler(payload);
        } catch (error) {
          console.error('[Webtel] Event handler failed', error);
        }
      }
    }
    try {
      document.dispatchEvent(new CustomEvent(DOCUMENT_EVENTS[event], { detail: payload }));
    } catch (error) {
      console.error('[Webtel] Event dispatch failed', error);
    }
  }

  function showError(
    message: string,
    action: (() => void) | null,
    kind: 'sync' | 'send' | 'start' | null,
  ): void {
    if (destroyed || !view) return;
    retryKind = kind;
    view.setError(message, action);
    emit('error', { message });
  }

  function clearError(): void {
    retryKind = null;
    if (view) view.setError(null);
  }

  function stopLiveSession(): void {
    if (!stopLive) return;
    const stop = stopLive;
    stopLive = null;
    stop();
  }

  /** Stays connected while the panel is closed, so replies are noticed, unless the chat is resolved. */
  function updateLive(): void {
    const wanted = session && view && visibleState && (openState || session.status !== 'resolved');
    if (!wanted) stopLiveSession();
    else if (!stopLive) startLiveSession();
  }

  function setUnread(count: number): void {
    view?.setUnread(count);
    if (count === unread) return;
    unread = count;
    if (session) {
      session = { ...session, unread: count };
      saveSession(sessionKey, session);
    }
    emit('unread', { count });
  }

  function markRead(): void {
    if (!session || !openState || document.hidden) return;
    unreadReplies.clear();
    if (latestReply > (session.read ?? 0)) {
      // Saved together, so other tabs never see the new position with the old count.
      session = { ...session, read: latestReply, unread: 0 };
      saveSession(sessionKey, session);
    }
    setUnread(0);
  }

  function receive(messages: Message[], fullHistory: boolean): void {
    if (!session) return;
    const firstSync = !historyLoaded;
    historyLoaded = true;
    const replies = messages.filter((message) => message.role === 'agent');
    const seen = session.read;
    const fresh = replies.filter(
      (reply) =>
        !knownReplies.has(reply.id) &&
        (!fullHistory || reply.created_at > (seen ?? Number.POSITIVE_INFINITY)),
    );
    for (const reply of replies) {
      knownReplies.add(reply.id);
      latestReply = Math.max(latestReply, reply.created_at);
    }
    if (seen === undefined) {
      session = { ...session, read: latestReply };
      saveSession(sessionKey, session);
    }
    // Another tab may have shown these replies already; do not overwrite its position.
    const stored = loadSession(sessionKey);
    if (stored?.id === session.id && (stored.read ?? 0) > (session.read ?? 0))
      session = { ...session, read: stored.read };
    const read = session.read ?? 0;
    for (const reply of replies) if (reply.created_at > read) unreadReplies.add(reply.id);
    if (openState && !document.hidden) markRead();
    else setUnread(unreadReplies.size);
    if (firstSync || !fresh.length) return;
    playSound();
    for (const message of fresh) {
      if (destroyed || !session) return;
      emit('message:received', { message });
    }
  }

  function startLiveSession(): void {
    stopLiveSession();
    if (destroyed || !session || !view) return;
    const active = session;
    stopLive = startLive({
      origin,
      sessionId: active.id,
      token: active.token,
      polls: () => openState,
      sync: () => {
        void sync();
      },
      event: (event) => {
        if (destroyed || !session || session.id !== active.id) return;
        setStatus(event.status);
        if (destroyed || !session || session.id !== active.id) return;
        if (!event.messageId || knownReplies.has(event.messageId)) return;
        if (view && !view.hasMessage(event.messageId)) void sync();
      },
    });
  }

  function setStatus(next: SessionStatus): void {
    if (!session || session.status === next) return;
    session = { ...session, status: next };
    saveSession(sessionKey, session);
    if (view) view.setStatus(next);
    updateLive();
    emit('status', { status: next });
  }

  function resolveSent(messages: Message[]): void {
    for (const entry of [...awaitingSent]) {
      const candidates = messages.filter((message) => message.role === 'visitor');
      const matches = (message: Message): boolean =>
        message.body === entry.body && entry.hasFile === Boolean(message.attachment);
      const found =
        (entry.expectedId
          ? candidates.find((message) => message.id === entry.expectedId)
          : undefined) ??
        candidates.find(
          (message) =>
            matches(message) && !entry.ids.has(message.id) && !emittedSentIds.has(message.id),
        ) ??
        candidates.find((message) => matches(message) && !emittedSentIds.has(message.id));
      if (!found) continue;
      emittedSentIds.add(found.id);
      const index = awaitingSent.indexOf(entry);
      if (index >= 0) awaitingSent.splice(index, 1);
      emit('message:sent', { message: found });
      if (destroyed || !session) return;
    }
  }

  async function syncOnce(): Promise<Message[] | null> {
    if (destroyed || !session || !view) return null;
    const requestSession = session;
    // While closed, only count new replies: loading history would also download its files.
    const background = !openState;
    const after = background
      ? requestSession.read === undefined
        ? null
        : requestSession.read + 1
      : view.queryAfter();
    const labels = currentLabels();
    try {
      const page = await fetchMessages(
        origin,
        requestSession,
        after,
        labels,
        destroyController.signal,
      );
      if (destroyed) return null;
      if (!session || session.id !== requestSession.id) return null;
      setStatus(page.status);
      if (destroyed || !view || !session || session.id !== requestSession.id) return null;
      if (!background) view.addMessages(page.messages, requestSession);
      receive(page.messages, !background && after === null);
      if (destroyed || !session) return null;
      resolveSent(page.messages);
      if (destroyed) return null;
      if (retryKind === 'sync') clearError();
      return page.messages;
    } catch (error) {
      if (destroyed) return null;
      if (isExpired(error)) {
        if (session && session.id === requestSession.id) handleExpired();
        return null;
      }
      if (!pending && view && openState) {
        showError(
          errorMessage(error, labels.networkError),
          () => {
            void sync();
          },
          'sync',
        );
      }
      return null;
    }
  }

  function sync(): Promise<Message[] | null> {
    if (destroyed || !session || !view) return Promise.resolve(null);
    if (syncing) {
      syncAgain = true;
      return new Promise((resolve) => {
        syncWaiters.push(resolve);
      });
    }
    const task = (async () => {
      do {
        syncAgain = false;
        syncResult = await syncOnce();
      } while (syncAgain && !destroyed && session && view);
      syncing = null;
      const waiters = syncWaiters;
      syncWaiters = [];
      for (const resolve of waiters) resolve(syncResult);
      return syncResult;
    })();
    syncing = task;
    return task;
  }

  function forgetSession(): void {
    stopLiveSession();
    session = null;
    pending = null;
    awaitingSent = [];
    emittedSentIds.clear();
    knownReplies.clear();
    unreadReplies.clear();
    latestReply = 0;
    historyLoaded = false;
    syncAgain = false;
    sending = false;
    retryKind = null;
    if (view) {
      view.resetMessages();
      view.setSending(false);
      view.setStarting(false);
      view.setError(null);
      view.showStart();
      view.setStatus(null);
    }
    setUnread(0);
  }

  function handleExpired(): void {
    forgetSession();
    saveSession(sessionKey, null);
    if (!openState || !view) return;
    view.setOpen(true);
    showError(currentLabels().sessionExpired, null, null);
  }

  // Another tab of this website read the replies or ended the chat.
  function onStorage(event: StorageEvent): void {
    if (event.key !== sessionKey || !session) return;
    const stored = parseSession(event.newValue);
    if (!stored) {
      epoch++;
      forgetSession();
    } else if (stored.id === session.id && (stored.read ?? 0) > (session.read ?? 0)) {
      session = { ...session, read: stored.read };
      unreadReplies.clear();
      setUnread(stored.unread ?? 0);
    }
  }

  function openPanel(): void {
    if (destroyed || !view || !options) return;
    if (!visibleState) showWidget();
    if (openState) return;
    openState = true;
    view.setOpen(true);
    // Covers a page's own chat button. Without a prior click the browser would only log a warning.
    if (navigator.userActivation?.hasBeenActive) unlockSound();
    const connected = Boolean(stopLive);
    updateLive();
    if (connected) void sync();
    emit('open', undefined);
  }

  function closePanel(): void {
    if (destroyed || !view) return;
    if (!openState) return;
    openState = false;
    view.setOpen(false);
    updateLive();
    emit('close', undefined);
  }

  function togglePanel(): void {
    if (openState) closePanel();
    else openPanel();
  }

  function showWidget(): void {
    if (destroyed || !view) return;
    visibleState = true;
    view.host.hidden = false;
    updateLive();
  }

  function hideWidget(): void {
    if (destroyed || !view) return;
    if (openState) closePanel();
    visibleState = false;
    view.host.hidden = true;
    updateLive();
  }

  function identityProblem(
    identity: { name: string; email: string },
    opts: ResolvedOptions,
  ): string | null {
    if (!validName(identity.name)) return opts.labels.nameRequired;
    if (opts.email === 'hidden') return null;
    if (opts.email === 'required' && !identity.email) return opts.labels.emailRequiredError;
    if (identity.email && !validEmail(identity.email)) return opts.labels.emailInvalid;
    return null;
  }

  async function createNewSession(name: string, email: string): Promise<SessionCreds> {
    const labels = currentLabels();
    const pageUrl = location.origin + location.pathname;
    const startedIn = epoch;
    const created = await createSession(
      origin,
      siteId,
      name,
      email,
      pageUrl,
      labels,
      destroyController.signal,
    );
    if (destroyed || startedIn !== epoch) throw new DOMException('Cancelled', 'AbortError');
    stopLiveSession();
    session = { ...created, read: 0 };
    historyLoaded = false;
    emittedSentIds.clear();
    awaitingSent = [];
    retryKind = null;
    saveSession(sessionKey, session);
    if (view) {
      view.resetMessages();
      view.setError(null);
      view.showChat();
      view.setStatus(created.status);
      updateLive();
      if (openState) view.focusCompose();
    }
    emit('session:start', { id: created.id });
    return created;
  }

  async function startSession(name: string, email: string): Promise<void> {
    if (destroyed || !view || !options) return;
    view.setStarting(true);
    clearError();
    const startedIn = epoch;
    try {
      await createNewSession(name, email);
      if (!destroyed && view && openState) view.focusCompose();
    } catch (error) {
      if (destroyed || startedIn !== epoch) return;
      const labels = currentLabels();
      showError(
        errorMessage(error, labels.networkError),
        () => {
          void startSession(name, email);
        },
        'start',
      );
    } finally {
      if (!destroyed && view) view.setStarting(false);
    }
  }

  async function submitMessage(
    body: string,
    file: File | null,
    fromCompose: boolean,
  ): Promise<void> {
    if (destroyed || !view || !options || sending) return;
    const labels = options.labels;
    if (!body && !file) {
      showError(labels.messageRequired, null, null);
      return;
    }
    if (body.length > MAX_MESSAGE) {
      showError(labels.messageTooLong, null, null);
      return;
    }
    if (file && file.size > MAX_FILE_BYTES) {
      showError(labels.fileTooLarge, null, null);
      return;
    }
    if (!session) {
      const problem = identityProblem(view.getIdentity(), options);
      if (problem) {
        showError(problem, null, null);
        return;
      }
    }
    const payload: PendingSend =
      pending && pending.body === body && pending.file === file
        ? pending
        : { body, file, clientId: uuid() };
    pending = payload;
    sending = true;
    view.setSending(true);
    clearError();
    let requestSession: SessionCreds | null = session;
    const startedIn = epoch;
    try {
      let current = requestSession;
      if (!current) {
        const identity = view.getIdentity();
        current = await createNewSession(identity.name, identity.email);
        requestSession = current;
        if (destroyed || !view || !session || session.id !== current.id) return;
      }
      const beforeIds = view.messageIds();
      const labelNow = currentLabels();
      const result = file
        ? await postAttachment(
            origin,
            current,
            file,
            payload.clientId,
            body,
            labelNow,
            destroyController.signal,
          )
        : await postMessage(
            origin,
            current,
            body,
            payload.clientId,
            labelNow,
            destroyController.signal,
          );
      if (destroyed) return;
      if (!session || session.id !== current.id) return;
      pending = null;
      awaitingSent.push({
        ids: beforeIds,
        body,
        hasFile: Boolean(file),
        expectedId: result.id,
      });
      if (fromCompose && view) view.clearDraft(body);
      await sync();
      if (destroyed || !view || !options) return;
      if (fromCompose && openState) view.focusCompose();
    } catch (error) {
      if (destroyed || startedIn !== epoch) return;
      if (requestSession && isExpired(error)) {
        if (session && session.id === requestSession.id) handleExpired();
        return;
      }
      const labelNow = currentLabels();
      showError(
        errorMessage(error, labelNow.networkError),
        () => {
          void submitMessage(body, file, fromCompose);
        },
        'send',
      );
    } finally {
      if (startedIn === epoch) {
        sending = false;
        if (!destroyed && view) view.setSending(false);
      }
    }
  }

  function recompute(identityTriggered: boolean): void {
    if (destroyed || !configEnabled || !view) return;
    const resolved = resolveOptions(apiWidget, pageOptions);
    options = resolved;
    view.applyOptions(resolved, effectiveTheme(resolved.theme));
    if (identityTriggered && !session) {
      if (view.isIdentityComplete()) {
        view.showChat();
        view.setStatus(null);
        if (openState) view.focusCompose();
      } else {
        view.showStart();
        view.setStatus(null);
      }
    }
  }

  function updateWidget(input: WebtelOptions): void {
    if (destroyed) return;
    const validated = sanitizeOptions(input);
    if (!Object.keys(validated).length) return;
    pageOptions = mergePageOptions(pageOptions, validated);
    recompute(Object.hasOwn(validated, 'user'));
    if (validated.autoOpen && !openState) openPanel();
  }

  function identifyUser(user: { name?: string; email?: string }): void {
    if (destroyed) return;
    const invalid: string[] = [];
    const cleaned: { name?: string; email?: string } = {};
    if (!isRecord(user)) invalid.push('user');
    else {
      if (user.name !== undefined) {
        if (typeof user.name === 'string' && user.name.trim().length <= 80)
          cleaned.name = user.name.trim();
        else invalid.push('name');
      }
      if (user.email !== undefined) {
        if (typeof user.email === 'string' && user.email.trim().length <= 254)
          cleaned.email = user.email.trim();
        else invalid.push('email');
      }
    }
    if (invalid.length)
      console.warn(`[Webtel] Ignoring invalid identify field(s): ${invalid.join(', ')}`);
    if (!Object.keys(cleaned).length) return;
    pageOptions = mergePageOptions(pageOptions, { user: cleaned });
    recompute(true);
  }

  function sendMessageApi(text: string): void {
    if (destroyed || !view || !options) return;
    if (typeof text !== 'string') {
      console.warn('[Webtel] sendMessage expects a string.');
      return;
    }
    const body = text.trim();
    if (!body) {
      showError(options.labels.messageRequired, null, null);
      return;
    }
    if (body.length > MAX_MESSAGE) {
      showError(options.labels.messageTooLong, null, null);
      return;
    }
    void submitMessage(body, null, false);
  }

  function addCssApi(css: string): void {
    if (destroyed || !view) return;
    if (typeof css !== 'string') {
      console.warn('[Webtel] addCss expects a string.');
      return;
    }
    if (!css.trim()) return;
    view.addCss(css);
  }

  function resetWidget(): void {
    if (destroyed) return;
    epoch++;
    pageOptions = { ...pageOptions };
    delete pageOptions.user;
    view?.resetForm();
    forgetSession();
    saveSession(sessionKey, null);
    if (openState) view?.setOpen(true);
  }

  function destroyWidget(): void {
    if (destroyed) return;
    destroyed = true;
    pendingActions = [];
    stopLiveSession();
    document.removeEventListener('webtel:open', onDocumentOpen);
    document.removeEventListener('visibilitychange', markRead);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pointerup', unlockSound);
    window.removeEventListener('keydown', unlockSound);
    if (themeQuery) {
      themeQuery.removeEventListener('change', onThemeChange);
      themeQuery = null;
    }
    destroyController.abort();
    chime.dispose();
    if (view) {
      view.destroy();
      view = null;
    }
    session = null;
    pending = null;
    awaitingSent = [];
    emittedSentIds.clear();
    listeners.clear();
    options = null;
    apiWidget = null;
    configEnabled = false;
    openState = false;
    visibleState = true;
    sending = false;
    syncAgain = false;
    retryKind = null;
  }

  function onThemeChange(): void {
    if (destroyed || !view || !options || options.theme !== 'auto') return;
    view.applyOptions(options, effectiveTheme('auto'));
  }

  function onDocumentOpen(): void {
    schedule(openPanel);
  }

  function flushPending(): void {
    const actions = pendingActions;
    pendingActions = [];
    for (const action of actions) {
      if (destroyed) break;
      try {
        action();
      } catch (error) {
        console.error('[Webtel] Queued action failed', error);
      }
    }
  }

  async function boot(): Promise<void> {
    if (destroyed) return;
    const config: WidgetConfig = await fetchConfig(origin, siteId, destroyController.signal);
    if (destroyed) return;
    configEnabled = config.enabled;
    if (config.enabled) {
      apiWidget = config.widget;
      const resolved = resolveOptions(apiWidget, pageOptions);
      options = resolved;
      try {
        view = createView(origin, resolved, effectiveTheme(resolved.theme), viewHandlers);
      } catch (error) {
        console.error('[Webtel] Could not mount widget', error);
        view = null;
      }
      if (view) {
        document.addEventListener('visibilitychange', markRead);
        window.addEventListener('storage', onStorage);
        window.addEventListener('pointerup', unlockSound);
        window.addEventListener('keydown', unlockSound);
        if (session) {
          view.showChat();
          view.setStatus(session.status);
          unread = session.unread ?? 0;
          view.setUnread(unread);
        } else if (view.isIdentityComplete()) {
          view.showChat();
          view.setStatus(null);
        } else {
          view.showStart();
          view.setStatus(null);
        }
        if (typeof window.matchMedia === 'function') {
          themeQuery = window.matchMedia('(prefers-color-scheme: dark)');
          themeQuery.addEventListener('change', onThemeChange);
        }
      }
    }
    initialized = true;
    flushPending();
    if (!destroyed && view && options?.autoOpen && !openState) openPanel();
    if (destroyed) return;
    updateLive();
    emit('ready', undefined);
    if (unread) emit('unread', { count: unread });
  }

  function replayStubQueue(entries: unknown[]): void {
    const methods = api as unknown as Record<string, unknown>;
    for (const entry of entries) {
      if (!Array.isArray(entry)) continue;
      const name = entry[0];
      if (typeof name !== 'string') continue;
      const target = methods[name];
      if (typeof target !== 'function' || !Object.hasOwn(api, name)) {
        console.warn(`[Webtel] Unknown queued call: ${name}`);
        continue;
      }
      const args = entry.slice(1);
      try {
        target.apply(api, args);
      } catch (error) {
        console.error('[Webtel] Queued call failed', error);
      }
    }
  }

  const viewHandlers: ViewHandlers = {
    launcherClick() {
      togglePanel();
    },
    close() {
      closePanel();
    },
    start(name, email) {
      void startSession(name, email);
    },
    send(body, file) {
      void submitMessage(body, file, true);
    },
    fileChanged() {
      pending = null;
      retryKind = null;
    },
    fileError() {
      showError(currentLabels().fileTooLarge, null, null);
    },
    mediaError(message) {
      emit('error', { message });
    },
  };

  const api: WebtelApi = {
    open: () => schedule(openPanel),
    close: () => schedule(closePanel),
    toggle: () => schedule(togglePanel),
    isOpen: () => openState && !destroyed,
    unreadCount: () => (destroyed ? 0 : unread),
    show: () => schedule(showWidget),
    hide: () => schedule(hideWidget),
    update: (input) => schedule(() => updateWidget(input)),
    identify: (user) => schedule(() => identifyUser(user)),
    sendMessage: (text) => schedule(() => sendMessageApi(text)),
    addCss: (text) => schedule(() => addCssApi(text)),
    reset: () => schedule(resetWidget),
    destroy: destroyWidget,
    on,
    off,
    get root() {
      return view && !destroyed ? view.root : null;
    },
  };

  Object.defineProperty(api, LOADED_API, { value: true });
  window.Webtel = api;
  document.addEventListener('webtel:open', onDocumentOpen);
  if (stubQueue) replayStubQueue(stubQueue);
  void boot().catch((error: unknown) => console.error('[Webtel] Failed to start', error));
}

initWidget();
