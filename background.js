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

function buildCode(s, shims, handlerVersion) {
  const metaJs = 'var __SCRIPTDECK_META__ = ' + JSON.stringify(metaForScript(s, handlerVersion)) + ';\n';
  const safeName = String(s.id).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (s.kind === 'style') {
    return metaJs + styleCode(s) + '\n//# sourceURL=scriptdeck://' + safeName + '/style.css\n';
  }
  const shim = s.world === 'MAIN' ? shims.main : shims.iso;
  const requires = s.requiresCode ? s.requiresCode + '\n;\n' : '';
  return (
    metaJs +
    shim +
    '\n;\n' +
    requires +
    String(s.code || '') +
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
async function handleXhr(msg, sender) {
  const controller = new AbortController();
  xhrControllers.set(msg.id, controller);

  let timedOut = false;
  let timer = null;
  if (msg.timeout > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, msg.timeout);
  }

  const reply = (payload) => {
    try {
      if (!sender.tab || sender.tab.id === undefined) return;
      const p = chrome.tabs.sendMessage(
        sender.tab.id,
        Object.assign({ type: 'SD_XHR_RESULT', id: msg.id }, payload),
        { frameId: sender.frameId }
      );
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {
      /* pestaña cerrada */
    }
  };

  try {
    const headers = new Headers();
    if (Array.isArray(msg.headers)) {
      for (const h of msg.headers) {
        if (h && h.name != null) {
          try {
            headers.set(String(h.name), String(h.value == null ? '' : h.value));
          } catch (_) {
            /* nombre inválido */
          }
        }
      }
    } else if (msg.headers && typeof msg.headers === 'object') {
      for (const k of Object.keys(msg.headers)) {
        try {
          headers.set(k, String(msg.headers[k]));
        } catch (_) {
          /* nombre inválido */
        }
      }
    }

    const init = {
      method: msg.method || 'GET',
      headers,
      redirect: 'follow',
      credentials: msg.anonymous ? 'omit' : 'include',
      cache: 'no-store',
      signal: controller.signal
    };
    if (msg.data !== null && msg.data !== undefined && !/^(GET|HEAD)$/i.test(init.method)) {
      init.body = msg.data;
    }

    const res = await fetch(msg.url, init);
    const text = await res.text();
    let responseHeaders = '';
    res.headers.forEach((value, key) => {
      responseHeaders += key + ': ' + value + '\r\n';
    });

    reply({
      ok: true,
      status: res.status,
      statusText: res.statusText || '',
      responseHeaders,
      responseText: text,
      finalUrl: res.url || msg.url
    });
  } catch (err) {
    if (timedOut) reply({ ok: false, error: 'timeout' });
    else if (controller.signal.aborted) reply({ ok: false, error: 'abort' });
    else reply({ ok: false, error: String((err && err.message) || err) });
  } finally {
    if (timer) clearTimeout(timer);
    xhrControllers.delete(msg.id);
  }
}

// ---------------------------------------------------------------------------
// GM_download (vía chrome.downloads)
// ---------------------------------------------------------------------------
function sanitizeFilename(name) {
  if (!name) return null;
  const n = String(name).replace(/^[\\/]+/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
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

async function handleDownload(msg, sender) {
  const notify = (payload) => {
    try {
      if (!sender.tab || sender.tab.id === undefined) return;
      const p = chrome.tabs.sendMessage(
        sender.tab.id,
        Object.assign({ type: 'SD_DOWNLOAD_DONE', id: msg.id }, payload),
        { frameId: sender.frameId }
      );
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {
      /* noop */
    }
  };
  try {
    const options = { url: msg.url, saveAs: !!msg.saveAs };
    const fname = sanitizeFilename(msg.name);
    if (fname) options.filename = fname;
    const downloadId = await chrome.downloads.download(options);
    downloadWaiters.set(downloadId, {
      id: msg.id,
      tabId: sender.tab && sender.tab.id,
      frameId: sender.frameId
    });
  } catch (e) {
    notify({ ok: false, error: String((e && e.message) || e) });
  }
}

chrome.downloads.onChanged.addListener((delta) => {
  if (!delta || !delta.state) return;
  const waiter = downloadWaiters.get(delta.id);
  if (!waiter) return;
  if (delta.state.current === 'complete') {
    downloadWaiters.delete(delta.id);
    sendDownloadDone(waiter, { ok: true, downloadId: delta.id });
  } else if (delta.state.current === 'interrupted') {
    downloadWaiters.delete(delta.id);
    sendDownloadDone(waiter, { ok: false, error: (delta.error && delta.error.current) || 'interrupted' });
  }
});

// ---------------------------------------------------------------------------
// Mensajes (content scripts, user scripts y páginas de la extensión)
// ---------------------------------------------------------------------------
function handleMessage(msg, sender, sendResponse) {
  if (!msg || typeof msg !== 'object') return false;

  // Peticiones de los shims (fire-and-forget con acuse para que sendMessage resuelva).
  if (msg.type === 'SD_XHR') {
    try {
      sendResponse({ ok: true });
    } catch (_) {
      /* noop */
    }
    handleXhr(msg, sender);
    return false;
  }

  if (msg.type === 'SD_XHR_ABORT') {
    const controller = xhrControllers.get(msg.id);
    if (controller) {
      controller.abort();
      xhrControllers.delete(msg.id);
    }
    try {
      sendResponse({ ok: true });
    } catch (_) {
      /* noop */
    }
    return false;
  }

  if (msg.type === 'SD_DOWNLOAD') {
    try {
      sendResponse({ ok: true });
    } catch (_) {
      /* noop */
    }
    handleDownload(msg, sender);
    return false;
  }

  if (msg.type === 'SD_DOWNLOAD_ABORT') {
    try {
      sendResponse({ ok: true });
    } catch (_) {
      /* noop */
    }
    return false;
  }

  if (msg.type === 'SD_OPEN_TAB') {
    chrome.tabs.create({ url: msg.url, active: msg.active !== false }).catch(() => {});
    try {
      sendResponse({ ok: true });
    } catch (_) {
      /* noop */
    }
    return false;
  }

  if (msg.type === 'SD_OPEN_MANAGER') {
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

  return false;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  return handleMessage(msg, sender, sendResponse) === true;
});

// Los mensajes de los scripts registrados con chrome.userScripts (mundo USER_SCRIPT)
// llegan por onUserScriptMessage, no por onMessage.
if (chrome.runtime.onUserScriptMessage) {
  chrome.runtime.onUserScriptMessage.addListener((msg, sender, sendResponse) => {
    return handleMessage(msg, sender, sendResponse) === true;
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
  for (const [dlId, waiter] of downloadWaiters) {
    if (waiter.tabId === tabId) downloadWaiters.delete(dlId);
  }
});

chrome.runtime.onInstalled.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onInstalled', e));
});

chrome.runtime.onStartup.addListener(() => {
  syncAll().catch((e) => console.error('[ScriptDeck] onStartup', e));
});

// Al despertar el service worker, re-sincronizar (idempotente).
syncAll().catch((e) => console.error('[ScriptDeck] sync inicial', e));
