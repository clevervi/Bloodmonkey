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
    PARSE_HOSTS: 9,
    HOSTS_MATCH: 10,
    PATTERN_HOST: 11,
    FILTER_MATCHES: 12,
    TAGS_NORMALIZE: 13,
    MERGE_TAGS: 14,
    REL_TIME: 15,
    FUNC_BADGES: 16,
    SITE_KIND: 17,
    FILTER_SORT: 18,
    ROW_INFO: 19,
    SITES: 23,
    I18N: 24,
    HELP: 25,
    SEARCH_URL: 26,
    FAVICON_URL: 27,
    BADGE_TEXT: 28,
    EXT_DUE: 29,
    POPUP_ORDER: 31,
    EDITOR_PREFS: 32,
    EDITOR_OPTS: 33,
    CTX_PLAN: 34,
    NOTIFY_OPTS: 35,
    UPDATE_DECIDE: 36,
    UPDATE_NOTIFY: 37,
    UPDATE_SIMPLE: 38,
    USER_CSS: 39,
    SECURITY_OPTS: 40,
    PAGE_FILTER_GATE: 41,
    CONNECT_DECIDE: 42,
    COOKIE_ACCESS: 43,
    SRI_DECISION: 44,
    DOWNLOADS_OPTS: 45,
    DOWNLOAD_DECIDE: 46,
    BLACKLIST_OPTS: 47,
    BLACKLIST_MATCH: 48,
    FILE_ACCESS_OPTS: 49,
    FILE_ACCESS_DECIDE: 50,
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

  // --- Lista negra de dominios, hosts de patrones y etiquetas (núcleo Blood 2.3+) ---
  function patternHostFallback(pattern) {
    var p = String(pattern || '').trim();
    if (!p || p === '<all_urls>') return '';
    var m = /^([a-z*]+):\/\/([^/?#]*)/i.exec(p);
    if (!m) return '';
    var sc = m[1].toLowerCase();
    if (sc !== 'http' && sc !== 'https' && sc !== '*' && sc !== 'http*' && sc !== 'https*') return '';
    return m[2].replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/\*/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').toLowerCase();
  }

  function parseHostList(text) {
    if (!ex) {
      return String(text || '')
        .split(/[\s,;]+/)
        .map((h) => h.trim().toLowerCase().replace(/^[a-z*]+:\/\//, '').replace(/\/.*$/, '').replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/\*/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, ''))
        .filter((h, i, a) => h && a.indexOf(h) === i);
    }
    var raw = call(OP.PARSE_HOSTS, String(text == null ? '' : text));
    if (raw === null) return [];
    try {
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function hostBlocked(host, hostsText) {
    var h = String(host || '').trim();
    if (!h) return false;
    if (!ex) {
      var hh = h.toLowerCase().replace(/^\*\./, '').replace(/^\.+|\.+$/g, '');
      return parseHostList(hostsText).some((b) => hh === b || hh.endsWith('.' + b));
    }
    return call(OP.HOSTS_MATCH, h + '\n--\n' + String(hostsText == null ? '' : hostsText)) === '1';
  }

  function patternHost(pattern) {
    if (!ex) return patternHostFallback(pattern);
    var raw = call(OP.PATTERN_HOST, String(pattern == null ? '' : pattern));
    return raw === null ? '' : raw;
  }

  function filterMatches(matches, hostsText) {
    var list = Array.isArray(matches) ? matches.map(String) : [];
    if (!ex) {
      var hosts = parseHostList(hostsText);
      return list.filter((p) => {
        var h = patternHostFallback(p);
        return !h || !hosts.some((b) => h === b || h.endsWith('.' + b));
      });
    }
    var raw = call(OP.FILTER_MATCHES, list.join('\n') + '\n--\n' + String(hostsText == null ? '' : hostsText));
    if (raw === null) return list;
    try {
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : list;
    } catch (_) {
      return list;
    }
  }

  function normalizeTags(text) {
    if (!ex) {
      return String(text || '')
        .split(/[,;\n]/)
        .map((tg) => tg.trim().replace(/^#+/, '').trim())
        .filter((tg, i, a) => tg && a.indexOf(tg) === i);
    }
    var raw = call(OP.TAGS_NORMALIZE, String(text == null ? '' : text));
    if (raw === null) return [];
    try {
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function mergeTags(headerTags, userTags) {
    var a = Array.isArray(headerTags) ? headerTags.map(String) : [];
    var b = Array.isArray(userTags) ? userTags.map(String) : [];
    if (!ex) {
      var out = [];
      a.concat(b).forEach((tg) => {
        var v = String(tg || '').trim().replace(/^#+/, '');
        if (v && out.indexOf(v) === -1) out.push(v);
      });
      return out;
    }
    var raw = call(OP.MERGE_TAGS, a.join('\n') + '\n--\n' + b.join('\n'));
    if (raw === null) return a;
    try {
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : a;
    } catch (_) {
      return a;
    }
  }

  // --- Presentación de la lista de scripts (núcleo Blood 2.4+) ---
  function relTimeFallback(nowMs, thenMs) {
    if (!thenMs) return '—';
    var diff = Math.max(0, Number(nowMs) - Number(thenMs));
    var mins = Math.floor(diff / 60000);
    if (mins < 60) return mins + ' min';
    if (mins < 1440) return Math.floor(mins / 60) + ' h';
    if (mins < 43200) return Math.floor(mins / 1440) + ' d';
    if (mins < 525600) return Math.floor(mins / 43200) + ' mo';
    return Math.floor(mins / 525600) + ' y';
  }

  // Tiempo relativo estilo Tampermonkey ("0 min", "9 min", "2 h", "3 d", "2 mo", "1 y").
  function relTime(nowMs, thenMs) {
    var a = Number(nowMs) || 0;
    var b = Number(thenMs) || 0;
    if (!ex) return relTimeFallback(a, b);
    var raw = call(OP.REL_TIME, String(a) + '\n' + String(b));
    return raw === null || raw === '' ? relTimeFallback(a, b) : raw;
  }

  // Insignias de la columna «Funciones» a partir de los @grant del script.
  function funcBadges(grants) {
    var list = Array.isArray(grants) ? grants.map(String) : [];
    var lower = list.map(function (g) { return g.trim().toLowerCase(); }).filter(function (g) { return g && g !== 'none'; });
    if (!ex) {
      var fb = ['lock'];
      if (!lower.length) fb.push('star');
      if (lower.some(function (g) { return /^gm_(get|set|delete|list)value|^gm_addvaluechangelistener|^gm_removevaluechangelistener|^gm\.(get|set|delete|list)value/.test(g); })) fb.push('db');
      if (lower.some(function (g) { return /^gm_xmlhttprequest|^gm_download|^gm\.(xmlhttprequest|download)/.test(g); })) fb.push('net');
      return fb;
    }
    var raw = call(OP.FUNC_BADGES, lower.join('\n'));
    if (raw === null) return ['lock'];
    try {
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : ['lock'];
    } catch (_) {
      return ['lock'];
    }
  }

  // Tipo de sitio: 'all' (globo), 'https' (candado), 'mixed' o 'none'.
  function siteKind(matches) {
    var list = Array.isArray(matches) ? matches.map(String) : [];
    if (!ex) {
      var all = false, concrete = false, httpsOnly = true;
      list.forEach(function (p0) {
        var p = p0.trim();
        if (!p) return;
        if (p === '<all_urls>') { all = true; return; }
        var m = /^([a-z*]+):\/\//i.exec(p);
        if (!m) return;
        var sc = m[1].toLowerCase();
        if (sc !== 'http' && sc !== 'https' && sc !== '*' && sc !== 'http*' && sc !== 'https*') return;
        if (!patternHostFallback(p)) all = true;
        else { concrete = true; if (sc !== 'https' && sc !== 'https*') httpsOnly = false; }
      });
      if (all) return 'all';
      if (concrete) return httpsOnly ? 'https' : 'mixed';
      return 'none';
    }
    var raw = call(OP.SITE_KIND, list.join('\n'));
    return raw === null || raw === '' ? 'none' : raw;
  }

  // --- Filtro/orden de la lista y presentación de filas (núcleo Blood 2.5+) ---
  var FS = '\x1f';
  var RS = '\x1e';

  function filterSortFallback(records, opts) {
    var o = opts || {};
    var q = String(o.query || '').trim().toLowerCase();
    var filter = o.filter || 'all';
    var sort = o.sort || 'name';
    var dir = o.dir < 0 ? -1 : 1;
    var tag = String(o.tag || '').trim().toLowerCase();
    var list = (records || []).filter(function (r) {
      if (filter === 'on' && !r.enabled) return false;
      if (filter === 'off' && r.enabled) return false;
      if (filter === 'updates' && !r.hasUpdate) return false;
      if (tag) {
        var tags = String(r.tags || '').toLowerCase().split(',').map(function (x) { return x.trim(); });
        if (tags.indexOf(tag) === -1) return false;
      }
      if (q) {
        var hay = [r.name, r.description, r.namespace, r.tags, r.matches].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    // Igual que la tabla de Tampermonkey: «Última actualización» y «Habilitado» con dir=1 muestran
    // primero lo más reciente / lo activado (se invierte el sentido del comparador ascendente).
    var eff = (sort === 'updated' || sort === 'enabled') ? -dir : dir;
    var cmp = function (a, b) {
      var c = 0;
      if (sort === 'updated') c = (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0);
      else if (sort === 'enabled') c = (a.enabled ? 1 : 0) - (b.enabled ? 1 : 0);
      else if (sort === 'sites') c = (Number(a.sites) || 0) - (Number(b.sites) || 0);
      else if (sort === 'size') c = (Number(a.size) || 0) - (Number(b.size) || 0);
      else if (sort === 'runs') c = (Number(a.runs) || 0) - (Number(b.runs) || 0);
      else if (sort === 'version') c = versionCmp(a.version, b.version);
      else {
        var na = String(a.name || '').toLowerCase();
        var nb = String(b.name || '').toLowerCase();
        c = na < nb ? -1 : na > nb ? 1 : 0;
      }
      return c * eff;
    };
    return list.slice().sort(cmp).map(function (r) { return r.id; });
  }

  // Filtra (texto, estado, actualizaciones, etiqueta) y ordena en el WASM.
  // records: [{ id, name, description, namespace, tags, matches, enabled, hasUpdate, size, version, updatedAt, sites, runs }]
  // opts: { query, filter, sort, dir, tag, now } -> [ids]
  function filterSort(records, opts) {
    var list = Array.isArray(records) ? records : [];
    var o = opts || {};
    if (!ex) return filterSortFallback(list, o);
    var clean = function (v) { return String(v == null ? '' : v).replace(/[\x1e\x1f]/g, ' '); };
    var sortKey = o.sort || 'name';
    var dir = o.dir < 0 ? -1 : 1;
    if (sortKey === 'updated' || sortKey === 'enabled') dir = -dir;
    var head = [clean(o.query), clean(o.filter || 'all'), clean(sortKey), dir < 0 ? '-1' : '1', clean(o.tag), clean(o.now || 0)].join(FS);
    var rows = list.map(function (r) {
      return [r.id, r.name, r.description, r.namespace, r.tags, r.matches, r.enabled ? '1' : '0', r.hasUpdate ? '1' : '0', Number(r.size) || 0, r.version, Number(r.updatedAt) || 0, Number(r.sites) || 0, Number(r.runs) || 0].map(clean).join(FS);
    });
    var raw = call(OP.FILTER_SORT, head + RS + rows.join(RS));
    if (raw === null) return filterSortFallback(list, o);
    return raw ? raw.split('\n') : [];
  }

  function sizeFallback(n) {
    var v = Number(n) || 0;
    if (!v) return '—';
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(2) + ' KB';
    return (v / (1024 * 1024)).toFixed(2) + ' MB';
  }

  // Presentación de una fila en una sola llamada al WASM: { size, time, badges, site }.
  function rowInfo(script, nowMs) {
    var s = script || {};
    var now = Number(nowMs) || Date.now();
    var fb = function () { return { size: sizeFallback(s.size), time: relTimeFallback(now, s.updatedAt), badges: funcBadges(s.grants), site: siteKind(s.matches) }; };
    if (!ex) return fb();
    var grants = (s.grants || []).map(String).join('\n');
    var matches = (s.matches || []).map(String).join('\n');
    var raw = call(OP.ROW_INFO, [String(now), String(Number(s.size) || 0), String(Number(s.updatedAt) || 0), grants, matches].join(FS));
    if (raw === null) return fb();
    try {
      var o = JSON.parse(raw);
      return { size: o.size || sizeFallback(s.size), time: o.time || '—', badges: Array.isArray(o.badges) ? o.badges : ['lock'], site: o.site || 'none' };
    } catch (_) {
      return fb();
    }
  }

  // --- Sitios de un script a partir de @match/@include (núcleo Blood 2.6+) ---
  function sitesFallback(patterns) {
    var out = [];
    var seen = {};
    var wildcard = false;
    var list = Array.isArray(patterns) ? patterns : [];
    for (var i = 0; i < list.length; i++) {
      var pattern = String(list[i] == null ? '' : list[i]).trim();
      if (!pattern) continue;
      if (pattern === '<all_urls>' || pattern === '*') {
        wildcard = true;
        continue;
      }
      var info = null;
      var rm = /^\/(.*)\/([a-z]*)$/i.exec(pattern);
      if (pattern.charAt(0) === '/' && rm) {
        var body = rm[1].replace(/\\\//g, '/').replace(/\\\./g, '.');
        var hm = /https?:\/\/([a-z0-9*._-]+)/i.exec(body);
        if (hm) {
          var rh = hm[1].replace(/\*/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').toLowerCase();
          if (rh) info = { host: rh, site: 'https://' + rh + '/', pattern: pattern };
        }
      } else {
        var m = /^([a-z*]+):\/\/([^/?#]*)/i.exec(pattern);
        if (!m) continue;
        var sc = m[1].toLowerCase();
        if (sc !== 'http' && sc !== 'https' && sc !== '*') continue;
        var authority = (m[2] || '').replace(/^[^@]*@/, '');
        var port = '';
        var pm = /:(\d+)$/.exec(authority);
        if (pm) {
          port = pm[1];
          authority = authority.slice(0, authority.length - port.length - 1);
        }
        if (!authority || authority === '*') {
          wildcard = true;
          continue;
        }
        var host = authority.replace(/\*/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').toLowerCase();
        if (!host) {
          wildcard = true;
          continue;
        }
        var scheme = sc === 'http' ? 'http' : 'https';
        info = { host: host + (port ? ':' + port : ''), site: scheme + '://' + host + (port ? ':' + port : '') + '/', pattern: pattern };
      }
      if (!info) continue;
      var key = info.host.replace(/^www\./i, '');
      if (Object.prototype.hasOwnProperty.call(seen, key)) continue;
      seen[key] = 1;
      out.push({ host: info.host, hostname: info.host, site: info.site, pattern: info.pattern });
    }
    return { sites: out, wildcard: wildcard, total: out.length };
  }

  // Devuelve { sites: [{ host, hostname, site, pattern }], wildcard, total } analizando los patrones en Blood.
  function parseSites(patterns) {
    var list = Array.isArray(patterns) ? patterns.map(String) : [];
    if (!ex) return sitesFallback(list);
    var raw = call(OP.SITES, list.join('\n'));
    if (raw === null) return sitesFallback(list);
    try {
      var o = JSON.parse(raw);
      if (o && Array.isArray(o.sites)) return { sites: o.sites, wildcard: !!o.wildcard, total: Number(o.total) || o.sites.length };
      return sitesFallback(list);
    } catch (_) {
      return sitesFallback(list);
    }
  }

  // --- Traducciones de la interfaz (núcleo Blood 2.7+): la clave es el texto original en español ---
  var i18nCache = {};

  function translate(lang, text) {
    var l = String(lang == null ? 'es' : lang).toLowerCase();
    var s = String(text == null ? '' : text);
    if (!s || l !== 'en') return s;
    var ck = l + '\x1f' + s;
    if (Object.prototype.hasOwnProperty.call(i18nCache, ck)) return i18nCache[ck];
    var out = s;
    if (ex) {
      var raw = call(OP.I18N, l + '\x1f' + s);
      if (raw !== null && raw !== '') out = raw;
    }
    if (Object.keys(i18nCache).length > 4000) i18nCache = {};
    i18nCache[ck] = out;
    return out;
  }

  // --- Ayuda (tabla de atajos) y búsqueda de usuarioscripts en Blood 2.8+ ---
  var KEYMAP_FB = [
    ['Alt-Up', 'Mover línea hacia arriba', 'Move line up'], ['Alt-Down', 'Mover línea hacia abajo', 'Move line down'],
    ['Ctrl-S', 'Guardar', 'Save'], ['Ctrl-Z', 'Deshacer', 'Undo'], ['Ctrl-Y', 'Rehacer', 'Redo'], ['Ctrl-F', 'Buscar', 'Find'],
    ['Ctrl-Space', 'Autocompletar', 'Autocomplete'], ['Esc', 'Atrás o Cerrar', 'Back or close'], ['Ctrl-A', 'Seleccionar todo', 'Select all']
  ];

  // Tabla de atajos del editor para la pestaña Ayuda: [{ k, d }].
  function keymap(platform, lang) {
    var l = String(lang || 'es').toLowerCase() === 'en' ? 'en' : 'es';
    if (!ex) return KEYMAP_FB.map(function (x) { return { k: x[0], d: l === 'en' ? x[2] : x[1] }; });
    var raw = call(OP.HELP, String(platform || 'windows') + '\x1f' + l);
    if (raw === null) return KEYMAP_FB.map(function (x) { return { k: x[0], d: l === 'en' ? x[2] : x[1] }; });
    try {
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  // URL de búsqueda de usuarioscripts (Greasy Fork u OpenUserJS); '' si el proveedor no existe.
  function searchUrl(provider, query) {
    var p = String(provider || 'greasyfork').toLowerCase();
    var q = String(query == null ? '' : query).trim();
    if (!ex) {
      if (p === 'greasyfork') return 'https://greasyfork.org/es/scripts' + (q ? '?q=' + encodeURIComponent(q) : '');
      if (p === 'openuserjs') return 'https://openuserjs.org/scripts' + (q ? '?q=' + encodeURIComponent(q) : '');
      return '';
    }
    var raw = call(OP.SEARCH_URL, p + '\x1f' + q);
    return raw === null ? '' : raw;
  }

  // --- Configuración avanzada en Blood 2.9+: favicon, insignia, externos y orden del popup ---
  function favHost(site) {
    var s = String(site == null ? '' : site).trim().toLowerCase();
    var i = s.indexOf('://');
    if (i >= 0) s = s.slice(i + 3);
    s = s.split('/')[0].split('?')[0].split('#')[0];
    s = s.replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/\.+$/, '');
    return s;
  }

  // URL del favicon según el proveedor (google | duckduckgo). '' para nativo/desconocido.
  function faviconUrl(provider, site, size) {
    var p = String(provider || 'native').toLowerCase();
    if (p !== 'google' && p !== 'duckduckgo') return '';
    if (ex) {
      var raw = call(OP.FAVICON_URL, p + '\x1f' + String(site == null ? '' : site) + '\x1f' + String(size || 64));
      if (raw !== null) return raw;
    }
    var h = favHost(site);
    if (!h) return '';
    if (p === 'google') return 'https://www.google.com/s2/favicons?sz=' + (Number(size) || 64) + '&domain=' + encodeURIComponent(h);
    return 'https://icons.duckduckgo.com/ip2/' + encodeURIComponent(h) + '.ico';
  }

  // Texto de la insignia del icono: modo | en ejecución | únicos en ejecución | ejecuciones totales | pausado.
  function badgeText(mode, running, uniqueRunning, totalRuns, paused) {
    var m = String(mode || 'alltime').toLowerCase();
    var r = Number(running) || 0, u = Number(uniqueRunning) || 0, tot = Number(totalRuns) || 0;
    if (paused || m === 'off') return '';
    if (m === 'active') return r > 0 ? ' ' : '';
    if (ex) {
      var raw = call(OP.BADGE_TEXT, m + '\x1f' + r + '\x1f' + u + '\x1f' + tot + '\x1f' + (paused ? 1 : 0));
      if (raw !== null) return raw;
    }
    var n = m === 'running' ? r : m === 'running_unique' ? u : tot;
    return n > 0 ? String(n) : '';
  }

  // ¿Toca refrescar los recursos externos? intervalo: 0 nunca, 1 siempre, o milisegundos.
  function extDue(interval, lastMs, nowMs) {
    var iv = Number(interval) || 0, last = Number(lastMs) || 0, now = Number(nowMs) || 0;
    if (iv === 0) return false;
    if (iv === 1) return true;
    if (last === 0) return true;
    if (now <= last) return false;
    if (ex) {
      var raw = call(OP.EXT_DUE, iv + '\x1f' + last + '\x1f' + now);
      if (raw !== null) return raw === '1';
    }
    return now - last >= iv;
  }

  // Orden del menú de acción (popup). records: [{ id, name, enabled, installedAt }] -> ids ordenados.
  function popupOrder(mode, records) {
    var m = String(mode || 'auto').toLowerCase();
    var list = Array.isArray(records) ? records.slice() : [];
    if (m !== 'name' && m !== 'enabled' && m !== 'position') return list.map(function (r) { return String(r && r.id != null ? r.id : ''); });
    if (!ex) {
      var idx = list.map(function (r, i) { return i; });
      var nameOf = function (i) { return String((list[i] && list[i].name) || '').toLowerCase(); };
      idx.sort(function (a, b) {
        if (m === 'position') return (Number(list[a].installedAt) || 0) - (Number(list[b].installedAt) || 0) || a - b;
        if (m === 'enabled') {
          var ea = list[a] && list[a].enabled ? 1 : 0, eb = list[b] && list[b].enabled ? 1 : 0;
          if (ea !== eb) return eb - ea;
        }
        var c = nameOf(a) < nameOf(b) ? -1 : nameOf(a) > nameOf(b) ? 1 : 0;
        return c || a - b;
      });
      return idx.map(function (i) { return String(list[i] && list[i].id != null ? list[i].id : ''); });
    }
    var parts = [m];
    for (var i = 0; i < list.length; i++) {
      var r = list[i] || {};
      parts.push([String(r.id == null ? '' : r.id), String(r.name == null ? '' : r.name), r.enabled ? '1' : '0', String(Number(r.installedAt) || 0)].join('\x1f'));
    }
    var raw = call(OP.POPUP_ORDER, parts.join('\x1e'));
    if (raw === null) return list.map(function (r) { return String(r && r.id != null ? r.id : ''); });
    return raw ? raw.split('\n') : [];
  }

  // --- Editor (sección Editor estilo Tampermonkey 5.5.1) en Blood 3.0+ ---
  var EDITOR_OPTS_FB = {
    themes: [['default', 'Predeterminado'], ['monokai', 'Monokai'], ['solarized', 'Solarized'], ['mdn-like', 'MDN-like'], ['eclipse', 'Eclipse'], ['railscasts', 'RailsCasts'], ['zenburn', 'ZenBurn'], ['claude', 'Claude']],
    zooms: ['50', '70', '80', '90', '100', '110', '120', '150'],
    keymaps: [['windows', 'Windows'], ['vscode', 'VSCode'], ['sublime', 'Sublime Text'], ['emacs', 'Emacs'], ['vim', 'Vim']],
    widths: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
    indentWith: [['tabs', 'Pestañas'], ['spaces', 'Espacios']],
    tabModes: [['classic', 'Clásico'], ['smart', 'Inteligente'], ['indent', 'Sangría']],
    highlightSelection: [['cursor', 'Cursor'], ['on', 'Encendido'], ['off', 'Apagado']]
  };
  var EDITOR_DEFAULTS = {
    theme: 'default', zoom: '100', keymap: 'windows', indentWidth: '4', tabSize: '4', indentWith: 'spaces',
    tabMode: 'indent', highlightSelection: 'cursor', enabled: true, wrap: false, reindent: true, saveOnBlur: false,
    noConfirm: true, highlightWs: true, trimWs: true, syntaxCheck: true, maxSyntaxSize: '1000000', linterConfig: '', autocomplete: true
  };

  // Listas de opciones de la sección Editor (temas, zoom, mapeos de teclas, anchos, sangría...).
  function editorOpts() {
    if (ex) {
      var raw = call(OP.EDITOR_OPTS, '');
      if (raw) {
        try {
          return JSON.parse(raw);
        } catch (_) {
          /* respaldo */
        }
      }
    }
    return JSON.parse(JSON.stringify(EDITOR_OPTS_FB));
  }

  // Normaliza las preferencias del editor (campos en orden fijo, separados por \x1f) -> objeto.
  function editorPrefs(fields) {
    var parts = Array.isArray(fields) ? fields : String(fields == null ? '' : fields).split('\x1f');
    var input = parts.map(function (x) { return String(x == null ? '' : x); }).join('\x1f');
    if (ex) {
      var raw = call(OP.EDITOR_PREFS, input);
      if (raw) {
        try {
          return JSON.parse(raw);
        } catch (_) {
          /* respaldo */
        }
      }
    }
    // Respaldo JS sin WASM: mismas reglas de normalizacion que Blood (OP_EDITOR_PREFS).
    var p = input.split('\x1f');
    function f(i) { return p[i] === undefined || p[i] === null ? '' : String(p[i]).trim(); }
    function pick(i, list, def) {
      var v = f(i).toLowerCase();
      return list.indexOf(v) !== -1 ? v : def;
    }
    function flag(i, def) {
      var v = f(i).toLowerCase();
      if (v === '1' || v === 'true' || v === 'on' || v === 'yes' || v === 'si' || v === 's\u00ed') return true;
      if (v === '0' || v === 'false' || v === 'off' || v === 'no') return false;
      return def;
    }
    function intIn(i, lo, hi, def) {
      var v = f(i);
      if (!/^[0-9]+$/.test(v)) return def;
      var n = parseInt(v, 10);
      return n >= lo && n <= hi ? String(n) : def;
    }
    var out = {};
    out.theme = pick(0, EDITOR_OPTS_FB.themes.map(function (x) { return x[0]; }), 'default');
    out.zoom = pick(1, EDITOR_OPTS_FB.zooms, '100');
    out.keymap = pick(2, EDITOR_OPTS_FB.keymaps.map(function (x) { return x[0]; }), 'windows');
    out.indentWidth = intIn(3, 1, 11, '4');
    out.tabSize = intIn(4, 1, 11, '4');
    out.indentWith = pick(5, EDITOR_OPTS_FB.indentWith.map(function (x) { return x[0]; }), 'spaces');
    out.tabMode = pick(6, EDITOR_OPTS_FB.tabModes.map(function (x) { return x[0]; }), 'indent');
    out.highlightSelection = pick(7, EDITOR_OPTS_FB.highlightSelection.map(function (x) { return x[0]; }), 'cursor');
    out.enabled = flag(8, true);
    out.wrap = flag(9, false);
    out.reindent = flag(10, true);
    out.saveOnBlur = flag(11, false);
    out.noConfirm = flag(12, true);
    out.highlightWs = flag(13, true);
    out.trimWs = flag(14, true);
    out.syntaxCheck = flag(15, true);
    out.maxSyntaxSize = intIn(16, 1000, 100000000, '1000000');
    out.linterConfig = f(17).slice(0, 4000);
    out.autocomplete = flag(18, true);
    return out;
  }

  // --- Menú contextual, notificaciones de actualización y CSS Personalizado (Blood 3.1+; ops 34-39) ---
  var NOTIFY_OPTS_LIST = ['off', 'notification', 'changelog'];
  var HIDE_AFTER_LIST = ['0', '15000', '30000', '60000', '300000', '3600000'];

  function cssCleanFallback(text) {
    var s = String(text == null ? '' : text);
    var out = '';
    var bytes = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      var code = s.charCodeAt(i);
      if (ch === '\r') {
        if (s.charAt(i + 1) === '\n') i++;
        ch = '\n';
      } else if (code < 0x20 && ch !== '\n' && ch !== '\t') {
        continue;
      }
      if (s.substr(i, 7).toLowerCase() === '</style') {
        ch = '<\\/style';
        i += 6;
      }
      var add = enc.encode(ch).length;
      if (bytes + add > 20000) break;
      out += ch;
      bytes += add;
    }
    return out.trim();
  }

  // CSS Personalizado limpio (sin `</style`, sin caracteres de control, tope 20000 bytes).
  function userCss(text) {
    var raw = call(OP.USER_CSS, String(text == null ? '' : text));
    if (raw !== null && raw !== undefined) return raw;
    return cssCleanFallback(text);
  }

  function flagText(v, def) {
    if (v === undefined || v === null || v === '') return def ? '1' : '0';
    if (typeof v === 'boolean') return v ? '1' : '0';
    var s = String(v).trim().toLowerCase();
    if (s === '1' || s === 'true' || s === 'on' || s === 'yes' || s === 'si' || s === 's\u00ed') return '1';
    if (s === '0' || s === 'false' || s === 'off' || s === 'no') return '0';
    return def ? '1' : '0';
  }

  // Normaliza notificaciones de actualización, menú contextual y CSS Personalizado (OP_NOTIFY_OPTS -> JSON).
  function notifyOpts(fields) {
    var parts = Array.isArray(fields) ? fields.map(function (x) { return x == null ? '' : String(x); }) : String(fields == null ? '' : fields).split('\x1f');
    var raw = call(OP.NOTIFY_OPTS, parts.join('\x1f'));
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (_) {
        /* respaldo */
      }
    }
    var f = function (i) { return parts[i] === undefined || parts[i] === null ? '' : String(parts[i]).trim(); };
    var mode = NOTIFY_OPTS_LIST.indexOf(f(0).toLowerCase()) !== -1 ? f(0).toLowerCase() : 'changelog';
    var hide = /^[0-9]+$/.test(f(1)) ? String(parseInt(f(1), 10)) : '';
    if (HIDE_AFTER_LIST.indexOf(hide) === -1) hide = '60000';
    return {
      updateNotification: mode,
      updateHideAfter: hide,
      silentScriptUpdate: flagText(f(2), true) === '1',
      contextMenuEnabled: flagText(f(3), true) === '1',
      contextMenuScripts: flagText(f(4), true) === '1',
      contextMenuCommands: flagText(f(5), true) === '1',
      userCss: cssCleanFallback(parts[6] === undefined ? '' : parts[6])
    };
  }

  function ctxLabelFallback(scriptName, cmdName) {
    var sn = String(scriptName || '').trim();
    var cn = String(cmdName || '').trim();
    if (!sn || !cn || cn.indexOf(sn) !== 0) return cn;
    var rest = cn.slice(sn.length).replace(/^[ \-:+\/]+/, '').trim();
    return rest || cn;
  }

  // Plan del menú contextual (OP_CTX_PLAN -> JSON): flags [enabled, scriptsOn, commandsOn] y
  // entradas [kind, enabled, scriptId, scriptName, key, cmdName].
  function ctxMenuPlan(flags, entries) {
    var fl = Array.isArray(flags) ? flags : [flags === undefined ? true : flags, true, true];
    var fstr = [flagText(fl[0], true), flagText(fl[1], true), flagText(fl[2], true)].join('\x1f');
    var list = [];
    for (var n = 0; n < (entries || []).length; n++) {
      var e = entries[n];
      if (Array.isArray(e)) list.push(e.slice(0, 6).map(function (x) { return x == null ? '' : String(x); }));
    }
    var input = fstr + '\x1e' + list.map(function (r) { return r.join('\x1f'); }).join('\x1e');
    var raw = call(OP.CTX_PLAN, input);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (_) {
        /* respaldo */
      }
    }
    // Respaldo JS sin WASM
    var enabled = flagText(fl[0], true) === '1';
    var scriptsOn = flagText(fl[1], true) === '1';
    var commandsOn = flagText(fl[2], true) === '1';
    var items = [];
    if (enabled) {
      var isOn = function (r) { return String(r[1] === undefined ? '1' : r[1]).trim().toLowerCase() !== '0'; };
      var groups = [];
      var i, j;
      for (i = 0; i < list.length; i++) {
        var r = list[i];
        if (r[0] !== 'cmd' || !commandsOn || !isOn(r)) continue;
        if (groups.indexOf(r[2]) !== -1) continue;
        groups.push(r[2]);
        items.push({ id: 'sd-ctx-grp:' + r[2], parent: 'sd-menu-root', kind: 'group', title: r[3], scriptId: r[2], key: '' });
        for (j = 0; j < list.length; j++) {
          var r2 = list[j];
          if (r2[0] === 'cmd' && isOn(r2) && r2[2] === r[2]) {
            items.push({ id: 'sd-cmd:' + r2[4], parent: 'sd-ctx-grp:' + r[2], kind: 'command', title: ctxLabelFallback(r2[3], r2[5]), scriptId: r2[2], key: r2[4] });
          }
        }
      }
      if (scriptsOn) {
        for (i = 0; i < list.length; i++) {
          var rr = list[i];
          if (rr[0] === 'run' && isOn(rr)) {
            items.push({ id: 'sd-run:' + rr[2], parent: 'sd-menu-root', kind: 'run', title: rr[3], scriptId: rr[2], key: '' });
          }
        }
      }
    }
    return { root: 'Tampermonkey', enabled: enabled, items: items };
  }

  function flagsToInput(parts) {
    return parts.map(function (x) { return x === undefined || x === null ? '' : String(x); }).join('\x1f');
  }

  // ¿Instalar automáticamente una actualización o dejarla pendiente? (OP_UPDATE_DECIDE -> {ask, install})
  function updateDecide(fields) {
    var parts = Array.isArray(fields) ? fields : String(fields == null ? '' : fields).split('\x1f');
    var raw = call(OP.UPDATE_DECIDE, flagsToInput(parts));
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (_) {
        /* respaldo */
      }
    }
    var manual = flagText(parts[0], false) === '1';
    var autoInstall = flagText(parts[1], true) === '1';
    var silent = flagText(parts[2], true) === '1';
    var simple = flagText(parts[3], false) === '1';
    var install = !manual && autoInstall && simple && silent;
    return { ask: !manual && !install, install: install };
  }

  // Qué hacer con la notificación: "none" | "pending" | "installed" | "notify" | "open" (OP_UPDATE_NOTIFY).
  function updateNotify(fields) {
    var parts = Array.isArray(fields) ? fields : String(fields == null ? '' : fields).split('\x1f');
    var raw = call(OP.UPDATE_NOTIFY, flagsToInput(parts));
    if (raw) return raw;
    var mode = NOTIFY_OPTS_LIST.indexOf(String(parts[0] == null ? '' : parts[0]).trim().toLowerCase()) !== -1 ? String(parts[0]).trim().toLowerCase() : 'changelog';
    if (flagText(parts[3], false) === '1') return mode === 'off' ? 'none' : mode === 'notification' ? 'notify' : 'open';
    if (mode === 'off') return 'none';
    if (flagText(parts[1], false) === '1') return 'pending';
    if (flagText(parts[2], false) === '1') return 'installed';
    return 'none';
  }

  function simpleMetaFallback(src) {
    var s = String(src || '');
    var start = s.indexOf('// ==UserScript==');
    if (start === -1) return null;
    var end = s.indexOf('// ==/UserScript==', start);
    var head = end === -1 ? s.slice(start) : s.slice(start, end);
    var lines = head.split(/\r?\n/);
    var out = { grant: [], connect: [], require: [], resource: [], match: [], include: [], exclude: [], 'exclude-match': [], run: [], world: [], sandbox: [], noframes: [], 'all-frames': [] };
    var pick = function (key) {
      if (key === 'run-at') return 'run';
      if (key === 'grant' || key === 'connect' || key === 'require' || key === 'resource' || key === 'match' || key === 'include' || key === 'exclude' || key === 'exclude-match' || key === 'sandbox' || key === 'noframes' || key === 'all-frames') return key;
      if (key === 'world' || key === 'inject-into') return 'world';
      return '';
    };
    for (var i = 0; i < lines.length; i++) {
      var m = /^\s*\/\/\s*@([a-zA-Z-]+)\s*(.*)$/.exec(lines[i]);
      if (!m) continue;
      var k = pick(m[1].toLowerCase());
      if (k) out[k].push(m[2].trim());
    }
    var norm = function (arr, cutHash, lower) {
      return arr.map(function (x) { var v = x; if (cutHash) { var h = v.indexOf('#'); if (h !== -1) v = v.slice(0, h); } v = v.trim(); return lower ? v.toLowerCase() : v; }).filter(Boolean).sort().join('|');
    };
    var worldOf = function (o) {
      var w = (o.world[0] || '').toLowerCase();
      if (w === 'main' || w === 'page') return 'MAIN';
      if (w === 'isolated' || w === 'content') return 'ISOLATED';
      var gs = o.grant.map(function (g) { return g.toLowerCase().trim(); }).filter(Boolean);
      if (gs.indexOf('unsafewindow') !== -1) return 'MAIN';
      if (!gs.length || gs.every(function (g) { return g === 'none'; })) return 'MAIN';
      return 'ISOLATED';
    };
    var run = (out.run[0] || '').toLowerCase().replace(/-/g, '_');
    if (run === 'context_menu' || run === 'contextmenu') run = 'context-menu';
    else if (run === 'document_body') run = 'document_body';
    else if (run !== 'document_end' && run !== 'document_idle' && run !== 'document_start') run = 'document_start';
    return {
      grants: norm(out.grant, false, true), connects: norm(out.connect, false, true),
      reqs: norm(out.require, true, true), resources: norm(out.resource, true, true),
      matches: norm(out.match, false, false), includes: norm(out.include, false, false), excludes: norm(out.exclude, false, false),
      excludeMatches: norm(out['exclude-match'], false, false), run: run, world: worldOf(out),
      sandbox: norm(out.sandbox, false, true), noframes: out.noframes.length > 0, allFrames: out['all-frames'].length > 0
    };
  }

  // ¿Actualización sencilla? Mismos permisos, dependencias, patrones, @run-at, mundo y sandbox (OP_UPDATE_SIMPLE).
  function updateSimple(oldSource, newSource) {
    var a = String(oldSource == null ? '' : oldSource);
    var b = String(newSource == null ? '' : newSource);
    var raw = call(OP.UPDATE_SIMPLE, a + '\x1e' + b);
    if (raw === '1' || raw === '0') return raw === '1';
    var ma = simpleMetaFallback(a);
    var mb = simpleMetaFallback(b);
    if (!ma || !mb) return false;
    var keys = ['grants', 'connects', 'reqs', 'resources', 'matches', 'includes', 'excludes', 'excludeMatches', 'run', 'world', 'sandbox', 'noframes', 'allFrames'];
    for (var i = 0; i < keys.length; i++) {
      if (String(ma[keys[i]]) !== String(mb[keys[i]])) return false;
    }
    return true;
  }

  // --- Seguridad avanzada (Blood 3.2+; ops 40-44): filtro de pagina, @connect, cookies, SRI y sandbox ---
  var SECURITY_LISTS = {
    pageFilter: ['off', 'black', 'white', 'black+white'],
    connect: ['off', 'casual', 'ask', 'strict', 'paranoid'],
    cookie: ['all', '!httponly', 'off'],
    sri: ['ignore', 'supported', 'given', 'enforce'],
    sandbox: ['default', 'raw+', 'raw', 'dom'],
    include: ['off', 'match', 'unsafe', 'default']
  };

  function secFlag(v, def) {
    if (typeof v === 'boolean') return v;
    var s = String(v == null ? '' : v).trim().toLowerCase();
    if (s === '1' || s === 'true' || s === 'on' || s === 'yes' || s === 'si' || s === 's\u00ed') return true;
    if (s === '0' || s === 'false' || s === 'off' || s === 'no') return false;
    return def;
  }

  function secPick(raw, list, def) {
    var v = String(raw == null ? '' : raw).trim().toLowerCase();
    return list.indexOf(v) !== -1 ? v : def;
  }

  function secCleanList(text) {
    var seen = [];
    var out = [];
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i].trim();
      if (!l || seen.indexOf(l) !== -1 || seen.length >= 200) continue;
      if (enc.encode(l).length > 1000) {
        var cut = '';
        var bytes = 0;
        for (var j = 0; j < l.length; j++) {
          var n = enc.encode(l.charAt(j)).length;
          if (bytes + n > 1000) break;
          bytes += n;
          cut += l.charAt(j);
        }
        l = cut;
      }
      seen.push(l);
      out.push(l);
    }
    return out.join('\n');
  }

  // Normaliza las preferencias de Seguridad (OP_SECURITY_OPTS -> JSON).
  function securityOpts(fields) {
    var parts = Array.isArray(fields) ? fields.map(function (x) { return x == null ? '' : String(x); }) : String(fields == null ? '' : fields).split('\x1f');
    var raw = call(OP.SECURITY_OPTS, parts.join('\x1f'));
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (_) {
        /* respaldo */
      }
    }
    var f = function (i) { return parts[i] === undefined || parts[i] === null ? '' : String(parts[i]); };
    return {
      pageFilterMode: secPick(f(0), SECURITY_LISTS.pageFilter, 'black'),
      pageWhitelist: secCleanList(f(1)),
      pageBlacklist: secCleanList(f(2)),
      connectMode: secPick(f(3), SECURITY_LISTS.connect, 'ask'),
      cookieAccess: secPick(f(4), SECURITY_LISTS.cookie, 'all'),
      sriMode: secPick(f(5), SECURITY_LISTS.sri, 'supported'),
      sandboxMode: secPick(f(6), SECURITY_LISTS.sandbox, 'default'),
      includeMode: secPick(f(7), SECURITY_LISTS.include, 'default')
    };
  }

  // Compuerta JS del filtro de pagina (misma logica que Blood): declara __sdPageSkip.
  function pageGateFallback(mode, w, b) {
    return (
      "var __sdPageSkip=(function(u){var m=" + JSON.stringify(mode) + ',w=' + JSON.stringify(w) + ',b=' + JSON.stringify(b) +
      ",g=function(p,u){p=String(p).toLowerCase();u=String(u).toLowerCase();var i=0,j=0,s=-1,k=0;while(j<u.length){if(i<p.length&&(p.charAt(i)==='?'||p.charAt(i)===u.charAt(j))){i++;j++;}else if(i<p.length&&p.charAt(i)==='*'){s=i++;k=j;}else if(s!==-1){i=s+1;j=++k;}else{return false;}}while(i<p.length&&p.charAt(i)==='*')i++;return i===p.length;}" +
      ",h=function(l,u){for(var i=0;i<l.length;i++){var p=l[i];if(!p)continue;var r=/^\\/(.*)\\/([a-z]*)$/.exec(p);if(r&&r[1]!==''){try{if(new RegExp(r[1],r[2]).test(u))return true;}catch(e){}}else if(g(p,u))return true;}return false;}" +
      ";var ww=w.length>0?h(w,u):false,bb=b.length>0?h(b,u):false;if(m==='black')return bb;if(m==='white')return w.length>0&&!ww;if(m==='black+white')return bb||(w.length>0&&!ww);return false;})(String(location.href));"
    );
  }

  // Devuelve el codigo JS de la compuerta del filtro de pagina o "" si no aplica (OP_PAGE_FILTER_GATE).
  function pageFilterGate(mode, whitelist, blacklist) {
    var raw = call(OP.PAGE_FILTER_GATE, [mode == null ? '' : String(mode), whitelist == null ? '' : String(whitelist), blacklist == null ? '' : String(blacklist)].join('\x1f'));
    if (raw !== null && raw !== undefined) return raw;
    var o = securityOpts([mode, whitelist, blacklist, '', '', '', '']);
    var m = o.pageFilterMode;
    var w = o.pageWhitelist ? o.pageWhitelist.split('\n') : [];
    var b = o.pageBlacklist ? o.pageBlacklist.split('\n') : [];
    if (m === 'off' || (m === 'black' && !b.length) || (m === 'white' && !w.length) || (m === 'black+white' && !w.length && !b.length)) return '';
    return pageGateFallback(m, w, b);
  }

  // Permitir / denegar / preguntar una conexion @connect (OP_CONNECT_DECIDE).
  // Campos: mode | hasConnect | listed | hasNone | userAllow | userForbid
  function connectDecide(fields) {
    var parts = Array.isArray(fields) ? fields : String(fields == null ? '' : fields).split('\x1f');
    var raw = call(OP.CONNECT_DECIDE, parts.map(function (x) { return x == null ? '' : String(x); }).join('\x1f'));
    if (raw === 'allow' || raw === 'deny' || raw === 'ask') return raw;
    var mode = secPick(parts[0], SECURITY_LISTS.connect, 'ask');
    var hasC = secFlag(parts[1], false);
    var listed = secFlag(parts[2], false);
    var none = secFlag(parts[3], false);
    var userAllow = secFlag(parts[4], false);
    var userForbid = secFlag(parts[5], false);
    if (userForbid) return 'deny';
    if (mode === 'off') return 'allow';
    if (userAllow) return 'allow';
    if (none) return 'deny';
    if (listed) return mode === 'paranoid' ? 'ask' : 'allow';
    if (!hasC) return mode === 'casual' ? 'allow' : mode === 'strict' ? 'deny' : 'ask';
    return mode === 'strict' ? 'deny' : 'ask';
  }

  // Politica de cookies para GM_cookie (OP_COOKIE_ACCESS): "allow" | "strip" | "deny".
  function cookieAccess(action, mode, httpOnly) {
    var raw = call(OP.COOKIE_ACCESS, [action == null ? '' : String(action), mode == null ? '' : String(mode), httpOnly ? '1' : '0'].join('\x1f'));
    if (raw === 'allow' || raw === 'strip' || raw === 'deny') return raw;
    var m = secPick(mode, SECURITY_LISTS.cookie, 'all');
    var act = String(action == null ? '' : action).trim().toLowerCase();
    if (m === 'off') return 'deny';
    if (m === '!httponly') {
      if (act === 'list') return 'strip';
      if (httpOnly) return 'deny';
    }
    return 'allow';
  }

  // Politica SRI para @require/@resource (OP_SRI_DECISION): "skip" | "verify" | "require" | "ok".
  function sriDecision(mode, hasHash, remote) {
    var raw = call(OP.SRI_DECISION, [mode == null ? '' : String(mode), hasHash ? '1' : '0', remote ? '1' : '0'].join('\x1f'));
    if (raw === 'skip' || raw === 'verify' || raw === 'require' || raw === 'ok') return raw;
    var m = secPick(mode, SECURITY_LISTS.sri, 'supported');
    if (m === 'ignore') return 'skip';
    if (hasHash) return 'verify';
    if (m === 'enforce' && remote) return 'require';
    return 'ok';
  }

  // --- Descargas (Blood 3.3+; ops 45-46): Modo de Descarga y lista blanca de extensiones ---
  var DOWNLOAD_MODES = ['default', 'off', 'native', 'chrome'];

  // Normaliza «Modo de Descarga» y la lista blanca (OP_DOWNLOADS_OPTS -> JSON).
  function downloadsOpts(fields) {
    var parts = Array.isArray(fields) ? fields.map(function (x) { return x == null ? '' : String(x); }) : String(fields == null ? '' : fields).split('\x1f');
    var raw = call(OP.DOWNLOADS_OPTS, parts.join('\x1f'));
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (_) {
        /* respaldo */
      }
    }
    var f = function (i) { return parts[i] === undefined || parts[i] === null ? '' : String(parts[i]); };
    return { downloadsMode: secPick(f(0), DOWNLOAD_MODES, 'default'), downloadWhitelist: secCleanList(f(1)) };
  }

  // ¿Permite la lista blanca guardar este archivo? (OP_DOWNLOAD_DECIDE).
  // Las líneas «.ext» y la decisión final las resuelve Blood; las líneas «/regex/» se evalúan aquí (RegExp de JS).
  function downloadAllowed(mode, whitelist, url, filename) {
    var md = secPick(mode, DOWNLOAD_MODES, 'default');
    if (md === 'off') return false;
    var clean = secCleanList(whitelist);
    var lines = clean ? clean.split('\n') : [];
    var name = String(filename || '').trim();
    var path = '';
    try {
      path = decodeURIComponent(new URL(String(url || '')).pathname || '');
    } catch (_) {
      path = String(url || '').split(/[?#]/)[0];
    }
    var cands = [];
    if (name) cands.push(name);
    if (path) {
      cands.push(path);
      var base = path.slice(path.lastIndexOf('/') + 1);
      if (base && cands.indexOf(base) === -1) cands.push(base);
    }
    var hit = false;
    for (var i = 0; i < lines.length && !hit; i++) {
      var p = lines[i];
      if (p.charAt(0) !== '/') continue;
      var body = '';
      var flags = 'i';
      var m = /^\/(.*)\/([a-z]*)$/.exec(p);
      if (m && m[1]) {
        body = m[1];
        flags = m[2] || '';
        if (flags.indexOf('i') === -1) flags += 'i';
      } else {
        body = p.slice(1).replace(/\/$/, '');
      }
      if (!body) continue;
      if (body.charAt(body.length - 1) !== '$') body += '$';
      try {
        var re = new RegExp(body, flags);
        for (var j = 0; j < cands.length; j++) {
          if (re.test(cands[j])) {
            hit = true;
            break;
          }
        }
      } catch (_) {
        /* patrón no válido: se ignora */
      }
    }
    var raw = call(OP.DOWNLOAD_DECIDE, [md, clean, cands.join('\n'), hit ? '1' : '0'].join('\x1f'));
    if (raw === 'allow' || raw === 'deny') return raw === 'allow';
    if (hit) return true;
    for (var k = 0; k < lines.length; k++) {
      var line = lines[k];
      if (line.charAt(0) !== '.') continue;
      var ext = line.toLowerCase();
      for (var c = 0; c < cands.length; c++) {
        var v = cands[c].toLowerCase();
        if (v.length >= ext.length && v.slice(v.length - ext.length) === ext) return true;
      }
    }
    return false;
  }

  // --- Verificaci\u00f3n en Lista Negra (Blood 3.7+; ops 47-48): lista manual de userscripts y @require ---
  function regexFromLiteral(raw) {
    var s = String(raw || '').trim();
    if (s.length < 3 || s.charAt(0) !== '/') return null;
    var last = s.lastIndexOf('/');
    if (last <= 0) return null;
    var body = s.slice(1, last);
    var flags = s.slice(last + 1);
    if (!/^[a-z]*$/i.test(flags)) return null;
    try {
      return new RegExp(body, flags);
    } catch (_) {
      return null;
    }
  }

  // Normaliza la lista negra manual (OP_BLACKLIST_OPTS -> JSON).
  function blacklistOpts(fields) {
    var parts = Array.isArray(fields) ? fields.map(function (x) { return x == null ? '' : String(x); }) : String(fields == null ? '' : fields).split('\x1f');
    var raw = call(OP.BLACKLIST_OPTS, parts.join('\x1f'));
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (_) {
        /* respaldo */
      }
    }
    var f = function (i) { return parts[i] === undefined || parts[i] === null ? '' : String(parts[i]); };
    return { blacklistSource: secPick(f(0), ['off', 'only_manual'], 'only_manual'), requireBlacklist: secCleanList(f(1)) };
  }

  // \u00bfEst\u00e1 vetada esta URL? (OP_BLACKLIST_MATCH): texto literal y decisi\u00f3n en Blood; /regex/ en JS.
  function blacklistMatch(source, entries, url) {
    var src = secPick(source, ['off', 'only_manual'], 'only_manual');
    if (src === 'off') return false;
    var clean = secCleanList(entries);
    var u = String(url == null ? '' : url).trim();
    if (!u) return false;
    var lines = clean ? clean.split('\n') : [];
    var hit = false;
    for (var i = 0; i < lines.length && !hit; i++) {
      var p = lines[i];
      if (p.charAt(0) !== '/') continue;
      var re = regexFromLiteral(p);
      if (re && re.test(u)) hit = true;
    }
    var raw = call(OP.BLACKLIST_MATCH, [src, clean, u, hit ? '1' : '0'].join('\x1f'));
    if (raw === 'block') return true;
    if (raw === 'allow') return false;
    if (hit) return true;
    for (var k = 0; k < lines.length; k++) {
      var line = lines[k];
      if (line.charAt(0) !== '/' && u.indexOf(line) !== -1) return true;
    }
    return false;
  }

  // --- Permitir archivos locales (Blood 3.8+; ops 49-50): archivos locales en p\u00e1ginas, @require/@resource y peticiones ---
  // all | externals (predeterminado de TM) | off
  var FILE_ACCESS_MODES = ['all', 'externals', 'off'];

  function fileAccessOpts(mode) {
    var raw = call(OP.FILE_ACCESS_OPTS, String(mode == null ? '' : mode));
    if (raw) {
      var v = String(raw).trim().toLowerCase();
      if (FILE_ACCESS_MODES.indexOf(v) !== -1) return v;
    }
    var m = String(mode == null ? '' : mode).trim().toLowerCase();
    return FILE_ACCESS_MODES.indexOf(m) !== -1 ? m : 'externals';
  }

  // \u00bfSe permite el acceso? context: 'page' (ejecutar en file://), 'externals' (@require/@resource locales),
  // 'request' (GM_xmlhttpRequest a file://, con declared=true si la URL es un @require/@resource del script).
  function fileAccessDecide(mode, context, declared) {
    var fm = fileAccessOpts(mode);
    var ctx = String(context == null ? '' : context).trim().toLowerCase();
    var raw = call(OP.FILE_ACCESS_DECIDE, [fm, ctx, declared ? '1' : '0'].join('\x1f'));
    if (raw === 'allow') return true;
    if (raw === 'deny') return false;
    if (fm === 'all') return true;
    if (fm === 'off') return false;
    if (ctx === 'page' || ctx === 'externals') return true;
    return ctx === 'request' && !!declared;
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
    parseHostList: parseHostList,
    hostBlocked: hostBlocked,
    patternHost: patternHost,
    filterMatches: filterMatches,
    normalizeTags: normalizeTags,
    mergeTags: mergeTags,
    relTime: relTime,
    funcBadges: funcBadges,
    siteKind: siteKind,
    filterSort: filterSort,
    rowInfo: rowInfo,
    parseSites: parseSites,
    translate: translate,
    keymap: keymap,
    searchUrl: searchUrl,
    faviconUrl: faviconUrl,
    badgeText: badgeText,
    extDue: extDue,
    popupOrder: popupOrder,
    editorOpts: editorOpts,
    editorPrefs: editorPrefs,
    ctxMenuPlan: ctxMenuPlan,
    notifyOpts: notifyOpts,
    updateDecide: updateDecide,
    updateNotify: updateNotify,
    updateSimple: updateSimple,
    userCss: userCss,
    securityOpts: securityOpts,
    pageFilterGate: pageFilterGate,
    connectDecide: connectDecide,
    cookieAccess: cookieAccess,
    sriDecision: sriDecision,
    downloadsOpts: downloadsOpts,
    downloadAllowed: downloadAllowed,
    blacklistOpts: blacklistOpts,
    blacklistMatch: blacklistMatch,
    fileAccessOpts: fileAccessOpts,
    fileAccessDecide: fileAccessDecide,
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
