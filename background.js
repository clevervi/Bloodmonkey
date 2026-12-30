// ScriptDeck — service worker: registra los content scripts nativos y da soporte a las APIs GM_*.
importScripts('catalog.js', 'core.js');

const CATALOG = globalThis.SCRIPTDECK_CATALOG || [];
const STORE_KEY = 'enabled';
const ID_PREFIX = 'sd-';

const MATCHERS = new Map(
  CATALOG.map((s) => [s.id, (s.matches || []).map(patternToRegex).filter(Boolean)])
);

const xhrControllers = new Map(); // id -> { controller, scriptId, tabId, frameId }
const downloadWaiters = new Map(); // downloadId (string) -> { id, scriptId, tabId, frameId }
const WAITERS_KEY = 'downloadWaiters';
const MAX_URL_LENGTH = 4096;
const MAX_XHR_CONCURRENCY_PER_FRAME = 24;
const MAX_DOWNLOAD_CONCURRENCY_PER_FRAME = 24;
const MAX_XHR_RESPONSE_CHARS = 20 * 1024 * 1024;
const XHR_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

let waitersReady = null;

function normalizeGrantName(name) {
  return String(name || '').toLowerCase().replace(/[._]/g, '');
}

function hasGrant(script, grant) {
  const wanted = normalizeGrantName(grant);
  return (script.grants || []).some((g) => normalizeGrantName(g) === wanted);
}

function connectPatternsFor(script) {
  const out = [];
  const raw = String(script.rawHeader || '');
  const re = /^\s*\/\/\s*@connect\s+(\S+)/gm;
  let m;
  while ((m = re.exec(raw))) out.push(m[1].toLowerCase());
  return out;
}

const CONNECT_CACHE = new Map();
function getConnects(script) {
  if (!CONNECT_CACHE.has(script.id)) CONNECT_CACHE.set(script.id, connectPatternsFor(script));
  return CONNECT_CACHE.get(script.id);
}

function connectMatches(url, rawPattern) {
  let pattern = String(rawPattern || '').trim().toLowerCase();
  if (!pattern) return false;
  if (pattern === '*') return true;
  if (pattern === 'self') return false;
  pattern = pattern.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  const slash = pattern.indexOf('/');
  if (slash !== -1) pattern = pattern.slice(0, slash);
  let host = pattern;
  let port = '';
  const portMatch = /^(.*):(\d+)$/.exec(pattern);
  if (portMatch) {
    host = portMatch[1];
    port = portMatch[2];
  }
  if (port) {
    const urlPort = url.port || (url.protocol === 'https:' ? '443' : '80');
    if (urlPort !== port) return false;
  }
  const target = url.hostname.toLowerCase();
  if (host.startsWith('*.')) host = host.slice(2);
  else if (host.startsWith('.')) host = host.slice(1);
  return target === host || target.endsWith('.' + host);
}

function parseHttpUrl(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_URL_LENGTH) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
  } catch (_) {
    return null;
  }
}

function isHttpUrlAllowed(script, senderUrl, target) {
  if (!target) return false;
  const page = parseHttpUrl(senderUrl);
  if (page && page.hostname.toLowerCase() === target.hostname.toLowerCase()) return true;
  return getConnects(script).some((pattern) => connectMatches(target, pattern));
}

function isValidId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}

function isExtensionPageSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  if (sender.tab) return false;
  if (typeof sender.url === 'string' && !sender.url.startsWith(chrome.runtime.getURL(''))) return false;
  return true;
}

function resolveScriptSender(msg, sender) {
  if (!sender || sender.id !== chrome.runtime.id) return null;
  if (!sender.tab || sender.tab.id === undefined || sender.tab.id === null) return null;
  if (!msg || typeof msg.scriptId !== 'string') return null;
  const script = CATALOG.find((x) => x.id === msg.scriptId);
  if (!script) return null;
  const pageUrl = sender.url || sender.tab.url || '';
  if (!matchesScript(script, pageUrl)) return null;
  return script;
}

function normalizeXhrMethod(value) {
  const method = String(value || 'GET').toUpperCase();
  return XHR_METHODS.has(method) ? method : null;
}

// ---------------------------------------------------------------------------
// Utilidades de patrones / badge
// ---------------------------------------------------------------------------
function patternToRegex(pattern) {
  if (pattern === '<all_urls>') return /^(https?|file|ftp):\/\//i;
  const m = /^(\*|https?|file|ftp):\/\/([^/]*)(\/.*)$/.exec(pattern);
  if (!m) return null;
  const scheme = m[1];
  const host = m[2];
  const path = m[3];
  const esc = (str) => str.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  const schemeRe = scheme === '*' ? 'https?' : scheme;
  let hostRe;
  if (host === '*') hostRe = '[^/]+';
  else if (host.indexOf('*.') === 0) hostRe = '(?:[^/]+\\.)?' + esc(host.slice(2)).replace(/\*/g, '.*');
  else hostRe = esc(host).replace(/\*/g, '.*');
  const pathRe = path.split('*').map(esc).join('.*');
  return new RegExp('^' + schemeRe + '://' + hostRe + '(?::\\d+)?' + pathRe + '$', 'i');
}

function matchesScript(s, url) {
  if (!url) return false;
  const list = MATCHERS.get(s.id) || [];
  return list.some((re) => re.test(url));
}

async function getEnabled() {
  let stored = {};
  try {
    const data = await chrome.storage.local.get(STORE_KEY);
    stored = (data && data[STORE_KEY]) || {};
  } catch (_) {
    stored = {};
  }
  const out = {};
  for (const s of CATALOG) out[s.id] = stored[s.id] === true;
  return out;
}

async function setEnabled(id, enabled) {
  let stored = {};
  try {
    const data = await chrome.storage.local.get(STORE_KEY);
    stored = (data && data[STORE_KEY]) || {};
  } catch (_) {
    stored = {};
  }
  stored[id] = !!enabled;
  await chrome.storage.local.set({ [STORE_KEY]: stored });
}

async function updateBadge(tabId, url) {
  try {
    const enabled = await getEnabled();
    let count = 0;
    for (const s of CATALOG) {
      if (enabled[s.id] && matchesScript(s, url)) count++;
    }
    await chrome.action.setBadgeText({ tabId, text: count ? String(count) : '' });
    if (count) await chrome.action.setBadgeBackgroundColor({ tabId, color: '#7c3aed' });
    if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' });
  } catch (_) {
    /* pestañas especiales (brave://, chrome://) */
  }
}

async function updateBadgeForActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tabs || !tabs.length) return;
    await updateBadge(tabs[0].id, tabs[0].url || '');
  } catch (_) {
    /* noop */
  }
}

// ---------------------------------------------------------------------------
// Registro de content scripts nativos (document_start)
//
// - Scripts ISOLATED: un solo content script en mundo aislado
//   con [meta, shim.js, script]. Tiene acceso directo a chrome.runtime.
// - Scripts MAIN: dos registros.
//     1) sd-<id>       → ISOLATED: [meta, bridge.js] (puente con chrome.runtime)
//     2) sd-<id>-main  → MAIN:     [meta, shim-main.js, script]
//   Así los scripts que tocan prototypes de la página o unsafeWindow de verdad
//   afectan el contexto de la página, igual que en Tampermonkey.
// ---------------------------------------------------------------------------
function normalizeRunAt(value) {
  // El header de usuarios usa "document-start"/"document-end"/"document-idle";
  // la API chrome.scripting usa "document_start"/"document_end"/"document_idle".
  const v = String(value || 'document_start').replace(/-/g, '_');
  return v === 'document_end' || v === 'document_idle' || v === 'document_start' ? v : 'document_start';
}

// Respaldo JS del planificador (solo si el WASM de Blood no estuviera disponible).
function registrationsFor(s) {
  const allFrames = s.noframes ? false : s.allFrames !== undefined ? !!s.allFrames : true;
  const common = {
    matches: s.matches,
    runAt: normalizeRunAt(s.runAt),
    allFrames,
    persistAcrossSessions: true
  };
  if (s.excludeMatches && s.excludeMatches.length) common.excludeMatches = s.excludeMatches;
  const mainMeta = s.mainMeta || ('main/' + s.id + '.meta.js');

  if (s.world === 'MAIN') {
    return [
      Object.assign({ id: ID_PREFIX + s.id, js: [s.meta, 'bridge.js'], world: 'ISOLATED' }, common),
      Object.assign({ id: ID_PREFIX + s.id + '-main', js: [mainMeta, 'shim-main.js', s.file], world: 'MAIN' }, common)
    ];
  }
  return [Object.assign({ id: ID_PREFIX + s.id, js: [s.meta, 'shim.js', s.file], world: 'ISOLATED' }, common)];
}

function planScript(s, enabled) {
  return {
    id: s.id,
    world: s.world || 'ISOLATED',
    runAt: s.runAt || 'document_start',
    file: s.file,
    meta: s.meta,
    mainMeta: s.mainMeta || ('main/' + s.id + '.meta.js'),
    matches: s.matches || [],
    excludeMatches: s.excludeMatches || [],
    noframes: !!s.noframes,
    allFrames: s.noframes ? false : s.allFrames !== undefined ? !!s.allFrames : true,
    enabled: !!enabled
  };
}

// Plan de registros generado por el núcleo Blood (wasm/core.wasm).
async function planFor(scripts, enabled) {
  try {
    await ScriptDeckCore.ready;
  } catch (_) {
    /* noop */
  }
  if (ScriptDeckCore.available()) {
    const regs = ScriptDeckCore.plan(
      scripts.map((s) => planScript(s, !!(enabled && enabled[s.id]))),
      null
    );
    if (Array.isArray(regs)) return regs;
    console.warn('[ScriptDeck] El núcleo Blood no pudo generar el plan; usando respaldo JS');
  }
  const out = [];
  for (const s of scripts) {
    if (enabled && enabled[s.id]) out.push(...registrationsFor(s));
  }
  return out;
}

async function registerScript(s) {
  const regs = await planFor([s], { [s.id]: true });
  let ok = true;
  for (const reg of regs) {
    try {
      const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [reg.id] });
      if (existing && existing.length) {
        try {
          await chrome.scripting.updateContentScripts([reg]);
        } catch (updateErr) {
          // updateContentScripts no permite cambiar algunas propiedades (p. ej. world):
          // desregistrar y volver a registrar.
          try {
            await chrome.scripting.unregisterContentScripts({ ids: [reg.id] });
          } catch (_) {
            /* noop */
          }
          await chrome.scripting.registerContentScripts([reg]);
        }
      } else {
        await chrome.scripting.registerContentScripts([reg]);
      }
    } catch (e) {
      ok = false;
      console.error('[ScriptDeck] No se pudo registrar', s.id, '(' + reg.id + ')', e);
    }
  }
  if (!ok) {
    // No dejar registros a medias (p. ej. el puente ISOLATED sin el script MAIN).
    for (const reg of regs) {
      try {
        await chrome.scripting.unregisterContentScripts({ ids: [reg.id] });
      } catch (_) {
        /* noop */
      }
    }
  }
  return ok;
}

async function unregisterScript(s) {
  const regs = await planFor([s], { [s.id]: true });
  const ids = regs.map((r) => r.id);
  if (!ids.length) {
    ids.push(ID_PREFIX + s.id);
    if (s.world === 'MAIN') ids.push(ID_PREFIX + s.id + '-main');
  }
  for (const id of ids) {
    try {
      await chrome.scripting.unregisterContentScripts({ ids: [id] });
    } catch (_) {
      /* ya no estaba registrado */
    }
  }
}

let syncInFlight = null;

function syncAll() {
  if (!syncInFlight) {
    syncInFlight = doSyncAll().finally(() => {
      syncInFlight = null;
    });
  }
  return syncInFlight;
}

async function doSyncAll() {
  const enabled = await getEnabled();
  let existing = [];
  try {
    existing = await chrome.scripting.getRegisteredContentScripts();
  } catch (e) {
    console.error('[ScriptDeck] getRegisteredContentScripts', e);
  }
  const existingIds = new Set((existing || []).map((r) => r.id));

  // El plan (qué registros y con qué ficheros) lo calcula el núcleo Blood.
  const desired = await planFor(CATALOG, enabled);
  const wantedIds = new Set(desired.map((r) => r.id));

  for (const reg of desired) {
    if (existingIds.has(reg.id)) {
      try {
        await chrome.scripting.updateContentScripts([reg]);
      } catch (e) {
        console.error('[ScriptDeck] update falló, reintentando registro', reg.id, e);
        try {
          await chrome.scripting.unregisterContentScripts({ ids: [reg.id] });
        } catch (_) {
          /* noop */
        }
        try {
          await chrome.scripting.registerContentScripts([reg]);
        } catch (e2) {
          console.error('[ScriptDeck] No se pudo registrar', reg.id, e2);
        }
      }
    } else {
      try {
        await chrome.scripting.registerContentScripts([reg]);
      } catch (e) {
        console.error('[ScriptDeck] No se pudo registrar', reg.id, e);
      }
    }
  }

  // Limpiar registros huérfanos o de scripts desactivados (mismo prefijo sd-)
  for (const r of existing || []) {
    if (r.id.indexOf(ID_PREFIX) === 0 && !wantedIds.has(r.id)) {
      try {
        await chrome.scripting.unregisterContentScripts({ ids: [r.id] });
      } catch (_) {
        /* noop */
      }
    }
  }

  await updateBadgeForActiveTab();
}

// ---------------------------------------------------------------------------
// GM_xmlhttpRequest (fetch desde el service worker: sin restricciones CORS)
// ---------------------------------------------------------------------------
function countXhrForFrame(tabId, frameId) {
  let count = 0;
  for (const entry of xhrControllers.values()) {
    if (entry.tabId === tabId && entry.frameId === frameId) count++;
  }
  return count;
}

async function handleXhr(msg, controller, targetUrl) {
  let timedOut = false;
  let timer = null;
  const timeout = Number.isFinite(msg.timeout) && msg.timeout > 0 ? Math.min(msg.timeout, 300000) : 0;
  if (timeout > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
  }

  try {
    const method = normalizeXhrMethod(msg.method);
    if (!method) return { ok: false, error: 'invalid_method' };

    const headers = new Headers();
    let headerCount = 0;
    const addHeader = (name, value) => {
      if (headerCount >= 64) return;
      try {
        headers.set(String(name), String(value == null ? '' : value));
        headerCount++;
      } catch (_) {
        /* nombre inválido */
      }
    };
    if (Array.isArray(msg.headers)) {
      for (const h of msg.headers) {
        if (h && h.name != null) addHeader(h.name, h.value);
      }
    } else if (msg.headers && typeof msg.headers === 'object') {
      for (const k of Object.keys(msg.headers)) addHeader(k, msg.headers[k]);
    }

    const init = {
      method,
      headers,
      redirect: 'follow',
      credentials: msg.anonymous ? 'omit' : 'include',
      cache: 'no-store',
      signal: controller.signal
    };
    if (msg.data !== null && msg.data !== undefined && method !== 'GET' && method !== 'HEAD') {
      init.body = msg.data;
    }

    const res = await fetch(targetUrl, init);
    const text = await res.text();
    if (text.length > MAX_XHR_RESPONSE_CHARS) return { ok: false, error: 'response_too_large' };
    let responseHeaders = '';
    res.headers.forEach((value, key) => {
      responseHeaders += key + ': ' + value + '\r\n';
    });

    return {
      ok: true,
      status: res.status,
      statusText: res.statusText || '',
      responseHeaders,
      responseText: text,
      finalUrl: res.url || targetUrl
    };
  } catch (err) {
    if (timedOut) return { ok: false, error: 'timeout' };
    if (controller.signal.aborted) return { ok: false, error: 'abort' };
    return { ok: false, error: String((err && err.message) || err) };
  } finally {
    if (timer) clearTimeout(timer);
    const current = xhrControllers.get(msg.id);
    if (current && current.controller === controller) xhrControllers.delete(msg.id);
  }
}

// ---------------------------------------------------------------------------
// GM_download (vía chrome.downloads)
// ---------------------------------------------------------------------------
function sanitizeFilename(name) {
  if (!name) return null;
  let n = String(name).replace(/^[\\/]+/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (n.length > 240) n = n.slice(0, 240);
  n = n.replace(/^\.+/, '');
  if (!n || n === '.' || n === '..') return null;
  return n;
}

function sendDownloadDone(waiter, payload) {
  try {
    const p = chrome.tabs.sendMessage(
      waiter.tabId,
      Object.assign({ type: 'SD_DOWNLOAD_DONE', id: waiter.id }, payload),
      { frameId: waiter.frameId }
    );
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) {
    /* pestaña cerrada */
  }
}

function ensureWaiters() {
  if (!waitersReady) {
    waitersReady = (async () => {
      try {
        const data = await chrome.storage.session.get(WAITERS_KEY);
        const saved = (data && data[WAITERS_KEY]) || {};
        for (const [key, waiter] of Object.entries(saved)) {
          if (waiter && typeof waiter === 'object') downloadWaiters.set(String(key), waiter);
        }
      } catch (_) {
        /* sesión sin almacenamiento disponible */
      }
    })();
  }
  return waitersReady;
}

let waitersPersistChain = Promise.resolve();
function persistWaiters() {
  waitersPersistChain = waitersPersistChain
    .then(async () => {
      const obj = {};
      for (const [key, waiter] of downloadWaiters) obj[key] = waiter;
      try {
        await chrome.storage.session.set({ [WAITERS_KEY]: obj });
      } catch (_) {
        /* noop */
      }
    })
    .catch(() => {});
  return waitersPersistChain;
}

function countDownloadsForFrame(tabId, frameId) {
  let count = 0;
  for (const waiter of downloadWaiters.values()) {
    if (waiter.tabId === tabId && waiter.frameId === frameId) count++;
  }
  return count;
}

chrome.downloads.onChanged.addListener((delta) => {
  if (!delta || !delta.state || delta.id === undefined || delta.id === null) return;
  (async () => {
    await ensureWaiters();
    const key = String(delta.id);
    const waiter = downloadWaiters.get(key);
    if (!waiter) return;
    if (delta.state.current === 'complete') {
      downloadWaiters.delete(key);
      await persistWaiters();
      sendDownloadDone(waiter, { ok: true, downloadId: delta.id });
    } else if (delta.state.current === 'interrupted') {
      downloadWaiters.delete(key);
      await persistWaiters();
      sendDownloadDone(waiter, { ok: false, error: (delta.error && delta.error.current) || 'interrupted' });
    }
  })();
});

// ---------------------------------------------------------------------------
// Mensajes
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SD_GET_STATE') {
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    (async () => {
      try {
        const enabled = await getEnabled();
        const regs = await chrome.scripting.getRegisteredContentScripts();
        await ScriptDeckCore.ready;
        sendResponse({
          ok: true,
          enabled,
          registered: (regs || []).map((r) => r.id),
          core: {
            available: ScriptDeckCore.available(),
            version: ScriptDeckCore.version(),
            languages: ScriptDeckCore.languages()
          }
        });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_TOGGLE') {
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    (async () => {
      try {
        const s = CATALOG.find((x) => x.id === msg.id);
        if (!s) {
          sendResponse({ ok: false, error: 'script desconocido' });
          return;
        }
        const want = !!msg.enabled;
        const before = (await getEnabled())[s.id];
        await setEnabled(s.id, want);
        let ok = true;
        if (want) {
          ok = await registerScript(s);
          if (!ok) {
            await unregisterScript(s);
            await setEnabled(s.id, before);
          }
        } else {
          await unregisterScript(s);
        }
        await updateBadgeForActiveTab();
        if (!ok) {
          sendResponse({ ok: false, error: 'no se pudo registrar el script', enabled: await getEnabled() });
          return;
        }
        sendResponse({ ok: true, enabled: await getEnabled() });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_SYNC') {
    if (!isExtensionPageSender(sender)) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    (async () => {
      try {
        await syncAll();
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_OPEN_TAB') {
    (async () => {
      const script = resolveScriptSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_openInTab')) {
        return { ok: false, error: 'forbidden' };
      }
      const url = parseHttpUrl(msg.url);
      if (!url) return { ok: false, error: 'invalid_url' };
      try {
        const tab = await chrome.tabs.create({ url: url.href, active: msg.active !== false });
        return { ok: true, tabId: tab.id };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    })().then(sendResponse);
    return true;
  }

  if (msg.type === 'SD_XHR') {
    const script = resolveScriptSender(msg, sender);
    if (!script || !hasGrant(script, 'GM_xmlhttpRequest')) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    if (!isValidId(msg.id)) {
      sendResponse({ ok: false, error: 'invalid_id' });
      return;
    }
    if (xhrControllers.has(msg.id)) {
      sendResponse({ ok: false, error: 'duplicate_id' });
      return;
    }
    const target = parseHttpUrl(msg.url);
    if (!target) {
      sendResponse({ ok: false, error: 'invalid_url' });
      return;
    }
    const senderUrl = sender.url || (sender.tab && sender.tab.url) || '';
    if (!isHttpUrlAllowed(script, senderUrl, target)) {
      sendResponse({ ok: false, error: 'connect_denied' });
      return;
    }
    if (!normalizeXhrMethod(msg.method)) {
      sendResponse({ ok: false, error: 'invalid_method' });
      return;
    }
    if (countXhrForFrame(sender.tab.id, sender.frameId) >= MAX_XHR_CONCURRENCY_PER_FRAME) {
      sendResponse({ ok: false, error: 'too_many_requests' });
      return;
    }
    const controller = new AbortController();
    xhrControllers.set(msg.id, {
      controller,
      scriptId: script.id,
      tabId: sender.tab.id,
      frameId: sender.frameId
    });
    handleXhr(msg, controller, target.href).then(sendResponse);
    return true;
  }

  if (msg.type === 'SD_XHR_ABORT') {
    const script = resolveScriptSender(msg, sender);
    if (!script || !hasGrant(script, 'GM_xmlhttpRequest') || !isValidId(msg.id)) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    const entry = xhrControllers.get(msg.id);
    if (entry && entry.scriptId === script.id && entry.tabId === sender.tab.id && entry.frameId === sender.frameId) {
      entry.controller.abort();
    }
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'SD_DOWNLOAD') {
    (async () => {
      const script = resolveScriptSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_download') || !isValidId(msg.id)) {
        return { ok: false, error: 'forbidden' };
      }
      const url = parseHttpUrl(msg.url);
      if (!url) return { ok: false, error: 'invalid_url' };
      await ensureWaiters();
      if (countDownloadsForFrame(sender.tab.id, sender.frameId) >= MAX_DOWNLOAD_CONCURRENCY_PER_FRAME) {
        return { ok: false, error: 'too_many_downloads' };
      }
      try {
        const options = { url: url.href, saveAs: !!msg.saveAs };
        const fname = sanitizeFilename(msg.name);
        if (fname) options.filename = fname;
        const downloadId = await chrome.downloads.download(options);
        downloadWaiters.set(String(downloadId), {
          id: msg.id,
          scriptId: script.id,
          tabId: sender.tab.id,
          frameId: sender.frameId
        });
        await persistWaiters();
        return { ok: true, downloadId };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    })().then(sendResponse);
    return true;
  }

  if (msg.type === 'SD_DOWNLOAD_ABORT') {
    (async () => {
      const script = resolveScriptSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_download') || !isValidId(msg.id)) {
        return { ok: false, error: 'forbidden' };
      }
      await ensureWaiters();
      for (const [key, waiter] of downloadWaiters) {
        if (
          waiter.id === msg.id &&
          waiter.scriptId === script.id &&
          waiter.tabId === sender.tab.id &&
          waiter.frameId === sender.frameId
        ) {
          downloadWaiters.delete(key);
          await persistWaiters();
          try {
            await chrome.downloads.cancel(Number(key));
          } catch (_) {
            /* ya terminó */
          }
          return { ok: true };
        }
      }
      return { ok: true };
    })().then(sendResponse);
    return true;
  }
});

// ---------------------------------------------------------------------------
// Eventos de navegador
// ---------------------------------------------------------------------------
chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs
    .get(tabId)
    .then((tab) => updateBadge(tabId, tab.url || ''))
    .catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tab && tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
    updateBadge(tabId, changeInfo.url || tab.url || '');
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  for (const [requestId, entry] of xhrControllers) {
    if (entry.tabId === tabId) {
      entry.controller.abort();
      xhrControllers.delete(requestId);
    }
  }
  (async () => {
    await ensureWaiters();
    let changed = false;
    for (const [dlId, waiter] of downloadWaiters) {
      if (waiter.tabId === tabId) {
        downloadWaiters.delete(dlId);
        changed = true;
      }
    }
    if (changed) await persistWaiters();
  })();
});

chrome.runtime.onInstalled.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onInstalled', e));
});

chrome.runtime.onStartup.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onStartup', e));
});

// Al despertar el service worker, re-sincronizar (idempotente).
syncAll().catch((e) => console.error('[ScriptDeck] sync inicial', e));
