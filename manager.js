(() => {
  'use strict';

  const Core = globalThis.ScriptDeckCore || null;
  const $ = (id) => document.getElementById(id);

  const JS_TEMPLATE = `// ==UserScript==
// @name         Mi script
// @namespace    local
// @version      1.0.0
// @description  Describe que hace tu script
// @match        https://example.com/*
// @grant        none
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  console.log('[Bloodmonkey] hola desde', document.title);
})();
`;

  const TS_TEMPLATE = `// ==UserScript==
// @name         Mi script (TypeScript)
// @namespace    local
// @version      1.0.0
// @description  Ejemplo de userscript en TypeScript
// @match        https://example.com/*
// @grant        GM_addStyle
// @run-at       document-start
// ==/UserScript==

const titulo: string = document.title;

GM_addStyle(\`
  #sd-ts-banner {
    position: fixed; right: 12px; bottom: 12px; z-index: 2147483647;
    padding: 8px 12px; border-radius: 8px; background: #111; color: #fff;
    font: 13px system-ui, sans-serif;
  }
\`);

document.addEventListener('DOMContentLoaded', () => {
  const caja = document.createElement('div');
  caja.id = 'sd-ts-banner';
  caja.textContent = titulo;
  document.body.appendChild(caja);
});
`;

  const SCSS_TEMPLATE = `// ==UserScript==
// @name         Mi estilo SCSS
// @namespace    local
// @version      1.0.0
// @description  Hoja de estilos SCSS inyectada en las paginas
// @match        https://example.com/*
// ==/UserScript==

$accent: #7c3aed;

body {
  border-top: 3px solid $accent;
  &::selection {
    background: $accent;
    color: #fff;
  }
}
`;

  const META_HINTS = ['@name', '@namespace', '@version', '@description', '@author', '@license', '@copyright', '@homepageURL', '@supportURL', '@updateURL', '@downloadURL', '@icon', '@icon64', '@match', '@include', '@exclude', '@exclude-match', '@grant', '@connect', '@require', '@resource', '@run-at', '@noframes', '@all-frames', '@world', '@inject-into', '@sandbox', '@unwrap', '@tag', '@antifeature', '@run-in'];
  const GM_HINTS = ['GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_listValues', 'GM_setValues', 'GM_getValues', 'GM_deleteValues', 'GM_addValueChangeListener', 'GM_removeValueChangeListener', 'GM_addStyle', 'GM_addElement', 'GM_setClipboard', 'GM_log', 'GM_info', 'GM_openInTab', 'GM_download', 'GM_xmlhttpRequest', 'GM_notification', 'GM_registerMenuCommand', 'GM_unregisterMenuCommand', 'GM_getResourceText', 'GM_getResourceURL', 'GM_getTab', 'GM_saveTab', 'GM_getTabs', 'GM_cookie', 'GM_audio', 'GM.getValue', 'GM.setValue', 'GM.deleteValue', 'GM.listValues', 'GM.getValues', 'GM.setValues', 'GM.deleteValues', 'GM.xmlHttpRequest', 'GM.info', 'GM.addStyle', 'GM.addElement', 'GM.setClipboard', 'GM.log', 'GM.openInTab', 'GM.download', 'GM.notification', 'GM.registerMenuCommand', 'GM.unregisterMenuCommand', 'GM.getResourceText', 'GM.getResourceUrl', 'GM.getTab', 'GM.saveTab', 'GM.getTabs', 'GM.cookie', 'GM.audio', 'unsafeWindow', 'window.onurlchange'];

  // ---------------------------------------------------------------------------
  // Referencias
  // ---------------------------------------------------------------------------
  const subtitleEl = $('subtitle');
  const coreBadgeEl = $('coreBadge');
  const themeToggleBtn = $('themeToggle');
  const reloadExtBtn = $('reloadExt');
  const navBtns = Array.from(document.querySelectorAll('.tm-tab'));
  const viewEls = { installed: $('viewInstalled'), settings: $('viewSettings'), utilities: $('viewUtilities'), about: $('viewAbout') };
  const apiBannerEl = $('apiBanner');
  const pausedBarEl = $('pausedBar');
  const resumeScriptsBtn = $('resumeScriptsBtn');
  const openExtensionsBtn = $('openExtensions');
  const openExtensions2Btn = $('openExtensions2');
  const filterTagSelect = $('filterTag');
  const copyInstructionsBtn = $('copyInstructions');
  const retryApiBtn = $('retryApi');
  const connectPromptsEl = $('connectPrompts');
  const updatesBarEl = $('updatesBar');
  const countBadgeEl = $('countBadge');
  const listModeEl = $('listMode');
  const searchInput = $('searchInput');
  const sortSelect = $('sortSelect');
  const filterSelect = $('filterSelect');
  const newScriptTopBtn = $('newScriptTop');
  const importTopBtn = $('importTop');
  const scriptListEl = $('scriptList');
  const listHeadEl = $('listHead');
  const selectAllEl = $('selectAll');
  const bulkBarEl = $('bulkBar');
  const bulkActionEl = $('bulkAction');
  const bulkApplyBtn = $('bulkApply');
  const bulkStatusEl = $('bulkStatus');
  const filterToggleBtn = $('filterToggle');
  const thNameEl = $('thName');
  const thSitesEl = $('thSites');
  const thUpdatedEl = $('thUpdated');
  const thVerEl = $('thVer');
  const thSizeEl = $('thSize');
  const thEnabledEl = $('thEnabled');
  const emSaveBtn = $('emSave');
  const emUndoBtn = $('emUndo');
  const emRedoBtn = $('emRedo');
  const emFindBtn = $('emFind');
  const emReplaceBtn = $('emReplace');
  const emInfoEl = $('emInfo');
  const sidebarEmptyEl = $('sidebarEmpty');
  const editorEmptyEl = $('editorEmpty');
  const editorEl = $('editor');
  const backToListBtn = $('backToList');
  const editorNameEl = $('editorName');
  const scriptIdLabelEl = $('scriptIdLabel');
  const saveBtn = $('saveBtn');
  const exportBtn = $('exportBtn');
  const deleteBtn = $('deleteBtn');
  const dTabs = Array.from(document.querySelectorAll('.dt-tab'));
  const dtabEditorEl = $('dtabEditor');
  const dtabSettingsEl = $('dtabSettings');
  const langSelect = $('langSelect');
  const worldSelect = $('worldSelect');
  const runAtSelect = $('runAtSelect');
  const enabledCheck = $('enabledCheck');
  const checkUpdatesCheck = $('checkUpdatesCheck');
  const findBtn = $('findBtn');
  const metaSummaryEl = $('metaSummary');
  const messagesEl = $('messages');
  const editorHostEl = $('editorHost');
  const sourceEditor = $('sourceEditor');
  const saveStatusEl = $('saveStatus');
  const compileHintEl = $('compileHint');
  const scriptInfoEl = $('scriptInfo');
  const metaTableEl = $('metaTable');
  const settingsForm = $('settingsForm');
  const sfAutoReload = $('sfAutoReload');
  const sfUrlDetection = $('sfUrlDetection');
  const sfCheckOnStart = $('sfCheckOnStart');
  const sfInterval = $('sfInterval');
  const sfTrashMode = $('sfTrashMode');
  const saveSettingsBtn = $('saveSettingsBtn');
  const saveUpdateBtn = $('saveUpdateBtn');
  const prefTheme = $('prefTheme');
  const prefFontSize = $('prefFontSize');
  const prefUpdateNotify = $('prefUpdateNotify');
  const prefUserCss = $('prefUserCss');
  const sfCtxEnabled = $('sfCtxEnabled');
  const sfCtxScripts = $('sfCtxScripts');
  const sfCtxCommands = $('sfCtxCommands');
  const sfSilentUpdate = $('sfSilentUpdate');
  const sfHideAfter = $('sfHideAfter');
  const sfSlowNotify = $('sfSlowNotify');
  const sfSlowMs = $('sfSlowMs');
  const sfPageFilter = $('sfPageFilter');
  const sfPageWhitelist = $('sfPageWhitelist');
  const sfPageBlacklist = $('sfPageBlacklist');
  const sfConnectMode = $('sfConnectMode');
  const sfFileAccess = $('sfFileAccess');
  const sfCookieAccess = $('sfCookieAccess');
  const sfSriMode = $('sfSriMode');
  const sfIncludeMode = $('sfIncludeMode');
  const sfSandboxMode = $('sfSandboxMode');
  const sfDownloadMode = $('sfDownloadMode');
  const sfDownloadWhitelist = $('sfDownloadWhitelist');
  const saveDownloadsBtn = $('saveDownloadsBtn');
  const sfBlacklistSource = $('sfBlacklistSource');
  const sfRequireBlacklist = $('sfRequireBlacklist');
  const saveBlacklistBtn = $('saveBlacklistBtn');
  const edEnabled = $('edEnabled');
  const edTheme = $('edTheme');
  const edZoom = $('edZoom');
  const edKeymap = $('edKeymap');
  const edIndentWidth = $('edIndentWidth');
  const edTabSize = $('edTabSize');
  const edIndentWith = $('edIndentWith');
  const edTabMode = $('edTabMode');
  const edHighlightSel = $('edHighlightSel');
  const edWrap = $('edWrap');
  const edReindent = $('edReindent');
  const edSaveOnBlur = $('edSaveOnBlur');
  const edNoConfirm = $('edNoConfirm');
  const edHighlightWs = $('edHighlightWs');
  const edTrimWs = $('edTrimWs');
  const edSyntaxCheck = $('edSyntaxCheck');
  const edMaxSyntax = $('edMaxSyntax');
  const edLinterConfig = $('edLinterConfig');
  const edAutocomplete = $('edAutocomplete');
  const edSaveBtn = $('edSaveBtn');
  const prefConfigMode = $('prefConfigMode');
  const prefLang = $('prefLang');
  const helpKeymapRows = $('helpKeymapRows');
  const helpKeymapName = $('helpKeymapName');
  const sfUserSearch = $('sfUserSearch');
  const saveUserSearchBtn = $('saveUserSearchBtn');
  const prefFavicon = $('prefFavicon');
  const sfUpdateDisabled = $('sfUpdateDisabled');
  const sfExternalsInterval = $('sfExternalsInterval');
  const saveExternalsBtn = $('saveExternalsBtn');
  const sfHideDisabled = $('sfHideDisabled');
  const sfPopupColumns = $('sfPopupColumns');
  const sfUserscriptOrder = $('sfUserscriptOrder');
  const sfBadgeMode = $('sfBadgeMode');
  const sfBadgeColor = $('sfBadgeColor');
  const saveActionMenuBtn = $('saveActionMenuBtn');
  const sfBlacklist = $('sfBlacklist');
  const saveSecurityBtn = $('saveSecurityBtn');
  const systemTagsBox = $('systemTagsBox');
  const newSystemTag = $('newSystemTag');
  const addSystemTag = $('addSystemTag');
  const saveTagsSettingsBtn = $('saveTagsSettingsBtn');
  const tagsDatalist = $('tagsDatalist');
  const mcpCodeInput = $('mcpCode');
  const mcpConnectBtn = $('mcpConnect');
  const mcpDisconnectBtn = $('mcpDisconnect');
  const mcpStatusEl = $('mcpStatus');
  const managedBannerEl = $('managedBanner');
  const webdavUrlInput = $('webdavUrl');
  const webdavUserInput = $('webdavUser');
  const webdavPassInput = $('webdavPass');
  const webdavUploadBtn = $('webdavUpload');
  const webdavDownloadBtn = $('webdavDownload');
  const webdavAutoSyncCheck = $('webdavAutoSync');
  const restartExtBtn = $('restartExt');
  const factoryResetBtn = $('factoryReset');
  const webdavStatusEl = $('webdavStatus');
  const tagsInput = $('tagsInput');
  const tagsSaveBtn = $('tagsSaveBtn');
  const gmStorageEl = $('gmStorage');
  const prefTemplate = $('prefTemplate');
  const saveTemplateBtn = $('saveTemplateBtn');
  const newScriptBtn = $('newScript');
  const importFilesBtn = $('importFilesBtn');
  const importFilesInput = $('importFiles');
  const installFromUrlBtn = $('installFromUrl');
  const urlBoxEl = $('urlBox');
  const urlInputEl = $('urlInput');
  const urlInstallBtn = $('urlInstall');
  const urlCancelBtn = $('urlCancel');
  const checkUpdatesBtn = $('checkUpdates');
  const exportAllBtn = $('exportAll');
  const importAllBtn = $('importAllBtn');
  const importAllInput = $('importAll');
  const trashPanelEl = $('trashPanel');
  const trashCountEl = $('trashCount');
  const aboutExtVersion = $('aboutExtVersion');
  const aboutExtVersion2 = $('aboutExtVersion2');
  const aboutCore = $('aboutCore');
  const aboutScripts = $('aboutScripts');
  const aboutCoreTop = $('aboutCoreTop');
  const editorTabEl = $('editorTab');
  const editorTabLabel = $('editorTabLabel');
  const editorTabClose = $('editorTabClose');
  const editorAuthorEl = $('editorAuthor');
  const editorHeadIconEl = $('editorHeadIcon');
  const sfIntervalSelect = $('sfIntervalSelect');
  const utilIncStorage = $('utilIncStorage');
  const utilIncSettings = $('utilIncSettings');
  const utilIncExternals = $('utilIncExternals');
  const utilCloudType = $('utilCloudType');
  const utilCloudExportBtn = $('utilCloudExport');
  const utilBackupsBtn = $('utilBackups');
  const utilRevokeBtn = $('utilRevoke');
  const utilZipBtn = $('utilZip');
  const tamBotEl = $('tamBot');
  const tamCloseBtn = $('tamClose');
  const tamDisableBtn = $('tamDisable');
  const tamTextEl = $('tamText');

  // ---------------------------------------------------------------------------
  // Estado
  // ---------------------------------------------------------------------------
  let coreOn = false;
  let apiAvailable = true;
  let scripts = [];
  let sortDir = 1;
  const selectedIds = new Set();
  let systemTagsDraft = [];
  let systemTagsServer = [];
  let systemTagsDirty = false;
  let prompts = [];
  let updates = [];
  let trash = [];
  let settings = {};
  let stats = {};
  let connectGrants = {};
  let gmValues = {};
  let mcp = { connected: false, port: 0, lastError: '', configured: false };
  let managed = { active: false, settings: {}, forceScripts: 0, blockedHosts: [], disableScriptEditing: false, disableScriptDelete: false, errors: [] };
  let runtimeErrors = {};
  let extensionVersion = '';
  let selectedId = null;
  let draft = null;
  let dirty = false;
  let detailOpen = false;
  let activeView = 'installed';
  let activeDTab = 'editor';
  let cm = null;
  let syncingCm = false;
  let previewTimer = null;
  let lastListContentSig = ''; // firma del contenido de las filas (sin orden ni selección)
  const rowCache = new Map(); // id de script -> <li> de su fila (para reordenar/filtrar sin reconstruir)

  const prefs = {
    theme: 'light',
    fontSize: '13',
    editor: null,
    configMode: 'novato',
    lang: 'es'
  };
  // Claves de las preferencias del editor (orden fijo compartido con Blood OP_EDITOR_PREFS).
  const EDITOR_KEYS = ['theme', 'zoom', 'keymap', 'indentWidth', 'tabSize', 'indentWith', 'tabMode', 'highlightSelection', 'enabled', 'wrap', 'reindent', 'saveOnBlur', 'noConfirm', 'highlightWs', 'trimWs', 'syntaxCheck', 'maxSyntaxSize', 'linterConfig', 'autocomplete'];
  const EDITOR_FALLBACK = {
    theme: 'default', zoom: '100', keymap: 'windows', indentWidth: '4', tabSize: '4', indentWith: 'spaces', tabMode: 'indent',
    highlightSelection: 'cursor', enabled: true, wrap: false, reindent: true, saveOnBlur: false, noConfirm: true,
    highlightWs: true, trimWs: true, syntaxCheck: true, maxSyntaxSize: '1000000', linterConfig: '', autocomplete: true
  };

  // Normaliza las preferencias del editor con el núcleo Blood (OP_EDITOR_PREFS); si no está, respaldo JS.
  function normalizeEditorPrefs(src) {
    const o = src && typeof src === 'object' ? src : {};
    const parts = EDITOR_KEYS.map((k) => {
      const v = o[k];
      if (v === undefined || v === null) return '';
      if (typeof v === 'boolean') return v ? '1' : '0';
      return String(v);
    });
    let out = null;
    if (Core && typeof Core.editorPrefs === 'function') {
      try {
        out = Core.editorPrefs(parts);
      } catch (_) {
        out = null;
      }
    }
    if (!out || typeof out !== 'object') {
      out = Object.assign({}, EDITOR_FALLBACK);
      for (const k of EDITOR_KEYS) {
        const v = o[k];
        if (v === undefined || v === null || v === '') continue;
        out[k] = typeof EDITOR_FALLBACK[k] === 'boolean' ? v === true || v === '1' || v === 'true' : String(v);
      }
    }
    return out;
  }

  function persistEditorPrefs() {
    try {
      localStorage.setItem('sd-editor', JSON.stringify(prefs.editor));
    } catch (_) {
      /* noop */
    }
  }

  try {
    const storedTheme = localStorage.getItem('sd-theme');
    prefs.theme = storedTheme === 'dark' || storedTheme === 'auto' || storedTheme === 'light' ? storedTheme : 'light';
    prefs.fontSize = localStorage.getItem('sd-font') || '13';
    let rawEditor = {};
    try {
      rawEditor = JSON.parse(localStorage.getItem('sd-editor') || '{}') || {};
    } catch (_) {
      rawEditor = {};
    }
    // Migración de las preferencias antiguas (sd-tab / sd-wrap / sd-autocomplete) a la sección Editor.
    if (!localStorage.getItem('sd-editor')) {
      const oldTab = localStorage.getItem('sd-tab');
      if (oldTab === '2' || oldTab === '4') {
        rawEditor.indentWidth = oldTab;
        rawEditor.tabSize = oldTab;
      }
      if (localStorage.getItem('sd-wrap') === '1') rawEditor.wrap = true;
      if (localStorage.getItem('sd-autocomplete') === '0') rawEditor.autocomplete = false;
    }
    prefs.editor = normalizeEditorPrefs(rawEditor);
    const storedMode = localStorage.getItem('sd-config-mode');
    prefs.configMode = storedMode === 'novato' || storedMode === 'principiante' || storedMode === 'avanzado' ? storedMode : 'novato';
    const storedLang = localStorage.getItem('sd-lang');
    prefs.lang = ['en', 'es', 'pt', 'fr', 'de', 'auto'].indexOf(storedLang) !== -1 ? storedLang : 'es';
  } catch (_) {
    /* noop */
  }

  function send(message) {
    return chrome.runtime.sendMessage(message).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  }

  function extPageUrl() {
    const id = chrome.runtime.id;
    const isBrave = /Brave/i.test(navigator.userAgent || '');
    return (isBrave ? 'brave' : 'chrome') + '://extensions/?id=' + id;
  }

  function instructionsText() {
    return trFmt('Bloodmonkey: abre {0} → Detalles → activa "Permitir secuencias de comandos del usuario" (en Chrome: "Allow User Scripts") y recarga la extensión.', extPageUrl());
  }

  function toast(text, kind) {
    try {
      const t = document.createElement('div');
      t.className = 'toast' + (kind ? ' ' + kind : '');
      t.textContent = tr(text);
      document.body.append(t);
      setTimeout(() => t.remove(), 3600);
    } catch (_) {
      /* noop */
    }
  }

  function detectLangFromName(name) {
    const f = String(name || '').toLowerCase();
    if (/\.(ts|mts|cts)$/.test(f)) return 'typescript';
    if (/\.(scss|sass)$/.test(f)) return 'scss';
    if (/\.css$/.test(f)) return 'css';
    return 'auto';
  }

  function extFor(language) {
    if (language === 'typescript') return '.user.ts';
    if (language === 'scss') return '.scss';
    if (language === 'css') return '.css';
    return '.user.js';
  }

  function slugName(name) {
    return (
      String(name || 'script')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'script'
    );
  }

  function worldText(world) {
    return world === 'MAIN' ? 'Página (MAIN)' : 'Aislado';
  }

  function langText(lang) {
    return (
      { javascript: 'JavaScript', typescript: 'TypeScript', css: 'CSS', scss: 'SCSS', html: 'HTML', json: 'JSON' }[lang] ||
      lang ||
      'JavaScript'
    );
  }

  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleString('es', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function downloadText(fileName, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  // ---------------------------------------------------------------------------
  // Tema y preferencias del editor
  // ---------------------------------------------------------------------------
  function effectiveTheme() {
    if (prefs.theme === 'auto') {
      try {
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      } catch (_) {
        return 'light';
      }
    }
    return prefs.theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    prefs.theme = theme === 'dark' || theme === 'auto' ? theme : 'light';
    const eff = effectiveTheme();
    document.documentElement.dataset.theme = eff;
    try {
      localStorage.setItem('sd-theme', prefs.theme);
    } catch (_) {
      /* noop */
    }
    if (prefTheme) prefTheme.value = prefs.theme;
    if (cm) {
      cm.setOption('theme', editorCodeTheme());
      cm.refresh();
    }
  }

  // Tema de CodeMirror: el de Configuración > Editor; «Predeterminado» sigue al tema de la interfaz.
  function editorCodeTheme() {
    const t = (prefs.editor && prefs.editor.theme) || 'default';
    if (t !== 'default') return t;
    return effectiveTheme() === 'light' ? 'default' : 'material-darker';
  }

  // Opciones de la sección Editor desde el núcleo Blood (OP_EDITOR_OPTS) con respaldo JS.
  const EDITOR_OPTS_FB = {
    themes: [['default', 'Predeterminado'], ['monokai', 'Monokai'], ['solarized', 'Solarized'], ['mdn-like', 'MDN-like'], ['eclipse', 'Eclipse'], ['railscasts', 'RailsCasts'], ['zenburn', 'ZenBurn'], ['claude', 'Claude']],
    zooms: ['50', '70', '80', '90', '100', '110', '120', '150'],
    keymaps: [['windows', 'Windows'], ['vscode', 'VSCode'], ['sublime', 'Sublime Text'], ['emacs', 'Emacs'], ['vim', 'Vim']],
    widths: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
    indentWith: [['tabs', 'Pestañas'], ['spaces', 'Espacios']],
    tabModes: [['classic', 'Clásico'], ['smart', 'Inteligente'], ['indent', 'Sangría']],
    highlightSelection: [['cursor', 'Cursor'], ['on', 'Encendido'], ['off', 'Apagado']]
  };
  let editorOptsCache = null;

  function editorOptions() {
    if (editorOptsCache) return editorOptsCache;
    let o = null;
    if (Core && typeof Core.editorOpts === 'function') {
      try {
        o = Core.editorOpts();
      } catch (_) {
        o = null;
      }
    }
    editorOptsCache = o && typeof o === 'object' ? o : EDITOR_OPTS_FB;
    return editorOptsCache;
  }

  function fillOptionSelect(el, items) {
    if (!el) return;
    el.textContent = '';
    for (const it of items || []) {
      const opt = document.createElement('option');
      if (Array.isArray(it)) {
        opt.value = String(it[0]);
        opt.textContent = tr(String(it[1]));
      } else {
        opt.value = String(it);
        opt.textContent = String(it);
      }
      el.append(opt);
    }
  }

  function renderEditorOptions() {
    const o = editorOptions();
    fillOptionSelect(edTheme, o.themes);
    fillOptionSelect(edZoom, o.zooms);
    fillOptionSelect(edKeymap, o.keymaps);
    fillOptionSelect(edIndentWidth, o.widths);
    fillOptionSelect(edTabSize, o.widths);
    fillOptionSelect(edIndentWith, o.indentWith);
    fillOptionSelect(edTabMode, o.tabModes);
    fillOptionSelect(edHighlightSel, o.highlightSelection);
  }

  function setSelectValue(el, value) {
    if (!el) return;
    const v = String(value == null ? '' : value);
    if (Array.from(el.options).some((o) => o.value === v)) el.value = v;
  }

  function editorRawFields() {
    return {
      theme: edTheme ? edTheme.value : '',
      zoom: edZoom ? edZoom.value : '',
      keymap: edKeymap ? edKeymap.value : '',
      indentWidth: edIndentWidth ? edIndentWidth.value : '',
      tabSize: edTabSize ? edTabSize.value : '',
      indentWith: edIndentWith ? edIndentWith.value : '',
      tabMode: edTabMode ? edTabMode.value : '',
      highlightSelection: edHighlightSel ? edHighlightSel.value : '',
      enabled: !!(edEnabled && edEnabled.checked),
      wrap: !!(edWrap && edWrap.checked),
      reindent: !!(edReindent && edReindent.checked),
      saveOnBlur: !!(edSaveOnBlur && edSaveOnBlur.checked),
      noConfirm: !!(edNoConfirm && edNoConfirm.checked),
      highlightWs: !!(edHighlightWs && edHighlightWs.checked),
      trimWs: !!(edTrimWs && edTrimWs.checked),
      syntaxCheck: !!(edSyntaxCheck && edSyntaxCheck.checked),
      maxSyntaxSize: edMaxSyntax ? edMaxSyntax.value : '',
      linterConfig: edLinterConfig ? edLinterConfig.value : '',
      autocomplete: !!(edAutocomplete && edAutocomplete.checked)
    };
  }

  function applyEditorPrefs() {
    const ed = prefs.editor || EDITOR_FALLBACK;
    const size = parseInt(prefs.fontSize, 10) || 13;
    const zoom = parseInt(ed.zoom, 10) || 100;
    if (prefFontSize) prefFontSize.value = String(size);
    if (edEnabled) edEnabled.checked = !!ed.enabled;
    setSelectValue(edTheme, ed.theme);
    setSelectValue(edZoom, ed.zoom);
    setSelectValue(edKeymap, ed.keymap);
    setSelectValue(edIndentWidth, ed.indentWidth);
    setSelectValue(edTabSize, ed.tabSize);
    setSelectValue(edIndentWith, ed.indentWith);
    setSelectValue(edTabMode, ed.tabMode);
    setSelectValue(edHighlightSel, ed.highlightSelection);
    if (edWrap) edWrap.checked = !!ed.wrap;
    if (edReindent) edReindent.checked = !!ed.reindent;
    if (edSaveOnBlur) edSaveOnBlur.checked = !!ed.saveOnBlur;
    if (edNoConfirm) edNoConfirm.checked = !!ed.noConfirm;
    if (edHighlightWs) edHighlightWs.checked = !!ed.highlightWs;
    if (edTrimWs) edTrimWs.checked = !!ed.trimWs;
    if (edSyntaxCheck) edSyntaxCheck.checked = !!ed.syntaxCheck;
    if (edMaxSyntax && document.activeElement !== edMaxSyntax) edMaxSyntax.value = String(ed.maxSyntaxSize);
    if (edLinterConfig && document.activeElement !== edLinterConfig) edLinterConfig.value = String(ed.linterConfig || '');
    if (edAutocomplete) edAutocomplete.checked = !!ed.autocomplete;
    // Editor mejorado (CodeMirror) o editor básico (textarea).
    const basic = !ed.enabled;
    if (editorHostEl) editorHostEl.hidden = basic;
    if (sourceEditor) {
      sourceEditor.hidden = !basic;
      sourceEditor.classList.toggle('is-basic', basic);
      if (basic) sourceEditor.removeAttribute('aria-hidden');
      else sourceEditor.setAttribute('aria-hidden', 'true');
      if (basic) {
        sourceEditor.style.fontSize = Math.round((size * zoom) / 100) + 'px';
        sourceEditor.style.tabSize = String(parseInt(ed.tabSize, 10) || 4);
      }
    }
    if (!cm) return;
    const ws = cm.getWrapperElement();
    ws.style.fontSize = Math.round((size * zoom) / 100) + 'px';
    cm.setOption('theme', editorCodeTheme());
    cm.setOption('lineWrapping', !!ed.wrap);
    cm.setOption('indentUnit', parseInt(ed.indentWidth, 10) || 4);
    cm.setOption('tabSize', parseInt(ed.tabSize, 10) || 4);
    cm.setOption('indentWithTabs', ed.indentWith === 'tabs');
    cm.setOption('indentOnInput', !!ed.reindent);
    cm.setOption('showTrailingSpace', !!ed.highlightWs);
    cm.setOption('highlightSelectionMatches', ed.highlightSelection === 'on' ? { showToken: /\w/, minChars: 2, delay: 100 } : ed.highlightSelection === 'cursor' ? { showToken: false, minChars: 2, delay: 100 } : false);
    const km = ed.keymap === 'windows' ? 'default' : ed.keymap === 'vscode' ? 'sublime' : ed.keymap;
    cm.setOption('keyMap', km);
    cm.setOption('extraKeys', buildExtraKeys());
    cm.refresh();
  }

  function savePref(key, value) {
    prefs[key] = value;
    try {
      const map = { theme: 'sd-theme', fontSize: 'sd-font' };
      if (map[key]) localStorage.setItem(map[key], String(value));
    } catch (_) {
      /* noop */
    }
    applyEditorPrefs();
  }

  function saveEditorPref(key, value) {
    const next = Object.assign({}, prefs.editor || EDITOR_FALLBACK);
    next[key] = value;
    prefs.editor = normalizeEditorPrefs(next);
    persistEditorPrefs();
    applyEditorPrefs();
    if (key === 'keymap') renderHelpKeymap();
  }

  function saveAllEditorPrefs() {
    prefs.editor = normalizeEditorPrefs(editorRawFields());
    persistEditorPrefs();
    applyEditorPrefs();
  }

  // ---------------------------------------------------------------------------
  // Idioma (i18n): las traducciones viven en el núcleo Blood (OP_I18N, Blood 2.7+).
  // La clave es el texto original en español; si no hay traducción se deja tal cual.
  // ---------------------------------------------------------------------------
  function currentLang() {
    const p = prefs.lang || 'es';
    if (p === 'en' || p === 'es' || p === 'pt' || p === 'fr' || p === 'de') return p;
    try {
      const nav = String(navigator.language || 'es').toLowerCase();
      if (nav.indexOf('es') === 0) return 'es';
      if (nav.indexOf('pt') === 0) return 'pt';
      if (nav.indexOf('fr') === 0) return 'fr';
      if (nav.indexOf('de') === 0) return 'de';
      return 'en';
    } catch (_) {
      return 'es';
    }
  }

  function tr(text) {
    const s = String(text == null ? '' : text);
    if (!s) return s;
    const lang = currentLang();
    if (lang === 'es') return s;
    if (Core && typeof Core.translate === 'function') {
      try {
        const out = Core.translate(lang, s);
        if (out) return out;
      } catch (_) {
        /* respaldo: texto original */
      }
    }
    return s;
  }

  // Traduce una plantilla con marcadores {0}, {1}... y sustituye los argumentos (textos dinámicos).
  function trFmt(template, ...args) {
    let out = tr(template);
    for (let i = 0; i < args.length; i++) {
      const v = args[i] === undefined || args[i] === null ? '' : String(args[i]);
      out = out.replace(new RegExp('\\{' + i + '\\}', 'g'), function () { return v; });
    }
    return out;
  }

  // Contenedores con texto estático traducible y zonas dinámicas que nunca se tocan.
  const I18N_ALLOW = '.top, .tm-tabs, #apiBanner, #pausedBar, #tamBot, #filterBar, #listHead, #bulkBar, .detail-tabs, .editor-menubar, #dtabSettings .tm-card, #viewSettings, #viewUtilities, #viewAbout';
  const I18N_SKIP = '#editorTab, #emInfo, #countBadge, #subtitle, #systemTagsBox, #trashPanel, #updatesBar, #connectPrompts, #mcpStatus, #webdavStatus, #bulkStatus, .CodeMirror, .toast';

  function applyI18n() {
    const lang = currentLang();
    try {
      document.documentElement.lang = lang;
    } catch (_) {
      /* noop */
    }
    if (prefLang) prefLang.value = prefs.lang || 'es';
    if (!document.body) return;
    const skip = (el) => !!(el && el.closest && el.closest(I18N_SKIP));
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const pe = node.parentElement;
      if (!pe || skip(pe)) continue;
      if (!pe.closest(I18N_ALLOW)) continue;
      const tag = pe.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'NOSCRIPT') continue;
      const raw = node.nodeValue || '';
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (node.__sdI18nSrc === undefined) node.__sdI18nSrc = trimmed;
      const src = node.__sdI18nSrc;
      // Clave con espacios normalizados (los nodos HTML pueden traer saltos de línea internos).
      const out = tr(src.replace(/\s+/g, ' '));
      const want = raw.replace(trimmed, () => out);
      if (node.nodeValue !== want) node.nodeValue = want;
    }
    for (const root of document.querySelectorAll(I18N_ALLOW)) {
      if (skip(root)) continue;
      const attrEls = [];
      if (root.matches && root.matches('[placeholder], [title], [aria-label]')) attrEls.push(root);
      for (const el of root.querySelectorAll('[placeholder], [title], [aria-label]')) attrEls.push(el);
      for (const el of attrEls) {
        if (skip(el)) continue;
        for (const attr of ['placeholder', 'title', 'aria-label']) {
          const v = el.getAttribute(attr);
          if (!v) continue;
          const key = '__sdI18n_' + attr;
          if (el[key] === undefined) el[key] = v;
          const out = tr(el[key]);
          if (out !== v) el.setAttribute(attr, out);
        }
      }
    }
    // Las opciones de Configuración > Editor se generan desde Blood: regenerarlas en el nuevo idioma.
    renderEditorOptions();
    applyEditorPrefs();
    renderHelpKeymap();
  }

  function applyConfigMode() {
    const mode = prefs.configMode === 'avanzado' || prefs.configMode === 'principiante' ? prefs.configMode : 'novato';
    const view = document.getElementById('viewSettings');
    if (view) view.dataset.mode = mode;
    const utilView = document.getElementById('viewUtilities');
    if (utilView) utilView.dataset.mode = mode;
    if (prefConfigMode) prefConfigMode.value = mode;
  }

  function cmpVersion(a, b) {
    const pa = String(a || '0').split(/[^0-9]+/).filter(Boolean).map(Number);
    const pb = String(b || '0').split(/[^0-9]+/).filter(Boolean).map(Number);
    const n = Math.max(pa.length, pb.length);
    for (let i = 0; i < n; i++) {
      const d = (pa[i] || 0) - (pb[i] || 0);
      if (d) return d;
    }
    return String(a || '').localeCompare(String(b || ''));
  }

  // ---------------------------------------------------------------------------
  // Cabecera / banners / vistas
  // ---------------------------------------------------------------------------
  function renderBanner() {
    apiBannerEl.hidden = !!apiAvailable;
  }

  function renderHeader(state) {
    const coreVersion = (state && state.core && state.core.version) || '';
    if (state && state.ok) {
      extensionVersion = state.extensionVersion || extensionVersion;
      if (subtitleEl) { try { subtitleEl.textContent = 'v' + chrome.runtime.getManifest().version; } catch (_) { subtitleEl.textContent = 'v2.40.0'; } }
      coreBadgeEl.textContent = state.core && state.core.available ? 'Blood ' + coreVersion : tr('Blood no disponible');
    }
    aboutExtVersion.textContent = extensionVersion || '—';
    aboutExtVersion2.textContent = extensionVersion || '—';
    aboutCore.textContent = coreVersion || '—';
    if (aboutCoreTop) aboutCoreTop.textContent = coreVersion || '—';
    aboutScripts.textContent = String(scripts.length);
  }

  // Tabla de atajos de la pestaña Ayuda: los datos vienen del núcleo Blood (OP_HELP, Blood 2.8+).
  function renderHelpKeymap() {
    if (!helpKeymapRows) return;
    // La pestaña Ayuda muestra la tabla del «Mapeo de teclas» elegido en Configuración > Editor
    // (windows, vscode, sublime; emacs y vim no tienen lista), como Tampermonkey 5.5.1.
    const mapping = (prefs.editor && prefs.editor.keymap) || 'windows';
    if (helpKeymapName) helpKeymapName.textContent = mapping;
    helpKeymapRows.textContent = '';
    let rows = [];
    if (Core && typeof Core.keymap === 'function') {
      try {
        rows = Core.keymap(mapping, currentLang()) || [];
      } catch (_) {
        rows = [];
      }
    }
    for (const it of rows) {
      const row = document.createElement('div');
      row.className = 'help-km-row';
      const k = document.createElement('span');
      k.className = 'help-km-key';
      k.textContent = it.k;
      const d = document.createElement('span');
      d.className = 'help-km-desc';
      d.textContent = it.d;
      row.append(k, d);
      helpKeymapRows.append(row);
    }
  }

  function renderAbout() {
    renderHelpKeymap();
    aboutExtVersion.textContent = extensionVersion || '—';
    aboutExtVersion2.textContent = extensionVersion || '—';
    aboutCore.textContent = (Core && Core.available() && Core.version()) || '—';
    if (aboutCoreTop) aboutCoreTop.textContent = (Core && Core.available() && Core.version()) || '—';
    aboutScripts.textContent = String(scripts.length);
  }

  function showView(view) {
    if (!viewEls[view]) view = 'installed';
    activeView = view;
    for (const b of navBtns) {
      const on = b.dataset.view === view;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const k of Object.keys(viewEls)) viewEls[k].hidden = k !== view;
    if (view === 'installed') renderLayout();
    if (view === 'settings') renderSettingsView();
    if (view === 'utilities') renderTrash();
    if (view === 'about') renderAbout();
    renderEditorTab();
  }

  function setActiveDetailTab(tab) {
    activeDTab = tab === 'settings' ? 'settings' : 'editor';
    for (const b of dTabs) {
      const on = b.dataset.dtab === activeDTab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    dtabEditorEl.hidden = activeDTab !== 'editor';
    dtabSettingsEl.hidden = activeDTab !== 'settings';
    if (activeDTab === 'settings') {
      renderScriptInfo();
      renderTagsAndGm();
      renderMetaTable();
    }
    if (activeDTab === 'editor' && cm) setTimeout(() => cm.refresh(), 20);
  }

  function renderEditorTab() {
    if (!editorTabEl) return;
    const show = detailOpen && !!draft;
    editorTabEl.hidden = !show;
    if (!show) return;
    const meta = parseDraftMeta() || {};
    const nm = (draft && draft.name) || meta.name || (draft && draft.id ? 'Script' : 'Nuevo script');
    const ver = (draft && draft.version) || meta.version || '';
    const label = 'Editar - ' + nm + (ver ? ' ' + ver : '');
    if (editorTabLabel) editorTabLabel.textContent = label;
    editorTabEl.title = label;
    editorTabEl.classList.toggle('is-active', activeView === 'installed');
  }

  function renderLayout() {
    const showDetail = detailOpen && !!draft;
    listModeEl.hidden = showDetail;
    editorEl.hidden = !showDetail;
    editorEmptyEl.hidden = showDetail;
    renderEditorTab();
    if (!showDetail) renderEmptyState();
  }

  // Estado vacío estilo Tampermonkey: las filas «No hay ningún script instalado» y
  // «Obtener algunos scripts…» viven en #sidebarEmpty; #editorEmpty solo conserva un h2 oculto.
  function renderEmptyState() {
    editorEmptyEl.textContent = '';
    if (scripts.length === 0) {
      const h = document.createElement('h2');
      h.className = 'sr-only';
      h.textContent = tr('Tu gestor de userscripts');
      editorEmptyEl.append(h);
    }
  }

  // ---------------------------------------------------------------------------
  // Prompts @connect y actualizaciones
  // ---------------------------------------------------------------------------
  function renderConnectPrompts() {
    connectPromptsEl.textContent = '';
    if (!prompts.length) {
      connectPromptsEl.hidden = true;
      return;
    }
    connectPromptsEl.hidden = false;
    for (const p of prompts) {
      const row = document.createElement('div');
      row.className = 'connect-prompt';
      const text = document.createElement('div');
      text.className = 'cp-text';
      text.textContent = trFmt('«{0}» quiere acceder a {1}', p.scriptName, p.host);
      const url = document.createElement('span');
      url.className = 'cp-url';
      url.textContent = (p.pageUrl || '') + ' → ' + (p.url || '');
      text.append(url);
      const actions = document.createElement('div');
      actions.className = 'cp-actions';
      const mk = (label, decision) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-ghost btn-sm';
        b.textContent = tr(label);
        b.addEventListener('click', async () => {
          b.disabled = true;
          await send({ type: 'SD_CONNECT_DECIDE', promptId: p.id, decision });
          await refreshState();
        });
        return b;
      };
      actions.append(mk('Permitir una vez', 'once'), mk('Permitir siempre', 'allow'), mk('Prohibir', 'forbid'));
      row.append(text, actions);
      connectPromptsEl.append(row);
    }
  }

  function renderUpdatesBar() {
    updatesBarEl.textContent = '';
    if (!updates.length) {
      updatesBarEl.hidden = true;
      return;
    }
    updatesBarEl.hidden = false;
    const title = document.createElement('div');
    title.className = 'ub-title';
    title.textContent = trFmt('Actualizaciones disponibles ({0})', updates.length);
    updatesBarEl.append(title);
    for (const u of updates) {
      const row = document.createElement('div');
      row.className = 'ub-row';
      const text = document.createElement('span');
      text.className = 'ub-text';
      text.textContent = u.name + ': v' + u.currentVersion + ' → v' + u.version + (u.localModified ? tr(' · modificado localmente (se sobrescribirá)') : '');
      const apply = document.createElement('button');
      apply.className = 'btn btn-sm';
      apply.type = 'button';
      apply.textContent = tr('Actualizar');
      apply.addEventListener('click', async () => {
        apply.disabled = true;
        const res = await send({ type: 'SD_APPLY_UPDATE', id: u.id });
        if (res && res.ok) {
          await refreshState();
          await selectScript(res.id);
          showMessages('ok', [trFmt('Actualizado a v{0}.', res.script.version)]);
          toast(trFmt('Actualizado a v{0}', res.script.version), 'ok');
        } else {
          toast(trFmt('No se pudo actualizar: {0}', (res && res.error) || 'error'), 'error');
        }
      });
      const dismiss = document.createElement('button');
      dismiss.className = 'btn btn-ghost btn-sm';
      dismiss.type = 'button';
      dismiss.textContent = tr('Descartar');
      dismiss.addEventListener('click', async () => {
        await send({ type: 'SD_DISMISS_UPDATE', id: u.id });
        await refreshState();
      });
      row.append(text, apply, dismiss);
      updatesBarEl.append(row);
    }
  }

  function renderTrash() {
    if (!trashPanelEl) return;
    if (trashCountEl) trashCountEl.textContent = String(trash.length);
    trashPanelEl.textContent = '';
    if (!trash.length) {
      const p = document.createElement('div');
      p.className = 'muted small';
      p.textContent = tr('La papelera está vacía.');
      trashPanelEl.append(p);
      return;
    }
    for (const t of trash) {
      const row = document.createElement('div');
      row.className = 'trash-row';
      const txt = document.createElement('span');
      txt.textContent = t.name + ' v' + (t.version || '') + ' · ' + trFmt('eliminado {0}', fmtDate(t.deletedAt));
      const restore = document.createElement('button');
      restore.className = 'btn btn-sm';
      restore.type = 'button';
      restore.textContent = tr('Restaurar');
      restore.addEventListener('click', async () => {
        const res = await send({ type: 'SD_RESTORE_TRASH', id: t.id });
        await refreshState();
        if (res && res.ok) {
          await selectScript(res.id);
          toast('Script restaurado', 'ok');
        }
      });
      const del = document.createElement('button');
      del.className = 'btn btn-danger btn-sm';
      del.type = 'button';
      del.textContent = tr('Eliminar');
      del.addEventListener('click', async () => {
        await send({ type: 'SD_DELETE_TRASH', id: t.id });
        await refreshState();
      });
      row.append(txt, restore, del);
      trashPanelEl.append(row);
    }
    const empty = document.createElement('button');
    empty.className = 'btn btn-danger btn-sm';
    empty.type = 'button';
    empty.style.marginTop = '8px';
    empty.textContent = tr('Vaciar papelera');
    empty.addEventListener('click', async () => {
      if (!window.confirm(tr('¿Vaciar la papelera? No se puede deshacer.'))) return;
      await send({ type: 'SD_EMPTY_TRASH' });
      await refreshState();
    });
    trashPanelEl.append(empty);
  }

  // ---------------------------------------------------------------------------
  // Lista de scripts
  // ---------------------------------------------------------------------------
  function siteCount(s) {
    const info = siteListFor(s, 999);
    return (info.total || 0) + (info.wildcard ? 1 : 0);
  }

  // Registros planos para el filtro/orden del núcleo Blood (OP_FILTER_SORT).
  function scriptRecords() {
    const updIds = new Set(updates.map((u) => u.id));
    return scripts.map((s) => ({
      id: s.id,
      name: s.name || '',
      description: s.description || '',
      namespace: s.namespace || '',
      tags: (Array.isArray(s.tags) ? s.tags : []).join(','),
      matches: [].concat(s.matches || [], s.includes || []).join(','),
      enabled: !!s.enabled,
      hasUpdate: updIds.has(s.id),
      size: Number(s.size) || 0,
      version: s.version || '',
      updatedAt: Number(s.updatedAt) || 0,
      sites: siteCount(s),
      runs: (stats[s.id] && stats[s.id].runs) || 0
    }));
  }

  // Filtro (texto, estado, actualizaciones, etiqueta) y orden: una sola llamada al WASM (Blood 2.5+).
  function filteredScripts() {
    const records = scriptRecords();
    if (Core && typeof Core.filterSort === 'function') {
      const ids = Core.filterSort(records, {
        query: searchInput.value || '',
        filter: filterSelect.value,
        sort: sortSelect.value,
        dir: sortDir,
        tag: filterTagSelect ? filterTagSelect.value : '',
        now: Date.now()
      });
      const byId = new Map(scripts.map((s) => [s.id, s]));
      return (ids || []).map((id) => byId.get(id)).filter(Boolean);
    }
    return scripts.slice();
  }

  // Rellena el selector de etiquetas de la barra de filtro con todas las etiquetas de los scripts.
  function renderFilterTags() {
    if (!filterTagSelect) return;
    const cur = filterTagSelect.value;
    const tags = [];
    for (const s of scripts) {
      for (const tg of Array.isArray(s.tags) ? s.tags : []) {
        const v = String(tg || '').trim();
        if (v && tags.indexOf(v) === -1) tags.push(v);
      }
    }
    tags.sort((a, b) => a.localeCompare(b));
    filterTagSelect.textContent = '';
    const all = document.createElement('option');
    all.value = '';
    all.textContent = tr('Todas las etiquetas');
    filterTagSelect.append(all);
    for (const tg of tags) {
      const o = document.createElement('option');
      o.value = tg;
      o.textContent = '#' + tg;
      filterTagSelect.append(o);
    }
    filterTagSelect.value = tags.indexOf(cur) !== -1 ? cur : '';
  }

  function updateListChrome() {
    const visible = filteredScripts();
    if (selectAllEl) {
      const selCount = visible.filter((s) => selectedIds.has(s.id)).length;
      selectAllEl.checked = visible.length > 0 && selCount === visible.length;
      selectAllEl.indeterminate = selCount > 0 && selCount < visible.length;
    }
    const arrows = [
      [thEnabledEl, 'enabled'],
      [thNameEl, 'name'],
      [thVerEl, 'version'],
      [thSizeEl, 'size'],
      [thSitesEl, 'sites'],
      [thUpdatedEl, 'updated']
    ];
    for (const [el, key] of arrows) {
      if (!el) continue;
      let arrow = el.querySelector('.sort-arrow');
      if (!arrow) {
        arrow = document.createElement('span');
        arrow.className = 'sort-arrow';
        el.append(arrow);
      }
      arrow.textContent = sortSelect.value === key ? (sortDir > 0 ? ' ▴' : ' ▾') : '';
    }
    if (bulkStatusEl) {
      const total = Array.from(selectedIds).filter((id) => scripts.some((s) => s.id === id)).length;
      bulkStatusEl.textContent = total ? (total === 1 ? trFmt('{0} seleccionado', total) : trFmt('{0} seleccionados', total)) : '';
    }
  }

  async function applyBulkAction() {
    const action = bulkActionEl ? bulkActionEl.value : '';
    const ids = Array.from(selectedIds).filter((id) => scripts.some((s) => s.id === id));
    if (!action) {
      toast('Elige una acción para los scripts seleccionados', 'error');
      return;
    }
    if (!ids.length) {
      toast('Selecciona al menos un script con las casillas de la izquierda', 'error');
      return;
    }
    if (bulkApplyBtn) bulkApplyBtn.disabled = true;
    try {
      if (action === 'on' || action === 'off') {
        const want = action === 'on';
        let n = 0;
        let errs = 0;
        for (const id of ids) {
          const s = scripts.find((x) => x.id === id);
          if (!s || !!s.enabled === want) continue;
          const res = await send({ type: 'SD_TOGGLE', id, enabled: want });
          if (res && res.ok) n += 1;
          else errs += 1;
        }
        toast((want ? (n === 1 ? trFmt('Activado {0} script', n) : trFmt('Activados {0} scripts', n)) : (n === 1 ? trFmt('Desactivado {0} script', n) : trFmt('Desactivados {0} scripts', n))) + (errs ? trFmt(' ({0} con error)', errs) : ''), errs ? 'error' : 'ok');
      } else if (action === 'export') {
        const items = [];
        for (const id of ids) {
          const res = await send({ type: 'SD_GET_SCRIPT', id });
          if (res && res.ok && res.script) items.push(res.script);
        }
        if (items.length) {
          downloadText(
            'bloodmonkey-seleccionados.json',
            JSON.stringify({ format: 'scriptdeck-backup', version: 1, exportedAt: new Date().toISOString(), scripts: items }, null, 2),
            'application/json;charset=utf-8'
          );
          toast(trFmt('Exportados {0} scripts (JSON)', items.length), 'ok');
        }
      } else if (action === 'delete') {
        const trashMode = settings.trashMode === 'permanent';
        if (!window.confirm(trFmt('¿Eliminar {0} script(s) seleccionado(s)?', ids.length) + (trashMode ? tr(' No se puede deshacer.') : tr(' Se moverán a la papelera.')))) return;
        let n = 0;
        let firstErr = '';
        for (const id of ids) {
          const res = await send({ type: 'SD_DELETE_SCRIPT', id });
          if (res && res.ok) {
            n += 1;
            selectedIds.delete(id);
            if (selectedId === id) {
              detailOpen = false;
              draft = null;
              selectedId = null;
              dirty = false;
            }
          } else if (!firstErr) {
            firstErr = (res && res.error) || 'error';
          }
        }
        toast(trFmt('Eliminados {0} scripts', n) + (firstErr ? ' · ' + firstErr : ''), firstErr ? 'error' : 'ok');
      }
    } finally {
      if (bulkApplyBtn) bulkApplyBtn.disabled = false;
      await refreshState();
    }
  }

  function fmtSize(n) {
    const v = Number(n) || 0;
    if (!v) return '—';
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    return (v / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function defaultTemplate() {
    return settings.newScriptTemplate && String(settings.newScriptTemplate).trim() ? String(settings.newScriptTemplate) : JS_TEMPLATE;
  }

  function isRegexPattern(raw) {
    const s = String(raw || '').trim();
    if (s.length < 3 || s[0] !== '/') return false;
    const last = s.lastIndexOf('/');
    if (last <= 0) return false;
    return /^[a-z]*$/i.test(s.slice(last + 1));
  }

  // Heurística para sacar el dominio de un @include con regex (p. ej. /^https:\/\/docs\.ejemplo\.org\/v[0-9]+\//)
  function siteFromRegex(raw) {
    const s = String(raw || '').trim();
    const m = /^\/(.*)\/([a-z]*)$/i.exec(s);
    if (!m) return '';
    const body = m[1].replace(/\\\//g, '/').replace(/\\\./g, '.');
    const hm = /https?:\/\/([a-z0-9*._-]+)/i.exec(body);
    if (!hm) return '';
    const host = hm[1].replace(/\*/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').toLowerCase();
    if (!host || !/[a-z0-9\u00a1-\uffff]/.test(host)) return '';
    try {
      const u = new URL('https://' + host + '/');
      const clean = u.hostname.toLowerCase();
      return { wildcard: false, pattern: s, site: 'https://' + clean + '/', host: clean, hostname: clean };
    } catch (_) {
      return '';
    }
  }

  // Analiza un patrón @match/@include y devuelve { wildcard } o { site, host, hostname, pattern }. 
  // Importante: patrones con subdominio comodín como *://*.twitch.tv/* deben producir
  // https://twitch.tv/ (no https://.twitch.tv/, que rompía el favicon y el enlace).
  function parseSitePattern(raw) {
    const pattern = String(raw || '').trim();
    if (!pattern) return null;
    if (pattern === '<all_urls>' || pattern === '*') return { wildcard: true, pattern };
    const m = /^([a-z*]+):\/\/([^/?#]*)/i.exec(pattern);
    if (!m) return null;
    const schemeRaw = m[1].toLowerCase();
    if (schemeRaw !== 'http' && schemeRaw !== 'https' && schemeRaw !== '*') return null;
    let authority = m[2] || '';
    authority = authority.replace(/^[^@]*@/, '');
    let port = '';
    const pm = /:(\d+)$/.exec(authority);
    if (pm) {
      port = pm[1];
      authority = authority.slice(0, authority.length - port.length - 1);
    }
    if (!authority || authority === '*') return { wildcard: true, pattern };
    const host = authority
      .replace(/\*/g, '')
      .replace(/\.{2,}/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .toLowerCase();
    if (!host) return { wildcard: true, pattern };
    const scheme = schemeRaw === 'http' ? 'http' : 'https';
    const site = scheme + '://' + host + (port ? ':' + port : '') + '/';
    try {
      const u = new URL(site);
      if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
      const cleanHost = u.hostname.toLowerCase();
      if (!/[a-z0-9\u00a1-\uffff]/.test(cleanHost)) return { wildcard: true, pattern };
      return {
        wildcard: false,
        pattern,
        site,
        host: cleanHost + (u.port ? ':' + u.port : ''),
        hostname: cleanHost
      };
    } catch (_) {
      return null;
    }
  }

  // Lista de sitios asociados al script (@match / @include), deduplicados por dominio.
  // Igual que Tampermonkey: muestra un favicon por sitio (con enlace para abrirlo) y un globo si aplica a toda la web.
  const siteCache = new Map();

  // Lista de sitios asociados al script (@match / @include), deduplicados por dominio.
  // El análisis de patrones (comodines, puertos, regex, <all_urls>, www.) se hace en el núcleo Blood (OP_SITES)
  // y se cachea por script; si el WASM no está disponible se usa el analizador JS de respaldo.
  function siteListFor(s, max) {
    const rawList = [].concat((s && s.matches) || [], (s && s.includes) || []).map(String);
    const cacheKey = String((s && s.id) || '') + '|' + rawList.join('\n');
    let parsed = null;
    if (Core && typeof Core.parseSites === 'function') {
      parsed = siteCache.get(cacheKey) || null;
      if (!parsed) {
        try {
          parsed = Core.parseSites(rawList);
        } catch (_) {
          parsed = null;
        }
        if (parsed) {
          if (siteCache.size > 2000) siteCache.clear();
          siteCache.set(cacheKey, parsed);
        }
      }
    }
    if (parsed) {
      const all = Array.isArray(parsed.sites) ? parsed.sites : [];
      const shown = max && max > 0 ? all.slice(0, max) : all;
      return {
        sites: shown.map((it) => ({ host: it.host, hostname: it.hostname || it.host, site: it.site, pattern: it.pattern, favicon: faviconUrl(it.site, 16) })),
        wildcard: !!parsed.wildcard,
        total: Number(parsed.total) || all.length
      };
    }
    const out = [];
    const seen = new Set();
    let wildcard = false;
    for (const raw of rawList) {
      let info = parseSitePattern(raw);
      if (!info) {
        const fromRegex = siteFromRegex(raw);
        if (fromRegex && typeof fromRegex === 'object') info = fromRegex;
      }
      if (!info) continue;
      if (info.wildcard) {
        wildcard = true;
        continue;
      }
      // Deduplicar también www.dominio vs dominio (como hace Tampermonkey por dominio)
      const key = info.host.replace(/^www\./i, '');
      if (seen.has(key)) continue;
      seen.add(key);
      if (max && out.length >= max) continue;
      out.push({ host: info.host, hostname: info.hostname, site: info.site, pattern: info.pattern, favicon: faviconUrl(info.site, 16) });
    }
    return { sites: out, wildcard, total: seen.size };
  }

  // URL del sitio asociado al script (primer @match/@include http(s) con host real).
  function siteUrlFor(s) {
    const first = siteListFor(s, 1).sites[0];
    return first ? first.site : '';
  }

  function renderSitesStrip(s) {
    const info = siteListFor(s, 8);
    if (!info.sites.length && !info.wildcard) return null;
    const strip = document.createElement('div');
    strip.className = 'script-sites';
    if (info.wildcard) {
      const w = document.createElement('span');
      w.className = 'site-fav site-fav-web';
      w.title = tr('Se ejecuta en cualquier sitio web');
      w.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>';
      strip.append(w);
    }
    for (const it of info.sites) {
      const a = document.createElement('a');
      a.className = 'site-fav';
      a.href = it.site;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.title = trFmt('Abrir {0} · {1}', it.host, it.pattern);
      a.addEventListener('click', (ev) => ev.stopPropagation());
      let label = it.host.replace(/^www\./, '').slice(0, 1).toUpperCase();
      if (it.favicon) {
        const img = document.createElement('img');
        img.src = it.favicon;
        img.width = 16;
        img.height = 16;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => {
          img.remove();
          a.textContent = label;
        };
        a.append(img);
      } else {
        a.textContent = label;
      }
      strip.append(a);
    }
    if (info.total > 8) {
      const more = document.createElement('span');
      more.className = 'site-fav-more';
      more.textContent = '+' + (info.total - 8);
      more.title = trFmt('{0} dominios asociados', info.total);
      strip.append(more);
    }
    return strip;
  }

  function faviconProvider() {
    const p = String((settings && settings.faviconService) || 'native');
    return p === 'google' || p === 'duckduckgo' ? p : 'native';
  }

  // URL del favicon nativo de Chromium (API _favicon).
  function nativeFaviconUrl(siteUrl, size) {
    try {
      return chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(siteUrl) + '&size=' + (size || 32));
    } catch (_) {
      return '';
    }
  }

  // URL del favicon según «Servicio de Favicon» (Google/DuckDuckGo se calculan en Blood 2.9+);
  // para «Nativo» o si el núcleo no está, usa la API _favicon de Chromium.
  function faviconUrl(siteUrl, size) {
    const provider = faviconProvider();
    if (provider !== 'native') {
      try {
        if (coreReady() && Core && typeof Core.faviconUrl === 'function') {
          const ext = Core.faviconUrl(provider, siteUrl, size || 32);
          if (ext) return ext;
        }
      } catch (_) {
        /* respaldo nativo */
      }
    }
    return nativeFaviconUrl(siteUrl, size);
  }

  // Avatar del script: @icon si existe → favicon del sitio asociado (API _favicon de Chromium) → inicial.
  // Si hay sitio asociado, el icono es un enlace que abre ese sitio en una pestaña nueva.
  function iconFor(s, size) {
    const site = siteUrlFor(s);
    const letter = String(s.name || '?').trim().slice(0, 1).toUpperCase();
    let av;
    if (site && size !== 'plain') {
      av = document.createElement('a');
      av.href = site;
      av.target = '_blank';
      av.rel = 'noopener noreferrer';
      try {
        av.title = trFmt('Abrir sitio: {0}', new URL(site).hostname);
      } catch (_) {
        av.title = tr('Abrir sitio del script');
      }
      av.addEventListener('click', (ev) => ev.stopPropagation());
      av.className = 'script-avatar has-link';
    } else {
      av = document.createElement('span');
      av.className = 'script-avatar';
    }
    av.append(document.createTextNode(letter));
    const candidates = [];
    if (s.icon && /^(https?:|data:image\/)/i.test(s.icon)) candidates.push(s.icon);
    if (site) {
      const fav = faviconUrl(site, 32);
      if (fav) candidates.push(fav);
      const nat = nativeFaviconUrl(site, 32);
      if (nat && nat !== fav) candidates.push(nat);
    }
    if (candidates.length) {
      const img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      let idx = 0;
      img.src = candidates[0];
      img.onerror = () => {
        idx++;
        if (idx < candidates.length) img.src = candidates[idx];
        else img.remove();
      };
      av.append(img);
    }
    return av;
  }

  function actionBtn(title, svgPath, cls, fn, raw) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'row-btn' + (cls ? ' ' + cls : '');
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = raw ? svgPath : '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + svgPath + '</svg>';
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      fn();
    });
    return b;
  }

  async function toggleFromList(s, want) {
    const res = await send({ type: 'SD_TOGGLE', id: s.id, enabled: want });
    if (!res || !res.ok) {
      toast(trFmt('No se pudo cambiar: {0}', (res && res.error) || 'error'), 'error');
    } else if (res.registrationError) {
      toast(trFmt('Error al registrar: {0}', res.registrationError), 'error');
    } else {
      toast(want ? trFmt('Activado «{0}»', s.name) : trFmt('Desactivado «{0}»', s.name), 'ok');
    }
    await refreshState();
  }

  async function exportScriptById(id) {
    const res = await send({ type: 'SD_GET_SCRIPT', id });
    if (!res || !res.ok || !res.script) {
      toast('No se pudo exportar', 'error');
      return;
    }
    const s = res.script;
    let fileName = s.fileName || '';
    const lang = s.languageMode && s.languageMode !== 'auto' ? s.languageMode : s.language || 'javascript';
    if (!fileName || !/\.[a-z0-9]+$/i.test(fileName)) {
      fileName = slugName(s.name) + (s.kind === 'style' ? (lang === 'scss' ? '.scss' : '.css') : extFor(lang));
    }
    downloadText(fileName, s.source || '', 'text/plain;charset=utf-8');
    toast(trFmt('Exportado como {0}', fileName), 'ok');
  }

  async function deleteScriptById(id) {
    const s = scripts.find((x) => x.id === id);
    if (!s) return;
    const msg = settings.trashMode === 'permanent' ? trFmt('¿Eliminar el script «{0}»? No se puede deshacer.', s.name) : trFmt('¿Eliminar el script «{0}»? Se moverá a la papelera.', s.name);
    if (!window.confirm(msg)) return;
    const res = await send({ type: 'SD_DELETE_SCRIPT', id });
    if (!res || !res.ok) {
      toast(trFmt('No se pudo eliminar: {0}', (res && res.error) || 'error'), 'error');
      return;
    }
    toast(res.trashed ? 'Script movido a la papelera' : 'Script eliminado', 'ok');
    selectedIds.delete(id);
    if (selectedId === id) {
      detailOpen = false;
      draft = null;
      selectedId = null;
      dirty = false;
    }
    await refreshState();
  }

  // Iconos de la tabla (trazo propio, sin recursos externos) con la misma semántica que Tampermonkey.
  const TM_ICONS = {
    globe:
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
    lock:
      '<svg viewBox="0 0 24 24" width="14" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    star:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z"/><path d="M12 9.5v4M12 16h.01"/></svg>',
    db:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/></svg>',
    net:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18M5 7l14 10M19 7L5 17"/></svg>',
    home:
      '<svg viewBox="0 0 24 24" width="17" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.5L12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/></svg>',
    edit:
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg>',
    trash:
      '<svg viewBox="0 0 24 24" width="15" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/><path d="M10 11v6M14 11v6"/></svg>'
  };

  function coreReady() {
    return !!(Core && Core.available && Core.available());
  }

  // «Última actualización» relativa estilo Tampermonkey: 0 min, 9 min, 2 h, 3 d, 2 mo, 1 y.
  function relTimeText(ts) {
    if (!ts) return '—';
    try {
      if (coreReady() && typeof Core.relTime === 'function') {
        const out = Core.relTime(Date.now(), ts);
        if (out) return out;
      }
    } catch (_) {
      /* respaldo */
    }
    const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (mins < 60) return mins + ' min';
    if (mins < 1440) return Math.floor(mins / 60) + ' h';
    if (mins < 43200) return Math.floor(mins / 1440) + ' d';
    if (mins < 525600) return Math.floor(mins / 43200) + ' mo';
    return Math.floor(mins / 525600) + ' y';
  }

  // Insignias de «Funciones» calculadas en Blood: candado (siempre), estrella (sin @grant) y monedas (almacenamiento GM).
  function funcBadgesFor(s) {
    const grants = (s.grants || []).map(String);
    try {
      if (coreReady() && typeof Core.funcBadges === 'function') return Core.funcBadges(grants);
    } catch (_) {
      /* respaldo */
    }
    const g = grants.map((x) => x.trim().toLowerCase()).filter((x) => x && x !== 'none');
    const out = ['lock'];
    if (!g.length) out.push('star');
    if (g.some((x) => /value/.test(x))) out.push('db');
    return out;
  }

  function siteKindFor(s) {
    const matches = (s.matches || []).map(String);
    try {
      if (coreReady() && typeof Core.siteKind === 'function') return Core.siteKind(matches);
    } catch (_) {
      /* respaldo */
    }
    return 'none';
  }

  // Presentación de una fila (tamaño, tiempo relativo, insignias de Funciones y tipo de Sitio) en una
  // sola llamada al WASM (OP_ROW_INFO, Blood 2.5+), con respaldo JS.
  function rowInfoFor(s, now) {
    if (Core && typeof Core.rowInfo === 'function') {
      try {
        const o = Core.rowInfo(s, now);
        if (o && o.size) return o;
      } catch (_) {
        /* respaldo */
      }
    }
    return { size: fmtSize(s.size), time: relTimeText(s.updatedAt), badges: funcBadgesFor(s), site: siteKindFor(s) };
  }

  function renderList() {
    countBadgeEl.textContent = String(scripts.length);
    if (listHeadEl) listHeadEl.hidden = scripts.length === 0;
    for (const id of Array.from(selectedIds)) {
      if (!scripts.some((s) => s.id === id)) selectedIds.delete(id);
    }
    if (bulkBarEl) bulkBarEl.hidden = !(scripts.length && selectedIds.size > 0);
    sidebarEmptyEl.hidden = scripts.length > 0;
    if (!scripts.length) {
      scriptListEl.textContent = '';
      sidebarEmptyEl.textContent = '';
      const r1 = document.createElement('div');
      r1.className = 'empty-row';
      r1.textContent = tr('No hay ningún script instalado');
      const r2 = document.createElement('div');
      r2.className = 'empty-row';
      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'link-btn';
      link.textContent = tr('Obtener algunos scripts…');
      link.addEventListener('click', () => {
        showView('utilities');
        if (urlBoxEl) urlBoxEl.hidden = false;
      });
      r2.append(link);
      sidebarEmptyEl.append(r1, r2);
    }
    const list = filteredScripts();
    // Firma del contenido de las filas (independiente del orden, la búsqueda, el filtro o la selección):
    // si no cambia, se reutilizan los <li> existentes y solo se reordenan/filtran; con cientos de scripts
    // ordenar o buscar deja de reconstruir el DOM (mucho más rápido que crear 500 filas nuevas).
    const updSig = updates.map((u) => u.id + ':' + u.version).join(',');
    const allSorted = scripts.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const contentSig = JSON.stringify([
      allSorted.map((s) => [s.id, s.name, s.enabled, s.version, s.size, s.updatedAt, s.description, s.homepage, s.website, s.tags, s.grants, s.matches, s.includes, s.connects, s.requires && s.requires.length, s.update, s.download, s.managed, s.localModified, s.runAt, s.regexIncludes, s.kind, s.world, s.language]),
      allSorted.map((s) => (stats[s.id] && stats[s.id].runs) || 0),
      updSig,
      managed.active ? '1' : '0',
      managed.disableScriptDelete ? '1' : '0',
      scripts.length
    ]);
    const emptyFilterRow = () => {
      const p = document.createElement('li');
      p.className = 'tm-list-empty';
      p.textContent = tr('Ningún script coincide con el filtro de búsqueda.');
      scriptListEl.append(p);
      updateListChrome();
    };
    if (contentSig === lastListContentSig && rowCache.size > 0) {
      // Reordenar / filtrar reutilizando los <li> ya creados (conservan sus listeners y su estado).
      scriptListEl.textContent = '';
      if (scripts.length && !list.length) {
        emptyFilterRow();
        return;
      }
      const frag = document.createDocumentFragment();
      let rn = 0;
      for (const s of list) {
        const li = rowCache.get(s.id);
        if (!li) continue;
        rn += 1;
        const on = selectedIds.has(s.id);
        li.classList.toggle('is-selected', on);
        li.classList.toggle('active', s.id === selectedId && detailOpen);
        if (li._sdSel && li._sdSel.checked !== on) li._sdSel.checked = on;
        if (li._sdNum && li._sdNum.textContent !== String(rn)) li._sdNum.textContent = String(rn);
        frag.append(li);
      }
      scriptListEl.append(frag);
      updateListChrome();
      return;
    }
    lastListContentSig = contentSig;
    rowCache.clear();
    scriptListEl.textContent = '';
    if (!scripts.length) {
      updateListChrome();
      return;
    }
    if (scripts.length && !list.length) {
      emptyFilterRow();
      return;
    }
    const updIds = new Map(updates.map((u) => [u.id, u]));
    const nowMs = Date.now();
    const badgeTitle = {
      lock: 'Script aislado y seguro',
      star: 'No usa APIs GM (@grant none)',
      db: 'Almacenamiento GM (GM_getValue / GM_setValue)',
      net: 'Peticiones de red GM (GM_xmlhttpRequest / GM_download)'
    };
    let rowNo = 0;
    const rowsFrag = document.createDocumentFragment();
    for (const s of list) {
      rowNo += 1;
      const li = document.createElement('li');
      li.className =
        'script-item' +
        (s.enabled ? '' : ' is-off') +
        (s.id === selectedId && detailOpen ? ' active' : '') +
        (selectedIds.has(s.id) ? ' is-selected' : '');
      li.dataset.id = s.id;
      li.tabIndex = 0;
      li.setAttribute('role', 'button');

      // celda vacía bajo la columna del embudo (como en la tabla de Tampermonkey)
      const funnelSpacer = document.createElement('span');
      funnelSpacer.className = 'row-funnel';

      // casilla de selección para acciones masivas
      const sel = document.createElement('input');
      sel.type = 'checkbox';
      sel.className = 'row-select';
      sel.checked = selectedIds.has(s.id);
      sel.title = trFmt('Seleccionar «{0}»', s.name);
      sel.setAttribute('aria-label', trFmt('Seleccionar {0}', s.name));
      sel.addEventListener('click', (ev) => ev.stopPropagation());
      sel.addEventListener('change', (ev) => {
        ev.stopPropagation();
        if (sel.checked) selectedIds.add(s.id);
        else selectedIds.delete(s.id);
        li.classList.toggle('is-selected', sel.checked);
        if (bulkBarEl) bulkBarEl.hidden = !(scripts.length && selectedIds.size > 0);
        updateListChrome();
      });

      // número de fila como en la tabla de Tampermonkey
      const numEl = document.createElement('span');
      numEl.className = 'script-num';
      numEl.textContent = String(rowNo);

      // interruptor (píldora azul cuando está activo, como Tampermonkey)
      const label = document.createElement('label');
      label.className = 'switch';
      label.title = s.enabled ? tr('Desactivar') : tr('Activar');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!s.enabled;
      input.setAttribute('aria-label', trFmt('Activar {0}', s.name));
      input.addEventListener('click', (ev) => ev.stopPropagation());
      input.addEventListener('change', (ev) => {
        ev.stopPropagation();
        toggleFromList(s, input.checked);
      });
      const slider = document.createElement('span');
      slider.className = 'slider';
      label.append(input, slider);
      label.addEventListener('click', (ev) => ev.stopPropagation());

      // icono del script (en Tampermonkey la celda existe pero queda vacía en la tabla; se conserva para el popup y los tests)
      const iconCell = document.createElement('span');
      iconCell.className = 'script-icon-cell';
      iconCell.append(iconFor(s));

      const main = document.createElement('div');
      main.className = 'script-item-main';

      const top = document.createElement('div');
      top.className = 'script-item-top';
      const name = document.createElement('span');
      name.className = 'script-item-name';
      name.textContent = s.name;
      top.append(name);
      if (updIds.has(s.id)) top.append(Object.assign(document.createElement('span'), { className: 'chip ok', textContent: 'actualización v' + updIds.get(s.id).version }));
      if (s.localModified) top.append(Object.assign(document.createElement('span'), { className: 'chip warn', textContent: 'modificado local', title: 'Editado tras instalarlo desde URL' }));
      if (s.antifeatures && s.antifeatures.length) top.append(Object.assign(document.createElement('span'), { className: 'chip warn', textContent: '@antifeature' }));
      if (s.managed) top.append(Object.assign(document.createElement('span'), { className: 'chip managed', textContent: 'gestionado', title: 'Instalado por la política gestionada del navegador' }));
      if (s.runAt === 'context-menu') top.append(Object.assign(document.createElement('span'), { className: 'chip ctx', textContent: 'context-menu', title: 'Se ejecuta a mano desde el popup o el menú contextual' }));
      else if (s.runAt === 'document_body') top.append(Object.assign(document.createElement('span'), { className: 'chip body', textContent: 'document-body', title: 'Se ejecuta en cuanto existe <body>' }));
      if (s.regexIncludes && s.regexIncludes.length) top.append(Object.assign(document.createElement('span'), { className: 'chip regex', textContent: 'regex', title: (s.regexIncludes || []).join(' · ') }));
      const tags = Array.isArray(s.tags) ? s.tags : [];
      tags.slice(0, 4).forEach((tg) => top.append(Object.assign(document.createElement('span'), { className: 'chip tag', textContent: '#' + tg })));
      if (tags.length > 4) top.append(Object.assign(document.createElement('span'), { className: 'chip', textContent: '+' + (tags.length - 4) }));

      main.append(top);
      if (s.description) {
        const desc = document.createElement('p');
        desc.className = 'script-desc';
        desc.textContent = s.description;
        main.append(desc);
      }
      const meta = document.createElement('div');
      meta.className = 'script-meta';
      const bits = [];
      const site = siteUrlFor(s);
      if (site) {
        try {
          bits.push(new URL(site).hostname);
        } catch (_) {
          /* noop */
        }
      }
      bits.push(s.kind === 'style' ? 'Estilo' : worldText(s.world));
      bits.push(langText(s.language));
      const mCount = (s.matches || []).length;
      const rxCount = (s.regexIncludes || []).length;
      if (mCount) bits.push(mCount + ' match' + (mCount === 1 ? '' : 'es'));
      if (rxCount) bits.push(rxCount + ' regex');
      const grantCount = (s.grants || []).filter((g) => g && String(g).toLowerCase() !== 'none').length;
      if (grantCount) bits.push(grantCount + ' GM');
      const stt = stats[s.id];
      if (stt && stt.runs) bits.push(stt.runs + ' ejec.');
      bits.forEach((b, i) => {
        if (i) {
          const dot = document.createElement('span');
          dot.className = 'dot-sep';
          dot.textContent = '·';
          meta.append(dot);
        }
        const sp = document.createElement('span');
        sp.textContent = b;
        meta.append(sp);
      });
      main.append(meta);

      const rinfo = rowInfoFor(s, nowMs);

      // Columna «Sitios»: favicons-enlace por host (con globo/candado si aplica a toda la web o no hay host)
      let sitesCell = renderSitesStrip(s);
      if (!sitesCell) {
        sitesCell = document.createElement('div');
        sitesCell.className = 'script-sites';
        const kind = rinfo.site || 'none';
        const ic = document.createElement('span');
        ic.className = 'site-kind ' + (kind === 'all' ? 'site-kind-all' : kind === 'https' ? 'site-kind-lock' : 'site-kind-none');
        ic.innerHTML = kind === 'all' ? TM_ICONS.globe : TM_ICONS.lock;
        ic.title = kind === 'all' ? tr('Se ejecuta en cualquier sitio web') : kind === 'https' ? tr('Se ejecuta en sitios https') : tr('Sin sitios http(s)');
        sitesCell.append(ic);
      }

      // Columna «Versión» (sin prefijo «v», como Tampermonkey)
      const verCell = document.createElement('span');
      verCell.className = 'ver script-ver';
      verCell.textContent = s.version || '0.0.0';

      const sizeCell = document.createElement('span');
      sizeCell.className = 'script-size';
      sizeCell.textContent = rinfo.size;
      sizeCell.title = trFmt('{0} bytes de código', Number(s.size) || 0);

      // Columna «Funciones»: insignias calculadas en Blood (candado, estrella, monedas…) + capacidades extra en tooltip
      const funcCell = document.createElement('div');
      funcCell.className = 'script-func';
      for (const b of rinfo.badges || ['lock']) {
        const f = document.createElement('span');
        f.className = 'feat feat-badge feat-' + b;
        f.dataset.badge = b;
        f.title = badgeTitle[b] || b;
        f.innerHTML = TM_ICONS[b] || '';
        funcCell.append(f);
      }
      const addFeat = (label, cls, title) => {
        const f = document.createElement('span');
        f.className = 'feat feat-extra' + (cls ? ' ' + cls : '');
        f.textContent = label;
        f.title = title;
        funcCell.append(f);
      };
      const gmNames = (s.grants || []).filter((g) => g && String(g).toLowerCase() !== 'none');
      if (gmNames.length) addFeat('GM', 'feat-gm', gmNames.length + ' APIs GM: ' + gmNames.join(', '));
      if (s.connects && s.connects.length) addFeat('NET', 'feat-net', '@connect: ' + s.connects.join(', '));
      if (s.update || s.download) addFeat('↻', 'feat-upd', 'Actualizaciones automáticas (@updateURL/@downloadURL)');
      if (s.requires && s.requires.length) addFeat('REQ', '', '@require ×' + s.requires.length);
      if (s.regexIncludes && s.regexIncludes.length) addFeat('.*', '', '@include con regex: ' + s.regexIncludes.join(' · '));
      if (updIds.has(s.id)) addFeat('↑', 'feat-upd', 'Actualización disponible: v' + updIds.get(s.id).version);
      if (s.managed) addFeat('GES', '', 'Script gestionado por la política del navegador');
      if (s.runAt === 'context-menu') addFeat('CTX', '', '@run-at context-menu: se ejecuta a mano desde el popup o el menú');
      else if (s.runAt === 'document_body') addFeat('BODY', '', '@run-at document-body: espera a que exista <body>');

      // Columna «Página de inicio»: icono de casa (enlace si el script tiene homepage)
      const homeCell = document.createElement('div');
      homeCell.className = 'script-home';
      const homeUrl = String(s.homepage || s.website || '').trim();
      if (/^https?:\/\//i.test(homeUrl)) {
        const a = document.createElement('a');
        a.className = 'home-link';
        a.href = homeUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.title = trFmt('Página de inicio: {0}', homeUrl);
        a.setAttribute('aria-label', trFmt('Abrir página de inicio de {0}', s.name));
        a.innerHTML = TM_ICONS.home;
        a.addEventListener('click', (ev) => ev.stopPropagation());
        homeCell.append(a);
      } else {
        const sp = document.createElement('span');
        sp.className = 'home-link home-link-none';
        sp.title = tr('Sin página de inicio');
        sp.innerHTML = TM_ICONS.home;
        homeCell.append(sp);
      }

      // Columna «Última actualización»: tiempo relativo estilo Tampermonkey («0 min», «9 min», «2 h»…)
      const updatedCell = document.createElement('div');
      updatedCell.className = 'script-item-updated';
      updatedCell.textContent = rinfo.time;
      if (s.updatedAt) updatedCell.title = new Date(s.updatedAt).toLocaleString();

      // Fila compacta como Tampermonkey: descripción y metadatos en el tooltip
      const tipParts = [];
      if (s.description) tipParts.push(s.description);
      if (bits.length) tipParts.push(bits.join(' · '));
      if (tags.length) tipParts.push(tags.map((t) => '#' + t).join(' '));
      if (s.homepage) tipParts.push('Página de inicio: ' + s.homepage);
      if (tipParts.length) li.title = tipParts.join('\n');

      // Acciones: editar y eliminar (como Tampermonkey)
      const actions = document.createElement('div');
      actions.className = 'script-item-actions';
      actions.append(
        actionBtn('Editar', TM_ICONS.edit, 'edit', () => selectScript(s.id), true),
      );
      if (!s.managed && !(managed.active && managed.disableScriptDelete)) {
        actions.append(actionBtn('Eliminar', TM_ICONS.trash, 'danger', () => deleteScriptById(s.id), true));
      }

      li.append(funnelSpacer, sel, numEl, label, iconCell, main, verCell, sizeCell, sitesCell, funcCell, homeCell, updatedCell, actions);
      li.addEventListener('click', () => selectScript(s.id));
      li.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectScript(s.id);
        }
      });
      li._sdSel = sel;
      li._sdNum = numEl;
      rowCache.set(s.id, li);
      rowsFrag.append(li);
    }
    scriptListEl.append(rowsFrag);
    updateListChrome();
  }

  // ---------------------------------------------------------------------------
  // Editor (CodeMirror + respaldo en textarea)
  // ---------------------------------------------------------------------------
  function modeForLang(lang) {
    return lang === 'css' || lang === 'scss' ? 'css' : 'javascript';
  }

  function hintSource(instance) {
    const cursor = instance.getCursor();
    const line = instance.getLine(cursor.line).slice(0, cursor.ch);
    const m = /([@A-Za-z_][\w.-]*)$/.exec(line);
    const prefix = m ? m[1] : '';
    let pool;
    if (prefix.charAt(0) === '@') pool = META_HINTS;
    else if (prefix.indexOf('GM') === 0 || prefix.indexOf('unsafe') === 0 || prefix.indexOf('window.') === 0) pool = GM_HINTS;
    else if (prefix === '') pool = META_HINTS.concat(GM_HINTS);
    else return null;
    const lower = prefix.toLowerCase();
    const list = pool.filter((x) => x.toLowerCase().indexOf(lower) === 0);
    if (!list.length) return null;
    return { list, from: CodeMirror.Pos(cursor.line, cursor.ch - prefix.length), to: cursor };
  }

  function showHints() {
    if (!cm || !prefs.editor || !prefs.editor.autocomplete) return;
    try {
      cm.showHint({ hint: hintSource, completeSingle: false });
    } catch (_) {
      /* noop */
    }
  }

  let touchedLines = new Set();

  function indentUnitText(ed) {
    const n = Math.max(1, parseInt(ed.indentWidth, 10) || 4);
    return ed.indentWith === 'tabs' ? '\t' : ' '.repeat(n);
  }

  // Tecla Tab según «Modo de tabulador» (clásico, inteligente o sangría) y «Sangrar con».
  function handleTab(inst) {
    const ed = prefs.editor || EDITOR_FALLBACK;
    if (inst.somethingSelected() || ed.tabMode === 'indent') {
      inst.execCommand('indentMore');
      return;
    }
    if (ed.tabMode === 'smart') {
      const cur = inst.getCursor();
      const before = inst.getLine(cur.line).slice(0, cur.ch);
      if (/^\s*$/.test(before)) {
        inst.execCommand('indentMore');
        return;
      }
    }
    inst.replaceSelection(indentUnitText(ed), 'end');
  }

  function buildExtraKeys() {
    return {
      'Ctrl-S': () => saveDraft(),
      'Cmd-S': () => saveDraft(),
      'Ctrl-Space': () => showHints(),
      Tab: (inst) => handleTab(inst),
      'Shift-Tab': (inst) => inst.execCommand('indentLess')
    };
  }

  function initCodeMirror() {
    if (cm || !globalThis.CodeMirror || !editorHostEl) return;
    const ed = prefs.editor || EDITOR_FALLBACK;
    cm = CodeMirror(editorHostEl, {
      value: '',
      mode: 'javascript',
      theme: editorCodeTheme(),
      lineNumbers: true,
      lineWrapping: !!ed.wrap,
      indentUnit: parseInt(ed.indentWidth, 10) || 4,
      tabSize: parseInt(ed.tabSize, 10) || 4,
      indentWithTabs: ed.indentWith === 'tabs',
      indentOnInput: !!ed.reindent,
      showTrailingSpace: !!ed.highlightWs,
      highlightSelectionMatches: ed.highlightSelection === 'on' ? { showToken: /\w/, minChars: 2, delay: 100 } : ed.highlightSelection === 'cursor' ? { showToken: false, minChars: 2, delay: 100 } : false,
      keyMap: ed.keymap === 'windows' ? 'default' : ed.keymap === 'vscode' ? 'sublime' : ed.keymap,
      matchBrackets: true,
      autoCloseBrackets: true,
      extraKeys: buildExtraKeys()
    });
    cm.on('change', (inst, change) => {
      if (syncingCm) return;
      const val = inst.getValue();
      if (sourceEditor.value !== val) sourceEditor.value = val;
      if (change && change.from) {
        const last = Math.min(inst.lineCount() - 1, change.to ? change.to.line : change.from.line);
        for (let ln = change.from.line; ln <= last; ln++) touchedLines.add(ln);
      }
      if (draft) {
        draft.source = val;
        dirty = true;
        if (saveStatusEl.textContent !== 'Cambios sin guardar') setStatus('Cambios sin guardar', false);
        if (activeDTab === 'settings') renderMetaTable();
      }
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => updateMetaPreview(), 160);
      if (prefs.editor.autocomplete && change && change.text && change.text.length === 1 && change.text[0] === '@' && change.origin === '+input') {
        setTimeout(showHints, 30);
      }
    });
    cm.on('cursorActivity', () => {
      if (!emInfoEl) return;
      const pos = cm.getCursor();
      const langName = draft ? langText(resolvedLanguage()) : 'JavaScript';
      emInfoEl.textContent = trFmt('CodeMirror · {0} · Lín {1}, Col {2}', langName, pos.line + 1, pos.ch + 1);
    });
    cm.on('keyup', (inst, e) => {
      if (e && e.key === '@' && prefs.editor.autocomplete) setTimeout(showHints, 20);
    });
    // Guardar contenido cuando el editor pierde el enfoque (opción de Configuración > Editor).
    cm.on('blur', () => {
      if (prefs.editor && prefs.editor.saveOnBlur && prefs.editor.enabled && dirty && draft && !draft.managed) saveDraft();
    });
    applyEditorPrefs();
  }

  function setEditorValue(text, lang) {
    const value = String(text == null ? '' : text);
    touchedLines.clear();
    if (cm) {
      syncingCm = true;
      cm.setValue(value);
      cm.clearHistory();
      syncingCm = false;
      cm.setOption('mode', modeForLang(lang || 'javascript'));
      cm.setCursor(0, 0);
      cm.scrollTo(0, 0);
    }
    sourceEditor.value = value;
  }

  function showMessages(kind, lines) {
    const list = (lines || []).filter(Boolean);
    if (!list.length) {
      messagesEl.hidden = true;
      messagesEl.textContent = '';
      return;
    }
    messagesEl.hidden = false;
    messagesEl.className = 'messages ' + (kind || 'warn');
    messagesEl.textContent = '';
    for (const line of list) {
      const p = document.createElement('div');
      p.textContent = tr(line);
      messagesEl.append(p);
    }
  }

  function setStatus(text, isError) {
    saveStatusEl.textContent = tr(text || '');
    saveStatusEl.classList.toggle('error', !!isError);
  }

  function parseDraftMeta() {
    if (!Core || !Core.available() || !draft) return null;
    try {
      return Core.parseMeta(String(draft.source || ''));
    } catch (_) {
      return null;
    }
  }

  function resolvedLanguage() {
    if (draft && draft.language && draft.language !== 'auto') {
      if (Core && Core.available()) return Core.languageFor('', draft.language);
      return draft.language;
    }
    const meta = parseDraftMeta();
    if (Core && Core.available()) {
      const lang = Core.languageFor(draft && draft.fileName ? draft.fileName : '', (meta && meta.language) || '');
      return lang === 'userscript' ? 'javascript' : lang;
    }
    return 'javascript';
  }

  // Chequeo de sintaxis del JavaScript resultante con Acorn (vendor/acorn.js, sin eval).
  // `auto` = comprobación automática al escribir: respeta «Comprobación de sintaxis automática al escribir»
  // y el «Tamaño máximo de la comprobación de sintaxis automática» de Configuración > Editor.
  function checkSyntax(auto) {
    if (!draft) return { ok: true };
    const lang = resolvedLanguage();
    if (lang === 'css' || lang === 'scss') return { ok: true };
    let code = String(draft.source || '');
    if (auto && prefs.editor) {
      if (!prefs.editor.syntaxCheck) return { ok: true, skipped: 'off' };
      const max = parseInt(prefs.editor.maxSyntaxSize, 10) || 1000000;
      if (code.length > max) return { ok: true, skipped: 'big' };
    }
    if (lang === 'typescript') {
      if (Core && Core.available()) {
        const out = Core.transpileTS(code);
        if (out !== null) code = out;
      } else {
        return { ok: true };
      }
    }
    const A = globalThis.acorn;
    if (!A || typeof A.parse !== 'function') return { ok: true };
    try {
      A.parse(code, {
        ecmaVersion: 'latest',
        sourceType: 'script',
        allowReturnOutsideFunction: true,
        allowAwaitOutsideFunction: true,
        allowHashBang: true,
        allowImportExportEverywhere: true
      });
      return { ok: true };
    } catch (e) {
      const loc = e && e.loc ? ' (línea ' + e.loc.line + ', columna ' + e.loc.column + ')' : '';
      return { ok: false, message: String((e && e.message) || e) + loc };
    }
  }

  function updateCompileHint(lang, isStyle) {
    if (!draft) {
      compileHintEl.textContent = '';
      return;
    }
    let base = '';
    if (isStyle) {
      base = lang === 'scss' ? 'SCSS → CSS (núcleo Blood)' : 'CSS tal cual';
    } else if (lang === 'typescript') {
      base = 'TypeScript → JavaScript (núcleo Blood)';
    } else {
      base = 'JavaScript tal cual';
    }
    if (!isStyle) {
      const syn = checkSyntax(true);
      if (syn.skipped === 'off') base += ' · comprobación de sintaxis desactivada';
      else if (syn.skipped === 'big') base += ' · demasiado grande para comprobar la sintaxis';
      else base += syn.ok ? ' · sintaxis JS correcta (Acorn)' : ' · ✖ error de sintaxis JS' + syn.message;
    }
    compileHintEl.textContent = base;
  }

  function updateMetaPreview() {
    if (!draft) return;
    const meta = parseDraftMeta();
    const lang = resolvedLanguage();
    const isStyle = lang === 'css' || lang === 'scss';
    metaSummaryEl.textContent = '';

    const chip = (text, cls) => {
      const span = document.createElement('span');
      span.className = 'chip' + (cls ? ' ' + cls : '');
      span.textContent = text;
      span.title = text;
      metaSummaryEl.append(span);
    };

    editorNameEl.textContent = (meta && meta.name) || (draft.id ? tr('Script') : tr('Nuevo script'));
    if (editorAuthorEl) editorAuthorEl.textContent = meta && meta.author ? 'by ' + meta.author : '';
    scriptIdLabelEl.textContent = draft.id ? 'id: ' + draft.id : tr('sin guardar');
    renderEditorTab();

    if (meta) {
      if (meta.ok) {
        chip('@name ' + meta.name, 'ok');
        if (meta.version) chip('v' + meta.version);
        const matches = [].concat(meta.matches || [], meta.includes || []).filter((p) => (Core ? Core.validPattern(p) : true));
        const rxIncludes = (meta.includes || []).filter(isRegexPattern);
        const patBits = [];
        if (matches.length) patBits.push(matches.length + ' match' + (matches.length === 1 ? '' : 'es'));
        if (rxIncludes.length) patBits.push(rxIncludes.length + ' regex');
        chip(patBits.length ? patBits.join(' · ') : '0 matches', patBits.length ? 'violet' : 'bad');
        if (!isStyle) {
          const world = draft.worldMode === 'main' ? 'MAIN' : draft.worldMode === 'isolated' ? 'Aislado' : meta.world === 'MAIN' ? 'Página (MAIN)' : 'Aislado';
          chip('mundo: ' + world);
          const rawRa = String(meta.runAtRaw || '').trim().toLowerCase().replace(/_/g, '-');
          const raText = rawRa === 'context-menu' || rawRa === 'contextmenu' ? 'context-menu' : rawRa === 'document-body' ? 'document-body' : String(meta.runAt || 'document_start').replace(/_/g, '-');
          chip('@run-at ' + raText);
          const gmCount = (meta.grants || []).filter((g) => g && String(g).toLowerCase() !== 'none').length;
          if (gmCount) chip(gmCount + ' GM');
          if (meta.reqs && meta.reqs.length) chip('@require ×' + meta.reqs.length);
          if (meta.resources && meta.resources.length) chip('@resource ×' + meta.resources.length);
        } else {
          chip('estilo ' + langText(lang));
        }
        if (meta.tags && meta.tags.length) chip('@tag ' + meta.tags.join(', '));
        for (const a of meta.antifeatures || []) chip('⚠ @antifeature ' + a, 'warn');
        const rawRaW = String(meta.runAtRaw || '').trim().toLowerCase().replace(/_/g, '-');
        for (const w of meta.warnings || []) {
          // Blood aún avisa de @include regex y @run-at extendidos; ya están soportados por el glue JS
          if (/@include con regex/i.test(w)) continue;
          if ((rawRaW === 'context-menu' || rawRaW === 'contextmenu' || rawRaW === 'document-body') && /Valor @run-at desconocido/i.test(w)) continue;
          chip('⚠ ' + w, 'warn');
        }
        for (const e of meta.errors || []) chip('✖ ' + e, 'bad');
      } else {
        for (const e of meta.errors || []) chip('✖ ' + e, 'bad');
        for (const w of meta.warnings || []) chip('⚠ ' + w, 'warn');
        if (!(meta.errors || []).length) chip('✖ Cabecera ==UserScript== incompleta', 'bad');
      }
    }

    if (dirty && draft.id && saveStatusEl.textContent === 'Cambios sin guardar') {
      /* mantener estado */
    }
    updateCompileHint(lang, isStyle);
    if (cm && cm.getOption('mode') !== modeForLang(lang)) cm.setOption('mode', modeForLang(lang));
    if (activeDTab === 'settings') renderMetaTable();
  }

  function renderMetaTable() {
    if (!metaTableEl) return;
    metaTableEl.textContent = '';
    if (!draft) return;
    const title = document.createElement('h3');
    title.textContent = tr('Metadatos de la cabecera');
    metaTableEl.append(title);
    const meta = parseDraftMeta() || {};
    const lang = resolvedLanguage();
    const summary = scripts.find((x) => x.id === draft.id) || {};
    const rows = [
      ['Nombre', meta.name || '—'],
      ['Namespace', meta.namespace || '—'],
      ['Versión', meta.version || '—'],
      ['Descripción', meta.description || '—'],
      ['Autor', meta.author || '—'],
      ['Licencia', meta.license || '—'],
      ['Copyright', meta.copyright || '—'],
      ['Homepage', meta.homepage || meta.website || '—'],
      ['Soporte', meta.support || '—'],
      ['Update URL', meta.update || '—'],
      ['Download URL', meta.download || '—'],
      ['@match', (meta.matches || []).join('\n') || '—'],
      ['@include', (meta.includes || []).join('\n') || '—'],
      ['@exclude', (meta.excludes || []).join('\n') || '—'],
      ['@grant', (meta.grants || []).join(', ') || '—'],
      ['@connect', (meta.connects || []).join(', ') || '—'],
      ['@require', (meta.requires || []).join('\n') || '—'],
      ['@resource', (meta.resources || []).join('\n') || '—'],
      ['@tag', (() => {
        const extra = summary && Array.isArray(summary.tags) ? summary.tags : [];
        const all = [].concat(meta.tags || [], extra.filter((t) => (meta.tags || []).indexOf(t) === -1));
        return all.join(', ') || '—';
      })()],
      ['@antifeature', (meta.antifeatures || []).join('\n') || '—'],
      ['@run-at', (() => {
        const raw = String(meta.runAtRaw || '').trim().toLowerCase();
        if (raw === 'context-menu' || raw === 'contextmenu') return 'context-menu (manual: popup / menú)';
        if (raw === 'document-body') return 'document-body (espera al <body>)';
        return meta.runAt || (summary && summary.runAt) || 'document_start';
      })()],
      ['Lenguaje', langText(lang)],
      ['Mundo', draft.kind === 'style' ? 'Estilo (USER_SCRIPT)' : summary.world ? worldText(summary.world) : draft.worldMode || 'auto']
    ];
    for (const [k, v] of rows) {
      const row = document.createElement('div');
      row.className = 'meta-table-row';
      const key = document.createElement('div');
      key.className = 'meta-table-key';
      key.textContent = k;
      const val = document.createElement('div');
      val.className = 'meta-table-val';
      val.textContent = String(v);
      row.append(key, val);
      metaTableEl.append(row);
    }
  }

  function renderScriptInfo() {
    if (!scriptInfoEl) return;
    scriptInfoEl.textContent = '';
    if (!draft) return;
    const summary = draft.id ? scripts.find((x) => x.id === draft.id) : null;
    const st = draft.id ? stats[draft.id] : null;
    const rows = [
      [tr('Tamaño:'), summary ? fmtSize(summary.size) : '—'],
      [tr('Última actualización:'), summary && summary.updatedAt ? fmtDate(summary.updatedAt) : '—'],
      [tr('UUID:'), draft.id || '—'],
      [tr('Ejecuciones:'), (st && st.runs ? String(st.runs) + ' · última: ' + fmtDate(st.lastRun) : '0 (aún no se ha ejecutado)') + (st && st.maxMs ? ' · ' + trFmt('Tiempo máx. de ejecución: {0} s', (st.maxMs / 1000).toFixed(1)) : '') + (st && st.slow ? ' · ' + tr('Script lento') + ' ×' + st.slow : '')]
    ];
    if (draft.sourceUrl) rows.push([tr('Origen:'), draft.sourceUrl]);
    if (summary && summary.localModified) rows.push([tr('Aviso:'), '⚠ Modificado localmente: se sobrescribirá si aplicas una actualización.']);
    for (const [k, v] of rows) {
      const row = document.createElement('div');
      row.className = 'sf-field info-row';
      const key = document.createElement('span');
      key.textContent = k;
      const val = document.createElement('span');
      val.className = 'info-val';
      val.textContent = String(v);
      row.append(key, val);
      scriptInfoEl.append(row);
    }
    const g = connectGrants[draft.id] || {};
    const hosts = Object.keys(g.hosts || {});
    if (g.all === true || hosts.length) {
      const row = document.createElement('div');
      row.className = 'grants-row';
      const label = document.createElement('span');
      label.textContent = tr('Permisos @connect:');
      row.append(label);
      if (g.all === true) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-command';
        b.textContent = tr('todos los dominios ✕');
        b.title = tr('Revocar permiso para todos los dominios');
        b.addEventListener('click', async () => {
          await send({ type: 'SD_CONNECT_REVOKE', scriptId: draft.id, host: '*' });
          await refreshState();
        });
        row.append(b);
      }
      for (const host of hosts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-command';
        b.textContent = host + ' (' + g.hosts[host] + ') ✕';
        b.title = tr('Revocar permiso');
        b.addEventListener('click', async () => {
          await send({ type: 'SD_CONNECT_REVOKE', scriptId: draft.id, host });
          await refreshState();
        });
        row.append(b);
      }
      scriptInfoEl.append(row);
    }
    scriptInfoEl.hidden = false;
  }

  function parseGmInput(text) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return { ok: true, value: '' };
    try {
      return { ok: true, value: JSON.parse(raw) };
    } catch (_) {
      return { ok: false };
    }
  }

  async function gmWrite(origin, key, value, remove) {
    if (!draft || !draft.id) return null;
    const res = await send({
      type: 'SD_GM_WRITE',
      id: draft.id,
      origin,
      key,
      value: remove ? undefined : value,
      remove: !!remove
    });
    if (res && res.ok) {
      gmValues[draft.id] = gmValues[draft.id] || {};
      if (res.values && Object.keys(res.values).length) gmValues[draft.id][origin] = res.values;
      else delete gmValues[draft.id][origin];
      renderGmStorage();
      toast(remove ? 'Clave GM eliminada' : 'Clave GM guardada (recarga la página del sitio para que el script la lea)', 'ok');
    } else {
      toast((res && res.error) || 'No se pudo guardar en el almacenamiento GM', 'error');
    }
    return res;
  }

  function renderGmStorage() {
    if (!gmStorageEl) return;
    gmStorageEl.textContent = '';
    const h = document.createElement('h3');
    h.textContent = tr('Almacenamiento GM');
    gmStorageEl.append(h);
    const info = document.createElement('div');
    info.className = 'muted small';
    const data = draft && draft.id && gmValues[draft.id] ? gmValues[draft.id] : {};
    const origins = Object.keys(data);
    if (!origins.length) {
      info.textContent = tr('Sin datos GM sincronizados todavía. Se actualizan solos cuando el script se ejecuta en una página; también se incluyen en Exportar/WebDAV. Para editar o borrar una clave hace falta tener abierta una pestaña del sitio del script.');
      gmStorageEl.append(info);
      return;
    }
    info.textContent =
      'Instantánea sincronizada al ejecutarse el script. Los valores se editan en JSON ("texto", 42, true, {"a":1}). Al guardar o borrar se escribe en una pestaña abierta del sitio; recarga la página para que el script lo lea.';
    gmStorageEl.append(info);
    for (const origin of origins) {
      const vals = data[origin] && typeof data[origin] === 'object' ? data[origin] : {};
      const keys = Object.keys(vals);
      const det = document.createElement('details');
      det.className = 'gm-origin';
      det.open = true;
      const sum = document.createElement('summary');
      sum.textContent = origin + ' · ' + (keys.length === 1 ? trFmt('{0} clave', keys.length) : trFmt('{0} claves', keys.length));
      det.append(sum);
      for (const k of keys) {
        const row = document.createElement('div');
        row.className = 'gm-row gm-row-edit';
        const kk = document.createElement('div');
        kk.className = 'gm-key';
        kk.textContent = k;
        kk.title = k;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'gm-input';
        input.spellcheck = false;
        input.setAttribute('data-gm-key', k);
        let txt = '';
        try {
          txt = JSON.stringify(vals[k]);
        } catch (_) {
          txt = String(vals[k]);
        }
        if (txt === undefined) txt = String(vals[k]);
        input.value = txt;
        input.title = txt;
        const btns = document.createElement('div');
        btns.className = 'gm-edit-actions';
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'btn btn-sm gm-save-btn';
        saveBtn.textContent = tr('Guardar');
        saveBtn.addEventListener('click', async () => {
          const parsed = parseGmInput(input.value);
          if (!parsed.ok) {
            toast(trFmt('Valor JSON no válido para «{0}»', k), 'error');
            input.focus();
            return;
          }
          saveBtn.disabled = true;
          await gmWrite(origin, k, parsed.value, false);
        });
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn btn-ghost btn-sm gm-del-btn';
        delBtn.textContent = tr('Borrar');
        delBtn.title = trFmt('Borrar la clave «{0}» del almacenamiento GM', k);
        delBtn.addEventListener('click', async () => {
          if (!window.confirm(trFmt('¿Borrar la clave GM «{0}» en {1}?', k, origin))) return;
          delBtn.disabled = true;
          await gmWrite(origin, k, undefined, true);
        });
        btns.append(saveBtn, delBtn);
        row.append(kk, input, btns);
        det.append(row);
      }
      // Fila para añadir una clave nueva en este origen
      const add = document.createElement('div');
      add.className = 'gm-row gm-row-edit gm-row-add';
      const addKey = document.createElement('input');
      addKey.type = 'text';
      addKey.className = 'gm-input gm-add-key';
      addKey.placeholder = tr('nueva clave');
      addKey.spellcheck = false;
      const addVal = document.createElement('input');
      addVal.type = 'text';
      addVal.className = 'gm-input gm-add-val';
      addVal.placeholder = tr('valor JSON, p. ej. "hola" o {"a":1}');
      addVal.spellcheck = false;
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn btn-sm gm-add-btn';
      addBtn.textContent = tr('Añadir');
      addBtn.addEventListener('click', async () => {
        const key = String(addKey.value || '').trim();
        if (!key) {
          toast('Escribe el nombre de la clave', 'error');
          addKey.focus();
          return;
        }
        const parsed = parseGmInput(addVal.value);
        if (!parsed.ok) {
          toast('Valor JSON no válido', 'error');
          addVal.focus();
          return;
        }
        addBtn.disabled = true;
        await gmWrite(origin, key, parsed.value, false);
      });
      add.append(addKey, addVal, addBtn);
      det.append(add);
      gmStorageEl.append(det);
    }
  }

  function renderTagsAndGm() {
    if (tagsInput) {
      const summary = draft && draft.id ? scripts.find((x) => x.id === draft.id) : null;
      tagsInput.value = summary && Array.isArray(summary.tags) ? summary.tags.join(', ') : '';
      tagsInput.disabled = !(draft && draft.id);
      if (tagsSaveBtn) tagsSaveBtn.disabled = !(draft && draft.id);
    }
    renderGmStorage();
  }

  function renderEditor() {
    if (!draft) return;
    const lang = resolvedLanguage();
    langSelect.value = draft.language || 'auto';
    worldSelect.value = draft.worldMode || 'auto';
    enabledCheck.checked = draft.enabled !== false;
    runAtSelect.value = draft.runAtOverride || 'auto';
    runAtSelect.disabled = !draft.id;
    checkUpdatesCheck.checked = draft.checkUpdates !== false;
    checkUpdatesCheck.disabled = !draft.id;
    const isManaged = !!draft.managed;
    saveBtn.disabled = isManaged;
    saveBtn.title = isManaged ? tr('Script gestionado por política: no se puede editar') : tr('Guardar (Ctrl+S)');
    enabledCheck.disabled = isManaged;
    worldSelect.disabled = isManaged || lang === 'css' || lang === 'scss';
    runAtSelect.disabled = isManaged || !draft.id;
    checkUpdatesCheck.disabled = isManaged || !draft.id;
    deleteBtn.disabled = !draft.id || isManaged || (managed.active && managed.disableScriptDelete);
    deleteBtn.title = isManaged ? tr('Script gestionado por política: no se puede eliminar') : '';
    if (emSaveBtn) emSaveBtn.disabled = isManaged;
    if (emInfoEl) emInfoEl.textContent = 'CodeMirror · ' + langText(lang);
    const metaNow = parseDraftMeta() || {};
    editorNameEl.textContent = draft.name || metaNow.name || (draft.id ? tr('Script') : tr('Nuevo script'));
    if (editorAuthorEl) editorAuthorEl.textContent = (draft.author || metaNow.author) ? 'by ' + (draft.author || metaNow.author) : '';
    renderEditorTab();
    worldSelect.disabled = isManaged || lang === 'css' || lang === 'scss';
    setEditorValue(draft.source || '', lang);
    updateMetaPreview();
    renderScriptInfo();
    renderTagsAndGm();
    renderMetaTable();
    setActiveDetailTab(activeDTab);
  }

  function newDraft(source, language, fileName, sourceUrl) {
    selectedId = null;
    draft = {
      id: null,
      name: '',
      version: '',
      author: '',
      source: source || JS_TEMPLATE,
      language: language || 'javascript',
      worldMode: 'auto',
      runAtOverride: 'auto',
      checkUpdates: true,
      enabled: true,
      sourceUrl: sourceUrl || '',
      fileName: fileName || ''
    };
    dirty = true;
    detailOpen = true;
    activeDTab = 'editor';
    setStatus('');
    showMessages('', []);
    showView('installed');
    renderList();
    renderEditor();
    if (cm) cm.focus();
  }

  async function selectScript(id) {
    const res = await send({ type: 'SD_GET_SCRIPT', id });
    if (!res || !res.ok || !res.script) {
      toast(trFmt('No se pudo abrir el script: {0}', (res && res.error) || 'desconocido'), 'error');
      await refreshState();
      return;
    }
    const s = res.script;
    selectedId = s.id;
    draft = {
      id: s.id,
      name: s.name || '',
      version: s.version || '',
      author: s.author || '',
      source: s.source || '',
      language: s.languageMode || 'auto',
      worldMode: s.worldMode || 'auto',
      runAtOverride: s.runAtOverride || 'auto',
      checkUpdates: s.checkUpdates !== false,
      enabled: !!s.enabled,
      kind: s.kind || 'script',
      managed: !!s.managed,
      sourceUrl: s.sourceUrl || '',
      fileName: s.fileName || ''
    };
    dirty = false;
    detailOpen = true;
    activeDTab = 'editor';
    setStatus('Guardado');
    const notes = [];
    if (s.warnings && s.warnings.length) notes.push(...s.warnings.map((w) => '⚠ ' + w));
    if (runtimeErrors[s.id]) notes.push('✖ Error al registrar: ' + runtimeErrors[s.id]);
    if (notes.length) showMessages('warn', notes);
    else showMessages('', []);
    showView('installed');
    renderList();
    renderEditor();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showEmptyEditor() {
    selectedId = null;
    draft = null;
    dirty = false;
    detailOpen = false;
    renderList();
    renderLayout();
  }

  function closeEditor() {
    if (dirty && !window.confirm(tr('Hay cambios sin guardar. ¿Descartarlos y cerrar el editor?'))) return;
    showEmptyEditor();
  }

  function currentName() {
    const meta = parseDraftMeta();
    return (meta && meta.name) || (draft && draft.id) || 'script';
  }

  let savingDraft = false;

  // «Eliminar espacios en blanco al final de las líneas modificadas»: limpia las líneas tocadas antes de guardar.
  function trimTrailingWhitespaceForSave() {
    const ed = prefs.editor;
    if (!ed || !ed.trimWs || !draft) return;
    if (cm && ed.enabled) {
      if (!touchedLines.size) return;
      const doc = cm.getDoc();
      const lines = Array.from(touchedLines).sort((a, b) => b - a);
      touchedLines.clear();
      const ops = [];
      for (const ln of lines) {
        if (ln < 0 || ln >= doc.lineCount()) continue;
        const text = doc.getLine(ln);
        const trimmed = text.replace(/[ \t]+$/, '');
        if (trimmed.length !== text.length) ops.push({ line: ln, from: trimmed.length, to: text.length });
      }
      if (!ops.length) return;
      syncingCm = true;
      for (const op of ops) doc.replaceRange('', { line: op.line, ch: op.from }, { line: op.line, ch: op.to }, '+trim');
      syncingCm = false;
      const val = cm.getValue();
      sourceEditor.value = val;
      draft.source = val;
      return;
    }
    const val = String(sourceEditor.value || '');
    const trimmed = val.split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n');
    if (trimmed !== val) {
      sourceEditor.value = trimmed;
      draft.source = trimmed;
    }
  }

  async function saveDraft() {
    if (!draft || savingDraft) return;
    if (draft.managed) {
      toast('Script gestionado por política: no se puede editar', 'error');
      return;
    }
    if (prefs.editor && !prefs.editor.noConfirm && dirty) {
      if (!window.confirm(trFmt('¿Guardar los cambios de «{0}»?', currentName()))) return;
    }
    savingDraft = true;
    trimTrailingWhitespaceForSave();
    const syn = checkSyntax();
    if (!syn.ok) {
      savingDraft = false;
      setStatus('Error de sintaxis JS', true);
      showMessages('error', [trFmt('Error de sintaxis JavaScript{0}. Corrige el código antes de guardar.', syn.message)]);
      return;
    }
    saveBtn.disabled = true;
    setStatus('Guardando…');
    const payload = {
      source: draft.source,
      language: draft.language || 'auto',
      worldMode: draft.worldMode || 'auto',
      enabled: draft.enabled !== false,
      fileName: draft.fileName || '',
      sourceUrl: draft.sourceUrl || undefined
    };
    if (draft.id) payload.id = draft.id;
    const res = await send({ type: 'SD_SAVE_SCRIPT', payload });
    savingDraft = false;
    saveBtn.disabled = false;
    if (!res || !res.ok) {
      setStatus('No se guardó', true);
      showMessages('error', (res && res.errors) || [(res && res.error) || 'Error desconocido']);
      return;
    }
    if (res.apiAvailable === false) {
      apiAvailable = false;
      renderBanner();
    }
    dirty = false;
    await refreshState();
    await selectScript(res.id);
    const notes = [];
    const lang = res.script.language;
    const transpiled = lang === 'typescript' || lang === 'scss';
    notes.push(transpiled ? trFmt('Guardado y compilado con el núcleo Blood ({0})', langText(lang)) : tr('Guardado'));
    if (res.apiAvailable === false) notes.push(tr('⚠ El script está guardado, pero falta activar «Permitir secuencias de comandos del usuario» para que se ejecute.'));
    for (const w of res.warnings || []) notes.push('⚠ ' + w);
    if (res.registrationError) {
      notes.push(trFmt('✖ Error al registrar: {0}', res.registrationError));
      showMessages('warn', notes);
      setStatus('Guardado con avisos', false);
    } else {
      showMessages('ok', notes);
      setStatus('Guardado');
    }
    toast(trFmt('Guardado «{0}» v{1}', res.script.name, res.script.version), 'ok');
  }

  async function deleteDraft() {
    if (!draft || !draft.id) return;
    await deleteScriptById(draft.id);
  }

  function exportDraft() {
    if (!draft) return;
    const lang = resolvedLanguage();
    const base = slugName(currentName());
    let fileName = draft.fileName;
    if (!fileName || !/\.[a-z0-9]+$/i.test(fileName)) {
      const isStyle = lang === 'css' || lang === 'scss';
      fileName = base + (isStyle ? (lang === 'scss' ? '.scss' : '.css') : extFor(lang));
    }
    downloadText(fileName, draft.source || '', 'text/plain;charset=utf-8');
    setStatus(trFmt('Exportado como {0}', fileName));
  }

  // ---------------------------------------------------------------------------
  // Importar archivos / instalar desde URL
  // ---------------------------------------------------------------------------
  function templateHeader(name, isStyle) {
    const lines = ['// ==UserScript==', '// @name         ' + (name || 'Mi script'), '// @namespace    local', '// @version      1.0.0', '// @description  ', '// @match        https://example.com/*'];
    if (!isStyle) {
      lines.push('// @grant        none');
      lines.push('// @run-at       document-start');
    }
    lines.push('// ==/UserScript==');
    lines.push('');
    lines.push('');
    return lines.join('\n');
  }

  function openAsDraft(fileName, text, sourceUrl) {
    const lang = detectLangFromName(fileName);
    const resolved = lang === 'auto' ? 'javascript' : lang;
    const isStyle = resolved === 'css' || resolved === 'scss';
    const baseName = String(fileName || 'script').replace(/\.(user\.)?(js|ts|mts|cts|mjs|scss|sass|css|txt)$/i, '');
    newDraft(templateHeader(baseName, isStyle) + text, resolved, fileName || '', sourceUrl || '');
  }

  async function handleImportFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const saved = [];
    const problems = [];
    for (const file of files) {
      let text = '';
      try {
        text = await file.text();
      } catch (e) {
        problems.push(file.name + ': no se pudo leer (' + ((e && e.message) || e) + ')');
        continue;
      }
      const hasHeader = /==UserScript==/.test(text) && /==\/UserScript==/.test(text);
      if (!hasHeader) {
        openAsDraft(file.name, text, '');
        showMessages('warn', [trFmt('«{0}» no trae cabecera ==UserScript==; abrí una plantilla con @match de ejemplo. Ajusta los @match y pulsa Guardar.', file.name)]);
        return;
      }
      const res = await send({ type: 'SD_SAVE_SCRIPT', payload: { source: text, language: detectLangFromName(file.name), fileName: file.name, enabled: true, deferSync: true } });
      if (res && res.ok) {
        saved.push(res);
        if (res.warnings && res.warnings.length) problems.push(...res.warnings.map((w) => file.name + ': ' + w));
        if (res.registrationError) problems.push(file.name + ': error al registrar: ' + res.registrationError);
      } else {
        const errs = (res && res.errors) || [(res && res.error) || 'error'];
        problems.push(file.name + ': ' + errs.join(' '));
      }
    }
    // Los scripts importados se registran todos de una vez (una sola re-sincronización en lugar de una por archivo).
    if (saved.length) {
      const syncRes = await send({ type: 'SD_SYNC' });
      if (syncRes && syncRes.errors) {
        for (const r of saved) {
          if (syncRes.errors[r.id]) problems.push(((r.script && r.script.name) || r.id) + ': error al registrar: ' + syncRes.errors[r.id]);
        }
      }
    }
    await refreshState();
    if (saved.length) {
      await selectScript(saved[saved.length - 1].id);
      const lines = [saved.length === 1 ? trFmt('Instalado {0} script.', saved.length) : trFmt('Instalados {0} scripts.', saved.length)];
      for (const p of problems) lines.push('⚠ ' + p);
      showMessages(problems.length ? 'warn' : 'ok', lines);
      toast(saved.length === 1 ? trFmt('Importado {0} script', saved.length) : trFmt('Importados {0} scripts', saved.length), 'ok');
    } else if (problems.length) {
      showMessages('error', problems);
      toast(problems[0], 'error');
    }
  }

  async function installFromUrl() {
    const url = String(urlInputEl.value || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      toast('URL no válida: usa una dirección http:// o https://', 'error');
      return;
    }
    urlInstallBtn.disabled = true;
    showMessages('', []);
    const fetched = await send({ type: 'SD_FETCH_TEXT', url });
    urlInstallBtn.disabled = false;
    if (!fetched || !fetched.ok) {
      toast(trFmt('No se pudo descargar: {0}', (fetched && fetched.error) || 'error'), 'error');
      showMessages('error', [trFmt('No se pudo descargar: {0}', (fetched && fetched.error) || 'error')]);
      return;
    }
    const text = fetched.text || '';
    let fileName = 'script.user.js';
    try {
      const clean = url.split('?')[0].split('#')[0];
      const last = clean.split('/').pop();
      if (last) fileName = decodeURIComponent(last);
    } catch (_) {
      /* noop */
    }
    const hasHeader = /==UserScript==/.test(text) && /==\/UserScript==/.test(text);
    if (!hasHeader) {
      openAsDraft(fileName, text, url);
      urlBoxEl.hidden = true;
      showMessages('warn', ['El archivo descargado no trae cabecera ==UserScript==; abrí una plantilla con @match de ejemplo. Ajusta los @match y pulsa Guardar.']);
      return;
    }
    const res = await send({ type: 'SD_SAVE_SCRIPT', payload: { source: text, language: detectLangFromName(fileName), fileName, sourceUrl: url, enabled: true } });
    if (!res || !res.ok) {
      showMessages('error', (res && res.errors) || [(res && res.error) || 'No se pudo instalar.']);
      toast('No se pudo instalar', 'error');
      return;
    }
    urlBoxEl.hidden = true;
    urlInputEl.value = '';
    await refreshState();
    await selectScript(res.id);
    const lines = ['Instalado desde URL.'];
    if (res.apiAvailable === false) lines.push('⚠ El script está guardado, pero falta activar «Permitir secuencias de comandos del usuario» para que se ejecute.');
    for (const w of res.warnings || []) lines.push('⚠ ' + w);
    if (res.registrationError) lines.push('✖ Error al registrar: ' + res.registrationError);
    showMessages(res.apiAvailable === false || res.registrationError ? 'warn' : 'ok', lines);
    toast(trFmt('Instalado «{0}»', res.script.name), 'ok');
  }

  // ---------------------------------------------------------------------------
  // Ajustes globales
  // ---------------------------------------------------------------------------
  function renderManagedBanner() {
    if (!managedBannerEl) return;
    managedBannerEl.textContent = '';
    if (!managed || !managed.active) {
      managedBannerEl.hidden = true;
      return;
    }
    managedBannerEl.hidden = false;
    const h = document.createElement('h3');
    h.textContent = tr('Política gestionada activa');
    const p = document.createElement('p');
    p.className = 'muted small';
    p.textContent = tr('Bloodmonkey está configurado por tu administrador (chrome.storage.managed). Los ajustes y scripts forzados quedan bloqueados en el Studio.');
    managedBannerEl.append(h, p);
    const ul = document.createElement('ul');
    const items = [];
    const lockedKeys = Object.keys(managed.settings || {});
    if (lockedKeys.length) items.push(trFmt('Ajustes forzados: {0}', lockedKeys.join(', ')));
    if (managed.forceScripts) items.push(trFmt('Scripts forzados: {0}', managed.forceScripts));
    if (managed.blockedHosts && managed.blockedHosts.length) items.push(trFmt('Dominios bloqueados (sin userscripts): {0}', managed.blockedHosts.join(', ')));
    if (managed.disableScriptEditing) items.push(tr('Edición de scripts deshabilitada'));
    if (managed.disableScriptDelete) items.push(tr('Eliminación de scripts deshabilitada'));
    if (managed.errors && managed.errors.length) items.push(trFmt('Avisos: {0}', managed.errors.join(' · ')));
    for (const text of items) {
      const li = document.createElement('li');
      li.className = 'small';
      li.textContent = text;
      ul.append(li);
    }
    managedBannerEl.append(ul);
  }

  function applyManagedSettingLocks() {
    const locked = managed && managed.active && managed.settings ? managed.settings : {};
    const map = [
      ['autoReload', sfAutoReload],
      ['urlDetection', sfUrlDetection],
      ['checkUpdatesOnStart', sfCheckOnStart],
      ['updateIntervalHours', sfInterval],
      ['trashMode', sfTrashMode]
    ];
    for (const [key, el] of map) {
      if (!el) continue;
      const isLocked = Object.prototype.hasOwnProperty.call(locked, key);
      el.disabled = isLocked;
      el.title = isLocked ? tr('Forzado por la política gestionada') : '';
    }
  }

  function renderSystemTags() {
    if (tagsDatalist) {
      tagsDatalist.textContent = '';
      for (const tg of systemTagsDraft) {
        const o = document.createElement('option');
        o.value = tg;
        tagsDatalist.append(o);
      }
    }
    if (!systemTagsBox) return;
    systemTagsBox.textContent = '';
    if (!systemTagsDraft.length) {
      const span = document.createElement('span');
      span.className = 'muted small';
      span.textContent = tr('Sin etiquetas del sistema (añade alguna abajo)');
      systemTagsBox.append(span);
      return;
    }
    systemTagsDraft.forEach((tg, i) => {
      const chip = document.createElement('span');
      chip.className = 'sys-tag t' + (i % 7);
      chip.append(document.createTextNode(tg));
      const x = document.createElement('button');
      x.type = 'button';
      x.title = trFmt('Quitar etiqueta «{0}»', tg);
      x.setAttribute('aria-label', trFmt('Quitar etiqueta {0}', tg));
      x.textContent = '×';
      x.addEventListener('click', () => {
        systemTagsDraft.splice(i, 1);
        systemTagsDirty = true;
        renderSystemTags();
      });
      chip.append(x);
      systemTagsBox.append(chip);
    });
  }

  // CSS Personalizado (Configuración > Apariencia): reglas del usuario aplicadas a la interfaz del gestor.
  function applyUserCss(css) {
    const text = String(css || '');
    let el = document.getElementById('sd-user-css');
    if (!text) {
      if (el) el.remove();
      return;
    }
    if (!el) {
      el = document.createElement('style');
      el.id = 'sd-user-css';
      document.head.append(el);
    }
    el.textContent = text;
  }

  function renderSettingsView() {
    if (!settingsForm) return;
    renderManagedBanner();
    sfAutoReload.checked = settings.autoReload !== false;
    sfUrlDetection.checked = settings.urlDetection !== false;
    sfCheckOnStart.checked = settings.checkUpdatesOnStart !== false;
    sfInterval.value = String(settings.updateIntervalHours || 12);
    if (sfIntervalSelect) {
      const iv = String(settings.updateIntervalHours || 12);
      if (!Array.from(sfIntervalSelect.options).some((o) => o.value === iv)) {
        const opt = document.createElement('option');
        opt.value = iv;
        opt.textContent = trFmt('Cada {0} horas', iv);
        sfIntervalSelect.append(opt);
      }
      sfIntervalSelect.value = iv;
    }
    sfTrashMode.value = settings.trashMode === 'permanent' ? 'permanent' : 'trash';
    if (sfUserSearch) sfUserSearch.value = ['off', 'click', 'action_menu', 'badge'].indexOf(settings.userSearch) !== -1 ? settings.userSearch : 'click';
    if (prefFavicon) prefFavicon.value = ['google', 'duckduckgo', 'native'].indexOf(settings.faviconService) !== -1 ? settings.faviconService : 'native';
    if (sfUpdateDisabled) sfUpdateDisabled.checked = !!settings.updateDisabled;
    if (sfExternalsInterval) sfExternalsInterval.value = String(Number(settings.externalsInterval) === 1 || Number(settings.externalsInterval) >= 60000 ? Number(settings.externalsInterval) : 0);
    if (sfHideDisabled) sfHideDisabled.checked = !!settings.hideDisabledInPopup;
    if (sfPopupColumns) sfPopupColumns.value = String([1, 2, 3].indexOf(Number(settings.popupColumns)) !== -1 ? Number(settings.popupColumns) : 1);
    if (sfUserscriptOrder) sfUserscriptOrder.value = ['auto', 'position', 'name', 'enabled'].indexOf(settings.userscriptOrder) !== -1 ? settings.userscriptOrder : 'auto';
    if (sfBadgeMode) sfBadgeMode.value = ['off', 'active', 'alltime', 'running', 'running_unique'].indexOf(settings.badgeMode) !== -1 ? settings.badgeMode : 'alltime';
    if (sfBadgeColor && document.activeElement !== sfBadgeColor) sfBadgeColor.value = /^#[0-9a-fA-F]{6}$/.test(String(settings.badgeColor || '')) ? settings.badgeColor : '#ee3131';
    if (sfBlacklist && document.activeElement !== sfBlacklist) sfBlacklist.value = settings.blacklist || '';
    if (prefUpdateNotify) prefUpdateNotify.value = ['off', 'notification', 'changelog'].indexOf(settings.updateNotification) !== -1 ? settings.updateNotification : 'changelog';
    if (prefUserCss && document.activeElement !== prefUserCss) prefUserCss.value = settings.userCss || '';
    if (sfCtxEnabled) sfCtxEnabled.checked = settings.contextMenuEnabled !== false;
    if (sfCtxScripts) sfCtxScripts.checked = settings.contextMenuScripts !== false;
    if (sfCtxCommands) sfCtxCommands.checked = settings.contextMenuCommands !== false;
    if (sfSilentUpdate) sfSilentUpdate.checked = settings.silentScriptUpdate !== false;
    if (sfSlowNotify) sfSlowNotify.checked = settings.slowScriptNotify !== false;
    if (sfSlowMs && document.activeElement !== sfSlowMs) sfSlowMs.value = String(Math.min(60000, Math.max(100, Number(settings.slowScriptMs) || 1000)));
    if (sfHideAfter) sfHideAfter.value = String([0, 15000, 30000, 60000, 300000, 3600000].indexOf(Number(settings.updateHideAfter)) !== -1 ? Number(settings.updateHideAfter) : 60000);
    // Seguridad (estilo Tampermonkey 5.5.1)
    if (sfPageFilter) sfPageFilter.value = ['off', 'black', 'white', 'black+white'].indexOf(settings.pageFilterMode) !== -1 ? settings.pageFilterMode : 'black';
    if (sfPageWhitelist && document.activeElement !== sfPageWhitelist) sfPageWhitelist.value = settings.pageWhitelist || '';
    if (sfPageBlacklist && document.activeElement !== sfPageBlacklist) sfPageBlacklist.value = settings.pageBlacklist || '';
    if (sfConnectMode) sfConnectMode.value = ['off', 'casual', 'ask', 'strict', 'paranoid'].indexOf(settings.connectMode) !== -1 ? settings.connectMode : 'ask';
    if (sfFileAccess) sfFileAccess.value = ['all', 'externals', 'off'].indexOf(settings.fileAccess) !== -1 ? settings.fileAccess : 'externals';
    if (sfCookieAccess) sfCookieAccess.value = ['all', '!httponly', 'off'].indexOf(settings.cookieAccess) !== -1 ? settings.cookieAccess : 'all';
    if (sfSriMode) sfSriMode.value = ['ignore', 'supported', 'given', 'enforce'].indexOf(settings.sriMode) !== -1 ? settings.sriMode : 'supported';
    if (sfIncludeMode) sfIncludeMode.value = ['off', 'match', 'unsafe', 'default'].indexOf(settings.includeMode) !== -1 ? settings.includeMode : 'default';
    if (sfBlacklistSource) sfBlacklistSource.value = settings.blacklistSource === 'off' ? 'off' : 'only_manual';
    if (sfRequireBlacklist && document.activeElement !== sfRequireBlacklist) sfRequireBlacklist.value = settings.requireBlacklist || '';
    if (sfSandboxMode) sfSandboxMode.value = ['default', 'raw+', 'raw', 'dom'].indexOf(settings.sandboxMode) !== -1 ? settings.sandboxMode : 'default';
    // Descargas (estilo Tampermonkey)
    if (sfDownloadMode) sfDownloadMode.value = ['default', 'off', 'native', 'chrome'].indexOf(settings.downloadsMode) !== -1 ? settings.downloadsMode : 'default';
    if (sfDownloadWhitelist && document.activeElement !== sfDownloadWhitelist) sfDownloadWhitelist.value = settings.downloadWhitelist || '';
    renderSystemTags();
    prefTheme.value = prefs.theme;
    prefFontSize.value = String(parseInt(prefs.fontSize, 10) || 13);
    renderEditorOptions();
    applyEditorPrefs();
    if (prefTemplate && document.activeElement !== prefTemplate) prefTemplate.value = settings.newScriptTemplate || '';
    if (webdavUrlInput && document.activeElement !== webdavUrlInput) webdavUrlInput.value = settings.webdavUrl || '';
    if (webdavUserInput && document.activeElement !== webdavUserInput) webdavUserInput.value = settings.webdavUser || '';
    if (webdavPassInput && document.activeElement !== webdavPassInput) webdavPassInput.value = settings.webdavPass || '';
    if (webdavAutoSyncCheck) webdavAutoSyncCheck.checked = !!settings.webdavAutoSync;
    if (webdavStatusEl) webdavStatusEl.textContent = settings.webdavUrl ? tr('Configurado') : tr('Sin configurar');
    if (mcpCodeInput && document.activeElement !== mcpCodeInput) mcpCodeInput.value = settings.mcpCode || '';
    if (mcpStatusEl) {
      mcpStatusEl.textContent = mcp.connected ? trFmt('Conectado (puerto {0})', mcp.port) : tr('Desconectado') + (mcp.lastError ? ' · ' + mcp.lastError : '');
    }
    applyManagedSettingLocks();
    applyConfigMode();
  }

  async function saveGlobalSettings() {
    saveSettingsBtn.disabled = true;
    const res = await send({
      type: 'SD_SAVE_SETTINGS',
      settings: Object.assign(
        {
          autoReload: sfAutoReload.checked,
          urlDetection: sfUrlDetection.checked,
          checkUpdatesOnStart: sfCheckOnStart.checked,
          updateDisabled: sfUpdateDisabled ? sfUpdateDisabled.checked : false,
          updateIntervalHours: Number(sfInterval.value) || 12,
          trashMode: sfTrashMode.value,
          updateNotification: prefUpdateNotify ? prefUpdateNotify.value : 'changelog',
          updateHideAfter: sfHideAfter ? Number(sfHideAfter.value) || 0 : 60000,
          silentScriptUpdate: sfSilentUpdate ? sfSilentUpdate.checked : true,
      slowScriptNotify: sfSlowNotify ? sfSlowNotify.checked : true,
      slowScriptMs: sfSlowMs ? Number(sfSlowMs.value) || 1000 : 1000,
          contextMenuEnabled: sfCtxEnabled ? sfCtxEnabled.checked : true,
          contextMenuScripts: sfCtxScripts ? sfCtxScripts.checked : true,
          contextMenuCommands: sfCtxCommands ? sfCtxCommands.checked : true,
          pageFilterMode: sfPageFilter ? sfPageFilter.value : 'black',
          pageWhitelist: sfPageWhitelist ? sfPageWhitelist.value : '',
          pageBlacklist: sfPageBlacklist ? sfPageBlacklist.value : '',
          connectMode: sfConnectMode ? sfConnectMode.value : 'ask',
          fileAccess: sfFileAccess ? sfFileAccess.value : 'externals',
          cookieAccess: sfCookieAccess ? sfCookieAccess.value : 'all',
          sriMode: sfSriMode ? sfSriMode.value : 'supported',
          includeMode: sfIncludeMode ? sfIncludeMode.value : 'default',
          sandboxMode: sfSandboxMode ? sfSandboxMode.value : 'default'
        },
        sfBlacklist ? { blacklist: sfBlacklist.value } : {},
        prefUserCss ? { userCss: prefUserCss.value } : {}
      )
    });
    saveSettingsBtn.disabled = false;
    if (res && res.ok) {
      await refreshState();
      toast('Ajustes guardados', 'ok');
    } else {
      toast(trFmt('No se pudieron guardar: {0}', (res && res.error) || 'error'), 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Carga de estado
  // ---------------------------------------------------------------------------
  async function refreshState() {
    const state = await send({ type: 'SD_GET_STATE' });
    if (!state || !state.ok) {
      if (coreBadgeEl) coreBadgeEl.textContent = 'SW: ' + ((state && state.error) || tr('sin respuesta'));
      return state;
    }
    scripts = Array.isArray(state.scripts) ? state.scripts.slice() : [];
    prompts = Array.isArray(state.prompts) ? state.prompts.slice() : [];
    updates = Array.isArray(state.updates) ? state.updates.slice() : [];
    trash = Array.isArray(state.trash) ? state.trash.slice() : [];
    settings = state.settings && typeof state.settings === 'object' ? state.settings : {};
    // Mantener el idioma del SW (notificaciones/menú) sincronizado con el idioma efectivo del gestor.
    if (settings.uiLang !== currentLang()) {
      settings.uiLang = currentLang();
      send({ type: 'SD_SAVE_SETTINGS', settings: { uiLang: currentLang() } }).catch(() => {});
    }
    applyUserCss(settings.userCss);
    stats = state.stats && typeof state.stats === 'object' ? state.stats : {};
    connectGrants = state.connectGrants && typeof state.connectGrants === 'object' ? state.connectGrants : {};
    gmValues = state.gmValues && typeof state.gmValues === 'object' ? state.gmValues : {};
    mcp = state.mcp && typeof state.mcp === 'object' ? state.mcp : { connected: false, port: 0, lastError: '', configured: false };
    managed = state.managed && typeof state.managed === 'object'
      ? Object.assign({ active: false, settings: {}, forceScripts: 0, blockedHosts: [], disableScriptEditing: false, disableScriptDelete: false, errors: [] }, state.managed)
      : { active: false, settings: {}, forceScripts: 0, blockedHosts: [], disableScriptEditing: false, disableScriptDelete: false, errors: [] };
    apiAvailable = state.apiAvailable !== false;
    runtimeErrors = (state.runtime && state.runtime.errors) || {};
    const serverTags = Array.isArray(settings.systemTags) ? settings.systemTags.slice() : [];
    if (!systemTagsDirty || JSON.stringify(serverTags) !== JSON.stringify(systemTagsServer)) {
      systemTagsDraft = serverTags.slice();
      systemTagsDirty = false;
    }
    systemTagsServer = serverTags;
    if (pausedBarEl) pausedBarEl.hidden = settings.globalEnabled !== false;
    renderSystemTags();
    renderHeader(state);
    renderBanner();
    renderConnectPrompts();
    renderUpdatesBar();
    siteCache.clear();
    renderFilterTags();
    renderList();
    renderEditorTab();
    renderTrash();
    if (activeView === 'settings') renderSettingsView();
    if (activeView === 'about') renderAbout();
    if (selectedId && !scripts.some((s) => s.id === selectedId)) {
      showEmptyEditor();
    } else if (draft) {
      renderScriptInfo();
      renderTagsAndGm();
      if (activeDTab === 'settings') renderMetaTable();
    }
    if (!detailOpen) renderLayout();
    return state;
  }

  // ---------------------------------------------------------------------------
  // Eventos
  // ---------------------------------------------------------------------------
  for (const b of navBtns) b.addEventListener('click', () => showView(b.dataset.view));

  themeToggleBtn.addEventListener('click', () => applyTheme(effectiveTheme() === 'light' ? 'dark' : 'light'));

  reloadExtBtn.addEventListener('click', () => {
    if (window.confirm(tr('Se recargará Bloodmonkey para aplicar los cambios. ¿Continuar?'))) chrome.runtime.reload();
  });

  const openExtensionsPage = async () => {
    try {
      await chrome.tabs.create({ url: extPageUrl() });
    } catch (_) {
      /* noop */
    }
  };
  openExtensionsBtn.addEventListener('click', openExtensionsPage);
  if (openExtensions2Btn) openExtensions2Btn.addEventListener('click', openExtensionsPage);

  copyInstructionsBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(instructionsText());
      copyInstructionsBtn.textContent = tr('Copiado ✓');
      setTimeout(() => (copyInstructionsBtn.textContent = tr('Copiar instrucciones')), 1600);
    } catch (_) {
      /* noop */
    }
  });

  retryApiBtn.addEventListener('click', async () => {
    await refreshState();
    if (apiAvailable) {
      await send({ type: 'SD_SYNC' });
      await refreshState();
    }
  });

  searchInput.addEventListener('input', renderList);
  sortSelect.addEventListener('change', () => {
    sortDir = 1;
    renderList();
  });
  function sortByHeader(key) {
    if (sortSelect.value === key) sortDir = -sortDir;
    else {
      sortSelect.value = key;
      sortDir = 1;
    }
    renderList();
  }
  for (const [el, key] of [[thEnabledEl, 'enabled'], [thNameEl, 'name'], [thVerEl, 'version'], [thSizeEl, 'size'], [thSitesEl, 'sites'], [thUpdatedEl, 'updated']]) {
    if (el) el.addEventListener('click', () => sortByHeader(key));
  }
  if (selectAllEl) {
    selectAllEl.addEventListener('change', () => {
      const visible = filteredScripts();
      if (selectAllEl.checked) visible.forEach((s) => selectedIds.add(s.id));
      else selectedIds.clear();
      renderList();
    });
  }
  if (bulkApplyBtn) bulkApplyBtn.addEventListener('click', applyBulkAction);
  if (filterToggleBtn) {
    filterToggleBtn.addEventListener('click', () => {
      const bar = document.getElementById('filterBar');
      if (bar) bar.hidden = !bar.hidden;
      searchInput.focus();
      searchInput.select();
    });
  }
  filterSelect.addEventListener('change', renderList);
  if (filterTagSelect) filterTagSelect.addEventListener('change', renderList);
  if (searchInput) {
    searchInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && searchInput.value) {
        ev.preventDefault();
        searchInput.value = '';
        renderList();
      }
    });
  }
  // Atajo rápido (mejora sobre Tampermonkey): Ctrl+K / Ctrl+P abre el filtro y enfoca la búsqueda.
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && (ev.key === 'k' || ev.key === 'K' || ev.key === 'p' || ev.key === 'P')) {
      const ae = document.activeElement;
      if (ae && ae.closest && ae.closest('.CodeMirror')) return;
      if (detailOpen) return; // mientras se edita, Ctrl+K no cambia de vista
      ev.preventDefault();
      if (activeView !== 'installed') showView('installed');
      const bar = document.getElementById('filterBar');
      if (bar) bar.hidden = false;
      searchInput.focus();
      searchInput.select();
    }
  });

  newScriptTopBtn.addEventListener('click', () => newDraft(defaultTemplate(), 'javascript'));
  const topImport = () => {
    importFilesInput.value = '';
    importFilesInput.click();
  };
  importTopBtn.addEventListener('click', topImport);

  if (backToListBtn) backToListBtn.addEventListener('click', closeEditor);
  if (editorTabEl) {
    editorTabEl.addEventListener('click', () => {
      if (activeView !== 'installed') showView('installed');
    });
  }
  if (editorTabClose) {
    editorTabClose.addEventListener('click', (ev) => {
      ev.stopPropagation();
      closeEditor();
    });
  }

  for (const b of dTabs) b.addEventListener('click', () => setActiveDetailTab(b.dataset.dtab));

  findBtn.addEventListener('click', () => {
    if (cm) {
      cm.focus();
      cm.execCommand('find');
    }
  });
  // Menú desplegable del editor (Archivo / Editar / Búsqueda / Líneas) como Tampermonkey
  const editorMenubarEl = document.querySelector('.editor-menubar');
  function closeEditorMenus() {
    if (!editorMenubarEl) return;
    editorMenubarEl.querySelectorAll('.em-menu.open').forEach((m) => m.classList.remove('open'));
    editorMenubarEl.querySelectorAll('.em-top[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }
  function runEditorCommand(cmd) {
    if (!cmd) return;
    if (cmd === 'save') {
      if (draft && !draft.managed) saveDraft();
      return;
    }
    if (cmd === 'revert') {
      if (draft && draft.id) selectScript(draft.id);
      else showEmptyEditor();
      return;
    }
    if (cmd === 'delete') {
      if (deleteBtn && !deleteBtn.disabled) deleteBtn.click();
      return;
    }
    if (cmd === 'close') {
      closeEditor();
      return;
    }
    if (cmd === 'export') {
      exportDraft();
      return;
    }
    if (!cm) return;
    try {
      cm.focus();
      if (cmd === 'selectLine') {
        const c = cm.getCursor();
        const line = cm.getLine(c.line) || '';
        cm.setSelection({ line: c.line, ch: 0 }, { line: c.line, ch: line.length });
        return;
      }
      if (cmd === 'jumpToLine') {
        cm.openDialog('<span>Ir a línea:</span> <input type="text" class="jumpToLine" style="width: 5em" />', (v) => {
          const n = parseInt(v, 10);
          if (n > 0) {
            const line = Math.min(cm.lineCount() - 1, n - 1);
            cm.setCursor({ line, ch: 0 });
            cm.scrollIntoView({ line, ch: 0 }, 80);
          }
        }, { bottom: true });
        return;
      }
      cm.execCommand(cmd);
    } catch (_) {
      /* comando no disponible */
    }
  }
  if (editorMenubarEl) {
    editorMenubarEl.addEventListener('click', (ev) => {
      const top = ev.target.closest('.em-top');
      if (top) {
        const menu = top.closest('.em-menu');
        const wasOpen = menu && menu.classList.contains('open');
        closeEditorMenus();
        if (menu && !wasOpen) {
          menu.classList.add('open');
          top.setAttribute('aria-expanded', 'true');
        }
        ev.stopPropagation();
        return;
      }
      const entry = ev.target.closest('.em-entry');
      if (entry) {
        ev.stopPropagation();
        closeEditorMenus();
        runEditorCommand(entry.dataset.cmd);
      }
    });
    editorMenubarEl.addEventListener('mouseover', (ev) => {
      if (!editorMenubarEl.querySelector('.em-menu.open')) return;
      const top = ev.target.closest('.em-top');
      if (!top) return;
      const menu = top.closest('.em-menu');
      if (menu && !menu.classList.contains('open')) {
        closeEditorMenus();
        menu.classList.add('open');
        top.setAttribute('aria-expanded', 'true');
      }
    });
    document.addEventListener('click', (ev) => {
      if (!ev.target.closest('.editor-menubar')) closeEditorMenus();
    });
  }

  // textarea oculta sincronizada con CodeMirror (compatibilidad y accesibilidad)
  sourceEditor.addEventListener('input', () => {
    if (!draft) return;
    const v = sourceEditor.value;
    if (cm && cm.getValue() !== v) {
      syncingCm = true;
      cm.setValue(v);
      syncingCm = false;
    }
    draft.source = v;
    dirty = true;
    if (saveStatusEl && saveStatusEl.textContent !== 'Cambios sin guardar') setStatus('Cambios sin guardar', false);
    updateMetaPreview();
  });

  langSelect.addEventListener('change', () => {
    if (!draft) return;
    draft.language = langSelect.value;
    dirty = true;
    if (draft.language === 'typescript' && draft.source === JS_TEMPLATE) draft.source = TS_TEMPLATE;
    else if (draft.language === 'scss' && draft.source === JS_TEMPLATE) draft.source = SCSS_TEMPLATE;
    else if (draft.language === 'javascript' && (draft.source === TS_TEMPLATE || draft.source === SCSS_TEMPLATE)) draft.source = JS_TEMPLATE;
    const lang = resolvedLanguage();
    worldSelect.disabled = lang === 'css' || lang === 'scss';
    setEditorValue(draft.source, lang);
    updateMetaPreview();
  });

  worldSelect.addEventListener('change', () => {
    if (!draft) return;
    draft.worldMode = worldSelect.value;
    dirty = true;
    updateMetaPreview();
  });

  runAtSelect.addEventListener('change', async () => {
    if (!draft || !draft.id) return;
    draft.runAtOverride = runAtSelect.value;
    await send({ type: 'SD_UPDATE_SCRIPT_SETTINGS', id: draft.id, patch: { runAtOverride: runAtSelect.value } });
    setStatus('@run-at guardado · recarga la página para aplicarlo', false);
    await refreshState();
  });

  checkUpdatesCheck.addEventListener('change', async () => {
    if (!draft || !draft.id) return;
    draft.checkUpdates = checkUpdatesCheck.checked;
    await send({ type: 'SD_UPDATE_SCRIPT_SETTINGS', id: draft.id, patch: { checkUpdates: checkUpdatesCheck.checked } });
    setStatus('Ajuste de actualizaciones guardado', false);
    await refreshState();
  });

  enabledCheck.addEventListener('change', async () => {
    if (!draft) return;
    const want = enabledCheck.checked;
    draft.enabled = want;
    if (!draft.id) {
      updateMetaPreview();
      return;
    }
    const res = await send({ type: 'SD_TOGGLE', id: draft.id, enabled: want });
    if (!res || !res.ok) {
      draft.enabled = !want;
      enabledCheck.checked = !want;
      setStatus('No se pudo cambiar el estado', true);
      return;
    }
    if (res.apiAvailable === false) {
      apiAvailable = false;
      renderBanner();
    }
    setStatus(want ? 'Activado · recarga la página para aplicarlo' : 'Desactivado · recarga la página para aplicarlo', false);
    if (res.registrationError) showMessages('warn', [trFmt('✖ Error al registrar: {0}', res.registrationError)]);
    await refreshState();
  });

  saveBtn.addEventListener('click', saveDraft);
  exportBtn.addEventListener('click', exportDraft);
  deleteBtn.addEventListener('click', deleteDraft);

  newScriptBtn.addEventListener('click', () => newDraft(defaultTemplate(), 'javascript'));
  importFilesBtn.addEventListener('click', topImport);
  importFilesInput.addEventListener('change', () => handleImportFiles(importFilesInput.files));

  installFromUrlBtn.addEventListener('click', () => {
    urlBoxEl.hidden = false;
    urlInputEl.focus();
  });
  urlCancelBtn.addEventListener('click', () => {
    urlBoxEl.hidden = true;
    urlInputEl.value = '';
  });
  urlInstallBtn.addEventListener('click', installFromUrl);
  urlInputEl.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      installFromUrl();
    }
  });

  checkUpdatesBtn.addEventListener('click', async () => {
    checkUpdatesBtn.disabled = true;
    const old = checkUpdatesBtn.textContent;
    checkUpdatesBtn.textContent = tr('Buscando…');
    const res = await send({ type: 'SD_CHECK_UPDATES', manual: true });
    checkUpdatesBtn.disabled = false;
    checkUpdatesBtn.textContent = old;
    await refreshState();
    if (res && res.ok) {
      const n = res.updates ? res.updates.length : 0;
      toast(trFmt('Revisados {0} scripts: {1} actualización(es) disponible(s)', res.checked, n) + (res.failed ? trFmt(' · {0} con error', res.failed) : ''), n ? 'ok' : '');
    } else {
      toast(trFmt('No se pudieron buscar actualizaciones: {0}', (res && res.error) || 'error'), 'error');
    }
  });

  exportAllBtn.addEventListener('click', async () => {
    const res = await send({ type: 'SD_EXPORT_ALL' });
    if (!res || !res.ok) {
      toast(trFmt('No se pudo exportar: {0}', (res && res.error) || 'error'), 'error');
      return;
    }
    const data = res.data || {};
    // Opciones de «Utilidades > General» (como Tampermonkey): qué incluir en el respaldo
    if (utilIncStorage && !utilIncStorage.checked) delete data.gmValues;
    if (utilIncSettings && !utilIncSettings.checked) delete data.settings;
    if (utilIncExternals && !utilIncExternals.checked) {
      for (const sc of data.scripts || []) {
        delete sc.requiresCode;
        delete sc.resData;
      }
    }
    downloadText('scriptdeck-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data, null, 2), 'application/json');
    toast(trFmt('Respaldo exportado ({0} scripts)', (data.scripts || []).length), 'ok');
  });

  importAllBtn.addEventListener('click', () => {
    importAllInput.value = '';
    importAllInput.click();
  });

  importAllInput.addEventListener('change', async () => {
    const file = importAllInput.files && importAllInput.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await send({ type: 'SD_IMPORT_ALL', data: parsed });
      await refreshState();
      if (res && res.ok) toast(trFmt('Respaldo importado: {0} script(s)', res.imported), 'ok');
      else toast(trFmt('No se pudo importar: {0}', (res && res.error) || 'error'), 'error');
    } catch (e) {
      toast(trFmt('El archivo no es un JSON válido: {0}', String((e && e.message) || e)), 'error');
    }
  });

  saveSettingsBtn.addEventListener('click', saveGlobalSettings);
  if (saveUpdateBtn) saveUpdateBtn.addEventListener('click', saveGlobalSettings);
  if (saveUserSearchBtn) {
    saveUserSearchBtn.addEventListener('click', async () => {
      const val = sfUserSearch && ['off', 'click', 'action_menu', 'badge'].indexOf(sfUserSearch.value) !== -1 ? sfUserSearch.value : 'click';
      saveUserSearchBtn.disabled = true;
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { userSearch: val } });
      saveUserSearchBtn.disabled = false;
      await refreshState();
      toast(res && res.ok ? 'Búsqueda de Userscript guardada' : 'No se pudo guardar la búsqueda de Userscript', res && res.ok ? 'ok' : 'error');
    });
  }

  tagsSaveBtn.addEventListener('click', async () => {
    if (!draft || !draft.id) return;
    let tags = String(tagsInput.value || '')
      .split(',')
      .map((t) => t.trim().replace(/^#/, ''))
      .filter(Boolean);
    try {
      if (coreOn && Core && Core.available && Core.available() && typeof Core.normalizeTags === 'function') {
        tags = Core.normalizeTags(String(tagsInput.value || ''));
      }
    } catch (_) {
      /* respaldo JS */
    }
    const res = await send({ type: 'SD_UPDATE_SCRIPT_SETTINGS', id: draft.id, patch: { tags } });
    await refreshState();
    if (res && res.ok) {
      toast('Etiquetas guardadas', 'ok');
      renderMetaTable();
    } else {
      toast('No se pudieron guardar las etiquetas', 'error');
    }
  });

  saveTemplateBtn.addEventListener('click', async () => {
    saveTemplateBtn.disabled = true;
    const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { newScriptTemplate: String(prefTemplate.value || '') } });
    saveTemplateBtn.disabled = false;
    await refreshState();
    toast(res && res.ok ? 'Plantilla guardada' : 'No se pudo guardar la plantilla', res && res.ok ? 'ok' : 'error');
  });

  mcpConnectBtn.addEventListener('click', async () => {
    const code = String(mcpCodeInput.value || '').trim();
    if (!code) {
      toast('Pega el código de conexión que te da la herramienta scriptdeck_get_connection_code', 'error');
      return;
    }
    mcpConnectBtn.disabled = true;
    const res = await send({ type: 'SD_MCP_CONNECT', code });
    mcpConnectBtn.disabled = false;
    if (!res || !res.ok) {
      toast('MCP: ' + ((res && res.error) || 'no se pudo conectar'), 'error');
      await refreshState();
      return;
    }
    await sleep(500);
    await refreshState();
    toast(mcp.connected ? trFmt('MCP conectado en el puerto {0}', mcp.port) : tr('Conectando con el servidor MCP…'), mcp.connected ? 'ok' : '');
  });

  mcpDisconnectBtn.addEventListener('click', async () => {
    await send({ type: 'SD_MCP_DISCONNECT' });
    await refreshState();
    toast('MCP desconectado', 'ok');
  });

  async function saveWebdavSettings() {
    await send({
      type: 'SD_SAVE_SETTINGS',
      settings: {
        webdavUrl: String(webdavUrlInput.value || '').trim(),
        webdavUser: String(webdavUserInput.value || ''),
        webdavPass: String(webdavPassInput.value || ''),
        webdavAutoSync: !!(webdavAutoSyncCheck && webdavAutoSyncCheck.checked)
      }
    });
  }

  webdavUploadBtn.addEventListener('click', async () => {
    await saveWebdavSettings();
    webdavUploadBtn.disabled = true;
    const res = await send({ type: 'SD_WEBDAV_UPLOAD' });
    webdavUploadBtn.disabled = false;
    await refreshState();
    if (res && res.ok) {
      toast(trFmt('Subido a WebDAV: {0} scripts', res.scripts), 'ok');
      if (webdavStatusEl) webdavStatusEl.textContent = trFmt('Subido ({0} scripts)', res.scripts);
    } else {
      toast(trFmt('WebDAV: {0}', (res && res.error) || tr('no se pudo subir')), 'error');
      if (webdavStatusEl) webdavStatusEl.textContent = trFmt('Error: {0}', (res && res.error) || '');
    }
  });

  webdavDownloadBtn.addEventListener('click', async () => {
    await saveWebdavSettings();
    webdavDownloadBtn.disabled = true;
    const res = await send({ type: 'SD_WEBDAV_DOWNLOAD' });
    webdavDownloadBtn.disabled = false;
    await refreshState();
    if (res && res.ok) {
      toast(trFmt('WebDAV: {0} nuevos, {1} actualizados, {2} sin cambios', res.imported, res.updated, res.skipped), 'ok');
      if (webdavStatusEl) webdavStatusEl.textContent = trFmt('Descargado: {0} nuevos, {1} actualizados', res.imported, res.updated);
    } else {
      toast(trFmt('WebDAV: {0}', (res && res.error) || tr('no se pudo descargar')), 'error');
      if (webdavStatusEl) webdavStatusEl.textContent = trFmt('Error: {0}', (res && res.error) || '');
    }
  });

  if (restartExtBtn) {
    restartExtBtn.addEventListener('click', () => {
      if (window.confirm(tr('Se recargará Bloodmonkey para aplicar los cambios. ¿Continuar?'))) chrome.runtime.reload();
    });
  }
  if (factoryResetBtn) {
    factoryResetBtn.addEventListener('click', async () => {
      if (!window.confirm(tr('¿Restablecer Bloodmonkey a los valores de fábrica? Se borrarán todos los scripts, ajustes y datos.'))) return;
      factoryResetBtn.disabled = true;
      const res = await send({ type: 'SD_FACTORY_RESET' });
      if (res && res.ok) {
        try {
          ['sd-editor', 'sd-theme', 'sd-font', 'sd-config-mode', 'sd-lang', 'sd-tam-disabled'].forEach((k) => localStorage.removeItem(k));
        } catch (_) {
          /* noop */
        }
        toast(tr('Bloodmonkey restablecido de fábrica'), 'ok');
        setTimeout(() => location.reload(), 400);
        return;
      }
      factoryResetBtn.disabled = false;
      toast(trFmt('No se pudo restablecer de fábrica: {0}', (res && res.error) || tr('error')), 'error');
    });
  }

  if (resumeScriptsBtn) {
    resumeScriptsBtn.addEventListener('click', async () => {
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { globalEnabled: true } });
      await refreshState();
      toast(res && res.ok ? 'Scripts reanudados' : 'No se pudieron reanudar los scripts', res && res.ok ? 'ok' : 'error');
    });
  }
  if (saveSecurityBtn) saveSecurityBtn.addEventListener('click', saveGlobalSettings);
  if (addSystemTag) {
    addSystemTag.addEventListener('click', () => {
      const tg = String((newSystemTag && newSystemTag.value) || '').trim().replace(/^#/, '');
      if (!tg) {
        toast('Escribe una etiqueta', 'error');
        if (newSystemTag) newSystemTag.focus();
        return;
      }
      if (systemTagsDraft.indexOf(tg) === -1) {
        systemTagsDraft.push(tg);
        systemTagsDirty = true;
      }
      if (newSystemTag) newSystemTag.value = '';
      renderSystemTags();
    });
  }
  if (saveTagsSettingsBtn) {
    saveTagsSettingsBtn.addEventListener('click', async () => {
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { systemTags: systemTagsDraft.slice() } });
      if (res && res.ok) systemTagsDirty = false;
      await refreshState();
      toast(res && res.ok ? 'Etiquetas guardadas' : 'No se pudieron guardar las etiquetas', res && res.ok ? 'ok' : 'error');
    });
  }
  if (newSystemTag) {
    newSystemTag.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        if (addSystemTag) addSystemTag.click();
      }
    });
  }
  prefTheme.addEventListener('change', () => applyTheme(prefTheme.value));
  if (prefConfigMode) {
    prefConfigMode.addEventListener('change', () => {
      prefs.configMode = prefConfigMode.value === 'novato' || prefConfigMode.value === 'principiante' ? prefConfigMode.value : 'avanzado';
      try {
        localStorage.setItem('sd-config-mode', prefs.configMode);
      } catch (_) {
        /* noop */
      }
      applyConfigMode();
    });
  }
  if (prefLang) {
    prefLang.addEventListener('change', () => {
      prefs.lang = ['en', 'es', 'pt', 'fr', 'de', 'auto'].indexOf(prefLang.value) !== -1 ? prefLang.value : 'es';
      try {
        localStorage.setItem('sd-lang', prefs.lang);
      } catch (_) {
        /* noop */
      }
      applyI18n();
      // El service worker traduce notificaciones/menú con settings.uiLang: mantenerlo sincronizado.
      send({ type: 'SD_SAVE_SETTINGS', settings: { uiLang: currentLang() } }).catch(() => {});
      refreshState().then(() => {
        if (draft) renderEditor();
      });
    });
  }
  if (saveBlacklistBtn) {
    saveBlacklistBtn.addEventListener('click', async () => {
      saveBlacklistBtn.disabled = true;
      const res = await send({
        type: 'SD_SAVE_SETTINGS',
        settings: {
          blacklistSource: sfBlacklistSource ? sfBlacklistSource.value : 'only_manual',
          requireBlacklist: sfRequireBlacklist ? sfRequireBlacklist.value : ''
        }
      });
      saveBlacklistBtn.disabled = false;
      await refreshState();
      if (res && res.ok && sfRequireBlacklist && document.activeElement !== sfRequireBlacklist) {
        sfRequireBlacklist.value = res.settings ? String(res.settings.requireBlacklist || '') : '';
      }
      toast(res && res.ok ? 'Lista negra guardada' : 'No se pudo guardar la Lista negra', res && res.ok ? 'ok' : 'error');
    });
  }
  if (saveDownloadsBtn) {
    saveDownloadsBtn.addEventListener('click', async () => {
      saveDownloadsBtn.disabled = true;
      const res = await send({
        type: 'SD_SAVE_SETTINGS',
        settings: {
          downloadsMode: sfDownloadMode ? sfDownloadMode.value : 'default',
          downloadWhitelist: sfDownloadWhitelist ? sfDownloadWhitelist.value : ''
        }
      });
      saveDownloadsBtn.disabled = false;
      await refreshState();
      if (res && res.ok && sfDownloadWhitelist && document.activeElement !== sfDownloadWhitelist) {
        sfDownloadWhitelist.value = res.settings ? String(res.settings.downloadWhitelist || '') : '';
      }
      toast(res && res.ok ? 'Descargas guardadas' : 'No se pudieron guardar las Descargas', res && res.ok ? 'ok' : 'error');
    });
  }
  prefFontSize.addEventListener('change', () => savePref('fontSize', prefFontSize.value));
  if (prefUpdateNotify) {
    prefUpdateNotify.addEventListener('change', async () => {
      const v = ['off', 'notification', 'changelog'].indexOf(prefUpdateNotify.value) !== -1 ? prefUpdateNotify.value : 'changelog';
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { updateNotification: v } });
      await refreshState();
      toast(res && res.ok ? 'Notificación de actualización guardada' : 'No se pudo guardar la notificación de actualización', res && res.ok ? 'ok' : 'error');
    });
  }
  if (prefUserCss) {
    prefUserCss.addEventListener('change', async () => {
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { userCss: prefUserCss.value } });
      await refreshState();
      const cleaned = res && res.ok && res.settings ? String(res.settings.userCss || '') : prefUserCss.value;
      if (prefUserCss.value !== cleaned && document.activeElement !== prefUserCss) prefUserCss.value = cleaned;
      applyUserCss(cleaned);
      toast(res && res.ok ? 'CSS Personalizado guardado' : 'No se pudo guardar el CSS Personalizado', res && res.ok ? 'ok' : 'error');
    });
  }
  for (const pair of [[sfCtxEnabled, 'contextMenuEnabled'], [sfCtxScripts, 'contextMenuScripts'], [sfCtxCommands, 'contextMenuCommands']]) {
    const el = pair[0];
    const key = pair[1];
    if (!el) continue;
    el.addEventListener('change', async () => {
      const patch = {};
      patch[key] = !!el.checked;
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: patch });
      await refreshState();
      toast(res && res.ok ? 'Menú contextual guardado' : 'No se pudo guardar el Menú contextual', res && res.ok ? 'ok' : 'error');
    });
  }
  // Sección Editor: cada cambio se normaliza en Blood (OP_EDITOR_PREFS) y se aplica al momento.
  renderEditorOptions();
  const edSelects = [
    [edTheme, 'theme'], [edZoom, 'zoom'], [edKeymap, 'keymap'], [edIndentWidth, 'indentWidth'], [edTabSize, 'tabSize'],
    [edIndentWith, 'indentWith'], [edTabMode, 'tabMode'], [edHighlightSel, 'highlightSelection']
  ];
  for (const pair of edSelects) {
    const el = pair[0], key = pair[1];
    if (el) el.addEventListener('change', () => saveEditorPref(key, el.value));
  }
  const edChecks = [
    [edEnabled, 'enabled'], [edWrap, 'wrap'], [edReindent, 'reindent'], [edSaveOnBlur, 'saveOnBlur'], [edNoConfirm, 'noConfirm'],
    [edHighlightWs, 'highlightWs'], [edTrimWs, 'trimWs'], [edSyntaxCheck, 'syntaxCheck'], [edAutocomplete, 'autocomplete']
  ];
  for (const pair of edChecks) {
    const el = pair[0], key = pair[1];
    if (!el) continue;
    el.addEventListener('change', () => {
      // Al alternar editor mejorado/básico, conservar el texto editado en el otro editor.
      if (key === 'enabled' && cm && sourceEditor) {
        if (el.checked && cm.getValue() !== sourceEditor.value) {
          syncingCm = true;
          cm.setValue(sourceEditor.value);
          syncingCm = false;
        } else if (!el.checked && cm.getValue() !== sourceEditor.value) {
          sourceEditor.value = cm.getValue();
        }
      }
      saveEditorPref(key, el.checked);
    });
  }
  if (edMaxSyntax) edMaxSyntax.addEventListener('change', () => saveEditorPref('maxSyntaxSize', edMaxSyntax.value));
  if (edLinterConfig) edLinterConfig.addEventListener('change', () => saveEditorPref('linterConfig', edLinterConfig.value));
  if (edSaveBtn) {
    edSaveBtn.addEventListener('click', () => {
      saveAllEditorPrefs();
      toast('Preferencias del editor guardadas', 'ok');
    });
  }
  if (prefFavicon) {
    prefFavicon.addEventListener('change', async () => {
      const v = ['google', 'duckduckgo', 'native'].indexOf(prefFavicon.value) !== -1 ? prefFavicon.value : 'native';
      await send({ type: 'SD_SAVE_SETTINGS', settings: { faviconService: v } });
      await refreshState();
      toast('Servicio de Favicon guardado', 'ok');
    });
  }
  if (saveExternalsBtn) {
    saveExternalsBtn.addEventListener('click', async () => {
      const iv = Number(sfExternalsInterval && sfExternalsInterval.value) || 0;
      saveExternalsBtn.disabled = true;
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { externalsInterval: iv } });
      saveExternalsBtn.disabled = false;
      await refreshState();
      toast(res && res.ok ? 'Intervalo de Actualización guardado' : 'No se pudo guardar el intervalo', res && res.ok ? 'ok' : 'error');
    });
  }
  if (saveActionMenuBtn) {
    saveActionMenuBtn.addEventListener('click', async () => {
      const cols = Number(sfPopupColumns && sfPopupColumns.value);
      const color = String((sfBadgeColor && sfBadgeColor.value) || '').trim();
      const patch = {
        hideDisabledInPopup: !!(sfHideDisabled && sfHideDisabled.checked),
        popupColumns: [1, 2, 3].indexOf(cols) !== -1 ? cols : 1,
        userscriptOrder: sfUserscriptOrder && ['auto', 'position', 'name', 'enabled'].indexOf(sfUserscriptOrder.value) !== -1 ? sfUserscriptOrder.value : 'auto',
        badgeMode: sfBadgeMode && ['off', 'active', 'alltime', 'running', 'running_unique'].indexOf(sfBadgeMode.value) !== -1 ? sfBadgeMode.value : 'alltime',
        badgeColor: /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#ee3131'
      };
      saveActionMenuBtn.disabled = true;
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: patch });
      saveActionMenuBtn.disabled = false;
      await refreshState();
      toast(res && res.ok ? 'Menú de Acciones guardado' : 'No se pudo guardar el Menú de Acciones', res && res.ok ? 'ok' : 'error');
    });
  }

  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && draft) {
      ev.preventDefault();
      saveDraft();
    }
  });

  // Cualquier cambio en chrome.storage.local (scripts, papelera, ajustes, stats, gmValues,
  // política gestionada...) refresca el Studio; con un pequeño debounce para agrupar
  // escrituras encadenadas (p. ej. al borrar: scripts + papelera) y no refrescar a medias.
  let storageRefreshTimer = null;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (storageRefreshTimer) clearTimeout(storageRefreshTimer);
    storageRefreshTimer = setTimeout(() => {
      storageRefreshTimer = null;
      refreshState();
    }, 90);
  });

  // ---------------------------------------------------------------------------
  // Utilidades extra: bot de servicio (Tam), exportación ZIP y botones de Nube
  // ---------------------------------------------------------------------------
  const TAM_TIPS = [
    '¿Quieres saber cómo permitir que Bloodmonkey acceda a las URI de archivos locales?',
    '¿Necesitas ayuda para sincronizar todos tus scripts instalados con otro navegador?',
    '¿Te gustaría saber cómo exportar e importar tus scripts?',
    '¿Necesitas ayuda para encontrar la salida de la consola de Bloodmonkey?'
  ];

  function initTamBot() {
    if (!tamBotEl) return;
    let disabled = false;
    try {
      disabled = localStorage.getItem('sd-tam-disabled') === '1';
    } catch (_) {
      /* noop */
    }
    if (disabled) {
      tamBotEl.hidden = true;
      return;
    }
    if (tamTextEl) tamTextEl.textContent = TAM_TIPS[Math.floor(Math.random() * TAM_TIPS.length)];
    if (tamCloseBtn) {
      tamCloseBtn.addEventListener('click', () => {
        tamBotEl.hidden = true;
      });
    }
    if (tamDisableBtn) {
      tamDisableBtn.addEventListener('click', () => {
        try {
          localStorage.setItem('sd-tam-disabled', '1');
        } catch (_) {
          /* noop */
        }
        tamBotEl.hidden = true;
      });
    }
  }

  // ZIP sin compresión (método «store»): lo justo para empaquetar los userscripts como Tampermonkey.
  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const nameB = enc.encode(f.name);
      const data = enc.encode(String(f.text == null ? '' : f.text));
      const crc = crc32(data);
      const lh = new Uint8Array(30 + nameB.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameB.length, true);
      lh.set(nameB, 30);
      parts.push(lh, data);
      const ch = new Uint8Array(46 + nameB.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameB.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameB, 46);
      central.push(ch);
      offset += lh.length + data.length;
    }
    let cdSize = 0;
    for (const c of central) cdSize += c.length;
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [eocd]), { type: 'application/zip' });
  }

  function downloadBlob(fileName, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  if (utilZipBtn) {
    utilZipBtn.addEventListener('click', async () => {
      const res = await send({ type: 'SD_EXPORT_ALL' });
      if (!res || !res.ok) {
        toast(trFmt('No se pudo exportar: {0}', (res && res.error) || 'error'), 'error');
        return;
      }
      const files = [];
      const used = new Set();
      for (const sc of (res.data && res.data.scripts) || []) {
        const isStyle = sc.kind === 'style' || sc.language === 'css' || sc.language === 'scss';
        const ext = isStyle ? (sc.language === 'scss' ? '.scss' : '.css') : sc.language === 'typescript' ? '.ts' : '.user.js';
        let base = slugName(sc.name || 'script');
        let nm = base + ext;
        let n = 2;
        while (used.has(nm)) nm = base + '-' + n++ + ext;
        used.add(nm);
        files.push({ name: nm, text: sc.source || sc.code || '' });
      }
      if (!files.length) {
        toast('No hay scripts que exportar', 'error');
        return;
      }
      downloadBlob('bloodmonkey-scripts.zip', buildZipBlob(files));
      toast(trFmt('ZIP exportado ({0} scripts)', files.length), 'ok');
    });
  }

  if (utilCloudType) {
    utilCloudType.addEventListener('change', () => {
      if (utilCloudType.value !== 'webdav') {
        toast('Google Drive, Dropbox y OneDrive todavía no están disponibles: usa WebDAV en Configuración', 'error');
      }
    });
  }
  if (utilCloudExportBtn) {
    utilCloudExportBtn.addEventListener('click', async () => {
      if (utilCloudType && utilCloudType.value !== 'webdav') {
        toast('Ese proveedor todavía no está disponible: usa WebDAV', 'error');
        return;
      }
      if (!settings.webdavUrl) {
        showView('settings');
        toast('Configura primero la URL WebDAV en Configuración (modo Avanzado)', '');
        return;
      }
      webdavUploadBtn.click();
    });
  }
  if (utilBackupsBtn) {
    utilBackupsBtn.addEventListener('click', () => {
      showView('settings');
      if (webdavUrlInput && webdavUrlInput.offsetParent) {
        webdavUrlInput.scrollIntoView({ block: 'center' });
        webdavUrlInput.focus();
      } else {
        toast('Cambia el Modo de configuración a Avanzado para ver la sincronización WebDAV', '');
      }
    });
  }
  if (utilRevokeBtn) {
    utilRevokeBtn.addEventListener('click', async () => {
      const res = await send({ type: 'SD_SAVE_SETTINGS', settings: { webdavUser: '', webdavPass: '' } });
      await refreshState();
      toast(res && res.ok ? 'Token de acceso revocado (credenciales WebDAV borradas)' : 'No se pudo revocar el token', res && res.ok ? 'ok' : 'error');
    });
  }
  if (sfIntervalSelect) {
    sfIntervalSelect.addEventListener('change', () => {
      if (sfInterval) sfInterval.value = sfIntervalSelect.value;
    });
  }

  // ---------------------------------------------------------------------------
  // Arranque
  // ---------------------------------------------------------------------------
  (async () => {
    applyTheme(prefs.theme);
  try {
    if (window.matchMedia) {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (prefs.theme === 'auto') applyTheme('auto');
      });
    }
  } catch (_) {
    /* noop */
  }
    applyEditorPrefs();
    initCodeMirror();
    applyEditorPrefs();
    initTamBot();
    showView('installed');
    renderEmptyState();
    if (Core) {
      try {
        await Core.ready;
        coreOn = !!Core.available();
      } catch (_) {
        coreOn = false;
      }
    }
    // Renormalizar las preferencias del editor con el nucleo Blood ya cargado (OP_EDITOR_PREFS).
    prefs.editor = normalizeEditorPrefs(prefs.editor);
    applyI18n();
    await refreshState();
    applyI18n();
    applyConfigMode();
    try {
      const params = new URLSearchParams(location.search);
      const view = params.get('view');
      if (view && ['installed', 'settings', 'utilities', 'about'].indexOf(view) !== -1) showView(view);
      if (params.get('action') === 'new') newDraft(defaultTemplate(), 'javascript');
    } catch (_) {
      /* noop */
    }
  })();
})();
