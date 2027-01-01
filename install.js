(() => {
  'use strict';

  const Core = globalThis.ScriptDeckCore || null;
  const $ = (id) => document.getElementById(id);
  const loadingEl = $('loading');
  const errorEl = $('error');
  const cardEl = $('card');
  const iconEl = $('icon');
  const nameEl = $('name');
  const bylineEl = $('byline');
  const versionEl = $('version');
  const descEl = $('description');
  const chipsEl = $('chips');
  const warningsEl = $('warnings');
  const dangerEl = $('danger');
  const sourceEl = $('source');
  const sourceSizeEl = $('sourceSize');
  const originLinkEl = $('originLink');
  const actionsEl = $('actions');
  const installBtn = $('installBtn');
  const cancelBtn = $('cancelBtn');
  const resultEl = $('result');

  let targetUrl = '';
  let sourceText = '';
  let metaInfo = null;

  // Idioma de la interfaz (comparte localStorage['sd-lang'] con el gestor y el popup).
  function installLang() {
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

  function tr(text) {
    const s = String(text == null ? '' : text);
    if (!s) return s;
    const lang = installLang();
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

  function trFmt(template, ...args) {
    let out = tr(template);
    for (let i = 0; i < args.length; i++) {
      const v = args[i] === undefined || args[i] === null ? '' : String(args[i]);
      out = out.replace(new RegExp('\\{' + i + '\\}', 'g'), function () { return v; });
    }
    return out;
  }

  // Traduce los textos estáticos y atributos de install.html (el código y el fuente nunca se tocan).
  function applyInstallI18n() {
    const lang = installLang();
    try {
      document.documentElement.lang = lang;
    } catch (_) {
      /* noop */
    }
    if (lang === 'es' || !document.body) return;
    document.title = tr('Instalar userscript · Tampermonkey');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const pe = node.parentElement;
      if (!pe) continue;
      const tag = pe.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'PRE' || tag === 'CODE' || tag === 'TEXTAREA') continue;
      const raw = node.nodeValue || '';
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (node.__sdI18nSrc === undefined) node.__sdI18nSrc = trimmed;
      const out = tr(String(node.__sdI18nSrc).replace(/\s+/g, ' '));
      const want = raw.replace(trimmed, () => out);
      if (node.nodeValue !== want) node.nodeValue = want;
    }
    for (const el of document.querySelectorAll('[placeholder], [title], [aria-label]')) {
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

  function send(message) {
    return chrome.runtime.sendMessage(message).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
  }

  function fileNameFromUrl(url) {
    try {
      const clean = String(url).split('?')[0].split('#')[0];
      const last = clean.split('/').pop();
      return last ? decodeURIComponent(last) : 'script.user.js';
    } catch (_) {
      return 'script.user.js';
    }
  }

  function showError(msg) {
    loadingEl.hidden = true;
    cardEl.hidden = true;
    errorEl.hidden = false;
    errorEl.textContent = '';
    const p = document.createElement('div');
    p.textContent = msg;
    const tip = document.createElement('div');
    tip.style.marginTop = '10px';
    tip.textContent = tr('Puedes instalarlo manualmente desde el Studio (abrir gestor → Instalar desde URL…).');
    const btn = document.createElement('button');
    btn.className = 'btn';
    btn.type = 'button';
    btn.style.marginTop = '12px';
    btn.textContent = tr('Abrir Studio');
    btn.addEventListener('click', () => send({ type: 'SD_OPEN_MANAGER' }));
    errorEl.append(p, tip, btn);
  }

  function antifeatureLabel(raw) {
    const s = String(raw || '').trim();
    const m = /^(ads|tracking|miner)\b\s*(.*)$/i.exec(s);
    if (!m) return trFmt('Aviso: {0}', s);
    const kind = tr(m[1].toLowerCase() === 'ads' ? 'Publicidad' : m[1].toLowerCase() === 'tracking' ? 'Seguimiento' : 'Minería');
    return m[2] ? trFmt('Contiene {0}: {1}', kind, m[2]) : trFmt('Contiene {0}', kind);
  }

  function chip(text, cls) {
    const span = document.createElement('span');
    span.className = 'chip' + (cls ? ' ' + cls : '');
    span.textContent = text;
    span.title = text;
    return span;
  }

  function renderCard() {
    const m = metaInfo;
    loadingEl.hidden = true;
    cardEl.hidden = false;
    nameEl.textContent = m.name || 'UsuarioScript';
    versionEl.textContent = 'v' + (m.version || '0.0.0');
    const by = [];
    if (m.author) by.push(trFmt('por {0}', m.author));
    if (m.copyright) by.push(m.copyright);
    if (m.namespace) by.push(m.namespace);
    bylineEl.textContent = by.join(' · ');
    descEl.textContent = m.description || tr('Sin descripción.');
    const fallbackIcon = (() => {
      try {
        if (/^https?:\/\//i.test(targetUrl)) {
          return chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(targetUrl) + '&size=48');
        }
      } catch (_) {
        /* noop */
      }
      return 'icons/icon48.png';
    })();
    const candidates = [];
    if (/^https?:\/\//i.test(m.icon || '')) candidates.push(m.icon);
    candidates.push(fallbackIcon);
    if (fallbackIcon !== 'icons/icon48.png') candidates.push('icons/icon48.png');
    let ci = 0;
    iconEl.onerror = () => {
      ci++;
      if (ci < candidates.length) iconEl.src = candidates[ci];
      else iconEl.onerror = null;
    };
    iconEl.src = candidates[0];

    chipsEl.textContent = '';
    const matches = [].concat(m.matches || [], (m.includes || []).filter((p) => Core && Core.validPattern(p)));
    chipsEl.append(chip(matches.length + ' @match'));
    const world = m.world === 'MAIN' ? tr('Página (MAIN)') : tr('Aislado');
    chipsEl.append(chip(trFmt('mundo: {0}', world), 'violet'));
    chipsEl.append(chip('@run-at ' + String(m.runAt || 'document_start').replace(/_/g, '-')));
    for (const mt of matches.slice(0, 8)) chipsEl.append(chip(mt));
    if (matches.length > 8) chipsEl.append(chip(trFmt('+{0} más', matches.length - 8)));
    if (m.grants && m.grants.length) chipsEl.append(chip(m.grants.join(', '), 'ok'));
    if (m.connects && m.connects.length) chipsEl.append(chip('@connect: ' + m.connects.join(', ')));
    if (m.reqs && m.reqs.length) chipsEl.append(chip('@require ×' + m.reqs.length));
    if (m.resources && m.resources.length) chipsEl.append(chip('@resource ×' + m.resources.length));
    if (m.tags && m.tags.length) chipsEl.append(chip('@tag ' + m.tags.join(', ')));

    warningsEl.textContent = '';
    warningsEl.hidden = true;
    const notes = [];
    for (const line of m.errors || []) notes.push('✖ ' + line);
    for (const a of m.antifeatures || []) notes.push('⚠ ' + antifeatureLabel(a));
    for (const w of m.warnings || []) notes.push('⚠ ' + w);
    if (m.connects && m.connects.indexOf('*') !== -1) notes.push(tr('⚠ El script declara @connect * (puede acceder a cualquier dominio).'));
    if (notes.length) {
      warningsEl.hidden = false;
      for (const n of notes) {
        const div = document.createElement('div');
        div.textContent = n;
        warningsEl.append(div);
      }
    }

    const isRisky = (m.grants || []).some((g) => /^GM_|^GM\.|unsafeWindow/i.test(g)) || (m.connects || []).length > 0 || (m.reqs || []).length > 0;
    dangerEl.hidden = !isRisky;
    if (isRisky) {
      dangerEl.textContent = tr('Este userscript se ejecutará en las páginas que coincidan con sus @match y podrá usar las APIs que declara. Instálalo solo si confías en su origen.');
    }

    sourceEl.textContent = sourceText;
    sourceSizeEl.textContent = trFmt('{0} caracteres', sourceText.length.toLocaleString(installLang() === 'en' ? 'en' : installLang() === 'pt' ? 'pt-BR' : installLang() === 'fr' ? 'fr-FR' : installLang() === 'de' ? 'de-DE' : 'es'));
    originLinkEl.textContent = targetUrl;
    originLinkEl.href = targetUrl;
    const canInstall = m.ok === true && Array.isArray(m.matches) && m.matches.some((p) => Core && Core.validPattern(p));
    installBtn.disabled = !canInstall;
    if (!canInstall) {
      installBtn.title = tr('El script no tiene metadatos o @match válidos');
    }
  }

  async function install() {
    installBtn.disabled = true;
    cancelBtn.disabled = true;
    resultEl.hidden = false;
    resultEl.className = 'result ok';
    resultEl.textContent = tr('Instalando…');
    const res = await send({
      type: 'SD_SAVE_SCRIPT',
      payload: {
        source: sourceText,
        language: 'auto',
        fileName: fileNameFromUrl(targetUrl),
        sourceUrl: targetUrl,
        enabled: true
      }
    });
    if (!res || !res.ok) {
      resultEl.className = 'result error';
      resultEl.textContent = trFmt('No se pudo instalar: {0}', (res && res.errors && res.errors.join(' ')) || (res && res.error) || 'error');
      installBtn.disabled = false;
      cancelBtn.disabled = false;
      return;
    }
    resultEl.className = res.apiAvailable === false || res.registrationError ? 'result error' : 'result ok';
    const lines = [trFmt('Instalado «{0}» v{1}.', res.script.name, res.script.version)];
    if (res.apiAvailable === false) lines.push(tr('Falta activar «Permitir secuencias de comandos del usuario» en brave://extensions → Detalles de Tampermonkey.'));
    for (const w of res.warnings || []) lines.push('⚠ ' + w);
    if (res.registrationError) lines.push(trFmt('✖ Error al registrar: {0}', res.registrationError));
    resultEl.textContent = lines.join(' ');
    actionsEl.textContent = '';
    const openStudio = document.createElement('button');
    openStudio.className = 'btn';
    openStudio.type = 'button';
    openStudio.textContent = 'Abrir Studio';
    openStudio.addEventListener('click', () => send({ type: 'SD_OPEN_MANAGER' }));
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn btn-ghost';
    closeBtn.type = 'button';
    closeBtn.textContent = tr('Cerrar');
    closeBtn.addEventListener('click', () => window.close());
    actionsEl.append(openStudio, closeBtn);
  }

  cancelBtn.addEventListener('click', () => {
    if (history.length > 1) history.back();
    else window.close();
  });
  installBtn.addEventListener('click', install);

  (async () => {
    try {
      if (Core) {
        try {
          await Core.ready;
        } catch (_) {
          /* noop */
        }
      }
      applyInstallI18n();
      const params = new URLSearchParams(location.search);
      targetUrl = params.get('url') || '';
      if (!/^https?:\/\//i.test(targetUrl)) {
        showError(tr('URL no válida.'));
        return;
      }
      const fetched = await send({ type: 'SD_FETCH_TEXT', url: targetUrl });
      if (!fetched || !fetched.ok) {
        showError(trFmt('No se pudo descargar el script: {0}', (fetched && fetched.error) || tr('error de red')));
        return;
      }
      sourceText = String(fetched.text || '');
      if (Core && Core.available()) {
        metaInfo = Core.parseMeta(sourceText);
      } else {
        metaInfo = { ok: false, errors: [tr('El núcleo Blood no está disponible.')], warnings: [] };
      }
      if (!/==UserScript==/.test(sourceText)) {
        showError(tr('El archivo descargado no parece un userscript (no tiene cabecera // ==UserScript==).'));
        return;
      }
      renderCard();
    } catch (e) {
      showError(trFmt('Error inesperado: {0}', String((e && e.message) || e)));
    }
  })();
})();
