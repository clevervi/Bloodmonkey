// ScriptDeck — shim de APIs GM_* para scripts que corren en MAIN world.
// En MAIN world no existe chrome.runtime, así que las APIs asíncronas
// (GM_xmlhttpRequest, GM_download, GM_openInTab) se delegan en bridge.js (ISOLATED)
// mediante window.postMessage. El almacenamiento GM es síncrono vía localStorage,
// igual que en shim.js, así que ambos mundos comparten el mismo formato de datos.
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
  // Canal con bridge.js (ISOLATED) vía window.postMessage
  // ---------------------------------------------------------------------------
  const CH = 'scriptdeck:' + META.id;
  const outQueue = [];
  const pendingXhr = new Map();
  const pendingDownload = new Map();
  let bridgeReady = false;
  let seq = 0;

  function makeId(prefix) {
    return prefix + ':' + META.id + ':' + Date.now().toString(36) + ':' + ++seq;
  }

  function rawPost(payload) {
    window.postMessage({ __scriptdeck: 'req', ch: CH, payload }, '*');
  }

  function post(payload) {
    if (!bridgeReady) {
      outQueue.push(payload);
      return;
    }
    try {
      rawPost(payload);
    } catch (e) {
      reportError('postMessage', e);
    }
  }

  function failAllPending(error) {
    const xhrs = Array.from(pendingXhr.values());
    pendingXhr.clear();
    for (const details of xhrs) {
      try {
        if (typeof details.onerror === 'function') details.onerror({ error });
      } catch (e) {
        reportError('GM_xmlhttpRequest onerror', e);
      }
    }
    const dls = Array.from(pendingDownload.values());
    pendingDownload.clear();
    for (const details of dls) {
      try {
        if (typeof details.onerror === 'function') details.onerror({ error });
      } catch (e) {
        reportError('GM_download onerror', e);
      }
    }
  }

  function flushQueue() {
    const items = outQueue.splice(0, outQueue.length);
    for (const payload of items) {
      try {
        rawPost(payload);
      } catch (e) {
        reportError('postMessage (flush)', e);
      }
    }
  }

  function handleResult(msg) {
    if (msg.type === 'SD_XHR_RESULT') {
      const details = pendingXhr.get(msg.id);
      if (!details) return;
      pendingXhr.delete(msg.id);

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
        } catch (e) {
          reportError('GM_xmlhttpRequest ontimeout', e);
        }
      } else if (msg.error !== 'abort') {
        try {
          if (typeof details.onerror === 'function') details.onerror({ error: msg.error || 'network_error', status: 0 });
        } catch (e) {
          reportError('GM_xmlhttpRequest onerror', e);
        }
      }
      return;
    }

    if (msg.type === 'SD_DOWNLOAD_DONE') {
      const details = pendingDownload.get(msg.id);
      if (!details) return;
      pendingDownload.delete(msg.id);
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
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__scriptdeck !== 'res' || data.ch !== CH) return;

    if (data.ready) {
      if (!bridgeReady) {
        bridgeReady = true;
        flushQueue();
      }
      return;
    }

    const msg = data.payload;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    handleResult(msg);
  });

  // Saludo inicial: si el puente ya estaba cargado, responde announceReady(); si carga después,
  // su propio announceReady() también nos avisará.
  post({ type: 'SD_HELLO' });

  // Red de seguridad: si el puente no existe (extensión recargada a medias, etc.), no dejar
  // peticiones colgadas para siempre.
  setTimeout(() => {
    if (bridgeReady) return;
    outQueue.length = 0;
    failAllPending('bridge_not_connected');
  }, 8000);

  // ---------------------------------------------------------------------------
  // APIs asíncronas
  // ---------------------------------------------------------------------------
  if (hasGrant('GM_openInTab')) g.GM_openInTab = function (url, options) {
    let active = true;
    if (typeof options === 'boolean') active = options;
    else if (options && typeof options === 'object') active = options.active !== false;
    post({ type: 'SD_OPEN_TAB', url: String(url), active });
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
    post({
      type: 'SD_DOWNLOAD',
      id,
      url: details.url,
      name: details.name || details.file || null,
      saveAs: !!details.saveAs
    });
    return {
      abort() {
        if (!pendingDownload.has(id)) return;
        pendingDownload.delete(id);
        post({ type: 'SD_DOWNLOAD_ABORT', id });
      }
    };
  };

  if (hasGrant('GM_xmlhttpRequest')) g.GM_xmlhttpRequest = function (details) {
    details = details || {};
    const id = makeId('xhr');
    pendingXhr.set(id, details);
    post({
      type: 'SD_XHR',
      id,
      url: details.url,
      method: (details.method || 'GET').toUpperCase(),
      headers: details.headers || null,
      data: details.data !== undefined ? details.data : details.body !== undefined ? details.body : null,
      timeout: typeof details.timeout === 'number' ? details.timeout : 0,
      responseType: details.responseType || 'text',
      anonymous: !!details.anonymous
    });
    return {
      abort() {
        if (!pendingXhr.has(id)) return;
        pendingXhr.delete(id);
        post({ type: 'SD_XHR_ABORT', id });
        try {
          if (typeof details.onabort === 'function') details.onabort({});
        } catch (e) {
          reportError('GM_xmlhttpRequest onabort', e);
        }
      }
    };
  };

  // ---------------------------------------------------------------------------
  // unsafeWindow + GM_info
  // ---------------------------------------------------------------------------
  try {
    if (hasGrant('unsafeWindow')) g.unsafeWindow = window;
  } catch (_) {
    /* noop */
  }

  try {
    const handlerVersion = META.handlerVersion || '1.0.0';
    if (hasGrant('GM_info')) g.GM_info = {
      scriptHandler: 'ScriptDeck',
      scriptHandlerVersion: handlerVersion,
      version: handlerVersion,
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
