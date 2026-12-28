import type { ResolvedOptions } from './config.ts';

export type EffectiveTheme = 'light' | 'dark';

interface Palette {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  agentBg: string;
  agentText: string;
  inputBg: string;
  inputText: string;
  inputBorder: string;
  errorBg: string;
  errorText: string;
  retryBg: string;
  retryBorder: string;
  retryText: string;
  focus: string;
  shadow: string;
  launcherShadow: string;
}

const LIGHT: Palette = {
  bg: '#ffffff',
  surface: '#f8fafc',
  text: '#172437',
  muted: '#64748b',
  border: '#e2e8f0',
  agentBg: '#f1f5f9',
  agentText: '#172437',
  inputBg: '#ffffff',
  inputText: '#172437',
  inputBorder: '#dce3ed',
  errorBg: '#fff5f5',
  errorText: '#ac4141',
  retryBg: '#ffffff',
  retryBorder: '#e5bcbc',
  retryText: '#ac4141',
  focus: '#93b9ff',
  shadow: '0 12px 60px rgba(23, 36, 55, 0.22)',
  launcherShadow: '0 6px 24px rgba(23, 36, 55, 0.18)',
};

const DARK: Palette = {
  bg: '#171c26',
  surface: '#1f2633',
  text: '#e8edf5',
  muted: '#9aa6b8',
  border: '#2e3849',
  agentBg: '#242d3c',
  agentText: '#e8edf5',
  inputBg: '#1b2230',
  inputText: '#e8edf5',
  inputBorder: '#334055',
  errorBg: '#3a2024',
  errorText: '#ffb4b4',
  retryBg: '#2a2f3a',
  retryBorder: '#5a3a3f',
  retryText: '#ffb4b4',
  focus: '#7aa2ff',
  shadow: '0 12px 60px rgba(0, 0, 0, 0.55)',
  launcherShadow: '0 6px 24px rgba(0, 0, 0, 0.45)',
};

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function accentText(hex: string): '#000000' | '#ffffff' {
  const value = luminance(hex);
  const white = 1.05 / (value + 0.05);
  const black = (value + 0.05) / 0.05;
  return white >= black ? '#ffffff' : '#000000';
}

export function effectiveTheme(theme: 'light' | 'dark' | 'auto'): EffectiveTheme {
  if (theme !== 'auto') return theme;
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

// Touch only, so a short desktop window keeps the popup.
const SIDEWAYS_PHONE = '(max-height: 479px) and (max-width: 959px) and (pointer: coarse)';

export function buildCss(options: ResolvedOptions, theme: EffectiveTheme): string {
  const p = theme === 'dark' ? DARK : LIGHT;
  const onAccent = accentText(options.accent);
  const v = (name: string, fallback: string): string => `var(${name}, ${fallback})`;

  const accent = v('--webtel-accent', options.accent);
  const accentTextVar = v('--webtel-accent-text', onAccent);
  const visitorBg = v('--webtel-visitor-bg', `var(--webtel-accent, ${options.accent})`);
  const visitorText = v('--webtel-visitor-text', `var(--webtel-accent-text, ${onAccent})`);
  const bg = v('--webtel-bg', p.bg);
  const surface = v('--webtel-surface', p.surface);
  const text = v('--webtel-text', p.text);
  const muted = v('--webtel-muted', p.muted);
  const border = v('--webtel-border', p.border);
  const borderWidth = v('--webtel-border-width', '1px');
  const agentBg = v('--webtel-agent-bg', p.agentBg);
  const agentText = v('--webtel-agent-text', p.agentText);
  const inputBg = v('--webtel-input-bg', p.inputBg);
  const inputText = v('--webtel-input-text', p.inputText);
  const inputBorder = v('--webtel-input-border', p.inputBorder);
  const errorBg = v('--webtel-error-bg', p.errorBg);
  const errorText = v('--webtel-error-text', p.errorText);
  const retryBg = v('--webtel-retry-bg', p.retryBg);
  const retryBorder = v('--webtel-retry-border', p.retryBorder);
  const retryText = v('--webtel-retry-text', p.retryText);
  const focus = v('--webtel-focus', p.focus);
  const link = v('--webtel-link', `var(--webtel-accent, ${options.accent})`);
  const shadow = v('--webtel-shadow', p.shadow);
  const launcherShadow = v('--webtel-launcher-shadow', p.launcherShadow);
  const offsetX = v('--webtel-offset-x', `${options.offset.x}px`);
  const offsetY = v('--webtel-offset-y', `${options.offset.y}px`);
  const panelGap = v('--webtel-panel-gap', '12px');
  const launcherSize = v('--webtel-launcher-size', '56px');
  const width = v('--webtel-width', `${options.width}px`);
  const height = v('--webtel-height', `${options.height}px`);
  const radius = v('--webtel-radius', `${options.radius}px`);
  const fontFamily = v('--webtel-font-family', options.fontFamily);
  const fontSize = v('--webtel-font-size', '14px');
  const fontSmall = v('--webtel-font-size-small', '12px');
  const lineHeight = v('--webtel-line-height', '1.5');
  const gap = v('--webtel-gap', '8px');
  const titleSize = v('--webtel-title-size', '16px');
  const greetingSize = v('--webtel-greeting-size', '20px');
  const target = v('--webtel-target-size', '44px');
  const iconSize = v('--webtel-icon-size', '18px');
  const launcherIconSize = v('--webtel-launcher-icon-size', '22px');
  const iconButtonSize = v('--webtel-icon-button-size', '44px');
  const iconButtonRadius = v('--webtel-icon-button-radius', '12px');
  const headerPadding = v('--webtel-header-padding', '16px 20px');
  const bodyPadding = v('--webtel-body-padding', '24px');
  const messagesPadding = v('--webtel-messages-padding', '18px');
  const composePadding = v('--webtel-compose-padding', '12px');
  const filesPadding = v('--webtel-files-padding', '8px 12px');
  const errorPadding = v('--webtel-error-padding', '8px 16px');
  const messageGap = v('--webtel-message-gap', '12px');
  const groupGap = v('--webtel-group-gap', '4px');
  const messageMaxWidth = v('--webtel-message-max-width', '85%');
  const bubbleRadius = v('--webtel-bubble-radius', '14px');
  const bubbleGroupRadius = v('--webtel-bubble-group-radius', '4px');
  const bubblePadding = v('--webtel-bubble-padding', '9px 12px');
  const inputHeight = v('--webtel-input-height', '44px');
  const inputRadius = v('--webtel-input-radius', '10px');
  const inputPadding = v('--webtel-input-padding', '10px 12px');
  const buttonRadius = v('--webtel-button-radius', '10px');
  const buttonPadding = v('--webtel-button-padding', '0 16px');
  const attachmentRadius = v('--webtel-attachment-radius', '10px');
  const attachmentPadding = v('--webtel-attachment-padding', '10px');
  const attachmentMediaRadius = v('--webtel-attachment-media-radius', '6px');
  const attachmentMaxHeight = v('--webtel-attachment-max-height', '240px');
  const attachmentAudioWidth = v('--webtel-attachment-audio-width', '280px');
  const textareaMaxHeight = v('--webtel-textarea-max-height', '120px');
  const sendRadius = v('--webtel-send-radius', '50%');
  const animationDuration = v('--webtel-animation-duration', '.18s');
  const focusWidth = v('--webtel-focus-width', '2px');
  const focusOffset = v('--webtel-focus-offset', '2px');

  return `
:host {
  all: initial;
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  z-index: ${v('--webtel-z-index', String(options.zIndex))};
  pointer-events: none;
}

:host([hidden]) {
  display: none !important;
}

*, *::before, *::after {
  box-sizing: border-box;
}

[hidden] {
  display: none !important;
}

.shell {
  position: fixed;
  inset: 0;
  pointer-events: none;
  color-scheme: ${theme};
  font-family: ${fontFamily};
  font-size: ${fontSize};
  line-height: ${lineHeight};
  color: ${text};
  -webkit-font-smoothing: antialiased;
  text-align: left;
}

.shell button,
.shell input,
.shell textarea {
  font: inherit;
}

.shell h2,
.shell h3,
.shell p {
  margin: 0;
}

.shell button {
  cursor: pointer;
}

.shell button:disabled {
  cursor: wait;
  opacity: 0.6;
}

.shell :focus-visible {
  outline: ${focusWidth} solid ${focus};
  outline-offset: ${focusOffset};
}

.launcher {
  position: absolute;
  bottom: calc(${offsetY} + env(safe-area-inset-bottom, 0px));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: ${v('--webtel-launcher-gap', '8px')};
  height: ${launcherSize};
  min-width: ${launcherSize};
  max-width: calc(100vw - (${offsetX} * 2));
  padding: 0 ${v('--webtel-launcher-padding', '16px')};
  border: 0;
  border-radius: ${v('--webtel-launcher-radius', '999px')};
  background: ${accent};
  color: ${accentTextVar};
  box-shadow: ${launcherShadow};
  font-weight: 600;
  pointer-events: auto;
  transition: transform ${animationDuration} ease, box-shadow ${animationDuration} ease;
}

.launcher:hover {
  transform: translateY(-1px);
}

.launcher:active {
  transform: scale(0.97);
}

.launcher.icon-only {
  padding: 0;
}

.launcher .icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${launcherIconSize};
  height: ${launcherIconSize};
  flex: none;
}

.launcher .icon > * {
  width: 100%;
  height: 100%;
  display: block;
}

.launcher .label {
  margin: 0;
  color: inherit;
  font-size: inherit;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.launcher .badge {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 11px;
  background: ${v('--webtel-badge-bg', '#dc2626')};
  color: ${v('--webtel-badge-text', '#ffffff')};
  font-size: 12px;
  font-weight: 700;
  line-height: 22px;
  text-align: center;
}

.shell[data-side="right"] .launcher {
  right: ${offsetX};
}

.shell[data-side="left"] .launcher {
  left: ${offsetX};
}

.panel {
  position: absolute;
  bottom: calc(${offsetY} + ${launcherSize} + ${panelGap} + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  width: ${width};
  height: ${height};
  max-width: calc(100vw - (${offsetX} * 2));
  max-height: calc(100dvh - (${offsetY} * 2) - ${launcherSize} - ${panelGap} - env(safe-area-inset-bottom, 0px));
  background: ${bg};
  color: ${text};
  border: ${borderWidth} solid ${border};
  border-radius: ${radius};
  box-shadow: ${shadow};
  overflow: hidden;
  pointer-events: auto;
  animation: webtel-open ${animationDuration} ease-out;
}

.shell[data-side="right"] .panel {
  right: ${offsetX};
}

.shell[data-side="left"] .panel {
  left: ${offsetX};
}

.shell.no-launcher .panel {
  bottom: calc(${offsetY} + env(safe-area-inset-bottom, 0px));
  max-height: calc(100dvh - (${offsetY} * 2) - env(safe-area-inset-bottom, 0px));
}

@keyframes webtel-open {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.985);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: ${gap};
  padding: ${headerPadding};
  background: ${surface};
  border-bottom: ${borderWidth} solid ${border};
  flex: none;
}

.heading {
  min-width: 0;
}

.title {
  font-size: ${titleSize};
  font-weight: 700;
  color: ${text};
  overflow-wrap: anywhere;
}

.status {
  margin-top: calc(${gap} / 4);
  font-size: ${fontSmall};
  color: ${muted};
}

.close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${iconButtonSize};
  height: ${iconButtonSize};
  padding: 0;
  border: 0;
  border-radius: ${iconButtonRadius};
  background: none;
  color: ${muted};
}

.close:hover {
  background: ${bg};
  color: ${text};
}

.close svg {
  width: ${iconSize};
  height: ${iconSize};
}

.start {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: ${bodyPadding};
  background: ${bg};
}

.greeting {
  margin-bottom: calc(${gap} / 2);
  font-size: ${greetingSize};
  font-weight: 700;
  color: ${text};
  overflow-wrap: anywhere;
}

.intro {
  margin-bottom: calc(${gap} * 2);
  font-size: ${fontSmall};
  color: ${muted};
  overflow-wrap: anywhere;
}

.label {
  display: block;
  margin: calc(${gap} * 1.5) 0 calc(${gap} * 0.75);
  font-size: ${fontSmall};
  font-weight: 600;
  color: ${text};
}

.email-note {
  font-weight: 400;
  color: ${muted};
}

.input {
  display: block;
  width: 100%;
  min-height: ${inputHeight};
  padding: ${inputPadding};
  border: ${borderWidth} solid ${inputBorder};
  border-radius: ${inputRadius};
  background: ${inputBg};
  color: ${inputText};
  font-size: ${fontSize};
}

.input::placeholder {
  color: ${muted};
  opacity: 0.8;
}

.begin {
  width: 100%;
  min-height: ${target};
  margin-top: calc(${gap} * 2);
  padding: ${buttonPadding};
  border: 0;
  border-radius: ${buttonRadius};
  background: ${accent};
  color: ${accentTextVar};
  font-weight: 600;
}

.begin:hover {
  filter: brightness(1.06);
}

.chat {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.messages {
  flex: 1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: ${messagesPadding};
  display: flex;
  flex-direction: column;
}

.empty {
  margin: auto 0;
  text-align: center;
  font-size: ${fontSmall};
  color: ${muted};
  padding: 0 ${gap};
}

.message {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: ${messageMaxWidth};
  margin-top: ${groupGap};
  align-self: flex-start;
}

.message.group-first {
  margin-top: ${messageGap};
}

.message.group-first:first-child {
  margin-top: 0;
}

.message.visitor {
  align-self: flex-end;
  align-items: flex-end;
}

.bubble {
  max-width: 100%;
  padding: ${bubblePadding};
  border-radius: ${bubbleRadius};
  background: ${agentBg};
  color: ${agentText};
  font-size: ${fontSize};
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.visitor .bubble {
  background: ${visitorBg};
  color: ${visitorText};
}

.message:not(.group-first) .bubble {
  border-top-left-radius: ${bubbleGroupRadius};
  border-top-right-radius: ${bubbleGroupRadius};
}

.message:not(.group-last) .bubble {
  border-bottom-left-radius: ${bubbleGroupRadius};
  border-bottom-right-radius: ${bubbleGroupRadius};
}

.message:not(.group-last) .time {
  display: none;
}

.time {
  margin-top: calc(${gap} / 2);
  font-size: ${fontSmall};
  color: ${muted};
}

.attachment {
  display: grid;
  gap: ${gap};
  max-width: 100%;
  margin-top: calc(${gap} / 2);
  padding: ${attachmentPadding};
  border: ${borderWidth} solid ${border};
  border-radius: ${attachmentRadius};
  background: ${bg};
  color: ${text};
  font-size: ${fontSmall};
  overflow-wrap: anywhere;
}

.attachment img,
.attachment video {
  display: block;
  max-width: 100%;
  max-height: ${attachmentMaxHeight};
  border-radius: ${attachmentMediaRadius};
}

.attachment audio {
  width: 100%;
  max-width: ${attachmentAudioWidth};
}

.attachment a {
  color: ${link};
  word-break: break-word;
}

.attachment button,
.retry {
  min-height: ${target};
  padding: ${buttonPadding};
  border: ${borderWidth} solid ${retryBorder};
  border-radius: ${buttonRadius};
  background: ${retryBg};
  color: ${retryText};
  font-size: ${fontSmall};
}

.attachment button {
  justify-self: start;
}

.files {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: ${gap};
  flex: none;
  padding: ${filesPadding};
  border-top: ${borderWidth} solid ${border};
  background: ${surface};
  color: ${muted};
  font-size: ${fontSmall};
}

.attach {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${target};
  height: ${target};
  padding: 0;
  border: 0;
  border-radius: ${buttonRadius};
  background: none;
  color: ${muted};
}

.attach:hover {
  background: ${surface};
  color: ${text};
}

.attach svg {
  width: ${iconSize};
  height: ${iconSize};
}

.file-chip {
  display: inline-flex;
  align-items: center;
  gap: calc(${gap} / 2);
  max-width: 100%;
  color: ${text};
  overflow-wrap: anywhere;
}

.file-chip button {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: ${target};
  min-height: ${target};
  padding: 0;
  border: 0;
  border-radius: ${buttonRadius};
  background: none;
  color: ${muted};
}

.file-chip button svg {
  width: ${iconSize};
  height: ${iconSize};
}

.compose {
  display: flex;
  align-items: flex-end;
  gap: ${gap};
  flex: none;
  padding: ${composePadding};
  border-top: ${borderWidth} solid ${border};
  background: ${bg};
}

.textarea {
  flex: 1;
  min-width: 0;
  min-height: ${target};
  max-height: ${textareaMaxHeight};
  resize: none;
  padding: ${inputPadding};
  border: ${borderWidth} solid ${inputBorder};
  border-radius: ${inputRadius};
  background: ${inputBg};
  color: ${inputText};
  font-size: ${fontSize};
  line-height: ${lineHeight};
  overflow-y: auto;
}

.textarea::placeholder {
  color: ${muted};
  opacity: 0.8;
}

.send {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${target};
  height: ${target};
  padding: 0;
  border: 0;
  border-radius: ${sendRadius};
  background: ${accent};
  color: ${accentTextVar};
}

.send:hover {
  filter: brightness(1.06);
}

.send svg {
  width: ${iconSize};
  height: ${iconSize};
}

.error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: ${gap};
  flex: none;
  padding: ${errorPadding};
  background: ${errorBg};
  color: ${errorText};
  font-size: ${fontSmall};
}

.error-text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.retry {
  flex: none;
}

@media (max-width: 479px), ${SIDEWAYS_PHONE} {
  .shell[data-side="left"] .panel,
  .shell[data-side="right"] .panel {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100dvh;
    max-width: none;
    max-height: none;
    border: 0;
    border-radius: 0;
    padding-top: env(safe-area-inset-top, 0px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    padding-left: env(safe-area-inset-left, 0px);
    padding-right: env(safe-area-inset-right, 0px);
  }

  .shell.no-launcher .panel {
    inset: 0;
    bottom: 0;
  }

  .shell .input,
  .shell .textarea {
    font-size: 16px;
  }
}

@media ${SIDEWAYS_PHONE} {
  .header {
    align-items: center;
    padding: 4px 16px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .panel {
    animation: none;
  }

  .launcher {
    transition: none;
  }
}
`;
}

export interface StyleManager {
  setBase(css: string): void;
  setOptionCss(css: string): void;
  addCss(css: string): void;
  destroy(): void;
}

interface Slot {
  set(text: string): void;
  remove(): void;
}

function constructable(): boolean {
  try {
    const probe = new CSSStyleSheet();
    probe.replaceSync('');
    return true;
  } catch {
    return false;
  }
}

export function createStyles(root: ShadowRoot): StyleManager {
  if (constructable()) {
    const owned: CSSStyleSheet[] = [];
    const sync = (): void => {
      const external = root.adoptedStyleSheets.filter((sheet) => !owned.includes(sheet));
      root.adoptedStyleSheets = [...owned, ...external];
    };
    const makeSheetSlot = (text: string): Slot => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(text);
      owned.push(sheet);
      sync();
      return {
        set(next: string) {
          try {
            sheet.replaceSync(next);
          } catch {}
        },
        remove() {
          const index = owned.indexOf(sheet);
          if (index >= 0) owned.splice(index, 1);
          sync();
        },
      };
    };
    const base = makeSheetSlot('');
    const option = makeSheetSlot('');
    const added: Slot[] = [];
    return {
      setBase(css: string) {
        base.set(css);
      },
      setOptionCss(css: string) {
        option.set(css);
      },
      addCss(css: string) {
        added.push(makeSheetSlot(css));
      },
      destroy() {
        for (const slot of [base, option, ...added]) slot.remove();
        owned.length = 0;
        sync();
      },
    };
  }

  const baseStyle = document.createElement('style');
  const optionStyle = document.createElement('style');
  root.append(baseStyle, optionStyle);
  const added: HTMLStyleElement[] = [];
  return {
    setBase(css: string) {
      baseStyle.textContent = css;
    },
    setOptionCss(css: string) {
      optionStyle.textContent = css;
    },
    addCss(css: string) {
      const style = document.createElement('style');
      style.textContent = css;
      root.append(style);
      added.push(style);
    },
    destroy() {
      baseStyle.remove();
      optionStyle.remove();
      for (const style of added) style.remove();
    },
  };
}
