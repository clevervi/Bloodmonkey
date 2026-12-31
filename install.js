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
    tip.textContent = 'Puedes instalarlo manualmente desde el Studio (abrir gestor → Instalar desde URL…).';
    const btn = document.createElement('button');
    btn.className = 'btn';
    btn.type = 'button';
    btn.style.marginTop = '12px';
    btn.textContent = 'Abrir Studio';
    btn.addEventListener('click', () => send({ type: 'SD_OPEN_MANAGER' }));
    errorEl.append(p, tip, btn);
  }

  function antifeatureLabel(raw) {
    const s = String(raw || '').trim();
    const m = /^(ads|tracking|miner)\b\s*(.*)$/i.exec(s);
    if (!m) return 'Aviso: ' + s;
    const kind = m[1].toLowerCase() === 'ads' ? 'Publicidad' : m[1].toLowerCase() === 'tracking' ? 'Seguimiento' : 'Minería';
    return 'Contiene ' + kind + (m[2] ? ': ' + m[2] : '');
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
    if (m.author) by.push('por ' + m.author);
    if (m.copyright) by.push(m.copyright);
    if (m.namespace) by.push(m.namespace);
    bylineEl.textContent = by.join(' · ');
    descEl.textContent = m.description || 'Sin descripción.';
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
    const world = m.world === 'MAIN' ? 'Página (MAIN)' : 'Aislado';
    chipsEl.append(chip('mundo: ' + world, 'violet'));
    chipsEl.append(chip('@run-at ' + String(m.runAt || 'document_start').replace(/_/g, '-')));
    for (const mt of matches.slice(0, 8)) chipsEl.append(chip(mt));
    if (matches.length > 8) chipsEl.append(chip('+' + (matches.length - 8) + ' más'));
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
    if (m.connects && m.connects.indexOf('*') !== -1) notes.push('⚠ El script declara @connect * (puede acceder a cualquier dominio).');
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
      dangerEl.textContent = 'Este userscript se ejecutará en las páginas que coincidan con sus @match y podrá usar las APIs que declara. Instálalo solo si confías en su origen.';
    }

    sourceEl.textContent = sourceText;
    sourceSizeEl.textContent = sourceText.length.toLocaleString('es') + ' caracteres';
    originLinkEl.textContent = targetUrl;
    originLinkEl.href = targetUrl;
    const canInstall = m.ok === true && Array.isArray(m.matches) && m.matches.some((p) => Core && Core.validPattern(p));
    installBtn.disabled = !canInstall;
    if (!canInstall) {
      installBtn.title = 'El script no tiene metadatos o @match válidos';
    }
  }

  async function install() {
    installBtn.disabled = true;
    cancelBtn.disabled = true;
    resultEl.hidden = false;
    resultEl.className = 'result ok';
    resultEl.textContent = 'Instalando…';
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
      resultEl.textContent = 'No se pudo instalar: ' + ((res && res.errors && res.errors.join(' ')) || (res && res.error) || 'error');
      installBtn.disabled = false;
      cancelBtn.disabled = false;
      return;
    }
    resultEl.className = res.apiAvailable === false || res.registrationError ? 'result error' : 'result ok';
    const lines = ['Instalado «' + res.script.name + '» v' + res.script.version + '.'];
    if (res.apiAvailable === false) lines.push('Falta activar «Permitir secuencias de comandos del usuario» en brave://extensions → Detalles de Tampermonkey.');
    for (const w of res.warnings || []) lines.push('⚠ ' + w);
    if (res.registrationError) lines.push('✖ Error al registrar: ' + res.registrationError);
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
    closeBtn.textContent = 'Cerrar';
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
      const params = new URLSearchParams(location.search);
      targetUrl = params.get('url') || '';
      if (!/^https?:\/\//i.test(targetUrl)) {
        showError('URL no válida.');
        return;
      }
      if (Core) {
        try {
          await Core.ready;
        } catch (_) {
          /* noop */
        }
      }
      const fetched = await send({ type: 'SD_FETCH_TEXT', url: targetUrl });
      if (!fetched || !fetched.ok) {
        showError('No se pudo descargar el script: ' + ((fetched && fetched.error) || 'error de red'));
        return;
      }
      sourceText = String(fetched.text || '');
      if (Core && Core.available()) {
        metaInfo = Core.parseMeta(sourceText);
      } else {
        metaInfo = { ok: false, errors: ['El núcleo Blood no está disponible.'], warnings: [] };
      }
      if (!/==UserScript==/.test(sourceText)) {
        showError('El archivo descargado no parece un userscript (no tiene cabecera // ==UserScript==).');
        return;
      }
      renderCard();
    } catch (e) {
      showError('Error inesperado: ' + String((e && e.message) || e));
    }
  })();
})();
