(() => {
  'use strict';

  const Core = globalThis.ScriptDeckCore || null;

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

  console.log('[ScriptDeck] hola desde', document.title);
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

  // ---------------------------------------------------------------------------
  // Referencias del DOM
  // ---------------------------------------------------------------------------
  const el = (id) => document.getElementById(id);
  const subtitleEl = el('subtitle');
  const coreBadgeEl = el('coreBadge');
  const reloadExtBtn = el('reloadExt');
  const apiBannerEl = el('apiBanner');
  const openExtensionsBtn = el('openExtensions');
  const copyInstructionsBtn = el('copyInstructions');
  const retryApiBtn = el('retryApi');
  const countBadgeEl = el('countBadge');
  const newScriptBtn = el('newScript');
  const importFilesBtn = el('importFilesBtn');
  const importFilesInput = el('importFiles');
  const installFromUrlBtn = el('installFromUrl');
  const urlBoxEl = el('urlBox');
  const urlInputEl = el('urlInput');
  const urlInstallBtn = el('urlInstall');
  const urlCancelBtn = el('urlCancel');
  const scriptListEl = el('scriptList');
  const sidebarEmptyEl = el('sidebarEmpty');
  const editorEmptyEl = el('editorEmpty');
  const editorEl = el('editor');
  const editorNameEl = el('editorName');
  const scriptIdLabelEl = el('scriptIdLabel');
  const saveBtn = el('saveBtn');
  const exportBtn = el('exportBtn');
  const deleteBtn = el('deleteBtn');
  const langSelect = el('langSelect');
  const worldSelect = el('worldSelect');
  const enabledCheck = el('enabledCheck');
  const metaSummaryEl = el('metaSummary');
  const connectPromptsEl = el('connectPrompts');
  const updatesBarEl = el('updatesBar');
  const panelEl = el('panel');
  const runAtSelect = el('runAtSelect');
  const checkUpdatesCheck = el('checkUpdatesCheck');
  const scriptInfoEl = el('scriptInfo');
  const themeToggleBtn = el('themeToggle');
  const checkUpdatesBtn = el('checkUpdates');
  const openSettingsBtn = el('openSettings');
  const openTrashBtn = el('openTrash');
  const exportAllBtn = el('exportAll');
  const importAllBtn = el('importAllBtn');
  const importAllInput = el('importAll');
  const messagesEl = el('messages');
  const sourceEditor = el('sourceEditor');
  const saveStatusEl = el('saveStatus');
  const compileHintEl = el('compileHint');

  // ---------------------------------------------------------------------------
  // Estado
  // ---------------------------------------------------------------------------
  let coreOn = false;
  let apiAvailable = true;
  let scripts = [];
  let prompts = [];
  let updates = [];
  let trash = [];
  let settings = {};
  let stats = {};
  let connectGrants = {};
  let panelMode = '';
  let runtimeErrors = {};
  let selectedId = null;
  let draft = null; // { id, source, language, worldMode, enabled, sourceUrl, fileName }
  let dirty = false;

  function send(message) {
    return chrome.runtime.sendMessage(message).catch((e) => ({
      ok: false,
      error: String((e && e.message) || e)
    }));
  }

  function extPageUrl() {
    const id = chrome.runtime.id;
    const isBrave = /Brave/i.test(navigator.userAgent || '');
    return (isBrave ? 'brave' : 'chrome') + '://extensions/?id=' + id;
  }

  function instructionsText() {
    return (
      'ScriptDeck: abre ' + extPageUrl() + ' → Detalles → activa "Permitir secuencias de comandos del usuario" ' +
      '(en Chrome: "Allow User Scripts") y recarga la extensión.'
    );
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

  // ---------------------------------------------------------------------------
  // Cabecera / banner / estado global
  // ---------------------------------------------------------------------------
  function renderBanner() {
    apiBannerEl.hidden = !!apiAvailable;
  }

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
      text.textContent = '«' + p.scriptName + '» quiere acceder a ' + p.host;
      const url = document.createElement('span');
      url.className = 'cp-url';
      url.textContent = (p.pageUrl || '') + ' → ' + (p.url || '');
      text.append(url);
      const actions = document.createElement('div');
      actions.className = 'cp-actions';
      const mk = (label, decision) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-ghost';
        b.textContent = label;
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
    title.textContent = 'Actualizaciones disponibles (' + updates.length + ')';
    updatesBarEl.append(title);
    for (const u of updates) {
      const row = document.createElement('div');
      row.className = 'ub-row';
      const text = document.createElement('span');
      text.className = 'ub-text';
      text.textContent = u.name + ': v' + u.currentVersion + ' → v' + u.version + (u.localModified ? ' · modificado localmente (se sobrescribirá)' : '');
      const apply = document.createElement('button');
      apply.className = 'btn';
      apply.type = 'button';
      apply.textContent = 'Actualizar';
      apply.addEventListener('click', async () => {
        apply.disabled = true;
        setStatus('Actualizando…');
        const res = await send({ type: 'SD_APPLY_UPDATE', id: u.id });
        if (res && res.ok) {
          await refreshState();
          await selectScript(res.id);
          showMessages('ok', ['Actualizado a v' + res.script.version + '.']);
        } else {
          showMessages('error', (res && res.errors) || [(res && res.error) || 'No se pudo actualizar']);
          setStatus('Error al actualizar', true);
        }
      });
      const dismiss = document.createElement('button');
      dismiss.className = 'btn btn-ghost';
      dismiss.type = 'button';
      dismiss.textContent = 'Descartar';
      dismiss.addEventListener('click', async () => {
        await send({ type: 'SD_DISMISS_UPDATE', id: u.id });
        await refreshState();
      });
      row.append(text, apply, dismiss);
      updatesBarEl.append(row);
    }
  }

  function renderPanel() {
    panelEl.textContent = '';
    if (!panelMode) {
      panelEl.hidden = true;
      return;
    }
    panelEl.hidden = false;
    const head = document.createElement('div');
    head.className = 'panel-head';
    const h = document.createElement('strong');
    h.textContent = panelMode === 'settings' ? 'Ajustes' : 'Papelera (' + trash.length + ')';
    const close = document.createElement('button');
    close.className = 'btn btn-ghost';
    close.type = 'button';
    close.textContent = 'Cerrar';
    close.addEventListener('click', () => {
      panelMode = '';
      renderPanel();
    });
    head.append(h, close);
    panelEl.append(head);

    if (panelMode === 'settings') {
      const form = document.createElement('div');
      form.className = 'settings-form';
      const check = (label, key) => {
        const l = document.createElement('label');
        l.className = 'sf-check';
        const i = document.createElement('input');
        i.type = 'checkbox';
        i.checked = settings[key] !== false;
        i.dataset.key = key;
        const s = document.createElement('span');
        s.textContent = label;
        l.append(i, s);
        return l;
      };
      const intervalLabel = document.createElement('label');
      intervalLabel.className = 'sf-field';
      const il = document.createElement('span');
      il.textContent = 'Intervalo de actualización (horas)';
      const interval = document.createElement('input');
      interval.type = 'number';
      interval.min = '1';
      interval.max = '168';
      interval.value = String(settings.updateIntervalHours || 12);
      interval.id = 'sfInterval';
      intervalLabel.append(il, interval);
      const trashLabel = document.createElement('label');
      trashLabel.className = 'sf-field';
      const tl = document.createElement('span');
      tl.textContent = 'Al eliminar un script';
      const trashSel = document.createElement('select');
      trashSel.id = 'sfTrashMode';
      for (const [v, t] of [['trash', 'Papelera (se puede restaurar)'], ['permanent', 'Eliminar permanentemente']]) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = t;
        if ((settings.trashMode || 'trash') === v) o.selected = true;
        trashSel.append(o);
      }
      trashLabel.append(tl, trashSel);
      const save = document.createElement('button');
      save.className = 'btn';
      save.type = 'button';
      save.textContent = 'Guardar ajustes';
      save.addEventListener('click', async () => {
        const patch = {
          autoReload: form.querySelector('[data-key="autoReload"]').checked,
          urlDetection: form.querySelector('[data-key="urlDetection"]').checked,
          checkUpdatesOnStart: form.querySelector('[data-key="checkUpdatesOnStart"]').checked,
          updateIntervalHours: Number(interval.value) || 12,
          trashMode: trashSel.value
        };
        await send({ type: 'SD_SAVE_SETTINGS', settings: patch });
        await refreshState();
        showMessages('ok', ['Ajustes guardados.']);
      });
      form.append(
        check('Recargar pestañas automáticamente al activar/desactivar', 'autoReload'),
        check('Detectar URLs .user.js y abrir la página de instalación', 'urlDetection'),
        check('Buscar actualizaciones al iniciar el navegador', 'checkUpdatesOnStart'),
        intervalLabel,
        trashLabel,
        save
      );
      panelEl.append(form);
    } else if (panelMode === 'trash') {
      if (!trash.length) {
        const p = document.createElement('div');
        p.className = 'muted small';
        p.textContent = 'La papelera está vacía.';
        panelEl.append(p);
      } else {
        const list = document.createElement('div');
        list.className = 'trash-list';
        for (const t of trash) {
          const row = document.createElement('div');
          row.className = 'trash-row';
          const txt = document.createElement('span');
          txt.textContent = t.name + ' v' + (t.version || '') + ' · eliminado ' + new Date(t.deletedAt).toLocaleString('es');
          const restore = document.createElement('button');
          restore.className = 'btn';
          restore.type = 'button';
          restore.textContent = 'Restaurar';
          restore.addEventListener('click', async () => {
            const res = await send({ type: 'SD_RESTORE_TRASH', id: t.id });
            await refreshState();
            if (res && res.ok) {
              await selectScript(res.id);
              showMessages('ok', ['Script restaurado.']);
            }
          });
          const del = document.createElement('button');
          del.className = 'btn btn-danger';
          del.type = 'button';
          del.textContent = 'Eliminar';
          del.addEventListener('click', async () => {
            await send({ type: 'SD_DELETE_TRASH', id: t.id });
            await refreshState();
          });
          row.append(txt, restore, del);
          list.append(row);
        }
        panelEl.append(list);
      }
      if (trash.length) {
        const empty = document.createElement('button');
        empty.className = 'btn btn-danger';
        empty.type = 'button';
        empty.textContent = 'Vaciar papelera';
        empty.addEventListener('click', async () => {
          if (!window.confirm('¿Vaciar la papelera? No se puede deshacer.')) return;
          await send({ type: 'SD_EMPTY_TRASH' });
          await refreshState();
        });
        panelEl.append(empty);
      }
    }
  }

  function renderScriptInfo() {
    if (!draft || !draft.id) {
      scriptInfoEl.hidden = true;
      return;
    }
    const lines = [];
    const st = stats[draft.id];
    lines.push(st && st.runs ? 'Ejecuciones: ' + st.runs + ' · última: ' + new Date(st.lastRun).toLocaleString('es') : 'Ejecuciones: 0 (aún no se ha ejecutado)');
    const summary = scripts.find((x) => x.id === draft.id);
    if (summary && summary.localModified) lines.push('⚠ Modificado localmente: se sobrescribirá si aplicas una actualización.');
    if (draft.sourceUrl) lines.push('Origen: ' + draft.sourceUrl);
    const g = connectGrants[draft.id] || {};
    const hosts = Object.keys(g.hosts || {});
    scriptInfoEl.textContent = '';
    const text = document.createElement('div');
    text.textContent = lines.join(' · ');
    scriptInfoEl.append(text);
    if (g.all === true || hosts.length) {
      const row = document.createElement('div');
      row.className = 'grants-row';
      const label = document.createElement('span');
      label.textContent = 'Permisos @connect:';
      row.append(label);
      if (g.all === true) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'menu-command';
        b.textContent = 'todos los dominios ✕';
        b.title = 'Revocar permiso para todos los dominios';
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
        b.title = 'Revocar permiso';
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

  function renderHeader(state) {
    const coreVersion = (state && state.core && state.core.version) || '';
    const extVersion = (state && state.extensionVersion) || '';
    if (state && state.ok) {
      subtitleEl.textContent = 'Userscripts nativos · ScriptDeck ' + (extVersion || '') + (coreVersion ? ' · Blood ' + coreVersion : '');
      coreBadgeEl.textContent = state.core && state.core.available ? 'Blood ' + coreVersion : 'Blood no disponible';
    }
  }

  async function refreshState() {
    const state = await send({ type: 'SD_GET_STATE' });
    if (!state || !state.ok) {
      subtitleEl.textContent = 'No se pudo hablar con el service worker: ' + ((state && state.error) || 'sin respuesta');
      return state;
    }
    scripts = Array.isArray(state.scripts) ? state.scripts.slice() : [];
    prompts = Array.isArray(state.prompts) ? state.prompts.slice() : [];
    updates = Array.isArray(state.updates) ? state.updates.slice() : [];
    trash = Array.isArray(state.trash) ? state.trash.slice() : [];
    settings = state.settings && typeof state.settings === 'object' ? state.settings : {};
    stats = state.stats && typeof state.stats === 'object' ? state.stats : {};
    connectGrants = state.connectGrants && typeof state.connectGrants === 'object' ? state.connectGrants : {};
    apiAvailable = state.apiAvailable !== false;
    runtimeErrors = (state.runtime && state.runtime.errors) || {};
    renderHeader(state);
    renderBanner();
    renderConnectPrompts();
    renderUpdatesBar();
    renderPanel();
    openTrashBtn.textContent = 'Papelera' + (trash.length ? ' (' + trash.length + ')' : '');
    renderList();
    if (selectedId && !scripts.some((s) => s.id === selectedId)) {
      showEmptyEditor();
    }
    if (draft) renderScriptInfo();
    return state;
  }

  // ---------------------------------------------------------------------------
  // Lista lateral
  // ---------------------------------------------------------------------------
  function renderList() {
    scriptListEl.textContent = '';
    countBadgeEl.textContent = String(scripts.length);
    sidebarEmptyEl.hidden = scripts.length > 0;
    for (const s of scripts) {
      const li = document.createElement('li');
      li.className = 'script-item' + (s.enabled ? '' : ' is-off') + (s.id === selectedId ? ' active' : '');
      li.dataset.id = s.id;
      li.tabIndex = 0;
      li.setAttribute('role', 'button');

      const top = document.createElement('div');
      top.className = 'script-item-top';
      const dot = document.createElement('span');
      dot.className = 'dot';
      const name = document.createElement('span');
      name.className = 'script-item-name';
      name.textContent = s.name;
      top.append(dot, name);

      const meta = document.createElement('div');
      meta.className = 'script-item-meta';
      const parts = ['v' + (s.version || '0.0.0'), s.kind === 'style' ? 'estilo' : worldText(s.world), langText(s.language)];
      if (!s.enabled) parts.push('desactivado');
      if (runtimeErrors[s.id]) parts.push('⚠ error al registrar');
      meta.textContent = parts.join(' · ');

      li.append(top, meta);
      li.addEventListener('click', () => selectScript(s.id));
      li.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectScript(s.id);
        }
      });
      scriptListEl.append(li);
    }
  }

  // ---------------------------------------------------------------------------
  // Editor
  // ---------------------------------------------------------------------------
  function showEmptyEditor() {
    selectedId = null;
    draft = null;
    dirty = false;
    editorEl.hidden = true;
    editorEmptyEl.hidden = false;
    renderList();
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
      p.textContent = line;
      messagesEl.append(p);
    }
  }

  function setStatus(text, isError) {
    saveStatusEl.textContent = text || '';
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
    const source = draft ? draft.source : '';
    if (draft && draft.language && draft.language !== 'auto') {
      if (Core && Core.available()) return Core.languageFor('', draft.language);
      return draft.language;
    }
    if (Core && Core.available()) {
      const meta = parseDraftMeta();
      const lang = Core.languageFor(draft && draft.fileName ? draft.fileName : '', (meta && meta.language) || '');
      return lang === 'userscript' ? 'javascript' : lang;
    }
    return 'javascript';
  }

  function updateMetaPreview() {
    if (!draft) return;
    const source = String(draft.source || '');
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

    editorNameEl.textContent = (meta && meta.name) || (draft.id ? 'Script' : 'Nuevo script');
    scriptIdLabelEl.textContent = draft.id ? 'id: ' + draft.id : 'sin guardar';

    if (meta) {
      if (meta.ok) {
        chip('@name ' + meta.name, 'ok');
        if (meta.version) chip('v' + meta.version);
        const matches = [].concat(meta.matches || [], meta.includes || []).filter((p) => (Core ? Core.validPattern(p) : true));
        chip(matches.length + ' match' + (matches.length === 1 ? '' : 'es'), matches.length ? 'violet' : 'bad');
        if (!isStyle) {
          const world = draft.worldMode === 'main' ? 'MAIN' : draft.worldMode === 'isolated' ? 'Aislado' : meta.world === 'MAIN' ? 'Página (MAIN)' : 'Aislado';
          chip('mundo: ' + world);
          chip('@run-at ' + String(meta.runAt || 'document_start').replace(/_/g, '-'));
          if (meta.grants && meta.grants.length) chip(meta.grants.length + ' GM');
          if (meta.reqs && meta.reqs.length) chip('@require ×' + meta.reqs.length);
        } else {
          chip('estilo ' + langText(lang));
        }
        for (const w of meta.warnings || []) chip('⚠ ' + w, 'warn');
        for (const e of meta.errors || []) chip('✖ ' + e, 'bad');
      } else {
        for (const e of meta.errors || []) chip('✖ ' + e, 'bad');
        for (const w of meta.warnings || []) chip('⚠ ' + w, 'warn');
        if (!(meta.errors || []).length) chip('✖ Cabecera ==UserScript== incompleta', 'bad');
      }
    }

    if (dirty && draft.id) setStatus('Cambios sin guardar', false);
    updateCompileHint(lang, isStyle);
  }

  // Chequeo de sintaxis del JavaScript resultante con Acorn (vendor/acorn.js, sin eval).
  function checkSyntax() {
    if (!draft) return { ok: true };
    const lang = resolvedLanguage();
    if (lang === 'css' || lang === 'scss') return { ok: true };
    let code = String(draft.source || '');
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
      const syn = checkSyntax();
      base += syn.ok ? ' · sintaxis JS correcta (Acorn)' : ' · ✖ error de sintaxis JS' + syn.message;
    }
    compileHintEl.textContent = base;
  }

  function renderEditor() {
    if (!draft) return;
    editorEmptyEl.hidden = true;
    editorEl.hidden = false;
    editorNameEl.textContent = draft.id ? 'Script' : 'Nuevo script';
    scriptIdLabelEl.textContent = draft.id ? 'id: ' + draft.id : 'sin guardar';
    langSelect.value = draft.language || 'auto';
    worldSelect.value = draft.worldMode || 'auto';
    enabledCheck.checked = draft.enabled !== false;
    runAtSelect.value = draft.runAtOverride || 'auto';
    runAtSelect.disabled = !draft.id;
    checkUpdatesCheck.checked = draft.checkUpdates !== false;
    checkUpdatesCheck.disabled = !draft.id;
    sourceEditor.value = draft.source || '';
    deleteBtn.disabled = !draft.id;
    updateMetaPreview();
    const lang = resolvedLanguage();
    worldSelect.disabled = lang === 'css' || lang === 'scss';
    renderScriptInfo();
  }

  function newDraft(source, language, fileName, sourceUrl) {
    selectedId = null;
    draft = {
      id: null,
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
    setStatus('');
    showMessages('', []);
    renderList();
    renderEditor();
    sourceEditor.focus();
    sourceEditor.setSelectionRange(0, 0);
    sourceEditor.scrollTop = 0;
  }

  async function selectScript(id) {
    const res = await send({ type: 'SD_GET_SCRIPT', id });
    if (!res || !res.ok || !res.script) {
      showMessages('error', ['No se pudo abrir el script: ' + ((res && res.error) || 'desconocido')]);
      await refreshState();
      return;
    }
    const s = res.script;
    selectedId = s.id;
    draft = {
      id: s.id,
      source: s.source || '',
      language: s.languageMode || 'auto',
      worldMode: s.worldMode || 'auto',
      runAtOverride: s.runAtOverride || 'auto',
      checkUpdates: s.checkUpdates !== false,
      enabled: !!s.enabled,
      sourceUrl: s.sourceUrl || '',
      fileName: s.fileName || ''
    };
    dirty = false;
    setStatus('Guardado');
    const notes = [];
    if (res.ok && s.warnings && s.warnings.length) notes.push(...s.warnings.map((w) => '⚠ ' + w));
    if (runtimeErrors[s.id]) notes.push('✖ Error al registrar: ' + runtimeErrors[s.id]);
    if (notes.length) showMessages('warn', notes);
    else showMessages('', []);
    renderList();
    renderEditor();
  }

  function currentName() {
    const meta = parseDraftMeta();
    return (meta && meta.name) || (draft && draft.id) || 'script';
  }

  async function saveDraft() {
    if (!draft) return;
    const syn = checkSyntax();
    if (!syn.ok) {
      setStatus('Error de sintaxis JS', true);
      showMessages('error', ['Error de sintaxis JavaScript' + syn.message + '. Corrige el código antes de guardar.']);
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
    const transpiled = (lang === 'typescript') || (lang === 'scss');
    notes.push('Guardado' + (transpiled ? ' y compilado con el núcleo Blood (' + langText(lang) + ')' : ''));
    if (res.apiAvailable === false) {
      notes.push('⚠ El script está guardado, pero falta activar «Permitir secuencias de comandos del usuario» para que se ejecute.');
    }
    for (const w of res.warnings || []) notes.push('⚠ ' + w);
    if (res.registrationError) {
      notes.push('✖ Error al registrar: ' + res.registrationError);
      showMessages('warn', notes);
      setStatus('Guardado con avisos', false);
    } else {
      showMessages('ok', notes);
      setStatus('Guardado');
    }
  }

  async function deleteDraft() {
    if (!draft || !draft.id) return;
    const name = currentName();
    if (!window.confirm('¿Eliminar el script «' + name + '»? Esta acción no se puede deshacer.')) return;
    deleteBtn.disabled = true;
    const res = await send({ type: 'SD_DELETE_SCRIPT', id: draft.id });
    deleteBtn.disabled = false;
    if (!res || !res.ok) {
      showMessages('error', ['No se pudo eliminar: ' + ((res && res.error) || 'error')]);
      return;
    }
    showMessages('', []);
    showEmptyEditor();
    await refreshState();
  }

  function exportDraft() {
    if (!draft) return;
    const lang = resolvedLanguage();
    const base = slugName(currentName());
    let fileName = draft.fileName;
    if (!fileName || !/\.[a-z0-9]+$/i.test(fileName)) {
      fileName = base + extFor(lang);
    }
    const blob = new Blob([draft.source || ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    setStatus('Exportado como ' + fileName);
  }

  // ---------------------------------------------------------------------------
  // Importar archivos / instalar desde URL
  // ---------------------------------------------------------------------------
  function templateHeader(name, isStyle) {
    const lines = [
      '// ==UserScript==',
      '// @name         ' + (name || 'Mi script'),
      '// @namespace    local',
      '// @version      1.0.0',
      '// @description  ',
      '// @match        https://example.com/*'
    ];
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
        showMessages('warn', [
          '«' + file.name + '» no trae cabecera ==UserScript==; abrí una plantilla con @match de ejemplo. Ajusta los @match y pulsa Guardar.'
        ]);
        return;
      }
      const res = await send({
        type: 'SD_SAVE_SCRIPT',
        payload: {
          source: text,
          language: detectLangFromName(file.name),
          fileName: file.name,
          enabled: true
        }
      });
      if (res && res.ok) {
        saved.push(res);
        if (res.warnings && res.warnings.length) problems.push(...res.warnings.map((w) => file.name + ': ' + w));
        if (res.registrationError) problems.push(file.name + ': error al registrar: ' + res.registrationError);
      } else {
        const errs = (res && res.errors) || [(res && res.error) || 'error'];
        problems.push(file.name + ': ' + errs.join(' '));
      }
    }
    await refreshState();
    if (saved.length) {
      await selectScript(saved[saved.length - 1].id);
      const lines = ['Instalado' + (saved.length === 1 ? '' : 's') + ' ' + saved.length + ' script' + (saved.length === 1 ? '' : 's') + '.'];
      for (const p of problems) lines.push('⚠ ' + p);
      showMessages(problems.length ? 'warn' : 'ok', lines);
    } else if (problems.length) {
      showMessages('error', problems);
    }
  }

  async function installFromUrl() {
    const url = String(urlInputEl.value || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      showMessages('error', ['URL no válida: usa una dirección http:// o https://.']);
      return;
    }
    urlInstallBtn.disabled = true;
    showMessages('', []);
    const fetched = await send({ type: 'SD_FETCH_TEXT', url });
    urlInstallBtn.disabled = false;
    if (!fetched || !fetched.ok) {
      showMessages('error', ['No se pudo descargar: ' + ((fetched && fetched.error) || 'error')]);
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
      showMessages('warn', [
        'El archivo descargado no trae cabecera ==UserScript==; abrí una plantilla con @match de ejemplo. Ajusta los @match y pulsa Guardar.'
      ]);
      return;
    }
    const res = await send({
      type: 'SD_SAVE_SCRIPT',
      payload: {
        source: text,
        language: detectLangFromName(fileName),
        fileName,
        sourceUrl: url,
        enabled: true
      }
    });
    if (!res || !res.ok) {
      showMessages('error', (res && res.errors) || [(res && res.error) || 'No se pudo instalar.']);
      return;
    }
    urlBoxEl.hidden = true;
    urlInputEl.value = '';
    await refreshState();
    await selectScript(res.id);
    const lines = ['Instalado desde URL.'];
    if (res.apiAvailable === false) {
      lines.push('⚠ El script está guardado, pero falta activar «Permitir secuencias de comandos del usuario» para que se ejecute.');
    }
    for (const w of res.warnings || []) lines.push('⚠ ' + w);
    if (res.registrationError) lines.push('✖ Error al registrar: ' + res.registrationError);
    showMessages(res.apiAvailable === false || res.registrationError ? 'warn' : 'ok', lines);
  }

  // ---------------------------------------------------------------------------
  // Eventos
  // ---------------------------------------------------------------------------
  newScriptBtn.addEventListener('click', () => newDraft(JS_TEMPLATE, 'javascript'));

  importFilesBtn.addEventListener('click', () => {
    importFilesInput.value = '';
    importFilesInput.click();
  });

  importFilesInput.addEventListener('change', () => {
    handleImportFiles(importFilesInput.files);
  });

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

  sourceEditor.addEventListener('input', () => {
    if (!draft) return;
    draft.source = sourceEditor.value;
    dirty = true;
    updateMetaPreview();
  });

  sourceEditor.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab' && !ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey) {
      ev.preventDefault();
      const start = sourceEditor.selectionStart;
      const end = sourceEditor.selectionEnd;
      const value = sourceEditor.value;
      sourceEditor.value = value.slice(0, start) + '  ' + value.slice(end);
      sourceEditor.selectionStart = sourceEditor.selectionEnd = start + 2;
      draft.source = sourceEditor.value;
      dirty = true;
      updateMetaPreview();
    }
  });

  langSelect.addEventListener('change', () => {
    if (!draft) return;
    draft.language = langSelect.value;
    dirty = true;
    const lang = resolvedLanguage();
    worldSelect.disabled = lang === 'css' || lang === 'scss';
    if (draft.language === 'typescript' && draft.source === JS_TEMPLATE) {
      draft.source = TS_TEMPLATE;
      sourceEditor.value = TS_TEMPLATE;
    } else if (draft.language === 'scss' && draft.source === JS_TEMPLATE) {
      draft.source = SCSS_TEMPLATE;
      sourceEditor.value = SCSS_TEMPLATE;
    } else if (draft.language === 'javascript' && (draft.source === TS_TEMPLATE || draft.source === SCSS_TEMPLATE)) {
      draft.source = JS_TEMPLATE;
      sourceEditor.value = JS_TEMPLATE;
    }
    updateMetaPreview();
  });

  worldSelect.addEventListener('change', () => {
    if (!draft) return;
    draft.worldMode = worldSelect.value;
    dirty = true;
    updateMetaPreview();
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
    setStatus(want ? 'Activado · recarga la página para aplicarlo' : 'Desactivado · recarga la página para aplicarlo');
    if (res.registrationError) showMessages('warn', ['✖ Error al registrar: ' + res.registrationError]);
    await refreshState();
  });

  runAtSelect.addEventListener('change', async () => {
    if (!draft || !draft.id) return;
    draft.runAtOverride = runAtSelect.value;
    await send({ type: 'SD_UPDATE_SCRIPT_SETTINGS', id: draft.id, patch: { runAtOverride: runAtSelect.value } });
    setStatus('@run-at guardado · recarga la página para aplicarlo');
    await refreshState();
  });

  checkUpdatesCheck.addEventListener('change', async () => {
    if (!draft || !draft.id) return;
    draft.checkUpdates = checkUpdatesCheck.checked;
    await send({ type: 'SD_UPDATE_SCRIPT_SETTINGS', id: draft.id, patch: { checkUpdates: checkUpdatesCheck.checked } });
    setStatus('Ajuste de actualizaciones guardado');
    await refreshState();
  });

  checkUpdatesBtn.addEventListener('click', async () => {
    checkUpdatesBtn.disabled = true;
    const old = checkUpdatesBtn.textContent;
    checkUpdatesBtn.textContent = 'Buscando…';
    const res = await send({ type: 'SD_CHECK_UPDATES', manual: true });
    checkUpdatesBtn.disabled = false;
    checkUpdatesBtn.textContent = old;
    await refreshState();
    if (res && res.ok) {
      const lines = ['Revisados ' + res.checked + ' scripts con URL de actualización: ' + (res.updates ? res.updates.length : 0) + ' actualización(es) disponibles.'];
      if (res.failed) lines.push('⚠ ' + res.failed + ' no se pudieron comprobar.');
      showMessages(res.updates && res.updates.length ? 'ok' : 'warn', lines);
    } else {
      showMessages('error', [(res && res.error) || 'No se pudieron buscar actualizaciones']);
    }
  });

  openSettingsBtn.addEventListener('click', () => {
    panelMode = panelMode === 'settings' ? '' : 'settings';
    renderPanel();
  });

  openTrashBtn.addEventListener('click', () => {
    panelMode = panelMode === 'trash' ? '' : 'trash';
    renderPanel();
  });

  exportAllBtn.addEventListener('click', async () => {
    const res = await send({ type: 'SD_EXPORT_ALL' });
    if (!res || !res.ok) {
      showMessages('error', ['No se pudo exportar: ' + ((res && res.error) || 'error')]);
      return;
    }
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'scriptdeck-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    showMessages('ok', ['Respaldo exportado (' + res.data.scripts.length + ' scripts).']);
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
      if (res && res.ok) showMessages('ok', ['Respaldo importado: ' + res.imported + ' script(s).']);
      else showMessages('error', ['No se pudo importar: ' + ((res && res.error) || 'error')]);
    } catch (e) {
      showMessages('error', ['El archivo no es un JSON válido: ' + String((e && e.message) || e)]);
    }
  });

  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try {
      localStorage.setItem('sd-theme', t);
    } catch (_) {
      /* noop */
    }
    themeToggleBtn.textContent = t === 'light' ? 'Tema oscuro' : 'Tema claro';
  }

  themeToggleBtn.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  });

  saveBtn.addEventListener('click', saveDraft);
  exportBtn.addEventListener('click', exportDraft);
  deleteBtn.addEventListener('click', deleteDraft);

  reloadExtBtn.addEventListener('click', () => {
    if (window.confirm('Se recargará ScriptDeck para aplicar el permiso de user scripts. ¿Continuar?')) {
      chrome.runtime.reload();
    }
  });

  openExtensionsBtn.addEventListener('click', async () => {
    try {
      await chrome.tabs.create({ url: extPageUrl() });
    } catch (_) {
      /* noop */
    }
  });

  copyInstructionsBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(instructionsText());
      copyInstructionsBtn.textContent = 'Copiado ✓';
      setTimeout(() => {
        copyInstructionsBtn.textContent = 'Copiar instrucciones';
      }, 1600);
    } catch (_) {
      /* noop */
    }
  });

  retryApiBtn.addEventListener('click', async () => {
    const state = await refreshState();
    if (state && state.ok) {
      if (apiAvailable) {
        await send({ type: 'SD_SYNC' });
        await refreshState();
      } else {
        showEmptyEditor();
        setStatus('');
      }
    }
  });

  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's' && draft) {
      ev.preventDefault();
      saveDraft();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.scripts) return;
    refreshState();
  });

  // ---------------------------------------------------------------------------
  // Arranque
  // ---------------------------------------------------------------------------
  (async () => {
    try {
      applyTheme(localStorage.getItem('sd-theme') || 'dark');
    } catch (_) {
      applyTheme('dark');
    }
    if (Core) {
      try {
        await Core.ready;
        coreOn = !!Core.available();
      } catch (_) {
        coreOn = false;
      }
    }
    await refreshState();
  })();
})();
