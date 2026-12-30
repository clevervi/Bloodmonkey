// ScriptDeck — service worker: registra los content scripts nativos y da soporte a las APIs GM_*.
importScripts('catalog.js', 'core.js');

const CATALOG = globalThis.SCRIPTDECK_CATALOG || [];
const STORE_KEY = 'enabled';
const ID_PREFIX = 'sd-';

const MATCHERS = new Map(
  CATALOG.map((s) => [s.id, (s.matches || []).map(patternToRegex).filter(Boolean)])
);

const xhrControllers = new Map(); // id -> AbortController
const downloadWaiters = new Map(); // downloadId -> { id, tabId, frameId }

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
  const common = {
    matches: s.matches,
    runAt: normalizeRunAt(s.runAt),
    allFrames: !!s.allFrames,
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
    allFrames: !!s.allFrames,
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
  let n = String(name).replace(/^[\\/]+/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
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
    downloadWaiters.set(downloadId, { id: msg.id, tabId: sender.tab && sender.tab.id, frameId: sender.frameId });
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
// Mensajes
// ---------------------------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SD_GET_STATE') {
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
    (async () => {
      try {
        const s = CATALOG.find((x) => x.id === msg.id);
        if (!s) {
          sendResponse({ ok: false, error: 'script desconocido' });
          return;
        }
        await setEnabled(s.id, !!msg.enabled);
        if (msg.enabled) await registerScript(s);
        else await unregisterScript(s);
        await updateBadgeForActiveTab();
        sendResponse({ ok: true, enabled: await getEnabled() });
      } catch (e) {
        sendResponse({ ok: false, error: String((e && e.message) || e) });
      }
    })();
    return true;
  }

  if (msg.type === 'SD_SYNC') {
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
    chrome.tabs.create({ url: msg.url, active: msg.active !== false }).catch(() => {});
    return;
  }

  if (msg.type === 'SD_XHR') {
    handleXhr(msg, sender);
    return;
  }

  if (msg.type === 'SD_XHR_ABORT') {
    const controller = xhrControllers.get(msg.id);
    if (controller) {
      controller.abort();
      xhrControllers.delete(msg.id);
    }
    return;
  }

  if (msg.type === 'SD_DOWNLOAD') {
    handleDownload(msg, sender);
    return;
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
