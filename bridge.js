// ScriptDeck — puente (mundo ISOLATED) para los scripts que corren en MAIN world.
// No lo usan los scripts en mundo aislado (esos hablan directo con chrome.runtime vía shim.js).
// Main world no tiene acceso a chrome.*, así que este puente reenvía al service worker
// las peticiones GM_xmlhttpRequest / GM_download / GM_openInTab y devuelve las respuestas.
(() => {
  'use strict';

  const META = globalThis.__SCRIPTDECK_META__ || { id: 'script' };
  const CH = 'scriptdeck:' + META.id;
  const pending = new Set(); // ids de peticiones GM_xhr / GM_download en curso

  function announceReady() {
    try {
      window.postMessage({ __scriptdeck: 'res', ch: CH, ready: true }, '*');
    } catch (_) {
      /* noop */
    }
  }

  function reportError(scope, err) {
    try {
      console.error('[ScriptDeck:' + META.id + '] ' + scope, err);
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
      reportError('bridge sendMessage', e);
      return false;
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__scriptdeck !== 'req' || data.ch !== CH) return;
    const msg = data.payload;
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'SD_HELLO':
        announceReady();
        return;
      case 'SD_XHR':
      case 'SD_DOWNLOAD': {
        if (msg.id) pending.add(msg.id);
        if (!forward(msg) && msg.id) {
          pending.delete(msg.id);
          // El shim de main world ya gestiona el fallo al no recibir respuesta;
          // le devolvemos un error inmediato.
          window.postMessage(
            {
              __scriptdeck: 'res',
              ch: CH,
              payload: {
                type: msg.type === 'SD_XHR' ? 'SD_XHR_RESULT' : 'SD_DOWNLOAD_DONE',
                id: msg.id,
                ok: false,
                error: 'bridge_not_connected'
              }
            },
            '*'
          );
        }
        return;
      }
      case 'SD_XHR_ABORT': {
        pending.delete(msg.id);
        forward(msg);
        return;
      }
      case 'SD_DOWNLOAD_ABORT': {
        pending.delete(msg.id);
        forward(msg);
        return;
      }
      default:
        forward(msg);
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type !== 'SD_XHR_RESULT' && msg.type !== 'SD_DOWNLOAD_DONE') return;
    if (!pending.has(msg.id)) return;
    pending.delete(msg.id);
    try {
      window.postMessage({ __scriptdeck: 'res', ch: CH, payload: msg }, '*');
    } catch (e) {
      reportError('bridge postMessage', e);
    }
  });

  // Si el script de main world carga después del puente, su SD_HELLO provoca otro announceReady().
  announceReady();
})();
