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

  let scripts = [];
  let currentUrl = '';
  let currentTabId = null;
  let apiAvailable = true;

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

  function matches(s, url) {
    if (!url || !Array.isArray(s.matches)) return false;
    if (coreOn && Core && Core.available()) {
      return s.matches.some((p) => Core.match(p, url));
    }
    return s.matches.map(patternToRegex).filter(Boolean).some((re) => re.test(url));
  }

  function isWebUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url);
  }

  function setHint(text) {
    footerHintEl.textContent = text || '';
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
      'ScriptDeck: abre ' + extPageUrl() + ' → Detalles → activa "Permitir secuencias de comandos del usuario" ' +
      '(en Chrome: "Allow User Scripts") y recarga la extensión.'
    );
  }

  function renderBanner() {
    apiBannerEl.hidden = !!apiAvailable;
  }

  function renderTabInfo() {
    tabInfoEl.textContent = '';
    if (!isWebUrl(currentUrl)) {
      tabInfoEl.textContent = 'Página no soportada (solo http/https)';
      return;
    }
    let host = '';
    try {
      host = new URL(currentUrl).hostname;
    } catch (_) {
      host = currentUrl;
    }
    tabInfoEl.append('Página actual: ');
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
    footerStatusEl.textContent = active + '/' + scripts.length + ' activos · ' + onPage + ' en esta página';
  }

  function buildChip(text, extraClass) {
    const span = document.createElement('span');
    span.className = 'chip' + (extraClass ? ' ' + extraClass : '');
    span.textContent = text;
    return span;
  }

  function worldLabel(s) {
    if (s.kind === 'style') return 'Estilo';
    return s.world === 'MAIN' ? 'Página (MAIN)' : 'Aislado';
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
      p.textContent = errorMessage;
      listEl.append(p);
      return;
    }

    if (!scripts.length) {
      const box = document.createElement('div');
      box.className = 'empty';
      const title = document.createElement('p');
      title.className = 'empty-title';
      title.textContent = 'No hay scripts instalados';
      const desc = document.createElement('p');
      desc.className = 'empty-desc';
      desc.textContent = 'Instala tus propios userscripts (.user.js, .ts, .scss…) desde el gestor: pegar código, importar archivos o desde una URL.';
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.type = 'button';
      btn.textContent = 'Abrir gestor';
      btn.addEventListener('click', openManager);
      box.append(title, desc, btn);
      listEl.append(box);
      return;
    }

    for (const s of scripts) {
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
      if (matches(s, currentUrl)) chips.append(buildChip('● En esta página', 'on-page'));
      const grantCount = (s.grants || []).length;
      if (grantCount) chips.append(buildChip(grantCount + ' APIs GM', 'gm'));
      chips.append(buildChip(worldLabel(s)));
      chips.append(buildChip(langLabel(s.language)));
      chips.append(buildChip((s.matches || []).length + ' patrones'));

      info.append(nameEl, descEl, chips);

      const label = document.createElement('label');
      label.className = 'switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!s.enabled;
      input.setAttribute('aria-label', 'Activar ' + s.name);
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
          if (res.registrationError) setHint('Error al registrar: ' + res.registrationError.slice(0, 60));
          else markReloadNeeded();
          renderTabInfo();
          renderFooter();
        } else {
          input.checked = !want;
          setHint('Error: ' + ((res && res.error) || 'no se pudo cambiar'));
          console.error('[ScriptDeck popup] toggle falló', res);
        }
      });

      row.append(info, label);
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

  openManagerBtn.addEventListener('click', openManager);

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

    let state = null;
    try {
      state = await chrome.runtime.sendMessage({ type: 'SD_GET_STATE' });
    } catch (e) {
      state = { ok: false, error: String((e && e.message) || e) };
    }

    if (state && state.ok) {
      scripts = Array.isArray(state.scripts) ? state.scripts : [];
      apiAvailable = state.apiAvailable !== false;
      const runtimeErrors = (state.runtime && state.runtime.errors) || {};
      for (const s of scripts) {
        if (runtimeErrors[s.id]) s.warnings = (s.warnings || []).concat(['Error al registrar: ' + runtimeErrors[s.id]]);
      }
      if (subtitleEl && state.core && state.core.version) {
        subtitleEl.textContent = 'Userscripts nativos · Blood ' + state.core.version;
      }
      renderBanner();
      renderTabInfo();
      renderList();
      renderFooter();
    } else {
      renderBanner();
      renderTabInfo();
      renderList('No se pudo hablar con el service worker: ' + ((state && state.error) || 'sin respuesta'));
      renderFooter();
    }
  })();
})();
