# Webtel widget

The Webtel widget adds a chat button and a message panel to your website. Visitors can start a conversation without signing up, and you reply from your Webtel inbox. Every new visitor message can also arrive in Telegram.

## Quick start

1. Open your Webtel inbox and go to **Websites**.
2. Choose **Add website**, enter a name and one or more **Allowed addresses**, and save. An allowed address is a full origin, such as `https://example.com`, with no path at the end.
3. On the website page, find **Install snippet** and copy it. The snippet contains the website id in its `data-site` attribute.
4. Paste the snippet before the closing `</body>` tag on every page where the chat should appear.
5. Open your website in a new tab and click the chat button. Send a test message. It appears in the inbox, and your reply appears in the panel.

```html
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

`https://chat.example.com` is the address of your Webtel server, and `YOUR_SITE_ID` is your website's id. The snippet you copy from the inbox already has both.

## Where to paste it

Paste the snippet once per page. The script must run as a normal `<script>` element with a `src` and a `data-site` attribute. `async` and `defer` both work. Do not import `widget.js` as an ES module and do not fetch it as text and evaluate it: the widget finds its website id and server address through `document.currentScript`, which is only available to a classic script element.

If you set `window.webtelSettings`, put that small inline `<script>` before the widget script tag.

### Plain HTML

Paste the snippet just before `</body>`:

```html
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

### WordPress

The simplest way is a plugin that adds code to the footer, such as WPCode. Paste the snippet into its footer box.

With a classic theme you can also use a child theme and paste the snippet into `footer.php` before `</body>`. Do not paste it into a post or page: WordPress may remove scripts there.

### Shopify

In the Shopify admin, open **Online Store → Themes → Edit code**, then open `layout/theme.liquid` and paste the snippet before `</body>`.

### Google Tag Manager

Tag Manager can remove `data-` attributes from script tags, so do not paste the normal snippet. Create a **Custom HTML** tag with this code instead, and trigger it on **All Pages**:

```html
<script>
  (function () {
    var script = document.createElement('script');
    script.src = 'https://chat.example.com/widget.js';
    script.async = true;
    script.setAttribute('data-site', 'YOUR_SITE_ID');
    document.body.appendChild(script);
  })();
</script>
```

Check the result in Tag Manager's Preview mode before you publish.

### React and Vite

Add the script tag to `index.html` before `</body>`. Vite keeps it in the built HTML:

```html
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

If you must add it from JavaScript, create a script element once and append it. Do not use an `import` statement for `widget.js`:

```js
const script = document.createElement('script');
script.src = 'https://chat.example.com/widget.js';
script.dataset.site = 'YOUR_SITE_ID';
script.async = true;
document.body.append(script);
```

### Next.js

Use `next/script` in the root layout (`app/layout.tsx` in the App Router, or `pages/_app.tsx` in the Pages Router) and pass `data-site`. The script loads as a classic script element, so it can read its own attributes:

```jsx
import Script from 'next/script';

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Script
          src="https://chat.example.com/widget.js"
          data-site="YOUR_SITE_ID"
          strategy="afterInteractive"
        />
      </body>
    </html>
  );
}
```

Load the script once. Do not import `widget.js` into a component as a module.

## What you can customize

| Way        | Where you set it                                                                              | What it controls                                                                                                          |
| ---------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Inbox      | Website page in the inbox                                                                     | Default accent, position, theme, launcher label, title, greeting, intro and email field for every visitor of that website |
| Options    | `window.webtelSettings`, `data-*` attributes on the script tag, or `Webtel.update()`          | Page-specific overrides of the inbox settings, plus layout, sizes, labels, user, CSS and launcher icon                    |
| CSS        | CSS variables and `::part(...)` rules in your page, or the `css` option and `Webtel.addCss()` | Detailed colors, spacing, typography and individual parts of the widget                                                   |
| JavaScript | `window.Webtel`, the loading queue and events                                                 | Custom buttons, single-page app route changes, signed-in visitors and analytics                                           |

Page options win over inbox settings. When the same option is set more than once, the order is: last `Webtel.update()` call, then `window.webtelSettings`, then `data-*` attributes on the script tag, then the website settings from the inbox, then the built-in defaults.

Invalid options are ignored with one `console.warn`. Nothing is thrown into your page, and unknown option names are ignored.

## Options

| Option          | Type                                                    | Default                                                     | Script attribute      |
| --------------- | ------------------------------------------------------- | ----------------------------------------------------------- | --------------------- |
| `accent`        | `#rrggbb` color                                         | `'#4f46e5'`                                                 | `data-accent`         |
| `position`      | `'right' \| 'left'`                                     | `'right'`                                                   | `data-position`       |
| `theme`         | `'light' \| 'dark' \| 'auto'`                           | `'auto'`                                                    | `data-theme`          |
| `launcherLabel` | string, 0–30 characters; empty shows the icon only      | `'Chat with us'`                                            | `data-launcher-label` |
| `title`         | string, 1–60 characters                                 | `'Support'`                                                 | `data-title`          |
| `greeting`      | string, 1–120 characters                                | `'Hi there. How can we help?'`                              | `data-greeting`       |
| `intro`         | string, 0–300 characters                                | `'Leave us a message and we will get back to you here.'`    | `data-intro`          |
| `email`         | `'hidden' \| 'optional' \| 'required'`                  | `'optional'`                                                | `data-email`          |
| `hideLauncher`  | boolean                                                 | `false`                                                     | `data-hide-launcher`  |
| `autoOpen`      | boolean                                                 | `false`                                                     | `data-auto-open`      |
| `sound`         | boolean                                                 | `true`                                                      | `data-sound`          |
| `zIndex`        | number, 0 or more                                       | `2147483000`                                                | —                     |
| `offset`        | `{ x?: number, y?: number }`, each 0 or more            | `{ x: 20, y: 20 }`                                          | —                     |
| `width`         | number in pixels, greater than 0                        | `380`                                                       | —                     |
| `height`        | number in pixels, greater than 0                        | `600`                                                       | —                     |
| `radius`        | number in pixels, 0 or more                             | `16`                                                        | —                     |
| `fontFamily`    | CSS font stack, 1–200 characters                        | `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` | —                     |
| `css`           | string of CSS                                           | `''`                                                        | —                     |
| `labels`        | partial set of label strings, each up to 500 characters | see Labels below                                            | —                     |
| `user`          | `{ name?: string, email?: string }`                     | none                                                        | —                     |
| `launcherIcon`  | DOM `Node`, or a function returning one                 | built-in chat icon                                          | —                     |

`theme: 'auto'` follows the visitor's light or dark system preference and updates when that preference changes.

The `data-*` attributes above work only for the fields listed. Numbers, objects, `css`, `labels`, `user` and `launcherIcon` must be set with `window.webtelSettings`, the loading queue or `Webtel.update()`.

Boolean attributes are true when the attribute has no value, `true` or `1`, and false with `false` or `0`.

`offset` moves the launcher and panel away from the bottom and side edges. `width`, `height` and `radius` apply to the open panel; the launcher stays 56 px unless you change `--webtel-launcher-size`.

`fontFamily` accepts letters, numbers, spaces, commas, quotes, apostrophes, underscores, hyphens and dots. It must be 1–200 characters.

`user` prefills the name and email fields. When the name is valid and the email fits the `email` setting (`optional` accepts an empty email; `required` needs a valid email; `hidden` ignores the field), the start form is skipped and the chat opens directly. A conversation is still created only when the first message is sent.

`css` adds a stylesheet inside the widget's Shadow DOM after the built-in stylesheet. `Webtel.addCss(text)` appends further stylesheets in call order.

`launcherIcon` must be a DOM `Node` or a function that returns one. HTML strings are rejected with a warning.

### Labels

`labels` accepts a partial object. Unlisted keys keep their defaults. Every visible and screen-reader string can be changed this way.

| Key                  | Default                                           |
| -------------------- | ------------------------------------------------- |
| `launcher`           | `Open support chat`                               |
| `close`              | `Close support chat`                              |
| `unread`             | `unread`                                          |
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

## Recipes

These examples use the same names as the options and API. Place `window.webtelSettings` before the widget script tag.

### Use your own button

Hide the built-in launcher and open the panel from your own button:

```html
<button type="button" id="open-chat">Chat with us</button>
<script>
  window.webtelSettings = { hideLauncher: true };
  document.getElementById('open-chat').addEventListener('click', function () {
    window.Webtel.toggle();
  });
</script>
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

Call `open()`, `close()` or `toggle()` after the widget has loaded. To call it before loading, use the queue described in Loading order and queue.

### Match your brand colors

Set the accent from the inbox, with an option, or with a script attribute:

```html
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID" data-accent="#0f766e"></script>
```

The accent color also chooses a readable text color for the launcher and buttons. For the full palette, use CSS variables:

```html
<style>
  [data-webtel-host] {
    --webtel-accent: #0f766e;
    --webtel-accent-text: #ffffff;
    --webtel-visitor-bg: #0f766e;
    --webtel-visitor-text: #ffffff;
  }
</style>
```

### Dark theme

Force the dark palette with `theme: 'dark'` and override any colors you want to change. Page CSS variables win over option values:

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
  }
</style>
<script>
  window.webtelSettings = { theme: 'dark', accent: '#22d3ee' };
</script>
```

Keep `--webtel-accent-text` readable against your accent when you override both.

### Icon-only launcher

Leave `launcherLabel` empty to show only the icon:

```html
<script>
  window.webtelSettings = { launcherLabel: '' };
</script>
```

Use your own icon with a DOM node or a function returning one. Never pass an HTML string:

```js
window.webtelSettings = {
  launcherLabel: '',
  launcherIcon: function () {
    var image = document.createElement('img');
    image.src = '/logo.svg';
    image.alt = '';
    return image;
  },
};
```

### Put the launcher on the left

Set `position` to `'left'` in the inbox, with the option or with the attribute:

```html
<script>
  window.webtelSettings = { position: 'left' };
</script>
```

### Translate the widget

Override any labels you need. This example translates the main strings to French:

```js
window.webtelSettings = {
  labels: {
    launcher: 'Ouvrir le chat',
    close: 'Fermer le chat',
    statusStart: 'Une vraie conversation commence ici.',
    nameLabel: 'Votre nom',
    namePlaceholder: 'Nom',
    emailLabel: 'E-mail',
    emailOptional: '(facultatif)',
    begin: 'Commencer la conversation',
    messageLabel: 'Votre message',
    messagePlaceholder: 'Écrivez votre message…',
    send: 'Envoyer le message',
    attach: 'Joindre un fichier',
  },
};
```

The full list of keys is in Labels above.

### Identify a signed-in visitor

Prefill the start form with the visitor's details. When the name is valid and the email satisfies the `email` setting, the form is skipped and the visitor goes straight to the chat:

```js
window.Webtel.identify({ name: 'Ada Lovelace', email: 'ada@example.com' });
```

You can also set the user before loading the widget:

```html
<script>
  window.webtelSettings = {
    user: { name: 'Ada Lovelace', email: 'ada@example.com' },
  };
</script>
```

`identify()` does not create a conversation by itself. The session starts when the visitor sends the first message (or when you call `Webtel.sendMessage()`). The name and email are shown to you as given and are not verified, so do not use them to confirm who someone is. On sign-out, call `Webtel.reset()` to forget the visitor's session, form values and draft.

### Hide the widget on some pages

The simplest way is to print the snippet only on pages where chat should appear.

If the widget loads on every page, show and hide it from JavaScript:

```js
// Hide the launcher and close the panel on this page.
window.Webtel.hide();

// Show it again on another route.
window.Webtel.show();
```

`hideLauncher: true` is different: it hides only the built-in launcher and still lets you open the panel with `Webtel.open()`.

### Open the chat from a link

Use any link or button and open the panel from a click handler:

```html
<a href="#chat" id="chat-link">Contact us</a>
<script>
  document.getElementById('chat-link').addEventListener('click', function (event) {
    event.preventDefault();
    window.Webtel.open();
  });
</script>
```

The widget also listens for a document event, which can be useful if you do not want to reference `window.Webtel`:

```js
document.dispatchEvent(new Event('webtel:open'));
```

Both calls need the widget to be loaded already. Use the queue if the link can be clicked before the script arrives.

### Show unread replies on your own button

The built-in launcher shows a badge when a reply arrives while the chat is closed. If you use your own button, listen for `unread`:

```html
<button type="button" id="support">Support <span id="support-count"></span></button>
<script>
  window.webtelSettings = { hideLauncher: true };
  window.Webtel = window.Webtel || { q: [] };
  window.Webtel.q.push(['on', 'unread', function (event) {
    document.getElementById('support-count').textContent = event.count || '';
  }]);
  document.getElementById('support').addEventListener('click', function () {
    window.Webtel.open();
  });
</script>
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

The widget must be loaded to notice replies. If you load it only after a click, visitors see new replies only after that click.

### Turn off or replace the sound

A short sound plays when your reply arrives. Turn it off in the inbox, with `data-sound="false"`, or with the `sound` option. To use your own sound, turn off the built-in one and listen for replies:

```html
<script>
  window.webtelSettings = { sound: false };
  window.Webtel = window.Webtel || { q: [] };
  window.Webtel.q.push(['on', 'message:received', function () {
    new Audio('/reply.mp3').play().catch(function () {});
  }]);
</script>
```

Browsers allow sound only after the visitor has clicked or typed on the page.

### Track events in analytics

This example reports chat activity to Google Analytics. The queue registers the handlers before the widget loads:

```html
<script>
  window.Webtel = window.Webtel || { q: [] };
  window.Webtel.q.push(['on', 'open', function () {
    if (typeof gtag === 'function') gtag('event', 'chat_open');
  }]);
  window.Webtel.q.push(['on', 'session:start', function (event) {
    if (typeof gtag === 'function') gtag('event', 'chat_started', { session_id: event.id });
  }]);
  window.Webtel.q.push(['on', 'message:sent', function (event) {
    if (typeof gtag === 'function') gtag('event', 'chat_message_sent');
  }]);
</script>
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

You can also listen to document events such as `webtel:opened`, `webtel:closed` and `webtel:message:sent` with `document.addEventListener()`. See Events for every event name.

## CSS variables

Set `--webtel-*` custom properties on `[data-webtel-host]` from your page stylesheet. The built-in styles use `var()` fallbacks, so page rules win over widget defaults and over option values:

```css
[data-webtel-host] {
  --webtel-accent: #0f766e;
  --webtel-radius: 20px;
}
```

Colors are listed as light / dark. `auto` follows `prefers-color-scheme`; forced `light` or `dark` themes use the matching column.

### Colors

| Variable                   | Default                                                                  |
| -------------------------- | ------------------------------------------------------------------------ |
| `--webtel-accent`          | `#4f46e5` from `accent`                                                  |
| `--webtel-accent-text`     | `#ffffff` or `#000000`, chosen for contrast against `accent`             |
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
| `--webtel-badge-bg`        | `#dc2626`                                                                |
| `--webtel-badge-text`      | `#ffffff`                                                                |
| `--webtel-shadow`          | `0 12px 60px rgba(23, 36, 55, 0.22)` / `0 12px 60px rgba(0, 0, 0, 0.55)` |
| `--webtel-launcher-shadow` | `0 6px 24px rgba(23, 36, 55, 0.18)` / `0 6px 24px rgba(0, 0, 0, 0.45)`   |

### Sizes, spacing and layout

| Variable                           | Default                    |
| ---------------------------------- | -------------------------- |
| `--webtel-width`                   | `380px` from `width`       |
| `--webtel-height`                  | `600px` from `height`      |
| `--webtel-radius`                  | `16px` from `radius`       |
| `--webtel-z-index`                 | `2147483000` from `zIndex` |
| `--webtel-offset-x`                | `20px` from `offset.x`     |
| `--webtel-offset-y`                | `20px` from `offset.y`     |
| `--webtel-panel-gap`               | `12px`                     |
| `--webtel-border-width`            | `1px`                      |
| `--webtel-target-size`             | `44px`                     |
| `--webtel-icon-size`               | `18px`                     |
| `--webtel-icon-button-size`        | `44px`                     |
| `--webtel-icon-button-radius`      | `12px`                     |
| `--webtel-launcher-size`           | `56px`                     |
| `--webtel-launcher-radius`         | `999px`                    |
| `--webtel-launcher-padding`        | `16px`                     |
| `--webtel-launcher-gap`            | `8px`                      |
| `--webtel-launcher-icon-size`      | `22px`                     |
| `--webtel-gap`                     | `8px`                      |
| `--webtel-header-padding`          | `16px 20px`                |
| `--webtel-body-padding`            | `24px`                     |
| `--webtel-messages-padding`        | `18px`                     |
| `--webtel-compose-padding`         | `12px`                     |
| `--webtel-files-padding`           | `8px 12px`                 |
| `--webtel-error-padding`           | `8px 16px`                 |
| `--webtel-message-gap`             | `12px`                     |
| `--webtel-group-gap`               | `4px`                      |
| `--webtel-message-max-width`       | `85%`                      |
| `--webtel-bubble-radius`           | `14px`                     |
| `--webtel-bubble-group-radius`     | `4px`                      |
| `--webtel-bubble-padding`          | `9px 12px`                 |
| `--webtel-input-height`            | `44px`                     |
| `--webtel-input-radius`            | `10px`                     |
| `--webtel-input-padding`           | `10px 12px`                |
| `--webtel-button-radius`           | `10px`                     |
| `--webtel-button-padding`          | `0 16px`                   |
| `--webtel-attachment-radius`       | `10px`                     |
| `--webtel-attachment-padding`      | `10px`                     |
| `--webtel-attachment-media-radius` | `6px`                      |
| `--webtel-attachment-max-height`   | `240px`                    |
| `--webtel-attachment-audio-width`  | `280px`                    |
| `--webtel-textarea-max-height`     | `120px`                    |
| `--webtel-send-radius`             | `50%`                      |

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
- Launcher: `launcher`, `launcher-icon`, `launcher-label`, `badge`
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

## Your own CSS

There are three ways to style the widget beyond the options:

1. **CSS variables on `[data-webtel-host]`** from your page stylesheet. They override the option values and the built-in palette.
2. **`::part(...)` rules** from your page stylesheet. They reach specific elements listed in Parts without opening the Shadow DOM.
3. **The `css` option or `Webtel.addCss(text)`**. These stylesheets are added inside the widget's Shadow DOM after the built-in one. `css` is applied first; `addCss()` sheets are appended in call order.

```html
<style>
  [data-webtel-host]::part(header) {
    background: #f1f5f9;
  }
</style>
<script>
  window.webtelSettings = {
    css: '.title { letter-spacing: 0.01em; }',
  };
</script>
```

Page CSS cannot reach elements inside the Shadow DOM by class name. Use CSS variables and `::part(...)` from the page, or put your selectors in the `css` option or `Webtel.addCss()`.

## JavaScript API

When the widget script has loaded, `window.Webtel` exposes these members. Action methods called before the widget finishes loading its config are queued and run in order once it is ready.

| Member                      | Description                                                                                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open()`                    | Open the panel; shows the widget first if it was hidden. Emits `open`.                                                                                                                                           |
| `close()`                   | Close the panel. Emits `close`.                                                                                                                                                                                  |
| `toggle()`                  | Toggle the panel open or closed.                                                                                                                                                                                 |
| `isOpen()`                  | `true` while the panel is open.                                                                                                                                                                                  |
| `unreadCount()`             | Number of replies the visitor has not seen.                                                                                                                                                                      |
| `show()`                    | Show the widget host element.                                                                                                                                                                                    |
| `hide()`                    | Close the panel if open and hide the widget host element.                                                                                                                                                        |
| `update(options)`           | Validate and apply options at any time. Nested `offset`, `labels` and `user` merge with current page values. Invalid fields are ignored with a warning. If `autoOpen` is true and the panel is closed, it opens. |
| `identify({ name, email })` | Prefill the start form. A valid name and an email that fits the `email` setting skip the form. The conversation is created when the first message is sent.                                                       |
| `sendMessage(text)`         | Send `text` as the visitor, creating an identified conversation first if needed. Has no attachment.                                                                                                              |
| `addCss(text)`              | Add a stylesheet inside the Shadow DOM after the built-in one.                                                                                                                                                   |
| `reset()`                   | Forget the visitor's session, saved session, draft, form values and media; stop live updates; show the start form.                                                                                               |
| `destroy()`                 | Remove the host, styles, listeners, timers, socket and blob URLs. Later calls do nothing.                                                                                                                        |
| `on(event, handler)`        | Subscribe to an event. Returns an unsubscribe function. Handler errors are caught and logged.                                                                                                                    |
| `off(event, handler)`       | Remove a subscription.                                                                                                                                                                                           |
| `root`                      | The open `ShadowRoot`, or `null` before ready and when the widget is disabled or destroyed.                                                                                                                      |

Passing an invalid event name or a non-function handler logs a warning and does nothing. The visitor session token is never exposed through the API or events.

TypeScript declarations are in `src/widget/types.ts` in the Webtel repository: `WebtelApi`, `WebtelOptions`, `WebtelEvents` and the `Window` globals.

## Events

Payloads are passed to `on()` handlers and as `event.detail` on document `CustomEvent`s.

| Event              | Payload                                            | Document event            |
| ------------------ | -------------------------------------------------- | ------------------------- |
| `ready`            | —                                                  | `webtel:ready`            |
| `open`             | —                                                  | `webtel:opened`           |
| `close`            | —                                                  | `webtel:closed`           |
| `session:start`    | `{ id }`                                           | `webtel:session:start`    |
| `message:sent`     | `{ message }`                                      | `webtel:message:sent`     |
| `message:received` | `{ message }`                                      | `webtel:message:received` |
| `status`           | `{ status }` (`'open' \| 'pending' \| 'resolved'`) | `webtel:status`           |
| `unread`           | `{ count }`                                        | `webtel:unread`           |
| `error`            | `{ message }`                                      | `webtel:error`            |

`message` has this shape: `{ id, role, body, created_at, attachment? }`. `role` is `'visitor'` or `'agent'`. When present, `attachment` is `{ name, mime, size, url }`.

`message:received` fires for new agent replies, also while the panel is closed. It does not fire for replies that were already there when the page loaded; `unread` reports those.

`ready` fires after initialization finishes, even when the website is disabled, so queued callbacks still run.

The document event `webtel:open` is a command that opens the panel. It is separate from the `webtel:opened` event dispatched when the panel opens:

```js
document.dispatchEvent(new Event('webtel:open'));
```

## Loading order and queue

Set `window.webtelSettings` before the widget script tag runs. A plain `<script>` before the async widget script is always safe:

```html
<script>
  window.webtelSettings = { title: 'Help', accent: '#0f766e' };
</script>
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

The widget reads the script tag's `data-*` attributes and `window.webtelSettings` when it starts. Settings assigned after it starts are not seen; use `Webtel.update()` instead.

To queue API calls before the script arrives, create a stub and push `[method, ...args]` entries. They replay in order once the widget is ready:

```html
<script>
  window.Webtel = window.Webtel || { q: [] };
  window.Webtel.q.push(['on', 'ready', function () {
    window.Webtel.open();
  }]);
  window.Webtel.q.push(['identify', { name: 'Ada', email: 'ada@example.com' }]);
</script>
<script async src="https://chat.example.com/widget.js" data-site="YOUR_SITE_ID"></script>
```

Direct `window.Webtel` action calls made after the script has loaded but before the config request has finished are queued the same way. Unknown queued method names warn and are skipped. Loading the script twice on a page does not create a second widget.

## Single-page apps

The widget loads once and stays mounted while your app changes routes. Use the API to update it:

```js
// After sign-in, when your app knows the visitor.
Webtel.identify({ name: user.name, email: user.email });

// After a route or copy change.
Webtel.update({ title: 'Support — ' + pageTitle, theme: 'dark' });

// Show chat only on some routes.
if (route === '/help') Webtel.show();
else Webtel.hide();

// Read new agent replies once per message.
const off = Webtel.on('message:received', function (event) {
  console.log('New reply:', event.message.body);
});

// On sign-out, forget the session, form values and draft.
Webtel.reset();

// On final unmount, remove the widget completely.
Webtel.destroy();
off();
```

`destroy()` cannot be undone on the same page load; the widget stays removed until the page reloads. `reset()` keeps the widget mounted and starts over from the first screen.

## Content Security Policy

If your site sends a Content Security Policy, add these directives without removing the ones you already need. `https://chat.example.com` is the address of your Webtel server.

- `script-src` — allow your Webtel origin so `widget.js` can load.
- `connect-src` — allow your Webtel origin for API requests, and its WebSocket origin (`wss://` for HTTPS, `ws://` for local HTTP) for live updates.
- `img-src` — allow `blob:` for image attachment previews, plus any origin you use for a custom `launcherIcon` image.
- `media-src` — allow `blob:` for video and audio attachment previews.
- `style-src` — allow `'unsafe-inline'` only if you support older browsers without constructable stylesheets. Modern browsers use `adoptedStyleSheets` inside the Shadow DOM; the fallback uses `<style>` elements.

An example of the required additions in a strict policy:

```http
Content-Security-Policy: default-src 'self'; script-src 'self' https://chat.example.com; connect-src 'self' https://chat.example.com wss://chat.example.com; img-src 'self' blob:; media-src 'self' blob:
```

A policy without `'unsafe-inline'` also blocks the inline `<script>` and `<style>` blocks shown in this guide. Move that code into your own `.js` and `.css` files, add a nonce, or use the `data-*` attributes, which need no inline code.

The widget does not use `eval`, data URLs, or external fonts by default. If your own `css` or `addCss()` loads a font or image from another origin, allow that origin in `font-src` or `img-src`.

## Privacy and storage

The widget runs on your website's origin. Its browser storage lives on your domain, not the Webtel domain. It does not use cookies.

`localStorage` keys:

- `webtel-session:<script origin>:<siteId>` stores the current conversation's visitor credentials and read position as `{ id, token, status, read, unread }`. It is removed when the session expires or when `Webtel.reset()` runs.
- `webtel-config:<script origin>:<siteId>` stores the last good website config `{ enabled, widget }`. It is used if the config request fails; built-in defaults are the final fallback. It stays until the browser storage is cleared.

What the widget sends to its Webtel origin:

- On load, `GET /api/widget/<siteId>` to read the website's enabled state and widget settings. No visitor information is included.
- When a visitor starts a conversation, `POST /api/sessions` with `{ siteId, name, email?, pageUrl? }`. `pageUrl` is the page origin and path, without the query string or hash.
- Visitor messages and attachments as `GET` and `POST /api/sessions/<id>/messages` and `POST /api/sessions/<id>/attachments`, authorized with the visitor session token. Attachments are downloaded from `/api/sessions/<id>/attachments/<messageId>` with the same token.
- A WebSocket at `/api/sessions/<id>/live` while the panel is open or the visitor has an unresolved chat, using subprotocols `webtel` and `auth.<base64url(token)>`, with a `ping` every 60 seconds.

The widget itself contacts only your Webtel server. That server forwards visitor messages to Telegram when notifications are set up, and all attached files are stored by Telegram. Resolved conversations are deleted from the server after 90 days without activity by default; files already sent to Telegram stay there. Mention this in your privacy policy. The admin token is never present on the public website, and the visitor session token is never exposed through the API or events.

The widget uses `adoptedStyleSheets` when available and a `<style>` fallback otherwise. It never uses `eval` and never inserts dynamic text as HTML.

## Limits

- Message text is limited to 3000 characters. Empty text is allowed only when a file is attached.
- Each attached file can be up to 10 MB.
- The name field is limited to 80 characters, email to 254 characters, `title` to 60, `greeting` to 120, `intro` to 300, `launcherLabel` to 30 and each label value to 500.
- Visitors with an unresolved chat stay connected while the panel is closed, so a new reply shows a badge and plays a sound. This uses one or two requests per page load. Resolved chats connect only when the visitor opens the panel, so a reply sent after resolving is seen then. If the live connection drops, the widget retries with increasing delays, and checks every 30 seconds while the panel is open and the tab is visible.
- Inbox design changes can take up to an hour to reach returning visitors. The widget config is served with `Cache-Control: public, max-age=3600`, so a browser can reuse an older copy for up to an hour.
- On phones, upright or sideways, the open panel takes the full screen, as it does in any window under 480 px wide. On larger screens it uses the `width`, `height`, `radius` and `offset` settings.

## Troubleshooting

### The widget does not appear

- Check that the website is enabled in the inbox and that `data-site` matches its id.
- If the website was disabled or not created yet when you last opened the page, your browser can remember that for up to an hour. Try a private window.
- Open your browser's Network tab and look for the request to `/widget.js` and `/api/widget/<siteId>`. If `widget.js` does not load, check the script URL and your CSP.
- Make sure the snippet is a normal classic `<script>` tag with `data-site`, not an ES module import or fetched/evaluated code. The widget reads `document.currentScript`, which is empty for modules.
- Load the snippet once per page. After `Webtel.hide()`, the widget stays hidden until `Webtel.show()` or `Webtel.open()`. With `hideLauncher: true`, the built-in button never shows and you open the chat from your own.
- Check the console for `[Webtel]` warnings. Invalid options are ignored, and a missing or empty `data-site` falls back to `default`.

### "This website is not allowed."

This message appears when a visitor tries to start a conversation and the page origin is not allowed for that website id. Add the exact origin under **Allowed addresses** for the website, including the protocol and subdomain, such as `https://example.com` with no path, and save. `https://example.com` and `https://www.example.com` are different addresses, so add both if you use both. Check that `data-site` is the same website's id and that the website is enabled. Then reload your site.

### Changes are not visible

- Inbox design changes can take up to an hour to reach returning visitors because the config is cached. Open the page in a private window to see the new design right away.
- Page options override inbox settings. Check `window.webtelSettings`, `data-*` attributes and any `Webtel.update()` calls. The last `update()` call wins.
- Invalid option values are ignored with a `console.warn`. Check the console for the option name.
- Confirm you edited the same website whose id is in the snippet, and that the website is enabled.

### Styles are not applied

- CSS variables set on `[data-webtel-host]` in your page stylesheet override option values and built-in colors. If a color or size does not change, look for a page variable overriding it.
- Page CSS cannot target elements inside the Shadow DOM by class name. Use CSS variables, `::part(...)`, or put selectors in the `css` option or `Webtel.addCss()`.
- The `css` option runs after the built-in stylesheet; `addCss()` runs in call order after that. Check your CSS syntax in the browser's Styles panel.
- If you changed a label or other option expecting a visual change, check the option name in Options. Unknown names are ignored.
- If your CSP blocks styles, allow `'unsafe-inline'` in `style-src` for the `<style>` fallback, or use a browser that supports `adoptedStyleSheets`.

### CSP errors

Common console messages are `Refused to load the script`, `Refused to connect` and `Refused to apply inline style`. Add the matching directive from Content Security Policy:

- `script-src` needs your Webtel origin.
- `connect-src` needs both the `https://` Webtel origin and the `wss://` (or `ws://`) origin.
- `img-src` and `media-src` need `blob:` for attachment previews.
- `style-src` needs `'unsafe-inline'` only for the `<style>` fallback in older browsers.
- If you use a custom `launcherIcon` image from another origin, add that origin to `img-src`.
