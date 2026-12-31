// ScriptDeck — puente (mundo ISOLATED) para los scripts que corren en MAIN world.
// No lo usan los scripts en mundo aislado (esos hablan directo con chrome.runtime vía shim.js).
// Main world no tiene acceso a chrome.*, así que este puente reenvía al service worker
// únicamente las operaciones GM permitidas por los @grant del script, con campos saneados.
(() => {
  'use strict';

  const META = globalThis.__SCRIPTDECK_META__ || { id: 'script', grants: [] };
  const CH = 'scriptdeck:' + META.id;
  const pending = new Set(); // ids de peticiones GM_xhr / GM_download en curso
  const MAX_URL_LENGTH = 4096;
  const MAX_HEADERS = 64;
  const MAX_DATA_LENGTH = 16 * 1024 * 1024;
  const XHR_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

  function normalizeGrantName(name) {
    return String(name || '').toLowerCase().replace(/[._]/g, '');
  }

  const GRANTS = new Set(
    (Array.isArray(META.grants) ? META.grants : []).map(normalizeGrantName)
  );
  const STORAGE_GRANTS = [
    'GM_getValue',
    'GM_setValue',
    'GM_deleteValue',
    'GM_listValues',
    'GM_addValueChangeListener',
    'GM_removeValueChangeListener'
  ];
  const ALLOW = {
    xhr: GRANTS.has(normalizeGrantName('GM_xmlhttpRequest')),
    download: GRANTS.has(normalizeGrantName('GM_download')),
    openInTab: GRANTS.has(normalizeGrantName('GM_openInTab')),
    gmGetAll: STORAGE_GRANTS.some((name) => GRANTS.has(normalizeGrantName(name))),
    gmSet: GRANTS.has(normalizeGrantName('GM_setValue')),
    gmDelete: GRANTS.has(normalizeGrantName('GM_deleteValue'))
  };

  function announceReady() {
    try {
      window.postMessage({ __scriptdeck: 'res', ch: CH, ready: true }, '*');
    } catch (_) {
      /* noop */
    }
  }

  function postResult(payload) {
    try {
      window.postMessage({ __scriptdeck: 'res', ch: CH, payload }, '*');
    } catch (_) {
      /* noop */
    }
  }

  function reportError(scope, err) {
    try {
      console.error('[ScriptDeck:' + META.id + '] ' + scope, err);
    } catch (_) {
      /* noop */
    }
  }

  function forward(msg) {
    try {
      const p = chrome.runtime.sendMessage(msg);
      if (p && typeof p.then === 'function') return p;
      return Promise.resolve(undefined);
    } catch (e) {
      reportError('bridge sendMessage', e);
      return Promise.reject(e);
    }
  }

  function isId(value) {
    return typeof value === 'string' && value.length > 0 && value.length <= 200;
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
      out.push({ name: String(name).slice(0, 256), value: String(value === null || value === undefined ? '' : value).slice(0, 8192) });
    };
    if (Array.isArray(headers)) {
      for (const h of headers) {
        if (h && typeof h === 'object') push(h.name, h.value);
      }
    } else if (headers && typeof headers === 'object') {
      for (const key of Object.keys(headers)) push(key, headers[key]);
    }
    return out.length ? out : null;
  }

  function sanitizeData(data) {
    if (data === null || data === undefined) return null;
    if (typeof data === 'string') {
      return data.length <= MAX_DATA_LENGTH ? data : null;
    }
    if (typeof data === 'number' || typeof data === 'boolean') return String(data);
    try {
      const encoded = JSON.stringify(data);
      return typeof encoded === 'string' && encoded.length <= MAX_DATA_LENGTH ? encoded : null;
    } catch (_) {
      return null;
    }
  }

  function sanitizeXhr(msg) {
    if (!isId(msg.id) || !isHttpUrl(msg.url)) return null;
    const method = String(msg.method || 'GET').toUpperCase();
    if (!XHR_METHODS.has(method)) return null;
    const timeout = Number.isFinite(msg.timeout) && msg.timeout > 0 ? Math.min(msg.timeout, 300000) : 0;
    return {
      id: msg.id,
      url: msg.url,
      method,
      headers: sanitizeHeaders(msg.headers),
      data: sanitizeData(msg.data),
      timeout,
      responseType: typeof msg.responseType === 'string' ? msg.responseType.slice(0, 32) : 'text',
      anonymous: !!msg.anonymous
    };
  }

  function sanitizeDownload(msg) {
    if (!isId(msg.id) || !isHttpUrl(msg.url)) return null;
    return {
      id: msg.id,
      url: msg.url,
      name: typeof msg.name === 'string' ? msg.name.slice(0, 512) : null,
      saveAs: !!msg.saveAs
    };
  }

  function handleXhr(msg) {
    if (!ALLOW.xhr) return;
    const clean = sanitizeXhr(msg);
    if (!clean || pending.has(clean.id)) return;
    pending.add(clean.id);
    forward(Object.assign({ type: 'SD_XHR', scriptId: META.id }, clean)).then(
      (res) => {
        if (!pending.has(clean.id)) return;
        pending.delete(clean.id);
        const payload = res && typeof res === 'object' ? res : { ok: false, error: 'no_response' };
        postResult(Object.assign({ type: 'SD_XHR_RESULT', id: clean.id }, payload));
      },
      (err) => {
        if (!pending.has(clean.id)) return;
        pending.delete(clean.id);
        postResult({
          type: 'SD_XHR_RESULT',
          id: clean.id,
          ok: false,
          error: String((err && err.message) || err)
        });
      }
    );
  }

  function handleDownload(msg) {
    if (!ALLOW.download) return;
    const clean = sanitizeDownload(msg);
    if (!clean || pending.has(clean.id)) return;
    pending.add(clean.id);
    forward(Object.assign({ type: 'SD_DOWNLOAD', scriptId: META.id }, clean)).then(
      (res) => {
        if (res && res.ok) return; // el resultado final llega después vía SD_DOWNLOAD_DONE
        if (!pending.has(clean.id)) return;
        pending.delete(clean.id);
        postResult({
          type: 'SD_DOWNLOAD_DONE',
          id: clean.id,
          ok: false,
          error: (res && res.error) || 'download_failed'
        });
      },
      (err) => {
        if (!pending.has(clean.id)) return;
        pending.delete(clean.id);
        postResult({
          type: 'SD_DOWNLOAD_DONE',
          id: clean.id,
          ok: false,
          error: String((err && err.message) || err)
        });
      }
    );
  }

  function sanitizeStorageValue(value) {
    try {
      const json = JSON.stringify(value);
      if (json === undefined || json.length > 512 * 1024) return { ok: false };
      return { ok: true, value: JSON.parse(json) };
    } catch (_) {
      return { ok: false };
    }
  }

  function replyStorage(id, res) {
    const payload = res && typeof res === 'object' ? res : { ok: false, error: 'no_response' };
    postResult(Object.assign({ type: 'SD_GM_RESULT', id }, payload));
  }

  function handleStorage(msg) {
    if (!isId(msg.id)) return;
    const failed = (error) => postResult({ type: 'SD_GM_RESULT', id: msg.id, ok: false, error });

    if (msg.type === 'SD_GM_GET_ALL') {
      if (!ALLOW.gmGetAll) return failed('forbidden');
      forward({ type: 'SD_GM_GET_ALL', scriptId: META.id }).then(
        (res) => replyStorage(msg.id, res),
        (err) => failed(String((err && err.message) || err))
      );
      return;
    }

    if (msg.type === 'SD_GM_SET') {
      if (!ALLOW.gmSet) return failed('forbidden');
      if (typeof msg.key !== 'string' || !msg.key || msg.key.length > 512) return failed('invalid_key');
      const clean = sanitizeStorageValue(msg.value);
      if (!clean.ok) return failed('invalid_value');
      forward({ type: 'SD_GM_SET', scriptId: META.id, key: msg.key, value: clean.value }).then(
        (res) => replyStorage(msg.id, res),
        (err) => failed(String((err && err.message) || err))
      );
      return;
    }

    if (msg.type === 'SD_GM_DELETE') {
      if (!ALLOW.gmDelete) return failed('forbidden');
      if (typeof msg.key !== 'string' || !msg.key || msg.key.length > 512) return failed('invalid_key');
      forward({ type: 'SD_GM_DELETE', scriptId: META.id, key: msg.key }).then(
        (res) => replyStorage(msg.id, res),
        (err) => failed(String((err && err.message) || err))
      );
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__scriptdeck !== 'req' || data.ch !== CH) return;
    const msg = data.payload;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'SD_HELLO':
        announceReady();
        return;
      case 'SD_XHR':
        handleXhr(msg);
        return;
      case 'SD_XHR_ABORT':
        if (!ALLOW.xhr || !isId(msg.id)) return;
        pending.delete(msg.id);
        forward({ type: 'SD_XHR_ABORT', scriptId: META.id, id: msg.id }).catch(() => {});
        return;
      case 'SD_DOWNLOAD':
        handleDownload(msg);
        return;
      case 'SD_DOWNLOAD_ABORT':
        if (!ALLOW.download || !isId(msg.id)) return;
        pending.delete(msg.id);
        forward({ type: 'SD_DOWNLOAD_ABORT', scriptId: META.id, id: msg.id }).catch(() => {});
        return;
      case 'SD_OPEN_TAB': {
        if (!ALLOW.openInTab || !isHttpUrl(msg.url)) return;
        forward({
          type: 'SD_OPEN_TAB',
          scriptId: META.id,
          url: msg.url,
          active: msg.active !== false
        }).catch(() => {});
        return;
      }
      case 'SD_GM_GET_ALL':
      case 'SD_GM_SET':
      case 'SD_GM_DELETE':
        handleStorage(msg);
        return;
      default:
        // Cualquier otro tipo se ignora: la página no puede reenviar mensajes arbitrarios.
        return;
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type !== 'SD_DOWNLOAD_DONE') return;
    if (!isId(msg.id) || !pending.has(msg.id)) return;
    pending.delete(msg.id);
    postResult(msg);
  });

  // Cambios de almacenamiento GM de otras pestañas/frames → mundo MAIN.
  if (ALLOW.gmGetAll) {
    try {
      const port = chrome.runtime.connect({ name: 'scriptdeck-gm:' + META.id });
      port.onMessage.addListener((msg) => {
        if (msg && msg.type === 'SD_GM_CHANGE') postResult(msg);
      });
    } catch (_) {
      /* sin puerto de cambios */
    }
  }

  // Si el script de main world carga después del puente, su SD_HELLO provoca otro announceReady().
  announceReady();
})();
