// ScriptDeck — shim de APIs GM_* para scripts que corren en MAIN world.
// En MAIN world no existe chrome.runtime, así que las APIs asíncronas
// (GM_xmlhttpRequest, GM_download, GM_openInTab) se delegan en bridge.js (ISOLATED)
// mediante window.postMessage. El almacenamiento GM vive en chrome.storage.local
// (vía puente + service worker) y se precarga antes de ejecutar el userscript.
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
  // Almacenamiento GM (chrome.storage.local vía puente + service worker)
  //
  // El puente consulta al service worker; este shim mantiene una caché local
  // que se precarga antes de ejecutar el userscript (__SCRIPTDECK_PRELOAD__),
  // de modo que las variantes síncronas heredadas sigan funcionando sin usar
  // localStorage de la página.
  // ---------------------------------------------------------------------------
  const STORAGE_GRANTS = [
    'GM_getValue',
    'GM_setValue',
    'GM_deleteValue',
    'GM_listValues',
    'GM_addValueChangeListener',
    'GM_removeValueChangeListener'
  ];
  const hasStorageGrant = STORAGE_GRANTS.some((name) => hasGrant(name));
  const ORIGIN_TOKEN = 'gm-' + Math.random().toString(36).slice(2);
  const cache = new Map();
  const listeners = new Map(); // key -> Map<id, fn>
  let nextListenerId = 1;

  function notifyValue(key, oldValue, newValue, remote) {
    const map = listeners.get(key);
    if (!map) return;
    map.forEach((fn) => {
      try {
        fn(key, oldValue, newValue, remote);
      } catch (e) {
        reportError('GM_addValueChangeListener', e);
      }
    });
  }

  function applyRemoteChange(msg) {
    if (!msg || msg.origin === ORIGIN_TOKEN || typeof msg.key !== 'string') return;
    const key = msg.key;
    const had = cache.has(key);
    const oldValue = typeof msg.oldValue !== 'undefined' ? msg.oldValue : had ? cache.get(key) : undefined;
    if (typeof msg.newValue === 'undefined') cache.delete(key);
    else cache.set(key, msg.newValue);
    notifyValue(key, oldValue, msg.newValue, true);
  }

  function normalizeKey(key) {
    return String(key);
  }

  if (hasGrant('GM_getValue')) g.GM_getValue = function (key, defaultValue) {
    key = normalizeKey(key);
    return cache.has(key) ? cache.get(key) : defaultValue;
  };

  if (hasGrant('GM_setValue')) g.GM_setValue = function (key, value) {
    key = normalizeKey(key);
    const had = cache.has(key);
    const oldValue = had ? cache.get(key) : undefined;
    cache.set(key, value);
    notifyValue(key, oldValue, value, false);
    storageRequest({ type: 'SD_GM_SET', key, value }).then(
      (res) => {
        if (!res || res.ok === false) reportError('GM_setValue', (res && res.error) || 'error');
      },
      (e) => reportError('GM_setValue', e)
    );
    return value;
  };

  if (hasGrant('GM_deleteValue')) g.GM_deleteValue = function (key) {
    key = normalizeKey(key);
    if (!cache.has(key)) return;
    const oldValue = cache.get(key);
    cache.delete(key);
    notifyValue(key, oldValue, undefined, false);
    storageRequest({ type: 'SD_GM_DELETE', key }).then(
      (res) => {
        if (!res || res.ok === false) reportError('GM_deleteValue', (res && res.error) || 'error');
      },
      (e) => reportError('GM_deleteValue', e)
    );
  };

  if (hasGrant('GM_listValues')) g.GM_listValues = function () {
    return Array.from(cache.keys());
  };

  if (hasGrant('GM_addValueChangeListener')) {
    g.GM_addValueChangeListener = function (key, fn) {
      key = normalizeKey(key);
      const id = nextListenerId++;
      if (!listeners.has(key)) listeners.set(key, new Map());
      listeners.get(key).set(id, fn);
      return id;
    };
    const addListener = g.GM_addValueChangeListener;
    g.GM_removeValueChangeListener = function (id) {
      for (const map of listeners.values()) {
        if (map.delete(id)) return;
      }
    };
    const removeListener = g.GM_removeValueChangeListener;
    const gm = g.GM || (g.GM = {});
    gm.addValueChangeListener = addListener;
    gm.removeValueChangeListener = removeListener;
  } else if (hasGrant('GM_removeValueChangeListener')) {
    g.GM_removeValueChangeListener = function (id) {
      for (const map of listeners.values()) {
        if (map.delete(id)) return;
      }
    };
  }

  if (hasGrant('GM_getValue') || hasGrant('GM_setValue') || hasGrant('GM_deleteValue') || hasGrant('GM_listValues')) {
    const gm = g.GM || (g.GM = {});
    if (hasGrant('GM_getValue')) {
      gm.getValue = async function (key, defaultValue) {
        if (g.__SCRIPTDECK_PRELOAD__) await g.__SCRIPTDECK_PRELOAD__;
        key = normalizeKey(key);
        return cache.has(key) ? cache.get(key) : defaultValue;
      };
    }
    if (hasGrant('GM_setValue')) {
      gm.setValue = async function (key, value) {
        key = normalizeKey(key);
        const res = await storageRequest({ type: 'SD_GM_SET', key, value });
        if (!res || res.ok === false) throw new Error((res && res.error) || 'GM_setValue failed');
        const had = cache.has(key);
        const oldValue = had ? cache.get(key) : undefined;
        const stored = typeof res.value !== 'undefined' ? res.value : value;
        cache.set(key, stored);
        notifyValue(key, oldValue, stored, false);
        return stored;
      };
    }
    if (hasGrant('GM_deleteValue')) {
      gm.deleteValue = async function (key) {
        key = normalizeKey(key);
        const res = await storageRequest({ type: 'SD_GM_DELETE', key });
        if (!res || res.ok === false) throw new Error((res && res.error) || 'GM_deleteValue failed');
        if (cache.has(key)) {
          const oldValue = cache.get(key);
          cache.delete(key);
          notifyValue(key, oldValue, undefined, false);
        }
      };
    }
    if (hasGrant('GM_listValues')) {
      gm.listValues = async function () {
        if (g.__SCRIPTDECK_PRELOAD__) await g.__SCRIPTDECK_PRELOAD__;
        return Array.from(cache.keys());
      };
    }
  }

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
  const pendingStorage = new Map();
  let bridgeReady = false;
  let seq = 0;

  function makeId(prefix) {
    return prefix + ':' + META.id + ':' + Date.now().toString(36) + ':' + ++seq;
  }

  function storageRequest(payload) {
    return new Promise((resolve, reject) => {
      const id = makeId('gm');
      pendingStorage.set(id, { resolve, reject });
      post(Object.assign({}, payload, { id, origin: ORIGIN_TOKEN }));
    });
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
    const gms = Array.from(pendingStorage.values());
    pendingStorage.clear();
    for (const pending of gms) pending.reject(new Error(error));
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

    if (msg.type === 'SD_GM_RESULT') {
      const pending = pendingStorage.get(msg.id);
      if (!pending) return;
      pendingStorage.delete(msg.id);
      pending.resolve(msg);
      return;
    }

    if (msg.type === 'SD_GM_CHANGE') {
      applyRemoteChange(msg);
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
    if (!data || data.__scriptdeck !== 'res') return;

    if (data.ready) {
      if (data.ch === CH || data.ch === '*') {
        if (!bridgeReady) {
          bridgeReady = true;
          flushQueue();
        }
      }
      return;
    }
    if (data.ch !== CH) return;

    const msg = data.payload;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    handleResult(msg);
  });

  // Precarga del almacén GM antes de ejecutar el cuerpo del userscript.
  if (hasStorageGrant) {
    g.__SCRIPTDECK_PRELOAD__ = (async () => {
      try {
        const res = await storageRequest({ type: 'SD_GM_GET_ALL' });
        if (res && res.ok && Array.isArray(res.entries)) {
          for (const pair of res.entries) {
            if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string') {
              cache.set(pair[0], pair[1]);
            }
          }
        }
      } catch (e) {
        reportError('GM storage preload', e);
      }
    })();
  } else {
    g.__SCRIPTDECK_PRELOAD__ = Promise.resolve();
  }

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
    if (hasGrant('GM_info')) {
      g.GM_info = {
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
      const gm = g.GM || (g.GM = {});
      gm.info = g.GM_info;
    }
  } catch (e) {
    reportError('GM_info', e);
  }
})();
