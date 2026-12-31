// ScriptDeck — puente genérico (content script en ISOLATED) para los userscripts que
// corren en MAIN world. Los scripts en MAIN no ven chrome.runtime, así que shim-main.js
// les habla por window.postMessage y este puente reenvía al service worker únicamente
// operaciones GM con campos saneados. La autorización real (script instalado, @match,
// @grant y @connect) la hace el service worker contra el almacén de scripts.
//
// El canal es `scriptdeck:<id>`; un único bridge.js fijo sirve para todos los scripts
// dinámicos registrados en MAIN.
(() => {
  'use strict';

  const CHANNEL_PREFIX = 'scriptdeck:';
  const MAX_ID = 200;
  const MAX_URL_LENGTH = 4096;
  const MAX_HEADERS = 64;
  const MAX_DATA_LENGTH = 16 * 1024 * 1024;
  const MAX_STORAGE_VALUE = 512 * 1024;
  const XHR_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
  const pendingDownloads = new Map(); // id -> ch

  function channelOf(value) {
    if (typeof value !== 'string' || value.indexOf(CHANNEL_PREFIX) !== 0) return null;
    if (value.length > CHANNEL_PREFIX.length + 128) return null;
    return value;
  }

  function scriptIdOf(ch) {
    return ch.slice(CHANNEL_PREFIX.length);
  }

  function postResult(ch, payload) {
    try {
      window.postMessage({ __scriptdeck: 'res', ch, payload }, '*');
    } catch (_) {
      /* noop */
    }
  }

  function reportError(scope, err) {
    try {
      console.error('[ScriptDeck bridge] ' + scope, err);
    } catch (_) {
      /* noop */
    }
  }

  function forward(msg) {
    try {
      const p = chrome.runtime.sendMessage(msg);
      return p && typeof p.then === 'function' ? p : Promise.resolve(undefined);
    } catch (e) {
      reportError('sendMessage', e);
      return Promise.reject(e);
    }
  }

  function isId(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID;
  }

  function isHttpUrl(value) {
    if (typeof value !== 'string' || !value || value.length > MAX_URL_LENGTH) return false;
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch (_) {
      return false;
    }
  }

  function sanitizeHeaders(headers) {
    const out = [];
    const push = (name, value) => {
      if (out.length >= MAX_HEADERS || name === null || name === undefined) return;
      out.push({
        name: String(name).slice(0, 256),
        value: String(value === null || value === undefined ? '' : value).slice(0, 8192)
      });
    };
    if (Array.isArray(headers)) {
      for (const h of headers) if (h && typeof h === 'object') push(h.name, h.value);
    } else if (headers && typeof headers === 'object') {
      for (const key of Object.keys(headers)) push(key, headers[key]);
    }
    return out.length ? out : null;
  }

  function sanitizeBody(data) {
    if (data === null || data === undefined) return null;
    if (typeof data === 'string') return data.length <= MAX_DATA_LENGTH ? data : null;
    if (typeof data === 'number' || typeof data === 'boolean') return String(data);
    try {
      const encoded = JSON.stringify(data);
      return typeof encoded === 'string' && encoded.length <= MAX_DATA_LENGTH ? encoded : null;
    } catch (_) {
      return null;
    }
  }

  function sanitizeClipboardValue(value) {
    try {
      const json = JSON.stringify(value);
      if (json === undefined || json.length > MAX_STORAGE_VALUE) return { ok: false };
      return { ok: true, value: JSON.parse(json) };
    } catch (_) {
      return { ok: false };
    }
  }

  function handleXhr(ch, scriptId, msg) {
    if (!isId(msg.id)) return;
    if (!isHttpUrl(msg.url)) {
      postResult(ch, { type: 'SD_XHR_RESULT', id: msg.id, ok: false, error: 'invalid_url' });
      return;
    }
    const method = String(msg.method || 'GET').toUpperCase();
    if (!XHR_METHODS.has(method)) {
      postResult(ch, { type: 'SD_XHR_RESULT', id: msg.id, ok: false, error: 'invalid_method' });
      return;
    }
    const clean = {
      type: 'SD_XHR',
      scriptId,
      id: msg.id,
      url: msg.url,
      method,
      headers: sanitizeHeaders(msg.headers),
      data: sanitizeBody(msg.data),
      timeout: Number.isFinite(msg.timeout) && msg.timeout > 0 ? Math.min(msg.timeout, 300000) : 0,
      responseType: typeof msg.responseType === 'string' ? msg.responseType.slice(0, 32) : 'text',
      anonymous: !!msg.anonymous
    };
    forward(clean).then(
      (res) => {
        const payload = res && typeof res === 'object' ? res : { ok: false, error: 'no_response' };
        postResult(ch, Object.assign({ type: 'SD_XHR_RESULT', id: msg.id }, payload));
      },
      (err) => postResult(ch, { type: 'SD_XHR_RESULT', id: msg.id, ok: false, error: String((err && err.message) || err) })
    );
  }

  function handleDownload(ch, scriptId, msg) {
    if (!isId(msg.id) || !isHttpUrl(msg.url)) {
      if (isId(msg.id)) postResult(ch, { type: 'SD_DOWNLOAD_DONE', id: msg.id, ok: false, error: 'invalid_url' });
      return;
    }
    pendingDownloads.set(msg.id, ch);
    const clean = {
      type: 'SD_DOWNLOAD',
      scriptId,
      id: msg.id,
      url: msg.url,
      name: typeof msg.name === 'string' ? msg.name.slice(0, 512) : null,
      saveAs: !!msg.saveAs
    };
    forward(clean).then(
      (res) => {
        if (res && res.ok) return; // el resultado final llega por SD_DOWNLOAD_DONE
        pendingDownloads.delete(msg.id);
        postResult(ch, {
          type: 'SD_DOWNLOAD_DONE',
          id: msg.id,
          ok: false,
          error: (res && res.error) || 'download_failed'
        });
      },
      (err) => {
        pendingDownloads.delete(msg.id);
        postResult(ch, { type: 'SD_DOWNLOAD_DONE', id: msg.id, ok: false, error: String((err && err.message) || err) });
      }
    );
  }

  function handleStorage(ch, scriptId, msg) {
    if (!isId(msg.id)) return;
    const reply = (res) => {
      const payload = res && typeof res === 'object' ? res : { ok: false, error: 'no_response' };
      postResult(ch, Object.assign({ type: 'SD_GM_RESULT', id: msg.id }, payload));
    };
    const failed = (error) => postResult(ch, { type: 'SD_GM_RESULT', id: msg.id, ok: false, error });
    const origin = typeof msg.origin === 'string' ? msg.origin.slice(0, 128) : '';

    if (msg.type === 'SD_GM_GET_ALL') {
      forward({ type: 'SD_GM_GET_ALL', scriptId, origin }).then(reply, (e) => failed(String((e && e.message) || e)));
      return;
    }
    if (msg.type === 'SD_GM_SET') {
      if (typeof msg.key !== 'string' || !msg.key || msg.key.length > 512) return failed('invalid_key');
      const clean = sanitizeClipboardValue(msg.value);
      if (!clean.ok) return failed('invalid_value');
      forward({ type: 'SD_GM_SET', scriptId, origin, key: msg.key, value: clean.value }).then(
        reply,
        (e) => failed(String((e && e.message) || e))
      );
      return;
    }
    if (msg.type === 'SD_GM_DELETE') {
      if (typeof msg.key !== 'string' || !msg.key || msg.key.length > 512) return failed('invalid_key');
      forward({ type: 'SD_GM_DELETE', scriptId, origin, key: msg.key }).then(reply, (e) => failed(String((e && e.message) || e)));
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__scriptdeck !== 'req') return;
    const ch = channelOf(data.ch);
    if (!ch) return;
    const scriptId = scriptIdOf(ch);
    if (!scriptId || scriptId === 'script') return;
    const msg = data.payload;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'SD_HELLO':
        postResult(ch, { ready: true });
        return;
      case 'SD_XHR':
        handleXhr(ch, scriptId, msg);
        return;
      case 'SD_DOWNLOAD':
        handleDownload(ch, scriptId, msg);
        return;
      case 'SD_GM_GET_ALL':
      case 'SD_GM_SET':
      case 'SD_GM_DELETE':
        handleStorage(ch, scriptId, msg);
        return;
      case 'SD_XHR_ABORT':
      case 'SD_DOWNLOAD_ABORT': {
        if (!isId(msg.id)) return;
        if (msg.type === 'SD_DOWNLOAD_ABORT') pendingDownloads.delete(msg.id);
        forward({ type: msg.type, scriptId, id: msg.id, origin: typeof msg.origin === 'string' ? msg.origin.slice(0, 128) : '' }).catch(() => {});
        return;
      }
      case 'SD_OPEN_TAB': {
        if (!isHttpUrl(msg.url)) return;
        forward({ type: 'SD_OPEN_TAB', scriptId, url: msg.url, active: msg.active !== false }).catch(() => {});
        return;
      }
      default:
        // Cualquier otro tipo (SD_SAVE_SCRIPT, SD_TOGGLE, …) se ignora en el puente.
        return;
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SD_DOWNLOAD_DONE') {
      const ch = pendingDownloads.get(msg.id);
      if (!ch) return;
      pendingDownloads.delete(msg.id);
      postResult(ch, msg);
      return;
    }
    if (msg.type === 'SD_GM_CHANGE' && typeof msg.scriptId === 'string') {
      const ch = CHANNEL_PREFIX + msg.scriptId;
      postResult(ch, {
        type: 'SD_GM_CHANGE',
        key: msg.key,
        oldValue: msg.oldValue,
        newValue: msg.newValue,
        origin: msg.origin || ''
      });
    }
  });

  // Aviso de puente listo para cualquier script MAIN que ya estuviera escuchando.
  try {
    window.postMessage({ __scriptdeck: 'res', ch: '*', ready: true }, '*');
  } catch (_) {
    /* noop */
  }
})();
