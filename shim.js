// ScriptDeck — shim de APIs GM_* (mundo USER_SCRIPT, antes de cada userscript).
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
  // Almacenamiento GM (chrome.storage.local vía service worker, por script)
  //
  // La página no puede leer ni manipular estos valores. El shim precarga una
  // caché antes de ejecutar el userscript (__SCRIPTDECK_PRELOAD__) para que las
  // variantes síncronas heredadas (GM_getValue/GM_setValue) sigan funcionando.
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
  let storagePort = null;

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

  function connectStoragePort() {
    if (storagePort || !hasStorageGrant) return;
    try {
      if (!chrome.runtime || typeof chrome.runtime.connect !== 'function') return;
      storagePort = chrome.runtime.connect({ name: 'scriptdeck-gm:' + META.id });
      storagePort.onMessage.addListener((msg) => {
        if (msg && msg.type === 'SD_GM_CHANGE') applyRemoteChange(msg);
      });
      storagePort.onDisconnect.addListener(() => {
        storagePort = null;
      });
    } catch (e) {
      reportError('GM storage port', e);
    }
  }

  if (hasStorageGrant) {
    g.__SCRIPTDECK_PRELOAD__ = (async () => {
      try {
        const res = await callSw({ type: 'SD_GM_GET_ALL', scriptId: META.id });
        if (res && res.ok && Array.isArray(res.entries)) {
          for (const pair of res.entries) {
            if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string') {
              cache.set(pair[0], pair[1]);
            }
          }
        } else if (res && res.ok === false) {
          reportError('GM storage preload', res.error || 'error');
        }
      } catch (e) {
        reportError('GM storage preload', e);
      }
      connectStoragePort();
    })();
  } else {
    g.__SCRIPTDECK_PRELOAD__ = Promise.resolve();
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
    callSw({ type: 'SD_GM_SET', scriptId: META.id, origin: ORIGIN_TOKEN, key, value }).then(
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
    callSw({ type: 'SD_GM_DELETE', scriptId: META.id, origin: ORIGIN_TOKEN, key }).then(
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
        const res = await callSw({ type: 'SD_GM_SET', scriptId: META.id, origin: ORIGIN_TOKEN, key, value });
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
        const res = await callSw({ type: 'SD_GM_DELETE', scriptId: META.id, origin: ORIGIN_TOKEN, key });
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
      (res) => finishDownload(id, res && typeof res === 'object' ? res : { ok: false, error: 'no_response' }),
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

  // ---------------------------------------------------------------------------
  // unsafeWindow + GM_info
  // ---------------------------------------------------------------------------
  try {
    if (hasGrant('unsafeWindow')) g.unsafeWindow = window;
  } catch (_) {
    /* noop */
  }

  try {
    const handlerVersion = META.handlerVersion || '0.0.0';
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
