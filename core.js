// ScriptDeck — glue JS del núcleo Blood.
//
// Toda la lógica de usuarios (metadatos, planificador de registros, matching,
// transpiladores TypeScript/SCSS) vive en Blood y se compila a `wasm/core.wasm`.
// Este archivo solo carga el módulo WebAssembly y expone una API síncrona al
// service worker, al popup y al CLI de Node. Las APIs de Chrome (scripting,
// storage, tabs...) siguen en JS porque el WASM no puede llamarlas.
(function (root) {
  'use strict';

  var OP = {
    VERSION: 1,
    PARSE_META: 2,
    PLAN: 3,
    MATCH: 4,
    LANGUAGES: 5,
    PATTERN_VALID: 6,
    CONNECT_ALLOWED: 7,
    VERSION_CMP: 8,
    TRANSPILE_TS: 20,
    TRANSPILE_SCSS: 21,
    PASSTHROUGH: 22,
    VALIDATE: 30
  };

  var FALLBACK_LANGUAGES = [
    { id: 'javascript', label: 'JavaScript', ext: ['js', 'mjs', 'cjs'], transpile: false },
    { id: 'typescript', label: 'TypeScript', ext: ['ts', 'mts', 'cts'], transpile: true },
    { id: 'css', label: 'CSS', ext: ['css'], transpile: false },
    { id: 'scss', label: 'SCSS', ext: ['scss', 'sass'], transpile: true },
    { id: 'html', label: 'HTML', ext: ['html', 'htm'], transpile: false },
    { id: 'json', label: 'JSON', ext: ['json'], transpile: false },
    { id: 'userscript', label: 'UserScript', ext: ['user.js'], transpile: false }
  ];

  var enc = new TextEncoder();
  var dec = new TextDecoder();
  var ex = null;
  var resolveReady;
  var ready = new Promise(function (resolve) {
    resolveReady = resolve;
  });

  function attach(instance) {
    ex = instance.exports;
    if (typeof ex.__wasm_call_ctors === 'function') {
      try {
        ex.__wasm_call_ctors();
      } catch (_) {
        /* los ctors ya se ejecutaron solos */
      }
    }
  }

  // Llama a `sd_call(op, input, out)`. El ABI devuelve -n si `out` es pequeño;
  // en ese caso se reserva un búfer mayor (n + margen) y se repite la llamada.
  function callRaw(op, input) {
    if (!ex) throw new Error('núcleo Blood no cargado');
    var text = input === null || input === undefined ? '' : String(input);
    var inBytes = enc.encode(text);
    var inLen = Math.max(1, inBytes.length);
    var inPtr = ex.blood_alloc(inLen, 16) >>> 0;
    if (!inPtr) throw new Error('sin memoria para la entrada');
    if (inBytes.length) new Uint8Array(ex.memory.buffer, inPtr, inBytes.length).set(inBytes);

    var cap = Math.max(1024, inBytes.length * 12 + 1024);
    var outPtr = ex.blood_alloc(cap, 16) >>> 0;
    if (!outPtr) {
      ex.blood_free(inPtr, inLen);
      throw new Error('sin memoria para la salida');
    }

    var r = Number(ex.sd_call(op, inPtr, inBytes.length, outPtr, cap));
    if (r < 0) {
      var need = -r;
      ex.blood_free(outPtr, cap);
      cap = need + 64;
      outPtr = ex.blood_alloc(cap, 16) >>> 0;
      if (!outPtr) {
        ex.blood_free(inPtr, inLen);
        throw new Error('sin memoria para la salida');
      }
      r = Number(ex.sd_call(op, inPtr, inBytes.length, outPtr, cap));
    }

    var out = '';
    if (r > 0) out = dec.decode(new Uint8Array(ex.memory.buffer, outPtr, r));
    ex.blood_free(outPtr, cap);
    ex.blood_free(inPtr, inLen);
    if (r < 0) throw new Error('búfer de salida insuficiente');
    return out;
  }

  function call(op, input) {
    if (!ex) return null;
    try {
      return callRaw(op, input);
    } catch (err) {
      console.error('[ScriptDeck core] error en op ' + op, err);
      return null;
    }
  }

  function normalizeWorld(world) {
    var w = String(world || '').toUpperCase();
    if (w === 'MAIN' || w === 'PAGE') return 'MAIN';
    return 'USER_SCRIPT';
  }

  function normalizeScript(s, enabled) {
    var id = String(s && s.id ? s.id : '');
    return {
      id: id,
      world: normalizeWorld(s && s.world),
      runAt: String((s && s.runAt) || 'document_start'),
      matches: Array.isArray(s && s.matches) ? s.matches.map(String) : [],
      excludeMatches: Array.isArray(s && s.excludeMatches) ? s.excludeMatches.map(String) : [],
      noframes: !!(s && s.noframes),
      allFrames: !!(s && s.allFrames),
      enabled: !!enabled
    };
  }

  // Plan de registros para `chrome.userScripts.register`.
  // `scripts` es la lista de scripts (instalados); `enabledMap` es { id: true|false }
  // y, si se omite, usa `s.enabled !== false`. El host añade `js: [{ code }]` a cada entrada.
  function plan(scripts, enabledMap) {
    if (!ex || !Array.isArray(scripts)) return null;
    var list = scripts.map(function (s) {
      var on = enabledMap ? !!enabledMap[s.id] : s.enabled !== false;
      return normalizeScript(s, on);
    });
    var raw = call(OP.PLAN, JSON.stringify(list));
    if (raw === null) return null;
    try {
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
      return null;
    } catch (_) {
      return null;
    }
  }

  // ¿Los @connect del script permiten acceder a targetUrl desde pageUrl?
  function connectAllowed(connects, pageUrl, targetUrl) {
    var list = Array.isArray(connects) ? connects.map(String) : String(connects || '').split(/\r?\n/);
    if (!ex) return list.some((c) => String(c).trim() === '*' || String(c).trim() === '');
    var input = list.join('\n') + '\n--\n' + String(pageUrl || '') + '\n' + String(targetUrl || '');
    return call(OP.CONNECT_ALLOWED, input) === '1';
  }

  // Compara dos versiones: -1, 0 o 1.
  function versionCmp(a, b) {
    var raw = call(OP.VERSION_CMP, String(a == null ? '' : a) + '\n' + String(b == null ? '' : b));
    var n = parseInt(raw, 10);
    return isNaN(n) ? 0 : n;
  }

  // ¿Es un patrón de coincidencia válido para la API de Chrome (@match)?
  function validPattern(pattern) {
    if (!ex) {
      var p = String(pattern || '').trim();
      return p === '<all_urls>' || /^(\*|https?|file|ftp):\/\/[^/\s]+\/.*$/.test(p);
    }
    return call(OP.PATTERN_VALID, String(pattern == null ? '' : pattern)) === '1';
  }

  function parseMeta(src) {
    var raw = call(OP.PARSE_META, src);
    if (raw === null) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function validate(src) {
    var raw = call(OP.VALIDATE, src);
    if (raw === null) return null;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function match(pattern, url) {
    if (!ex) return false;
    var raw = call(OP.MATCH, String(pattern || '') + '\n' + String(url || ''));
    return raw === '1';
  }

  function transpileTS(code) {
    if (!ex) return null;
    return call(OP.TRANSPILE_TS, code);
  }

  function transpileSCSS(code) {
    if (!ex) return null;
    return call(OP.TRANSPILE_SCSS, code);
  }

  function passthrough(code) {
    if (!ex) return { ok: true, code: String(code == null ? '' : code) };
    var raw = call(OP.PASSTHROUGH, code);
    if (raw === null) return { ok: false, error: 'fallo del núcleo' };
    try {
      return JSON.parse(raw);
    } catch (_) {
      return { ok: false, error: 'respuesta inválida del núcleo' };
    }
  }

  function normalizeLang(language) {
    var l = String(language || '').trim().toLowerCase();
    if (l === 'ts' || l === 'mts' || l === 'cts') return 'typescript';
    if (l === 'sass') return 'scss';
    if (l === 'js' || l === 'mjs' || l === 'cjs') return 'javascript';
    if (l === 'htm') return 'html';
    if (l === 'user.js') return 'userscript';
    return l;
  }

  function languageFor(file, declared) {
    var d = normalizeLang(declared);
    if (d) return d;
    var name = String(file || '').toLowerCase();
    if (/\.user\.ts$/.test(name) || /\.ts$/.test(name) || /\.mts$/.test(name) || /\.cts$/.test(name)) return 'typescript';
    if (/\.scss$/.test(name) || /\.sass$/.test(name)) return 'scss';
    if (/\.css$/.test(name)) return 'css';
    if (/\.html?$/.test(name)) return 'html';
    if (/\.json$/.test(name)) return 'json';
    if (/\.user\.js$/.test(name)) return 'userscript';
    return 'javascript';
  }

  // Compila código fuente de cualquier lenguaje soportado.
  // Devuelve { ok, language, output, transpiled } o { ok:false, error }.
  function compile(language, code) {
    var lang = normalizeLang(language);
    var src = String(code == null ? '' : code);
    if (!ex) return { ok: false, error: 'núcleo Blood no cargado' };
    if (lang === 'typescript') {
      var js = transpileTS(src);
      if (js === null) return { ok: false, error: 'error al transpilar TypeScript' };
      return { ok: true, language: 'typescript', output: js, transpiled: true };
    }
    if (lang === 'scss') {
      var css = transpileSCSS(src);
      if (css === null) return { ok: false, error: 'error al transpilar SCSS' };
      return { ok: true, language: 'scss', output: css, transpiled: true };
    }
    var pass = passthrough(src);
    if (!pass || !pass.ok) return { ok: false, error: (pass && pass.error) || 'error de passthrough' };
    return { ok: true, language: lang || 'plain', output: pass.code, transpiled: false };
  }

  function languages() {
    if (!ex) return FALLBACK_LANGUAGES.slice();
    var raw = call(OP.LANGUAGES, '');
    if (raw === null) return FALLBACK_LANGUAGES.slice();
    try {
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : FALLBACK_LANGUAGES.slice();
    } catch (_) {
      return FALLBACK_LANGUAGES.slice();
    }
  }

  function version() {
    if (!ex) return '';
    var v = call(OP.VERSION, '');
    return v === null ? '' : v;
  }

  function available() {
    return !!ex;
  }

  // Carga síncrona desde bytes (Node/CLI o tests).
  function load(bytes) {
    try {
      var mod = new WebAssembly.Module(bytes);
      var inst = new WebAssembly.Instance(mod, {});
      attach(inst);
      if (resolveReady) resolveReady(true);
      return true;
    } catch (err) {
      console.error('[ScriptDeck core] no se pudo cargar el WASM', err);
      if (resolveReady) resolveReady(false);
      return false;
    }
  }

  async function boot() {
    try {
      var url = chrome.runtime.getURL('wasm/core.wasm');
      var res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var buf = await res.arrayBuffer();
      var result = await WebAssembly.instantiate(buf, {});
      attach(result.instance);
      if (resolveReady) resolveReady(true);
    } catch (err) {
      console.warn('[ScriptDeck core] WASM no disponible; se usará el respaldo JS', err);
      if (resolveReady) resolveReady(false);
    }
  }

  var api = {
    OP: OP,
    ready: ready,
    available: available,
    load: load,
    version: version,
    parseMeta: parseMeta,
    validate: validate,
    match: match,
    validPattern: validPattern,
    connectAllowed: connectAllowed,
    versionCmp: versionCmp,
    plan: plan,
    transpileTS: transpileTS,
    transpileSCSS: transpileSCSS,
    passthrough: passthrough,
    compile: compile,
    languageFor: languageFor,
    languages: languages
  };

  root.ScriptDeckCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getURL === 'function') {
    boot();
  } else if (resolveReady) {
    resolveReady(false);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
