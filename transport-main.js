// Bloodmonkey — adaptador de transporte para scripts en MAIN world.
// Habla por window.postMessage con bridge.js (content script ISOLATED), que reenvía las
// peticiones al service worker y devuelve las respuestas/eventos.
(() => {
  'use strict';

  const META = globalThis.__SCRIPTDECK_META__ || { id: 'script' };
  const CH = 'scriptdeck:' + META.id;
  const pending = new Map(); // id -> resolve
  const pushHandlers = [];
  let seq = 0;

  function onPush(fn) {
    if (typeof fn === 'function') pushHandlers.push(fn);
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.__scriptdeck !== 'res') return;

    if (data.type === 'SD_REPLY' && data.id !== undefined && pending.has(data.id)) {
      const p = pending.get(data.id);
      pending.delete(data.id);
      if (data.ok) p.resolve(data.result === undefined ? { ok: true } : data.result);
      else p.resolve({ ok: false, error: data.error || 'error' });
      return;
    }

    if (data.payload && typeof data.payload === 'object') {
      if (data.ch && data.ch !== CH) return;
      for (const h of pushHandlers) {
        try {
          h(data.payload);
        } catch (_) {
          /* noop */
        }
      }
    }
  });

  function request(type, payload) {
    return new Promise((resolve) => {
      const msg = Object.assign({}, payload || {}, { type });
      const id = msg.id !== undefined && msg.id !== null ? msg.id : 'r:' + META.id + ':' + Date.now().toString(36) + ':' + ++seq;
      msg.id = id;
      msg.sdScriptId = META.id;
      if (msg.sdToken === undefined) msg.sdToken = META.token || '';
      pending.set(id, { resolve });
      try {
        window.postMessage({ __scriptdeck: 'req', ch: CH, expectsReply: true, payload: msg }, '*');
      } catch (e) {
        pending.delete(id);
        resolve({ ok: false, error: String((e && e.message) || e) });
      }
    });
  }

  function send(type, payload) {
    request(type, payload);
  }

  globalThis.__SCRIPTDECK_ADAPTER__ = { name: 'main', request, send, onPush, isMain: true };
})();
