// Bloodmonkey — implementación de APIs GM_* / GM.* compartida por todos los mundos.
// Se antepone al userscript junto con un adaptador de transporte (transport-user.js en
// USER_SCRIPT o transport-main.js + bridge.js en MAIN), que expone globalThis.__SCRIPTDECK_ADAPTER__.
// El adaptador solo tiene: request(type, payload) -> Promise<resultado>, send(type, payload) y onPush(fn).
(() => {
  'use strict';

  const ADAPTER = globalThis.__SCRIPTDECK_ADAPTER__ || {
    name: 'none',
    request: () => Promise.resolve({ ok: false, error: 'sin_transporte' }),
    send: () => {},
    onPush: () => {}
  };
  const META = globalThis.__SCRIPTDECK_META__ || {
    id: 'script',
    name: 'Userscript',
    version: '0.0.0',
    description: '',
    matches: [],
    grants: [],
    runAt: 'document_start'
  };
  const g = globalThis;

  // Sincroniza una instantánea del almacenamiento GM del script con el service worker
  // (visor de Storage en el Studio y respaldo/exportación).
  function __sdSyncGm() {
    try {
      const values = {};
      const keys = typeof g.GM_listValues === 'function' ? g.GM_listValues() : [];
      for (const k of keys) values[k] = g.GM_getValue(k, null);
      ADAPTER.send('SD_GM_SYNC', { origin: String(location.origin || ''), values: values });
    } catch (_) {
      /* noop */
    }
  }

  function reportError(scope, err) {
    try {
      console.error('[Bloodmonkey:' + META.id + '] ' + scope, err);
    } catch (_) {
      /* noop */
    }
  }

  // ---------------------------------------------------------------------------
  // Almacenamiento GM (síncrono, respaldado por localStorage del origen)
  // ---------------------------------------------------------------------------
  const NS = '__scriptdeck_gm__:' + META.id + ':';
  const mem = new Map();
  const listeners = new Map(); // key -> Map<id, fn>
  let nextListenerId = 1;

  const LS_OK = (() => {
    try {
      localStorage.getItem(NS);
      return true;
    } catch (_) {
      return false;
    }
  })();

  // Cifrado en reposo de los valores GM: el localStorage del origen lo comparte la pagina, asi que los
  // valores se guardan cifrados con una clave que solo conoce este script (META.token, visible unicamente
  // en su mundo aislado). Formato: 'sdg1:' + nonce(hex 16) + ':' + mac(hex 16) + ':' + base64(cifrado).
  // Cifrado: SHA-256 en modo contador; MAC: SHA-256(clave + sep + nonce + cifrado) truncado a 8 bytes.
  // Si la pagina altera el valor guardado el MAC no cuadra y el valor se ignora. Los valores en claro de
  // versiones anteriores (sin prefijo 'sdg1:') se siguen leyendo y se cifran en la siguiente escritura.
  const GM_KEY = String(META.token || META.id || '');
  const CRYPTO_OK = (() => {
    try {
      return typeof TextEncoder !== 'undefined' && typeof TextDecoder !== 'undefined' && typeof btoa === 'function' && typeof atob === 'function' && typeof Uint8Array !== 'undefined';
    } catch (_) {
      return false;
    }
  })();
  const SHA_K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
  function sha256(bytes) {
    const n = bytes.length;
    const total = ((n + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(total);
    buf.set(bytes, 0);
    buf[n] = 0x80;
    const bits = n * 8;
    buf[total - 4] = (bits >>> 24) & 255;
    buf[total - 3] = (bits >>> 16) & 255;
    buf[total - 2] = (bits >>> 8) & 255;
    buf[total - 1] = bits & 255;
    const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    const W = new Array(64);
    for (let off = 0; off < total; off += 64) {
      for (let i = 0; i < 16; i++) {
        const j = off + i * 4;
        W[i] = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) | 0;
      }
      for (let i = 16; i < 64; i++) {
        const w15 = W[i - 15];
        const w2 = W[i - 2];
        const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
        const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA_K[i] + W[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }
    const out = new Uint8Array(32);
    for (let i = 0; i < 8; i++) {
      out[i * 4] = (H[i] >>> 24) & 255;
      out[i * 4 + 1] = (H[i] >>> 16) & 255;
      out[i * 4 + 2] = (H[i] >>> 8) & 255;
      out[i * 4 + 3] = H[i] & 255;
    }
    return out;
  }
  function utf8Bytes(str) {
    return new TextEncoder().encode(String(str));
  }
  function u8Hex(u) {
    let s = '';
    for (let i = 0; i < u.length; i++) s += (u[i] < 16 ? '0' : '') + u[i].toString(16);
    return s;
  }
  function hexU8(h) {
    const n = Math.floor(h.length / 2);
    const u = new Uint8Array(n);
    for (let i = 0; i < n; i++) u[i] = parseInt(h.substr(i * 2, 2), 16) || 0;
    return u;
  }
  function u8B64(u) {
    let s = '';
    for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return btoa(s);
  }
  function b64U8(b) {
    const s = atob(b);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  let GM_KEY_BYTES = null;
  function gmKeystream(nonce, len) {
    if (!GM_KEY_BYTES) GM_KEY_BYTES = utf8Bytes(GM_KEY + '\\u0002');
    const out = new Uint8Array(len);
    const seed = new Uint8Array(GM_KEY_BYTES.length + nonce.length + 4);
    seed.set(GM_KEY_BYTES, 0);
    seed.set(nonce, GM_KEY_BYTES.length);
    let off = 0;
    let ctr = 0;
    while (off < len) {
      seed[seed.length - 4] = (ctr >>> 24) & 255;
      seed[seed.length - 3] = (ctr >>> 16) & 255;
      seed[seed.length - 2] = (ctr >>> 8) & 255;
      seed[seed.length - 1] = ctr & 255;
      const h = sha256(seed);
      const n = Math.min(32, len - off);
      for (let i = 0; i < n; i++) out[off + i] = h[i];
      off += n;
      ctr++;
    }
    return out;
  }
  function gmMac(nonce, ct) {
    const pre = utf8Bytes(GM_KEY + '\\u0003');
    const buf = new Uint8Array(pre.length + nonce.length + ct.length);
    buf.set(pre, 0);
    buf.set(nonce, pre.length);
    buf.set(ct, pre.length + nonce.length);
    return sha256(buf).slice(0, 8);
  }
  function gmProtect(raw) {
    if (!CRYPTO_OK) return null;
    try {
      const pt = utf8Bytes(raw);
      const nonce = new Uint8Array(8);
      try {
        crypto.getRandomValues(nonce);
      } catch (_) {
        for (let i = 0; i < 8; i++) nonce[i] = Math.floor(Math.random() * 256);
      }
      const ks = gmKeystream(nonce, pt.length);
      const ct = new Uint8Array(pt.length);
      for (let i = 0; i < pt.length; i++) ct[i] = pt[i] ^ ks[i];
      const mac = gmMac(nonce, ct);
      return 'sdg1:' + u8Hex(nonce) + ':' + u8Hex(mac) + ':' + u8B64(ct);
    } catch (_) {
      return null;
    }
  }
  function gmUnprotect(stored) {
    if (typeof stored !== 'string') return null;
    if (!CRYPTO_OK) return stored; // sin APIs de cifrado: se guarda y lee en claro (respaldo)
    if (stored.indexOf('sdg1:') !== 0) return null; // solo se aceptan valores cifrados y con MAC válido
    try {
      const parts = stored.split(':');
      if (parts.length !== 4) return null;
      const nonce = hexU8(parts[1]);
      const mac = hexU8(parts[2]);
      const ct = b64U8(parts[3]);
      if (nonce.length !== 8 || mac.length !== 8) return null;
      const exp = gmMac(nonce, ct);
      let diff = 0;
      for (let i = 0; i < 8; i++) diff |= mac[i] ^ exp[i];
      if (diff !== 0) return null;
      const ks = gmKeystream(nonce, ct.length);
      const pt = new Uint8Array(ct.length);
      for (let i = 0; i < ct.length; i++) pt[i] = ct[i] ^ ks[i];
      return new TextDecoder().decode(pt);
    } catch (_) {
      return null;
    }
  }


  function rawGet(key) {
    if (LS_OK) {
      try {
        const stored = localStorage.getItem(NS + key);
        if (stored !== null) {
          const raw = gmUnprotect(stored);
          if (raw !== null) return raw;
          // almacenado alterado o ilegible (MAC incorrecto): se ignora y se usa la caché en memoria
        }
      } catch (_) {
        /* noop */
      }
    }
    return mem.has(key) ? mem.get(key) : null;
  }

  function rawSet(key, raw) {
    if (raw === null) {
      mem.delete(key);
      if (LS_OK) {
        try {
          localStorage.removeItem(NS + key);
        } catch (_) {
          /* noop */
        }
      }
    } else {
      mem.set(key, raw);
      if (LS_OK) {
        try {
          const prot = gmProtect(raw);
          localStorage.setItem(NS + key, prot === null ? raw : prot);
        } catch (_) {
          /* noop */
        }
      }
    }
  }

  function decode(raw) {
    if (raw === null || raw === undefined) return undefined;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return raw;
    }
  }

  function encode(value) {
    try {
      const s = JSON.stringify(value);
      return s === undefined ? 'null' : s;
    } catch (_) {
      return JSON.stringify(String(value));
    }
  }


  // Migración de los valores GM en claro de versiones anteriores (≤ 2.38): el localStorage los guardaba tal
  // cual. Al iniciar el script, cada clave heredada del origen se cifra usando el espejo de confianza del
  // service worker (META.gmLegacy) si lo hay; a partir de aquí solo se aceptan valores con formato 'sdg1:'.
  (function () {
    if (!LS_OK || !CRYPTO_OK) return;
    try {
      const all = META.gmLegacy;
      const legacy = all && typeof all === 'object' ? all[String(location.origin || '')] : null;
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || k.indexOf(NS) !== 0) continue;
        const stored = localStorage.getItem(k);
        if (stored === null || stored.indexOf('sdg1:') === 0) continue;
        const key = k.slice(NS.length);
        // Solo se migran claves que el service worker conoce (espejo de confianza): un texto en claro puesto
        // por la página no se convierte en valor válido.
        if (!legacy || !Object.prototype.hasOwnProperty.call(legacy, key)) continue;
        const enc = gmProtect(encode(legacy[key]));
        if (enc) localStorage.setItem(k, enc);
      }
    } catch (_) {
      /* noop */
    }
  })();

  function notifyLocal(key, oldRaw, newRaw) {
    const map = listeners.get(key);
    if (!map) return;
    const oldV = decode(oldRaw);
    const newV = decode(newRaw);
    map.forEach((fn) => {
      try {
        fn(key, oldV, newV, false);
      } catch (e) {
        reportError('GM_addValueChangeListener', e);
      }
    });
  }

  g.GM_getValue = function (key, defaultValue) {
    const raw = rawGet(String(key));
    return raw === null ? defaultValue : decode(raw);
  };

  g.GM_setValue = function (key, value) {
    key = String(key);
    const oldRaw = rawGet(key);
    const newRaw = encode(value);
    rawSet(key, newRaw);
    if (oldRaw !== newRaw) notifyLocal(key, oldRaw, newRaw);
    if (oldRaw !== newRaw) __sdSyncGm();
    return value;
  };

  g.GM_deleteValue = function (key) {
    key = String(key);
    const oldRaw = rawGet(key);
    if (oldRaw === null) return;
    rawSet(key, null);
    notifyLocal(key, oldRaw, null);
    __sdSyncGm();
  };

  g.GM_listValues = function () {
    const out = [];
    if (LS_OK) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf(NS) === 0) out.push(k.slice(NS.length));
        }
      } catch (_) {
        /* noop */
      }
    }
    mem.forEach((_v, k) => {
      if (out.indexOf(k) === -1) out.push(k);
    });
    return out;
  };

  g.GM_setValues = function (values) {
    if (!values || typeof values !== 'object') return;
    for (const k of Object.keys(values)) {
      g.GM_setValue(k, values[k]);
    }
    __sdSyncGm();
  };

  g.GM_getValues = function (keysOrDefaults) {
    const out = {};
    if (Array.isArray(keysOrDefaults)) {
      for (const k of keysOrDefaults) {
        const key = String(k);
        const raw = rawGet(key);
        if (raw !== null) out[key] = decode(raw);
      }
      return out;
    }
    if (keysOrDefaults && typeof keysOrDefaults === 'object') {
      for (const k of Object.keys(keysOrDefaults)) {
        const raw = rawGet(k);
        out[k] = raw !== null ? decode(raw) : keysOrDefaults[k];
      }
      return out;
    }
    return out;
  };

  g.GM_deleteValues = function (keys) {
    if (!Array.isArray(keys)) return;
    for (const k of keys) g.GM_deleteValue(String(k));
    __sdSyncGm();
  };

  g.GM_addValueChangeListener = function (key, fn) {
    key = String(key);
    const id = nextListenerId++;
    if (!listeners.has(key)) listeners.set(key, new Map());
    listeners.get(key).set(id, fn);
    return id;
  };

  g.GM_removeValueChangeListener = function (id) {
    for (const map of listeners.values()) {
      if (map.delete(id)) return;
    }
  };

  window.addEventListener('storage', (event) => {
    if (!event.key || event.key.indexOf(NS) !== 0) return;
    const key = event.key.slice(NS.length);
    const map = listeners.get(key);
    if (!map) return;
    const oldRaw = event.oldValue === null || event.oldValue === undefined ? null : gmUnprotect(event.oldValue);
    const newRaw = event.newValue === null || event.newValue === undefined ? null : gmUnprotect(event.newValue);
    if (event.newValue !== null && event.newValue !== undefined && newRaw === null) return; // valor alterado
    const oldV = decode(oldRaw);
    const newV = decode(newRaw);
    map.forEach((fn) => {
      try {
        fn(key, oldV, newV, true);
      } catch (e) {
        reportError('GM_addValueChangeListener (remoto)', e);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Utilidades DOM / portapapeles / log
  // ---------------------------------------------------------------------------
  g.GM_addStyle = function (css) {
    const style = document.createElement('style');
    style.textContent = String(css);
    (document.head || document.documentElement).appendChild(style);
    return style;
  };

  g.GM_addElement = function (parentOrTag, tagOrAttrs, maybeAttrs) {
    try {
      let parent = null;
      let tag;
      let attrs;
      if (typeof parentOrTag === 'string') {
        tag = parentOrTag;
        attrs = tagOrAttrs || {};
      } else {
        parent = parentOrTag;
        tag = tagOrAttrs;
        attrs = maybeAttrs || {};
      }
      if (!tag || typeof tag !== 'string') return null;
      const el = document.createElement(tag);
      for (const k of Object.keys(attrs)) {
        const v = attrs[k];
        if (v === undefined || v === null) continue;
        if (k === 'textContent' || (k === 'text' && tag === 'script')) {
          el.textContent = String(v);
        } else if (k === 'innerHTML') {
          el.innerHTML = String(v);
        } else if (k === 'style' && typeof v === 'object') {
          Object.assign(el.style, v);
        } else {
          try {
            el.setAttribute(k, String(v));
          } catch (_) {
            el[k] = v;
          }
        }
      }
      const dest = parent || document.head || document.documentElement || document.body;
      if (dest) dest.appendChild(el);
      return el;
    } catch (e) {
      reportError('GM_addElement', e);
      return null;
    }
  };

  function fallbackCopy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      (document.body || document.documentElement).appendChild(ta);
      ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      ta.remove();
      if (!ok) throw new Error('execCommand("copy") devolvió false');
    } catch (e) {
      reportError('GM_setClipboard', e);
    }
  }

  g.GM_setClipboard = function (data, info, cb) {
    const text = String(data);
    const done = typeof cb === 'function' ? cb : null;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(
          () => {
            if (done) done();
          },
          () => {
            fallbackCopy(text);
            if (done) done();
          }
        );
        return;
      }
    } catch (_) {
      /* noop */
    }
    fallbackCopy(text);
    if (done) done();
  };

  g.GM_log = function () {
    try {
      const args = Array.prototype.slice.call(arguments);
      console.log.apply(console, ['[Bloodmonkey:' + META.name + ']'].concat(args));
    } catch (_) {
      /* noop */
    }
  };

  // ---------------------------------------------------------------------------
  // Recursos (@resource)
  // ---------------------------------------------------------------------------
  function b64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function bytesToB64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  const resourceTextCache = new Map();
  g.GM_getResourceURL = function (name) {
    const data = META.resourceData || {};
    if (!Object.prototype.hasOwnProperty.call(data, name)) {
      throw new Error('Recurso no encontrado: ' + name);
    }
    const mimes = META.resourceMime || {};
    return 'data:' + (mimes[name] || 'application/octet-stream') + ';base64,' + data[name];
  };
  g.GM_getResourceText = function (name) {
    if (resourceTextCache.has(name)) return resourceTextCache.get(name);
    const data = META.resourceData || {};
    if (!Object.prototype.hasOwnProperty.call(data, name)) {
      throw new Error('Recurso no encontrado: ' + name);
    }
    const bytes = b64ToBytes(data[name]);
    let text = '';
    try {
      text = new TextDecoder('utf-8').decode(bytes);
    } catch (_) {
      text = atob(data[name]);
    }
    resourceTextCache.set(name, text);
    return text;
  };

  // ---------------------------------------------------------------------------
  // Mensajería con el service worker (request/response + eventos push)
  // ---------------------------------------------------------------------------
  const pendingXhr = new Map();
  const pendingNotif = new Map();
  const pendingTabCb = new Map();
  const menuCommands = new Map();
  const audioListeners = new Map();
  let seq = 0;
  let notifSeq = 0;
  let menuSeq = 0;
  let audioSeq = 0;

  function makeId(prefix) {
    return prefix + ':' + META.id + ':' + Date.now().toString(36) + ':' + ++seq;
  }

  ADAPTER.onPush((msg) => {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'SD_MSG_EVENT') {
      try {
        const ev = new Event('tampermonkey:message');
        Object.defineProperty(ev, 'source', { value: String(msg.from || '') });
        Object.defineProperty(ev, 'data', { value: msg.data === undefined ? null : msg.data });
        g.window.dispatchEvent(ev);
      } catch (_) {
        /* noop */
      }
      return;
    }

    if (msg.type === 'SD_NATIVE_DOWNLOAD' && msg.id) {
      // Descarga «Nativo» (Modo de Descarga): la página pulsa un <a download> con la data URL recibida.
      try {
        const a = document.createElement('a');
        a.href = String(msg.url || '');
        a.download = String(msg.name || 'download');
        a.rel = 'noopener';
        a.style.display = 'none';
        (document.body || document.documentElement).append(a);
        a.click();
        setTimeout(() => {
          try {
            a.remove();
          } catch (_) {
            /* noop */
          }
        }, 1500);
      } catch (_) {
        /* noop */
      }
      return;
    }

    if (msg.type === 'SD_XHR_PROGRESS') {
      const entry = pendingXhr.get(msg.id);
      const details = entry && entry.details ? entry.details : entry;
      if (!details) return;
      if (typeof details.onprogress === 'function') {
        try {
          details.onprogress({
            loaded: msg.loaded || 0,
            total: msg.total || 0,
            lengthComputable: !!msg.lengthComputable,
            readyState: 3
          });
        } catch (e) {
          reportError('GM_xmlhttpRequest onprogress', e);
        }
      }
      return;
    }

    if (msg.type === 'SD_NOTIFY_EVENT') {
      const entry = pendingNotif.get(msg.id);
      if (!entry) return;
      if (msg.event === 'click') {
        let prevented = false;
        try {
          if (typeof entry.onclick === 'function') {
            entry.onclick({
              preventDefault() {
                prevented = true;
              },
              stopPropagation() {},
              target: null
            });
          }
        } catch (e) {
          reportError('GM_notification onclick', e);
        }
        pendingNotif.delete(msg.id);
        if (!prevented && entry.url) {
          ADAPTER.send('SD_OPEN_TAB', { url: entry.url, active: true });
        }
        try {
          if (typeof entry.ondone === 'function') entry.ondone({ byUser: true });
        } catch (e) {
          reportError('GM_notification ondone', e);
        }
      } else {
        pendingNotif.delete(msg.id);
        try {
          if (typeof entry.ondone === 'function') entry.ondone({ byUser: false });
        } catch (e) {
          reportError('GM_notification ondone', e);
        }
      }
      return;
    }

    if (msg.type === 'SD_MENU_CLICK') {
      const cmd = menuCommands.get(msg.cmdId);
      if (!cmd) return;
      try {
        cmd.callback({
          type: 'click',
          preventDefault() {},
          stopPropagation() {},
          target: null,
          currentTarget: null
        });
      } catch (e) {
        reportError('GM_registerMenuCommand callback', e);
      }
      return;
    }

    if (msg.type === 'SD_AUDIO_EVENT') {
      const fn = audioListeners.get(msg.listenerId);
      if (!fn) return;
      try {
        fn({ muted: msg.muted === undefined || msg.muted === false ? false : msg.muted, audible: !!msg.audible });
      } catch (e) {
        reportError('GM_audio listener', e);
      }
      return;
    }
  });

  // ---------------------------------------------------------------------------
  // GM_openInTab / GM_download / GM_xmlhttpRequest
  // ---------------------------------------------------------------------------
  g.GM_openInTab = function (url, options) {
    let active = true;
    let insert = false;
    let setParent = false;
    if (typeof options === 'boolean') active = options;
    else if (options && typeof options === 'object') {
      active = options.active !== false;
      insert = !!options.insert;
      setParent = !!options.setParent;
    }
    const reqId = makeId('tab');
    ADAPTER.request('SD_OPEN_TAB', { id: reqId, url: String(url), active, insert, setParent }).catch(() => {});
    const handle = {
      closed: false,
      close() {
        if (handle.closed) return;
        handle.closed = true;
        ADAPTER.send('SD_TAB_CLOSE_BY_OWNER', { id: reqId });
      },
      onclose: null
    };
    return handle;
  };

  function prepareBody(data) {
    // Devuelve Promise<{ value: string|null, base64: boolean, contentType: string|null }>
    return new Promise((resolve) => {
      if (data === null || data === undefined) return resolve({ value: null, base64: false, contentType: null });
      if (typeof data === 'string') return resolve({ value: data, base64: false, contentType: null });
      try {
        if (typeof URLSearchParams !== 'undefined' && data instanceof URLSearchParams) {
          return resolve({ value: data.toString(), base64: false, contentType: 'application/x-www-form-urlencoded;charset=UTF-8' });
        }
        if (typeof FormData !== 'undefined' && data instanceof FormData) {
          const params = new URLSearchParams();
          data.forEach((v, k) => {
            if (typeof v === 'string') params.append(k, v);
          });
          return resolve({ value: params.toString(), base64: false, contentType: 'application/x-www-form-urlencoded;charset=UTF-8' });
        }
        if (typeof Blob !== 'undefined' && data instanceof Blob) {
          const reader = new FileReader();
          reader.onload = () => {
            const bytes = new Uint8Array(reader.result);
            resolve({ value: bytesToB64(bytes), base64: true, contentType: data.type || null });
          };
          reader.onerror = () => resolve({ value: null, base64: false, contentType: null });
          reader.readAsArrayBuffer(data);
          return;
        }
        if (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) {
          return resolve({ value: bytesToB64(new Uint8Array(data)), base64: true, contentType: null });
        }
        if (ArrayBuffer.isView(data)) {
          return resolve({ value: bytesToB64(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)), base64: true, contentType: null });
        }
        if (typeof data === 'object') {
          return resolve({ value: JSON.stringify(data), base64: false, contentType: 'application/json' });
        }
      } catch (e) {
        reportError('prepareBody', e);
      }
      resolve({ value: String(data), base64: false, contentType: null });
    });
  }

  g.GM_download = function (detailsOrUrl, nameOrOptions) {
    let details;
    if (typeof detailsOrUrl === 'string') {
      details = { url: detailsOrUrl, name: typeof nameOrOptions === 'string' ? nameOrOptions : undefined };
    } else {
      details = Object.assign({}, detailsOrUrl || {});
    }
    const id = makeId('dl');
    const pending = { details, aborted: false };
    pendingXhr.set(id, pending);
    const fail = (err) => {
      try {
        if (typeof details.onerror === 'function') details.onerror({ error: err || 'download_failed' });
      } catch (e) {
        reportError('GM_download onerror', e);
      }
    };
    ADAPTER.request('SD_DOWNLOAD', {
      id,
      url: details.url,
      name: details.name || details.file || null,
      saveAs: !!details.saveAs,
      headers: details.headers || null
    }).then((res) => {
      if (pending.aborted) return;
      pendingXhr.delete(id);
      if (res && res.ok) {
        try {
          if (typeof details.onload === 'function') details.onload({ id: res.downloadId, finalUrl: details.url });
        } catch (e) {
          reportError('GM_download onload', e);
        }
      } else {
        fail((res && res.error) || 'download_failed');
      }
    });
    return {
      abort() {
        if (pending.aborted) return;
        pending.aborted = true;
        pendingXhr.delete(id);
        ADAPTER.send('SD_DOWNLOAD_ABORT', { id });
      }
    };
  };

  function decodeXhrResponse(details, msg) {
    const mime = msg.contentType || 'application/octet-stream';
    const resp = {
      status: msg.status,
      statusText: msg.statusText || '',
      responseHeaders: msg.responseHeaders || '',
      responseText: '',
      finalUrl: msg.finalUrl || details.url,
      readyState: 4,
      context: details.context
    };
    const rt = details.responseType || 'text';
    if (msg.responseBase64 !== undefined) {
      const bytes = b64ToBytes(msg.responseBase64);
      if (rt === 'arraybuffer') {
        resp.response = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      } else if (rt === 'blob') {
        resp.response = new Blob([bytes], { type: mime });
      } else {
        try {
          resp.responseText = new TextDecoder('utf-8').decode(bytes);
        } catch (_) {
          resp.responseText = '';
        }
        resp.response = rt === 'json' ? safeJson(resp.responseText) : resp.responseText;
      }
      if (rt === 'document') {
        try {
          const doc = new DOMParser().parseFromString(resp.responseText, mime.indexOf('xml') !== -1 ? 'application/xml' : 'text/html');
          resp.response = doc;
          resp.responseXML = doc;
        } catch (_) {
          /* noop */
        }
      }
    } else {
      resp.responseText = msg.responseText !== undefined ? msg.responseText : '';
      if (rt === 'json') {
        resp.response = safeJson(resp.responseText);
      } else if (rt === 'document') {
        try {
          const doc = new DOMParser().parseFromString(resp.responseText, 'text/html');
          resp.response = doc;
          resp.responseXML = doc;
        } catch (_) {
          resp.response = resp.responseText;
        }
      } else {
        resp.response = resp.responseText;
      }
    }
    return resp;
  }

  function safeJson(text) {
    try {
      return JSON.parse(text);
    } catch (_) {
      return null;
    }
  }

  g.GM_xmlhttpRequest = function (details) {
    details = details || {};
    const id = makeId('xhr');
    const state = { details, aborted: false, loaded: false };
    pendingXhr.set(id, state);
    const rt = details.responseType || 'text';

    const finishError = (error) => {
      if (state.aborted) return;
      if (state.loaded) return;
      state.loaded = true;
      pendingXhr.delete(id);
      try {
        if (error === 'timeout') {
          if (typeof details.ontimeout === 'function') details.ontimeout({});
        } else if (typeof details.onerror === 'function') {
          details.onerror({ error: error || 'network_error', status: 0 });
        }
      } catch (e) {
        reportError('GM_xmlhttpRequest onerror', e);
      }
    };

    prepareBody(details.data !== undefined ? details.data : details.body).then((body) => {
      if (state.aborted) return;
      const headers = {};
      if (Array.isArray(details.headers)) {
        for (const h of details.headers) if (h && h.name) headers[h.name] = h.value == null ? '' : String(h.value);
      } else if (details.headers && typeof details.headers === 'object') {
        for (const k of Object.keys(details.headers)) headers[k] = String(details.headers[k]);
      }
      if (body.contentType && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = body.contentType;
      }
      if (details.user !== undefined && details.password !== undefined) {
        try {
          const tok = btoa(unescape(encodeURIComponent(String(details.user) + ':' + String(details.password))));
          if (!Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')) headers.Authorization = 'Basic ' + tok;
        } catch (_) {
          /* noop */
        }
      }
      try {
        if (typeof details.onloadstart === 'function') details.onloadstart({ readyState: 1 });
      } catch (e) {
        reportError('GM_xmlhttpRequest onloadstart', e);
      }
      ADAPTER.request('SD_XHR', {
        id,
        url: String(details.url),
        method: (details.method || 'GET').toUpperCase(),
        headers,
        data: body.value,
        dataBase64: body.base64,
        timeout: typeof details.timeout === 'number' ? details.timeout : 0,
        responseType: rt,
        anonymous: !!details.anonymous,
        redirect: details.redirect || 'follow',
        nocache: !!details.nocache,
        revalidate: !!details.revalidate,
        wantsProgress: typeof details.onprogress === 'function',
        binary: !!details.binary
      }).then((msg) => {
        if (state.aborted) return;
        if (state.loaded) return;
        state.loaded = true;
        pendingXhr.delete(id);
        if (!msg || !msg.ok) {
          const err = (msg && msg.error) || 'network_error';
          try {
            if (err === 'timeout') {
              if (typeof details.ontimeout === 'function') details.ontimeout({});
            } else if (err !== 'abort' && typeof details.onerror === 'function') {
              details.onerror({ error: err, status: 0 });
            }
          } catch (e) {
            reportError('GM_xmlhttpRequest onerror', e);
          }
          if (typeof details.onreadystatechange === 'function') {
            try {
              details.onreadystatechange({ readyState: 4, status: 0, statusText: '', responseText: '', response: null });
            } catch (_) {
              /* noop */
            }
          }
          return;
        }
        try {
          const resp = decodeXhrResponse(details, msg);
          if (typeof details.onload === 'function') details.onload(resp);
          if (typeof details.onreadystatechange === 'function') details.onreadystatechange(resp);
        } catch (e) {
          reportError('GM_xmlhttpRequest onload', e);
        }
      });
    });

    return {
      abort() {
        if (state.aborted) return;
        state.aborted = true;
        pendingXhr.delete(id);
        ADAPTER.send('SD_XHR_ABORT', { id });
        try {
          if (typeof details.onabort === 'function') details.onabort({});
        } catch (e) {
          reportError('GM_xmlhttpRequest onabort', e);
        }
      }
    };
  };

  // ---------------------------------------------------------------------------
  // GM_notification
  // ---------------------------------------------------------------------------
  g.GM_notification = function (detailsOrText, ondoneOrTitle, image, onclick) {
    let details;
    let ondone = null;
    if (typeof detailsOrText === 'string') {
      details = { text: detailsOrText, title: typeof ondoneOrTitle === 'string' ? ondoneOrTitle : '', image, onclick };
    } else {
      details = Object.assign({}, detailsOrText || {});
      ondone = typeof ondoneOrTitle === 'function' ? ondoneOrTitle : null;
    }
    const id = 'n:' + (++notifSeq) + ':' + Date.now().toString(36);
    pendingNotif.set(id, {
      onclick: details.onclick,
      ondone: ondone || details.ondone,
      url: details.url || ''
    });
    ADAPTER.request('SD_NOTIFY', {
      id,
      title: details.title ? String(details.title) : (META.name || 'Bloodmonkey'),
      text: details.text ? String(details.text) : '',
      image: details.image ? String(details.image) : '',
      tag: details.tag ? String(details.tag) : '',
      silent: !!details.silent,
      timeout: typeof details.timeout === 'number' ? details.timeout : 0,
      url: details.url ? String(details.url) : ''
    });
  };

  // ---------------------------------------------------------------------------
  // GM_registerMenuCommand / GM_unregisterMenuCommand
  // ---------------------------------------------------------------------------
  g.GM_registerMenuCommand = function (name, fn, optionsOrAccessKey) {
    let options = {};
    if (typeof optionsOrAccessKey === 'string') options = { accessKey: optionsOrAccessKey };
    else if (optionsOrAccessKey && typeof optionsOrAccessKey === 'object') options = optionsOrAccessKey;
    let cmdId = options.id;
    if (cmdId === undefined || cmdId === null || !menuCommands.has(cmdId)) {
      cmdId = 'm' + (++menuSeq);
    }
    menuCommands.set(cmdId, { callback: fn, name: String(name) });
    ADAPTER.request('SD_MENU_REGISTER', {
      cmdId,
      name: String(name),
      title: options.title ? String(options.title) : '',
      accessKey: options.accessKey ? String(options.accessKey) : '',
      autoClose: options.autoClose !== false
    });
    return cmdId;
  };

  g.GM_unregisterMenuCommand = function (cmdId) {
    menuCommands.delete(cmdId);
    ADAPTER.request('SD_MENU_UNREGISTER', { cmdId });
  };

  // ---------------------------------------------------------------------------
  // GM_getTab / GM_saveTab / GM_getTabs
  // ---------------------------------------------------------------------------
  g.GM_getTab = function (cb) {
    const reqId = ++seq;
    ADAPTER.request('SD_TAB_GET', {}).then((res) => {
      const tab = res && res.ok && res.tab ? res.tab : {};
      if (typeof cb === 'function') {
        try {
          cb(tab);
        } catch (e) {
          reportError('GM_getTab callback', e);
        }
      }
    });
    return reqId;
  };

  g.GM_saveTab = function (tab, cb) {
    ADAPTER.request('SD_TAB_SAVE', { tab: tab && typeof tab === 'object' ? tab : {} }).then(() => {
      if (typeof cb === 'function') {
        try {
          cb();
        } catch (e) {
          reportError('GM_saveTab callback', e);
        }
      }
    });
  };

  g.GM_getTabs = function (cb) {
    ADAPTER.request('SD_TAB_GET_ALL', {}).then((res) => {
      const tabs = res && res.ok && res.tabs ? res.tabs : {};
      if (typeof cb === 'function') {
        try {
          cb(tabs);
        } catch (e) {
          reportError('GM_getTabs callback', e);
        }
      }
    });
  };

  // ---------------------------------------------------------------------------
  // GM_cookie (list / set / delete, callback + promesa vía GM.cookie)
  // ---------------------------------------------------------------------------
  function cookieCall(method, details, cb) {
    const p = ADAPTER.request('SD_COOKIE_' + method.toUpperCase(), { details: details || {} }).then((res) => {
      if (res && res.ok) {
        if (method === 'list') return { value: res.cookies || [], error: null };
        return { value: undefined, error: null };
      }
      return { value: undefined, error: (res && res.error) || 'cookie_error' };
    });
    p.then((r) => {
      if (typeof cb === 'function') {
        try {
          if (method === 'list') cb(r.value, r.error);
          else cb(r.error);
        } catch (e) {
          reportError('GM_cookie callback', e);
        }
      }
    });
    return p;
  }

  g.GM_cookie = {
    list(details, cb) {
      return cookieCall('list', details, cb);
    },
    set(details, cb) {
      return cookieCall('set', details, cb);
    },
    delete(details, cb) {
      return cookieCall('delete', details, cb);
    }
  };

  // ---------------------------------------------------------------------------
  // GM_audio (v5.4+): silenciar pestaña, estado y listeners
  // ---------------------------------------------------------------------------
  g.GM_audio = {
    setMute(details, cb) {
      const p = ADAPTER.request('SD_AUDIO_SET_MUTE', { isMuted: !!(details && details.isMuted) }).then((res) => {
        const err = res && res.ok ? undefined : (res && res.error) || 'audio_error';
        if (typeof cb === 'function') {
          try {
            cb(err);
          } catch (e) {
            reportError('GM_audio.setMute callback', e);
          }
        }
        return err;
      });
      return p;
    },
    getState(cb) {
      const p = ADAPTER.request('SD_AUDIO_GET_STATE', {}).then((res) => {
        const st = res && res.ok ? res.state : undefined;
        if (typeof cb === 'function') {
          try {
            cb(st);
          } catch (e) {
            reportError('GM_audio.getState callback', e);
          }
        }
        return st;
      });
      return p;
    },
    addStateChangeListener(listener, cb) {
      const listenerId = 'au' + (++audioSeq);
      audioListeners.set(listenerId, listener);
      const p = ADAPTER.request('SD_AUDIO_ADD_LISTENER', { listenerId }).then((res) => {
        const err = res && res.ok ? undefined : (res && res.error) || 'audio_error';
        if (typeof cb === 'function') {
          try {
            cb(err);
          } catch (e) {
            reportError('GM_audio.addStateChangeListener callback', e);
          }
        }
        return err;
      });
      return p;
    },
    removeStateChangeListener(listener, cb) {
      let foundId = null;
      audioListeners.forEach((fn, id) => {
        if (fn === listener) foundId = id;
      });
      if (foundId) audioListeners.delete(foundId);
      const p = ADAPTER.request('SD_AUDIO_REMOVE_LISTENER', { listenerId: foundId || '' }).then((res) => {
        const err = res && res.ok ? undefined : (res && res.error) || 'audio_error';
        if (typeof cb === 'function') {
          try {
            cb(err);
          } catch (e) {
            reportError('GM_audio.removeStateChangeListener callback', e);
          }
        }
        return err;
      });
      return p;
    }
  };

  // ---------------------------------------------------------------------------
  // window.onurlchange / window.close / window.focus (según @grant)
  // ---------------------------------------------------------------------------
  const grants = (META.grants || []).map((x) => String(x).trim().toLowerCase());
  function hasGrant(name) {
    return grants.indexOf(name.toLowerCase()) !== -1;
  }

  if (hasGrant('window.close')) {
    try {
      g.window.close = function () {
        ADAPTER.send('SD_TAB_CLOSE', {});
      };
    } catch (e) {
      reportError('window.close', e);
    }
  }
  if (hasGrant('window.focus')) {
    try {
      g.window.focus = function () {
        ADAPTER.send('SD_TAB_FOCUS', {});
      };
    } catch (e) {
      reportError('window.focus', e);
    }
  }
  if (hasGrant('window.onurlchange')) {
    try {
      g.window.onurlchange = null;
      let lastUrl = location.href;
      const fire = () => {
        if (location.href === lastUrl) return;
        const oldUrl = lastUrl;
        lastUrl = location.href;
        try {
          g.window.dispatchEvent(new CustomEvent('urlchange', { detail: { url: lastUrl, oldURL: oldUrl } }));
        } catch (_) {
          /* noop */
        }
      };
      g.window.addEventListener('popstate', () => setTimeout(fire, 0));
      g.window.addEventListener('hashchange', () => setTimeout(fire, 0));
      setInterval(fire, 250);
    } catch (e) {
      reportError('window.onurlchange', e);
    }
  }

  // ---------------------------------------------------------------------------
  // Namespace GM.* basado en promesas
  // ---------------------------------------------------------------------------
  const GM = {
    info: null,
    getValue(key, defaultValue) {
      return Promise.resolve(g.GM_getValue(key, defaultValue));
    },
    setValue(key, value) {
      g.GM_setValue(key, value);
      return Promise.resolve();
    },
    deleteValue(key) {
      g.GM_deleteValue(key);
      return Promise.resolve();
    },
    listValues() {
      return Promise.resolve(g.GM_listValues());
    },
    getValues(keysOrDefaults) {
      return Promise.resolve(g.GM_getValues(keysOrDefaults));
    },
    setValues(values) {
      g.GM_setValues(values);
      return Promise.resolve();
    },
    deleteValues(keys) {
      g.GM_deleteValues(keys);
      return Promise.resolve();
    },
    addValueChangeListener(key, fn) {
      return Promise.resolve(g.GM_addValueChangeListener(key, fn));
    },
    removeValueChangeListener(id) {
      g.GM_removeValueChangeListener(id);
      return Promise.resolve();
    },
    addStyle(css) {
      return Promise.resolve(g.GM_addStyle(css));
    },
    addElement(parentOrTag, tagOrAttrs, maybeAttrs) {
      return Promise.resolve(g.GM_addElement(parentOrTag, tagOrAttrs, maybeAttrs));
    },
    setClipboard(data, info) {
      return new Promise((resolve) => {
        g.GM_setClipboard(data, info, () => resolve());
      });
    },
    openInTab(url, options) {
      return Promise.resolve(g.GM_openInTab(url, options));
    },
    download(detailsOrUrl, nameOrOptions) {
      const details = typeof detailsOrUrl === 'string' ? { url: detailsOrUrl, name: nameOrOptions } : detailsOrUrl || {};
      let handle = null;
      const promise = new Promise((resolve, reject) => {
        handle = g.GM_download(
          Object.assign({}, details, {
            onload: (r) => {
              if (typeof details.onload === 'function') details.onload(r);
              resolve(r);
            },
            onerror: (e) => {
              if (typeof details.onerror === 'function') details.onerror(e);
              reject(e);
            }
          })
        );
      });
      promise.abort = () => {
        if (handle) handle.abort();
      };
      return promise;
    },
    getResourceText(name) {
      return Promise.resolve(g.GM_getResourceText(name));
    },
    getResourceUrl(name) {
      return Promise.resolve(g.GM_getResourceURL(name));
    },
    notification(detailsOrText, ondoneOrTitle, image, onclick) {
      const isStr = typeof detailsOrText === 'string';
      const base = isStr ? { text: detailsOrText, title: ondoneOrTitle || '', image, onclick } : Object.assign({}, detailsOrText || {});
      return new Promise((resolve) => {
        let done = false;
        const wrapped = Object.assign({}, base, {
          onclick: (ev) => {
            if (typeof base.onclick === 'function') base.onclick(ev);
            if (!ev.defaultPrevented) {
              done = true;
              resolve(true);
            }
          },
          ondone: (r) => {
            if (typeof base.ondone === 'function') base.ondone(r);
            if (!done) {
              done = true;
              resolve(r && r.byUser ? true : false);
            }
          }
        });
        g.GM_notification(wrapped);
      });
    },
    registerMenuCommand(name, fn, optionsOrAccessKey) {
      return Promise.resolve(g.GM_registerMenuCommand(name, fn, optionsOrAccessKey));
    },
    unregisterMenuCommand(id) {
      g.GM_unregisterMenuCommand(id);
      return Promise.resolve();
    },
    getTab() {
      return new Promise((resolve) => {
        g.GM_getTab((tab) => resolve(tab));
      });
    },
    saveTab(tab) {
      return new Promise((resolve) => {
        g.GM_saveTab(tab, () => resolve());
      });
    },
    getTabs() {
      return new Promise((resolve) => {
        g.GM_getTabs((tabs) => resolve(tabs));
      });
    },
    xmlHttpRequest(details) {
      details = details || {};
      let handle = null;
      const promise = new Promise((resolve, reject) => {
        handle = g.GM_xmlhttpRequest(
          Object.assign({}, details, {
            onload: (resp) => {
              if (typeof details.onload === 'function') details.onload(resp);
              resolve(resp);
            },
            onerror: (err) => {
              if (typeof details.onerror === 'function') details.onerror(err);
              reject(err);
            },
            ontimeout: () => {
              if (typeof details.ontimeout === 'function') details.ontimeout();
              reject({ error: 'timeout' });
            },
            onabort: () => {
              if (typeof details.onabort === 'function') details.onabort();
              reject({ error: 'abort' });
            }
          })
        );
      });
      promise.abort = () => {
        if (handle) handle.abort();
      };
      return promise;
    },
    cookie: {
      list(details) {
        return new Promise((resolve, reject) => {
          g.GM_cookie.list(details || {}, (cookies, error) => {
            if (error) reject(error);
            else resolve(cookies);
          });
        });
      },
      set(details) {
        return new Promise((resolve, reject) => {
          g.GM_cookie.set(details || {}, (error) => {
            if (error) reject(error);
            else resolve();
          });
        });
      },
      delete(details) {
        return new Promise((resolve, reject) => {
          g.GM_cookie.delete(details || {}, (error) => {
            if (error) reject(error);
            else resolve();
          });
        });
      }
    },
    audio: {
      setMute(details) {
        return new Promise((resolve, reject) => {
          g.GM_audio.setMute(details || {}, (error) => (error ? reject(error) : resolve()));
        });
      },
      getState() {
        return new Promise((resolve) => {
          g.GM_audio.getState((state) => resolve(state));
        });
      },
      addStateChangeListener(listener) {
        return new Promise((resolve, reject) => {
          g.GM_audio.addStateChangeListener(listener, (error) => (error ? reject(error) : resolve()));
        });
      },
      removeStateChangeListener(listener) {
        return new Promise((resolve, reject) => {
          g.GM_audio.removeStateChangeListener(listener, (error) => (error ? reject(error) : resolve()));
        });
      }
    },
    log() {
      g.GM_log.apply(null, arguments);
    }
  };

  // ---------------------------------------------------------------------------
  // unsafeWindow + GM_info
  // ---------------------------------------------------------------------------
  try {
    g.unsafeWindow = g.window;
  } catch (_) {
    /* noop */
  }

  // Message Passing entre userscripts en sandbox (estilo Tampermonkey 5.6):
  // window.postMessage(data, 'tampermonkey:self' | 'tampermonkey:*' | 'tampermonkey:<id>')
  // y evento 'tampermonkey:message' con event.source / event.data.
  if (!ADAPTER.isMain) {
    try {
      const INSTANCE = globalThis.__SCRIPTDECK_INSTANCE__ || 'tampermonkey:' + META.id + '.' + Math.random().toString(36).slice(2, 8);
      const origPost = g.window.postMessage.bind(g.window);
      const dispatchLocal = (source, data) => {
        try {
          const ev = new Event('tampermonkey:message');
          Object.defineProperty(ev, 'source', { value: source });
          Object.defineProperty(ev, 'data', { value: data === undefined ? null : data });
          g.window.dispatchEvent(ev);
        } catch (_) {
          /* noop */
        }
      };
      g.window.postMessage = function (message, targetOrigin, transfer) {
        if (typeof targetOrigin === 'string' && targetOrigin.indexOf('tampermonkey:') === 0) {
          const t = targetOrigin.slice('tampermonkey:'.length);
          if (t === 'self') {
            dispatchLocal(INSTANCE, message);
            return;
          }
          if (t === '*') {
            ADAPTER.send('SD_MSG_PUBLISH', { data: message === undefined ? null : message });
            return;
          }
          ADAPTER.send('SD_MSG_DIRECT', { target: 'tampermonkey:' + t, data: message === undefined ? null : message });
          return;
        }
        return origPost(message, targetOrigin, transfer);
      };
      ADAPTER.send('SD_MSG_REGISTER', {});
    } catch (_) {
      /* noop */
    }
  }

  // Estadística de ejecución (nº de veces / última ejecución) para el Studio.
  try {
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      ADAPTER.send('SD_SCRIPT_RUN', { url: location.href });
    }
  } catch (_) {
    /* noop */
  }

  try {
    const handlerVersion = META.handlerVersion || '0.0.0';
    const scriptInfo = {
      name: META.name,
      namespace: META.namespace || 'scriptdeck',
      version: META.version,
      description: META.description || '',
      author: META.author || null,
      license: META.license || null,
      homepage: META.homepage || null,
      supportURL: META.support || null,
      downloadURL: META.download || null,
      updateURL: META.update || null,
      icon: META.icon || null,
      icon64: META.icon64 || null,
      matches: META.matches || [],
      includes: META.includes || [],
      excludes: META.excludes || [],
      connects: META.connects || [],
      grant: META.grants || [],
      requires: META.requires || [],
      resources: META.resourcesList || [],
      'run-at': META.runAt || 'document_start',
      noframes: !!META.noframes,
      unwrap: !!META.unwrap,
      sandbox: META.sandbox || null,
      tags: META.tags || [],
      antifeatures: META.antifeatures || [],
      header: META.rawHeader || ''
    };
    const info = {
      scriptHandler: 'Tampermonkey',
      scriptHandlerVersion: handlerVersion,
      version: handlerVersion,
      scriptMetaStr: META.rawHeader || '',
      scriptUpdateURL: META.update || null,
      scriptWillUpdate: false,
      downloadMode: 'native',
      isIncognito: false,
      sandboxMode: META.sandbox || (META.world === 'MAIN' ? 'raw' : 'dom'),
      script: scriptInfo
    };
    g.GM_info = info;
    GM.info = info;
  } catch (e) {
    reportError('GM_info', e);
  }
  g.GM = GM;
  __sdSyncGm();
})();
