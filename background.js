// ScriptDeck — service worker.
//
// Ya no hay scripts fijos en la extensión: los userscripts se instalan, editan y guardan
// en chrome.storage.local (igual que en Tampermonkey) y se registran dinámicamente con la
// API `chrome.userScripts` (mundo USER_SCRIPT con worldId propio, o MAIN world).
// El plan de registros, los metadatos, el matching y la compilación TS/SCSS los calcula el
// núcleo Blood (wasm/core.wasm) a través de core.js.
importScripts('core.js');

const STORE_SCRIPTS = 'scripts';
const STORE_RUNTIME = 'runtime';
const BRIDGE_ID = 'sd-bridge';
const USER_WORLD_ID = 'scriptdeck';
const INSTALLABLE_LANGS = ['javascript', 'typescript', 'css', 'scss'];

const xhrControllers = new Map(); // id -> AbortController
const downloadWaiters = new Map(); // downloadId -> { id, tabId, frameId }
let shimPromise = null;

// ---------------------------------------------------------------------------
// Utilidades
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
  if (!url || !s || !Array.isArray(s.matches)) return false;
  if (ScriptDeckCore.available()) {
    return s.matches.some((p) => ScriptDeckCore.match(p, url));
  }
  return s.matches.map(patternToRegex).filter(Boolean).some((re) => re.test(url));
}

function uniqueStrings(list) {
  const out = [];
  for (const item of list || []) {
    if (typeof item === 'string' && item && out.indexOf(item) === -1) out.push(item);
  }
  return out;
}

function slugify(name) {
  const s = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return s || 'script';
}

function newScriptId(scripts, name) {
  const base = slugify(name);
  for (let i = 0; i < 30; i++) {
    const rand = Math.random().toString(36).slice(2, 7);
    const id = base + '-' + rand;
    if (!scripts[id]) return id;
  }
  return base + '-' + Date.now().toString(36);
}

function errText(e) {
  return String((e && e.message) || e);
}

// ---------------------------------------------------------------------------
// Seguridad y validación de mensajes
// ---------------------------------------------------------------------------
const MAX_URL_LENGTH = 4096;
const MAX_XHR_RESPONSE_CHARS = 20 * 1024 * 1024;
const MAX_XHR_CONCURRENCY_PER_FRAME = 24;
const MAX_DOWNLOAD_CONCURRENCY_PER_FRAME = 24;
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const WAITERS_KEY = 'downloadWaiters';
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

function connectMatches(url, rawPattern) {
  let pattern = String(rawPattern || '').trim().toLowerCase();
  if (!pattern) return false;
  if (pattern === '*') return true;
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
  if (host === 'self') return true;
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
  return (script.connects || []).some((pattern) => connectMatches(target, pattern));
}

function normalizeXhrMethod(value) {
  const method = String(value || 'GET').toUpperCase();
  return XHR_METHODS.has(method) ? method : null;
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

function scriptMatchesUrl(s, url) {
  if (!url || !s || !Array.isArray(s.matches)) return false;
  const matchOne = (p) => {
    if (ScriptDeckCore.available()) return ScriptDeckCore.match(p, url);
    const re = patternToRegex(p);
    return re ? re.test(url) : false;
  };
  if (!s.matches.some(matchOne)) return false;
  if (Array.isArray(s.excludeMatches) && s.excludeMatches.some(matchOne)) return false;
  return true;
}

async function findScriptForSender(msg, sender) {
  if (!sender || sender.id !== chrome.runtime.id) return null;
  if (!sender.tab || sender.tab.id === undefined || sender.tab.id === null) return null;
  const scriptId = typeof msg.scriptId === 'string' ? msg.scriptId : '';
  if (!scriptId) return null;
  const scripts = await getScriptsMap();
  const script = scripts[scriptId];
  if (!script || !script.enabled || script.kind === 'style') return null;
  const pageUrl = sender.url || sender.tab.url || '';
  if (!scriptMatchesUrl(script, pageUrl)) return null;
  return script;
}

// Almacén GM en chrome.storage.local por script, como pares [clave, valor]
// para no depender de prototipos de Object ni permitir claves como "__proto__".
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

async function broadcastStorageChange(script, change, sender) {
  const originTab = sender && sender.tab ? sender.tab.id : undefined;
  const originFrame = sender ? sender.frameId : undefined;
  const payload = Object.assign({ type: 'SD_GM_CHANGE', scriptId: script.id, origin: change.origin || '' }, change);
  for (const entry of storagePorts) {
    if (entry.scriptId !== script.id) continue;
    if (entry.tabId === originTab && entry.frameId === originFrame) continue;
    try {
      entry.port.postMessage(payload);
    } catch (_) {
      storagePorts.delete(entry);
    }
  }
  // Puentes MAIN: content script fijo en pestañas que coincidan con el script.
  if (script.world === 'MAIN' && script.kind !== 'style' && chrome.tabs && chrome.tabs.query) {
    try {
      const tabs = await chrome.tabs.query({});
      for (const tab of tabs || []) {
        if (tab.id === undefined || tab.id === null) continue;
        if (!tab.url || !scriptMatchesUrl(script, tab.url)) continue;
        try {
          const p = chrome.tabs.sendMessage(tab.id, payload);
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_) {
          /* sin puente en esa pestaña */
        }
      }
    } catch (_) {
      /* noop */
    }
  }
}

async function trackStoragePort(port, sender, scriptId) {
  if (!port || !sender || sender.id !== chrome.runtime.id) return;
  if (!sender.tab || sender.tab.id === undefined || sender.tab.id === null) return;
  const scripts = await getScriptsMap();
  const script = scripts[scriptId];
  if (!script || !script.enabled || !hasStorageGrant(script)) return;
  const pageUrl = sender.url || sender.tab.url || '';
  if (!scriptMatchesUrl(script, pageUrl)) return;
  const entry = { port, scriptId, tabId: sender.tab.id, frameId: sender.frameId };
  storagePorts.add(entry);
  port.onDisconnect.addListener(() => {
    storagePorts.delete(entry);
  });
}

function handleStorageConnect(port, sender) {
  const name = port && typeof port.name === 'string' ? port.name : '';
  if (name.indexOf('scriptdeck-gm:') !== 0) return;
  trackStoragePort(port, sender, name.slice('scriptdeck-gm:'.length)).catch(() => {});
}

// ---------------------------------------------------------------------------
// Almacenamiento
// ---------------------------------------------------------------------------
async function getScriptsMap() {
  try {
    const data = await chrome.storage.local.get(STORE_SCRIPTS);
    const map = data && data[STORE_SCRIPTS];
    return map && typeof map === 'object' ? map : {};
  } catch (_) {
    return {};
  }
}

async function setScriptsMap(map) {
  await chrome.storage.local.set({ [STORE_SCRIPTS]: map });
}

async function getRuntime() {
  try {
    const data = await chrome.storage.local.get(STORE_RUNTIME);
    return data && data[STORE_RUNTIME] ? data[STORE_RUNTIME] : { apiAvailable: false, errors: {}, at: 0 };
  } catch (_) {
    return { apiAvailable: false, errors: {}, at: 0 };
  }
}

function summarize(s) {
  return {
    id: s.id,
    name: s.name,
    namespace: s.namespace || '',
    version: s.version || '0.0.0',
    description: s.description || '',
    author: s.author || '',
    matches: s.matches || [],
    excludeMatches: s.excludeMatches || [],
    runAt: s.runAt || 'document_start',
    allFrames: !!s.allFrames,
    noframes: !!s.noframes,
    world: s.world || 'USER_SCRIPT',
    worldMode: s.worldMode || 'auto',
    kind: s.kind || 'script',
    language: s.language || 'javascript',
    languageMode: s.languageMode || 'auto',
    grants: s.grants || [],
    connects: s.connects || [],
    requires: s.requires || [],
    sourceUrl: s.sourceUrl || '',
    fileName: s.fileName || '',
    enabled: !!s.enabled,
    installedAt: s.installedAt || 0,
    updatedAt: s.updatedAt || 0,
    warnings: s.warnings || []
  };
}

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------
async function updateBadge(tabId, url) {
  try {
    const scripts = Object.values(await getScriptsMap());
    let count = 0;
    for (const s of scripts) {
      if (s.enabled && matchesScript(s, url)) count++;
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
// Composición del código que se registra con chrome.userScripts
// ---------------------------------------------------------------------------
function loadShimTexts() {
  if (!shimPromise) {
    shimPromise = (async () => {
      const [iso, main] = await Promise.all([
        fetch(chrome.runtime.getURL('shim.js')).then((r) => r.text()),
        fetch(chrome.runtime.getURL('shim-main.js')).then((r) => r.text())
      ]);
      return { iso, main };
    })().catch((e) => {
      shimPromise = null;
      throw e;
    });
  }
  return shimPromise;
}

function metaForScript(s, handlerVersion) {
  return {
    id: s.id,
    name: s.name,
    namespace: s.namespace || 'scriptdeck',
    version: s.version || '0.0.0',
    description: s.description || '',
    matches: s.matches || [],
    grants: s.grants || [],
    runAt: s.runAt || 'document_start',
    noframes: !!s.noframes,
    handlerVersion: handlerVersion || '0.0.0'
  };
}

function styleCode(s) {
  const css = JSON.stringify(String(s.css || ''));
  const id = JSON.stringify(s.id);
  return (
    '(function(){var css=' + css + ';var id=' + id + ';' +
    'function add(){try{var st=document.createElement("style");st.setAttribute("data-scriptdeck",id);st.textContent=css;' +
    'var p=document.head||document.documentElement;if(p){p.appendChild(st);}else{document.addEventListener("DOMContentLoaded",function(){try{(document.head||document.documentElement).appendChild(st);}catch(e){}},{once:true});}}catch(e){}}' +
    'try{add();}catch(e){}})();'
  );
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

function buildCode(s, shims, handlerVersion) {
  const metaJs = 'var __SCRIPTDECK_META__ = ' + JSON.stringify(metaForScript(s, handlerVersion)) + ';\n';
  const safeName = String(s.id).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (s.kind === 'style') {
    return metaJs + styleCode(s) + '\n//# sourceURL=scriptdeck://' + safeName + '/style.css\n';
  }
  const shim = s.world === 'MAIN' ? shims.main : shims.iso;
  const requires = s.requiresCode ? s.requiresCode + '\n;\n' : '';
  const body = wrapUserBody(requires + String(s.code || ''), hasStorageGrant(s));
  return (
    metaJs +
    shim +
    '\n;\n' +
    body +
    '\n//# sourceURL=scriptdeck://' + safeName + '/script.js\n'
  );
}

// ---------------------------------------------------------------------------
// Sincronización: storage -> chrome.userScripts (+ bridge fijo para MAIN)
// ---------------------------------------------------------------------------
let syncInFlight = null;

function syncAll() {
  if (!syncInFlight) {
    syncInFlight = doSyncAll().finally(() => {
      syncInFlight = null;
    });
  }
  return syncInFlight;
}

function userScriptsApi() {
  try {
    if (typeof chrome !== 'undefined' && chrome.userScripts && typeof chrome.userScripts.register === 'function') {
      return chrome.userScripts;
    }
  } catch (_) {
    /* API no disponible sin el interruptor */
  }
  return null;
}

async function doSyncAll() {
  try {
    await ScriptDeckCore.ready;
  } catch (_) {
    /* noop */
  }
  const scripts = await getScriptsMap();
  const all = Object.values(scripts);
  const enabled = all.filter((s) => s.enabled);
  const runtime = { apiAvailable: false, errors: {}, at: Date.now() };
  const us = userScriptsApi();
  runtime.apiAvailable = !!us;

  // Limpiar registros estáticos de versiones anteriores (catálogo fijo con chrome.scripting).
  try {
    const regs = await chrome.scripting.getRegisteredContentScripts();
    const stale = (regs || [])
      .filter((r) => r.id.indexOf('sd-') === 0 && r.id !== BRIDGE_ID)
      .map((r) => r.id);
    if (stale.length) await chrome.scripting.unregisterContentScripts({ ids: stale });
  } catch (_) {
    /* noop */
  }

  if (us) {
    try {
      await us.configureWorld({ messaging: true, worldId: USER_WORLD_ID });
    } catch (e) {
      console.error('[ScriptDeck] configureWorld falló', e);
    }
    let plan = [];
    try {
      plan = ScriptDeckCore.plan(
        enabled.map((s) => ({
          id: s.id,
          world: s.kind === 'style' ? 'USER_SCRIPT' : s.world,
          runAt: s.runAt,
          matches: s.matches,
          excludeMatches: s.excludeMatches,
          noframes: s.noframes,
          allFrames: s.allFrames,
          enabled: true
        })),
        null
      ) || [];
    } catch (e) {
      console.error('[ScriptDeck] plan Blood falló', e);
      plan = [];
    }
    try {
      await us.unregister();
    } catch (_) {
      /* noop */
    }
    if (plan.length) {
      const shims = await loadShimTexts();
      const handlerVersion = chrome.runtime.getManifest().version;
      const byRegId = {};
      for (const s of enabled) byRegId['sd-' + s.id] = s;
      for (const reg of plan) {
        const s = byRegId[reg.id];
        if (!s) continue;
        try {
          const code = buildCode(s, shims, handlerVersion);
          await us.register([Object.assign({}, reg, { js: [{ code }] })]);
        } catch (e) {
          runtime.errors[s.id] = errText(e);
          console.error('[ScriptDeck] No se pudo registrar', s.id, e);
        }
      }
    }
  }

  // Puente fijo en ISOLATED solo si hay scripts MAIN habilitados.
  const mainEnabled = enabled.filter((s) => s.kind !== 'style' && s.world === 'MAIN');
  const bridgeMatches = uniqueStrings(
    mainEnabled.reduce((acc, s) => acc.concat(s.matches || []), [])
  );
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [BRIDGE_ID] });
    if (bridgeMatches.length) {
      const reg = {
        id: BRIDGE_ID,
        js: ['bridge.js'],
        matches: bridgeMatches,
        runAt: 'document_start',
        allFrames: mainEnabled.some((s) => s.allFrames && !s.noframes),
        persistAcrossSessions: true,
        world: 'ISOLATED'
      };
      if (existing && existing.length) {
        try {
          await chrome.scripting.updateContentScripts([reg]);
        } catch (_) {
          try {
            await chrome.scripting.unregisterContentScripts({ ids: [BRIDGE_ID] });
          } catch (_e) {
            /* noop */
          }
          await chrome.scripting.registerContentScripts([reg]);
        }
      } else {
        await chrome.scripting.registerContentScripts([reg]);
      }
    } else if (existing && existing.length) {
      await chrome.scripting.unregisterContentScripts({ ids: [BRIDGE_ID] });
    }
  } catch (e) {
    console.error('[ScriptDeck] No se pudo registrar el puente MAIN', e);
  }

  await chrome.storage.local.set({ [STORE_RUNTIME]: runtime });
  await updateBadgeForActiveTab();
  return runtime;
}

// ---------------------------------------------------------------------------
// Instalación / edición de scripts
// ---------------------------------------------------------------------------
function stripUserscriptHeader(source) {
  const lines = String(source).split(/\r?\n/);
  const out = [];
  let inHeader = false;
  for (const line of lines) {
    if (!inHeader && /==UserScript==/.test(line) && !/==\/UserScript==/.test(line)) {
      inHeader = true;
      continue;
    }
    if (inHeader) {
      if (/==\/UserScript==/.test(line)) inHeader = false;
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
}

async function fetchText(url) {
  const res = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'follow' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.text();
}

function resolveWorld(meta, worldMode) {
  if (worldMode === 'main') return 'MAIN';
  if (worldMode === 'isolated') return 'USER_SCRIPT';
  return meta && meta.world === 'MAIN' ? 'MAIN' : 'USER_SCRIPT';
}

async function saveScript(payload) {
  await ScriptDeckCore.ready;
  if (!ScriptDeckCore.available()) {
    return { ok: false, errors: ['El núcleo Blood (WASM) no está disponible.'], warnings: [] };
  }
  const source = String(payload.source == null ? '' : payload.source);
  if (!source.trim()) {
    return { ok: false, errors: ['El código está vacío.'], warnings: [] };
  }
  const meta = ScriptDeckCore.parseMeta(source);
  const errors = meta && Array.isArray(meta.errors) ? meta.errors.slice() : [];
  const warnings = meta && Array.isArray(meta.warnings) ? meta.warnings.slice() : [];
  if (!meta || !meta.ok || errors.length) {
    return { ok: false, errors: errors.length ? errors : ['No se pudieron leer los metadatos.'], warnings };
  }

  // Idioma: el elegido en el editor o, en automático, @language / extensión del fichero.
  let lang = '';
  if (payload.language && payload.language !== 'auto') {
    lang = ScriptDeckCore.languageFor('', payload.language);
  } else {
    lang = ScriptDeckCore.languageFor(payload.fileName || '', meta.language || '');
  }
  if (lang === 'userscript' || lang === 'js' || lang === '') lang = 'javascript';
  if (INSTALLABLE_LANGS.indexOf(lang) === -1) {
    return {
      ok: false,
      errors: ['Lenguaje no instalable como userscript: ' + lang + '. Usa JavaScript, TypeScript, CSS o SCSS.'],
      warnings
    };
  }
  const kind = lang === 'css' || lang === 'scss' ? 'style' : 'script';

  let code = '';
  let css = '';
  if (kind === 'style') {
    if (lang === 'scss') {
      const out = ScriptDeckCore.transpileSCSS(source);
      if (out === null) return { ok: false, errors: ['Error al compilar SCSS.'], warnings };
      css = out;
    } else {
      const pass = ScriptDeckCore.passthrough(stripUserscriptHeader(source));
      if (!pass || !pass.ok) return { ok: false, errors: ['Error al procesar CSS.'], warnings };
      css = pass.code;
    }
  } else if (lang === 'typescript') {
    const out = ScriptDeckCore.transpileTS(source);
    if (out === null) return { ok: false, errors: ['Error al transpilar TypeScript.'], warnings };
    code = out;
  } else {
    const pass = ScriptDeckCore.passthrough(source);
    if (!pass || !pass.ok) return { ok: false, errors: ['Error al procesar JavaScript.'], warnings };
    code = pass.code;
  }

  // Patrones válidos para la API de Chrome: @match + @include que sean match patterns.
  const valid = (p) => ScriptDeckCore.validPattern(p);
  const matches = uniqueStrings([].concat(meta.matches || [], meta.includes || []).filter(valid));
  if (!matches.length) {
    return {
      ok: false,
      errors: ['Añade al menos un @match válido para Chrome (por ejemplo: *://*.ejemplo.com/*).'],
      warnings
    };
  }
  const excludeMatches = uniqueStrings(
    [].concat(meta.excludeMatches || [], meta.excludes || []).filter(valid)
  );

  // @require: se descarga y se guarda junto al script (como la caché de Tampermonkey).
  const requireList = Array.isArray(meta.requires) ? meta.requires : [];
  let requiresCode = '';
  if (kind === 'script' && requireList.length) {
    for (const reqUrl of requireList) {
      try {
        const text = await fetchText(reqUrl);
        requiresCode += '\n// @require ' + reqUrl + '\n' + text + '\n;\n';
      } catch (e) {
        warnings.push('No se pudo descargar @require ' + reqUrl + ': ' + errText(e));
      }
    }
  }

  const scripts = await getScriptsMap();
  let existing = null;
  if (payload.id && scripts[payload.id]) {
    existing = scripts[payload.id];
  } else if (!payload.id) {
    for (const s of Object.values(scripts)) {
      if (s.name === meta.name && (s.namespace || '') === (meta.namespace || '')) {
        existing = s;
        break;
      }
    }
  }
  const id = existing ? existing.id : newScriptId(scripts, meta.name);
  const now = Date.now();
  const record = {
    id,
    name: meta.name,
    namespace: meta.namespace || '',
    version: meta.version || '0.0.0',
    description: meta.description || '',
    author: meta.author || '',
    matches,
    excludeMatches,
    runAt: meta.runAt || 'document_start',
    allFrames: !!meta.allFrames && !meta.noframes,
    noframes: !!meta.noframes,
    world: kind === 'style' ? 'USER_SCRIPT' : resolveWorld(meta, payload.worldMode || 'auto'),
    worldMode: payload.worldMode || 'auto',
    kind,
    language: lang,
    languageMode: payload.language || 'auto',
    grants: meta.grants || [],
    connects: meta.connects || [],
    requires: requireList,
    source,
    code: kind === 'style' ? '' : code,
    css: kind === 'style' ? css : '',
    requiresCode,
    sourceUrl:
      payload.sourceUrl !== undefined
        ? String(payload.sourceUrl || '')
        : existing
          ? existing.sourceUrl || ''
          : '',
    fileName: payload.fileName || (existing ? existing.fileName || '' : ''),
    enabled: payload.enabled !== undefined ? !!payload.enabled : existing ? !!existing.enabled : true,
    installedAt: existing ? existing.installedAt || now : now,
    updatedAt: now,
    warnings
  };
  scripts[id] = record;
  await setScriptsMap(scripts);
  const runtime = await syncAll();
  return {
    ok: true,
    id,
    script: summarize(record),
    warnings,
    registrationError: (runtime && runtime.errors && runtime.errors[id]) || '',
    apiAvailable: !!(runtime && runtime.apiAvailable)
  };
}

async function deleteScript(id) {
  const scripts = await getScriptsMap();
  if (!scripts[id]) return { ok: true, deleted: false };
  delete scripts[id];
  await setScriptsMap(scripts);
  await syncAll();
  return { ok: true, deleted: true };
}

async function toggleScript(id, enabled) {
  const scripts = await getScriptsMap();
  if (!scripts[id]) return { ok: false, error: 'script desconocido' };
  scripts[id].enabled = !!enabled;
  scripts[id].updatedAt = Date.now();
  await setScriptsMap(scripts);
  const runtime = await syncAll();
  return {
    ok: true,
    id,
    enabled: !!enabled,
    registrationError: (runtime && runtime.errors && runtime.errors[id]) || '',
    apiAvailable: !!(runtime && runtime.apiAvailable)
  };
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
    return { ok: false, error: errText(err) };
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
// Mensajes (content scripts, user scripts y páginas de la extensión)
// ---------------------------------------------------------------------------
function handleMessage(msg, sender, sendResponse, isUserScript) {
  if (!msg || typeof msg !== 'object') return false;
  const fromExtension = !isUserScript && isExtensionPageSender(sender);
  const forbidden = () => {
    try {
      sendResponse({ ok: false, error: 'forbidden' });
    } catch (_) {
      /* noop */
    }
    return false;
  };

  if (msg.type === 'SD_OPEN_MANAGER') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        await chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') });
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: errText(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_GET_STATE') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        await ScriptDeckCore.ready;
        const scripts = await getScriptsMap();
        const runtime = await getRuntime();
        const list = Object.values(scripts)
          .map(summarize)
          .sort((a, b) => String(a.name).localeCompare(String(b.name)));
        sendResponse({
          ok: true,
          apiAvailable: userScriptsApi() !== null,
          runtime: {
            apiAvailable: !!runtime.apiAvailable,
            at: runtime.at || 0,
            errors: runtime.errors || {}
          },
          scripts: list,
          core: {
            available: ScriptDeckCore.available(),
            version: ScriptDeckCore.version(),
            languages: ScriptDeckCore.languages()
          },
          extensionVersion: chrome.runtime.getManifest().version
        });
      } catch (e) {
        sendResponse({ ok: false, error: errText(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_GET_SCRIPT') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        const scripts = await getScriptsMap();
        const s = scripts[msg.id];
        if (!s) {
          sendResponse({ ok: false, error: 'script desconocido' });
          return;
        }
        sendResponse({ ok: true, script: s });
      } catch (e) {
        sendResponse({ ok: false, error: errText(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_SAVE_SCRIPT') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        const res = await saveScript(msg.payload || {});
        sendResponse(res);
      } catch (e) {
        sendResponse({ ok: false, errors: [errText(e)], warnings: [] });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_DELETE_SCRIPT') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        sendResponse(await deleteScript(msg.id));
      } catch (e) {
        sendResponse({ ok: false, error: errText(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_TOGGLE') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        sendResponse(await toggleScript(msg.id, !!msg.enabled));
      } catch (e) {
        sendResponse({ ok: false, error: errText(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_SYNC') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        const runtime = await syncAll();
        sendResponse({ ok: true, apiAvailable: !!runtime.apiAvailable, errors: runtime.errors || {} });
      } catch (e) {
        sendResponse({ ok: false, error: errText(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_FETCH_TEXT') {
    if (!fromExtension) return forbidden();
    (async () => {
      try {
        const url = String(msg.url || '');
        if (!/^https?:\/\//i.test(url)) {
          sendResponse({ ok: false, error: 'URL no válida (solo http/https)' });
          return;
        }
        const text = await fetchText(url);
        sendResponse({ ok: true, text });
      } catch (e) {
        sendResponse({ ok: false, error: errText(e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_OPEN_TAB') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_openInTab')) return { ok: false, error: 'forbidden' };
      const url = parseHttpUrl(msg.url);
      if (!url) return { ok: false, error: 'invalid_url' };
      try {
        const tab = await chrome.tabs.create({ url: url.href, active: msg.active !== false });
        return { ok: true, tabId: tab.id };
      } catch (e) {
        return { ok: false, error: errText(e) };
      }
    })().then(sendResponse);
    return true;
  }

  if (msg.type === 'SD_XHR') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_xmlhttpRequest')) return { ok: false, error: 'forbidden' };
      if (!isValidId(msg.id)) return { ok: false, error: 'invalid_id' };
      if (xhrControllers.has(msg.id)) return { ok: false, error: 'duplicate_id' };
      const target = parseHttpUrl(msg.url);
      if (!target) return { ok: false, error: 'invalid_url' };
      const senderUrl = sender.url || (sender.tab && sender.tab.url) || '';
      if (!isHttpUrlAllowed(script, senderUrl, target)) return { ok: false, error: 'connect_denied' };
      if (!normalizeXhrMethod(msg.method)) return { ok: false, error: 'invalid_method' };
      if (countXhrForFrame(sender.tab.id, sender.frameId) >= MAX_XHR_CONCURRENCY_PER_FRAME) {
        return { ok: false, error: 'too_many_requests' };
      }
      const controller = new AbortController();
      xhrControllers.set(msg.id, {
        controller,
        scriptId: script.id,
        tabId: sender.tab.id,
        frameId: sender.frameId
      });
      return await handleXhr(msg, controller, target.href);
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: errText(e) }));
    return true;
  }

  if (msg.type === 'SD_XHR_ABORT') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_xmlhttpRequest') || !isValidId(msg.id)) {
        return { ok: false, error: 'forbidden' };
      }
      const entry = xhrControllers.get(msg.id);
      if (entry && entry.scriptId === script.id && entry.tabId === sender.tab.id && entry.frameId === sender.frameId) {
        entry.controller.abort();
      }
      return { ok: true };
    })().then(sendResponse);
    return true;
  }

  if (msg.type === 'SD_GM_GET_ALL') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
      if (!script || !hasStorageGrant(script)) return { ok: false, error: 'forbidden' };
      const store = await readGmStore(script.id);
      return { ok: true, entries: Array.from(store.entries()) };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: errText(e) }));
    return true;
  }

  if (msg.type === 'SD_GM_SET') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_setValue')) return { ok: false, error: 'forbidden' };
      if (typeof msg.key !== 'string' || !msg.key || msg.key.length > MAX_GM_KEY_LENGTH) {
        return { ok: false, error: 'invalid_key' };
      }
      const cloned = cloneGmValue(msg.value);
      if (!cloned.ok) return cloned;
      const store = await readGmStore(script.id);
      const had = store.has(msg.key);
      if (!had && store.size >= MAX_GM_KEYS) return { ok: false, error: 'too_many_keys' };
      const oldValue = had ? store.get(msg.key) : undefined;
      store.set(msg.key, cloned.value);
      await writeGmStore(script.id, store);
      await broadcastStorageChange(
        script,
        { key: msg.key, oldValue, newValue: cloned.value, origin: typeof msg.origin === 'string' ? msg.origin.slice(0, 128) : '' },
        sender
      );
      return { ok: true, value: cloned.value };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: errText(e) }));
    return true;
  }

  if (msg.type === 'SD_GM_DELETE') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
      if (!script || !hasGrant(script, 'GM_deleteValue')) return { ok: false, error: 'forbidden' };
      if (typeof msg.key !== 'string' || !msg.key || msg.key.length > MAX_GM_KEY_LENGTH) {
        return { ok: false, error: 'invalid_key' };
      }
      const store = await readGmStore(script.id);
      if (!store.has(msg.key)) return { ok: true };
      const oldValue = store.get(msg.key);
      store.delete(msg.key);
      await writeGmStore(script.id, store);
      await broadcastStorageChange(
        script,
        { key: msg.key, oldValue, newValue: undefined, origin: typeof msg.origin === 'string' ? msg.origin.slice(0, 128) : '' },
        sender
      );
      return { ok: true };
    })().then(sendResponse, (e) => sendResponse({ ok: false, error: errText(e) }));
    return true;
  }

  if (msg.type === 'SD_DOWNLOAD') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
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
        if (isUserScript) return null;
        return { ok: true, downloadId };
      } catch (e) {
        return { ok: false, error: errText(e) };
      }
    })().then(
      (res) => {
        if (res !== null && res !== undefined) sendResponse(res);
      },
      (e) => sendResponse({ ok: false, error: errText(e) })
    );
    return true;
  }

  if (msg.type === 'SD_DOWNLOAD_ABORT') {
    (async () => {
      const script = await findScriptForSender(msg, sender);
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

  return false;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) =>
  handleMessage(msg, sender, sendResponse, false)
);

// Los mensajes de los scripts registrados con chrome.userScripts (mundo USER_SCRIPT)
// llegan por onUserScriptMessage, no por onMessage.
if (chrome.runtime.onUserScriptMessage) {
  chrome.runtime.onUserScriptMessage.addListener((msg, sender, sendResponse) =>
    handleMessage(msg, sender, sendResponse, true)
  );
}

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

// ---------------------------------------------------------------------------
// Eventos del navegador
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

chrome.runtime.onInstalled.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onInstalled', e));
});

chrome.runtime.onStartup.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onStartup', e));
});

// Al despertar el service worker, re-sincronizar (idempotente).
syncAll().catch((e) => console.error('[ScriptDeck] sync inicial', e));
