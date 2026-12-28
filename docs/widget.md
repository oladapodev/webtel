# Webtel widget

A dependency-free embed script for one self-hosted support chat. It works with `async` and `defer`, renders inside an open Shadow DOM on a single `[data-webtel-host]` element, and can be restyled and controlled from the host page.

## Install

Copy the snippet for your site from the inbox and paste it before `</body>`:

```html
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

Replace the script origin with your Webtel deployment. Load the script once per page. If the site is disabled or unknown, nothing is rendered.

Set page options before the script:

```html
<script>
  window.webtelSettings = {
    title: 'Help',
    accent: '#0f766e',
    position: 'right',
    theme: 'auto'
  };
</script>
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

Precedence is: last `Webtel.update()` > `window.webtelSettings` > `data-*` attributes on the script > site settings from the API > built-in defaults. Invalid page options are ignored with one `console.warn`; nothing is thrown into the page. Unknown options, including any extra text option, are ignored.

## Options

| Option          | Type                                   | Default                                                  | Script attribute      |
| --------------- | -------------------------------------- | -------------------------------------------------------- | --------------------- |
| `accent`        | `#rrggbb`                              | `#4f46e5`                                                | `data-accent`         |
| `position`      | `'right' \| 'left'`                    | `'right'`                                                | `data-position`       |
| `theme`         | `'light' \| 'dark' \| 'auto'`          | `'auto'`                                                 | `data-theme`          |
| `launcherLabel` | string (empty for icon only)           | `'Chat with us'`                                         | `data-launcher-label` |
| `title`         | string, 1–60 chars                     | `'Support'`                                              | `data-title`          |
| `greeting`      | string, 1–120 chars                    | `'Hi there. How can we help?'`                           | `data-greeting`       |
| `intro`         | string, 0–300 chars                    | `'Leave us a message and we will get back to you here.'` | `data-intro`          |
| `email`         | `'hidden' \| 'optional' \| 'required'` | `'optional'`                                             | `data-email`          |
| `hideLauncher`  | boolean                                | `false`                                                  | `data-hide-launcher`  |
| `autoOpen`      | boolean                                | `false`                                                  | `data-auto-open`      |
| `zIndex`        | number                                 | `2147483000`                                             | —                     |
| `offset`        | `{ x: number, y: number }`             | `{ x: 20, y: 20 }`                                       | —                     |
| `width`         | number (px)                            | `380`                                                    | —                     |
| `height`        | number (px)                            | `600`                                                    | —                     |
| `radius`        | number (px)                            | `16`                                                     | —                     |
| `fontFamily`    | CSS font stack                         | system UI stack                                          | —                     |
| `css`           | string of CSS                          | `''`                                                     | —                     |
| `labels`        | partial `WebtelLabels`                 | see [Translated labels](#translated-labels)              | —                     |
| `user`          | `{ name?: string, email?: string }`    | none                                                     | —                     |
| `launcherIcon`  | DOM `Node \| () => Node`               | built-in chat icon                                       | —                     |

Boolean attributes are true when present with no value, `true`, or `1`, and false with `false` or `0`.

`css` adds a stylesheet inside the shadow root after the built-in stylesheet. `Webtel.addCss(text)` appends further stylesheets in call order.

`user` prefills the start form and, when the values satisfy the email setting, skips the form just like `Webtel.identify()`.

`launcherIcon` must be a DOM `Node` or a function returning one; HTML strings are rejected with a warning.

## CSS custom properties

Set `--webtel-*` custom properties on `[data-webtel-host]`. Defaults are declared as `var()` fallbacks, so page rules win over widget defaults and over option values:

```css
[data-webtel-host] {
  --webtel-accent: #0f766e;
  --webtel-radius: 20px;
}
```

Colors are listed as light / dark; `auto` follows `prefers-color-scheme`.

### Colors

| Variable                   | Default                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `--webtel-accent`          | `#4f46e5` (from `accent` option)                                         |
| `--webtel-accent-text`     | `#ffffff` or `#000000` (WCAG contrast against `accent`)                  |
| `--webtel-visitor-bg`      | `--webtel-accent`                                                        |
| `--webtel-visitor-text`    | `--webtel-accent-text`                                                   |
| `--webtel-bg`              | `#ffffff` / `#171c26`                                                    |
| `--webtel-surface`         | `#f8fafc` / `#1f2633`                                                    |
| `--webtel-text`            | `#172437` / `#e8edf5`                                                    |
| `--webtel-muted`           | `#64748b` / `#9aa6b8`                                                    |
| `--webtel-border`          | `#e2e8f0` / `#2e3849`                                                    |
| `--webtel-agent-bg`        | `#f1f5f9` / `#242d3c`                                                    |
| `--webtel-agent-text`      | `#172437` / `#e8edf5`                                                    |
| `--webtel-input-bg`        | `#ffffff` / `#1b2230`                                                    |
| `--webtel-input-text`      | `#172437` / `#e8edf5`                                                    |
| `--webtel-input-border`    | `#dce3ed` / `#334055`                                                    |
| `--webtel-error-bg`        | `#fff5f5` / `#3a2024`                                                    |
| `--webtel-error-text`      | `#ac4141` / `#ffb4b4`                                                    |
| `--webtel-retry-bg`        | `#ffffff` / `#2a2f3a`                                                    |
| `--webtel-retry-border`    | `#e5bcbc` / `#5a3a3f`                                                    |
| `--webtel-retry-text`      | `#ac4141` / `#ffb4b4`                                                    |
| `--webtel-focus`           | `#93b9ff` / `#7aa2ff`                                                    |
| `--webtel-link`            | `--webtel-accent`                                                        |
| `--webtel-shadow`          | `0 12px 60px rgba(23, 36, 55, 0.22)` / `0 12px 60px rgba(0, 0, 0, 0.55)` |
| `--webtel-launcher-shadow` | `0 6px 24px rgba(23, 36, 55, 0.18)` / `0 6px 24px rgba(0, 0, 0, 0.45)`   |

### Sizes, spacing and layout

| Variable                           | Default                             |
| ---------------------------------- | ----------------------------------- |
| `--webtel-width`                   | `380px` (from `width` option)       |
| `--webtel-height`                  | `600px` (from `height` option)      |
| `--webtel-radius`                  | `16px` (from `radius` option)       |
| `--webtel-z-index`                 | `2147483000` (from `zIndex` option) |
| `--webtel-offset-x`                | `20px` (from `offset.x`)            |
| `--webtel-offset-y`                | `20px` (from `offset.y`)            |
| `--webtel-panel-gap`               | `12px`                              |
| `--webtel-border-width`            | `1px`                               |
| `--webtel-target-size`             | `44px`                              |
| `--webtel-icon-size`               | `18px`                              |
| `--webtel-icon-button-size`        | `44px`                              |
| `--webtel-icon-button-radius`      | `12px`                              |
| `--webtel-launcher-size`           | `56px`                              |
| `--webtel-launcher-radius`         | `999px`                             |
| `--webtel-launcher-padding`        | `16px`                              |
| `--webtel-launcher-gap`            | `8px`                               |
| `--webtel-launcher-icon-size`      | `22px`                              |
| `--webtel-gap`                     | `8px`                               |
| `--webtel-header-padding`          | `16px 20px`                         |
| `--webtel-body-padding`            | `24px`                              |
| `--webtel-messages-padding`        | `18px`                              |
| `--webtel-compose-padding`         | `12px`                              |
| `--webtel-files-padding`           | `8px 12px`                          |
| `--webtel-error-padding`           | `8px 16px`                          |
| `--webtel-message-gap`             | `12px`                              |
| `--webtel-group-gap`               | `4px`                               |
| `--webtel-message-max-width`       | `85%`                               |
| `--webtel-bubble-radius`           | `14px`                              |
| `--webtel-bubble-group-radius`     | `4px`                               |
| `--webtel-bubble-padding`          | `9px 12px`                          |
| `--webtel-input-height`            | `44px`                              |
| `--webtel-input-radius`            | `10px`                              |
| `--webtel-input-padding`           | `10px 12px`                         |
| `--webtel-button-radius`           | `10px`                              |
| `--webtel-button-padding`          | `0 16px`                            |
| `--webtel-attachment-radius`       | `10px`                              |
| `--webtel-attachment-padding`      | `10px`                              |
| `--webtel-attachment-media-radius` | `6px`                               |
| `--webtel-attachment-max-height`   | `240px`                             |
| `--webtel-attachment-audio-width`  | `280px`                             |
| `--webtel-textarea-max-height`     | `120px`                             |
| `--webtel-send-radius`             | `50%`                               |

### Typography, motion and focus

| Variable                      | Default                                                     |
| ----------------------------- | ----------------------------------------------------------- |
| `--webtel-font-family`        | `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` |
| `--webtel-font-size`          | `14px`                                                      |
| `--webtel-font-size-small`    | `12px`                                                      |
| `--webtel-line-height`        | `1.5`                                                       |
| `--webtel-title-size`         | `16px`                                                      |
| `--webtel-greeting-size`      | `20px`                                                      |
| `--webtel-animation-duration` | `.18s`                                                      |
| `--webtel-focus-width`        | `2px`                                                       |
| `--webtel-focus-offset`       | `2px`                                                       |

## Parts

Every meaningful element has a stable `part` name for `[data-webtel-host]::part(...)`:

- Layout: `root`, `panel`, `header`, `title`, `status`, `close`
- Launcher: `launcher`, `launcher-icon`, `launcher-label`
- Start form: `start`, `greeting`, `intro`, `name-label`, `name-input`, `email-label`, `email-note`, `email-input`, `begin`
- Chat: `chat`, `messages`, `empty`, `message`, `message-agent`, `message-visitor`, `bubble`, `bubble-agent`, `bubble-visitor`, `time`
- Attachments: `attachment`, `attachment-name`, `attachment-status`, `preview`, `download`, `retry-download`
- Files: `files`, `file-input`, `attach`, `file-chip`, `file-name`, `file-remove`
- Compose: `compose`, `textarea`, `send`
- Error: `error`, `error-text`, `retry`

```css
[data-webtel-host]::part(launcher) {
  background: #111827;
}
[data-webtel-host]::part(bubble-visitor) {
  letter-spacing: 0.01em;
}
```

## JavaScript API

`window.Webtel` exposes the following members. Methods called before the config has loaded are queued and run in order once ready.

| Member                      | Description                                                                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `open()`                    | Open the panel; shows the widget first if hidden. Emits `open`.                                                                             |
| `close()`                   | Close the panel and disconnect live updates. Emits `close`.                                                                                 |
| `toggle()`                  | Toggle the panel.                                                                                                                           |
| `isOpen()`                  | `true` while the panel is open.                                                                                                             |
| `show()`                    | Show the host element.                                                                                                                      |
| `hide()`                    | Close the panel and hide the host element.                                                                                                  |
| `update(options)`           | Validate and apply options at any time; invalid fields are ignored with a warning.                                                          |
| `identify({ name, email })` | Prefill the start form. A valid name (and valid email when required) skips the form; the session is created when the first message is sent. |
| `sendMessage(text)`         | Send `text` as the visitor, creating an identified session first if needed.                                                                 |
| `addCss(text)`              | Add a stylesheet inside the shadow root after the built-in one.                                                                             |
| `reset()`                   | Forget the visitor's session, draft, form values and media, stop live updates, and show the start form.                                     |
| `destroy()`                 | Remove the host, styles, listeners, timers, socket and blob URLs; later calls are inert.                                                    |
| `on(event, handler)`        | Subscribe to an event; returns an unsubscribe function. Handler errors are caught and logged.                                               |
| `off(event, handler)`       | Remove a subscription.                                                                                                                      |
| `root`                      | The open `ShadowRoot`, or `null` before ready and when disabled.                                                                            |

The session token is never exposed through the API or events.

### Events

Payloads are passed to handlers and as `event.detail` on document `CustomEvent`s.

| Event              | Payload                                                                 | Document event            |
| ------------------ | ----------------------------------------------------------------------- | ------------------------- |
| `ready`            | —                                                                       | `webtel:ready`            |
| `open`             | —                                                                       | `webtel:opened`           |
| `close`            | —                                                                       | `webtel:closed`           |
| `session:start`    | `{ id }`                                                                | `webtel:session:start`    |
| `message:sent`     | `{ message }`                                                           | `webtel:message:sent`     |
| `message:received` | `{ message }` (new agent messages while the panel is open, not history) | `webtel:message:received` |
| `status`           | `{ status }` (`'open' \| 'pending' \| 'resolved'`)                      | `webtel:status`           |
| `error`            | `{ message }`                                                           | `webtel:error`            |

`message` is the API `Message` shape: `{ id, role, body, created_at, attachment? }`.

`document` event `webtel:open` is a command that opens the panel; it is separate from the dispatched `webtel:opened` event:

```js
document.dispatchEvent(new Event('webtel:open'));
```

### Loading asynchronously

Queue calls before the script arrives. Entries are `[method, ...args]` and replay in order once the widget is ready:

```html
<script>
  window.Webtel = window.Webtel || { q: [] };
  Webtel.q.push(['on', 'ready', function () { Webtel.open(); }]);
  Webtel.q.push(['identify', { name: 'Ada', email: 'ada@example.com' }]);
</script>
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

Direct `window.Webtel.*` calls made after the script runs but before config resolves are queued as well.

## Examples

### Custom launcher button

Pass a DOM node or a function returning one as `launcherIcon` (never an HTML string):

```js
window.webtelSettings = {
  launcherIcon: function () {
    var mark = document.createElement('img');
    mark.src = '/logo.svg';
    mark.alt = '';
    return mark;
  },
};
```

Or call `Webtel.update({ launcherIcon: node })` later. To use your own button, hide the built-in launcher and control the panel yourself:

```html
<button id="help-button" type="button">Help</button>
<script>
  window.webtelSettings = { hideLauncher: true };
  document.querySelector('#help-button').addEventListener('click', function () {
    window.Webtel.toggle();
  });
</script>
```

The document command works too: `document.dispatchEvent(new Event('webtel:open'))`.

### Translated labels

All visible and aria strings are in `labels`:

```js
window.webtelSettings = {
  labels: {
    launcher: 'Ouvrir le chat',
    close: 'Fermer le chat',
    send: 'Envoyer',
    messagePlaceholder: 'Votre message…',
    begin: 'Démarrer la conversation',
  },
};
```

Or `Webtel.update({ labels: { send: 'Envoyer' } })` at any time. The full label set:

| Key                  | Default                                           |
| -------------------- | ------------------------------------------------- |
| `launcher`           | `Open support chat`                               |
| `close`              | `Close support chat`                              |
| `statusStart`        | `A real conversation starts here.`                |
| `conversation`       | `Conversation`                                    |
| `statusOpen`         | `Open`                                            |
| `statusPending`      | `Pending`                                         |
| `statusResolved`     | `Resolved`                                        |
| `nameLabel`          | `Your name`                                       |
| `namePlaceholder`    | `Name`                                            |
| `emailLabel`         | `Email`                                           |
| `emailOptional`      | `(optional)`                                      |
| `emailRequired`      | `(required)`                                      |
| `emailPlaceholder`   | `you@example.com`                                 |
| `begin`              | `Start a conversation`                            |
| `nameRequired`       | `Please enter your name.`                         |
| `emailRequiredError` | `Please enter your email.`                        |
| `emailInvalid`       | `Enter a valid email.`                            |
| `empty`              | `You’re connected. Tell us what’s on your mind.`  |
| `messages`           | `Support messages`                                |
| `you`                | `You`                                             |
| `support`            | `Support`                                         |
| `messageLabel`       | `Your message`                                    |
| `messagePlaceholder` | `Write your message…`                             |
| `captionPlaceholder` | `Add a caption (optional)…`                       |
| `send`               | `Send message`                                    |
| `attach`             | `Attach file`                                     |
| `attachHint`         | `Up to 10 MB`                                     |
| `removeFile`         | `Remove attachment`                               |
| `fileTooLarge`       | `Choose a file no larger than 10 MB.`             |
| `attachment`         | `Attachment`                                      |
| `imageAttachment`    | `Image attachment`                                |
| `loadingAttachment`  | `Loading attachment…`                             |
| `download`           | `Download`                                        |
| `retryDownload`      | `Retry download`                                  |
| `retry`              | `Retry`                                           |
| `sessionExpired`     | `Your session expired. Start a new conversation.` |
| `timeout`            | `Request timed out. Please retry.`                |
| `networkError`       | `Could not connect. Please try again.`            |
| `downloadFailed`     | `Download failed. Please try again.`              |
| `unsafeUrl`          | `Unsafe attachment URL blocked.`                  |
| `messageRequired`    | `Write a message or attach a file.`               |
| `messageTooLong`     | `Message must be 3000 characters or fewer.`       |

### Dark brand theme

Override the palette from the page and set `theme: 'dark'` for native dark controls. Page CSS variables win over option values. Set `--webtel-accent-text` alongside `--webtel-accent` so contrast stays readable.

```html
<style>
  [data-webtel-host] {
    --webtel-accent: #22d3ee;
    --webtel-accent-text: #082f49;
    --webtel-visitor-bg: #22d3ee;
    --webtel-visitor-text: #082f49;
    --webtel-bg: #0b1220;
    --webtel-surface: #111a2e;
    --webtel-text: #e6edf7;
    --webtel-muted: #94a3b8;
    --webtel-border: #1e293b;
    --webtel-agent-bg: #1e293b;
    --webtel-agent-text: #e6edf7;
    --webtel-input-bg: #111a2e;
    --webtel-input-text: #e6edf7;
    --webtel-input-border: #334155;
    --webtel-radius: 18px;
    --webtel-shadow: 0 18px 60px rgba(0, 0, 0, 0.55);
  }
</style>
<script>
  window.webtelSettings = { theme: 'dark', accent: '#22d3ee', position: 'right' };
</script>
```

### Single-page apps

```js
// After login or when the app knows the visitor.
Webtel.identify({ name: user.name, email: user.email });

// Route or copy changes without reloading the widget.
Webtel.update({ title: 'Support — ' + pageTitle, theme: 'dark' });

// Read new agent replies only once per message.
const off = Webtel.on('message:received', function (event) {
  console.log('New reply:', event.message.body);
});

// On logout: forget the session, form values and local storage.
Webtel.reset();

// On unmount: remove the widget completely.
Webtel.destroy();
off();
```

## Notes

- Styles are scoped to the shadow root. The widget uses `adoptedStyleSheets` with a `<style>` fallback where unsupported, never `eval`, and never `innerHTML` with dynamic text.
- Changes saved in the inbox can take up to an hour to reach returning visitors, because browsers cache the site settings.
- Session state is stored in `localStorage` under `webtel-session:<script origin>:<siteId>`. The last good config is cached under `webtel-config:<script origin>:<siteId>` and used if the config request fails; built-in defaults are the final fallback.
- Live updates use a WebSocket only while the panel is open. When it is down, the widget syncs every 30 seconds only while the tab is visible, with jittered backoff from 2 seconds to 5 minutes. Close code 1008 (replaced by another tab) does not reconnect.
- Attachments are downloaded with the visitor token, URL-checked against `/api/sessions/:id/attachments/:messageId`, previewed only for safe image, video and audio types, and otherwise offered as `application/octet-stream` downloads.
- Accessibility: the panel is a labelled dialog, `Escape` closes it, focus moves into the panel and returns on close, messages are announced with a live log, and interactive targets are at least 44 px. Under 480 px the open panel is fullscreen with `100dvh`, safe-area insets and 16 px inputs. Animations respect `prefers-reduced-motion`.
- TypeScript declarations for the host page are shipped in `src/widget/types.ts` (`WebtelApi`, `WebtelOptions`, `WebtelEvents`, and `Window` globals).
