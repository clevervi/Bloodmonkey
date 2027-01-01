(() => {
  'use strict';

  const Core = globalThis.ScriptDeckCore || null;
  let coreOn = false;

  const listEl = document.getElementById('list');
  const tabInfoEl = document.getElementById('tabInfo');
  const footerStatusEl = document.getElementById('footerStatus');
  const footerHintEl = document.getElementById('footerHint');
  const subtitleEl = document.getElementById('subtitle');
  const apiBannerEl = document.getElementById('apiBanner');
  const openManagerBtn = document.getElementById('openManager');
  const reloadBtn = document.getElementById('reloadTab');
  const openExtensionsBtn = document.getElementById('openExtensions');
  const copyInstructionsBtn = document.getElementById('copyInstructions');

  const promptsEl = document.getElementById('prompts');
  let scripts = [];
  let prompts = [];
  let menus = [];
  let currentUrl = '';
  let currentTabId = null;
  let apiAvailable = true;
  let globalEnabled = true;
  let popupSettings = {};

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

  function regexTest(raw, url) {
    const t = String(raw || '').trim();
    if (t.length < 3 || t[0] !== '/') return false;
    const last = t.lastIndexOf('/');
    if (last <= 0) return false;
    const flags = t.slice(last + 1);
    if (!/^[a-z]*$/i.test(flags)) return false;
    try {
      return new RegExp(t.slice(1, last), flags).test(url);
    } catch (_) {
      return false;
    }
  }

  function matches(s, url) {
    if (!url || !Array.isArray(s.matches)) return false;
    // «Permitir archivos locales» Desactivado: los scripts no cuentan como activos en páginas file://.
    if (/^file:\/\//i.test(String(url)) && popupSettings.fileAccess === 'off') return false;
    // «Modo de inclusión de Userscript @include»: off ignora @include; match ignora los /regex/.
    const mode = ['off', 'match', 'unsafe', 'default'].indexOf(popupSettings.includeMode) !== -1 ? popupSettings.includeMode : 'default';
    for (const raw of s.regexExcludes || []) {
      if (regexTest(raw, url)) return false;
    }
    let list = s.matches;
    if (mode === 'off' && Array.isArray(s.includes)) {
      const hasCore = coreOn && Core && Core.available();
      const incValid = s.includes.filter((p) => {
        const t = String(p || '').trim();
        if (/^\/.*\/[a-z]*$/i.test(t)) return false;
        try {
          return hasCore ? Core.validPattern(t) : !!patternToRegex(t);
        } catch (_) {
          return false;
        }
      });
      if (incValid.length) list = s.matches.filter((p) => incValid.indexOf(p) === -1);
    }
    let base = false;
    if (coreOn && Core && Core.available()) {
      base = list.some((p) => Core.match(p, url)) || ((mode === 'default' || mode === 'unsafe') && Array.isArray(s.includes) && s.includes.some((p) => Core.match(p, url)));
    } else {
      base = list.map(patternToRegex).filter(Boolean).some((re) => re.test(url));
    }
    if (base) return true;
    if (mode === 'default' || mode === 'unsafe') {
      for (const raw of s.regexIncludes || []) {
        if (regexTest(raw, url)) return true;
      }
    }
    return false;
  }

  function isWebUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url);
  }

  // Traduce textos dinámicos del popup (avisos del pie) cuando el idioma es inglés.
  function trDyn(text) {
    const s = String(text == null ? '' : text);
    if (!s) return s;
    let lang = 'es';
    try {
      lang = popupLang();
    } catch (_) {
      lang = 'es';
    }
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

  // Igual que trDyn pero sustituyendo marcadores {0}, {1}... (avisos dinámicos del popup).
  function trFmtDyn(template, ...args) {
    let out = trDyn(template);
    for (let i = 0; i < args.length; i++) {
      const v = args[i] === undefined || args[i] === null ? '' : String(args[i]);
      out = out.replace(new RegExp('\\{' + i + '\\}', 'g'), function () { return v; });
    }
    return out;
  }

  function setHint(text) {
    footerHintEl.textContent = trDyn(text || '');
  }

  function markReloadNeeded() {
    reloadBtn.classList.add('needs-reload');
    setHint('Recarga la pestaña para aplicar');
  }

  function extPageUrl() {
    const id = chrome.runtime.id;
    const isBrave = /Brave/i.test(navigator.userAgent || '');
    const scheme = isBrave ? 'brave' : 'chrome';
    return scheme + '://extensions/?id=' + id;
  }

  function instructionsText() {
    return (
      trFmtDyn('Tampermonkey: abre {0} → Detalles → activa "Permitir secuencias de comandos del usuario" (en Chrome: "Allow User Scripts") y recarga la extensión.', extPageUrl())
    );
  }

  function renderBanner() {
    apiBannerEl.hidden = !!apiAvailable;
  }

  function renderGlobalEnabled() {
    const btn = document.getElementById('pmEnabled');
    const label = document.getElementById('pmEnabledLabel');
    const stateEl = document.getElementById('pmEnabledState');
    if (!btn) return;
    btn.classList.toggle('is-off', !globalEnabled);
    btn.setAttribute('aria-pressed', globalEnabled ? 'true' : 'false');
    if (label) label.textContent = globalEnabled ? trDyn('Habilitado') : trDyn('Deshabilitado (scripts en pausa)');
    if (stateEl) stateEl.textContent = globalEnabled ? '✓' : '✕';
  }

  function renderPrompts() {
    promptsEl.textContent = '';
    if (!prompts.length) {
      promptsEl.hidden = true;
      return;
    }
    promptsEl.hidden = false;
    for (const p of prompts) {
      const card = document.createElement('div');
      card.className = 'prompt';
      const title = document.createElement('div');
      title.className = 'prompt-title';
      title.textContent = trFmtDyn('«{0}» quiere acceder a {1}', p.scriptName, p.host);
      const sub = document.createElement('div');
      sub.className = 'prompt-sub';
      sub.textContent = p.url || '';
      sub.title = p.url || '';
      const actions = document.createElement('div');
      actions.className = 'prompt-actions';
      const mk = (label, decision, cls) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-sm ' + (cls || '');
        b.textContent = trDyn(label);
        b.addEventListener('click', async () => {
          b.disabled = true;
          try {
            await chrome.runtime.sendMessage({ type: 'SD_CONNECT_DECIDE', promptId: p.id, decision });
          } catch (_) {
            /* noop */
          }
          await loadState();
          setHint(decision === 'forbid' ? 'Acceso prohibido' : 'Permiso guardado · reintenta la petición');
        });
        return b;
      };
      actions.append(mk('Permitir una vez', 'once'), mk('Permitir siempre', 'allow', 'btn-ghost'), mk('Prohibir', 'forbid', 'btn-danger'));
      card.append(title, sub, actions);
      promptsEl.append(card);
    }
  }

  async function loadState() {
    let state = null;
    try {
      state = await chrome.runtime.sendMessage({ type: 'SD_GET_STATE', tabId: currentTabId === null ? undefined : currentTabId });
    } catch (e) {
      state = { ok: false, error: String((e && e.message) || e) };
    }
    if (state && state.ok) {
      scripts = Array.isArray(state.scripts) ? state.scripts : [];
      prompts = Array.isArray(state.prompts) ? state.prompts : [];
      menus = Array.isArray(state.menus) ? state.menus : [];
      apiAvailable = state.apiAvailable !== false;
      popupSettings = state.settings && typeof state.settings === 'object' ? state.settings : {};
      applyPopupUserCss(popupSettings.userCss);
      globalEnabled = popupSettings.globalEnabled !== false;
      renderGlobalEnabled();
      {
        const wrap = document.getElementById('pmSearchWrap');
        if (wrap) wrap.hidden = !!(state.settings && state.settings.userSearch === 'off');
      }
      const runtimeErrors = (state.runtime && state.runtime.errors) || {};
      for (const s of scripts) {
        if (runtimeErrors[s.id]) s.warnings = (s.warnings || []).concat(['Error al registrar: ' + runtimeErrors[s.id]]);
      }
      if (subtitleEl && state.core && state.core.version) {
        subtitleEl.textContent = trFmtDyn('Userscripts nativos · Blood {0}', state.core.version);
      }
      renderBanner();
      renderPrompts();
      renderTabInfo();
      renderList();
      renderFooter();
    } else {
      renderBanner();
      renderPrompts();
      renderTabInfo();
      renderList(trFmtDyn('No se pudo hablar con el service worker: {0}', (state && state.error) || trDyn('sin respuesta')));
      renderFooter();
    }
  }

  function renderTabInfo() {
    tabInfoEl.textContent = '';
    if (!isWebUrl(currentUrl)) {
      tabInfoEl.textContent = trDyn('Página no soportada (solo http/https)');
      return;
    }
    let host = '';
    try {
      host = new URL(currentUrl).hostname;
    } catch (_) {
      host = currentUrl;
    }
    tabInfoEl.append(trDyn('Página actual:') + ' ');
    const strong = document.createElement('strong');
    strong.textContent = host;
    tabInfoEl.append(strong);

    const activeHere = scripts.filter((s) => s.enabled && matches(s, currentUrl));
    if (activeHere.length) {
      const tail = document.createElement('span');
      tail.textContent = '  ·  ' + activeHere.map((s) => String(s.name).split(/[—(]/)[0].trim()).join(', ');
      tabInfoEl.append(tail);
    }
  }

  function renderFooter() {
    const active = scripts.filter((s) => s.enabled).length;
    const onPage = scripts.filter((s) => s.enabled && matches(s, currentUrl)).length;
    footerStatusEl.textContent = trFmtDyn('{0}/{1} activos · {2} en esta página', active, scripts.length, onPage);
  }

  // Mismo análisis de patrones que el Studio: *://*.dominio/* → https://dominio/
  function popupSiteFor(s) {
    const list = [].concat(s.matches || [], s.includes || []);
    for (const raw of list) {
      const pattern = String(raw || '').trim();
      if (!pattern || pattern === '<all_urls>' || pattern === '*') continue;
      const m = /^([a-z*]+):\/\/([^/?#]*)/i.exec(pattern);
      if (!m) continue;
      const schemeRaw = m[1].toLowerCase();
      if (schemeRaw !== 'http' && schemeRaw !== 'https' && schemeRaw !== '*') continue;
      let authority = m[2].replace(/^[^@]*@/, '');
      let port = '';
      const pm = /:(\d+)$/.exec(authority);
      if (pm) {
        port = pm[1];
        authority = authority.slice(0, authority.length - port.length - 1);
      }
      if (!authority || authority === '*') continue;
      const host = authority
        .replace(/\*/g, '')
        .replace(/\.{2,}/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .toLowerCase();
      if (!host || !/[a-z0-9\u00a1-\uffff]/.test(host)) continue;
      const scheme = schemeRaw === 'http' ? 'http' : 'https';
      try {
        const u = new URL(scheme + '://' + host + (port ? ':' + port : '') + '/');
        if (!/^https?:$/.test(u.protocol) || !u.hostname) continue;
        return { site: scheme + '://' + u.hostname.toLowerCase() + (u.port ? ':' + u.port : '') + '/', host: u.hostname.toLowerCase() + (u.port ? ':' + u.port : '') };
      } catch (_) {
        /* siguiente */
      }
    }
    // Heurística: @include con regex (p. ej. /^https:\/\/docs\.ejemplo\.org\//) → sacar el dominio
    for (const raw of list) {
      const pattern = String(raw || '').trim();
      const rm = /^\/(.*)\/([a-z]*)$/i.exec(pattern);
      if (!rm) continue;
      const body = rm[1].replace(/\\\//g, '/').replace(/\\\./g, '.');
      const hm = /https?:\/\/([a-z0-9*._-]+)/i.exec(body);
      if (!hm) continue;
      const host = hm[1].replace(/\*/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').toLowerCase();
      if (!host || !/[a-z0-9\u00a1-\uffff]/.test(host)) continue;
      try {
        const u = new URL('https://' + host + '/');
        return { site: 'https://' + u.hostname.toLowerCase() + '/', host: u.hostname.toLowerCase() };
      } catch (_) {
        /* siguiente */
      }
    }
    return null;
  }

  function popupSiteUrl(s) {
    const info = popupSiteFor(s);
    return info ? info.site : '';
  }

  function popupAvatar(s) {
    const site = popupSiteUrl(s);
    const av = document.createElement('span');
    av.className = 'script-avatar';
    av.append(document.createTextNode(String(s.name || '?').trim().slice(0, 1).toUpperCase()));
    const candidates = [];
    if (s.icon && /^(https?:|data:image\/)/i.test(s.icon)) candidates.push(s.icon);
    if (site) {
      // «Servicio de Favicon» (Configuración → Apariencia): Google/DuckDuckGo en Blood 2.9+ → _favicon nativo.
      const provider = ['google', 'duckduckgo'].indexOf(String(popupSettings.faviconService || '')) !== -1 ? popupSettings.faviconService : 'native';
      if (provider !== 'native' && coreOn && Core && typeof Core.faviconUrl === 'function') {
        try {
          const ext = Core.faviconUrl(provider, site, 32);
          if (ext) candidates.push(ext);
        } catch (_) {
          /* respaldo nativo */
        }
      }
      try {
        const nat = chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(site) + '&size=32');
        if (nat && candidates.indexOf(nat) === -1) candidates.push(nat);
      } catch (_) {
        /* noop */
      }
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
      if (site) {
        try {
          av.title = trFmtDyn('Sitio: {0}', new URL(site).hostname);
        } catch (_) {
          /* noop */
        }
      }
      av.append(img);
    }
    return av;
  }

  function buildChip(text, extraClass) {
    const span = document.createElement('span');
    span.className = 'chip' + (extraClass ? ' ' + extraClass : '');
    span.textContent = text;
    return span;
  }

  function worldLabel(s) {
    if (s.kind === 'style') return trDyn('Estilo');
    return s.world === 'MAIN' ? trDyn('Página (MAIN)') : trDyn('Aislado');
  }

  function langLabel(lang) {
    return (
      {
        javascript: 'JS',
        typescript: 'TS',
        css: 'CSS',
        scss: 'SCSS',
        html: 'HTML',
        json: 'JSON'
      }[lang] || lang || 'JS'
    );
  }

  function renderList(errorMessage) {
    listEl.textContent = '';

    if (errorMessage) {
      const p = document.createElement('p');
      p.className = 'error-text';
      p.textContent = trDyn(errorMessage);
      listEl.append(p);
      return;
    }

    // «Menú de Acciones»: ocultar deshabilitados, columnas y orden (Blood 2.9+).
    let visible = popupSettings.hideDisabledInPopup ? scripts.filter((s) => s.enabled) : scripts.slice();
    const orderMode = ['auto', 'position', 'name', 'enabled'].indexOf(popupSettings.userscriptOrder) !== -1 ? popupSettings.userscriptOrder : 'auto';
    if (orderMode !== 'auto' && visible.length > 1) {
      const recs = visible.map((s) => ({ id: s.id, name: s.name, enabled: !!s.enabled, installedAt: Number(s.installedAt || s.createdAt || 0) }));
      let ids = null;
      try {
        if (coreOn && Core && typeof Core.popupOrder === 'function') ids = Core.popupOrder(orderMode, recs);
      } catch (_) {
        ids = null;
      }
      if (Array.isArray(ids) && ids.length === visible.length) {
        const byId = {};
        for (const s of visible) byId[s.id] = s;
        const ordered = [];
        for (const id of ids) if (byId[id] && ordered.indexOf(byId[id]) === -1) ordered.push(byId[id]);
        for (const s of visible) if (ordered.indexOf(s) === -1) ordered.push(s);
        visible = ordered;
      }
    }
    const colsRaw = Number(popupSettings.popupColumns);
    const cols = colsRaw === 2 || colsRaw === 3 ? colsRaw : 1;
    listEl.dataset.cols = String(cols);

    if (!visible.length) {
      const box = document.createElement('div');
      box.className = 'empty';
      const title = document.createElement('p');
      title.className = 'empty-title';
      title.textContent = trDyn('No hay scripts instalados');
      const desc = document.createElement('p');
      desc.className = 'empty-desc';
      desc.textContent = trDyn('Instala tus propios userscripts (.user.js, .ts, .scss…) desde el gestor: pegar código, importar archivos o desde una URL.');
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.type = 'button';
      if (!scripts.length) btn.textContent = trDyn('Abrir gestor'); else btn.textContent = trDyn('Mostrar scripts deshabilitados');
      btn.addEventListener('click', openManager);
      box.append(title, desc, btn);
      listEl.append(box);
      return;
    }

    for (const s of visible) {
      const card = document.createElement('article');
      card.className = 'script' + (s.enabled ? '' : ' is-off');
      card.dataset.id = s.id;

      const row = document.createElement('div');
      row.className = 'script-row';

      const info = document.createElement('div');
      info.className = 'script-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'script-name';
      nameEl.append(document.createTextNode(s.name));
      const ver = document.createElement('span');
      ver.className = 'ver';
      ver.textContent = 'v' + (s.version || '0.0.0');
      nameEl.append(ver);

      const descEl = document.createElement('p');
      descEl.className = 'script-desc';
      descEl.textContent = s.description || '';

      const chips = document.createElement('div');
      chips.className = 'script-chips';
      if (matches(s, currentUrl)) chips.append(buildChip(trDyn('● En esta página'), 'on-page'));
      const grantCount = (s.grants || []).filter((g) => g && String(g).toLowerCase() !== 'none').length;
      if (grantCount) chips.append(buildChip(trFmtDyn('{0} APIs GM', grantCount), 'gm'));
      chips.append(buildChip(worldLabel(s)));
      chips.append(buildChip(langLabel(s.language)));
      const patCount = (s.matches || []).length;
      if (patCount) chips.append(buildChip(patCount === 1 ? trFmtDyn('{0} patrón', patCount) : trFmtDyn('{0} patrones', patCount)));
      if (s.runAt === 'context-menu') chips.append(buildChip('context-menu', 'ctx'));
      else if (s.runAt === 'document_body') chips.append(buildChip('document-body', 'body'));
      if (s.regexIncludes && s.regexIncludes.length) chips.append(buildChip(s.regexIncludes.length > 1 ? s.regexIncludes.length + ' regex' : 'regex', 'regex'));

      info.append(nameEl, descEl, chips);

      if (s.runAt === 'context-menu') {
        const canRun = !!s.enabled && isWebUrl(currentUrl) && matches(s, currentUrl);
        const runBox = document.createElement('div');
        runBox.className = 'run-context';
        const runBtn = document.createElement('button');
        runBtn.type = 'button';
        runBtn.className = 'btn btn-sm run-context-btn';
        runBtn.textContent = trDyn('Ejecutar en esta página');
        runBtn.disabled = !canRun;
        runBtn.title = canRun
          ? trFmtDyn('Ejecutar «{0}» ahora en esta pestaña', s.name)
          : !s.enabled
            ? trDyn('Activa el script para poder ejecutarlo')
            : trDyn('La URL actual no coincide con los patrones del script');
        runBtn.addEventListener('click', async () => {
          runBtn.disabled = true;
          let r = null;
          try {
            r = await chrome.runtime.sendMessage({ type: 'SD_RUN_SCRIPT', id: s.id, tabId: currentTabId === null ? undefined : currentTabId });
          } catch (e) {
            r = { ok: false, error: String((e && e.message) || e) };
          }
          runBtn.disabled = false;
          setHint(r && r.ok ? trFmtDyn('Ejecutado «{0}» en esta página', s.name) : trFmtDyn('No se pudo ejecutar: {0}', (r && r.error) || 'error'));
        });
        runBox.append(runBtn);
        info.append(runBox);
      }

      const scriptMenus = menus.filter((m) => m.scriptId === s.id);
      if (scriptMenus.length) {
        const box = document.createElement('div');
        box.className = 'menu-commands';
        for (const m of scriptMenus) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'menu-command';
          b.textContent = m.name;
          if (m.title) b.title = m.title;
          b.addEventListener('click', async () => {
            try {
              const r = await chrome.runtime.sendMessage({ type: 'SD_MENU_INVOKE', key: m.key });
              setHint(r && r.ok ? trFmtDyn('Comando «{0}» enviado', m.name) : trDyn('El comando ya no está disponible'));
            } catch (_) {
              setHint('No se pudo enviar el comando');
            }
          });
          box.append(b);
        }
        info.append(box);
      }

      const label = document.createElement('label');
      label.className = 'switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!s.enabled;
      input.setAttribute('aria-label', trFmtDyn('Activar {0}', s.name));
      const slider = document.createElement('span');
      slider.className = 'slider';
      label.append(input, slider);

      input.addEventListener('change', async () => {
        const want = input.checked;
        input.disabled = true;
        let res = null;
        try {
          res = await chrome.runtime.sendMessage({ type: 'SD_TOGGLE', id: s.id, enabled: want });
        } catch (e) {
          res = { ok: false, error: String((e && e.message) || e) };
        }
        input.disabled = false;
        if (res && res.ok) {
          s.enabled = want;
          if (res.apiAvailable === false) {
            apiAvailable = false;
            renderBanner();
          }
          card.classList.toggle('is-off', !s.enabled);
          if (res.registrationError) setHint(trFmtDyn('Error al registrar: {0}', res.registrationError.slice(0, 60)));
          else markReloadNeeded();
          renderTabInfo();
          renderFooter();
        } else {
          input.checked = !want;
          setHint(trFmtDyn('Error: {0}', (res && res.error) || 'no se pudo cambiar'));
          console.error('[Tampermonkey popup] toggle falló', res);
        }
      });

      row.append(popupAvatar(s), info, label);
      card.append(row);
      listEl.append(card);
    }
  }

  async function openManager() {
    try {
      await chrome.runtime.sendMessage({ type: 'SD_OPEN_MANAGER' });
    } catch (_) {
      /* noop */
    }
    window.close();
  }

  function openManagerPage(query) {
    try {
      const url = chrome.runtime.getURL('manager.html') + (query ? '?' + query : '');
      chrome.tabs.create({ url }).catch(() => {});
    } catch (_) {
      /* noop */
    }
    window.close();
  }

  openManagerBtn.addEventListener('click', openManager);

  const pmSearchBtn = document.getElementById('pmSearch');
  if (pmSearchBtn) {
    pmSearchBtn.addEventListener('click', async () => {
      let url = 'https://greasyfork.org/es/scripts';
      try {
        if (Core && typeof Core.searchUrl === 'function') url = Core.searchUrl('greasyfork', '') || url;
      } catch (_) {
        /* respaldo */
      }
      try {
        await chrome.tabs.create({ url });
        window.close();
      } catch (_) {
        /* noop */
      }
    });
  }
  const pmEnabled = document.getElementById('pmEnabled');
  if (pmEnabled) {
    pmEnabled.addEventListener('click', async () => {
      const want = !globalEnabled;
      pmEnabled.disabled = true;
      let res = null;
      try {
        res = await chrome.runtime.sendMessage({ type: 'SD_SAVE_SETTINGS', settings: { globalEnabled: want } });
      } catch (e) {
        res = { ok: false, error: String((e && e.message) || e) };
      }
      pmEnabled.disabled = false;
      if (res && res.ok) {
        globalEnabled = want;
        renderGlobalEnabled();
        setHint(want ? 'Userscripts activados' : 'Userscripts en pausa');
        if (want) markReloadNeeded();
      } else {
        setHint(trFmtDyn('No se pudo cambiar: {0}', (res && res.error) || 'error'));
      }
    });
  }

  // Menú rápido del popup (estilo Tampermonkey)
  const pmUpdates = document.getElementById('pmUpdates');
  if (pmUpdates) {
    pmUpdates.addEventListener('click', async () => {
      setHint('Buscando actualizaciones…');
      let res = null;
      try {
        res = await chrome.runtime.sendMessage({ type: 'SD_CHECK_UPDATES', manual: true });
      } catch (e) {
        res = { ok: false, error: String((e && e.message) || e) };
      }
      if (res && res.ok) {
        const list = Array.isArray(res.updates) ? res.updates : [];
        setHint(list.length ? trFmtDyn('Hay {0} actualización(es) disponibles en el Studio', list.length) : trDyn('No hay actualizaciones nuevas'));
      } else {
        setHint(trFmtDyn('No se pudo buscar actualizaciones: {0}', (res && res.error) || 'error'));
      }
    });
  }
  const pmNew = document.getElementById('pmNew');
  if (pmNew) pmNew.addEventListener('click', () => openManagerPage('action=new'));
  const pmUtils = document.getElementById('pmUtils');
  if (pmUtils) pmUtils.addEventListener('click', () => openManagerPage('view=utilities'));
  const pmDashboard = document.getElementById('pmDashboard');
  if (pmDashboard) pmDashboard.addEventListener('click', () => openManagerPage(''));
  const pmHelp = document.getElementById('pmHelp');
  if (pmHelp) pmHelp.addEventListener('click', () => openManagerPage('view=about'));


  reloadBtn.addEventListener('click', async () => {
    if (currentTabId === null) return;
    try {
      await chrome.tabs.reload(currentTabId);
      window.close();
    } catch (e) {
      setHint('No se pudo recargar');
    }
  });

  openExtensionsBtn.addEventListener('click', async () => {
    try {
      await chrome.tabs.create({ url: extPageUrl() });
    } catch (_) {
      /* noop */
    }
    setHint('Pega la URL en la barra si no se abrió');
  });

  copyInstructionsBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(instructionsText());
      setHint('Instrucciones copiadas');
    } catch (_) {
      setHint('No se pudo copiar');
    }
  });

  // Idioma (i18n) del popup: traducciones en el núcleo Blood (OP_I18N); la clave es el texto original en español.
  function popupLang() {
    let p = 'es';
    try {
      p = localStorage.getItem('sd-lang') || 'es';
    } catch (_) {
      p = 'es';
    }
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

  // CSS Personalizado (Configuración > Apariencia): reglas del usuario aplicadas al popup.
function applyPopupUserCss(css) {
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

function applyPopupI18n() {
    const lang = popupLang();
    try {
      document.documentElement.lang = lang;
    } catch (_) {
      /* noop */
    }
    if (!document.body) return;
    const tr = (s) => {
      if (!s || lang === 'es') return s;
      if (Core && typeof Core.translate === 'function') {
        try {
          const o = Core.translate(lang, s);
          if (o) return o;
        } catch (_) {
          /* respaldo */
        }
      }
      return s;
    };
    const skip = (el) => !!(el && el.closest && el.closest('#list, #prompts, #footerStatus, #footerHint, #tabInfo, #subtitle, #apiBanner'));
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const pe = node.parentElement;
      if (!pe || skip(pe)) continue;
      const tag = pe.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA') continue;
      const raw = node.nodeValue || '';
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (node.__sdI18nSrc === undefined) node.__sdI18nSrc = trimmed;
      const out = tr(String(node.__sdI18nSrc).replace(/\s+/g, ' '));
      const want = raw.replace(trimmed, () => out);
      if (node.nodeValue !== want) node.nodeValue = want;
    }
    for (const el of document.querySelectorAll('[placeholder], [title], [aria-label]')) {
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

  (async () => {
    if (Core) {
      try {
        await Core.ready;
        coreOn = !!Core.available();
      } catch (_) {
        coreOn = false;
      }
    }
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (tab) {
        currentTabId = typeof tab.id === 'number' ? tab.id : null;
        currentUrl = tab.url || '';
      }
    } catch (_) {
      currentTabId = null;
      currentUrl = '';
    }
    await loadState();
    applyPopupI18n();
  })();
})();
