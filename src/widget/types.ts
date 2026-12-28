import type { Message, SessionStatus, WidgetSettings } from '../shared/contract.ts';

export interface WebtelLabels {
  launcher: string;
  close: string;
  unread: string;
  statusStart: string;
  conversation: string;
  statusOpen: string;
  statusPending: string;
  statusResolved: string;
  nameLabel: string;
  namePlaceholder: string;
  emailLabel: string;
  emailOptional: string;
  emailRequired: string;
  emailPlaceholder: string;
  begin: string;
  nameRequired: string;
  emailRequiredError: string;
  emailInvalid: string;
  empty: string;
  messages: string;
  you: string;
  support: string;
  messageLabel: string;
  messagePlaceholder: string;
  captionPlaceholder: string;
  send: string;
  attach: string;
  attachHint: string;
  removeFile: string;
  fileTooLarge: string;
  attachment: string;
  imageAttachment: string;
  loadingAttachment: string;
  download: string;
  retryDownload: string;
  retry: string;
  sessionExpired: string;
  timeout: string;
  networkError: string;
  downloadFailed: string;
  unsafeUrl: string;
  messageRequired: string;
  messageTooLong: string;
}

export interface WebtelOptions extends Partial<WidgetSettings> {
  hideLauncher?: boolean;
  autoOpen?: boolean;
  zIndex?: number;
  offset?: { x?: number; y?: number };
  width?: number;
  height?: number;
  radius?: number;
  fontFamily?: string;
  css?: string;
  labels?: Partial<WebtelLabels>;
  user?: { name?: string; email?: string };
  launcherIcon?: Node | (() => Node);
}

export interface WebtelEvents {
  ready: undefined;
  open: undefined;
  close: undefined;
  'session:start': { id: string };
  'message:sent': { message: Message };
  'message:received': { message: Message };
  status: { status: SessionStatus };
  unread: { count: number };
  error: { message: string };
}

export type WebtelEventName = keyof WebtelEvents;

export interface WebtelApi {
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
  unreadCount(): number;
  show(): void;
  hide(): void;
  update(options: WebtelOptions): void;
  identify(user: { name?: string; email?: string }): void;
  sendMessage(text: string): void;
  addCss(text: string): void;
  reset(): void;
  destroy(): void;
  on<K extends WebtelEventName>(event: K, handler: (payload: WebtelEvents[K]) => void): () => void;
  off<K extends WebtelEventName>(event: K, handler: (payload: WebtelEvents[K]) => void): void;
  readonly root: ShadowRoot | null;
}

declare global {
  interface Window {
    Webtel: WebtelApi;
    webtelSettings?: WebtelOptions;
  }
}
