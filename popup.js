(() => {
  'use strict';

  const CATALOG = globalThis.SCRIPTDECK_CATALOG || [];
  const Core = globalThis.ScriptDeckCore || null;
  let coreOn = false;
  let userScriptsReady = true;
  let userScriptsHint = '';

  const listEl = document.getElementById('list');
  const tabInfoEl = document.getElementById('tabInfo');
  const footerStatusEl = document.getElementById('footerStatus');
  const footerHintEl = document.getElementById('footerHint');
  const reloadBtn = document.getElementById('reloadTab');
  const subtitleEl = document.getElementById('subtitle');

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

  const MATCHERS = new Map(
    CATALOG.map((s) => [s.id, (s.matches || []).map(patternToRegex).filter(Boolean)])
  );

  let enabled = {};
  let currentUrl = '';
  let currentTabId = null;

  function matches(s, url) {
    if (!url) return false;
    const patterns = s.matches || [];
    if (coreOn && Core && Core.available()) {
      return patterns.some((p) => Core.match(p, url));
    }
    const list = MATCHERS.get(s.id) || [];
    return list.some((re) => re.test(url));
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

    const activeHere = CATALOG.filter((s) => enabled[s.id] && matches(s, currentUrl));
    if (activeHere.length) {
      const tail = document.createElement('span');
      tail.textContent = '  ·  ' + activeHere.map((s) => s.name.split(/[—(]/)[0].trim()).join(', ');
      tabInfoEl.append(tail);
    }
  }

  function renderFooter() {
    const active = CATALOG.filter((s) => enabled[s.id]).length;
    const onPage = CATALOG.filter((s) => enabled[s.id] && matches(s, currentUrl)).length;
    footerStatusEl.textContent = active + '/' + CATALOG.length + ' activos · ' + onPage + ' en esta página';
  }

  function buildChip(text, extraClass) {
    const span = document.createElement('span');
    span.className = 'chip' + (extraClass ? ' ' + extraClass : '');
    span.textContent = text;
    return span;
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

    if (!CATALOG.length) {
      const p = document.createElement('p');
      p.className = 'error-text';
      p.textContent = 'No hay scripts en el catálogo (catalog.js).';
      listEl.append(p);
      return;
    }

    for (const s of CATALOG) {
      const card = document.createElement('article');
      card.className = 'script' + (enabled[s.id] ? '' : ' is-off');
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
      ver.textContent = 'v' + s.version;
      nameEl.append(ver);

      const descEl = document.createElement('p');
      descEl.className = 'script-desc';
      descEl.textContent = s.description || '';

      const chips = document.createElement('div');
      chips.className = 'script-chips';
      const onPage = matches(s, currentUrl);
      if (onPage) chips.append(buildChip('● En esta página', 'on-page'));
      const grantCount = (s.grants || []).length;
      if (grantCount) chips.append(buildChip(grantCount + ' APIs GM', 'gm'));
      chips.append(buildChip((s.matches || []).length + ' patrones'));

      info.append(nameEl, descEl, chips);

      const label = document.createElement('label');
      label.className = 'switch';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!enabled[s.id];
      input.disabled = !userScriptsReady;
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
          if (res.enabled) enabled = res.enabled;
          else enabled[s.id] = want;
          card.classList.toggle('is-off', !enabled[s.id]);
          markReloadNeeded();
          renderTabInfo();
          renderFooter();
        } else {
          input.checked = !want;
          if (res && res.error === 'user_scripts_unavailable') {
            setHint((res && res.hint) || userScriptsHint || 'Activa el permiso userScripts y recarga la extensión');
          } else {
            setHint('Error: ' + ((res && res.error) || 'no se pudo cambiar'));
          }
          console.error('[ScriptDeck popup] toggle falló', res);
        }
      });

      row.append(info, label);
      card.append(row);
      listEl.append(card);
    }
  }

  reloadBtn.addEventListener('click', async () => {
    if (currentTabId === null) return;
    try {
      await chrome.tabs.reload(currentTabId);
      window.close();
    } catch (e) {
      setHint('No se pudo recargar');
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

    const defaults = {};
    for (const s of CATALOG) defaults[s.id] = false;
    if (state && state.ok && state.enabled) {
      enabled = state.enabled;
      userScriptsReady = !state.userScripts || state.userScripts.available !== false;
      userScriptsHint = (state.userScripts && state.userScripts.hint) || '';
      if (subtitleEl && state.core && state.core.version) {
        subtitleEl.textContent = 'Userscripts nativos · MV3 · Blood ' + state.core.version;
      }
      renderTabInfo();
      renderList();
      renderFooter();
      if (!userScriptsReady) setHint(userScriptsHint || 'Activa la API userScripts y recarga la extensión');
    } else {
      enabled = defaults;
      renderTabInfo();
      renderList('No se pudo hablar con el service worker: ' + ((state && state.error) || 'sin respuesta'));
      renderFooter();
    }
  })();
})();
