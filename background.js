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
const GM_STORE_PREFIX = 'gm:';
const MAX_GM_KEY_LENGTH = 512;
const MAX_GM_VALUE_CHARS = 512 * 1024;
const MAX_GM_KEYS = 2000;
const STORAGE_GRANTS = [
  'GM_getValue',
  'GM_setValue',
  'GM_deleteValue',
  'GM_listValues',
  'GM_addValueChangeListener',
  'GM_removeValueChangeListener'
];
const storagePorts = new Set(); // { port, scriptId, tabId, frameId }

let waitersReady = null;

function normalizeGrantName(name) {
  return String(name || '').toLowerCase().replace(/[._]/g, '');
}

function hasGrant(script, grant) {
  const wanted = normalizeGrantName(grant);
  return (script.grants || []).some((g) => normalizeGrantName(g) === wanted);
}

function hasStorageGrant(script) {
  return STORAGE_GRANTS.some((g) => hasGrant(script, g));
}

// El almacén GM vive en chrome.storage.local por script, como lista de pares
// [clave, valor] para no depender de prototipos de Object ni permitir
// contaminación con claves como "__proto__". La página no puede leerlo.
async function readGmStore(scriptId) {
  const key = GM_STORE_PREFIX + scriptId;
  let saved = null;
  try {
    const data = await chrome.storage.local.get(key);
    saved = data && data[key];
  } catch (_) {
    saved = null;
  }
  const out = new Map();
  if (Array.isArray(saved)) {
    for (const pair of saved) {
      if (Array.isArray(pair) && pair.length === 2 && typeof pair[0] === 'string') {
        out.set(pair[0], pair[1]);
      }
    }
  }
  return out;
}

async function writeGmStore(scriptId, map) {
  const key = GM_STORE_PREFIX + scriptId;
  await chrome.storage.local.set({ [key]: Array.from(map.entries()) });
}

function cloneGmValue(value) {
  try {
    const json = JSON.stringify(value);
    if (json === undefined) return { ok: false, error: 'invalid_value' };
    if (json.length > MAX_GM_VALUE_CHARS) return { ok: false, error: 'value_too_large' };
    return { ok: true, value: JSON.parse(json) };
  } catch (_) {
    return { ok: false, error: 'invalid_value' };
  }
}

function broadcastStorageChange(scriptId, change, sender) {
  const originTab = sender && sender.tab ? sender.tab.id : undefined;
  const originFrame = sender ? sender.frameId : undefined;
  for (const entry of storagePorts) {
    if (entry.scriptId !== scriptId) continue;
    if (entry.tabId === originTab && entry.frameId === originFrame) continue;
    try {
      entry.port.postMessage(Object.assign({ type: 'SD_GM_CHANGE' }, change));
    } catch (_) {
      storagePorts.delete(entry);
    }
  }
}

function trackStoragePort(port, sender, scriptId) {
  if (!port || !sender || sender.id !== chrome.runtime.id) return;
  if (!sender.tab || sender.tab.id === undefined || sender.tab.id === null) return;
  const script = CATALOG.find((x) => x.id === scriptId);
  if (!script || !hasStorageGrant(script)) return;
  const pageUrl = sender.url || sender.tab.url || '';
  if (!matchesScript(script, pageUrl)) return;
  const entry = { port, scriptId, tabId: sender.tab.id, frameId: sender.frameId };
  storagePorts.add(entry);
  port.onDisconnect.addListener(() => {
    storagePorts.delete(entry);
  });
}

function handleStorageConnect(port, sender) {
  const name = (port && typeof port.name === 'string') ? port.name : '';
  if (name.indexOf('scriptdeck-gm:') !== 0) return;
  trackStoragePort(port, sender, name.slice('scriptdeck-gm:'.length));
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
// Registro con chrome.userScripts (código de usuario fuera del paquete)
//
// - Scripts ISOLATED → mundo USER_SCRIPT: un user script con
//   [meta, shim.js, script] como código. Mensajería vía runtime.sendMessage
//   (requiere configureWorld({ messaging: true })).
// - Scripts MAIN → dos registros:
//     1) sd-<id>-main   → user script en MAIN con [meta, shim-main.js, script].
//     2) sd-<id>-bridge → content script interno (chrome.scripting, ISOLATED)
//        con [meta, bridge.js] para hablar con el service worker.
// ---------------------------------------------------------------------------
const assetCache = new Map();

function normalizeRunAt(value) {
  // El header de usuarios usa "document-start"/"document-end"/"document-idle";
  // la API usa "document_start"/"document_end"/"document_idle".
  const v = String(value || 'document_start').replace(/-/g, '_');
  return v === 'document_end' || v === 'document_idle' || v === 'document_start' ? v : 'document_start';
}

function allFramesFor(s) {
  return s.noframes ? false : s.allFrames !== undefined ? !!s.allFrames : true;
}

function hasUserScriptsApi() {
  return typeof chrome !== 'undefined' && !!chrome.userScripts && typeof chrome.userScripts.register === 'function';
}

async function userScriptsAvailable() {
  if (!hasUserScriptsApi()) return false;
  try {
    await chrome.userScripts.getScripts();
    return true;
  } catch (_) {
    return false;
  }
}

function userScriptsSetupHint() {
  let major = 0;
  try {
    const m = /(?:Chrome|Chromium)\/(\d+)/.exec(navigator.userAgent || '');
    major = m ? Number(m[1]) : 0;
  } catch (_) {
    major = 0;
  }
  if (major >= 138) {
    return 'Activa "Permitir scripts de usuario" en los detalles de ScriptDeck (chrome://extensions) y recarga la extensión.';
  }
  return 'Activa el Modo desarrollador en chrome://extensions y recarga la extensión.';
}

function userScriptIdFor(s) {
  return s.world === 'MAIN' ? ID_PREFIX + s.id + '-main' : ID_PREFIX + s.id;
}

function bridgeIdFor(s) {
  return ID_PREFIX + s.id + '-bridge';
}

async function readAsset(relPath) {
  if (assetCache.has(relPath)) return assetCache.get(relPath);
  const res = await fetch(chrome.runtime.getURL(relPath));
  if (!res || !res.ok) throw new Error('no se pudo leer ' + relPath);
  const text = await res.text();
  assetCache.set(relPath, text);
  return text;
}

function joinCode(parts) {
  return parts.join('\n;\n');
}

// Los scripts con almacenamiento GM síncrono se ejecutan tras precargar el
// almacén desde el service worker. Así GM_getValue/GM_setValue siguen siendo
// síncronos sin usar localStorage de la página.
function wrapUserBody(body, needsPreload) {
  if (!needsPreload) return body;
  const m = /^\s*(['"])use strict\1\s*;?/.exec(body);
  const directive = m ? m[0].trim() : '';
  const rest = m ? body.slice(m[0].length) : body;
  return (
    '(async () => {\n' +
    (directive ? directive + '\n' : '') +
    'await globalThis.__SCRIPTDECK_PRELOAD__;\n' +
    rest +
    '\n})();'
  );
}

async function userScriptEntryFor(s) {
  const id = userScriptIdFor(s);
  const entry = {
    id,
    matches: s.matches || [],
    runAt: normalizeRunAt(s.runAt),
    allFrames: allFramesFor(s)
  };
  if (s.excludeMatches && s.excludeMatches.length) entry.excludeMatches = s.excludeMatches;

  const needsPreload = hasStorageGrant(s);
  if (s.world === 'MAIN') {
    const [meta, shim, body] = await Promise.all([
      readAsset(s.mainMeta || s.meta),
      readAsset('shim-main.js'),
      readAsset(s.file)
    ]);
    entry.world = 'MAIN';
    entry.js = [{ code: joinCode([meta, shim, wrapUserBody(body, needsPreload)]) }];
    return entry;
  }

  const [meta, shim, body] = await Promise.all([
    readAsset(s.meta),
    readAsset('shim.js'),
    readAsset(s.file)
  ]);
  entry.world = 'USER_SCRIPT';
  entry.js = [{ code: joinCode([meta, shim, wrapUserBody(body, needsPreload)]) }];
  return entry;
}

function bridgeEntryFor(s) {
  const reg = {
    id: bridgeIdFor(s),
    js: [s.meta, 'bridge.js'],
    matches: s.matches || [],
    runAt: normalizeRunAt(s.runAt),
    allFrames: allFramesFor(s),
    world: 'ISOLATED',
    persistAcrossSessions: true
  };
  if (s.excludeMatches && s.excludeMatches.length) reg.excludeMatches = s.excludeMatches;
  return reg;
}

async function upsertUserScript(entry) {
  try {
    const existing = await chrome.userScripts.getScripts({ ids: [entry.id] });
    if (existing && existing.length) {
      try {
        await chrome.userScripts.update([entry]);
      } catch (_) {
        try {
          await chrome.userScripts.unregister({ ids: [entry.id] });
        } catch (_) {
          /* noop */
        }
        await chrome.userScripts.register([entry]);
      }
    } else {
      await chrome.userScripts.register([entry]);
    }
    return true;
  } catch (e) {
    console.error('[ScriptDeck] No se pudo registrar user script', entry.id, e);
    try {
      await chrome.userScripts.unregister({ ids: [entry.id] });
    } catch (_) {
      /* noop */
    }
    return false;
  }
}

async function upsertContentScript(reg) {
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [reg.id] });
    if (existing && existing.length) {
      try {
        await chrome.scripting.updateContentScripts([reg]);
      } catch (_) {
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
    return true;
  } catch (e) {
    console.error('[ScriptDeck] No se pudo registrar content script interno', reg.id, e);
    try {
      await chrome.scripting.unregisterContentScripts({ ids: [reg.id] });
    } catch (_) {
      /* noop */
    }
    return false;
  }
}

async function registerScript(s) {
  if (!(await userScriptsAvailable())) return false;
  let entry;
  try {
    entry = await userScriptEntryFor(s);
  } catch (e) {
    console.error('[ScriptDeck] No se pudo preparar el script', s.id, e);
    return false;
  }
  const ok = await upsertUserScript(entry);
  if (!ok) return false;
  if (s.world === 'MAIN') {
    const bridgeOk = await upsertContentScript(bridgeEntryFor(s));
    if (!bridgeOk) {
      try {
        await chrome.userScripts.unregister({ ids: [entry.id] });
      } catch (_) {
        /* noop */
      }
      return false;
    }
  }
  return true;
}

async function unregisterScript(s) {
  try {
    await chrome.userScripts.unregister({ ids: [userScriptIdFor(s)] });
  } catch (_) {
    /* no estaba registrado o API no disponible */
  }
  if (s.world === 'MAIN') {
    try {
      await chrome.scripting.unregisterContentScripts({ ids: [bridgeIdFor(s)] });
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
  const available = await userScriptsAvailable();
  if (!available) {
    const hint = userScriptsSetupHint();
    console.warn('[ScriptDeck] chrome.userScripts no disponible. ' + hint);
    // Limpiar puentes/registros de versiones anteriores para que ningún
    // userscript viejo siga ejecutándose mientras la API está deshabilitada.
    try {
      const oldContent = await chrome.scripting.getRegisteredContentScripts();
      for (const r of oldContent || []) {
        if (r.id.indexOf(ID_PREFIX) === 0) {
          try {
            await chrome.scripting.unregisterContentScripts({ ids: [r.id] });
          } catch (_) {
            /* noop */
          }
        }
      }
    } catch (_) {
      /* noop */
    }
    await updateBadgeForActiveTab();
    return { ok: false, error: 'user_scripts_unavailable', hint };
  }

  try {
    await chrome.userScripts.configureWorld({ messaging: true });
  } catch (e) {
    console.error('[ScriptDeck] configureWorld', e);
  }

  let existingUser = [];
  try {
    existingUser = await chrome.userScripts.getScripts();
  } catch (e) {
    console.error('[ScriptDeck] getScripts', e);
    return { ok: false, error: 'user_scripts_unavailable', hint: userScriptsSetupHint() };
  }
  const existingUserIds = new Set((existingUser || []).map((r) => r.id));

  const desired = [];
  const wantedUserIds = new Set();
  for (const s of CATALOG) {
    if (!enabled[s.id]) continue;
    try {
      const entry = await userScriptEntryFor(s);
      desired.push(entry);
      wantedUserIds.add(entry.id);
    } catch (e) {
      console.error('[ScriptDeck] No se pudo preparar el script', s.id, e);
    }
  }

  for (const entry of desired) {
    if (existingUserIds.has(entry.id)) {
      try {
        await chrome.userScripts.update([entry]);
      } catch (e) {
        console.error('[ScriptDeck] update falló, reintentando registro', entry.id, e);
        try {
          await chrome.userScripts.unregister({ ids: [entry.id] });
        } catch (_) {
          /* noop */
        }
        try {
          await chrome.userScripts.register([entry]);
        } catch (e2) {
          console.error('[ScriptDeck] No se pudo registrar', entry.id, e2);
        }
      }
    } else if (!(await upsertUserScript(entry))) {
      console.error('[ScriptDeck] No se pudo registrar', entry.id);
    }
  }

  // Limpiar user scripts huérfanos o de scripts desactivados (prefijo sd-)
  for (const r of existingUser || []) {
    if (r.id.indexOf(ID_PREFIX) === 0 && !wantedUserIds.has(r.id)) {
      try {
        await chrome.userScripts.unregister({ ids: [r.id] });
      } catch (_) {
        /* noop */
      }
    }
  }

  // Puentes ISOLATED para scripts MAIN (content scripts internos del paquete)
  let existingContent = [];
  try {
    existingContent = await chrome.scripting.getRegisteredContentScripts();
  } catch (e) {
    console.error('[ScriptDeck] getRegisteredContentScripts', e);
  }
  const existingContentIds = new Set((existingContent || []).map((r) => r.id));
  const desiredBridges = CATALOG.filter((s) => enabled[s.id] && s.world === 'MAIN').map(bridgeEntryFor);
  const wantedBridgeIds = new Set(desiredBridges.map((r) => r.id));

  for (const reg of desiredBridges) {
    if (existingContentIds.has(reg.id)) {
      try {
        await chrome.scripting.updateContentScripts([reg]);
      } catch (e) {
        console.error('[ScriptDeck] update del puente falló, reintentando registro', reg.id, e);
        try {
          await chrome.scripting.unregisterContentScripts({ ids: [reg.id] });
        } catch (_) {
          /* noop */
        }
        try {
          await chrome.scripting.registerContentScripts([reg]);
        } catch (e2) {
          console.error('[ScriptDeck] No se pudo registrar el puente', reg.id, e2);
        }
      }
    } else if (!(await upsertContentScript(reg))) {
      console.error('[ScriptDeck] No se pudo registrar el puente', reg.id);
    }
  }

  // Limpiar registros viejos de chrome.scripting (incluidos sd-<id> y sd-<id>-main de 2.0)
  for (const r of existingContent || []) {
    if (r.id.indexOf(ID_PREFIX) === 0 && !wantedBridgeIds.has(r.id)) {
      try {
        await chrome.scripting.unregisterContentScripts({ ids: [r.id] });
      } catch (_) {
        /* noop */
      }
    }
  }

  await updateBadgeForActiveTab();
  return { ok: true };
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
  if (waiter.timer) clearTimeout(waiter.timer);
  if (typeof waiter.respond === 'function') {
    const respond = waiter.respond;
    waiter.respond = null;
    try {
      respond(payload);
    } catch (_) {
      /* canal cerrado */
    }
    return;
  }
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
      for (const [key, waiter] of downloadWaiters) {
        obj[key] = {
          id: waiter.id,
          scriptId: waiter.scriptId,
          tabId: waiter.tabId,
          frameId: waiter.frameId
        };
      }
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
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;

function handleMessage(msg, sender, sendResponse, isUserScript) {
  if (!msg || typeof msg !== 'object') return;
  const fromExtensionPage = !isUserScript && isExtensionPageSender(sender);

  if (msg.type === 'SD_GET_STATE') {
    if (!fromExtensionPage) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    (async () => {
      try {
        const enabled = await getEnabled();
        const available = await userScriptsAvailable();
        let registered = [];
        try {
          const userRegs = available ? await chrome.userScripts.getScripts() : [];
          const contentRegs = await chrome.scripting.getRegisteredContentScripts();
          registered = (userRegs || []).map((r) => r.id).concat((contentRegs || []).map((r) => r.id));
        } catch (_) {
          registered = [];
        }
        await ScriptDeckCore.ready;
        sendResponse({
          ok: true,
          enabled,
          registered,
          userScripts: {
            available,
            hint: available ? '' : userScriptsSetupHint()
          },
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
    if (!fromExtensionPage) {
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
        if (want && !(await userScriptsAvailable())) {
          sendResponse({ ok: false, error: 'user_scripts_unavailable', hint: userScriptsSetupHint() });
          return;
        }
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
    if (!fromExtensionPage) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    (async () => {
      try {
        const result = await syncAll();
        if (result && result.ok === false) {
          sendResponse({ ok: false, error: result.error || 'sync_failed', hint: result.hint || '' });
        } else {
          sendResponse({ ok: true });
        }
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

  if (msg.type === 'SD_GM_GET_ALL') {
    const script = resolveScriptSender(msg, sender);
    if (!script || !hasStorageGrant(script)) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    (async () => {
      try {
        const store = await readGmStore(script.id);
        sendResponse({ ok: true, entries: Array.from(store.entries()) });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_GM_SET') {
    const script = resolveScriptSender(msg, sender);
    if (!script || !hasGrant(script, 'GM_setValue')) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    if (typeof msg.key !== 'string' || !msg.key || msg.key.length > MAX_GM_KEY_LENGTH) {
      sendResponse({ ok: false, error: 'invalid_key' });
      return;
    }
    const cloned = cloneGmValue(msg.value);
    if (!cloned.ok) {
      sendResponse(cloned);
      return;
    }
    (async () => {
      try {
        const store = await readGmStore(script.id);
        const had = store.has(msg.key);
        if (!had && store.size >= MAX_GM_KEYS) return { ok: false, error: 'too_many_keys' };
        const oldValue = had ? store.get(msg.key) : undefined;
        store.set(msg.key, cloned.value);
        await writeGmStore(script.id, store);
        broadcastStorageChange(script.id, { key: msg.key, oldValue, newValue: cloned.value }, sender);
        return { ok: true, value: cloned.value };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    })().then(sendResponse);
    return true;
  }

  if (msg.type === 'SD_GM_DELETE') {
    const script = resolveScriptSender(msg, sender);
    if (!script || !hasGrant(script, 'GM_deleteValue')) {
      sendResponse({ ok: false, error: 'forbidden' });
      return;
    }
    if (typeof msg.key !== 'string' || !msg.key || msg.key.length > MAX_GM_KEY_LENGTH) {
      sendResponse({ ok: false, error: 'invalid_key' });
      return;
    }
    (async () => {
      try {
        const store = await readGmStore(script.id);
        if (!store.has(msg.key)) return { ok: true };
        const oldValue = store.get(msg.key);
        store.delete(msg.key);
        await writeGmStore(script.id, store);
        broadcastStorageChange(script.id, { key: msg.key, oldValue, newValue: undefined }, sender);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    })().then(sendResponse);
    return true;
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
        const waiter = {
          id: msg.id,
          scriptId: script.id,
          tabId: sender.tab.id,
          frameId: sender.frameId
        };
        if (isUserScript) {
          // En USER_SCRIPT no hay tabs.sendMessage fiable: la respuesta del
          // mensaje se queda abierta hasta que la descarga termina.
          waiter.respond = sendResponse;
          waiter.timer = setTimeout(async () => {
            await ensureWaiters();
            const key = String(downloadId);
            if (downloadWaiters.get(key) !== waiter) return;
            downloadWaiters.delete(key);
            await persistWaiters();
            try {
              await chrome.downloads.cancel(downloadId);
            } catch (_) {
              /* ya terminó */
            }
            sendDownloadDone(waiter, { ok: false, error: 'download_timeout' });
          }, DOWNLOAD_TIMEOUT_MS);
        }
        downloadWaiters.set(String(downloadId), waiter);
        await persistWaiters();
        if (isUserScript) return null; // respuesta diferida hasta onChanged
        return { ok: true, downloadId };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    })().then((res) => {
      if (res !== null && res !== undefined) sendResponse(res);
    });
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
          if (waiter.timer) clearTimeout(waiter.timer);
          await persistWaiters();
          try {
            await chrome.downloads.cancel(Number(key));
          } catch (_) {
            /* ya terminó */
          }
          if (typeof waiter.respond === 'function') {
            const respond = waiter.respond;
            waiter.respond = null;
            try {
              respond({ ok: false, error: 'abort' });
            } catch (_) {
              /* canal cerrado */
            }
          }
          return { ok: true };
        }
      }
      return { ok: true };
    })().then(sendResponse);
    return true;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) =>
  handleMessage(msg, sender, sendResponse, false)
);

if (chrome.runtime.onUserScriptMessage) {
  chrome.runtime.onUserScriptMessage.addListener((msg, sender, sendResponse) =>
    handleMessage(msg, sender, sendResponse, true)
  );
}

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
        if (waiter.timer) clearTimeout(waiter.timer);
        if (typeof waiter.respond === 'function') {
          const respond = waiter.respond;
          waiter.respond = null;
          try {
            respond({ ok: false, error: 'tab_closed' });
          } catch (_) {
            /* canal cerrado */
          }
        }
        changed = true;
      }
    }
    if (changed) await persistWaiters();
  })();
});

if (chrome.runtime.onConnect) {
  chrome.runtime.onConnect.addListener((port) => {
    handleStorageConnect(port, port && port.sender);
  });
}

if (chrome.runtime.onUserScriptConnect) {
  chrome.runtime.onUserScriptConnect.addListener((port) => {
    handleStorageConnect(port, port && port.sender);
  });
}

chrome.runtime.onInstalled.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onInstalled', e));
});

chrome.runtime.onStartup.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onStartup', e));
});

// Al despertar el service worker, re-sincronizar (idempotente).
syncAll().catch((e) => console.error('[ScriptDeck] sync inicial', e));
