// Bloodmonkey — service worker.
//
// Los userscripts se instalan, editan y guardan en chrome.storage.local y se registran
// dinámicamente con la API chrome.userScripts (mundo USER_SCRIPT con worldId propio, o MAIN).
// El plan de registros, los metadatos, el matching, la validación de @connect y la
// compilación TS/SCSS los calcula el núcleo Blood (wasm/core.wasm) a través de core.js.
importScripts('core.js');

const STORE_SCRIPTS = 'scripts';
const STORE_RUNTIME = 'runtime';
const STORE_CONNECT_GRANTS = 'connectGrants';
const STORE_CONNECT_PROMPTS = 'connectPrompts';
const BRIDGE_ID = 'sd-bridge';
const USER_WORLD_ID = 'scriptdeck';
// Cada script en USER_SCRIPT se registra en su propio mundo aislado (scriptdeck-<id>): no comparte
// objeto global ni funciones GM_* con otros scripts (antes todos compartían «scriptdeck» y el
// último en ejecutarse pisaba las funciones GM_* de los demás y se veían sus globales).
function scriptWorldId(regId) {
  return USER_WORLD_ID + '-' + String(regId || '').replace(/^sd-/, '').replace(/[^A-Za-z0-9_-]/g, '_');
}
const STORE_SETTINGS = 'settings';
const STORE_TRASH = 'trash';
const STORE_UPDATES = 'updates';
const STORE_STATS = 'stats';
const STORE_MCP_STATUS = 'mcpStatus';
const STORE_GM_VALUES = 'gmValues';
const STORE_MANAGED = 'managedState';
const STORE_REG_SECRET = 'regSecret'; // secreto local para firmar (sdToken) los mensajes de los userscripts
const STORE_REG_SIGS = 'regSigs'; // firmas (hash) de los userScripts registrados; sobreviven al reinicio del service worker
const INSTALLABLE_LANGS = ['javascript', 'typescript', 'css', 'scss'];
const DEFAULT_ICON = 'icons/icon128.png';
// Lista blanca de extensiones por defecto para GM_download (misma idea que Tampermonkey: regex /.../ y .ext).
const DEFAULT_DOWNLOAD_WHITELIST = [
  '/^[^\\.]*$/',
  '/\\.(mp[34a]|m4[ab]|m3u|wma|wav|aac|og[ag]|cda|flac)$/',
  '/\\.(avi|mkv|flv|divx|mpe?g|webm)$/',
  '/\\.(jpe?g|jpe|png|gif|bmp|tiff?|webp|hei[cf]|avif|jxl|svg|eps|ai|ico|dds|psd|xcf|raw|cr2|nef|arw)$/',
  '/\\.(srt|sub|idx)$/',
  '/\\.(ttf|otf|woff)$/',
  '/\\.(txt|pdf|json|yml|xml|csv)$/',
  '.iso',
  '/\\.(zip|tgz|tar|bin)$/',
  '/\\.r(ar|[0-9]{2,2})$/',
  '.rss'
].join('\n');
const DEFAULT_SETTINGS = {
  autoReload: true,
  urlDetection: true,
  updateIntervalHours: 12,
  trashMode: 'trash',
  checkUpdatesOnStart: true,
  mcpCode: '',
  webdavUrl: '',
  webdavUser: '',
  webdavPass: '',
  webdavAutoSync: false,
  newScriptTemplate: '',
  blacklist: '',
  globalEnabled: true,
  systemTags: ['productividad', 'noticias', 'juegos', 'redes sociales', 'utilidades'],
  userSearch: 'click',
  hideDisabledInPopup: false,
  popupColumns: 1,
  userscriptOrder: 'auto',
  badgeMode: 'alltime',
  badgeColor: '#ee3131',
  faviconService: 'native',
  updateDisabled: false,
  externalsInterval: 0,
  updateNotification: 'changelog',
  updateHideAfter: 60000,
  silentScriptUpdate: true,
  slowScriptNotify: true,
  slowScriptMs: 1000,
  contextMenuEnabled: true,
  contextMenuScripts: true,
  contextMenuCommands: true,
  userCss: '',
  pageFilterMode: 'black',
  pageWhitelist: '',
  pageBlacklist: '',
  connectMode: 'ask',
  cookieAccess: 'all',
  sriMode: 'supported',
  sandboxMode: 'default',
  includeMode: 'default',
  fileAccess: 'externals',
  blacklistSource: 'only_manual',
  requireBlacklist: '',
  downloadsMode: 'default',
  downloadWhitelist: DEFAULT_DOWNLOAD_WHITELIST,
  uiLang: 'es'
};
const UPDATE_ALARM = 'sd-update-check';
// Aviso de «script lento»: umbral configurable (slowScriptMs, 100-60000 ms) y como máximo una
// notificación por script cada 10 minutos.
const SLOW_NOTIFY_COOLDOWN_MS = 10 * 60 * 1000;
const slowNotifyAt = new Map(); // id de script -> última notificación de «script lento»
function slowScriptMsOf(settings) {
  return Math.min(60000, Math.max(100, Number(settings && settings.slowScriptMs) || 1000));
}

// Puente MCP (WebSocket local contra tools/scriptdeck-mcp.mjs)
let mcpSocket = null;
let mcpStatus = { connected: false, port: 0, lastError: '' };
let mcpReconnectTimer = null;
let mcpManualStop = false;
const msgInstances = new Map(); // instancia de mensajería entre userscripts -> { instance, tabId, frameId, documentId, scriptId, ch }

const xhrControllers = new Map(); // id -> AbortController
const downloadWaiters = new Map(); // downloadId -> { id, tabId, frameId, reply }
const downloadIdsById = new Map(); // id -> downloadId
const openTabOwners = new Map(); // `${scriptId}|${reqId}` -> tabId
const notifications = new Map(); // notifId -> { tabId, frameId, ch, timeoutTimer, clicked }
const menuCommands = new Map(); // key -> registro de comando de menú
const contextMenuKeys = new Map(); // menuItemId -> key
const audioListeners = new Map(); // listenerId -> { listenerId, tabId, frameId, ch, scriptId }
const onceAllowedConnect = new Map(); // `${scriptId}|${host}` -> expira (ms)
let shimPromise = null;
let menuRebuildQueued = false;
let menuRebuildPending = false;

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

// «Permitir archivos locales» (fileAccess: all | externals | off, predeterminado externals como en TM).
function fileAccessModeOf(mode) {
  const v = String(mode == null ? '' : mode).trim().toLowerCase();
  return v === 'all' || v === 'off' || v === 'externals' ? v : 'externals';
}

function isFileUrl(url) {
  return /^file:\/\//i.test(String(url || '').trim());
}

// ¿Permite el ajuste este contexto? Blood op 50 (FILE_ACCESS_DECIDE) con respaldo JS.
//   context: 'page' (ejecutar en páginas file://), 'externals' (@require/@resource locales),
//            'request' (petición GM a file://; declared = la URL es un @require/@resource del script).
function fileAccessAllowed(context, declared, mode) {
  const fm = fileAccessModeOf(mode === undefined ? currentFileAccess : mode);
  try {
    if (ScriptDeckCore && typeof ScriptDeckCore.fileAccessDecide === 'function') {
      return !!ScriptDeckCore.fileAccessDecide(fm, context, !!declared);
    }
  } catch (_) {
    /* respaldo JS */
  }
  if (fm === 'all') return true;
  if (fm === 'off') return false;
  if (context === 'page' || context === 'externals') return true;
  return context === 'request' && !!declared;
}

// Con «Permitir archivos locales: Desactivado» los scripts no se registran para páginas file://:
// se retiran los patrones file:// y <all_urls> se limita a *://*/* (http/https).
function filterFileAccessMatches(matches, fileMode) {
  const list = Array.isArray(matches) ? matches : [];
  if (fileAccessAllowed('page', false, fileMode)) return list.slice();
  const out = [];
  for (const p of list) {
    const raw = String(p || '');
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const rep = trimmed === '<all_urls>' ? '*://*/*' : /^file:\/\//i.test(trimmed) ? '' : raw;
    if (rep && out.indexOf(rep) === -1) out.push(rep);
  }
  return out;
}

// «Modo de inclusión de Userscript @include» (off/match/unsafe/default): condiciones efectivas de un script.
//   off     -> ignora @include por completo (solo @match / @exclude)
//   match   -> @include válidos como @match; los @include con /regex/ se ignoran
//   unsafe/default -> comportamiento clásico (patrones válidos + glob + regex)
// Además aplica «Permitir archivos locales» (fileAccess) sobre los patrones resultantes.
function effectiveConditions(s, mode, fileAccess) {
  const m = mode === 'off' || mode === 'match' || mode === 'unsafe' ? mode : 'default';
  const inc = s && Array.isArray(s.includes) ? s.includes : [];
  const rawMatches = s && Array.isArray(s.matches) ? s.matches : [];
  const regexIncludes = s && Array.isArray(s.regexIncludes) ? s.regexIncludes : [];
  if (m === 'unsafe' || m === 'default') return { matches: filterFileAccessMatches(rawMatches, fileAccess), regexIncludes: regexIncludes.slice() };
  if (m === 'match') return { matches: filterFileAccessMatches(rawMatches, fileAccess), regexIncludes: [] };
  // off: quitar los patrones de @include que se fusionaron en matches al guardar
  let valid = null;
  try {
    valid = (p) => ScriptDeckCore.validPattern(p);
  } catch (_) {
    valid = null;
  }
  const incValid = inc.filter((p) => !parseRegexLiteral(p) && (valid ? valid(p) : !!patternToRegex(p)));
  if (!incValid.length) return { matches: filterFileAccessMatches(rawMatches, fileAccess), regexIncludes: [] };
  const remove = {};
  for (const p of incValid) remove[p] = true;
  return { matches: filterFileAccessMatches(rawMatches.filter((p) => !remove[p]), fileAccess), regexIncludes: [] };
}

function matchesScript(s, url, matches) {
  const list = Array.isArray(matches) ? matches : s && Array.isArray(s.matches) ? s.matches : null;
  if (!url || !s || !Array.isArray(list)) return false;
  if (ScriptDeckCore.available()) {
    return list.some((p) => ScriptDeckCore.match(p, url));
  }
  return list.map(patternToRegex).filter(Boolean).some((re) => re.test(url));
}

function matchesAny(s, url) {
  if (!s || !url) return false;
  if (isFileUrl(url) && !fileAccessAllowed('page', false)) return false;
  const cond = effectiveConditions(s, currentIncludeMode);
  if (matchesScript(s, url, cond.matches)) return true;
  if ((currentIncludeMode === 'default' || currentIncludeMode === 'unsafe') && Array.isArray(s.includes) && ScriptDeckCore.available()) {
    return s.includes.some((p) => !parseRegexLiteral(p) && ScriptDeckCore.match(p, url));
  }
  return false;
}

// @include/@exclude con sintaxis regex (/patrón/ o /patrón/flags): Chrome no los acepta
// como match patterns, así que el script se registra con un patrón amplio (*://*/*) y
// una puerta JS (buildRegexGate) decide en tiempo de ejecución si debe correr.
function parseRegexLiteral(raw) {
  const s = String(raw || '').trim();
  if (s.length < 3 || s[0] !== '/') return null;
  const last = s.lastIndexOf('/');
  if (last <= 0) return null;
  const body = s.slice(1, last);
  const flags = s.slice(last + 1);
  if (!/^[a-z]*$/i.test(flags)) return null;
  try {
    return new RegExp(body, flags);
  } catch (_) {
    return null;
  }
}

function scriptMatchesUrl(s, url) {
  if (!s || !url) return false;
  for (const raw of s.regexExcludes || []) {
    const re = parseRegexLiteral(raw);
    if (re && re.test(url)) return false;
  }
  if (matchesAny(s, url)) return true;
  const cond = effectiveConditions(s, currentIncludeMode);
  for (const raw of cond.regexIncludes) {
    const re = parseRegexLiteral(raw);
    if (re && re.test(url)) return true;
  }
  return false;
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

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch (_) {
    return '';
  }
}

function bytesToBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexOf(buf) {
  const u = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < u.length; i++) out += u[i].toString(16).padStart(2, '0');
  return out;
}

async function sha256Hex(bytes) {
  const d = await crypto.subtle.digest('SHA-256', bytes);
  return hexOf(d);
}

// MD5 (para hashes SRI `#md5=` de Tampermonkey; WebCrypto no incluye MD5).
function md5Hex(bytes) {
  const K = new Array(64);
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
  ];
  const len = bytes.length;
  const paddedLen = (((len + 8) >>> 6) + 1) * 64;
  const msg = new Uint8Array(paddedLen);
  msg.set(bytes);
  msg[len] = 0x80;
  const bitsLow = (len * 8) >>> 0;
  const bitsHigh = Math.floor((len * 8) / 4294967296) >>> 0;
  msg[paddedLen - 8] = bitsLow & 0xff;
  msg[paddedLen - 7] = (bitsLow >>> 8) & 0xff;
  msg[paddedLen - 6] = (bitsLow >>> 16) & 0xff;
  msg[paddedLen - 5] = (bitsLow >>> 24) & 0xff;
  msg[paddedLen - 4] = bitsHigh & 0xff;
  msg[paddedLen - 3] = (bitsHigh >>> 8) & 0xff;
  msg[paddedLen - 2] = (bitsHigh >>> 16) & 0xff;
  msg[paddedLen - 1] = (bitsHigh >>> 24) & 0xff;
  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const M = new Uint32Array(16);
  const rol = (n, c) => ((n << c) | (n >>> (32 - c))) >>> 0;
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      M[i] = (msg[off + i * 4] | (msg[off + i * 4 + 1] << 8) | (msg[off + i * 4 + 2] << 16) | (msg[off + i * 4 + 3] << 24)) >>> 0;
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F;
      let g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rol(F, S[i])) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }
  let out = '';
  for (const x of [a0, b0, c0, d0]) {
    for (let i = 0; i < 4; i++) out += ((x >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
  }
  return out;
}

function splitUrlHash(raw) {
  const s = String(raw || '').trim();
  const i = s.indexOf('#');
  if (i === -1) return { url: s, hash: '' };
  return { url: s.slice(0, i), hash: s.slice(i + 1) };
}

async function verifySri(bytes, hashSpec) {
  const parts = String(hashSpec || '')
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const alg = part.slice(0, eq).trim().toLowerCase();
    const want = part.slice(eq + 1).trim().toLowerCase();
    let got = '';
    if (alg === 'sha256') got = await sha256Hex(bytes);
    else if (alg === 'md5') got = md5Hex(bytes);
    else continue;
    if (got !== want) return { ok: false, error: 'hash ' + alg + ' no coincide' };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Almacenamiento
// ---------------------------------------------------------------------------
// Cachés en memoria del service worker para rutas calientes (cada XHR, descarga, cookie o SD_GET_STATE):
// evitan leer chrome.storage.local una y otra vez. Se mantienen al día con las escrituras propias y con
// chrome.storage.onChanged (importaciones, otros contextos, pruebas...).
let scriptsCache = null;
let settingsCache = null;
let connectGrantsCache = null;

// Claves que nunca pueden ser ids de script (evitan polución de prototipos en mapas indexados por id).
const RESERVED_SCRIPT_IDS = ['__proto__', 'constructor', 'prototype'];
// Los mapas de scripts se guardan en objetos sin prototipo: así un id como «constructor» o
// «__proto__» (por ejemplo desde un respaldo importado) nunca resuelve a propiedades heredadas.
function safeScriptsMap(map) {
  const out = Object.create(null);
  if (map && typeof map === 'object') {
    for (const k of Object.keys(map)) {
      if (RESERVED_SCRIPT_IDS.indexOf(k) === -1) out[k] = map[k];
    }
  }
  return out;
}

async function getScriptsMap() {
  if (scriptsCache) return scriptsCache;
  try {
    const data = await chrome.storage.local.get(STORE_SCRIPTS);
    scriptsCache = safeScriptsMap(data && data[STORE_SCRIPTS]);
    return scriptsCache;
  } catch (_) {
    return safeScriptsMap(null);
  }
}

async function setScriptsMap(map) {
  const safe = safeScriptsMap(map);
  scriptsCache = safe;
  await chrome.storage.local.set({ [STORE_SCRIPTS]: safe });
}

async function getRuntime() {
  try {
    const data = await chrome.storage.local.get(STORE_RUNTIME);
    return data && data[STORE_RUNTIME] ? data[STORE_RUNTIME] : { apiAvailable: false, errors: {}, at: 0 };
  } catch (_) {
    return { apiAvailable: false, errors: {}, at: 0 };
  }
}

async function getConnectGrants() {
  if (connectGrantsCache) return connectGrantsCache;
  try {
    const data = await chrome.storage.local.get(STORE_CONNECT_GRANTS);
    connectGrantsCache = data && data[STORE_CONNECT_GRANTS] && typeof data[STORE_CONNECT_GRANTS] === 'object' ? data[STORE_CONNECT_GRANTS] : {};
    return connectGrantsCache;
  } catch (_) {
    return {};
  }
}

async function setConnectGrants(grants) {
  connectGrantsCache = grants && typeof grants === 'object' ? grants : {};
  await chrome.storage.local.set({ [STORE_CONNECT_GRANTS]: grants });
}

async function getConnectPrompts() {
  try {
    const data = await chrome.storage.local.get(STORE_CONNECT_PROMPTS);
    return Array.isArray(data && data[STORE_CONNECT_PROMPTS]) ? data[STORE_CONNECT_PROMPTS] : [];
  } catch (_) {
    return [];
  }
}

async function setConnectPrompts(prompts) {
  await chrome.storage.local.set({ [STORE_CONNECT_PROMPTS]: prompts });
}

let userBlacklist = []; // dominios vetados por el usuario (Ajustes → Seguridad)

function parseBlacklistHosts(text) {
  try {
    if (ScriptDeckCore && ScriptDeckCore.available && ScriptDeckCore.available()) {
      return ScriptDeckCore.parseHostList(String(text || ''));
    }
  } catch (_) {
    /* respaldo JS */
  }
  const list = String(text || '')
    .split(/[\s,;]+/)
    .map((h) =>
      h
        .trim()
        .toLowerCase()
        .replace(/^[a-z*]+:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/^[^@]*@/, '')
        .replace(/:\d+$/, '')
        .replace(/\*/g, '')
        .replace(/^\.+|\.+$/g, '')
    )
    .filter(Boolean);
  return uniqueStrings(list);
}

let currentSandboxMode = 'default'; // «Modo Sandbox» vigente (se actualiza con los ajustes)
let currentIncludeMode = 'default'; // «Modo de inclusión de Userscript @include» vigente (off/match/unsafe/default)
let currentFileAccess = 'externals'; // «Permitir archivos locales» vigente (all/externals/off)
let currentUiLang = 'es'; // idioma de la interfaz (para notificaciones y menú contextual del SW)

function applySettingsCache(st) {
  userBlacklist = parseBlacklistHosts(st && st.blacklist);
  currentSandboxMode = st && ['default', 'raw+', 'raw', 'dom'].indexOf(st.sandboxMode) !== -1 ? st.sandboxMode : 'default';
  currentIncludeMode = st && ['off', 'match', 'unsafe', 'default'].indexOf(st.includeMode) !== -1 ? st.includeMode : 'default';
  currentFileAccess = fileAccessModeOf(st && st.fileAccess);
  currentUiLang = st && (st.uiLang === 'en' || st.uiLang === 'pt' || st.uiLang === 'fr' || st.uiLang === 'de') ? st.uiLang : 'es';
  return st;
}

async function getSettings() {
  if (settingsCache) return settingsCache;
  try {
    const data = await chrome.storage.local.get(STORE_SETTINGS);
    settingsCache = applySettingsCache(Object.assign({}, DEFAULT_SETTINGS, data && data[STORE_SETTINGS] && typeof data[STORE_SETTINGS] === 'object' ? data[STORE_SETTINGS] : {}));
    return settingsCache;
  } catch (_) {
    return applySettingsCache(Object.assign({}, DEFAULT_SETTINGS));
  }
}

// Las escrituras de ajustes se serializan para que varios cambios seguidos (p. ej. varias casillas
// de Menú contextual) no se pisen entre sí al leer/modificar/escribir en paralelo.
let settingsSaveChain = Promise.resolve();
function saveSettings(patch) {
  const run = () => saveSettingsNow(patch);
  const next = settingsSaveChain.then(run, run);
  settingsSaveChain = next.then(
    () => {},
    () => {}
  );
  return next;
}

async function saveSettingsNow(patch) {
  const cur = await getSettings();
  const next = Object.assign({}, cur, patch || {});
  next.updateIntervalHours = Math.min(168, Math.max(1, Number(next.updateIntervalHours) || 12));
  next.trashMode = next.trashMode === 'permanent' ? 'permanent' : 'trash';
  // Configuración avanzada estilo Tampermonkey (acción, insignia, favicon, externos, búsqueda)
  next.userSearch = next.userSearch === 'action' ? 'action_menu' : ['off', 'click', 'action_menu', 'badge'].indexOf(next.userSearch) !== -1 ? next.userSearch : 'click';
  next.hideDisabledInPopup = !!next.hideDisabledInPopup;
  next.popupColumns = [1, 2, 3].indexOf(Number(next.popupColumns)) !== -1 ? Number(next.popupColumns) : 1;
  next.userscriptOrder = ['auto', 'position', 'name', 'enabled'].indexOf(next.userscriptOrder) !== -1 ? next.userscriptOrder : 'auto';
  next.badgeMode = ['off', 'active', 'alltime', 'running', 'running_unique'].indexOf(next.badgeMode) !== -1 ? next.badgeMode : 'alltime';
  next.badgeColor = /^#[0-9a-fA-F]{6}$/.test(String(next.badgeColor || '')) ? String(next.badgeColor) : '#ee3131';
  next.faviconService = ['google', 'duckduckgo', 'native'].indexOf(next.faviconService) !== -1 ? next.faviconService : 'native';
  next.updateDisabled = !!next.updateDisabled;
  {
    const iv = Number(next.externalsInterval);
    next.externalsInterval = iv === 1 || (Number.isFinite(iv) && iv >= 60000) ? Math.min(iv, 2678400000) : 0;
  }
  // Notificaciones de actualizacion, menu contextual y CSS Personalizado (normalizados en Blood, op 35).
  {
    let no = null;
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.notifyOpts === 'function') {
        no = ScriptDeckCore.notifyOpts([next.updateNotification, next.updateHideAfter, next.silentScriptUpdate, next.contextMenuEnabled, next.contextMenuScripts, next.contextMenuCommands, next.userCss]);
      }
    } catch (_) {
      no = null;
    }
    if (no && typeof no === 'object') {
      next.updateNotification = no.updateNotification;
      next.updateHideAfter = Number(no.updateHideAfter) || 0;
      next.silentScriptUpdate = !!no.silentScriptUpdate;
  next.slowScriptNotify = !(next.slowScriptNotify === false || next.slowScriptNotify === 0 || next.slowScriptNotify === '0' || next.slowScriptNotify === 'false');
  next.slowScriptMs = Math.min(60000, Math.max(100, Number(next.slowScriptMs) || 1000));
      next.contextMenuEnabled = !!no.contextMenuEnabled;
      next.contextMenuScripts = !!no.contextMenuScripts;
      next.contextMenuCommands = !!no.contextMenuCommands;
      next.userCss = String(no.userCss || '');
    }
  }
  // Seguridad avanzada (filtro de pagina, @connect, cookies, SRI y sandbox) normalizada en Blood (op 40).
  {
    let so = null;
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.securityOpts === 'function') {
        so = ScriptDeckCore.securityOpts([next.pageFilterMode, next.pageWhitelist, next.pageBlacklist, next.connectMode, next.cookieAccess, next.sriMode, next.sandboxMode, next.includeMode]);
      }
    } catch (_) {
      so = null;
    }
    if (so && typeof so === 'object') {
      next.pageFilterMode = so.pageFilterMode;
      next.pageWhitelist = String(so.pageWhitelist || '');
      next.pageBlacklist = String(so.pageBlacklist || '');
      next.connectMode = so.connectMode;
      next.cookieAccess = so.cookieAccess;
      next.sriMode = so.sriMode;
      next.sandboxMode = so.sandboxMode;
      next.includeMode = so.includeMode;
    }
  }
  // Descargas (Modo de Descarga y lista blanca de extensiones) normalizadas en Blood (op 45).
  {
    let dlo = null;
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.downloadsOpts === 'function') {
        dlo = ScriptDeckCore.downloadsOpts([next.downloadsMode, next.downloadWhitelist]);
      }
    } catch (_) {
      dlo = null;
    }
    if (dlo && typeof dlo === 'object') {
      next.downloadsMode = dlo.downloadsMode;
      next.downloadWhitelist = String(dlo.downloadWhitelist || '');
    }
  }
  // Permitir archivos locales (all / externals / off) normalizado en Blood (op 49).
  {
    let fa = null;
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.fileAccessOpts === 'function') fa = ScriptDeckCore.fileAccessOpts(next.fileAccess);
    } catch (_) {
      fa = null;
    }
    next.fileAccess = ['all', 'externals', 'off'].indexOf(fa) !== -1 ? fa : 'externals';
  }
  // Verificación en Lista Negra manual (fuente y patrones) normalizada en Blood (op 47).
  {
    let blo = null;
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.blacklistOpts === 'function') {
        blo = ScriptDeckCore.blacklistOpts([next.blacklistSource, next.requireBlacklist]);
      }
    } catch (_) {
      blo = null;
    }
    if (blo && typeof blo === 'object') {
      next.blacklistSource = blo.blacklistSource;
      next.requireBlacklist = String(blo.requireBlacklist || '');
    }
  }
  // Idioma de la interfaz para notificaciones y menú del SW (es/en/pt/fr/de).
  next.uiLang = next.uiLang === 'en' || next.uiLang === 'pt' || next.uiLang === 'fr' || next.uiLang === 'de' ? next.uiLang : 'es';
  next.webdavAutoSync = next.webdavAutoSync === true || next.webdavAutoSync === 1 || next.webdavAutoSync === '1' || next.webdavAutoSync === 'true';
  applySettingsCache(next);
  settingsCache = next;
  await chrome.storage.local.set({ [STORE_SETTINGS]: next });
  if (cur.updateIntervalHours !== next.updateIntervalHours) setupUpdateAlarm(next).catch(() => {});
  // El menú contextual solo depende de sus 3 casillas: no se reconstruye en cada guardado de ajustes.
  if (cur.contextMenuEnabled !== next.contextMenuEnabled || cur.contextMenuScripts !== next.contextMenuScripts || cur.contextMenuCommands !== next.contextMenuCommands || cur.uiLang !== next.uiLang) {
    scheduleMenuRebuild();
  }
  return next;
}

// ¿La URL está en la «Lista negra manual» (userscripts y @require/@resource)? Delega en Blood (op 48).
async function urlBlacklisted(url) {
  const u = String(url || '').trim();
  if (!u) return false;
  try {
    const st = await getSettings();
    if (!st || st.blacklistSource === 'off' || !st.requireBlacklist) return false;
    if (ScriptDeckCore && typeof ScriptDeckCore.blacklistMatch === 'function') {
      return !!ScriptDeckCore.blacklistMatch(st.blacklistSource, st.requireBlacklist, u);
    }
  } catch (_) {
    /* respaldo: permitir */
  }
  return false;
}

// Traducción en el service worker (notificaciones, menú contextual): usa el idioma de la interfaz
// guardado en ajustes (uiLang) y el catálogo del núcleo Blood; si no hay núcleo o idioma, devuelve el texto.
function trSw(text) {
  const s = String(text == null ? '' : text);
  if (!s || currentUiLang === 'es') return s;
  try {
    if (ScriptDeckCore && typeof ScriptDeckCore.translate === 'function') {
      const out = ScriptDeckCore.translate(currentUiLang, s);
      if (out) return out;
    }
  } catch (_) {
    /* respaldo: texto original */
  }
  return s;
}

function trSwFmt(template, ...args) {
  let out = trSw(template);
  for (let i = 0; i < args.length; i++) {
    const v = args[i] === undefined || args[i] === null ? '' : String(args[i]);
    out = out.replace(new RegExp('\\{' + i + '\\}', 'g'), function () { return v; });
  }
  return out;
}

// Notificacion con auto-cierre opcional (0 = nunca). Devuelve el id.
const notificationTimers = new Map();
async function showTimedNotification(id, options, hideAfterMs) {
  if (!chrome.notifications) return id;
  try {
    await chrome.notifications.create(id, Object.assign({ type: 'basic', iconUrl: chrome.runtime.getURL(DEFAULT_ICON), title: 'Tampermonkey', silent: true }, options || {}));
  } catch (_) {
    return id;
  }
  const ms = Math.max(0, Number(hideAfterMs) || 0);
  if (ms > 0) {
    try {
      const timer = setTimeout(() => {
        notificationTimers.delete(id);
        try {
          chrome.notifications.clear(id);
        } catch (_) {
          /* noop */
        }
      }, ms);
      notificationTimers.set(id, timer);
    } catch (_) {
      /* noop */
    }
  }
  return id;
}

// ---------------------------------------------------------------------------
// Despliegue gestionado (chrome.storage.managed): ajustes forzados, scripts
// forzados y lista negra de dominios (blockedHosts).
// ---------------------------------------------------------------------------
let managedPolicy = {
  active: false,
  settings: {},
  forceScripts: 0,
  blockedHosts: [],
  disableScriptEditing: false,
  disableScriptDelete: false,
  appliedAt: 0,
  errors: []
};

async function readManagedRaw() {
  try {
    if (!chrome.storage || !chrome.storage.managed || typeof chrome.storage.managed.get !== 'function') return {};
    const raw = await chrome.storage.managed.get(null);
    return raw && typeof raw === 'object' ? raw : {};
  } catch (_) {
    return {};
  }
}

function normalizeManagedPolicy(raw) {
  const out = { active: false, settings: {}, forceScripts: [], blockedHosts: [], disableScriptEditing: false, disableScriptDelete: false };
  if (!raw || typeof raw !== 'object') return out;
  const keys = ['settings', 'forceScripts', 'blockedHosts', 'disableScriptEditing', 'disableScriptDelete'];
  out.active = keys.some((k) => raw[k] !== undefined && raw[k] !== null);
  if (raw.settings && typeof raw.settings === 'object') {
    const s = raw.settings;
    if (typeof s.autoReload === 'boolean') out.settings.autoReload = s.autoReload;
    if (typeof s.urlDetection === 'boolean') out.settings.urlDetection = s.urlDetection;
    if (typeof s.checkUpdatesOnStart === 'boolean') out.settings.checkUpdatesOnStart = s.checkUpdatesOnStart;
    if (Number.isFinite(Number(s.updateIntervalHours))) out.settings.updateIntervalHours = Math.min(168, Math.max(1, Math.round(Number(s.updateIntervalHours))));
    if (s.trashMode === 'trash' || s.trashMode === 'permanent') out.settings.trashMode = s.trashMode;
  }
  if (Array.isArray(raw.forceScripts)) {
    for (const item of raw.forceScripts) {
      const src = typeof item === 'string' ? item : item && typeof item.source === 'string' ? item.source : '';
      if (src && src.trim()) out.forceScripts.push({ source: src, enabled: !(item && typeof item === 'object' && item.enabled === false) });
    }
  }
  if (Array.isArray(raw.blockedHosts)) {
    out.blockedHosts = uniqueStrings(
      raw.blockedHosts
        .map((h) =>
          String(h || '')
            .trim()
            .toLowerCase()
            .replace(/^[a-z*]+:\/\//, '')
            .replace(/\/.*$/, '')
            .replace(/^[^@]*@/, '')
            .replace(/:\d+$/, '')
            .replace(/^\*\./, '')
            .replace(/^\.+|\.+$/g, '')
        )
        .filter(Boolean)
    );
  }
  out.disableScriptEditing = raw.disableScriptEditing === true;
  out.disableScriptDelete = raw.disableScriptDelete === true;
  return out;
}

function managedPatternHost(pattern) {
  try {
    if (ScriptDeckCore && ScriptDeckCore.available && ScriptDeckCore.available()) {
      return ScriptDeckCore.patternHost(String(pattern || ''));
    }
  } catch (_) {
    /* respaldo JS */
  }
  const p = String(pattern || '').trim();
  if (!p || p === '<all_urls>') return '';
  const m = /^[a-z*]+:\/\/([^/?#]*)/i.exec(p);
  if (!m) return '';
  let a = m[1].replace(/^[^@]*@/, '').replace(/:\d+$/, '');
  if (!a || a === '*') return '';
  a = a.replace(/\*/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').toLowerCase();
  return /[a-z0-9]/.test(a) ? a : '';
}

function isHostBlocked(host) {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  const all = [].concat((managedPolicy && managedPolicy.blockedHosts) || [], userBlacklist || []);
  if (!all.length) return false;
  try {
    if (ScriptDeckCore && ScriptDeckCore.available && ScriptDeckCore.available()) {
      return ScriptDeckCore.hostBlocked(h, all.join('\n'));
    }
  } catch (_) {
    /* respaldo JS */
  }
  return all.some((b) => h === b || h.endsWith('.' + b));
}

function filterMatchesByPolicy(matches) {
  const list = Array.isArray(matches) ? matches : [];
  const hosts = uniqueStrings([].concat((managedPolicy && managedPolicy.blockedHosts) || [], userBlacklist || []));
  if (!hosts.length) return list;
  try {
    if (ScriptDeckCore && ScriptDeckCore.available && ScriptDeckCore.available()) {
      return ScriptDeckCore.filterMatches(list, hosts.join('\n'));
    }
  } catch (_) {
    /* respaldo JS */
  }
  return list.filter((p) => {
    const h = managedPatternHost(p);
    return !h || !isHostBlocked(h);
  });
}

async function applyManagedPolicy(raw, options) {
  const opts = options || {};
  const policy = normalizeManagedPolicy(raw);
  const errors = [];
  managedPolicy = {
    active: policy.active,
    settings: policy.settings,
    forceScripts: policy.forceScripts.length,
    blockedHosts: policy.blockedHosts,
    disableScriptEditing: policy.disableScriptEditing,
    disableScriptDelete: policy.disableScriptDelete,
    appliedAt: Date.now(),
    errors
  };
  const forceList = policy.forceScripts;
  let changed = false;
  if (policy.active) {
    if (Object.keys(policy.settings).length) {
      try {
        const cur = await getSettings();
        let diff = false;
        for (const k of Object.keys(policy.settings)) {
          if (cur[k] !== policy.settings[k]) diff = true;
        }
        if (diff) {
          const next = await saveSettings(policy.settings);
          setupUpdateAlarm(next).catch(() => {});
          changed = true;
        }
      } catch (e) {
        errors.push('settings: ' + errText(e));
      }
    }
    try {
      if (!opts.skipScripts) {
        await ScriptDeckCore.ready;
        const scripts = await getScriptsMap();
        const keepKeys = [];
        for (const item of forceList) {
          let meta = null;
          try {
            meta = ScriptDeckCore.parseMeta(item.source);
          } catch (_) {
            meta = null;
          }
          if (!meta || !meta.ok) {
            errors.push('forceScripts: cabecera de usuarioscript inválida');
            continue;
          }
          const key = (meta.namespace || '') + '::' + meta.name;
          keepKeys.push(key);
          let existing = null;
          for (const s of Object.values(scripts)) {
            if (s.managed && s.managedKey === key) {
              existing = s;
              break;
            }
          }
          if (existing && existing.source === item.source && !!existing.enabled === !!item.enabled) continue;
          let res;
          try {
            res = await saveScript({
              id: existing ? existing.id : 'managed-new',
              source: item.source,
              language: 'auto',
              fileName: existing ? existing.fileName || '' : '',
              enabled: item.enabled,
              fromUpdate: true,
              fromManaged: true
            });
          } catch (e) {
            res = { ok: false, errors: [errText(e)] };
          }
          if (!res || !res.ok) {
            errors.push('forceScripts ' + meta.name + ': ' + ((res && res.errors && res.errors[0]) || 'error'));
            continue;
          }
          const map = await getScriptsMap();
          const rec = map[res.id];
          if (rec) {
            rec.managed = true;
            rec.managedKey = key;
            if (existing && Array.isArray(existing.userTags)) rec.userTags = existing.userTags;
            map[res.id] = rec;
            await setScriptsMap(map);
            changed = true;
          }
        }
        const map2 = await getScriptsMap();
        for (const s of Object.values(map2)) {
          if (s.managed && keepKeys.indexOf(s.managedKey || '') === -1) {
            await deleteScript(s.id, true, { internal: true });
            changed = true;
          }
        }
      }
    } catch (e) {
      errors.push('forceScripts: ' + errText(e));
    }
  }
  managedPolicy.errors = errors;
  try {
    await chrome.storage.local.set({
      [STORE_MANAGED]: {
        active: managedPolicy.active,
        settings: managedPolicy.settings,
        forceScripts: managedPolicy.forceScripts,
        blockedHosts: managedPolicy.blockedHosts,
        disableScriptEditing: managedPolicy.disableScriptEditing,
        disableScriptDelete: managedPolicy.disableScriptDelete,
        appliedAt: managedPolicy.appliedAt,
        errors: errors.slice()
      }
    });
  } catch (_) {
    /* noop */
  }
  if (changed || opts.forceSync !== false) {
    try {
      await syncAll();
    } catch (_) {
      /* noop */
    }
  }
  return managedPolicy;
}

// ---------------------------------------------------------------------------
// MCP: conexión WebSocket con tools/scriptdeck-mcp.mjs y herramientas
// ---------------------------------------------------------------------------
async function saveMcpStatus() {
  try {
    await chrome.storage.local.set({ [STORE_MCP_STATUS]: { connected: !!mcpStatus.connected, port: mcpStatus.port || 0, lastError: mcpStatus.lastError || '', at: Date.now() } });
  } catch (_) {
    /* noop */
  }
}

function scheduleMcpReconnect(code) {
  if (mcpReconnectTimer) clearTimeout(mcpReconnectTimer);
  mcpReconnectTimer = setTimeout(() => {
    mcpReconnectTimer = null;
    if (!mcpManualStop && !mcpSocket) connectMcp(code).catch(() => {});
  }, 4000);
}

function parseMcpCode(code) {
  const s = String(code || '').trim();
  const m = /^([0-9a-z]+)-([0-9a-f]{8,64})$/i.exec(s);
  if (!m) return null;
  const port = 1024 + parseInt(m[1], 36);
  if (!(port > 1024 && port < 65536)) return null;
  return { code: s, port, token: m[2].toLowerCase() };
}

async function handleMcpTool(tool, args) {
  await ScriptDeckCore.ready;
  const scripts = await getScriptsMap();
  if (tool === 'list') {
    const q = String((args && args.query) || '').toLowerCase();
    let list = Object.values(scripts).map(summarize);
    if (q) list = list.filter((s) => (s.id + ' ' + s.name + ' ' + (s.description || '') + ' ' + (s.matches || []).join(' ')).toLowerCase().indexOf(q) !== -1);
    list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return {
      count: list.length,
      scripts: list.map((s) => ({ id: s.id, name: s.name, version: s.version, enabled: s.enabled, world: s.world, language: s.language, kind: s.kind, matches: s.matches, description: s.description, updatedAt: s.updatedAt }))
    };
  }
  if (tool === 'get') {
    const rec = scripts[args && args.id];
    if (!rec) throw new Error('script desconocido: ' + ((args && args.id) || ''));
    const out = Object.assign({}, rec);
    delete out.resourceData;
    delete out.requiresCode;
    delete out.remoteSourceAtInstall;
    return { script: out };
  }
  if (tool === 'put') {
    const src = String((args && args.source) || '');
    if (!src.trim()) throw new Error('falta source');
    const payload = { source: src, language: (args && args.language) || 'auto', fileName: (args && args.fileName) || '', enabled: !args || args.enabled !== false };
    if (args && args.sourceUrl) payload.sourceUrl = String(args.sourceUrl);
    const res = await saveScript(payload);
    if (!res.ok) throw new Error((res.errors || [res.error || 'error']).join(' '));
    return { ok: true, id: res.id, script: res.script, warnings: res.warnings, registrationError: res.registrationError || '' };
  }
  if (tool === 'patch') {
    const rec = scripts[args && args.id];
    if (!rec) throw new Error('script desconocido: ' + ((args && args.id) || ''));
    const source = args.source !== undefined ? String(args.source) : rec.source;
    const res = await saveScript({
      id: rec.id,
      source,
      language: args.language || rec.languageMode || 'auto',
      worldMode: args.worldMode || rec.worldMode || 'auto',
      enabled: args.enabled !== undefined ? !!args.enabled : rec.enabled,
      sourceUrl: rec.sourceUrl || undefined,
      fileName: rec.fileName || ''
    });
    if (!res.ok) throw new Error((res.errors || [res.error || 'error']).join(' '));
    return { ok: true, id: res.id, version: res.script.version, warnings: res.warnings, registrationError: res.registrationError || '' };
  }
  if (tool === 'delete') {
    const rec = scripts[args && args.id];
    if (!rec) throw new Error('script desconocido: ' + ((args && args.id) || ''));
    const res = await deleteScript(args.id, !!(args && args.permanent));
    return { ok: true, id: args.id, deleted: !!res.deleted, trashed: !!res.trashed };
  }
  if (tool === 'validate') {
    const source = String((args && args.source) || '');
    const meta = ScriptDeckCore.parseMeta(source);
    const out = {
      ok: !!(meta && meta.ok),
      name: meta ? meta.name : '',
      version: meta ? meta.version : '',
      description: meta ? meta.description : '',
      matches: meta ? meta.matches : [],
      grants: meta ? meta.grants : [],
      connects: meta ? meta.connects : [],
      requires: meta ? meta.requires : [],
      resources: meta ? meta.resources : [],
      world: meta ? meta.world : '',
      runAt: meta ? meta.runAt : '',
      tags: meta ? meta.tags : [],
      antifeatures: meta ? meta.antifeatures : [],
      errors: meta ? meta.errors : ['sin metadatos'],
      warnings: meta ? meta.warnings : []
    };
    const lang = (args && args.language) || (meta && meta.language) || 'javascript';
    out.language = lang;
    if (lang === 'typescript') out.compiled = ScriptDeckCore.transpileTS(source) !== null;
    else if (lang === 'scss') out.compiled = ScriptDeckCore.transpileSCSS(source) !== null;
    else out.compiled = true;
    return out;
  }
  if (tool === 'compile') {
    const r = ScriptDeckCore.compile((args && args.language) || '', (args && args.source) || '');
    if (!r.ok) throw new Error(r.error || 'error de compilación');
    return { ok: true, language: r.language, transpiled: !!r.transpiled, output: r.output };
  }
  throw new Error('herramienta desconocida: ' + tool);
}

function connectMcp(code) {
  return new Promise((resolve) => {
    const parsed = parseMcpCode(code);
    if (!parsed) {
      resolve({ ok: false, error: 'Código de conexión no válido (formato: puerto-token, p. ej. k3x9-a1b2c3d4e5f6a7b8)' });
      return;
    }
    mcpManualStop = false;
    if (mcpReconnectTimer) {
      clearTimeout(mcpReconnectTimer);
      mcpReconnectTimer = null;
    }
    if (mcpSocket) {
      try {
        mcpSocket.close();
      } catch (_) {
        /* noop */
      }
      mcpSocket = null;
    }
    let ws;
    try {
      ws = new WebSocket('ws://127.0.0.1:' + parsed.port + '/?token=' + encodeURIComponent(parsed.token));
    } catch (e) {
      resolve({ ok: false, error: 'No se pudo abrir el WebSocket: ' + errText(e) });
      return;
    }
    mcpSocket = ws;
    mcpStatus = { connected: false, port: parsed.port, lastError: '' };
    ws.onopen = () => {
      if (mcpSocket !== ws) return;
      mcpStatus = { connected: true, port: parsed.port, lastError: '' };
      saveMcpStatus();
    };
    ws.onmessage = async (ev) => {
      if (mcpSocket !== ws) return;
      let req;
      try {
        req = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
      } catch (_) {
        return;
      }
      if (!req || typeof req !== 'object') return;
      if (req.type === 'ping') {
        try {
          ws.send(JSON.stringify({ type: 'pong' }));
        } catch (_) {
          /* noop */
        }
        return;
      }
      if (req.id === undefined) return;
      try {
        const result = await handleMcpTool(String(req.tool || ''), req.args && typeof req.args === 'object' ? req.args : {});
        ws.send(JSON.stringify({ id: req.id, ok: true, result: result === undefined ? { ok: true } : result }));
      } catch (e) {
        try {
          ws.send(JSON.stringify({ id: req.id, ok: false, error: errText(e) }));
        } catch (_) {
          /* noop */
        }
      }
    };
    ws.onerror = () => {
      if (mcpSocket !== ws) return;
      mcpStatus.connected = false;
      mcpStatus.lastError = 'no se pudo conectar al servidor MCP (¿está en marcha tools/scriptdeck-mcp.mjs?)';
      saveMcpStatus();
    };
    ws.onclose = () => {
      if (mcpSocket !== ws) return;
      mcpSocket = null;
      mcpStatus.connected = false;
      if (!mcpStatus.lastError) mcpStatus.lastError = 'conexión cerrada';
      saveMcpStatus();
      if (!mcpManualStop) {
        getSettings()
          .then((st) => {
            if (st.mcpCode && st.mcpCode === parsed.code) scheduleMcpReconnect(parsed.code);
          })
          .catch(() => {});
      }
    };
    resolve({ ok: true, code: parsed.code, port: parsed.port });
  });
}

function disconnectMcp() {
  mcpManualStop = true;
  if (mcpReconnectTimer) {
    clearTimeout(mcpReconnectTimer);
    mcpReconnectTimer = null;
  }
  if (mcpSocket) {
    try {
      mcpSocket.close();
    } catch (_) {
      /* noop */
    }
    mcpSocket = null;
  }
  mcpStatus = { connected: false, port: 0, lastError: '' };
  saveMcpStatus();
  return { ok: true };
}

async function getTrash() {
  try {
    const data = await chrome.storage.local.get(STORE_TRASH);
    return Array.isArray(data && data[STORE_TRASH]) ? data[STORE_TRASH] : [];
  } catch (_) {
    return [];
  }
}

async function setTrash(list) {
  await chrome.storage.local.set({ [STORE_TRASH]: (list || []).slice(-40) });
}

async function getUpdates() {
  try {
    const data = await chrome.storage.local.get(STORE_UPDATES);
    return data && data[STORE_UPDATES] && typeof data[STORE_UPDATES] === 'object' ? data[STORE_UPDATES] : {};
  } catch (_) {
    return {};
  }
}

async function setUpdates(map) {
  await chrome.storage.local.set({ [STORE_UPDATES]: map || {} });
}

async function getStats() {
  try {
    const data = await chrome.storage.local.get(STORE_STATS);
    return data && data[STORE_STATS] && typeof data[STORE_STATS] === 'object' ? data[STORE_STATS] : {};
  } catch (_) {
    return {};
  }
}

async function setStats(map) {
  await chrome.storage.local.set({ [STORE_STATS]: map || {} });
}

// Actualiza el mapa de estadísticas de forma serializada: varios SD_SCRIPT_RUN / SD_SCRIPT_TIME de la
// misma carga de página pueden llegar a la vez y, sin cola, la última escritura pisaría a las demás.
let statsWriteChain = Promise.resolve();
function updateStats(mutator) {
  statsWriteChain = statsWriteChain
    .then(async () => {
      const stats = await getStats();
      const res = mutator(stats);
      await setStats(stats);
      return res;
    })
    .catch(() => null);
  return statsWriteChain;
}

let gmValuesCache = null; // espejo de los valores GM por script (para el visor, respaldos y META.gmLegacy)
async function getGmValues() {
  try {
    const data = await chrome.storage.local.get(STORE_GM_VALUES);
    gmValuesCache = data && data[STORE_GM_VALUES] && typeof data[STORE_GM_VALUES] === 'object' ? data[STORE_GM_VALUES] : {};
    return gmValuesCache;
  } catch (_) {
    return gmValuesCache || {};
  }
}

async function setGmValues(map) {
  gmValuesCache = map && typeof map === 'object' ? map : {};
  await chrome.storage.local.set({ [STORE_GM_VALUES]: map || {} });
}

// Serializa las sincronizaciones de almacenamiento GM: varias instantáneas del mismo
// script pueden llegar a la vez (al iniciar y tras cada GM_setValue) y un
// leer-modificar-escribir concurrente podría dejar la instantánea más antigua.
let gmSyncChain = Promise.resolve();
function queueGmSync(task) {
  const run = gmSyncChain.then(task, task);
  gmSyncChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function effectiveRunAt(s) {
  const o = s.runAtOverride;
  if (o && o !== 'auto') return o;
  return s.runAt || 'document_start';
}

function effectiveWorld(s) {
  if (s.kind === 'style') return 'USER_SCRIPT';
  if (s.worldMode === 'main') return 'MAIN';
  if (s.worldMode === 'isolated') return 'USER_SCRIPT';
  // «Modo Sandbox» global (Configuración > Seguridad): raw/raw+ fuerzan sin sandbox (MAIN); dom fuerza DOM (aislado).
  if (currentSandboxMode === 'raw' || currentSandboxMode === 'raw+') return 'MAIN';
  if (currentSandboxMode === 'dom') return 'USER_SCRIPT';
  return s.worldAuto || s.world || 'USER_SCRIPT';
}

function installPageUrl(targetUrl) {
  return chrome.runtime.getURL('install.html') + '?url=' + encodeURIComponent(targetUrl || '');
}

function mergedTags(s) {
  const header = Array.isArray(s && s.tags) ? s.tags : [];
  const user = Array.isArray(s && s.userTags) ? s.userTags : [];
  try {
    if (ScriptDeckCore && ScriptDeckCore.available && ScriptDeckCore.available()) {
      return ScriptDeckCore.mergeTags(header, user);
    }
  } catch (_) {
    /* respaldo JS */
  }
  return uniqueStrings([].concat(header, user));
}

function summarize(s) {
  return {
    id: s.id,
    name: s.name,
    namespace: s.namespace || '',
    version: s.version || '0.0.0',
    description: s.description || '',
    author: s.author || '',
    homepage: s.homepage || '',
    support: s.support || '',
    download: s.download || '',
    update: s.update || '',
    icon: s.icon || '',
    icon64: s.icon64 || '',
    copyright: s.copyright || '',
    website: s.website || '',
    source: s.source || '',
    tags: mergedTags(s),
    antifeatures: s.antifeatures || [],
    matches: s.matches || [],
    includes: s.includes || [],
    excludes: s.excludes || [],
    excludeMatches: s.excludeMatches || [],
    runAt: s.runAt || 'document_start',
    runAtRaw: s.runAtRaw || '',
    regexIncludes: s.regexIncludes || [],
    regexExcludes: s.regexExcludes || [],
    runIn: s.runIn || [],
    allFrames: !!s.allFrames,
    noframes: !!s.noframes,
    world: effectiveWorld(s),
    worldMode: s.worldMode || 'auto',
    runAtOverride: s.runAtOverride || 'auto',
    checkUpdates: s.checkUpdates !== false,
    localModified: !!s.localModified,
    sandbox: s.sandbox || '',
    unwrap: !!s.unwrap,
    kind: s.kind || 'script',
    language: s.language || 'javascript',
    languageMode: s.languageMode || 'auto',
    grants: s.grants || [],
    connects: s.connects || [],
    requires: s.requires || [],
    resourcesList: s.resourcesList || [],
    fileName: s.fileName || '',
    enabled: !!s.enabled,
    installedAt: s.installedAt || 0,
    updatedAt: s.updatedAt || 0,
    warnings: s.warnings || [],
    size: String(s.source || '').length,
    managed: !!s.managed,
    managedKey: s.managedKey || ''
  };
}

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------
async function updateBadge(tabId, url) {
  try {
    const scripts = Object.values(await getScriptsMap());
    let active = 0;
    const stBadge = await getSettings();
    const paused = stBadge.globalEnabled === false;
    const blockedHost = isHostBlocked(hostOf(url)) || paused;
    if (!blockedHost) {
      for (const s of scripts) {
        if (s.enabled && effectiveRunAt(s) !== 'context-menu' && scriptMatchesUrl(s, url)) active++;
      }
    }
    // «Información de la insignia del icono» (Configuración → Menú de Acciones), calculada en Blood 2.9+.
    const mode = ['off', 'active', 'alltime', 'running', 'running_unique'].indexOf(stBadge.badgeMode) !== -1 ? stBadge.badgeMode : 'alltime';
    let totalRuns = 0;
    if (mode === 'alltime') {
      const stats = await getStats();
      for (const s of scripts) totalRuns += Math.max(0, Number((stats[s.id] || {}).runs) || 0);
    }
    let text = '';
    if (ScriptDeckCore && typeof ScriptDeckCore.badgeText === 'function') {
      text = ScriptDeckCore.badgeText(mode, active, active, totalRuns, blockedHost);
    } else if (!blockedHost) {
      if (mode === 'active') text = active > 0 ? ' ' : '';
      else if (mode === 'running') text = active > 0 ? String(active) : '';
      else if (mode === 'running_unique') text = active > 0 ? String(active) : '';
      else if (mode === 'alltime') text = totalRuns > 0 ? String(totalRuns) : '';
    }
    if (typeof text !== 'string') text = '';
    await chrome.action.setBadgeText({ tabId, text });
    if (text) {
      const color = /^#[0-9a-fA-F]{6}$/.test(String(stBadge.badgeColor || '')) ? stBadge.badgeColor : '#ee3131';
      await chrome.action.setBadgeBackgroundColor({ tabId, color });
      if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ tabId, color: '#ffffff' });
    }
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
      const [core, main, user] = await Promise.all([
        fetch(chrome.runtime.getURL('gm-core.js')).then((r) => r.text()),
        fetch(chrome.runtime.getURL('transport-main.js')).then((r) => r.text()),
        fetch(chrome.runtime.getURL('transport-user.js')).then((r) => r.text())
      ]);
      return { main: main + '\n;\n' + core, user: user + '\n;\n' + core };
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
    token: scriptTokenFor(s.id),
    name: s.name,
    namespace: s.namespace || 'scriptdeck',
    version: s.version || '0.0.0',
    description: s.description || '',
    author: s.author || '',
    license: s.license || '',
    homepage: s.homepage || '',
    support: s.support || '',
    download: s.download || '',
    update: s.update || '',
    icon: s.icon || '',
    icon64: s.icon64 || '',
    tags: mergedTags(s),
    antifeatures: s.antifeatures || [],
    matches: s.matches || [],
    includes: s.includes || [],
    excludes: s.excludes || [],
    connects: s.connects || [],
    grants: s.grants || [],
    requires: s.requires || [],
    resourcesList: s.resourcesList || [],
    resourceData: s.resourceData || {},
    resourceMime: s.resourceMime || {},
    runAt: s.runAt || 'document_start',
    runAtRaw: s.runAtRaw || s.runAt || '',
    regexIncludes: s.regexIncludes || [],
    regexExcludes: s.regexExcludes || [],
    documentBody: effectiveRunAt(s) === 'document_body',
    noframes: !!s.noframes,
    unwrap: !!s.unwrap,
    sandbox: s.sandbox || '',
    world: s.world || 'USER_SCRIPT',
    rawHeader: s.rawHeader || '',
    gmLegacy: (gmValuesCache && gmValuesCache[s.id]) || {},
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

function buildRegexGate(s, body) {
  const inc = (s.regexIncludes || []).filter((p) => parseRegexLiteral(p));
  const exc = (s.regexExcludes || []).filter((p) => parseRegexLiteral(p));
  if (!inc.length && !exc.length) return '';
  const own = [];
  for (const p of s.matches || []) {
    const re = patternToRegex(p);
    if (re) own.push(re.source);
  }
  const blocked = uniqueStrings([].concat((managedPolicy && managedPolicy.blockedHosts) || [], userBlacklist || []));
  const g = JSON.stringify({ own, inc, exc, blocked });
  return (
    '(function(){var __g=' + g + ';var __u=String(location.href);var __h=String(location.hostname||"").toLowerCase();' +
    'for(var __b=0;__b<__g.blocked.length;__b++){var __bh=__g.blocked[__b];if(__h===__bh||__h.slice(-(__bh.length+1))==="."+__bh)return;}' +
    'function __mk(src){var t=String(src);var m=/^\\/(.*)\\/([a-z]*)$/.exec(t);try{if(m&&m[1]!=="")return new RegExp(m[1],m[2]);return new RegExp(t,"i");}catch(e){return null;}}' +
    'var __ok=false,__i,__re;' +
    'for(__i=0;__i<__g.own.length;__i++){__re=__mk(__g.own[__i]);if(__re&&__re.test(__u)){__ok=true;break;}}' +
    'if(!__ok){for(__i=0;__i<__g.inc.length;__i++){__re=__mk(__g.inc[__i]);if(__re&&__re.test(__u)){__ok=true;break;}}}' +
    'if(!__ok)return;' +
    'for(__i=0;__i<__g.exc.length;__i++){__re=__mk(__g.exc[__i]);if(__re&&__re.test(__u))return;}\n' +
    body +
    '\n})();\n'
  );
}

function wrapDocumentBody(code) {
  return (
    '(function(){function __sdBody(fn){if(document.body){fn();return;}var done=false;function go(){if(done||!document.body)return;done=true;try{if(mo)mo.disconnect();}catch(e){}try{document.removeEventListener("DOMContentLoaded",go);}catch(e){}fn();}var mo=null;try{mo=new MutationObserver(go);mo.observe(document.documentElement||document,{childList:true,subtree:true});}catch(e){}try{document.addEventListener("DOMContentLoaded",go);}catch(e){}go();}__sdBody(function(){\n' +
    code +
    '\n});})();\n'
  );
}

// «Modo de filtro de página»: compuerta JS generada por Blood (OP_PAGE_FILTER_GATE) con la lista blanca/negra.
function pageGateFor(settings) {
  try {
    if (ScriptDeckCore && typeof ScriptDeckCore.pageFilterGate === 'function') {
      return String(ScriptDeckCore.pageFilterGate(settings && settings.pageFilterMode, settings && settings.pageWhitelist, settings && settings.pageBlacklist) || '');
    }
  } catch (_) {
    /* respaldo */
  }
  return '';
}

function wrapPageGate(gate, body) {
  if (!gate) return body;
  return gate + '\nif (!__sdPageSkip) {\n' + body + '\n}\n';
}

// Medición del tiempo síncrono del userscript para el aviso de «script lento»: se marca el inicio justo antes
// del código del usuario y al terminar se informa al service worker si ha tardado 50 ms o más (el umbral y
// la notificación se deciden allí, según slowScriptMs / slowScriptNotify).
const SCRIPT_TIME_START_JS = '__SCRIPTDECK_META__.t0=(typeof performance!=="undefined"&&performance.now?performance.now():Date.now());\n';
const SCRIPT_TIME_END_JS = '(function(){try{var m=__SCRIPTDECK_META__;if(!m||typeof m.t0!=="number")return;var n=(typeof performance!=="undefined"&&performance.now?performance.now():Date.now());var d=n-m.t0;if(!(d>=50))return;var a=globalThis.__SCRIPTDECK_ADAPTER__;if(!a||typeof a.send!=="function")return;a.send("SD_SCRIPT_TIME",{ms:Math.round(d*10)/10,url:String(location.href||"").slice(0,300)});}catch(e){}})();\n';

function buildCode(s, shims, handlerVersion, pageGate) {
  const metaJs = 'var __SCRIPTDECK_META__ = ' + JSON.stringify(metaForScript(s, handlerVersion)) + ';\n';
  const safeName = String(s.id).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (s.kind === 'style') {
    return metaJs + wrapPageGate(pageGate || '', styleCode(s)) + '\n//# sourceURL=scriptdeck://' + safeName + '/style.css\n';
  }
  const transport = s.world === 'MAIN' ? shims.main : shims.user;
  const requires = s.requiresCode ? s.requiresCode + '\n;\n' : '';
  let body = transport + '\n;\n' + requires + SCRIPT_TIME_START_JS + String(s.code || '') + '\n;\n' + SCRIPT_TIME_END_JS;
  if (effectiveRunAt(s) === 'document_body') body = wrapDocumentBody(body);
  const gated = buildRegexGate(s, body);
  return metaJs + wrapPageGate(pageGate || '', gated || body) + '\n//# sourceURL=scriptdeck://' + safeName + '/script.js\n';
}

// ---------------------------------------------------------------------------
// Sincronización: storage -> chrome.userScripts (+ bridge fijo para MAIN)
// ---------------------------------------------------------------------------
let syncInFlight = null;
let lastRuntime = null;
let lastBridgeSig = '';
let lastMenuSig = '';
let worldConfigured = false;
const configuredWorlds = new Set(); // worldIds de USER_SCRIPT ya configurados (messaging) en esta sesión del SW
let knownRegIds = null; // Set de ids 'sd-*' registrados actualmente (null = hay que reconciliar con chrome.userScripts.getScripts)
const lastRegSigs = new Map(); // id de registro -> firma (hash) del último registro correcto (registro incremental)
let regSigsLoaded = false; // ¿se han cargado ya las firmas persistidas en storage.local?
let regSigsDirty = false; // hay cambios en lastRegSigs pendientes de guardar

// Hash rápido de la firma de registro (dos FNV-1a de 32 bits + longitud): permite persistir las firmas
// sin duplicar el JSON de cada script y reutilizarlas tras reiniciar el service worker (antes se
// re-registraban todos los scripts en la primera sincronización tras cada reinicio).
function hashRegSig(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(36) + '-' + (h2 >>> 0).toString(36) + '-' + str.length.toString(36);
}

// Secreto local (128 bits) para firmar los mensajes que envían los userscripts: el transporte añade
// sdToken = hash(secreto + '|' + id) a cada mensaje y el service worker solo acepta mensajes no internos
// de los tipos permitidos y con el token del script correcto. Así una página que forje mensajes por el
// puente MAIN o un userscript que se haga pasar por otro no pueden usar APIs ajenas ni las de gestión.
let regSecret = '';
let regSecretLoading = null;
function newRegSecret() {
  try {
    const b = new Uint8Array(16);
    crypto.getRandomValues(b);
    return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
  } catch (_) {
    return 's' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}
async function ensureRegSecret() {
  if (regSecret) return regSecret;
  if (!regSecretLoading) {
    regSecretLoading = (async () => {
      try {
        const data = await chrome.storage.local.get(STORE_REG_SECRET);
        let sec = data && data[STORE_REG_SECRET];
        if (!sec || typeof sec !== 'string' || sec.length < 16) {
          sec = newRegSecret();
          await chrome.storage.local.set({ [STORE_REG_SECRET]: sec });
        }
        regSecret = sec;
      } catch (_) {
        /* sin secreto: los mensajes de userscripts sin token se rechazan */
      }
      return regSecret;
    })().finally(() => {
      regSecretLoading = null;
    });
  }
  return regSecretLoading;
}
function scriptTokenFor(id) {
  return regSecret ? hashRegSig(regSecret + '|' + String(id || '')) : '';
}

function regSigFor(s, handlerVersion, pageGate) {
  // El secreto local entra en la firma: si cambiara (p. ej. tras vaciar storage), todos los scripts se
  // vuelven a registrar con tokens nuevos de forma automática.
  const body = handlerVersion + '|' + pageGate + '|' + JSON.stringify(s);
  return handlerVersion + '|' + hashRegSig((regSecret ? regSecret + '#' : '') + body);
}

// Al arrancar el navegador, Chrome carga su registro persistido de userScripts de forma asíncrona:
// getScripts() puede devolver una lista parcial. Si un script que ya existía se intenta registrar otra
// vez, Chrome responde «Duplicate script ID»: se adopta como registrado en lugar de dar error.
function isDuplicateRegError(e) {
  return /duplicate script id/i.test(String((e && e.message) || e || ''));
}

async function loadRegSigs() {
  if (regSigsLoaded) return;
  regSigsLoaded = true;
  try {
    const data = await chrome.storage.local.get(STORE_REG_SIGS);
    const saved = data && data[STORE_REG_SIGS];
    if (saved && typeof saved === 'object') {
      for (const id of Object.keys(saved)) {
        if (!lastRegSigs.has(id)) lastRegSigs.set(id, String(saved[id]));
      }
    }
  } catch (_) {
    /* noop */
  }
  await ensureRegSecret();
}

async function saveRegSigsIfDirty() {
  if (!regSigsDirty) return;
  regSigsDirty = false;
  try {
    const out = {};
    for (const [id, sig] of lastRegSigs) out[id] = sig;
    await chrome.storage.local.set({ [STORE_REG_SIGS]: out });
  } catch (_) {
    regSigsDirty = true;
  }
}
// Última sincronización (diagnóstico de rendimiento y pruebas): cuántos scripts se registraron/retiraron y cuánto tardó.
let syncRunCount = 0;
let lastSyncInfo = { at: 0, ms: 0, registered: 0, removed: 0, total: 0, runs: 0, apiAvailable: false };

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
  const syncStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  syncRunCount++;
  let regCount = 0;
  let remCount = 0;
  let desiredTotal = 0;
  try {
    await ScriptDeckCore.ready;
  } catch (_) {
    /* noop */
  }
  await loadRegSigs();
  const scripts = await getScriptsMap();
  const settingsSync = await getSettings();
  const pageGate = pageGateFor(settingsSync);
  const all = Object.values(scripts);
  const enabled = settingsSync.globalEnabled === false ? [] : all.filter((s) => s.enabled);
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

  const includeModeSync = ['off', 'match', 'unsafe', 'default'].indexOf(settingsSync.includeMode) !== -1 ? settingsSync.includeMode : 'default';
  const effectiveAll = enabled.map((s) => {
    const cond = effectiveConditions(s, includeModeSync);
    return Object.assign({}, s, {
      world: effectiveWorld(s),
      runAt: effectiveRunAt(s),
      matches: filterMatchesByPolicy(cond.matches),
      regexIncludes: cond.regexIncludes
    });
  });
  // Los scripts @run-at context-menu no se registran: se ejecutan a mano desde el popup o el menú.
  const effective = effectiveAll.filter((s) => s.runAt !== 'context-menu');
  if (us) {
    let plan = [];
    try {
      plan = ScriptDeckCore.plan(
        effective
          .map((s) => ({
            s,
            matches: uniqueStrings([].concat(s.matches || [], s.regexIncludes && s.regexIncludes.length ? ['*://*/*'] : []))
          }))
          .filter((x) => x.matches.length > 0)
          .map(({ s, matches }) => ({
            id: s.id,
            world: s.kind === 'style' ? 'USER_SCRIPT' : s.world,
            runAt: s.runAt === 'document_body' ? 'document_start' : s.runAt,
            matches,
            excludeMatches: s.excludeMatches,
            noframes: s.noframes,
            allFrames: s.allFrames,
            enabled: true
          })),
        null
      ) || [];
    } catch (e) {
      console.error('[Bloodmonkey] plan Blood falló', e);
      plan = [];
    }
    // Un mundo aislado por script en USER_SCRIPT (worldId propio = scriptdeck-<id>): el planificador de
    // Blood emite «scriptdeck» como mundo común y aquí se particulariza por registro.
    for (const reg of plan) {
      if (reg.world === 'USER_SCRIPT') reg.worldId = scriptWorldId(reg.id);
    }
    try {
      for (const reg of plan) {
        if (reg.world !== 'USER_SCRIPT' || !reg.worldId) continue;
        if (configuredWorlds.has(reg.worldId)) continue;
        await us.configureWorld({ messaging: true, worldId: reg.worldId });
        configuredWorlds.add(reg.worldId);
      }
      worldConfigured = true;
    } catch (e) {
      console.error('[Bloodmonkey] configureWorld falló', e);
    }
    const handlerVersion = chrome.runtime.getManifest().version;
    regSigsDirty = true;
    // Registro incremental: solo se (des)registran los scripts nuevos, cambiados o eliminados.
    // Evita desregistrar y reinyectar TODOS los scripts cuando solo cambia uno; knownRegIds evita
    // además pedir chrome.userScripts.getScripts() (que devuelve el código de todos) en cada sincronización.
    try {
      if (!knownRegIds) {
        const existingRegs = (await us.getScripts()) || [];
        knownRegIds = new Set(existingRegs.map((r) => r.id).filter((id) => String(id).indexOf('sd-') === 0));
      }
      const byRegId = {};
      for (const s of effective) byRegId['sd-' + s.id] = s;
      const desired = {};
      for (const reg of plan) desired[reg.id] = reg;
      desiredTotal = plan.length;
      const removed = Array.from(knownRegIds).filter((id) => !desired[id]);
      remCount = removed.length;
      const toRegister = [];
      for (const reg of plan) {
        const s = byRegId[reg.id];
        if (!s) continue;
        const sig = regSigFor(s, handlerVersion, pageGate);
        if (lastRegSigs.get(reg.id) === sig && knownRegIds.has(reg.id)) continue;
        toRegister.push({ reg, s, sig });
      }
      if (removed.length) {
        try {
          await us.unregister({ ids: removed });
        } catch (_unregErr) {
          await us.unregister();
          lastRegSigs.clear();
          knownRegIds = null;
        }
        for (const id of removed) {
          lastRegSigs.delete(id);
          if (knownRegIds) knownRegIds.delete(id);
        }
      }
      if (toRegister.length) {
        const shims = await loadShimTexts();
        try {
          await getGmValues(); // calienta el espejo para META.gmLegacy (migración de valores GM en claro ≤ 2.38)
        } catch (_) {
          /* noop */
        }
        // Registro en lote: chrome.userScripts.register() reescribe el registro completo en cada llamada,
        // así que N llamadas individuales cuestan O(n²) (con 500 scripts, ~85 s). Se compilan todos los
        // códigos y se registran en bloques; si un bloque falla, se registra uno a uno para aislar el culpable.
        const BATCH_SIZE = 50;
        const prepared = [];
        for (const item of toRegister) {
          const { reg, s, sig } = item;
          try {
            prepared.push({ reg, s, sig, code: buildCode(s, shims, handlerVersion, pageGate) });
          } catch (e) {
            lastRegSigs.delete(reg.id);
            runtime.errors[s.id] = errText(e);
            console.error('[Bloodmonkey] No se pudo registrar', s.id, e);
          }
        }
        const existingIds = prepared.filter((p) => knownRegIds && knownRegIds.has(p.reg.id)).map((p) => p.reg.id);
        if (existingIds.length) {
          try {
            await us.unregister({ ids: existingIds });
          } catch (_ign) {
            /* si no existe, register lo reemplaza o falla abajo */
          }
          for (const id of existingIds) if (knownRegIds) knownRegIds.delete(id);
        }
        for (let off = 0; off < prepared.length; off += BATCH_SIZE) {
          const chunk = prepared.slice(off, off + BATCH_SIZE);
          try {
            await us.register(chunk.map((p) => Object.assign({}, p.reg, { js: [{ code: p.code }] })));
            for (const p of chunk) {
              regCount++;
              lastRegSigs.set(p.reg.id, p.sig);
              if (knownRegIds) knownRegIds.add(p.reg.id);
            }
          } catch (_chunkErr) {
            for (const p of chunk) {
              try {
                await us.register([Object.assign({}, p.reg, { js: [{ code: p.code }] })]);
                regCount++;
                lastRegSigs.set(p.reg.id, p.sig);
                if (knownRegIds) knownRegIds.add(p.reg.id);
              } catch (e) {
                if (isDuplicateRegError(e)) {
                  lastRegSigs.set(p.reg.id, p.sig);
                  if (knownRegIds) knownRegIds.add(p.reg.id);
                  delete runtime.errors[p.s.id];
                } else {
                  lastRegSigs.delete(p.reg.id);
                  runtime.errors[p.s.id] = errText(e);
                  console.error('[Bloodmonkey] No se pudo registrar', p.s.id, e);
                }
              }
            }
          }
        }
      }
      // Si knownRegIds era desconocido y se reconcilió, queda inicializado
      if (!knownRegIds) knownRegIds = new Set(plan.filter((r) => lastRegSigs.has(r.id)).map((r) => r.id));
    } catch (e) {
      // Respaldo: si getScripts() falla, comportamiento clásico (desregistrar todo y registrar de nuevo).
      console.error('[Bloodmonkey] registro incremental falló; se re-registra todo', e);
      lastRegSigs.clear();
      knownRegIds = new Set();
      desiredTotal = plan.length;
      try {
        await us.unregister();
      } catch (_u) {
        /* noop */
      }
      if (plan.length) {
        const shims = await loadShimTexts();
        const byRegId = {};
        for (const s of effective) byRegId['sd-' + s.id] = s;
        for (const reg of plan) {
          const s = byRegId[reg.id];
          if (!s) continue;
          try {
            const code = buildCode(s, shims, handlerVersion, pageGate);
            await us.register([Object.assign({}, reg, { js: [{ code }] })]);
            regCount++;
            lastRegSigs.set(reg.id, regSigFor(s, handlerVersion, pageGate));
            knownRegIds.add(reg.id);
          } catch (e2) {
            if (isDuplicateRegError(e2)) {
              lastRegSigs.set(reg.id, regSigFor(s, handlerVersion, pageGate));
              knownRegIds.add(reg.id);
              delete runtime.errors[s.id];
            } else {
              runtime.errors[s.id] = errText(e2);
              console.error('[Bloodmonkey] No se pudo registrar', s.id, e2);
            }
          }
        }
      }
    }
  }

  // Puente fijo en ISOLATED solo si hay scripts MAIN habilitados.
  const mainEnabled = effectiveAll.filter((s) => s.kind !== 'style' && s.world === 'MAIN');
  const bridgeMatches = uniqueStrings(
    mainEnabled.reduce((acc, s) => acc.concat(s.matches || [], s.regexIncludes && s.regexIncludes.length ? ['*://*/*'] : []), [])
  );
  const bridgeSig = JSON.stringify([bridgeMatches, mainEnabled.some((s) => s.allFrames && !s.noframes)]);
  if (bridgeSig !== lastBridgeSig) try {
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
    lastBridgeSig = bridgeSig;
  } catch (e) {
    console.error('[Bloodmonkey] No se pudo registrar el puente MAIN', e);
  }

  lastRuntime = runtime;
  lastSyncInfo = {
    at: Date.now(),
    ms: Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - syncStart) * 10) / 10,
    registered: regCount,
    removed: remCount,
    total: desiredTotal,
    runs: syncRunCount,
    apiAvailable: !!us
  };
  await saveRegSigsIfDirty();
  await chrome.storage.local.set({ [STORE_RUNTIME]: runtime });
  await updateBadgeForActiveTab();
  // El menú contextual solo se reconstruye si cambian sus casillas o los scripts @run-at context-menu.
  const menuSig = JSON.stringify([
    settingsSync.contextMenuEnabled !== false,
    settingsSync.contextMenuScripts !== false,
    settingsSync.contextMenuCommands !== false,
    effectiveAll.filter((s) => s.enabled && s.kind !== 'style' && s.runAt === 'context-menu').map((s) => [s.id, s.name]).sort()
  ]);
  if (menuSig !== lastMenuSig) {
    lastMenuSig = menuSig;
    rebuildContextMenus().catch(() => {});
  }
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

async function fetchExternal(rawUrl) {
  // Descarga un @require/@resource con verificación SRI opcional (#sha256=... / #md5=...).
  // «Integridad de subrecursos» (Configuración > Seguridad): ignore / supported / given / enforce (Blood, op 44).
  const { url, hash } = splitUrlHash(rawUrl);
  const remote = /^https?:\/\//i.test(url);
  if (!remote && !isFileUrl(url) && !/^data:/i.test(url)) throw new Error('URL no soportada: ' + url);
  let sri = hash ? 'verify' : 'ok';
  try {
    const st = await getSettings();
    if (ScriptDeckCore && typeof ScriptDeckCore.sriDecision === 'function') sri = ScriptDeckCore.sriDecision(st.sriMode, !!hash, remote);
  } catch (_) {
    sri = hash ? 'verify' : 'ok';
  }
  if (sri === 'require') throw new Error('SRI requerido para ' + url + ' (Integridad de subrecursos: Forzar)');
  const res = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'follow' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (hash && sri === 'verify') {
    const check = await verifySri(bytes, hash);
    if (!check.ok) throw new Error('SRI de ' + url + ': ' + check.error);
  }
  const mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
  return { bytes, mime, url };
}

function resolveWorld(meta, worldMode, kind) {
  if (kind === 'style') return 'USER_SCRIPT';
  if (worldMode === 'main') return 'MAIN';
  if (worldMode === 'isolated') return 'USER_SCRIPT';
  if (meta && meta.unwrap) return 'MAIN';
  const sb = String((meta && meta.sandbox) || '').toLowerCase();
  if (sb === 'raw') return 'MAIN';
  if (sb === 'javascript' || sb === 'dom') return 'USER_SCRIPT';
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
  // @run-at extendidos: context-menu (manual) y document-body (espera al <body>)
  const rawRunAt = String(meta.runAtRaw || '').trim().toLowerCase().replace(/_/g, '-');
  const runAtIsContextMenu = rawRunAt === 'context-menu' || rawRunAt === 'contextmenu';
  const runAtIsDocumentBody = rawRunAt === 'document-body';
  if (runAtIsContextMenu || runAtIsDocumentBody) {
    for (let i = warnings.length - 1; i >= 0; i--) {
      if (/Valor @run-at desconocido/i.test(String(warnings[i]))) warnings.splice(i, 1);
    }
  }
  // @include/@exclude con regex (/patrón/flags): soportados con puerta JS en tiempo de ejecución
  const regexIncludes = (meta.includes || []).filter((p) => parseRegexLiteral(p));
  const regexExcludes = (meta.excludes || []).filter((p) => parseRegexLiteral(p));
  if (regexIncludes.length) {
    for (let i = warnings.length - 1; i >= 0; i--) {
      if (/@include con regex/i.test(String(warnings[i]))) warnings.splice(i, 1);
    }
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
  const matches = uniqueStrings([].concat(meta.matches || [], (meta.includes || []).filter(valid)).filter(valid));
  if (!matches.length && !regexIncludes.length) {
    return {
      ok: false,
      errors: ['Añade al menos un @match válido para Chrome (por ejemplo: *://*.ejemplo.com/*) o un @include con regex.'],
      warnings
    };
  }
  const excludeMatches = uniqueStrings([].concat(meta.excludeMatches || [], (meta.excludes || []).filter(valid)).filter(valid));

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

  // @require y @resource: se descargan y se guardan junto al script (con verificación SRI si la hay).
  // En actualizaciones (@updateURL/@downloadURL) se reutilizan los recursos guardados si las URLs
  // no cambiaron y no toca refrescarlos (Configuración → Externos → «Intervalo de Actualización»).
  const requireList = Array.isArray(meta.requires) ? meta.requires : [];
  const resourceEntries = [];
  if (Array.isArray(meta.resources) && meta.resources.length) {
    for (const entry of meta.resources) {
      const raw = String(entry || '').trim();
      if (!raw) continue;
      const sp = raw.search(/\s/);
      if (sp <= 0) {
        warnings.push('@resource sin URL: ' + raw);
        continue;
      }
      const rawUrl = raw.slice(sp + 1).trim();
      resourceEntries.push({ name: raw.slice(0, sp), rawUrl, url: splitUrlHash(rawUrl).url });
    }
  }
  let requiresCode = '';
  let resourcesList = [];
  let resourceData = {};
  let resourceMime = {};
  const fetchErrors = [];
  // «Verificación en Lista Negra»: bloquear scripts cuya URL de origen/actualización/descarga esté vetada.
  {
    const blUrls = uniqueStrings([payload.sourceUrl || '', existing && existing.sourceUrl ? existing.sourceUrl : '', meta.update || '', meta.download || ''].filter(Boolean));
    for (const u of blUrls) {
      if (await urlBlacklisted(u)) {
        return { ok: false, errors: ['URL en lista negra: ' + u], warnings };
      }
    }
  }
  let extFailed = false;
  let reusedExternals = false;
  if (payload.fromUpdate && existing && existing.externalsFetchedAt) {
    const sameReq =
      Array.isArray(existing.requires) && existing.requires.length === requireList.length && existing.requires.every((r, i) => String(r) === String(requireList[i]));
    const oldRes = Array.isArray(existing.resourcesList) ? existing.resourcesList : [];
    const sameRes = oldRes.length === resourceEntries.length && oldRes.every((r, i) => String(r && r.name) === resourceEntries[i].name && String(r && r.url) === resourceEntries[i].url);
    const stExt = await getSettings();
    if (sameReq && sameRes && !(await externalsDue(stExt, existing.externalsFetchedAt))) {
      requiresCode = existing.requiresCode || '';
      resourcesList = oldRes;
      resourceData = existing.resourceData && typeof existing.resourceData === 'object' ? existing.resourceData : {};
      resourceMime = existing.resourceMime && typeof existing.resourceMime === 'object' ? existing.resourceMime : {};
      reusedExternals = true;
    }
  }
  if (!reusedExternals) {
    if (kind === 'script' && requireList.length) {
      for (const reqRaw of requireList) {
        try {
          const reqUrlOnly = splitUrlHash(reqRaw).url;
          if (await urlBlacklisted(reqUrlOnly)) {
            fetchErrors.push('@require en lista negra: ' + reqUrlOnly);
            continue;
          }
          if (isFileUrl(reqUrlOnly) && !fileAccessAllowed('externals', true)) {
            fetchErrors.push('@require de archivo local bloqueado: ' + reqUrlOnly + ' (Permitir archivos locales: Desactivado)');
            continue;
          }
          const ext = await fetchExternal(reqRaw);
          const text = new TextDecoder('utf-8').decode(ext.bytes);
          requiresCode += '\n// @require ' + ext.url + '\n' + text + '\n;\n';
        } catch (e) {
          extFailed = true;
          const msg = String(errText(e));
          if (/^SRI de /.test(msg) || /^SRI requerido/.test(msg)) fetchErrors.push('@require ' + msg);
          else warnings.push('No se pudo descargar @require ' + splitUrlHash(reqRaw).url + ': ' + msg + (isFileUrl(reqRaw) ? ' · activa «Permitir acceso a las URL de archivo» en chrome://extensions' : ''));
        }
      }
    }
    for (const ent of resourceEntries) {
      try {
        if (await urlBlacklisted(ent.url)) {
          fetchErrors.push('@resource ' + ent.name + ' en lista negra: ' + ent.url);
          continue;
        }
        if (isFileUrl(ent.url) && !fileAccessAllowed('externals', true)) {
          fetchErrors.push('@resource ' + ent.name + ' de archivo local bloqueado: ' + ent.url + ' (Permitir archivos locales: Desactivado)');
          continue;
        }
        const ext = await fetchExternal(ent.rawUrl);
        resourceData[ent.name] = bytesToBase64(ext.bytes);
        resourceMime[ent.name] = ext.mime;
        resourcesList.push({ name: ent.name, url: ent.url, mime: ext.mime });
      } catch (e) {
        extFailed = true;
        const msg = String(errText(e));
        if (/^SRI de /.test(msg) || /^SRI requerido/.test(msg)) fetchErrors.push('@resource ' + ent.name + ': ' + msg);
        else warnings.push('No se pudo descargar @resource ' + ent.name + ': ' + msg + (isFileUrl(ent.url) ? ' · activa «Permitir acceso a las URL de archivo» en chrome://extensions' : ''));
      }
    }
  }
  if (fetchErrors.length) {
    return { ok: false, errors: fetchErrors, warnings };
  }
  if (existing && existing.managed && !payload.fromManaged) {
    return { ok: false, errors: ['Script gestionado por política: no se puede editar ni sobrescribir.'], warnings };
  }
  if (existing && managedPolicy.active && managedPolicy.disableScriptEditing && !payload.fromUpdate && !payload.fromManaged) {
    return { ok: false, errors: ['La política gestionada impide editar scripts.'], warnings };
  }
  const id = existing ? existing.id : newScriptId(scripts, meta.name);
  const now = Date.now();
  const runIn = Array.isArray(meta.runIn) ? meta.runIn : [];
  const record = {
    id,
    name: meta.name,
    namespace: meta.namespace || '',
    version: meta.version || '0.0.0',
    description: meta.description || '',
    author: meta.author || '',
    license: meta.license || '',
    homepage: meta.homepage || meta.website || '',
    support: meta.support || '',
    download: meta.download || '',
    update: meta.update || '',
    icon: meta.icon || '',
    icon64: meta.icon64 || '',
    copyright: meta.copyright || '',
    website: meta.website || '',
    source: meta.source || '',
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    userTags: existing && Array.isArray(existing.userTags) ? existing.userTags : [],
    antifeatures: Array.isArray(meta.antifeatures) ? meta.antifeatures : [],
    matches,
    includes: meta.includes || [],
    excludes: meta.excludes || [],
    regexIncludes,
    regexExcludes,
    excludeMatches,
    runAt: runAtIsContextMenu ? 'context-menu' : runAtIsDocumentBody ? 'document_body' : meta.runAt || 'document_start',
    runAtRaw: rawRunAt,
    runAtOverride: existing && existing.runAtOverride ? existing.runAtOverride : 'auto',
    runIn,
    allFrames: !!meta.allFrames && !meta.noframes,
    noframes: !!meta.noframes,
    world: resolveWorld(meta, payload.worldMode || 'auto', kind),
    worldAuto: resolveWorld(meta, 'auto', kind),
    worldMode: payload.worldMode || 'auto',
    checkUpdates: existing && existing.checkUpdates !== undefined ? !!existing.checkUpdates : true,
    sandbox: meta.sandbox || '',
    unwrap: !!meta.unwrap,
    kind,
    language: lang,
    languageMode: payload.language || 'auto',
    grants: meta.grants || [],
    connects: meta.connects || [],
    requires: requireList,
    resourcesList,
    resourceData,
    resourceMime,
    source,
    rawHeader: meta.rawHeader || '',
    code: kind === 'style' ? '' : code,
    css: kind === 'style' ? css : '',
    requiresCode,
    externalsFetchedAt: reusedExternals ? existing.externalsFetchedAt : (kind === 'script' && requireList.length) || resourceEntries.length ? (extFailed ? 0 : now) : existing ? existing.externalsFetchedAt || 0 : 0,
    sourceUrl:
      payload.sourceUrl !== undefined
        ? String(payload.sourceUrl || '')
        : existing
          ? existing.sourceUrl || ''
          : '',
    remoteSourceAtInstall: payload.fromUpdate
      ? source
      : payload.sourceUrl
        ? source
        : existing
          ? existing.remoteSourceAtInstall || ''
          : '',
    localModified: payload.fromUpdate
      ? false
      : payload.sourceUrl
        ? false
        : existing && existing.remoteSourceAtInstall
          ? source !== existing.remoteSourceAtInstall
          : false,
    fileName: payload.fileName || (existing ? existing.fileName || '' : ''),
    enabled: payload.enabled !== undefined ? !!payload.enabled : existing ? !!existing.enabled : true,
    installedAt: existing ? existing.installedAt || now : now,
    updatedAt: now,
    warnings
  };
  scripts[id] = record;
  await setScriptsMap(scripts);
  // En importaciones en lote se pospone la (re)registración a un único SD_SYNC final (evita O(n²)).
  let runtime = null;
  if (payload.deferSync) {
    runtime = lastRuntime || (await getRuntime());
  } else {
    runtime = await syncAll();
  }
  return {
    ok: true,
    id,
    script: summarize(record),
    warnings,
    registrationError: (runtime && runtime.errors && runtime.errors[id]) || '',
    apiAvailable: !!(runtime && runtime.apiAvailable)
  };
}

async function deleteScript(id, permanent, opts) {
  const scripts = await getScriptsMap();
  if (!scripts[id]) return { ok: true, deleted: false };
  const internal = !!(opts && opts.internal);
  if (scripts[id].managed && !internal) return { ok: false, error: 'Script gestionado por política: no se puede eliminar.' };
  if (managedPolicy.active && managedPolicy.disableScriptDelete && !internal) return { ok: false, error: 'La política gestionada impide eliminar scripts.' };
  const settings = await getSettings();
  const record = scripts[id];
  delete scripts[id];
  await setScriptsMap(scripts);
  // limpiar permisos @connect y prompts del script
  try {
    const grants = await getConnectGrants();
    if (grants[id]) {
      delete grants[id];
      await setConnectGrants(grants);
    }
    const prompts = (await getConnectPrompts()).filter((p) => p.scriptId !== id);
    await setConnectPrompts(prompts);
    const updates = await getUpdates();
    if (updates[id]) {
      delete updates[id];
      await setUpdates(updates);
    }
    const gmAll = await getGmValues();
    if (gmAll[id]) {
      delete gmAll[id];
      await setGmValues(gmAll);
    }
    // limpiar registros en memoria del script eliminado (comandos de menú, audio, mensajería)
    for (const [k, rec] of menuCommands) {
      if (rec.scriptId === id) menuCommands.delete(k);
    }
    for (const [k, rec] of audioListeners) {
      if (rec.scriptId === id) audioListeners.delete(k);
    }
    for (const [k, rec] of msgInstances) {
      if (rec.scriptId === id) msgInstances.delete(k);
    }
  } catch (_) {
    /* noop */
  }
  if (!permanent && settings.trashMode !== 'permanent') {
    const trash = await getTrash();
    trash.push({ id: record.id, deletedAt: Date.now(), script: record });
    await setTrash(trash);
  }
  await syncAll();
  return { ok: true, deleted: true, trashed: !permanent && settings.trashMode !== 'permanent' };
}

async function reloadTabsForScript(script) {
  try {
    const settings = await getSettings();
    if (!settings.autoReload) return 0;
    const tabs = await chrome.tabs.query({});
    let n = 0;
    for (const tab of tabs) {
      if (!tab.id || !/^https?:\/\//i.test(tab.url || '')) continue;
      if (scriptMatchesUrl(script, tab.url)) {
        chrome.tabs.reload(tab.id).catch(() => {});
        n++;
      }
    }
    return n;
  } catch (_) {
    return 0;
  }
}

// Ejecuta un script @run-at context-menu en la pestaña indicada (manual, desde popup o menú).
async function runContextMenuScript(id, tabId) {
  const scripts = await getScriptsMap();
  const s = scripts[id];
  if (!s) return { ok: false, error: 'script desconocido' };
  if (s.kind === 'style') return { ok: false, error: 'el script no es ejecutable' };
  if (effectiveRunAt(s) !== 'context-menu') return { ok: false, error: 'el script no es @run-at context-menu' };
  if (!s.enabled) return { ok: false, error: 'el script está desactivado' };
  let tid = typeof tabId === 'number' ? tabId : null;
  if (tid === null) {
    try {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tabs && tabs[0]) tid = tabs[0].id;
    } catch (_) {
      /* noop */
    }
  }
  if (tid === null) return { ok: false, error: 'no hay pestaña activa' };
  let tab;
  try {
    tab = await chrome.tabs.get(tid);
  } catch (_) {
    return { ok: false, error: 'pestaña no disponible' };
  }
  const url = String(tab.url || '');
  if (!/^(https?|file):\/\//i.test(url)) return { ok: false, error: 'página no soportada' };
  if (isHostBlocked(hostOf(url))) return { ok: false, error: 'dominio bloqueado por la política gestionada' };
  if (!scriptMatchesUrl(s, url)) return { ok: false, error: 'la URL actual no coincide con los patrones del script' };
  const us = userScriptsApi();
  if (!us || typeof us.execute !== 'function') return { ok: false, error: 'chrome.userScripts.execute no está disponible en este navegador' };
  let shims;
  try {
    shims = await loadShimTexts();
  } catch (e) {
    return { ok: false, error: errText(e) };
  }
  const world = effectiveWorld(s);
  const handlerVersion = chrome.runtime.getManifest().version;
  let pageGate = '';
  try {
    pageGate = pageGateFor(await getSettings());
  } catch (_) {
    pageGate = '';
  }
  const cond = effectiveConditions(s, currentIncludeMode);
  const code = buildCode(Object.assign({}, s, { world, matches: filterMatchesByPolicy(cond.matches), regexIncludes: cond.regexIncludes }), shims, handlerVersion, pageGate);
  const injection = { target: { tabId: tid }, js: [{ code }] };
  if (world === 'MAIN') {
    injection.world = 'MAIN';
  } else {
    injection.world = 'USER_SCRIPT';
    const wid = scriptWorldId('sd-' + s.id);
    injection.worldId = wid;
    try {
      await us.configureWorld({ messaging: true, worldId: wid });
    } catch (_) {
      /* noop */
    }
  }
  try {
    await us.execute(injection);
  } catch (e) {
    return { ok: false, error: 'No se pudo ejecutar: ' + errText(e) };
  }
  return { ok: true, id, name: s.name };
}

async function toggleScript(id, enabled) {
  const scripts = await getScriptsMap();
  if (!scripts[id]) return { ok: false, error: 'script desconocido' };
  if (scripts[id].managed) return { ok: false, error: 'Script gestionado por política: su estado lo define el administrador.' };
  scripts[id].enabled = !!enabled;
  scripts[id].updatedAt = Date.now();
  await setScriptsMap(scripts);
  const runtime = await syncAll();
  await reloadTabsForScript(scripts[id]);
  return {
    ok: true,
    id,
    enabled: !!enabled,
    registrationError: (runtime && runtime.errors && runtime.errors[id]) || '',
    apiAvailable: !!(runtime && runtime.apiAvailable)
  };
}

// ---------------------------------------------------------------------------
// Actualizaciones (@updateURL / @downloadURL) y ajustes por script
// ---------------------------------------------------------------------------
async function setupUpdateAlarm(settings) {
  try {
    if (!chrome.alarms) return;
    await chrome.alarms.clear(UPDATE_ALARM);
    const hours = Math.min(168, Math.max(1, Number(settings && settings.updateIntervalHours) || 12));
    chrome.alarms.create(UPDATE_ALARM, { delayInMinutes: 1, periodInMinutes: hours * 60 });
  } catch (_) {
    /* noop */
  }
}

// ¿Toca volver a descargar @require/@resource? (Configuración → Externos → Intervalo de Actualización)
// 0 = Nunca, 1 = Siempre, o milisegundos. La decisión final la toma el núcleo Blood (Core.extDue).
async function externalsDue(settings, lastMs) {
  const interval = Number(settings && settings.externalsInterval) || 0;
  if (interval <= 0) return false;
  if (interval === 1) return true;
  const last = Number(lastMs) || 0;
  const now = Date.now();
  try {
    if (ScriptDeckCore && typeof ScriptDeckCore.extDue === 'function') return !!ScriptDeckCore.extDue(interval, last, now);
  } catch (_) {
    /* respaldo JS */
  }
  if (!last) return true;
  return now > last && now - last >= interval;
}

async function updateScriptSettings(id, patch) {
  const scripts = await getScriptsMap();
  const s = scripts[id];
  if (!s) return { ok: false, error: 'script desconocido' };
  if (s.managed && patch && (patch.runAtOverride !== undefined || patch.worldMode !== undefined || patch.checkUpdates !== undefined)) {
    return { ok: false, error: 'Script gestionado por política: esas opciones las define el administrador.' };
  }
  if (patch && typeof patch === 'object') {
    if (patch.runAtOverride !== undefined) {
      const v = String(patch.runAtOverride || 'auto');
      s.runAtOverride = ['auto', 'document_start', 'document_end', 'document_idle'].indexOf(v) !== -1 ? v : 'auto';
    }
    if (patch.worldMode !== undefined) {
      const v = String(patch.worldMode || 'auto');
      s.worldMode = ['auto', 'main', 'isolated'].indexOf(v) !== -1 ? v : 'auto';
    }
    if (patch.checkUpdates !== undefined) s.checkUpdates = !!patch.checkUpdates;
    if (patch.tags !== undefined) {
      const raw = Array.isArray(patch.tags) ? patch.tags.join(',') : String(patch.tags || '');
      try {
        if (ScriptDeckCore && ScriptDeckCore.available && ScriptDeckCore.available()) {
          s.userTags = ScriptDeckCore.normalizeTags(raw);
        } else {
          s.userTags = uniqueStrings(String(raw).split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean));
        }
      } catch (_) {
        s.userTags = uniqueStrings(String(raw).split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean));
      }
    }
  }
  s.updatedAt = Date.now();
  scripts[id] = s;
  await setScriptsMap(scripts);
  const runtime = await syncAll();
  return {
    ok: true,
    id,
    script: summarize(s),
    registrationError: (runtime && runtime.errors && runtime.errors[id]) || ''
  };
}

async function computeUpdatesFromNetwork(manual) {
  const scripts = await getScriptsMap();
  const updates = await getUpdates();
  const settings = await getSettings();
  let checked = 0;
  let failed = 0;
  for (const s of Object.values(scripts)) {
    if (!s || s.kind === 'style') continue;
    if (!manual && s.enabled === false && !settings.updateDisabled) continue;
    if (s.checkUpdates === false) continue;
    const dl = s.download && s.download !== 'none' ? s.download : '';
    const up = s.update && s.update !== 'none' ? s.update : '';
    const feed = up || dl;
    if (!feed) continue;
    checked++;
    try {
      const text = await fetchText(feed);
      const meta = ScriptDeckCore.parseMeta(text);
      if (!meta || !meta.ok) {
        failed++;
        continue;
      }
      const cmp = ScriptDeckCore.versionCmp(meta.version || '0', s.version || '0');
      if (cmp > 0) {
        updates[s.id] = {
          id: s.id,
          name: meta.name || s.name,
          currentVersion: s.version || '0',
          version: meta.version || '0',
          url: feed,
          source: text,
          localModified: !!s.localModified,
          foundAt: Date.now()
        };
      } else if (updates[s.id]) {
        delete updates[s.id];
      }
    } catch (_) {
      failed++;
    }
  }
  await setUpdates(updates);
  let list = Object.values(updates);
  // «Instalación automática» + «No me preguntes por actualizaciones de scripts sencillas» (Blood, ops 36 y 38):
  // las actualizaciones sencillas (mismos @grant/@connect/@require/@resource/@match/@run-at/mundo) se instalan
  // solas si la instalación automática y el silencio están activos; las complejas quedan pendientes.
  const updateSimpleOf = (u) => {
    try {
      const cur = scripts[u.id];
      if (ScriptDeckCore && typeof ScriptDeckCore.updateSimple === 'function') return !!ScriptDeckCore.updateSimple((cur && cur.source) || '', u.source || '');
    } catch (_) {
      /* noop */
    }
    return false;
  };
  const updateDecideOf = (simple) => {
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.updateDecide === 'function') {
        const d = ScriptDeckCore.updateDecide([manual ? '1' : '0', settings.checkUpdatesOnStart ? '1' : '0', settings.silentScriptUpdate !== false ? '1' : '0', simple ? '1' : '0']);
        if (d && typeof d === 'object') return d;
      }
    } catch (_) {
      /* noop */
    }
    return { ask: !manual, install: false };
  };
  let installed = [];
  if (!manual && list.length) {
    for (const u of list) {
      const d = updateDecideOf(updateSimpleOf(u));
      if (!d.install) continue;
      try {
        const res = await applyUpdate(u.id);
        if (res && res.ok) installed.push({ id: u.id, name: u.name, version: u.version });
      } catch (_) {
        /* se queda como actualización disponible */
      }
    }
    if (installed.length) {
      const rest = await getUpdates();
      list = Object.values(rest);
    }
  }
  if (!manual && chrome.notifications) {
    try {
      let kind = 'none';
      if (ScriptDeckCore && typeof ScriptDeckCore.updateNotify === 'function') {
        kind = ScriptDeckCore.updateNotify([settings.updateNotification, list.length ? '1' : '0', installed.length ? '1' : '0', '0']);
      }
      const hideMs = Math.max(0, Number(settings.updateHideAfter) || 0);
      if (kind === 'pending' && list.length) {
        const message = list.length === 1 ? trSwFmt('Actualización disponible: {0} v{1}', list[0].name, list[0].version) : trSwFmt('Hay {0} actualizaciones de userscripts disponibles', list.length);
        await showTimedNotification('sd-updates-' + Date.now(), { message }, hideMs);
      } else if (kind === 'installed' && installed.length) {
        const message = installed.length === 1 ? trSwFmt('Actualizado: {0} v{1}', installed[0].name, installed[0].version) : trSwFmt('Se actualizaron {0} usuarioscripts', installed.length);
        await showTimedNotification('sd-updated-' + Date.now(), { message }, hideMs);
      }
    } catch (_) {
      /* noop */
    }
  }
  return { ok: true, checked, failed, updates: list, installed };
}

async function applyUpdate(id) {
  const updates = await getUpdates();
  const u = updates[id];
  if (!u) return { ok: false, error: 'no hay actualización para ese script' };
  const scripts = await getScriptsMap();
  const cur = scripts[id];
  if (!cur) return { ok: false, error: 'el script ya no existe' };
  if (await urlBlacklisted(u.url)) return { ok: false, error: 'URL en lista negra: ' + u.url };
  if (cur.sourceUrl && (await urlBlacklisted(cur.sourceUrl))) return { ok: false, error: 'URL en lista negra: ' + cur.sourceUrl };
  const res = await saveScript({
    id,
    source: u.source,
    language: cur.languageMode || 'auto',
    worldMode: cur.worldMode || 'auto',
    enabled: cur.enabled,
    sourceUrl: cur.sourceUrl || u.url,
    fileName: cur.fileName || '',
    fromUpdate: true
  });
  if (res && res.ok) {
    const ups = await getUpdates();
    delete ups[id];
    await setUpdates(ups);
  }
  return res;
}

function sanitizeSettingsForExport(settings) {
  const copy = Object.assign({}, settings || {});
  // Nunca exportar secretos: credenciales WebDAV ni el código/token MCP
  delete copy.webdavUser;
  delete copy.webdavPass;
  delete copy.mcpCode;
  return copy;
}

async function exportAll() {
  const scripts = await getScriptsMap();
  const settings = await getSettings();
  const grants = await getConnectGrants();
  return {
    ok: true,
    data: {
      format: 'scriptdeck-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      extensionVersion: chrome.runtime.getManifest().version,
      scripts: Object.values(scripts),
      settings: sanitizeSettingsForExport(settings),
      connectGrants: grants,
      gmValues: await getGmValues()
    }
  };
}

// ---------------------------------------------------------------------------
// Sincronización WebDAV (subir / descargar y fusionar el respaldo JSON)
// ---------------------------------------------------------------------------
async function webdavFetch(method, body) {
  const st = await getSettings();
  const url = String(st.webdavUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('Configura una URL WebDAV http(s) en Ajustes → Sincronización WebDAV');
  const headers = {};
  if (st.webdavUser || st.webdavPass) {
    try {
      headers.Authorization = 'Basic ' + btoa(unescape(encodeURIComponent(String(st.webdavUser || '') + ':' + String(st.webdavPass || ''))));
    } catch (_) {
      /* noop */
    }
  }
  if (method === 'PUT') headers['Content-Type'] = 'application/json; charset=utf-8';
  return await fetch(url, { method, headers, body: body === undefined ? undefined : body, cache: 'no-store', credentials: 'omit', redirect: 'follow' });
}

async function webdavUpload() {
  const exp = await exportAll();
  const res = await webdavFetch('PUT', JSON.stringify(exp.data));
  if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
  return { ok: true, status: res.status, scripts: exp.data.scripts.length };
}

// Sincronización automática WebDAV (webdavAutoSync): sube el respaldo tras cambios locales (debounce) y
// fusiona al iniciar el navegador. Los cambios provocados por una descarga no vuelven a disparar subida.
const AUTO_WEBDAV_DEBOUNCE_MS = 8000;
let autoWebdavTimer = null;
let autoWebdavRunning = null;
let autoWebdavDirty = false;
let autoWebdavInternal = false;
let lastAutoWebdav = { at: 0, ok: null, action: '', error: '', scripts: 0, reason: '' };

async function autoWebdavConfigured() {
  try {
    const st = await getSettings();
    return { on: !!st.webdavAutoSync, url: String(st.webdavUrl || '').trim() };
  } catch (_) {
    return { on: false, url: '' };
  }
}

async function autoWebdavUpload(reason) {
  const cfg = await autoWebdavConfigured();
  if (!cfg.on || !/^https?:\/\//i.test(cfg.url)) return { ok: false, skipped: 'off' };
  let res;
  try {
    res = await webdavUpload();
  } catch (e) {
    res = { ok: false, error: String((e && e.message) || e) };
  }
  lastAutoWebdav = { at: Date.now(), ok: !!res.ok, action: 'upload', error: res.ok ? '' : String(res.error || ''), scripts: res.scripts || 0, reason: reason || 'change' };
  return res;
}

async function autoWebdavDownload(reason) {
  const cfg = await autoWebdavConfigured();
  if (!cfg.on || !/^https?:\/\//i.test(cfg.url)) return { ok: false, skipped: 'off' };
  let res;
  try {
    res = await webdavDownload();
  } catch (e) {
    res = { ok: false, error: String((e && e.message) || e) };
  }
  lastAutoWebdav = { at: Date.now(), ok: !!res.ok, action: 'download', error: res.ok ? '' : String(res.error || ''), scripts: res.total || 0, reason: reason || 'startup' };
  return res;
}

// Programa una subida automática (debounce) tras cambios locales; flushAutoWebdav() la ejecuta ya.
function scheduleAutoWebdavSync(reason) {
  if (autoWebdavInternal) return;
  // Sin el ajuste activo o sin URL http(s) no se programa nada (evita temporizadores inútiles).
  const st = settingsCache || {};
  if (!st.webdavAutoSync || !/^https?:\/\//i.test(String(st.webdavUrl || '').trim())) return;
  if (autoWebdavTimer) clearTimeout(autoWebdavTimer);
  autoWebdavDirty = true;
  autoWebdavTimer = setTimeout(() => {
    autoWebdavTimer = null;
    flushAutoWebdav(reason).catch(() => {});
  }, AUTO_WEBDAV_DEBOUNCE_MS);
}

function flushAutoWebdav(reason) {
  if (autoWebdavTimer) {
    clearTimeout(autoWebdavTimer);
    autoWebdavTimer = null;
  }
  if (autoWebdavRunning) return autoWebdavRunning;
  const run = (async () => {
    let lastRes = null;
    do {
      autoWebdavDirty = false;
      const res = await autoWebdavUpload(reason || 'change');
      lastRes = res;
      if (!res || res.skipped) break;
    } while (autoWebdavDirty);
    return lastRes && lastRes.skipped ? lastRes : lastAutoWebdav;
  })();
  autoWebdavRunning = run.finally(() => {
    autoWebdavRunning = null;
  });
  return autoWebdavRunning;
}

async function webdavDownload() {
  // Una descarga escribe scripts/ajustes localmente: no debe disparar una subida automática.
  const prevInternal = autoWebdavInternal;
  autoWebdavInternal = true;
  try {
    return await webdavDownloadCore();
  } finally {
    autoWebdavInternal = prevInternal;
  }
}

async function webdavDownloadCore() {
  const res = await webdavFetch('GET');
  if (!res.ok) return { ok: false, error: 'HTTP ' + res.status };
  let data;
  try {
    data = JSON.parse(await res.text());
  } catch (_) {
    return { ok: false, error: 'La respuesta remota no es un JSON válido' };
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.scripts)) {
    return { ok: false, error: 'El archivo remoto no es un respaldo de Tampermonkey' };
  }
  const scripts = await getScriptsMap();
  let imported = 0;
  let updated = 0;
  let skipped = 0;
  for (const rec of data.scripts) {
    if (!rec || typeof rec !== 'object' || !rec.name || typeof rec.source !== 'string') continue;
    let existing = null;
    if (rec.id && scripts[rec.id]) existing = scripts[rec.id];
    if (!existing) {
      for (const s of Object.values(scripts)) {
        if (s.name === rec.name && (s.namespace || '') === (rec.namespace || '')) {
          existing = s;
          break;
        }
      }
    }
    if (existing && (existing.updatedAt || 0) >= (rec.updatedAt || 0)) {
      skipped++;
      continue;
    }
    const id = existing ? existing.id : rec.id && !scripts[rec.id] ? rec.id : newScriptId(scripts, rec.name);
    scripts[id] = Object.assign({}, rec, {
      id,
      worldAuto: rec.worldAuto || rec.world || 'USER_SCRIPT',
      worldMode: rec.worldMode || 'auto',
      runAtOverride: rec.runAtOverride || 'auto',
      checkUpdates: rec.checkUpdates !== false,
      installedAt: rec.installedAt || Date.now(),
      updatedAt: rec.updatedAt || Date.now()
    });
    if (existing) updated++;
    else imported++;
  }
  if (imported || updated) {
    await setScriptsMap(scripts);
    await syncAll();
  }
  return { ok: true, imported, updated, skipped, total: Object.keys(scripts).length };
}

// «Restablecer valores de fábrica» (Utilidades): borra scripts, ajustes, papelera, actualizaciones, estadísticas,
// valores GM y permisos, desregistra todos los userscripts y vuelve a los ajustes predeterminados.
// La política gestionada (administrador) lo impide para no saltarse scripts/ajustes forzados.
async function factoryReset() {
  if (managedPolicy.active) {
    return { ok: false, error: trSw('La política gestionada impide restablecer de fábrica.') };
  }
  try {
    mcpManualStop = true;
    if (mcpSocket) {
      try {
        mcpSocket.close();
      } catch (_) {
        /* noop */
      }
    }
    mcpSocket = null;
    mcpStatus = { connected: false, port: 0, lastError: '' };
  } catch (_) {
    /* noop */
  }
  if (autoWebdavTimer) {
    clearTimeout(autoWebdavTimer);
    autoWebdavTimer = null;
  }
  autoWebdavDirty = false;
  autoWebdavInternal = true;
  scriptsCache = null;
  settingsCache = null;
  connectGrantsCache = null;
  knownRegIds = null;
  lastRegSigs.clear();
  regSigsLoaded = false;
  regSecret = '';
  regSecretLoading = null;
  try {
    menuCommands.clear();
  } catch (_) {
    /* noop */
  }
  try {
    await chrome.storage.local.clear();
  } catch (_) {
    /* noop */
  }
  try {
    await chrome.alarms.clear(UPDATE_ALARM);
  } catch (_) {
    /* noop */
  }
  const defaults = await getSettings();
  setupUpdateAlarm(defaults).catch(() => {});
  await syncAll();
  scheduleMenuRebuild();
  autoWebdavInternal = false;
  return { ok: true };
}

async function importAll(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.scripts)) {
    return { ok: false, error: 'El archivo no es un respaldo de Tampermonkey válido.' };
  }
  const scripts = await getScriptsMap();
  let imported = 0;
  for (const rec of data.scripts) {
    if (!rec || typeof rec !== 'object' || !rec.name || typeof rec.source !== 'string') continue;
    {
      let blocked = false;
      for (const u of [rec.sourceUrl, rec.update, rec.download]) {
        if (u && (await urlBlacklisted(u))) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
    }
    let id = typeof rec.id === 'string' && rec.id && RESERVED_SCRIPT_IDS.indexOf(rec.id) === -1 ? rec.id : null;
    if (!id || scripts[id]) {
      // si el id existe, sobrescribe; si no hay id, genera uno nuevo
      if (!id) {
        let found = null;
        for (const s of Object.values(scripts)) {
          if (s.name === rec.name && (s.namespace || '') === (rec.namespace || '')) found = s;
        }
        id = found ? found.id : newScriptId(scripts, rec.name);
      }
    }
    const now = Date.now();
    scripts[id] = Object.assign({}, rec, {
      id,
      worldAuto: rec.worldAuto || rec.world || 'USER_SCRIPT',
      worldMode: rec.worldMode || 'auto',
      runAtOverride: rec.runAtOverride || 'auto',
      checkUpdates: rec.checkUpdates !== false,
      installedAt: rec.installedAt || now,
      updatedAt: now
    });
    imported++;
  }
  await setScriptsMap(scripts);
  if (data.settings && typeof data.settings === 'object') {
    const copy = Object.assign({}, data.settings);
    // no importar secretos locales desde un respaldo
    delete copy.webdavUrl;
    delete copy.webdavUser;
    delete copy.webdavPass;
    delete copy.mcpCode;
    await saveSettings(copy);
  }
  if (data.connectGrants && typeof data.connectGrants === 'object') await setConnectGrants(data.connectGrants);
  if (managedPolicy.active && managedPolicy.settings && Object.keys(managedPolicy.settings).length) {
    await saveSettings(managedPolicy.settings);
  }
  if (data.gmValues && typeof data.gmValues === 'object') {
    const cur = await getGmValues();
    for (const sid of Object.keys(data.gmValues)) {
      if (RESERVED_SCRIPT_IDS.indexOf(sid) !== -1) continue;
      const origins = data.gmValues[sid];
      if (!origins || typeof origins !== 'object') continue;
      cur[sid] = Object.assign({}, cur[sid] || {}, origins);
    }
    await setGmValues(cur);
  }
  await syncAll();
  return { ok: true, imported };
}

// ---------------------------------------------------------------------------
// @connect: control de acceso a dominios externos
// ---------------------------------------------------------------------------
async function hostRuleFor(hosts, host) {
  let h = String(host || '').toLowerCase();
  while (h) {
    if (Object.prototype.hasOwnProperty.call(hosts, h)) {
      return hosts[h];
    }
    const idx = h.indexOf('.');
    if (idx === -1) break;
    h = h.slice(idx + 1);
  }
  return null;
}

async function connectAllowedFor(script, targetUrl, pageUrl) {
  if (!script) return { ok: false, error: 'script desconocido' };
  const host = hostOf(targetUrl);
  if (!host) return { ok: false, error: 'connect_not_allowed' };
  let settings = {};
  try {
    settings = await getSettings();
  } catch (_) {
    settings = {};
  }
  // «Verificar @connect» (Configuración > Seguridad): off / casual / ask / strict / paranoid (Blood, op 42).
  const mode = ['off', 'casual', 'ask', 'strict', 'paranoid'].indexOf(settings.connectMode) !== -1 ? settings.connectMode : 'ask';
  const grants = await getConnectGrants();
  const g = grants[script.id] || {};
  const hosts = g.hosts || {};
  const rule = await hostRuleFor(hosts, host);
  const connects = script.connects || [];
  let listed = false;
  try {
    if (ScriptDeckCore.available()) listed = ScriptDeckCore.connectAllowed(connects, pageUrl || '', targetUrl);
    else listed = connects.indexOf('*') !== -1;
  } catch (_) {
    listed = false;
  }
  let hasNone = false;
  for (const c of connects) {
    if (String(c).trim().toLowerCase() === 'none') hasNone = true;
  }
  const key = script.id + '|' + host;
  const onceOk = (onceAllowedConnect.get(key) || 0) > Date.now();
  const userAllow = rule === 'allow' || g.all === true || onceOk;
  const userForbid = rule === 'forbid';
  let decision = null;
  try {
    if (ScriptDeckCore && typeof ScriptDeckCore.connectDecide === 'function') {
      decision = ScriptDeckCore.connectDecide([mode, connects.length ? '1' : '0', listed ? '1' : '0', hasNone ? '1' : '0', userAllow ? '1' : '0', userForbid ? '1' : '0']);
    }
  } catch (_) {
    decision = null;
  }
  if (decision !== 'allow' && decision !== 'deny' && decision !== 'ask') {
    if (userForbid) decision = 'deny';
    else if (mode === 'off') decision = 'allow';
    else if (userAllow) decision = 'allow';
    else if (hasNone) decision = 'deny';
    else if (listed) decision = mode === 'paranoid' ? 'ask' : 'allow';
    else if (!connects.length) decision = mode === 'casual' ? 'allow' : mode === 'strict' ? 'deny' : 'ask';
    else decision = mode === 'strict' ? 'deny' : 'ask';
  }
  if (decision === 'allow') return { ok: true, host };
  if (decision === 'deny') return { ok: false, error: 'connect_not_allowed:' + host, prompt: false };
  return { ok: false, error: 'connect_not_allowed:' + host, prompt: true, host };
}

async function ensureConnect(scriptId, targetUrl, pageUrl) {
  const scripts = await getScriptsMap();
  const script = scripts[scriptId];
  if (!script) return { ok: false, error: 'script desconocido' };
  const res = await connectAllowedFor(script, targetUrl, pageUrl);
  if (res.ok) return { ok: true };
  if (res.prompt) {
    await addConnectPrompt(script, res.host, targetUrl, pageUrl);
  }
  return { ok: false, error: res.error };
}

async function addConnectPrompt(script, host, url, pageUrl) {
  try {
    const prompts = await getConnectPrompts();
    if (prompts.some((p) => p.scriptId === script.id && p.host === host)) return;
    prompts.push({
      id: 'c:' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2, 6),
      scriptId: script.id,
      scriptName: script.name,
      host,
      url: String(url || ''),
      pageUrl: String(pageUrl || ''),
      at: Date.now()
    });
    await setConnectPrompts(prompts.slice(-30));
  } catch (_) {
    /* noop */
  }
}

async function decideConnect(promptId, decision, domainOnly) {
  const prompts = await getConnectPrompts();
  const prompt = prompts.find((p) => p.id === promptId);
  if (!prompt) return { ok: false, error: 'aviso no encontrado' };
  const scripts = await getScriptsMap();
  if (!scripts[prompt.scriptId]) return { ok: false, error: 'el script ya no existe' };
  const grants = await getConnectGrants();
  const g = grants[prompt.scriptId] || { all: false, hosts: {} };
  g.hosts = g.hosts || {};
  const host = prompt.host;
  const key = prompt.scriptId + '|' + host;
  if (decision === 'allow' || decision === 'allow-domain') {
    const target = domainOnly ? host : host;
    g.hosts[target] = 'allow';
  } else if (decision === 'forbid' || decision === 'forbid-domain') {
    g.hosts[host] = 'forbid';
  } else if (decision === 'once') {
    onceAllowedConnect.set(key, Date.now() + 120000);
  }
  grants[prompt.scriptId] = g;
  await setConnectGrants(grants);
  const rest = prompts.filter((p) => p.id !== promptId);
  await setConnectPrompts(rest);
  return { ok: true, decision, host };
}

// ---------------------------------------------------------------------------
// XHR (fetch en el service worker)
// ---------------------------------------------------------------------------
function pushToSender(msg, sender, payload) {
  try {
    if (!sender || !sender.tab || sender.tab.id === undefined) return;
    const out = Object.assign({}, payload);
    if (msg && msg.sdChannel) out.ch = msg.sdChannel;
    const p = chrome.tabs.sendMessage(sender.tab.id, out, { frameId: sender.frameId });
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) {
    /* pestaña cerrada */
  }
}

async function handleXhr(msg, sender) {
  const controller = new AbortController();
  xhrControllers.set(msg.id, controller);
  const scriptId = msg.sdScriptId;
  const pageUrl = (sender && sender.tab && sender.tab.url) || '';

  let timedOut = false;
  let timer = null;
  if (msg.timeout > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, msg.timeout);
  }

  try {
    // «Permitir archivos locales»: las peticiones GM a file:// solo pasan según el ajuste (Blood op 50).
    // Con externals solo se permiten los archivos declarados como @require/@resource del propio script.
    let allowFile = false;
    if (isFileUrl(msg.url)) {
      const scriptsMap = await getScriptsMap();
      const sc = scriptsMap[scriptId];
      if (!sc) return { ok: false, error: 'script desconocido' };
      const fileUrl = splitUrlHash(msg.url).url;
      const declared = [].concat(sc.requires || []).map((r) => splitUrlHash(r).url).concat((sc.resourcesList || []).map((r) => (r && r.url) || '')).indexOf(fileUrl) !== -1;
      if (!fileAccessAllowed('request', declared)) return { ok: false, error: 'file_access_denied' };
      allowFile = true;
    }
    const gate = allowFile ? { ok: true } : await ensureConnect(scriptId, msg.url, pageUrl);
    if (!gate.ok) return { ok: false, error: gate.error };

    const headers = new Headers();
    if (msg.headers && typeof msg.headers === 'object') {
      for (const k of Object.keys(msg.headers)) {
        try {
          headers.set(k, String(msg.headers[k] == null ? '' : msg.headers[k]));
        } catch (_) {
          /* nombre inválido */
        }
      }
    }

    const init = {
      method: msg.method || 'GET',
      headers,
      redirect: msg.redirect === 'error' ? 'error' : msg.redirect === 'manual' ? 'manual' : 'follow',
      credentials: msg.anonymous ? 'omit' : 'include',
      cache: msg.nocache ? 'no-store' : msg.revalidate ? 'no-cache' : 'default',
      signal: controller.signal
    };
    if (msg.data !== null && msg.data !== undefined && !/^(GET|HEAD)$/i.test(init.method)) {
      if (msg.dataBase64) init.body = base64ToBytes(msg.data);
      else init.body = msg.data;
    }

    const res = await fetch(msg.url, init);

    // @connect también se comprueba sobre la URL final tras redirecciones
    if (res.url && res.url !== msg.url) {
      const finalGate = await ensureConnect(scriptId, res.url, pageUrl);
      if (!finalGate.ok) {
        try {
          controller.abort();
        } catch (_) {
          /* noop */
        }
        return { ok: false, error: finalGate.error };
      }
    }

    let responseHeaders = '';
    res.headers.forEach((value, key) => {
      responseHeaders += key + ': ' + value + '\r\n';
    });
    const contentType = res.headers.get('content-type') || '';
    const base = {
      ok: true,
      status: res.status,
      statusText: res.statusText || '',
      responseHeaders,
      finalUrl: res.url || msg.url,
      contentType
    };
    const rt = msg.responseType || 'text';
    const binary = rt === 'arraybuffer' || rt === 'blob';

    if (binary) {
      const buf = await res.arrayBuffer();
      return Object.assign(base, { responseBase64: bytesToBase64(new Uint8Array(buf)) });
    }

    if (msg.wantsProgress && res.body && typeof res.body.getReader === 'function') {
      const total = Number(res.headers.get('content-length') || 0) || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.length;
          if (msg.wantsProgress) {
            pushToSender(msg, sender, { type: 'SD_XHR_PROGRESS', id: msg.id, loaded, total, lengthComputable: total > 0 });
          }
        }
      }
      const all = new Uint8Array(loaded);
      let off = 0;
      for (const c of chunks) {
        all.set(c, off);
        off += c.length;
      }
      const text = new TextDecoder('utf-8').decode(all);
      return Object.assign(base, { responseText: text });
    }

    const text = await res.text();
    return Object.assign(base, { responseText: text });
  } catch (err) {
    if (timedOut) return { ok: false, error: 'timeout' };
    if (controller.signal.aborted) return { ok: false, error: 'abort' };
    if (isFileUrl(msg.url)) return { ok: false, error: 'No se pudo leer el archivo local: ' + String((err && err.message) || err) + '. Activa «Permitir acceso a las URL de archivo» en chrome://extensions.' };
    return { ok: false, error: String((err && err.message) || err) };
  } finally {
    if (timer) clearTimeout(timer);
    xhrControllers.delete(msg.id);
  }
}

// ---------------------------------------------------------------------------
// Descargas (chrome.downloads) con respuesta por promesa
// ---------------------------------------------------------------------------
function sanitizeFilename(name) {
  if (!name) return null;
  const n = String(name).replace(/^[\\/]+/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  if (!n || n === '.' || n === '..') return null;
  return n;
}

function filenameFromUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    const seg = String(u.pathname || '').split('/').pop() || '';
    return sanitizeFilename(decodeURIComponent(seg)) || '';
  } catch (_) {
    return '';
  }
}

// Descarga «Nativo»: el SW obtiene el contenido y la página pulsa un <a download> con data URL.
async function performNativeDownload(msg, sender, name) {
  if (!sender || !sender.tab || typeof sender.tab.id !== 'number') return { ok: false, error: 'not_supported' };
  let bytes;
  let mime = 'application/octet-stream';
  try {
    const res = await fetch(msg.url, { credentials: 'omit', cache: 'no-store', redirect: 'follow' });
    if (!res.ok) return { ok: false, error: 'http_' + res.status };
    mime = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() || 'application/octet-stream';
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (_) {
    return { ok: false, error: 'xhr_failed' };
  }
  const dataUrl = 'data:' + mime + ';base64,' + bytesToBase64(bytes);
  const ch = msg.sdChannel || 'scriptdeck:' + String(msg.sdScriptId || 'script');
  pushToTabFrame(sender.tab.id, sender.frameId || 0, ch, { type: 'SD_NATIVE_DOWNLOAD', id: msg.id, url: dataUrl, name: name || 'download' });
  return { ok: true, downloadId: 'native-' + msg.id, native: true };
}

// GM_download: «Modo de Descarga» (default/off/native/chrome) y «Extensiones de archivo en lista blanca»
// (Configuración > Descargas; normalización y decisión en Blood, ops 45-46).
function handleDownload(msg, sender) {
  return new Promise(async (resolve) => {
    const pageUrl = (sender && sender.tab && sender.tab.url) || '';
    try {
      const settings = await getSettings();
      const mode = ['default', 'off', 'native', 'chrome'].indexOf(settings.downloadsMode) !== -1 ? settings.downloadsMode : 'default';
      if (mode === 'off') {
        resolve({ ok: false, error: 'not_enabled' });
        return;
      }
      const gate = await ensureConnect(msg.sdScriptId, msg.url, pageUrl);
      if (!gate.ok) {
        resolve({ ok: false, error: gate.error });
        return;
      }
      const rawName = sanitizeFilename(msg.name) || filenameFromUrl(msg.url);
      let allowed = true;
      try {
        if (ScriptDeckCore && typeof ScriptDeckCore.downloadAllowed === 'function') {
          allowed = !!ScriptDeckCore.downloadAllowed(mode, settings.downloadWhitelist, msg.url, rawName || '');
        }
      } catch (_) {
        allowed = true;
      }
      if (!allowed) {
        resolve({ ok: false, error: 'not_whitelisted' });
        return;
      }
      if (mode === 'native') {
        resolve(await performNativeDownload(msg, sender, rawName || 'download'));
        return;
      }
      const apiOk = !!(chrome.downloads && typeof chrome.downloads.download === 'function');
      if (mode === 'chrome' && !apiOk) {
        resolve({ ok: false, error: 'not_supported' });
        return;
      }
      if (!apiOk) {
        resolve(await performNativeDownload(msg, sender, rawName || 'download'));
        return;
      }
      const options = { url: msg.url, saveAs: !!msg.saveAs };
      if (rawName) options.filename = rawName;
      const downloadId = await chrome.downloads.download(options);
      downloadIdsById.set(msg.id, downloadId);
      downloadWaiters.set(downloadId, {
        id: msg.id,
        tabId: sender && sender.tab && sender.tab.id,
        frameId: sender && sender.frameId,
        reply: resolve
      });
    } catch (e) {
      resolve({ ok: false, error: errText(e) });
    }
  });
}

chrome.downloads.onChanged.addListener((delta) => {
  if (!delta || !delta.state) return;
  const waiter = downloadWaiters.get(delta.id);
  if (!waiter) return;
  if (delta.state.current === 'complete') {
    downloadWaiters.delete(delta.id);
    downloadIdsById.delete(waiter.id);
    waiter.reply({ ok: true, downloadId: delta.id });
  } else if (delta.state.current === 'interrupted') {
    downloadWaiters.delete(delta.id);
    downloadIdsById.delete(waiter.id);
    waiter.reply({ ok: false, error: (delta.error && delta.error.current) || 'interrupted' });
  }
});

// ---------------------------------------------------------------------------
// Pestañas GM (GM_getTab / GM_saveTab / GM_getTabs)
// ---------------------------------------------------------------------------
const memTabStore = new Map();

async function tabStoreGet(scriptId) {
  try {
    if (chrome.storage.session) {
      const key = 'sdTabs:' + scriptId;
      const data = await chrome.storage.session.get(key);
      return data && data[key] && typeof data[key] === 'object' ? data[key] : {};
    }
  } catch (_) {
    /* noop */
  }
  return memTabStore.get(scriptId) || {};
}

async function tabStoreSet(scriptId, store) {
  try {
    if (chrome.storage.session) {
      await chrome.storage.session.set({ ['sdTabs:' + scriptId]: store });
      return;
    }
  } catch (_) {
    /* noop */
  }
  memTabStore.set(scriptId, store);
}

// ---------------------------------------------------------------------------
// Notificaciones (GM_notification)
// ---------------------------------------------------------------------------
function pushToTabFrame(tabId, frameId, ch, payload) {
  try {
    const out = Object.assign({}, payload);
    if (ch) out.ch = ch;
    const p = chrome.tabs.sendMessage(tabId, out, { frameId: frameId || 0 });
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (_) {
    /* noop */
  }
}

async function handleNotify(msg, sender) {
  const id = String(msg.id || 'sd-notif-' + Date.now().toString(36));
  const iconUrl = /^https?:\/\//i.test(msg.image || '') || /^data:image\//i.test(msg.image || '') ? msg.image : chrome.runtime.getURL(DEFAULT_ICON);
  const options = {
    type: 'basic',
    iconUrl,
    title: String(msg.title || 'Tampermonkey').slice(0, 120) || 'Tampermonkey',
    message: String(msg.text || '').slice(0, 400) || ' ',
    silent: !!msg.silent,
    requireInteraction: false
  };
  const entry = {
    tabId: sender && sender.tab ? sender.tab.id : null,
    frameId: sender ? sender.frameId : 0,
    ch: msg.sdChannel || '',
    clicked: false,
    timeoutTimer: null
  };
  notifications.set(id, entry);
  if (msg.timeout > 0) {
    entry.timeoutTimer = setTimeout(() => {
      try {
        chrome.notifications.clear(id);
      } catch (_) {
        /* noop */
      }
    }, msg.timeout);
  }
  try {
    await chrome.notifications.create(id, options);
  } catch (e) {
    notifications.delete(id);
    return { ok: false, error: errText(e) };
  }
  return { ok: true, id };
}

if (chrome.notifications) {
  chrome.notifications.onClicked.addListener((notifId) => {
    const entry = notifications.get(notifId);
    if (!entry) return;
    entry.clicked = true;
    if (entry.timeoutTimer) clearTimeout(entry.timeoutTimer);
    notifications.delete(notifId);
    if (entry.tabId !== null && entry.tabId !== undefined) {
      pushToTabFrame(entry.tabId, entry.frameId, entry.ch, { type: 'SD_NOTIFY_EVENT', id: notifId, event: 'click' });
    }
    try {
      chrome.notifications.clear(notifId);
    } catch (_) {
      /* noop */
    }
  });
  chrome.notifications.onClosed.addListener((notifId) => {
    const entry = notifications.get(notifId);
    if (!entry) return;
    if (entry.timeoutTimer) clearTimeout(entry.timeoutTimer);
    notifications.delete(notifId);
    if (!entry.clicked && entry.tabId !== null && entry.tabId !== undefined) {
      pushToTabFrame(entry.tabId, entry.frameId, entry.ch, { type: 'SD_NOTIFY_EVENT', id: notifId, event: 'close' });
    }
  });
}

// ---------------------------------------------------------------------------
// Comandos de menú (GM_registerMenuCommand) -> popup + menú contextual
// ---------------------------------------------------------------------------
async function rebuildContextMenus() {
  if (!chrome.contextMenus) return;
  if (menuRebuildQueued) {
    menuRebuildPending = true;
    return;
  }
  menuRebuildQueued = true;
  try {
    const settings = await getSettings();
    let activeTabId = null;
    try {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      if (tabs && tabs[0]) activeTabId = tabs[0].id;
    } catch (_) {
      /* noop */
    }
    const entries = [];
    for (const [key, rec] of menuCommands) {
      if (activeTabId !== null && rec.tabId !== activeTabId) continue;
      entries.push(['cmd', '1', String(rec.scriptId || ''), String(rec.scriptName || ''), String(rec.key || key), String(rec.name || '')]);
    }
    // Scripts @run-at context-menu: se ofrecen para ejecutarlos a mano en la página activa.
    let runItems = [];
    try {
      const scriptsAll = await getScriptsMap();
      runItems = Object.values(scriptsAll).filter((s) => s.enabled && s.kind !== 'style' && effectiveRunAt(s) === 'context-menu');
    } catch (_) {
      runItems = [];
    }
    for (const s of runItems) entries.push(['run', '1', String(s.id || ''), String(s.name || ''), '', '']);
    // El plan (grupos por script, etiquetas limpias, filtros y orden) lo construye el núcleo Blood (op 34).
    const flags = [settings.contextMenuEnabled !== false, settings.contextMenuScripts !== false, settings.contextMenuCommands !== false];
    let plan = null;
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.ctxMenuPlan === 'function') plan = ScriptDeckCore.ctxMenuPlan(flags, entries);
    } catch (_) {
      plan = null;
    }
    if (!plan || typeof plan !== 'object' || !Array.isArray(plan.items)) plan = { root: 'Tampermonkey', enabled: flags[0], items: [] };
    await new Promise((resolve) => {
      try {
        chrome.contextMenus.removeAll(() => resolve());
      } catch (_) {
        resolve();
      }
    });
    contextMenuKeys.clear();
    if (!plan.enabled) return;
    try {
      chrome.contextMenus.create({ id: 'sd-install-link', title: trSw('Instalar userscript con Tampermonkey'), contexts: ['link'] }, () => void chrome.runtime.lastError);
    } catch (_) {
      /* noop */
    }
    if (!plan.items.length) return;
    await new Promise((resolve) => {
      chrome.contextMenus.create({ id: 'sd-menu-root', title: String(plan.root || 'Tampermonkey'), contexts: ['page', 'action', 'selection'] }, () => resolve());
    });
    const ICONS = { group: '\uD83D\uDEE0\uFE0F ', command: '\uD83D\uDD27 ', run: '\u25B6 ' };
    for (const it of plan.items) {
      if (!it || !it.id) continue;
      const kind = String(it.kind || '');
      if (kind === 'command' && it.key) contextMenuKeys.set(String(it.id), String(it.key));
      else if (kind === 'run' && it.scriptId) contextMenuKeys.set(String(it.id), 'run:' + String(it.scriptId));
      const parentId = it.parent && String(it.parent) !== 'sd-menu-root' ? String(it.parent) : 'sd-menu-root';
      try {
        chrome.contextMenus.create(
          { id: String(it.id), parentId, title: (ICONS[kind] || '') + String(it.title || ''), contexts: ['page', 'action', 'selection'] },
          () => void chrome.runtime.lastError
        );
      } catch (_) {
        /* noop */
      }
    }
  } catch (e) {
    console.error('[Bloodmonkey] contextMenus', e);
  } finally {
    menuRebuildQueued = false;
    if (menuRebuildPending) {
      menuRebuildPending = false;
      setTimeout(() => {
        rebuildContextMenus().catch(() => {});
      }, 60);
    }
  }
}

if (chrome.contextMenus) {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'sd-install-link' && info.linkUrl) {
      chrome.tabs.create({ url: installPageUrl(info.linkUrl) }).catch(() => {});
      return;
    }
    const key = contextMenuKeys.get(info.menuItemId);
    if (!key) return;
    if (String(key).indexOf('run:') === 0) {
      runContextMenuScript(String(key).slice(4), tab && typeof tab.id === 'number' ? tab.id : undefined).catch((e) => console.error('[Bloodmonkey] run context-menu', e));
      return;
    }
    const rec = menuCommands.get(key);
    if (!rec) return;
    pushToTabFrame(rec.tabId, rec.frameId, rec.ch, { type: 'SD_MENU_CLICK', cmdId: rec.cmdId });
  });
}

// Política de cookies para GM_cookie (Configuración > Seguridad): delega en Blood (op 43) con respaldo JS.
async function cookiePolicy(action, httpOnly) {
  try {
    const st = await getSettings();
    const mode = ['all', '!httponly', 'off'].indexOf(st.cookieAccess) !== -1 ? st.cookieAccess : 'all';
    let d = null;
    if (ScriptDeckCore && typeof ScriptDeckCore.cookieAccess === 'function') d = ScriptDeckCore.cookieAccess(action, mode, !!httpOnly);
    if (d === 'allow' || d === 'strip' || d === 'deny') return d;
    if (mode === 'off') return 'deny';
    if (mode === '!httponly') {
      if (action === 'list') return 'strip';
      if (httpOnly) return 'deny';
    }
    return 'allow';
  } catch (_) {
    return 'allow';
  }
}

// ---------------------------------------------------------------------------
// Mensajes: tabla de handlers (todas las peticiones responden por sendResponse)
// ---------------------------------------------------------------------------
const HANDLERS = {
  SD_XHR: (msg, sender) => handleXhr(msg, sender),

  SD_XHR_ABORT: (msg) => {
    const controller = xhrControllers.get(msg.id);
    if (controller) {
      controller.abort();
      xhrControllers.delete(msg.id);
    }
    return { ok: true };
  },

  SD_DOWNLOAD: (msg, sender) => handleDownload(msg, sender),

  SD_DOWNLOAD_ABORT: (msg) => {
    const dlId = downloadIdsById.get(msg.id);
    if (dlId !== undefined) {
      downloadIdsById.delete(msg.id);
      const waiter = downloadWaiters.get(dlId);
      if (waiter) {
        downloadWaiters.delete(dlId);
        try {
          waiter.reply({ ok: false, error: 'abort' });
        } catch (_) {
          /* noop */
        }
      }
      try {
        chrome.downloads.cancel(dlId).catch(() => {});
      } catch (_) {
        /* noop */
      }
    }
    return { ok: true };
  },

  SD_OPEN_TAB: async (msg, sender) => {
    const url = String(msg.url || '');
    if (!/^(https?|ftp|file):/i.test(url) && !/^chrome-extension:\/\//i.test(url)) return { ok: false, error: 'URL no permitida' };
    const props = { url, active: msg.active !== false };
    if (msg.insert && sender && sender.tab && sender.tab.index !== undefined) {
      props.index = sender.tab.index + 1;
      props.openerTabId = sender.tab.id;
    }
    const tab = await chrome.tabs.create(props);
    if (msg.id) openTabOwners.set(String(msg.sdScriptId || '') + '|' + msg.id, tab.id);
    return { ok: true, tabId: tab.id };
  },

  SD_TAB_CLOSE_BY_OWNER: (msg) => {
    const key = String(msg.sdScriptId || '') + '|' + msg.id;
    const tabId = openTabOwners.get(key);
    if (tabId !== undefined) {
      openTabOwners.delete(key);
      chrome.tabs.remove(tabId).catch(() => {});
    }
    return { ok: true };
  },

  SD_TAB_CLOSE: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    try {
      const tabs = await chrome.tabs.query({ windowId: sender.tab.windowId });
      if (tabs.length <= 1) return { ok: false, error: 'no se puede cerrar la última pestaña' };
      await chrome.tabs.remove(sender.tab.id);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_TAB_FOCUS: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    try {
      await chrome.tabs.update(sender.tab.id, { active: true });
      if (sender.tab.windowId !== undefined) await chrome.windows.update(sender.tab.windowId, { focused: true }).catch(() => {});
      return { ok: true };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_TAB_GET: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    const store = await tabStoreGet(msg.sdScriptId);
    return { ok: true, tab: store[sender.tab.id] || {} };
  },

  SD_TAB_SAVE: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    const store = await tabStoreGet(msg.sdScriptId);
    store[sender.tab.id] = msg.tab && typeof msg.tab === 'object' ? msg.tab : {};
    await tabStoreSet(msg.sdScriptId, store);
    return { ok: true };
  },

  SD_TAB_GET_ALL: async (msg) => {
    const store = await tabStoreGet(msg.sdScriptId);
    return { ok: true, tabs: store };
  },

  SD_NOTIFY: (msg, sender) => handleNotify(msg, sender),

  SD_MENU_REGISTER: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    const scriptId = String(msg.sdScriptId || 'script');
    const scripts = await getScriptsMap();
    const script = scripts[scriptId];
    const key = sender.tab.id + ':' + (sender.frameId || 0) + ':' + scriptId + ':' + msg.cmdId;
    const docId = sender.documentId || '';
    for (const [k, rec] of menuCommands) {
      if (rec.tabId === sender.tab.id && rec.frameId === (sender.frameId || 0) && rec.scriptId === scriptId && rec.documentId !== docId) {
        menuCommands.delete(k);
      }
    }
    menuCommands.set(key, {
      key,
      tabId: sender.tab.id,
      frameId: sender.frameId || 0,
      documentId: docId,
      scriptId,
      scriptName: script ? script.name : '',
      cmdId: msg.cmdId,
      name: String(msg.name || 'Comando'),
      title: String(msg.title || ''),
      accessKey: String(msg.accessKey || ''),
      autoClose: msg.autoClose !== false,
      ch: msg.sdChannel || 'scriptdeck:' + scriptId
    });
    scheduleMenuRebuild();
    return { ok: true, key };
  },

  SD_MENU_UNREGISTER: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    const scriptId = String(msg.sdScriptId || 'script');
    for (const [k, rec] of menuCommands) {
      if (rec.tabId === sender.tab.id && rec.frameId === (sender.frameId || 0) && rec.scriptId === scriptId && rec.cmdId === msg.cmdId) {
        menuCommands.delete(k);
      }
    }
    scheduleMenuRebuild();
    return { ok: true };
  },

  SD_MENU_INVOKE: async (msg) => {
    const rec = menuCommands.get(msg.key);
    if (!rec) return { ok: false, error: 'comando no disponible' };
    pushToTabFrame(rec.tabId, rec.frameId, rec.ch, { type: 'SD_MENU_CLICK', cmdId: rec.cmdId });
    return { ok: true };
  },

  SD_AUDIO_SET_MUTE: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    try {
      await chrome.tabs.update(sender.tab.id, { muted: !!msg.isMuted });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_AUDIO_GET_STATE: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    try {
      const tab = await chrome.tabs.get(sender.tab.id);
      return {
        ok: true,
        state: {
          isMuted: !!(tab.mutedInfo && tab.mutedInfo.muted),
          muteReason: tab.mutedInfo && tab.mutedInfo.muted ? tab.mutedInfo.reason || 'extension' : undefined,
          isAudible: !!tab.audible
        }
      };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_AUDIO_ADD_LISTENER: async (msg, sender) => {
    if (!sender || !sender.tab) return { ok: false, error: 'sin pestaña' };
    const listenerId = String(msg.listenerId || '');
    if (!listenerId) return { ok: false, error: 'listener inválido' };
    audioListeners.set(listenerId, {
      listenerId,
      tabId: sender.tab.id,
      frameId: sender.frameId || 0,
      ch: msg.sdChannel || 'scriptdeck:' + String(msg.sdScriptId || 'script'),
      scriptId: String(msg.sdScriptId || '')
    });
    return { ok: true };
  },

  SD_AUDIO_REMOVE_LISTENER: async (msg) => {
    if (msg.listenerId) audioListeners.delete(String(msg.listenerId));
    return { ok: true };
  },

  SD_COOKIE_LIST: async (msg, sender) => {
    const scripts = await getScriptsMap();
    const script = scripts[msg.sdScriptId];
    const details = msg.details || {};
    const url = details.url || (sender && sender.tab && sender.tab.url) || '';
    if (!script || !url || !matchesAny(script, url)) return { ok: false, error: 'not_allowed' };
    const filter = {};
    for (const k of ['url', 'name', 'domain', 'path', 'secure', 'session', 'storeId', 'partitionKey']) {
      if (details[k] !== undefined) filter[k] = details[k];
    }
    if (!filter.url) filter.url = url;
    // «Permitir que los scripts accedan a las cookies»: all / !httponly (oculta HttpOnly) / off (Blood, op 43).
    const policy = await cookiePolicy('list', false);
    if (policy === 'deny') return { ok: false, error: 'cookies_disabled' };
    try {
      const cookies = await chrome.cookies.getAll(filter);
      if (policy === 'strip') return { ok: true, cookies: cookies.filter((c) => !c.httpOnly) };
      return { ok: true, cookies };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_COOKIE_SET: async (msg, sender) => {
    const scripts = await getScriptsMap();
    const script = scripts[msg.sdScriptId];
    const details = Object.assign({}, msg.details || {});
    const url = details.url || (sender && sender.tab && sender.tab.url) || '';
    if (!script || !url || !matchesAny(script, url)) return { ok: false, error: 'not_allowed' };
    const props = {};
    for (const k of ['url', 'name', 'value', 'domain', 'path', 'secure', 'httpOnly', 'expirationDate', 'storeId', 'sameSite', 'firstPartyDomain', 'partitionKey']) {
      if (details[k] !== undefined) props[k] = details[k];
    }
    if (!props.url) props.url = url;
    const policy = await cookiePolicy('set', !!props.httpOnly);
    if (policy === 'deny') return { ok: false, error: props.httpOnly ? 'cookies_httponly_forbidden' : 'cookies_disabled' };
    try {
      await chrome.cookies.set(props);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_COOKIE_DELETE: async (msg, sender) => {
    const scripts = await getScriptsMap();
    const script = scripts[msg.sdScriptId];
    const details = msg.details || {};
    const url = details.url || (sender && sender.tab && sender.tab.url) || '';
    if (!script || !url || !matchesAny(script, url)) return { ok: false, error: 'not_allowed' };
    if (!details.name) return { ok: false, error: 'falta name' };
    let existingCookie = null;
    try {
      const getDetails = { url, name: String(details.name) };
      if (details.storeId !== undefined) getDetails.storeId = details.storeId;
      if (details.partitionKey !== undefined) getDetails.partitionKey = details.partitionKey;
      existingCookie = await chrome.cookies.get(getDetails);
    } catch (_) {
      existingCookie = null;
    }
    const policy = await cookiePolicy('delete', !!(existingCookie && existingCookie.httpOnly));
    if (policy === 'deny') return { ok: false, error: existingCookie && existingCookie.httpOnly ? 'cookies_httponly_forbidden' : 'cookies_disabled' };
    try {
      await chrome.cookies.remove({ url, name: String(details.name), storeId: details.storeId, partitionKey: details.partitionKey });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_CONNECT_DECIDE: async (msg) => {
    if (!msg.promptId) return { ok: false, error: 'falta promptId' };
    return await decideConnect(msg.promptId, String(msg.decision || 'once'), !!msg.domainOnly);
  },

  SD_CONNECT_REVOKE: async (msg) => {
    const grants = await getConnectGrants();
    const g = grants[msg.scriptId];
    if (!g) return { ok: true };
    if (!msg.host || msg.host === '*') delete grants[msg.scriptId];
    else {
      if (g.hosts) delete g.hosts[msg.host];
      grants[msg.scriptId] = g;
    }
    await setConnectGrants(grants);
    return { ok: true };
  },

  SD_OPEN_MANAGER: async () => {
    await chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') });
    return { ok: true };
  },

  SD_GET_STATE: async (msg) => {
    await ScriptDeckCore.ready;
    // Una sola lectura por lotes de chrome.storage.local (scripts/settings/connectGrants salen de la caché si están).
    const cached = !!(scriptsCache && settingsCache && connectGrantsCache);
    let data = {};
    try {
      const keys = cached
        ? [STORE_RUNTIME, STORE_CONNECT_PROMPTS, STORE_TRASH, STORE_UPDATES, STORE_STATS, STORE_GM_VALUES]
        : [STORE_SCRIPTS, STORE_RUNTIME, STORE_CONNECT_PROMPTS, STORE_SETTINGS, STORE_TRASH, STORE_UPDATES, STORE_STATS, STORE_CONNECT_GRANTS, STORE_GM_VALUES];
      data = (await chrome.storage.local.get(keys)) || {};
    } catch (_) {
      data = {};
    }
    const scripts = scriptsCache || (data[STORE_SCRIPTS] && typeof data[STORE_SCRIPTS] === 'object' ? data[STORE_SCRIPTS] : {});
    const runtime = data[STORE_RUNTIME] || { apiAvailable: false, errors: {}, at: 0 };
    const prompts = Array.isArray(data[STORE_CONNECT_PROMPTS]) ? data[STORE_CONNECT_PROMPTS] : [];
    const list = Object.values(scripts)
      .map(summarize)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
    let tabId = typeof msg.tabId === 'number' ? msg.tabId : null;
    if (tabId === null) {
      try {
        const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        if (tabs && tabs[0]) tabId = tabs[0].id;
      } catch (_) {
        /* noop */
      }
    }
    const menus = [];
    for (const [key, rec] of menuCommands) {
      if (tabId !== null && rec.tabId !== tabId) continue;
      menus.push({ key, scriptId: rec.scriptId, scriptName: rec.scriptName, cmdId: rec.cmdId, name: rec.name, title: rec.title, accessKey: rec.accessKey, autoClose: rec.autoClose });
    }
    const settings = settingsCache || applySettingsCache(Object.assign({}, DEFAULT_SETTINGS, data[STORE_SETTINGS] && typeof data[STORE_SETTINGS] === 'object' ? data[STORE_SETTINGS] : {}));
    const trashRaw = Array.isArray(data[STORE_TRASH]) ? data[STORE_TRASH] : [];
    const trash = trashRaw.map((t) => ({
      id: t.id,
      deletedAt: t.deletedAt,
      name: (t.script && t.script.name) || t.id,
      version: (t.script && t.script.version) || '',
      kind: (t.script && t.script.kind) || 'script'
    }));
    const updatesRaw = data[STORE_UPDATES] && typeof data[STORE_UPDATES] === 'object' ? data[STORE_UPDATES] : {};
    const updates = Object.values(updatesRaw).map((u) => ({
      id: u.id,
      name: u.name,
      currentVersion: u.currentVersion,
      version: u.version,
      url: u.url,
      localModified: !!u.localModified,
      foundAt: u.foundAt || 0
    }));
    const stats = data[STORE_STATS] && typeof data[STORE_STATS] === 'object' ? data[STORE_STATS] : {};
    const connectGrants = connectGrantsCache || (data[STORE_CONNECT_GRANTS] && typeof data[STORE_CONNECT_GRANTS] === 'object' ? data[STORE_CONNECT_GRANTS] : {});
    const gmValues = data[STORE_GM_VALUES] && typeof data[STORE_GM_VALUES] === 'object' ? data[STORE_GM_VALUES] : {};
    return {
      ok: true,
      apiAvailable: userScriptsApi() !== null,
      connectGrants,
      gmValues,
      managed: managedPolicy,
      mcp: { connected: !!mcpStatus.connected, port: mcpStatus.port || 0, lastError: mcpStatus.lastError || '', configured: !!settings.mcpCode },
      runtime: {
        apiAvailable: !!runtime.apiAvailable,
        at: runtime.at || 0,
        errors: runtime.errors || {}
      },
      scripts: list,
      prompts,
      menus,
      trash,
      updates,
      stats,
      settings,
      core: {
        available: ScriptDeckCore.available(),
        version: ScriptDeckCore.version(),
        languages: ScriptDeckCore.languages()
      },
      extensionVersion: chrome.runtime.getManifest().version
    };
  },

  SD_GET_SCRIPT: async (msg) => {
    const scripts = await getScriptsMap();
    const s = scripts[msg.id];
    if (!s) return { ok: false, error: 'script desconocido' };
    return { ok: true, script: s };
  },

  SD_SAVE_SCRIPT: async (msg) => await saveScript(msg.payload || {}),

  SD_DELETE_SCRIPT: async (msg) => await deleteScript(msg.id, !!msg.permanent),

  SD_TOGGLE: async (msg) => await toggleScript(msg.id, !!msg.enabled),

  SD_RUN_SCRIPT: async (msg) => await runContextMenuScript(msg.id, msg.tabId),

  SD_SYNC: async () => {
    const runtime = await syncAll();
    return { ok: true, apiAvailable: !!(runtime && runtime.apiAvailable), errors: (runtime && runtime.errors) || {} };
  },

  SD_SCRIPT_RUN: async (msg) => {
    const id = String(msg.sdScriptId || '');
    if (!id) return { ok: false };
    const scripts = await getScriptsMap();
    if (!scripts[id]) return { ok: false };
    await updateStats((stats) => {
      const cur = stats[id] || { runs: 0, lastRun: 0 };
      cur.runs = (cur.runs || 0) + 1;
      cur.lastRun = Date.now();
      if (msg.url) cur.lastUrl = String(msg.url);
      stats[id] = cur;
    });
    await updateBadgeForActiveTab();
    return { ok: true };
  },

  SD_SCRIPT_TIME: async (msg) => {
    const id = String(msg.sdScriptId || '');
    const ms = Math.round(Math.max(0, Math.min(600000, Number(msg.ms) || 0)) * 10) / 10;
    if (!id || !(ms >= 50)) return { ok: false };
    const scripts = await getScriptsMap();
    const s = scripts[id];
    if (!s) return { ok: false };
    const settings = await getSettings();
    const threshold = slowScriptMsOf(settings);
    const slow = ms >= threshold;
    let notify = false;
    await updateStats((stats) => {
      const cur = stats[id] || { runs: 0, lastRun: 0 };
      cur.lastMs = ms;
      if (!(cur.maxMs >= ms)) {
        cur.maxMs = ms;
        cur.maxMsAt = Date.now();
      }
      if (slow) {
        cur.slow = (cur.slow || 0) + 1;
        cur.lastSlowAt = Date.now();
        cur.lastSlowMs = ms;
        const lastNotified = slowNotifyAt.get(id) || 0;
        if (settings.slowScriptNotify !== false && Date.now() - lastNotified >= SLOW_NOTIFY_COOLDOWN_MS) {
          slowNotifyAt.set(id, Date.now());
          notify = true;
        }
      }
      stats[id] = cur;
    });
    if (notify) {
      try {
        await showTimedNotification(
          'sd-slow-' + id + '-' + Date.now(),
          {
            title: trSw('Script lento'),
            message: trSwFmt('El userscript «{0}» ha tardado {1} s en ejecutarse en esta página.', s.name || id, (ms / 1000).toFixed(1))
          },
          Number(settings.updateHideAfter) || 0
        );
      } catch (_) {
        /* noop */
      }
    }
    return { ok: true, ms, slow };
  },

  SD_SAVE_SETTINGS: async (msg) => {
    const patch = Object.assign({}, msg.settings || {});
    if (managedPolicy.active) {
      for (const k of Object.keys(managedPolicy.settings)) delete patch[k];
    }
    const before = await getSettings();
    const settings = await saveSettings(patch);
    // Re-sincronizar si cambia algo que afecta al registro/compuerta de los scripts (lista negra, pausa global,
    // filtro de páginas o modo sandbox).
    const syncKeys = ['blacklist', 'globalEnabled', 'pageFilterMode', 'pageWhitelist', 'pageBlacklist', 'sandboxMode', 'includeMode', 'fileAccess'];
    let syncChanged = false;
    for (const k of syncKeys) {
      if (JSON.stringify(before[k]) !== JSON.stringify(settings[k])) syncChanged = true;
    }
    if (syncChanged) {
      try {
        await syncAll();
        await updateBadgeForActiveTab();
      } catch (_) {
        /* noop */
      }
    }
    return { ok: true, settings };
  },

  SD_UPDATE_SCRIPT_SETTINGS: async (msg) => await updateScriptSettings(msg.id, msg.patch || {}),

  SD_CHECK_UPDATES: async (msg) => await computeUpdatesFromNetwork(!!msg.manual),

  SD_APPLY_UPDATE: async (msg) => await applyUpdate(msg.id),

  SD_DISMISS_UPDATE: async (msg) => {
    const ups = await getUpdates();
    if (ups[msg.id]) {
      delete ups[msg.id];
      await setUpdates(ups);
    }
    return { ok: true };
  },

  SD_RESTORE_TRASH: async (msg) => {
    const trash = await getTrash();
    const idx = trash.findIndex((t) => t.id === msg.id);
    if (idx === -1) return { ok: false, error: 'no está en la papelera' };
    const item = trash.splice(idx, 1)[0];
    await setTrash(trash);
    const scripts = await getScriptsMap();
    let id = item.script.id && !scripts[item.script.id] ? item.script.id : newScriptId(scripts, item.script.name);
    scripts[id] = Object.assign({}, item.script, { id, updatedAt: Date.now() });
    await setScriptsMap(scripts);
    await syncAll();
    return { ok: true, id };
  },

  SD_DELETE_TRASH: async (msg) => {
    if (managedPolicy.active && managedPolicy.disableScriptDelete) return { ok: false, error: 'La política gestionada impide eliminar scripts.' };
    const trash = await getTrash();
    await setTrash(trash.filter((t) => t.id !== msg.id));
    return { ok: true };
  },

  SD_EMPTY_TRASH: async () => {
    if (managedPolicy.active && managedPolicy.disableScriptDelete) return { ok: false, error: 'La política gestionada impide eliminar scripts.' };
    await setTrash([]);
    return { ok: true };
  },

  SD_EXPORT_ALL: async () => await exportAll(),

  SD_IMPORT_ALL: async (msg) => await importAll(msg.data),

  SD_MCP_CONNECT: async (msg) => {
    const res = await connectMcp(msg.code);
    if (res.ok) await saveSettings({ mcpCode: res.code });
    return res;
  },

  SD_MCP_DISCONNECT: async () => {
    await saveSettings({ mcpCode: '' });
    return disconnectMcp();
  },

  SD_WEBDAV_AUTO_INFO: async () => ({ ok: true, state: lastAutoWebdav, pending: !!autoWebdavTimer, running: !!autoWebdavRunning, configured: await autoWebdavConfigured() }),
  SD_WEBDAV_AUTO_FLUSH: async () => await flushAutoWebdav('manual'),
  SD_FACTORY_RESET: async () => await factoryReset(),

  SD_WEBDAV_UPLOAD: async () => {
    try {
      return await webdavUpload();
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_WEBDAV_DOWNLOAD: async () => {
    try {
      return await webdavDownload();
    } catch (e) {
      return { ok: false, error: errText(e) };
    }
  },

  SD_GM_SYNC: async (msg) => {
    const sid = String(msg.sdScriptId || '');
    if (!sid) return { ok: false };
    const scripts = await getScriptsMap();
    if (!scripts[sid]) return { ok: false };
    const origin = String(msg.origin || '');
    if (!/^https?:\/\//i.test(origin)) return { ok: false };
    const values = msg.values && typeof msg.values === 'object' ? msg.values : {};
    let json;
    try {
      json = JSON.stringify(values);
    } catch (_) {
      return { ok: false };
    }
    if (json.length > 200000) return { ok: false, error: 'datos GM demasiado grandes' };
    return await queueGmSync(async () => {
      const all = await getGmValues();
      all[sid] = all[sid] || {};
      all[sid][origin] = values;
      await setGmValues(all);
      return { ok: true };
    });
  },

  SD_GM_WRITE: async (msg) => {
    const sid = String(msg.id || '');
    const origin = String(msg.origin || '');
    const key = String(msg.key || '');
    const remove = !!msg.remove;
    if (!sid || !origin || !key) return { ok: false, error: 'Faltan datos (script, origen o clave)' };
    if (!/^https?:\/\/[^/]+$/i.test(origin)) return { ok: false, error: 'Origen no válido' };
    const scripts = await getScriptsMap();
    if (!scripts[sid]) return { ok: false, error: 'script desconocido' };
    let raw = null;
    if (!remove) {
      if (msg.value === undefined) return { ok: false, error: 'Falta el valor' };
      try {
        const json = JSON.stringify(msg.value);
        raw = json === undefined ? 'null' : json;
      } catch (_) {
        return { ok: false, error: 'Valor no serializable' };
      }
      if (raw.length > 200000) return { ok: false, error: 'valor demasiado grande' };
    }
    // Buscar una pestaña abierta del origen para escribir en su localStorage real
    let tabId = null;
    try {
      const tabs = await chrome.tabs.query({});
      const cands = (tabs || []).filter((t) => {
        if (!t.id || typeof t.url !== 'string') return false;
        if (t.url === origin) return true;
        return /^[/?#]/.test(t.url.slice(origin.length)) && t.url.indexOf(origin) === 0;
      });
      const chosen = cands.find((t) => t.active) || cands[0];
      if (chosen) tabId = chosen.id;
    } catch (_) {
      /* noop */
    }
    if (tabId === null) {
      return { ok: false, error: 'Abre una pestaña de ' + origin + ' para editar su almacenamiento GM' };
    }
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: (storageKey, valueRaw) => {
          try {
            if (valueRaw === null) localStorage.removeItem(storageKey);
            else localStorage.setItem(storageKey, valueRaw);
            return true;
          } catch (_) {
            return false;
          }
        },
        args: ['__scriptdeck_gm__:' + sid + ':' + key, remove ? null : raw]
      });
    } catch (e) {
      return { ok: false, error: 'No se pudo escribir en la pestaña: ' + errText(e) };
    }
    await queueGmSync(async () => {
      const all = await getGmValues();
      all[sid] = all[sid] || {};
      all[sid][origin] = all[sid][origin] && typeof all[sid][origin] === 'object' ? all[sid][origin] : {};
      if (remove) delete all[sid][origin][key];
      else all[sid][origin][key] = msg.value;
      if (!Object.keys(all[sid][origin]).length) delete all[sid][origin];
      if (!Object.keys(all[sid]).length) delete all[sid];
      await setGmValues(all);
    });
    const fresh = (await getGmValues())[sid] || {};
    return { ok: true, id: sid, origin, key, removed: remove, values: fresh[origin] || {} };
  },

  SD_MSG_REGISTER: async (msg, sender) => {
    const inst = String(msg.sdInstance || '');
    if (!inst || !sender || !sender.tab) return { ok: false };
    const scriptId = String(msg.sdScriptId || '');
    const docId = sender.documentId || '';
    for (const [k, r] of msgInstances) {
      if (r.tabId === sender.tab.id && r.frameId === (sender.frameId || 0) && r.scriptId === scriptId && r.documentId !== docId) msgInstances.delete(k);
    }
    msgInstances.set(inst, { instance: inst, tabId: sender.tab.id, frameId: sender.frameId || 0, documentId: docId, scriptId, ch: 'scriptdeck:' + scriptId });
    return { ok: true };
  },

  SD_MSG_PUBLISH: async (msg, sender) => {
    const from = String(msg.sdInstance || '');
    for (const rec of Array.from(msgInstances.values())) {
      if (rec.instance === from) continue;
      pushToTabFrame(rec.tabId, rec.frameId, rec.ch, { type: 'SD_MSG_EVENT', from, data: msg.data === undefined ? null : msg.data });
    }
    return { ok: true };
  },

  SD_MSG_DIRECT: async (msg, sender) => {
    const from = String(msg.sdInstance || '');
    const rec = msgInstances.get(String(msg.target || ''));
    if (!rec) return { ok: false };
    pushToTabFrame(rec.tabId, rec.frameId, rec.ch, { type: 'SD_MSG_EVENT', from, data: msg.data === undefined ? null : msg.data });
    return { ok: true };
  },

  SD_SYNC: async () => {
    const runtime = await syncAll();
    return { ok: true, apiAvailable: !!runtime.apiAvailable, errors: runtime.errors || {} };
  },

  SD_FETCH_TEXT: async (msg) => {
    const url = String(msg.url || '');
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: 'URL no válida (solo http/https)' };
    const text = await fetchText(url);
    return { ok: true, text };
  }
};

function scheduleMenuRebuild() {
  rebuildContextMenus().catch(() => {});
}

// Autorización de mensajes:
//  - Internos (páginas de la extensión: manager, popup, install): sender.id es el de la extensión y
//    sender.url empieza por chrome-extension://<id>/. Pueden usar cualquier handler.
//  - Userscripts (mundo USER_SCRIPT o puente MAIN, que comparten URL de la página): solo los tipos de
//    USERSCRIPT_MESSAGE_TYPES y con el sdToken del script (si no, { ok: false, error: 'forbidden' }).
//    Cualquier otro tipo (SD_SAVE_SETTINGS, SD_EXPORT_ALL, SD_SAVE_SCRIPT, SD_WEBDAV_*, ...) se rechaza.
const USERSCRIPT_MESSAGE_TYPES = new Set([
  'SD_AUDIO_ADD_LISTENER',
  'SD_AUDIO_GET_STATE',
  'SD_AUDIO_REMOVE_LISTENER',
  'SD_AUDIO_SET_MUTE',
  'SD_COOKIE_LIST',
  'SD_COOKIE_SET',
  'SD_COOKIE_DELETE',
  'SD_DOWNLOAD',
  'SD_DOWNLOAD_ABORT',
  'SD_GM_SYNC',
  'SD_MENU_REGISTER',
  'SD_MENU_UNREGISTER',
  'SD_MSG_DIRECT',
  'SD_MSG_PUBLISH',
  'SD_MSG_REGISTER',
  'SD_NOTIFY',
  'SD_OPEN_TAB',
  'SD_SCRIPT_RUN',
  'SD_SCRIPT_TIME',
  'SD_TAB_CLOSE',
  'SD_TAB_CLOSE_BY_OWNER',
  'SD_TAB_FOCUS',
  'SD_TAB_GET',
  'SD_TAB_GET_ALL',
  'SD_TAB_SAVE',
  'SD_XHR',
  'SD_XHR_ABORT'
]);

function isInternalSender(sender) {
  try {
    if (!sender || sender.id !== chrome.runtime.id) return false;
    const base = chrome.runtime.getURL('');
    return typeof sender.url === 'string' && sender.url.indexOf(base) === 0;
  } catch (_) {
    return false;
  }
}

async function authorizeMessage(msg, sender) {
  if (isInternalSender(sender)) return true;
  if (!USERSCRIPT_MESSAGE_TYPES.has(msg.type)) return false;
  const sid = typeof msg.sdScriptId === 'string' ? msg.sdScriptId : '';
  if (!sid) return false;
  await ensureRegSecret();
  const expected = scriptTokenFor(sid);
  if (!expected) return false;
  return typeof msg.sdToken === 'string' && msg.sdToken === expected;
}

function dispatchMessage(msg, sender, sendResponse) {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return false;
  const handler = HANDLERS[msg.type];
  if (!handler) return false;
  Promise.resolve()
    .then(async () => {
      const allowed = await authorizeMessage(msg, sender);
      if (!allowed) return { ok: false, error: 'forbidden' };
      return handler(msg, sender || {});
    })
    .then(
      (result) => {
        try {
          sendResponse(result === undefined ? { ok: true } : result);
        } catch (_) {
          /* noop */
        }
      },
      (err) => {
        try {
          sendResponse({ ok: false, error: errText(err) });
        } catch (_) {
          /* noop */
        }
      }
    );
  return true;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => dispatchMessage(msg, sender, sendResponse));

// Los mensajes de los scripts registrados con chrome.userScripts (mundo USER_SCRIPT)
// llegan por onUserScriptMessage, no por onMessage.
if (chrome.runtime.onUserScriptMessage) {
  chrome.runtime.onUserScriptMessage.addListener((msg, sender, sendResponse) => dispatchMessage(msg, sender, sendResponse));
}

// ---------------------------------------------------------------------------
// Eventos del navegador
// ---------------------------------------------------------------------------
chrome.tabs.onActivated.addListener(({ tabId }) => {
  chrome.tabs
    .get(tabId)
    .then((tab) => updateBadge(tabId, tab.url || ''))
    .catch(() => {});
  scheduleMenuRebuild();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // Detección de URLs de userscript: redirige a la página de instalación con confirmación.
  if (tab && changeInfo.url && /^https?:\/\//i.test(changeInfo.url) && /\.user\.(js|ts|css|scss)(\?|#|$)/i.test(changeInfo.url)) {
    getSettings()
      .then((st) => {
        if (st.urlDetection) chrome.tabs.update(tabId, { url: installPageUrl(changeInfo.url) }).catch(() => {});
      })
      .catch(() => {});
  }
  if (tab && tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
    updateBadge(tabId, changeInfo.url || tab.url || '');
    scheduleMenuRebuild();
  }
  if (changeInfo.audible !== undefined || changeInfo.mutedInfo !== undefined) {
    const muted = tab && tab.mutedInfo && tab.mutedInfo.muted ? tab.mutedInfo.reason || 'extension' : false;
    const audible = !!(tab && tab.audible);
    for (const l of audioListeners.values()) {
      if (l.tabId === tabId) {
        pushToTabFrame(l.tabId, l.frameId, l.ch, { type: 'SD_AUDIO_EVENT', listenerId: l.listenerId, muted, audible });
      }
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  for (const [dlId, waiter] of downloadWaiters) {
    if (waiter.tabId === tabId) downloadWaiters.delete(dlId);
  }
  for (const [k, rec] of menuCommands) {
    if (rec.tabId === tabId) menuCommands.delete(k);
  }
  for (const [id, l] of audioListeners) {
    if (l.tabId === tabId) audioListeners.delete(id);
  }
  for (const [key, tab] of openTabOwners) {
    if (tab === tabId) openTabOwners.delete(key);
  }
  for (const [id, rec] of msgInstances) {
    if (rec.tabId === tabId) msgInstances.delete(id);
  }
  scheduleMenuRebuild();
});

if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === UPDATE_ALARM) {
      computeUpdatesFromNetwork(false).catch((e) => console.error('[Bloodmonkey] updates', e));
    }
  });
}

// Aviso de actualización de la propia extensión (Configuración > Apariencia > Mostrar notificación de actualización):
//   off → nada; notification → notificación (5 min) cuyo clic abre las novedades; changelog → abre las novedades.
function appChangelogUrl() {
  return chrome.runtime.getURL('manager.html?view=about');
}

async function maybeNotifyAppUpdate(details) {
  try {
    if (!details || details.reason !== 'update') return { ok: false, skipped: 'no-update' };
    const newV = chrome.runtime.getManifest().version;
    const oldV = String(details.previousVersion || '');
    if (oldV === newV) return { ok: false, skipped: 'same' };
    const settings = await getSettings();
    let kind = 'none';
    try {
      if (ScriptDeckCore && typeof ScriptDeckCore.updateNotify === 'function') kind = ScriptDeckCore.updateNotify([settings.updateNotification, '0', '0', '1']);
    } catch (_) {
      kind = 'none';
    }
    if (kind === 'notify') {
      await showTimedNotification(
        'sd-app-updated-' + Date.now(),
        {
          message: trSwFmt('¡Actualizado a la versión {0}!', newV) + '\n' + trSw('Haz clic aquí para ver los cambios recientes'),
          silent: false
        },
        300000
      );
      return { ok: true, action: 'notify', version: newV };
    }
    if (kind === 'open') {
      await chrome.tabs.create({ url: appChangelogUrl() });
      return { ok: true, action: 'open', version: newV };
    }
    return { ok: true, action: 'none', version: newV };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// Clic en las notificaciones de actualizacion: scripts -> gestor; propia extension -> novedades (Acerca de).
function handleNotificationClick(notifId) {
  const id = String(notifId);
  if (id.indexOf('sd-updates-') === 0 || id.indexOf('sd-updated-') === 0) {
    try {
      chrome.notifications.clear(notifId);
    } catch (_) {
      /* noop */
    }
    chrome.tabs.create({ url: chrome.runtime.getURL('manager.html') }).catch(() => {});
    return 'manager';
  }
  if (id.indexOf('sd-app-updated-') === 0) {
    try {
      chrome.notifications.clear(notifId);
    } catch (_) {
      /* noop */
    }
    chrome.tabs.create({ url: appChangelogUrl() }).catch(() => {});
    return 'changelog';
  }
  return '';
}

if (chrome.notifications) {
  chrome.notifications.onClicked.addListener(handleNotificationClick);
}

chrome.runtime.onInstalled.addListener((details) => {
  syncAll().catch((e) => console.error('[Bloodmonkey] onInstalled', e));
  getSettings()
    .then(setupUpdateAlarm)
    .catch((e) => console.error('[Bloodmonkey] alarm', e));
  maybeNotifyAppUpdate(details).catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  syncAll().catch((e) => console.error('[Bloodmonkey] onStartup', e));
  getSettings()
    .then((st) => {
      setupUpdateAlarm(st).catch(() => {});
      if (st.webdavAutoSync) autoWebdavDownload('startup').catch(() => {});
      return computeUpdatesFromNetwork(false);
    })
    .catch(() => {});
});

// Al despertar el service worker: aplicar la política gestionada (si existe) y re-sincronizar.
(async () => {
  try {
    await applyManagedPolicy(await readManagedRaw(), { forceSync: false });
  } catch (e) {
    console.error('[Bloodmonkey] política gestionada', e);
  }
  syncAll().catch((e) => console.error('[Bloodmonkey] sync inicial', e));
  getSettings()
    .then((st) => {
      setupUpdateAlarm(st).catch(() => {});
      if (st.mcpCode && !mcpSocket) {
        connectMcp(st.mcpCode).catch(() => {});
      }
    })
    .catch(() => {});
})();

// Cambios en la política gestionada en caliente (si el navegador los notifica).
try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'managed') return;
    readManagedRaw()
      .then((raw) => applyManagedPolicy(raw))
      .catch((e) => console.error('[Bloodmonkey] managed onChanged', e));
  });
} catch (_) {
  /* noop */
}

// Mantener las cachés del SW sincronizadas con chrome.storage.local (escrituras de otros contextos o directas).
try {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes) return;
    if (changes[STORE_SCRIPTS]) {
      const nv = changes[STORE_SCRIPTS].newValue;
      scriptsCache = nv && typeof nv === 'object' ? safeScriptsMap(nv) : null;
    }
    if (changes[STORE_CONNECT_GRANTS]) {
      const nv = changes[STORE_CONNECT_GRANTS].newValue;
      connectGrantsCache = nv && typeof nv === 'object' ? nv : null;
    }
    if (changes[STORE_SETTINGS]) {
      const nv = changes[STORE_SETTINGS].newValue;
      settingsCache = nv && typeof nv === 'object' ? applySettingsCache(Object.assign({}, DEFAULT_SETTINGS, nv)) : null;
    }
    // Sincronización automática WebDAV: los cambios locales en scripts/ajustes/papelera/actualizaciones/valores GM
    // programan una subida (los cambios de la propia configuración WebDAV/MCP no cuentan).
    if (!autoWebdavInternal) {
      const direct = ['scripts', 'trash', 'updates', 'gmValues', 'connectGrants'].some((k) => !!changes[k]);
      let settingsChanged = false;
      if (changes[STORE_SETTINGS]) {
        const oldS = changes[STORE_SETTINGS].oldValue || {};
        const newS = changes[STORE_SETTINGS].newValue || {};
        for (const k of Object.keys(Object.assign({}, oldS, newS))) {
          if (k === 'webdavUrl' || k === 'webdavUser' || k === 'webdavPass' || k === 'webdavAutoSync' || k === 'mcpCode') continue;
          if (JSON.stringify(oldS[k]) !== JSON.stringify(newS[k])) {
            settingsChanged = true;
            break;
          }
        }
      }
      if (direct || settingsChanged) scheduleAutoWebdavSync('change');
    }
  });
} catch (_) {
  /* noop */
}
