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

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__scriptdeck !== 'req') return;
    const ch = channelOf(data.ch);
    if (!ch) return;
    const msg = data.payload;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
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
