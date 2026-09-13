(() => {
  'use strict';
  const script = document.currentScript;
  if (!script || document.querySelector('[data-webtel-host]')) return;
  const origin = new URL(script.src, location.href).origin,
    siteId = script.dataset.site || 'default',
    key = 'webtel-session:' + origin + ':' + siteId;
  const host = document.createElement('div');
  host.dataset.webtelHost = '';
  const root = host.attachShadow({
    mode: 'open'
  });
  root.innerHTML =
    `<style>
:host {
  all: initial;
  position: fixed !important;
  bottom: 20px !important;
  right: 20px !important;
  z-index: 2147483000 !important;
  font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #172437
}

* {
  box-sizing: border-box
}

[hidden] {
  display: none !important
}

button,
input,
textarea {
  font: inherit
}

button {
  cursor: pointer;
  border: 0;
  border-radius: 9px;
  padding: 10px 16px;
  background: #2563eb;
  color: white;
  font-weight: 600
}

button:hover {
  background: #1d4ed8
}

button:disabled {
  opacity: .6;
  cursor: wait
}

button:focus-visible,
input:focus-visible,
textarea:focus-visible {
  outline: 3px solid #93b9ff;
  outline-offset: 2px
}

#launcher {
  float: right;
  box-shadow: 0 5px 22px #17243726;
  border-radius: 28px;
  padding: 14px 20px
}

#panel {
  width: 360px;
  height: 500px;
  max-height: calc(100dvh - 110px);
  background: white;
  border-radius: 16px;
  box-shadow: 0 12px 60px #17243730;
  border: 1px solid #e2e8f0;
  margin-bottom: 14px;
  overflow: hidden;
  display: flex;
  flex-direction: column
}

header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 19px 20px;
  border-bottom: 1px solid #e9edf3
}

h2 {
  font-size: 16px;
  margin: 0;
  font-weight: 700
}

header p {
  margin: 3px 0 0;
  font-size: 11px;
  color: #7a8799
}

#close {
  background: #f3f6fa;
  color: #64748b;
  padding: 5px 10px;
  font-size: 19px
}

#start {
  padding: 24px;
  overflow: auto
}

h3 {
  font-size: 21px;
  letter-spacing: -.5px;
  margin: 0 0 6px
}

p {
  color: #748297;
  font-size: 13px;
  margin: 6px 0 20px
}

label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin: 14px 0 6px
}

input,
textarea {
  display: block;
  width: 100%;
  border: 1px solid #dce3ed;
  border-radius: 8px;
  padding: 10px;
  color: #172437;
  background: white
}

#start button {
  margin-top: 20px;
  width: 100%
}

#chat {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0
}

#messages {
  flex: 1;
  overflow: auto;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 13px
}

.message {
  max-width: 88%;
  align-self: flex-start
}

.visitor {
  align-self: flex-end
}

.body {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: #f1f5f9;
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 13px
}

.visitor .body {
  background: #2563eb;
  color: white
}

small {
  display: block;
  color: #8b97a8;
  font-size: 10px;
  margin-top: 3px
}

.visitor small {
  text-align: right
}

#compose {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 12px;
  border-top: 1px solid #e9edf3
}

textarea {
  resize: none;
  max-height: 100px;
  font-size: 13px
}

#error {
  margin: 0;
  padding: 8px 16px;
  background: #fff5f5;
  color: #ac4141;
  font-size: 12px
}

#retry {
  padding: 3px 7px;
  margin-left: 5px;
  background: #fff;
  color: #ac4141;
  border: 1px solid #e5bcbc
}

footer {
  font-size: 10px;
  text-align: center;
  padding: 7px;
  background: #fafbfd;
  color: #9aa5b5
}

.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0)
}

@media(max-width:420px) {
  :host {
    bottom: 12px !important;
    right: 12px !important
  }

  #panel {
    width: calc(100vw - 24px);
    height: 520px;
    max-height: calc(100dvh - 94px)
  }
}

.attachment {
  display: grid;
  gap: 7px;
  margin-top: 8px;
  padding: 10px;
  border: 1px solid #dce3ed;
  border-radius: 9px;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.attachment img,
.attachment video {
  display: block;
  max-width: 100%;
  max-height: 240px;
  border-radius: 6px;
}

.attachment audio {
  width: 100%;
  max-width: 280px;
}

.attachment a {
  color: #2563eb;
}

.file-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  flex-wrap: wrap;
  font-size: 11px;
  color: #748297;
}

.file-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.file-chip button {
  padding: 3px 7px;
}
</style>
<section id="panel" role="dialog" aria-label="Webtel support" hidden>
<header>
<div>
<h2>Webtel support</h2>
<p id="status" role="status">A real conversation starts here.</p>
</div>
<button id="close" aria-label="Close support chat">×</button>
</header>
<form id="start">
<h3>Hi there. How can we help?</h3>
<p>Leave us a message and our team will be in touch.</p>
<label for="name">Your name</label>
<input id="name" autocomplete="name" required maxlength="80" placeholder="Name">
<label for="email">Email <span>(optional)</span>
</label>
<input id="email" type="email" maxlength="254" autocomplete="email" placeholder="you@example.com">
<button id="begin">Start a conversation →</button>
</form>
<div id="chat" hidden>
<div id="messages" role="log" aria-live="polite" aria-label="Support messages">
</div>
<div class="file-tools">
<input id="file" type="file" hidden>
<button id="attach" type="button">Attach file</button>
<span>Up to 10 MB</span>
<span id="file-chip" class="file-chip" hidden>
<span id="file-name">
</span>
<button id="file-remove" type="button" aria-label="Remove attachment">×</button>
</span>
</div>
<form id="compose">
<label for="body" class="sr">Your message</label>
<textarea id="body" rows="2" maxlength="3000" required placeholder="Write your message…">
</textarea>
<button id="send" aria-label="Send message">↑</button>
</form>
</div>
<div id="error" role="alert" hidden>
<span id="error-text">
</span>
<button id="retry" type="button">Retry</button>
</div>
<footer>Powered by Webtel</footer>
</section>
<button id="launcher" aria-expanded="false" aria-controls="panel" aria-label="Open support chat">↗ &nbsp; Chat with us</button>`;
  (document.body || document.documentElement).append(host);
  const $ = id => root.getElementById(id);
  let session = null,
    open = false,
    timer = null,
    polling = false,
    signature = '',
    retryAction = null,
    pending = null;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved?.id && saved?.token) session = saved;
  } catch {}

  function save() {
    try {
      if (session) localStorage.setItem(key, JSON.stringify(session));
      else localStorage.removeItem(key);
    } catch {}
  }

  function error(message, action) {
    $('error').hidden = !message;
    $('error-text').textContent = message || '';
    retryAction = action;
    $('retry').hidden = !action;
  }
  $('retry').onclick = () => {
    if (retryAction) retryAction();
  };

  function view() {
    $('start').hidden = !!session;
    $('chat').hidden = !session;
    $('status').textContent = session ? 'Conversation · ' + (session.status || 'open') :
      'A real conversation starts here.';
  }

  const mediaCache = new Map();
  let mediaGeneration = 0;

  function clearMedia() {
    mediaGeneration++;
    for (const entry of mediaCache.values()) {
      entry.controller.abort();
      if (entry.url) URL.revokeObjectURL(entry.url);
    }
    mediaCache.clear();
  }

  function attachmentView(message, sessionId) {
    const attachment = message.attachment;
    const box = document.createElement('div');
    box.className = 'attachment';
    const label = document.createElement('span');
    label.textContent = attachment.name || 'Attachment';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry download';
    retry.hidden = true;
    box.append(label, status, retry);
    const generation = mediaGeneration;
    async function load() {
      retry.hidden = true;
      status.hidden = false;
      box.setAttribute('aria-busy', 'true');
      status.textContent = 'Loading attachment…';
      try {
        const base = origin;
        const expected = '/api/sessions/' + encodeURIComponent(sessionId) + '/attachments/' +
          encodeURIComponent(message.id);
        const endpoint = new URL(attachment.url, base);
        if (endpoint.origin !== base || endpoint.pathname !== expected || endpoint.search ||
          endpoint.hash || endpoint.username || endpoint.password) throw new Error(
          'Unsafe attachment URL blocked.');
        let entry = mediaCache.get(endpoint.href);
        if (!entry) {
          const controller = new AbortController();
          entry = {
            controller,
            url: null
          };
          mediaCache.set(endpoint.href, entry);
          entry.promise = (async () => {
            const response = await fetch(endpoint.href, {
              headers: {
                Authorization: 'Bearer ' + session.token
              },
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(
                60000)]),
              redirect: 'error'
            });
            if (!response.ok) throw new Error('Download failed (' + response.status +
              ').');
            const blob = await response.blob();
            if (controller.signal.aborted || generation !== mediaGeneration)
              throw new DOMException('Cancelled', 'AbortError');
            entry.mime = blob.type.split(';')[0].toLowerCase();
            const safeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp',
              'video/mp4', 'video/webm', 'audio/ogg', 'audio/mpeg', 'audio/wav',
              'audio/webm', 'audio/mp4', 'audio/x-m4a'
            ];
            // Unknown types are download-only, never executable blob documents.
            entry.url = URL.createObjectURL(safeTypes.includes(entry.mime) ? blob :
              new Blob([blob], {
                type: 'application/octet-stream'
              }));
            return entry;
          })();
        }
        const ready = await entry.promise;
        if (generation !== mediaGeneration) return;
        status.textContent = '';
        status.hidden = true;
        box.setAttribute('aria-busy', 'false');
        const mime = ready.mime;
        let preview;
        if (['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(mime)) {
          preview = document.createElement('img');
          preview.alt = attachment.name || 'Image attachment';
        } else if (['video/mp4', 'video/webm'].includes(mime)) {
          preview = document.createElement('video');
          preview.controls = true;
          preview.preload = 'metadata';
        } else if (['audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/webm', 'audio/mp4', 'audio/x-m4a'].includes(mime)) {
          preview = document.createElement('audio');
          preview.controls = true;
          preview.preload = 'metadata';
        }
        if (preview) {
          preview.src = ready.url;
          box.append(preview);
        }
        const download = document.createElement('a');
        download.href = ready.url;
        download.download = attachment.name || 'attachment';
        download.textContent = 'Download ' + (attachment.name || 'attachment');
        box.append(download);
      } catch (e) {
        if (generation !== mediaGeneration || e.name === 'AbortError') return;
        status.hidden = false;
        box.setAttribute('aria-busy', 'false');
        status.textContent = e.message;
        retry.hidden = false;
      }
    }
    retry.onclick = () => {
      try {
        const endpoint = new URL(attachment.url, origin).href;
        const old = mediaCache.get(endpoint);
        if (old) {
          old.controller.abort();
          if (old.url) URL.revokeObjectURL(old.url);
        }
        mediaCache.delete(endpoint);
      } catch {}
      load();
    };
    load();
    return box;
  }

  async function api(path, options = {}) {
    const response = await fetch(origin + '/api/' + path, {
      ...options,
      headers: {
        ...(options.body instanceof FormData ? {} : {
          'Content-Type': 'application/json'
        }),
        ...(session ? {
          'Authorization': 'Bearer ' + session.token
        } : {})
      },
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(
        60000)]) : AbortSignal.timeout(options.body instanceof FormData ? 60000 : 12000)
    });
    if (!response.ok) {
      if ((response.status === 401 || response.status === 403 || response.status === 404) &&
        session) {
        clearMedia();
        session = null;
        pending = null;
        signature = "";
        save();
        view();
        throw new Error('Your session expired. Start a new conversation.');
      }
      let detail;
      try {
        detail = await response.json();
      } catch {}
      const message = typeof detail?.error === 'string' ? detail.error : detail?.error
        ?.message || detail?.message;
      throw new Error(typeof message === 'string' ? message : 'Could not connect (' + response
        .status + '). Please try again.');
    }
    return response.json();
  }

  function element(tag, text, className) {
    const n = document.createElement(tag);
    n.textContent = text;
    if (className) n.className = className;
    return n;
  }
  async function poll() {
    if (!open || !session || polling) return;
    polling = true;
    const id = session.id;
    try {
      const data = await api('sessions/' + encodeURIComponent(id) + '/messages');
      if (!open || !session || session.id !== id) return;
      session.status = data.session.status;
      save();
      view();
      const next = JSON.stringify(data.messages);
      if (signature !== next) {
        signature = next;
        const box = $('messages'),
          bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 70;
        const frag = document.createDocumentFragment();
        for (const m of data.messages) {
          const row = element('div', '', 'message ' + (m.role === 'visitor' ? 'visitor' :
            'agent'));
          const d = new Date(m.created_at);
          row.append(element('div', m.body, 'body'), element('small', (m.role === 'visitor' ?
            'You' : 'Support') + ' · ' + (isNaN(d) ? '' : d.toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
          }))));
          if (m.attachment) row.append(attachmentView(m, id));
          frag.append(row);
        }
        if (!data.messages.length) frag.append(element('p',
          'You’re connected. Tell us what’s on your mind.'));
        box.replaceChildren(frag);
        if (bottom) box.scrollTop = box.scrollHeight;
      }
      if (retryAction === poll) error('');
    } catch (e) {
      if (!pending) error(e.message, session ? poll : null);
    } finally {
      polling = false;
    }
  }

  function toggle(value) {
    open = value;
    $('panel').hidden = !open;
    $('launcher').setAttribute('aria-expanded', String(open));
    $('launcher').setAttribute('aria-label', open ? 'Close support chat' : 'Open support chat');
    clearInterval(timer);
    if (open) {
      view();
      poll();
      timer = setInterval(poll, 3000);
      (session ? $('body') : $('name')).focus();
    } else {
      clearMedia();
      uploadController?.abort();
      signature = '';
      $('messages').replaceChildren();
      $('launcher').focus();
    }
  }
  $('launcher').onclick = () => toggle(!open);
  $('close').onclick = () => toggle(false);
  root.addEventListener('keydown', e => {
    if (e.key === 'Escape' && open) toggle(false);
  });
  document.addEventListener('webtel:open', () => toggle(true));
  async function start() {
    if (!$('start').reportValidity()) return;
    const name = $('name').value.trim();
    if (!name) {
      $('name').setCustomValidity('Please enter your name.');
      $('name').reportValidity();
      return;
    }
    $('begin').disabled = true;
    error('');
    try {
      session = await api('sessions', {
        method: 'POST',
        body: JSON.stringify({
          siteId,
          name,
          email: $('email').value.trim(),
          pageUrl: location.origin + location.pathname
        })
      });
      save();
      signature = '';
      view();
      await poll();
      $('body').focus();
    } catch (e) {
      error(e.message, start);
    } finally {
      $('begin').disabled = false;
    }
  }
  $('name').oninput = () => $('name').setCustomValidity('');
  $('start').onsubmit = e => {
    e.preventDefault();
    start();
  };
  let selectedFile = null,
    uploadController = null;

  function fileView() {
    $('file-chip').hidden = !selectedFile;
    $('file-name').textContent = selectedFile?.name || '';
    $('body').required = !selectedFile;
    $('body').placeholder = selectedFile ? 'Add a caption (optional)…' : 'Write your message…';
  }
  $('attach').onclick = () => $('file').click();
  $('file').onchange = () => {
    const file = $('file').files[0];
    if (file && file.size > 10 * 1024 * 1024) {
      error('Choose a file no larger than 10 MB.');
      $('file').value = '';
      return;
    }
    selectedFile = file || null;
    pending = null;
    fileView();
  };
  $('file-remove').onclick = () => {
    selectedFile = null;
    $('file').value = '';
    pending = null;
    fileView();
  };
  async function send() {
    const body = $('body').value.trim(),
      file = selectedFile;
    if ((!body && !file) || !session || $('send').disabled || !$('compose').reportValidity())
      return;
    pending = pending?.body === body && pending?.file === file ? pending : {
      body,
      file,
      clientId: crypto.randomUUID()
    };
    const payload = pending;
    for (const id of ['send', 'attach', 'file', 'file-remove', 'body']) $(id).disabled = true;
    error('');
    uploadController = new AbortController();
    try {
      let requestBody = JSON.stringify({
        body,
        clientId: payload.clientId
      });
      if (file) {
        requestBody = new FormData();
        requestBody.append('file', file);
        requestBody.append('clientId', payload.clientId);
        if (body) requestBody.append('caption', body);
      }
      await api('sessions/' + encodeURIComponent(session.id) + (file ? '/attachments' :
        '/messages'), {
        method: 'POST',
        body: requestBody,
        signal: uploadController.signal
      });
      pending = null;
      selectedFile = null;
      $('file').value = '';
      fileView();
      if ($('body').value.trim() === body) $('body').value = '';
      await poll();
    } catch (e) {
      error(e.message, session ? send : null);
    } finally {
      uploadController = null;
      for (const id of ['send', 'attach', 'file', 'file-remove', 'body']) $(id).disabled =
        false;
    }
  }
  $('compose').onsubmit = e => {
    e.preventDefault();
    send();
  };
  view();
})();
