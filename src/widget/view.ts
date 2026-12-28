import type { Message, SessionStatus } from '../shared/contract.ts';
import type { SessionCreds } from './api.ts';
import { MAX_FILE_BYTES, type ResolvedOptions, validEmail, validName } from './config.ts';
import { createMedia, type MediaManager } from './media.ts';
import { buildCss, createStyles, type EffectiveTheme, type StyleManager } from './styles.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface ViewHandlers {
  launcherClick(): void;
  close(): void;
  start(name: string, email: string): void;
  send(body: string, file: File | null): void;
  fileChanged(): void;
  fileError(): void;
  mediaError(message: string): void;
}

export interface View {
  readonly host: HTMLElement;
  readonly root: ShadowRoot;
  applyOptions(options: ResolvedOptions, theme: EffectiveTheme): void;
  addCss(css: string): void;
  setStatus(status: SessionStatus | null): void;
  setUnread(count: number): void;
  showStart(): void;
  showChat(): void;
  setOpen(open: boolean): void;
  focusCompose(): void;
  setStarting(busy: boolean): void;
  setSending(busy: boolean): void;
  setError(message: string | null, action?: (() => void) | null): void;
  addMessages(messages: Message[], session: SessionCreds): Message[];
  resetMessages(): void;
  hasMessage(id: string): boolean;
  messageIds(): Set<string>;
  queryAfter(): number | null;
  getDraft(): { body: string; file: File | null };
  clearDraft(body: string): void;
  getIdentity(): { name: string; email: string };
  isIdentityComplete(): boolean;
  resetForm(): void;
  destroy(): void;
}

function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  part?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (part) element.setAttribute('part', part);
  return element;
}

function icon(paths: string[]): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function statusText(status: SessionStatus | null, options: ResolvedOptions): string {
  const labels = options.labels;
  if (!status) return labels.statusStart;
  const name =
    status === 'open'
      ? labels.statusOpen
      : status === 'pending'
        ? labels.statusPending
        : labels.statusResolved;
  return `${labels.conversation} · ${name}`;
}

export function createView(
  origin: string,
  initial: ResolvedOptions,
  theme: EffectiveTheme,
  handlers: ViewHandlers,
): View {
  let options = initial;
  let sessionStatus: SessionStatus | null = null;
  let selectedFile: File | null = null;
  let unread = 0;
  let retryAction: (() => void) | null = null;
  let returnFocus: HTMLElement | null = null;
  let previousUserName: string | undefined;
  let previousUserEmail: string | undefined;
  // undefined, so the first pass always paints, including the built-in icon.
  let iconSource: ResolvedOptions['launcherIcon'] | undefined;

  const host = make('div');
  host.dataset.webtelHost = '';
  const root = host.attachShadow({ mode: 'open' });
  const styles: StyleManager = createStyles(root);

  const shell = make('div', 'shell', 'root');
  shell.dataset.side = initial.position;

  const launcher = make('button', 'launcher', 'launcher');
  launcher.type = 'button';
  launcher.setAttribute('aria-controls', 'webtel-panel');
  launcher.setAttribute('aria-expanded', 'false');
  const iconWrap = make('span', 'icon', 'launcher-icon');
  const labelSpan = make('span', 'label', 'launcher-label');
  const badge = make('span', 'badge', 'badge');
  badge.hidden = true;
  badge.setAttribute('aria-hidden', 'true');
  launcher.append(iconWrap, labelSpan, badge);

  const panel = make('section', 'panel', 'panel');
  panel.id = 'webtel-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', 'webtel-title');

  const header = make('header', 'header', 'header');
  const heading = make('div', 'heading');
  const title = make('h2', 'title', 'title');
  title.id = 'webtel-title';
  const status = make('p', 'status', 'status');
  status.setAttribute('role', 'status');
  heading.append(title, status);
  const close = make('button', 'close', 'close');
  close.type = 'button';
  close.append(icon(['M18 6 6 18', 'M6 6l12 12']));
  header.append(heading, close);

  const start = make('form', 'start', 'start');
  start.noValidate = true;
  const greeting = make('h3', 'greeting', 'greeting');
  const intro = make('p', 'intro', 'intro');
  const nameLabel = make('label', 'label', 'name-label');
  nameLabel.htmlFor = 'webtel-name';
  const nameInput = make('input', 'input', 'name-input');
  nameInput.id = 'webtel-name';
  nameInput.type = 'text';
  nameInput.autocomplete = 'name';
  nameInput.maxLength = 80;
  const emailLabel = make('label', 'label', 'email-label');
  emailLabel.htmlFor = 'webtel-email';
  const emailLabelText = make('span', 'label-text');
  const emailNote = make('span', 'email-note', 'email-note');
  emailLabel.append(emailLabelText, document.createTextNode(' '), emailNote);
  const emailInput = make('input', 'input', 'email-input');
  emailInput.id = 'webtel-email';
  emailInput.type = 'email';
  emailInput.autocomplete = 'email';
  emailInput.maxLength = 254;
  const begin = make('button', 'begin', 'begin');
  begin.type = 'submit';
  start.append(greeting, intro, nameLabel, nameInput, emailLabel, emailInput, begin);

  const chat = make('div', 'chat', 'chat');
  chat.hidden = true;
  const messages = make('div', 'messages', 'messages');
  messages.id = 'webtel-messages';
  messages.setAttribute('role', 'log');
  messages.setAttribute('aria-live', 'polite');

  const files = make('div', 'files', 'files');
  const fileInput = make('input');
  fileInput.type = 'file';
  fileInput.hidden = true;
  fileInput.setAttribute('part', 'file-input');
  const attach = make('button', 'attach', 'attach');
  attach.type = 'button';
  attach.append(
    icon([
      'm21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48',
    ]),
  );
  const fileChip = make('span', 'file-chip', 'file-chip');
  const fileName = make('span', 'file-name', 'file-name');
  const fileRemove = make('button');
  fileRemove.type = 'button';
  fileRemove.setAttribute('part', 'file-remove');
  fileRemove.append(icon(['M18 6 6 18', 'M6 6l12 12']));
  fileChip.append(fileName, fileRemove);
  files.append(fileChip);

  const compose = make('form', 'compose', 'compose');
  compose.noValidate = true;
  const textarea = make('textarea', 'textarea', 'textarea');
  textarea.id = 'webtel-body';
  textarea.rows = 1;
  textarea.maxLength = 3000;
  const send = make('button', 'send', 'send');
  send.type = 'submit';
  send.append(icon(['M12 19V5', 'M5 12l7-7 7 7']));
  compose.append(fileInput, attach, textarea, send);
  chat.append(messages, files, compose);

  const errorBar = make('div', 'error', 'error');
  errorBar.setAttribute('role', 'alert');
  errorBar.hidden = true;
  const errorText = make('span', 'error-text', 'error-text');
  const retryButton = make('button', 'retry', 'retry');
  retryButton.type = 'button';
  errorBar.append(errorText, retryButton);

  panel.append(header, start, chat, errorBar);
  shell.append(launcher, panel);
  root.append(shell);

  const media: MediaManager = createMedia({
    origin,
    labels: () => options.labels,
    onError: (message) => handlers.mediaError(message),
  });

  const createdAt = new WeakMap<Element, number>();
  const roles = new WeakMap<Element, 'visitor' | 'agent'>();
  const rows = new Map<string, HTMLElement>();
  let last = 0;
  let first = true;
  let emptyEl: HTMLElement | null = null;

  function ensureEmpty(): void {
    if (rows.size) return;
    if (!emptyEl) {
      emptyEl = make('p', 'empty', 'empty');
      emptyEl.textContent = options.labels.empty;
    }
    if (emptyEl.parentNode !== messages) messages.append(emptyEl);
  }

  function refreshGroup(element: Element): void {
    const role = roles.get(element);
    if (!role) return;
    const previous = element.previousElementSibling;
    const next = element.nextElementSibling;
    const isFirst = !previous || roles.get(previous) !== role;
    const isLast = !next || roles.get(next) !== role;
    element.classList.toggle('group-first', isFirst);
    element.classList.toggle('group-last', isLast);
  }

  function renderMessage(message: Message, session: SessionCreds): HTMLElement {
    const messagePart = message.role === 'visitor' ? 'message-visitor' : 'message-agent';
    const row = make('div', `message ${message.role}`, `message ${messagePart}`);
    createdAt.set(row, message.created_at);
    roles.set(row, message.role);
    if (message.body) {
      const bubblePart = message.role === 'visitor' ? 'bubble-visitor' : 'bubble-agent';
      const bubble = make('div', 'bubble', `bubble ${bubblePart}`);
      bubble.textContent = message.body;
      row.append(bubble);
    }
    const time = make('div', 'time', 'time');
    const date = new Date(message.created_at);
    const timeText = Number.isNaN(date.getTime())
      ? ''
      : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const speaker = message.role === 'visitor' ? options.labels.you : options.labels.support;
    time.textContent = timeText ? `${speaker} · ${timeText}` : speaker;
    if (message.attachment) row.append(media.view(message, session));
    row.append(time);
    return row;
  }

  function addMessages(batch: Message[], session: SessionCreds): Message[] {
    const bottom = first || messages.scrollHeight - messages.scrollTop - messages.clientHeight < 80;
    const fresh = batch.filter((message) => !rows.has(message.id));
    if (first) {
      messages.replaceChildren();
      emptyEl = null;
      first = false;
    } else if (fresh.length && rows.size === 0) {
      messages.replaceChildren();
      emptyEl = null;
    }
    for (const message of fresh) {
      const row = renderMessage(message, session);
      let next: Element | null = null;
      for (let node = messages.lastElementChild; node; node = node.previousElementSibling) {
        const at = createdAt.get(node);
        if (at !== undefined && at > message.created_at) next = node;
      }
      messages.insertBefore(row, next);
      rows.set(message.id, row);
      last = Math.max(last, message.created_at);
      refreshGroup(row);
      if (row.previousElementSibling) refreshGroup(row.previousElementSibling);
      if (row.nextElementSibling) refreshGroup(row.nextElementSibling);
    }
    if (!rows.size) ensureEmpty();
    else if (emptyEl?.parentNode === messages) {
      emptyEl.remove();
      emptyEl = null;
    }
    if (bottom && (fresh.length || !rows.size)) messages.scrollTop = messages.scrollHeight;
    return fresh;
  }

  function resetMessages(): void {
    rows.clear();
    last = 0;
    first = true;
    emptyEl = null;
    messages.replaceChildren();
    media.clear();
  }

  function updateErrorBar(): void {
    retryButton.textContent = options.labels.retry;
    retryButton.hidden = !retryAction;
    errorBar.hidden = !errorText.textContent;
  }

  function setError(message: string | null, action?: (() => void) | null): void {
    errorText.textContent = message || '';
    retryAction = action ?? null;
    updateErrorBar();
  }

  function updateStatus(): void {
    status.textContent = statusText(sessionStatus, options);
  }

  function updateFileView(): void {
    const labels = options.labels;
    files.hidden = !selectedFile;
    fileName.textContent = selectedFile?.name || '';
    textarea.placeholder = selectedFile ? labels.captionPlaceholder : labels.messagePlaceholder;
  }

  function paintIcon(): void {
    iconWrap.replaceChildren();
    if (typeof options.launcherIcon === 'function') {
      let node: unknown;
      try {
        node = options.launcherIcon();
      } catch (error) {
        console.warn('[Webtel] launcherIcon failed.', error);
        node = null;
      }
      if (node instanceof Node) iconWrap.append(node);
      else console.warn('[Webtel] Ignoring invalid launcherIcon result.');
      return;
    }
    if (options.launcherIcon instanceof Node) {
      iconWrap.append(options.launcherIcon);
      return;
    }
    iconWrap.append(icon(['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z']));
  }

  function launcherName(): string {
    return options.launcherLabel ? options.launcherLabel : options.labels.launcher;
  }

  function updateLauncherAria(): void {
    const open = !panel.hidden;
    launcher.setAttribute('aria-expanded', String(open));
    const waiting = unread ? ` (${unread} ${options.labels.unread})` : '';
    launcher.setAttribute('aria-label', open ? options.labels.close : launcherName() + waiting);
    badge.hidden = open || !unread;
    badge.textContent = unread > 9 ? '9+' : String(unread);
  }

  function applyOptions(next: ResolvedOptions, nextTheme: EffectiveTheme): void {
    options = next;
    styles.setBase(buildCss(next, nextTheme));
    styles.setOptionCss(next.css);

    shell.dataset.side = next.position;
    shell.classList.toggle('no-launcher', next.hideLauncher);
    launcher.hidden = next.hideLauncher;
    labelSpan.textContent = next.launcherLabel;
    labelSpan.hidden = !next.launcherLabel;
    launcher.classList.toggle('icon-only', !next.launcherLabel);
    if (iconSource !== next.launcherIcon) {
      iconSource = next.launcherIcon;
      paintIcon();
    }

    title.textContent = next.title;
    greeting.textContent = next.greeting;
    intro.textContent = next.intro;
    intro.hidden = !next.intro;
    close.setAttribute('aria-label', next.labels.close);
    messages.setAttribute('aria-label', next.labels.messages);
    textarea.setAttribute('aria-label', next.labels.messageLabel);
    attach.setAttribute('aria-label', next.labels.attach);
    attach.title = `${next.labels.attach} (${next.labels.attachHint})`;
    fileRemove.setAttribute('aria-label', next.labels.removeFile);
    send.setAttribute('aria-label', next.labels.send);
    begin.textContent = next.labels.begin;
    nameLabel.textContent = next.labels.nameLabel;
    nameInput.placeholder = next.labels.namePlaceholder;
    emailLabelText.textContent = next.labels.emailLabel;
    emailInput.placeholder = next.labels.emailPlaceholder;

    if (next.email === 'hidden') {
      emailLabel.hidden = true;
      emailInput.hidden = true;
      emailInput.required = false;
      emailInput.removeAttribute('aria-required');
    } else {
      emailLabel.hidden = false;
      emailInput.hidden = false;
      const required = next.email === 'required';
      emailNote.textContent = required ? next.labels.emailRequired : next.labels.emailOptional;
      emailInput.required = required;
      if (required) emailInput.setAttribute('aria-required', 'true');
      else emailInput.removeAttribute('aria-required');
    }

    if (next.user.name !== previousUserName) {
      previousUserName = next.user.name;
      if (next.user.name !== undefined) nameInput.value = next.user.name;
    }
    if (next.user.email !== previousUserEmail) {
      previousUserEmail = next.user.email;
      if (next.user.email !== undefined) emailInput.value = next.user.email;
    }

    if (emptyEl) emptyEl.textContent = next.labels.empty;
    updateFileView();
    updateStatus();
    updateLauncherAria();
    updateErrorBar();
  }

  function autoResize(): void {
    if (chat.hidden) return;
    textarea.style.height = 'auto';
    const max = Number.parseFloat(getComputedStyle(textarea).maxHeight);
    const limit = Number.isFinite(max) ? max : 120;
    textarea.style.height = `${Math.min(textarea.scrollHeight, limit)}px`;
  }

  function submitStart(): void {
    const labels = options.labels;
    nameInput.setCustomValidity('');
    emailInput.setCustomValidity('');
    const name = validName(nameInput.value);
    if (!name) {
      nameInput.setCustomValidity(labels.nameRequired);
      nameInput.reportValidity();
      return;
    }
    let email = '';
    if (options.email !== 'hidden') {
      email = emailInput.value.trim();
      if (options.email === 'required' && !email) {
        emailInput.setCustomValidity(labels.emailRequiredError);
        emailInput.reportValidity();
        return;
      }
      if (email && !validEmail(email)) {
        emailInput.setCustomValidity(labels.emailInvalid);
        emailInput.reportValidity();
        return;
      }
    }
    handlers.start(name, email);
  }

  function submitCompose(): void {
    const draft = getDraft();
    if (!draft.body && !draft.file) {
      setError(options.labels.messageRequired, null);
      return;
    }
    handlers.send(draft.body, draft.file);
  }

  function getDraft(): { body: string; file: File | null } {
    return { body: textarea.value.trim(), file: selectedFile };
  }

  function clearDraft(body: string): void {
    if (textarea.value.trim() === body) textarea.value = '';
    selectedFile = null;
    fileInput.value = '';
    updateFileView();
    autoResize();
  }

  function getIdentity(): { name: string; email: string } {
    return {
      name: nameInput.value.trim(),
      email: options.email === 'hidden' ? '' : emailInput.value.trim(),
    };
  }

  function isIdentityComplete(): boolean {
    const identity = getIdentity();
    if (!validName(identity.name)) return false;
    if (options.email === 'required') return validEmail(identity.email);
    if (options.email === 'optional') return !identity.email || validEmail(identity.email);
    return true;
  }

  function resetForm(): void {
    nameInput.value = '';
    emailInput.value = '';
    nameInput.setCustomValidity('');
    emailInput.setCustomValidity('');
    previousUserName = undefined;
    previousUserEmail = undefined;
    selectedFile = null;
    fileInput.value = '';
    textarea.value = '';
    textarea.style.height = '';
    updateFileView();
  }

  function showStart(): void {
    start.hidden = false;
    chat.hidden = true;
    sessionStatus = null;
    updateStatus();
  }

  function showChat(): void {
    start.hidden = true;
    chat.hidden = false;
    if (!rows.size) ensureEmpty();
    autoResize();
  }

  function setOpen(open: boolean): void {
    panel.hidden = !open;
    updateLauncherAria();
    if (open) {
      const previous = document.activeElement;
      returnFocus = previous instanceof HTMLElement && previous !== host ? previous : null;
      if (chat.hidden) nameInput.focus();
      else textarea.focus();
    } else {
      for (const mediaEl of root.querySelectorAll<HTMLMediaElement>('audio,video')) mediaEl.pause();
      if (!launcher.hidden) launcher.focus();
      else if (returnFocus?.isConnected) returnFocus.focus();
      returnFocus = null;
    }
  }

  launcher.onclick = () => handlers.launcherClick();
  close.onclick = () => handlers.close();
  start.onsubmit = (event) => {
    event.preventDefault();
    submitStart();
  };
  nameInput.oninput = () => nameInput.setCustomValidity('');
  emailInput.oninput = () => emailInput.setCustomValidity('');
  attach.onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files?.[0] ?? null;
    if (file && file.size > MAX_FILE_BYTES) {
      handlers.fileError();
      fileInput.value = '';
      return;
    }
    selectedFile = file;
    setError(null);
    updateFileView();
    handlers.fileChanged();
  };
  fileRemove.onclick = () => {
    selectedFile = null;
    fileInput.value = '';
    setError(null);
    updateFileView();
    handlers.fileChanged();
    // The button just disappeared; without this, focus leaves the panel and Escape stops working.
    textarea.focus();
  };
  compose.onsubmit = (event) => {
    event.preventDefault();
    submitCompose();
  };
  textarea.oninput = () => autoResize();
  textarea.addEventListener('keydown', (event) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !event.isComposing
    ) {
      event.preventDefault();
      submitCompose();
    }
  });
  retryButton.onclick = () => {
    const action = retryAction;
    if (!action) return;
    try {
      action();
    } catch (error) {
      console.error('[Webtel] retry failed', error);
    }
  };
  root.addEventListener('keydown', (event) => {
    if (event instanceof KeyboardEvent && event.key === 'Escape' && !panel.hidden) handlers.close();
  });

  applyOptions(initial, theme);
  (document.body || document.documentElement).append(host);

  return {
    host,
    root,
    applyOptions,
    addCss(css) {
      styles.addCss(css);
    },
    setStatus(next) {
      sessionStatus = next;
      updateStatus();
    },
    setUnread(count) {
      unread = count;
      updateLauncherAria();
    },
    showStart,
    showChat,
    setOpen,
    focusCompose() {
      if (!chat.hidden) textarea.focus();
    },
    setStarting(busy) {
      begin.disabled = busy;
    },
    setSending(busy) {
      send.disabled = busy;
      attach.disabled = busy;
      fileInput.disabled = busy;
      fileRemove.disabled = busy;
      // readOnly keeps the focus, so visitors can keep typing after each message.
      textarea.readOnly = busy;
    },
    setError,
    addMessages,
    resetMessages,
    hasMessage: (id) => rows.has(id),
    messageIds: () => new Set(rows.keys()),
    queryAfter: () => (last ? Math.max(0, last - 10000) : null),
    getDraft,
    clearDraft,
    getIdentity,
    isIdentityComplete,
    resetForm,
    destroy() {
      retryAction = null;
      media.clear();
      styles.destroy();
      host.remove();
    },
  };
}
