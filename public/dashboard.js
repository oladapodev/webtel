(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let token = '',
    sessions = [],
    selected = null,
    busy = false,
    epoch = 0,
    signature = '',
    listSignature = '';
  const drafts = new Map(),
    retries = new Map();
  try {
    token = sessionStorage.getItem('webtel-admin') || '';
  } catch {}

  function node(tag, text, className) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (className) n.className = className;
    return n;
  }

  function connected(ok) {
    $('connection').textContent = ok ? 'Connected' : 'Connection interrupted';
    $('connection').classList.toggle('online', ok);
  }

  function authView(ok) {
    $('login').hidden = ok;
    $('workspace').hidden = !ok;
    $('logout').hidden = !ok;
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
        const base = location.origin;
        const expected = '/api/admin/sessions/' + encodeURIComponent(sessionId) +
          '/attachments/' + encodeURIComponent(message.id);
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
                Authorization: 'Bearer ' + token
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
        const endpoint = new URL(attachment.url, location.origin).href;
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
    const res = await fetch('/api/admin/' + path, {
      ...options,
      headers: {
        'Authorization': 'Bearer ' + token,
        ...(options.body instanceof FormData ? {} : {
          'Content-Type': 'application/json'
        })
      },
      signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(
        60000)]) : AbortSignal.timeout(options.body instanceof FormData ? 60000 : 12000)
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        authView(false);
        $('login-error').textContent = 'Your password was not accepted. Please sign in again.';
      }
      let detail;
      try {
        detail = await res.json();
      } catch {}
      const message = typeof detail?.error === 'string' ? detail.error : detail?.error
        ?.message || detail?.message;
      throw new Error(typeof message === 'string' ? message : res.status === 401 || res
        .status === 403 ? 'Sign in with a valid admin password.' :
        `Request failed (${res.status}). Please retry.`);
    }
    return res.json();
  }

  function list() {
    const q = $('search').value.toLowerCase(),
      filter = $('filter').value;
    $('count').textContent = sessions.length;
    const rows = sessions.filter(s => (filter === 'all' || s.status === filter) && [s.name, s
      .email, typeof s.last_message === 'object' ? s.last_message?.body : s.last_message
    ].join(' ').toLowerCase().includes(q));
    // Polling should not replace unchanged buttons or interrupt keyboard navigation.
    const nextListSignature = JSON.stringify([selected, q, filter, rows]);
    if (nextListSignature === listSignature) return;
    listSignature = nextListSignature;
    const container = $('sessions');
    const focusedId = container.contains(document.activeElement) ?
      document.activeElement.dataset.sessionId : null;
    const scrollTop = container.scrollTop;
    const frag = document.createDocumentFragment();
    for (const s of rows) {
      const b = node('button', null, 'session' + (selected === s.id ? ' active' : ''));
      b.dataset.sessionId = String(s.id);
      b.setAttribute('aria-pressed', String(selected === s.id));
      const top = node('div', null, 'session-top');
      top.append(node('strong', s.name || 'Visitor'), node('span', s.status, 'badge ' + (['open',
        'pending', 'resolved'
      ].includes(s.status) ? s.status : '')));
      b.append(top, node('p', typeof s.last_message === 'object' ? s.last_message?.body ||
        'No messages yet' : s.last_message || 'No messages yet'));
      b.onclick = () => selectSession(s.id);
      frag.append(b);
    }
    if (!rows.length) {
      const empty = node('div', null, 'empty');
      empty.append(node('h2', sessions.length ? 'No matches' : 'Your inbox is ready'), node('p',
        sessions.length ? 'Try another search or status filter.' :
        'Install your widget to receive your first conversation.', 'muted'));
      const b = node('button', sessions.length ? 'Clear filters' : 'Install widget');
      b.onclick = () => {
        if (sessions.length) {
          $('search').value = '';
          $('filter').value = 'all';
          list();
        } else $('install').hidden = false;
      };
      empty.append(b);
      frag.append(empty);
    }
    container.replaceChildren(frag);
    if (focusedId) {
      const replacement = Array.from(container.querySelectorAll('[data-session-id]'))
        .find(button => button.dataset.sessionId === focusedId);
      (replacement || $('search')).focus({
        preventScroll: true
      });
    }
    container.scrollTop = scrollTop;
  }

  function metadata(s) {
    $('visitor-name').textContent = s.name || 'Visitor';
    $('visitor-meta').textContent = [s.email, s.site_id && 'Site: ' + s.site_id].filter(Boolean)
      .join(' · ');
    $('visitor-page').textContent = s.page_url || '';
    if (document.activeElement !== $('status')) $('status').value = s.status || 'open';
  }
  async function thread(id, generation = epoch) {
    const data = await api('sessions/' + encodeURIComponent(id) + '/messages');
    if (selected !== id || generation !== epoch) return;
    metadata({
      ...sessions.find(s => s.id === id),
      ...data.session
    });
    const next = JSON.stringify(data.messages);
    if (next === signature) return;
    signature = next;
    const box = $('messages'),
      bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const frag = document.createDocumentFragment();
    for (const m of data.messages) {
      const row = node('div', null, 'message ' + (m.role === 'agent' ? 'agent' : 'visitor'));
      const date = new Date(m.created_at);
      row.append(node('div', m.body, 'bubble'), node('small', (m.role === 'agent' ? 'You' :
        'Visitor') + ' · ' + (isNaN(date) ? '' : date.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      }))));
      if (m.attachment) row.append(attachmentView(m, id));
      frag.append(row);
    }
    if (!data.messages.length) frag.append(node('p', 'No messages yet. Send a welcome below.',
      'muted'));
    box.replaceChildren(frag);
    if (bottom) box.scrollTop = box.scrollHeight;
  }

  function selectSession(id) {
    if (selected !== id) {
      uploadController?.abort();
      clearMedia();
      fileView(id);
    }
    if (selected) drafts.set(selected, $('reply').value);
    selected = id;
    signature = '';
    $('blank').hidden = true;
    $('thread').hidden = false;
    $('reply').value = drafts.get(id) || '';
    $('reply-hint').textContent = 'Replies are sent directly to the visitor.';
    metadata(sessions.find(s => s.id === id));
    $('messages').replaceChildren(node('p', 'Loading conversation…', 'muted'));
    list();
    thread(id).catch(e => {
      $('global-error').textContent = e.message;
    });
  }
  async function refresh() {
    if (busy || !token || $('workspace').hidden) return;
    busy = true;
    const generation = epoch;
    try {
      const data = await api('sessions');
      if (generation !== epoch) return;
      sessions = data.sessions;
      list();
      if (selected) await thread(selected, generation);
      connected(true);
      $('global-error').textContent = '';
    } catch (e) {
      connected(false);
      $('global-error').textContent = e.message;
    } finally {
      busy = false;
    }
  }
  async function config() {
    try {
      const c = await api('config');
      $('config-status').textContent = (c.telegramConfigured ? 'Telegram connected.' :
        'Telegram not configured.') + ' Sites: ' + (c.sites || []).map(s => s.name + ' (' + s
        .id + '): ' + (s.origins || []).join(', ')).join(' · ') + (c.origin ? ' · Server: ' +
        c.origin : '');
    } catch (e) {
      $('config-status').textContent = 'Configuration unavailable. ' + e.message;
    }
  }
  $('login-form').onsubmit = async e => {
    e.preventDefault();
    token = $('password').value;
    const button = e.submitter;
    button.disabled = true;
    try {
      const data = await api('sessions');
      sessions = data.sessions;
      epoch++;
      try {
        sessionStorage.setItem('webtel-admin', token);
      } catch {}
      $('password').value = '';
      $('login-error').textContent = '';
      authView(true);
      connected(true);
      list();
      config();
    } catch (e) {
      $('login-error').textContent = e.message;
      connected(false);
    } finally {
      button.disabled = false;
    }
  };
  $('logout').onclick = () => {
    clearMedia();
    fileDrafts.clear();
    uploadController?.abort();
    fileView(null);
    epoch++;
    token = '';
    try {
      sessionStorage.removeItem('webtel-admin');
    } catch {}
    selected = null;
    sessions = [];
    drafts.clear();
    retries.clear();
    $('reply').value = '';
    $('messages').replaceChildren();
    $('thread').hidden = true;
    $('blank').hidden = false;
    authView(false);
    $('connection').textContent = 'Not connected';
    $('connection').classList.remove('online');
  };
  $('reply').oninput = () => {
    if (selected) drafts.set(selected, $('reply').value);
  };
  const fileDrafts = new Map();
  let uploadController = null;

  function fileView(id = selected) {
    const file = fileDrafts.get(id);
    $('file-chip').hidden = !file;
    $('file-name').textContent = file?.name || '';
    $('reply').required = !file;
    $('reply').placeholder = file ? 'Add a caption (optional)…' : 'Write a helpful reply…';
    $('file').value = '';
  }
  $('attach').onclick = () => $('file').click();
  $('file').onchange = () => {
    const file = $('file').files[0];
    if (file && file.size > 10 * 1024 * 1024) {
      $('reply-hint').textContent = 'Choose a file no larger than 10 MB.';
      $('file').value = '';
      return;
    }
    if (file) fileDrafts.set(selected, file);
    else fileDrafts.delete(selected);
    retries.delete(selected);
    fileView();
  };
  $('file-remove').onclick = () => {
    fileDrafts.delete(selected);
    retries.delete(selected);
    fileView();
  };
  $('reply-form').onsubmit = async e => {
    e.preventDefault();
    const id = selected,
      body = $('reply').value.trim(),
      file = fileDrafts.get(id);
    if (!id || (!body && !file) || $('send').disabled || !$('reply-form').reportValidity())
      return;
    const old = retries.get(id);
    const payload = old?.body === body && old?.file === file ? old : {
      body,
      file,
      clientId: crypto.randomUUID()
    };
    retries.set(id, payload);
    for (const control of ['send', 'attach', 'file', 'file-remove', 'reply']) $(control)
      .disabled = true;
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
      await api('sessions/' + encodeURIComponent(id) + (file ? '/attachments' :
        '/messages'), {
        method: 'POST',
        body: requestBody,
        signal: uploadController.signal
      });
      retries.delete(id);
      fileDrafts.delete(id);
      if (drafts.get(id)?.trim() === body) drafts.delete(id);
      if (selected === id) {
        fileView();
        if ($('reply').value.trim() === body) $('reply').value = '';
        $('reply-hint').textContent = 'Reply sent.';
        await thread(id);
      }
      refresh();
    } catch (e) {
      if (selected === id) $('reply-hint').textContent = e.message +
        ' Press Send reply to retry.';
    } finally {
      uploadController = null;
      for (const control of ['send', 'attach', 'file', 'file-remove', 'reply']) $(control)
        .disabled = false;
    }
  };
  $('status').onchange = async () => {
    const id = selected,
      status = $('status').value;
    $('status').disabled = true;
    try {
      await api('sessions/' + encodeURIComponent(id), {
        method: 'PATCH',
        body: JSON.stringify({
          status
        })
      });
      const s = sessions.find(s => s.id === id);
      if (s) s.status = status;
      list();
    } catch (e) {
      $('global-error').textContent = e.message;
      if (selected === id) $('status').value = sessions.find(s => s.id === id)?.status ||
        'open';
    } finally {
      $('status').disabled = false;
    }
  };
  $('search').oninput = list;
  $('filter').onchange = list;
  $('refresh').onclick = async () => {
    $('refresh').disabled = true;
    try {
      // Explicit refresh also picks up newly configured Telegram secrets and sites.
      await Promise.all([refresh(), config()]);
    } finally {
      $('refresh').disabled = false;
    }
  };
  $('install-toggle').onclick = () => {
    $('install').hidden = !$('install').hidden;
  };
  $('install-close').onclick = () => {
    $('install').hidden = true;
  };
  $('empty-install').onclick = () => {
    $('install').hidden = false;
  };

  function snippet() {
    const site = $('site').value.trim() || 'default';
    const escape = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    $('snippet').textContent = '<script src="' + escape(new URL('widget.js', location.href)
      .href) + '" data-site="' + escape(site) + '" async><\/script>';
  }
  $('site').oninput = snippet;
  snippet();
  $('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('snippet').textContent);
      $('copy-status').textContent = 'Copied!';
    } catch {
      $('copy-status').textContent = 'Copy unavailable. Select and copy the snippet above.';
    }
  };
  $('test-widget').onclick = () => {
    if (document.querySelector('[data-webtel-host]')) {
      document.dispatchEvent(new CustomEvent('webtel:open'));
      return;
    }
    const s = document.createElement('script');
    s.src = new URL('widget.js', location.href).href;
    s.dataset.site = $('site').value.trim() || 'default';
    s.onload = () => document.dispatchEvent(new CustomEvent('webtel:open'));
    s.onerror = () => {
      $('copy-status').textContent = 'Widget could not load. Please retry.';
    };
    document.body.append(s);
  };
  if (token) {
    authView(true);
    refresh();
    config();
  }
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 3000);
})();
