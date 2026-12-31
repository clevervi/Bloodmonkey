// ScriptDeck — puente genérico (content script en ISOLATED) para los userscripts que
// corren en MAIN world. Los scripts en MAIN no ven chrome.runtime, así que shim-main.js
// les habla por window.postMessage y este puente reenvía al service worker las
// peticiones (GM_xmlhttpRequest / GM_download / GM_openInTab...) y devuelve las respuestas.
//
// El canal es `scriptdeck:<id>`; el id del script viaja en cada mensaje, así que un
// único bridge.js fijo sirve para todos los scripts dinámicos registrados en MAIN.
(() => {
  'use strict';

  const CHANNEL_PREFIX = 'scriptdeck:';
  const LEGACY_CHANNEL = 'scriptdeck:script';
  const pending = new Map(); // id de petición -> canal de respuesta

  function channelOf(value) {
    if (typeof value !== 'string' || value.indexOf(CHANNEL_PREFIX) !== 0) return null;
    return value;
  }

  function scriptIdOf(ch) {
    return ch.slice(CHANNEL_PREFIX.length) || 'script';
  }

  function postResult(ch, payload) {
    try {
      window.postMessage({ __scriptdeck: 'res', ch, payload }, '*');
    } catch (_) {
      /* noop */
    }
  }

  function reportError(scope, err) {
    try {
      console.error('[ScriptDeck bridge] ' + scope, err);
    } catch (_) {
      /* noop */
    }
  }

  function forward(msg) {
    try {
      const p = chrome.runtime.sendMessage(msg);
      if (p && typeof p.then === 'function') p.catch(() => {});
      return true;
    } catch (e) {
      reportError('sendMessage', e);
      return false;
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
    const legacy = ch === LEGACY_CHANNEL;

    switch (msg.type) {
      case 'SD_HELLO':
        postResult(ch, { ready: true });
        return;
      case 'SD_XHR':
      case 'SD_DOWNLOAD': {
        const outgoing = Object.assign({}, msg, {
          sdScriptId: legacy ? 'script' : scriptIdOf(ch),
          sdChannel: ch
        });
        if (msg.id) pending.set(msg.id, ch);
        if (!forward(outgoing) && msg.id) {
          pending.delete(msg.id);
          postResult(ch, {
            type: msg.type === 'SD_XHR' ? 'SD_XHR_RESULT' : 'SD_DOWNLOAD_DONE',
            id: msg.id,
            ok: false,
            error: 'bridge_not_connected'
          });
        }
        return;
      }
      case 'SD_OPEN_TAB':
      case 'SD_XHR_ABORT':
      case 'SD_DOWNLOAD_ABORT':
      default:
        forward(Object.assign({}, msg, {
          sdScriptId: legacy ? 'script' : scriptIdOf(ch),
          sdChannel: ch
        }));
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type !== 'SD_XHR_RESULT' && msg.type !== 'SD_DOWNLOAD_DONE') return;
    const ch = pending.get(msg.id);
    if (!ch) return;
    pending.delete(msg.id);
    postResult(ch, msg);
  });

  // Aviso de puente listo para cualquier script MAIN que ya estuviera escuchando
  // (el canal '*' lo acepta cualquier shim-main; el saludo SD_HELLO cubre el caso inverso).
  try {
    window.postMessage({ __scriptdeck: 'res', ch: '*', ready: true }, '*');
  } catch (_) {
    /* noop */
  }
})();
