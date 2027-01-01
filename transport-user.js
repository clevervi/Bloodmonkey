// Bloodmonkey — adaptador de transporte para scripts en el mundo USER_SCRIPT.
// Usa chrome.runtime.sendMessage (promesa) contra onUserScriptMessage del SW y
// chrome.runtime.onMessage para los eventos push (progreso XHR, notificaciones, menú...).
(() => {
  'use strict';

  const META = globalThis.__SCRIPTDECK_META__ || { id: 'script' };
  const rt = typeof chrome !== 'undefined' && chrome.runtime ? chrome.runtime : null;
  const pushHandlers = [];
  let seq = 0;
  const INSTANCE = 'tampermonkey:' + (META.id || 'script') + '.' + Math.random().toString(36).slice(2, 8);
  globalThis.__SCRIPTDECK_INSTANCE__ = INSTANCE;

  function onPush(fn) {
    if (typeof fn === 'function') pushHandlers.push(fn);
  }

  if (rt && rt.onMessage) {
    try {
      rt.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== 'object') return;
        for (const h of pushHandlers) {
          try {
            h(msg);
          } catch (_) {
            /* noop */
          }
        }
      });
    } catch (_) {
      /* noop */
    }
  }

  function request(type, payload) {
    return new Promise((resolve) => {
      const msg = Object.assign({}, payload || {}, { type });
      if (msg.id === undefined || msg.id === null) {
        msg.id = 'r:' + META.id + ':' + Date.now().toString(36) + ':' + ++seq;
      }
      msg.sdScriptId = META.id;
      if (msg.sdToken === undefined) msg.sdToken = META.token || '';
      if (msg.sdInstance === undefined) msg.sdInstance = INSTANCE;
      if (!rt || typeof rt.sendMessage !== 'function') {
        resolve({ ok: false, error: 'sin_mensajeria' });
        return;
      }
      try {
        Promise.resolve(rt.sendMessage(msg)).then(
          (res) => resolve(res === undefined ? { ok: true } : res),
          (err) => resolve({ ok: false, error: String((err && err.message) || err) })
        );
      } catch (e) {
        resolve({ ok: false, error: String((e && e.message) || e) });
      }
    });
  }

  function send(type, payload) {
    request(type, payload);
  }

  globalThis.__SCRIPTDECK_ADAPTER__ = { name: 'user', request, send, onPush, isMain: false };
})();
