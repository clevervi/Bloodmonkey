// ScriptDeck — shim de APIs GM_* (se ejecuta en el mundo aislado, antes de cada userscript).
// Implementa: unsafeWindow, GM_info, GM_getValue, GM_setValue, GM_deleteValue, GM_listValues,
// GM_addValueChangeListener, GM_removeValueChangeListener, GM_addStyle, GM_setClipboard,
// GM_openInTab, GM_download, GM_xmlhttpRequest.
(() => {
  'use strict';

  const META = globalThis.__SCRIPTDECK_META__ || {
    id: 'script',
    name: 'Userscript',
    version: '0.0.0',
    description: '',
    matches: [],
    grants: [],
    runAt: 'document_start'
  };
  const g = globalThis;
  const GRANTS = new Set(
    (Array.isArray(META.grants) ? META.grants : []).map((name) =>
      String(name || '').toLowerCase().replace(/[._]/g, '')
    )
  );

  function hasGrant(name) {
    return GRANTS.has(String(name || '').toLowerCase().replace(/[._]/g, ''));
  }

  function reportError(scope, err) {
    try {
      console.error('[ScriptDeck:' + META.id + '] ' + scope, err);
    } catch (_) {
      /* noop */
    }
  }

  // ---------------------------------------------------------------------------
  // Almacenamiento GM (síncrono, respaldado por localStorage del origen)
  // ---------------------------------------------------------------------------
  const NS = '__scriptdeck_gm__:' + META.id + ':';
  const mem = new Map();
  const listeners = new Map(); // key -> Map<id, fn>
  let nextListenerId = 1;

  const LS_OK = (() => {
    try {
      localStorage.getItem(NS);
      return true;
    } catch (_) {
      return false;
    }
  })();

  function rawGet(key) {
    if (LS_OK) {
      try {
        const raw = localStorage.getItem(NS + key);
        if (raw !== null) return raw;
      } catch (_) {
        /* noop */
      }
    }
    return mem.has(key) ? mem.get(key) : null;
  }

  function rawSet(key, raw) {
    if (raw === null) {
      mem.delete(key);
      if (LS_OK) {
        try {
          localStorage.removeItem(NS + key);
        } catch (_) {
          /* noop */
        }
      }
    } else {
      mem.set(key, raw);
      if (LS_OK) {
        try {
          localStorage.setItem(NS + key, raw);
        } catch (_) {
          /* noop */
        }
      }
    }
  }

  function decode(raw) {
    if (raw === null || raw === undefined) return undefined;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return raw;
    }
  }

  function encode(value) {
    try {
      const s = JSON.stringify(value);
      return s === undefined ? 'null' : s;
    } catch (_) {
      return JSON.stringify(String(value));
    }
  }

  function notifyLocal(key, oldRaw, newRaw) {
    const map = listeners.get(key);
    if (!map) return;
    const oldV = decode(oldRaw);
    const newV = decode(newRaw);
    map.forEach((fn) => {
      try {
        fn(key, oldV, newV, false);
      } catch (e) {
        reportError('GM_addValueChangeListener', e);
      }
    });
  }

  if (hasGrant('GM_getValue')) g.GM_getValue = function (key, defaultValue) {
    const raw = rawGet(String(key));
    return raw === null ? defaultValue : decode(raw);
  };

  if (hasGrant('GM_setValue')) g.GM_setValue = function (key, value) {
    key = String(key);
    const oldRaw = rawGet(key);
    const newRaw = encode(value);
    rawSet(key, newRaw);
    if (oldRaw !== newRaw) notifyLocal(key, oldRaw, newRaw);
    return value;
  };

  if (hasGrant('GM_deleteValue')) g.GM_deleteValue = function (key) {
    key = String(key);
    const oldRaw = rawGet(key);
    if (oldRaw === null) return;
    rawSet(key, null);
    notifyLocal(key, oldRaw, null);
  };

  if (hasGrant('GM_listValues')) g.GM_listValues = function () {
    const out = [];
    if (LS_OK) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf(NS) === 0) out.push(k.slice(NS.length));
        }
      } catch (_) {
        /* noop */
      }
    }
    mem.forEach((_v, k) => {
      if (out.indexOf(k) === -1) out.push(k);
    });
    return out;
  };

  if (hasGrant('GM_addValueChangeListener')) g.GM_addValueChangeListener = function (key, fn) {
    key = String(key);
    const id = nextListenerId++;
    if (!listeners.has(key)) listeners.set(key, new Map());
    listeners.get(key).set(id, fn);
    return id;
  };

  if (hasGrant('GM_removeValueChangeListener')) g.GM_removeValueChangeListener = function (id) {
    for (const map of listeners.values()) {
      if (map.delete(id)) return;
    }
  };

  window.addEventListener('storage', (event) => {
    if (!event.key || event.key.indexOf(NS) !== 0) return;
    const key = event.key.slice(NS.length);
    const map = listeners.get(key);
    if (!map) return;
    const oldV = decode(event.oldValue);
    const newV = decode(event.newValue);
    map.forEach((fn) => {
      try {
        fn(key, oldV, newV, true);
      } catch (e) {
        reportError('GM_addValueChangeListener (remoto)', e);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Utilidades DOM / portapapeles
  // ---------------------------------------------------------------------------
  if (hasGrant('GM_addStyle')) g.GM_addStyle = function (css) {
    const style = document.createElement('style');
    style.textContent = String(css);
    (document.head || document.documentElement).appendChild(style);
    return style;
  };

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      (document.body || document.documentElement).appendChild(ta);
      ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      ta.remove();
      if (!ok) throw new Error('execCommand("copy") devolvió false');
    } catch (e) {
      reportError('GM_setClipboard', e);
    }
  }

  if (hasGrant('GM_setClipboard')) g.GM_setClipboard = function (data) {
    const text = String(data);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
        return;
      }
    } catch (_) {
      /* noop */
    }
    fallbackCopy(text);
  };

  // ---------------------------------------------------------------------------
  // Mensajería con el service worker
  // ---------------------------------------------------------------------------
  const pendingXhr = new Map();
  const pendingDownload = new Map();
  let seq = 0;

  function makeId(prefix) {
    return prefix + ':' + META.id + ':' + Date.now().toString(36) + ':' + ++seq;
  }

  function callSw(message) {
    try {
      const p = chrome.runtime.sendMessage(message);
      return p && typeof p.then === 'function' ? p : Promise.resolve(p);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function send(message) {
    callSw(message).catch((e) => reportError('sendMessage', e));
  }

  function finishDownload(id, msg) {
    const details = pendingDownload.get(id);
    if (!details) return;
    pendingDownload.delete(id);
    try {
      if (msg.ok) {
        if (typeof details.onload === 'function') details.onload({ id: msg.downloadId });
      } else if (typeof details.onerror === 'function') {
        details.onerror({ error: msg.error || 'download_failed' });
      }
    } catch (e) {
      reportError('GM_download callback', e);
    }
  }

  function finishXhr(id, msg) {
    const details = pendingXhr.get(id);
    if (!details) return;
    pendingXhr.delete(id);
    msg = msg && typeof msg === 'object' ? msg : { ok: false, error: 'no_response' };

    if (msg.ok) {
      try {
        const resp = {
          status: msg.status,
          statusText: msg.statusText || '',
          responseHeaders: msg.responseHeaders || '',
          responseText: msg.responseText || '',
          finalUrl: msg.finalUrl || details.url,
          readyState: 4,
          context: details.context
        };
        if (details.responseType === 'json') {
          try {
            resp.response = JSON.parse(resp.responseText);
          } catch (_) {
            resp.response = null;
          }
        } else {
          resp.response = resp.responseText;
        }
        if (typeof details.onload === 'function') details.onload(resp);
        if (typeof details.onreadystatechange === 'function') details.onreadystatechange(resp);
      } catch (e) {
        reportError('GM_xmlhttpRequest onload', e);
      }
    } else if (msg.error === 'timeout') {
      try {
        if (typeof details.ontimeout === 'function') details.ontimeout({});
      } catch (_) {
        /* noop */
      }
    } else if (msg.error !== 'abort') {
      try {
        if (typeof details.onerror === 'function') details.onerror({ error: msg.error || 'network_error', status: 0 });
      } catch (_) {
        /* noop */
      }
    }
  }

  if (hasGrant('GM_openInTab')) g.GM_openInTab = function (url, options) {
    let active = true;
    if (typeof options === 'boolean') active = options;
    else if (options && typeof options === 'object') active = options.active !== false;
    send({ type: 'SD_OPEN_TAB', scriptId: META.id, url: String(url), active });
    return {
      closed: false,
      close() {
        this.closed = true;
      },
      onclose: null
    };
  };

  if (hasGrant('GM_download')) g.GM_download = function (detailsOrUrl, nameOrOptions) {
    let details;
    if (typeof detailsOrUrl === 'string') {
      details = { url: detailsOrUrl, name: typeof nameOrOptions === 'string' ? nameOrOptions : undefined };
    } else {
      details = Object.assign({}, detailsOrUrl || {});
    }
    const id = makeId('dl');
    pendingDownload.set(id, details);
    callSw({
      type: 'SD_DOWNLOAD',
      scriptId: META.id,
      id,
      url: details.url,
      name: details.name || details.file || null,
      saveAs: !!details.saveAs
    }).then(
      (res) => {
        if (res && res.ok) return;
        finishDownload(id, res && typeof res === 'object' ? res : { ok: false, error: 'download_failed' });
      },
      (err) => finishDownload(id, { ok: false, error: String((err && err.message) || err) })
    );
    return {
      abort() {
        if (!pendingDownload.has(id)) return;
        pendingDownload.delete(id);
        send({ type: 'SD_DOWNLOAD_ABORT', scriptId: META.id, id });
      }
    };
  };

  if (hasGrant('GM_xmlhttpRequest')) g.GM_xmlhttpRequest = function (details) {
    details = details || {};
    const id = makeId('xhr');
    pendingXhr.set(id, details);
    const payload = {
      type: 'SD_XHR',
      scriptId: META.id,
      id,
      url: details.url,
      method: (details.method || 'GET').toUpperCase(),
      headers: details.headers || null,
      data: details.data !== undefined ? details.data : details.body !== undefined ? details.body : null,
      timeout: typeof details.timeout === 'number' ? details.timeout : 0,
      responseType: details.responseType || 'text',
      anonymous: !!details.anonymous
    };
    callSw(payload).then(
      (res) => finishXhr(id, res),
      (err) => finishXhr(id, { ok: false, error: String((err && err.message) || err) })
    );
    return {
      abort() {
        if (!pendingXhr.has(id)) return;
        pendingXhr.delete(id);
        send({ type: 'SD_XHR_ABORT', scriptId: META.id, id });
        try {
          if (typeof details.onabort === 'function') details.onabort({});
        } catch (_) {
          /* noop */
        }
      }
    };
  };

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'SD_DOWNLOAD_DONE') finishDownload(msg.id, msg);
  });

  // ---------------------------------------------------------------------------
  // unsafeWindow + GM_info
  // ---------------------------------------------------------------------------
  try {
    if (hasGrant('unsafeWindow')) g.unsafeWindow = window;
  } catch (_) {
    /* noop */
  }

  try {
    const manifest = chrome.runtime.getManifest();
    if (hasGrant('GM_info')) g.GM_info = {
      scriptHandler: 'ScriptDeck',
      scriptHandlerVersion: manifest.version,
      version: manifest.version,
      script: {
        name: META.name,
        namespace: META.namespace || 'scriptdeck',
        version: META.version,
        description: META.description || '',
        matches: META.matches || [],
        grants: META.grants || [],
        runAt: META.runAt || 'document_start',
        noframes: !!META.noframes
      },
      scriptMetaStr: META.rawHeader || ''
    };
  } catch (e) {
    reportError('GM_info', e);
  }
})();
