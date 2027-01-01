// Bloodmonkey — puente genérico (content script ISOLATED) para los userscripts que corren
// en MAIN world. Recibe peticiones de transport-main.js por window.postMessage, las reenvía
// al service worker (que responde por sendResponse) y devuelve la respuesta por postMessage.
// También reenvía al mundo de la página los eventos push que llegan del SW con canal `ch`.
(() => {
  'use strict';

  const CHANNEL_PREFIX = 'scriptdeck:';

  function channelOf(value) {
    return typeof value === 'string' && value.indexOf(CHANNEL_PREFIX) === 0 ? value : null;
  }

  function scriptIdOf(ch) {
    return ch.slice(CHANNEL_PREFIX.length) || 'script';
  }

  function postReply(ch, id, ok, resultOrError) {
    try {
      if (ok) window.postMessage({ __scriptdeck: 'res', ch, type: 'SD_REPLY', id, ok: true, result: resultOrError }, '*');
      else window.postMessage({ __scriptdeck: 'res', ch, type: 'SD_REPLY', id, ok: false, error: String(resultOrError || 'error') }, '*');
    } catch (_) {
      /* noop */
    }
  }

  function postPush(ch, payload) {
    try {
      window.postMessage({ __scriptdeck: 'res', ch, payload }, '*');
    } catch (_) {
      /* noop */
    }
  }

  // Solo se reenvían las APIs que necesitan los userscripts (defensa en profundidad: el service worker
  // además exige el tipo, el remitente y el token del script). Un mensaje de la página con otro tipo
  // (p. ej. SD_SAVE_SETTINGS, SD_EXPORT_ALL) se descarta aquí y no llega al service worker.
  const SCRIPT_ROUTES = Object.assign(Object.create(null), {
    SD_XHR: 1,
    SD_XHR_ABORT: 1,
    SD_DOWNLOAD: 1,
    SD_DOWNLOAD_ABORT: 1,
    SD_OPEN_TAB: 1,
    SD_TAB_CLOSE: 1,
    SD_TAB_CLOSE_BY_OWNER: 1,
    SD_TAB_FOCUS: 1,
    SD_TAB_GET: 1,
    SD_TAB_SAVE: 1,
    SD_TAB_GET_ALL: 1,
    SD_NOTIFY: 1,
    SD_MENU_REGISTER: 1,
    SD_MENU_UNREGISTER: 1,
    SD_AUDIO_SET_MUTE: 1,
    SD_AUDIO_GET_STATE: 1,
    SD_AUDIO_ADD_LISTENER: 1,
    SD_AUDIO_REMOVE_LISTENER: 1,
    SD_COOKIE_LIST: 1,
    SD_COOKIE_SET: 1,
    SD_COOKIE_DELETE: 1,
    SD_GM_SYNC: 1,
    SD_MSG_REGISTER: 1,
    SD_MSG_PUBLISH: 1,
    SD_MSG_DIRECT: 1,
    SD_SCRIPT_RUN: 1,
    SD_SCRIPT_TIME: 1
  });

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__scriptdeck !== 'req') return;
    const ch = channelOf(data.ch);
    if (!ch) return;
    const msg = data.payload;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    if (SCRIPT_ROUTES[msg.type] !== 1) {
      // Tipo no permitido para usuarioscripts: se responde «forbidden» (si se espera respuesta) y no se reenvía.
      if (data.expectsReply && msg.id !== undefined && msg.id !== null) postReply(ch, msg.id, true, { ok: false, error: 'forbidden' });
      return;
    }
    if (msg.id === undefined || msg.id === null) {
      msg.id = 'req:' + Date.now().toString(36) + ':' + Math.random().toString(36).slice(2, 8);
    }
    const outgoing = Object.assign({}, msg, {
      sdScriptId: scriptIdOf(ch),
      sdChannel: ch
    });
    let p;
    try {
      p = chrome.runtime.sendMessage(outgoing);
    } catch (e) {
      if (data.expectsReply) postReply(ch, msg.id, false, String((e && e.message) || e));
      return;
    }
    if (!data.expectsReply) {
      if (p && typeof p.catch === 'function') p.catch(() => {});
      return;
    }
    Promise.resolve(p).then(
      (result) => postReply(ch, msg.id, true, result === undefined ? { ok: true } : result),
      (err) => postReply(ch, msg.id, false, String((err && err.message) || err))
    );
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    const ch = channelOf(msg.ch);
    if (!ch) return;
    postPush(ch, msg);
  });
})();
