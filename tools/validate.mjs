#!/usr/bin/env node
// Validación local de Bloodmonkey: manifest, ausencia de scripts fijos, núcleo Blood
// (wasm/core.wasm), planificador, matching, transpiladores y coherencia del glue JS.
// Uso: node tools/validate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'core.js'));

let fail = 0;
let total = 0;
function check(cond, label) {
  total++;
  if (!cond) { fail++; console.log('FAIL:', label); } else console.log('ok  :', label);
}
function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}
function contains(hay, needle) {
  return typeof hay === 'string' && hay.includes(needle);
}

// ---------------------------------------------------------------------------
// manifest.json y estructura
// ---------------------------------------------------------------------------
const manifest = JSON.parse(read('manifest.json'));
check(manifest.manifest_version === 3, 'manifest v3');
const perms = manifest.permissions || [];
check(perms.includes('userScripts'), 'permiso userScripts (scripts dinámicos como Tampermonkey)');
check(perms.includes('scripting') && perms.includes('storage'), 'permissions scripting/storage (puente fijo, almacenamiento)');
check(perms.includes('unlimitedStorage'), 'permiso unlimitedStorage para guardar userscripts grandes');
check(perms.includes('favicon'), 'permiso favicon (icono de la página de cada script)');
check(/^Bloodmonkey/.test(manifest.name || '') && manifest.short_name === 'Bloodmonkey' && manifest.action && manifest.action.default_title === 'Bloodmonkey' && !/Tampermonkey/i.test(JSON.stringify(manifest)), 'marca Bloodmonkey en el manifest (sin marca Tampermonkey)');
for (const p of ['notifications', 'cookies', 'alarms', 'contextMenus']) check(perms.includes(p), 'permiso ' + p + ' (GM_notification/GM_cookie/menús/updates)');
check((manifest.host_permissions || []).includes('<all_urls>'), 'host_permissions <all_urls>');
const csp = (manifest.content_security_policy && manifest.content_security_policy.extension_pages) || '';
check(csp.includes("'wasm-unsafe-eval'") && !csp.includes("'unsafe-eval'") && !csp.includes("'unsafe-inline'"), 'CSP permite WASM sin unsafe-eval/unsafe-inline');
for (const k of Object.keys(manifest.icons)) {
  const p = path.join(ROOT, manifest.icons[k]);
  check(fs.existsSync(p), 'icono existe ' + manifest.icons[k]);
  if (fs.existsSync(p)) {
    const b = fs.readFileSync(p);
    check(b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a', 'PNG firma ' + manifest.icons[k]);
    check(b.readUInt32BE(16) === Number(k) && b.readUInt32BE(20) === Number(k), 'PNG dimensiones ' + manifest.icons[k]);
  }
}
for (const rel of [manifest.background.service_worker, manifest.action.default_popup, manifest.options_ui.page, 'manager.js', 'manager.css', 'popup.js', 'popup.css', 'install.html', 'install.css', 'install.js', 'vendor/acorn.js', 'core.js', 'gm-core.js', 'transport-user.js', 'transport-main.js', 'bridge.js', 'wasm/core.wasm']) {
  check(fs.existsSync(path.join(ROOT, rel)), 'existe ' + rel);
}

// Sin scripts fijos ni catálogo empaquetado: los scripts los instala el usuario.
for (const rel of ['scripts', 'meta', 'main', 'catalog.js', 'tools/build_catalog.py']) {
  check(!fs.existsSync(path.join(ROOT, rel)), 'no viene empaquetado ' + rel);
}
const jsFiles = ['background.js', 'bridge.js', 'core.js', 'gm-core.js', 'transport-user.js', 'transport-main.js', 'popup.js', 'manager.js', 'install.js', 'tools/package.mjs', 'tools/e2e-smoke.mjs'];
for (const f of jsFiles) {
  let syntaxOk = true;
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, f)], { stdio: 'pipe' });
  } catch (_) {
    syntaxOk = false;
  }
  check(syntaxOk, 'sintaxis JS válida ' + f);
}

// ---------------------------------------------------------------------------
// Núcleo Blood (WASM)
// ---------------------------------------------------------------------------
const wasmPath = path.join(ROOT, 'wasm', 'core.wasm');
const wasmBytes = fs.readFileSync(wasmPath);
check(wasmBytes.subarray(0, 4).toString('hex') === '0061736d', 'wasm/core.wasm tiene cabecera WebAssembly');
check(core.load(wasmBytes), 'core.js carga wasm/core.wasm en Node');
check(core.available(), 'núcleo Blood disponible');
check(core.version() === '3.12.1', 'versión del núcleo = 3.12.1 (' + core.version() + ')');
check(manifest.version === '2.41.0', 'versión del manifest = 2.41.0');
const langs = core.languages();
const langIds = langs.map((l) => l.id);
for (const id of ['javascript', 'typescript', 'css', 'scss', 'html', 'json', 'userscript']) {
  check(langIds.includes(id), 'lenguaje registrado: ' + id);
}
check(langs.filter((l) => l.transpile).map((l) => l.id).sort().join(',') === 'scss,typescript', 'lenguajes con transpilador: typescript, scss');

// ---------------------------------------------------------------------------
// Patrones @match (validación para la API de Chrome)
// ---------------------------------------------------------------------------
const goodPatterns = ['<all_urls>', 'https://www.twitch.tv/*', 'https://twitch.tv/*', 'https://m.twitch.tv/*', '*://*.gallery.example.com/*', '*://*.stream-tools.example.com/free-*', 'https://blog.example.org/*', 'https://www.blog.example.org/*', '*://cosplay-art.example.net/*', '*://*.cosplay-art.example.net/*', 'http://localhost/*', 'file:///*', 'ftp://files.example.com/pub/*', '*://*/*'];
const badPatterns = ['', 'no es un patron', 'https://ejemplo.com', 'https://*.ejemplo.com:8443/*', 'https://ejemplo.com/* con espacio', 'mailto://ejemplo.com/*', 'https://*foo.com/*', 'https:///*', 'http://localhost:3000/*'];
for (const p of goodPatterns) check(core.validPattern(p) === true, 'patrón válido: ' + p);
for (const p of badPatterns) check(core.validPattern(p) === false, 'patrón rechazado: ' + JSON.stringify(p));

// ---------------------------------------------------------------------------
// @connect y comparación de versiones (Blood)
// ---------------------------------------------------------------------------
{
  const page = 'https://juego.example.com/nivel/1';
  check(core.connectAllowed(['api.ejemplo.com'], page, 'https://api.ejemplo.com/v1') === true, '@connect: dominio exacto permitido');
  check(core.connectAllowed(['ejemplo.com'], page, 'https://cdn.ejemplo.com/a.js') === true, '@connect: dominio permite subdominios');
  check(core.connectAllowed(['ejemplo.com'], page, 'https://ejemplo.com.evil.net/a') === false, '@connect: rechaza sufijo engañoso');
  check(core.connectAllowed(['*'], page, 'https://cualquiera.org/x') === true, '@connect * permite todo');
  check(core.connectAllowed(['self'], page, 'https://juego.example.com/api') === true, '@connect self permite el host de la página');
  check(core.connectAllowed(['self'], page, 'https://example.com/api') === false, '@connect self rechaza otro host');
  check(core.connectAllowed(['localhost'], page, 'http://127.0.0.1:3000/x') === true, '@connect localhost permite 127.0.0.1');
  check(core.connectAllowed([], page, 'https://api.ejemplo.com/v1') === false, '@connect vacío no permite nada');
  check(core.versionCmp('1.0.0', '1.0.1') === -1 && core.versionCmp('1.10.0', '1.2.0') === 1 && core.versionCmp('1.0', '1.0.0') === 0, 'versionCmp: comparación semver');
  check(core.versionCmp('1.0.0-beta', '1.0.0') === -1 && core.versionCmp('v2.1', '2.1.0') === 0, 'versionCmp: prerelease y prefijo v');
{
  const recs = [
    { id: 'a', name: 'Zeta', description: 'z', namespace: 'n', tags: 'utilidades', matches: 'https://z.example/*', enabled: true, hasUpdate: false, size: 300, version: '1.2.0', updatedAt: 100, sites: 1, runs: 5 },
    { id: 'b', name: 'Alfa', description: 'a', namespace: 'n', tags: 'productividad, twitch', matches: 'https://a.example/*', enabled: false, hasUpdate: true, size: 200, version: '1.10.0', updatedAt: 300, sites: 2, runs: 0 },
    { id: 'c', name: 'Mid', description: 'm', namespace: 'n', tags: '', matches: 'https://m.example/*', enabled: true, hasUpdate: true, size: 100, version: '2.0.0', updatedAt: 200, sites: 3, runs: 9 }
  ];
  const fs1 = core.filterSort(recs, { query: '', filter: 'all', sort: 'name', dir: 1, tag: '', now: 0 });
  check(fs1.join(',') === 'b,c,a', 'filterSort (Blood): orden por nombre y filtro de texto/estado/etiqueta (' + fs1.join(',') + ')');
  check(core.filterSort(recs, { query: '', filter: 'on', sort: 'name', dir: 1, tag: '', now: 0 }).join(',') === 'c,a' && core.filterSort(recs, { query: 'twitch', filter: 'all', sort: 'name', dir: 1, tag: '', now: 0 }).join(',') === 'b' && core.filterSort(recs, { query: '', filter: 'all', sort: 'name', dir: 1, tag: 'utilidades', now: 0 }).join(',') === 'a', 'filterSort (Blood): filtros on/off/updates, búsqueda y etiqueta');
  check(core.filterSort(recs, { query: '', filter: 'all', sort: 'version', dir: 1, tag: '', now: 0 }).join(',') === 'a,b,c' && core.filterSort(recs, { query: '', filter: 'all', sort: 'runs', dir: 1, tag: '', now: 0 }).join(',') === 'b,a,c' && core.filterSort(recs, { query: '', filter: 'all', sort: 'updated', dir: 1, tag: '', now: 0 }).join(',') === 'b,c,a', 'filterSort (Blood): orden por versión, ejecuciones y actualización');
  const ri = core.rowInfo({ size: 476, updatedAt: 999999940000, grants: ['GM_getValue', 'GM_setValue'], matches: ['https://github.com/*'] }, 1000000000000);
  check(ri.size === '476 B' && ri.time === '1 min' && ri.badges.join(',') === 'lock,db' && ri.site === 'https', 'rowInfo (Blood): tamaño, tiempo relativo, insignias y sitio en una llamada (' + JSON.stringify(ri) + ')');
  const ps = core.parseSites(['*://*.twitch.tv/*', 'https://github.com/*', 'https://www.github.com/x', 'https://gist.github.com/*', '<all_urls>', '/^https:\\/\\/docs\\.ejemplo\\.org\\/v[0-9]+\\//']);
  check(ps.sites.map((x) => x.site).join('|') === 'https://twitch.tv/|https://github.com/|https://gist.github.com/|https://docs.ejemplo.org/' && ps.wildcard === true && ps.total === 4, 'parseSites (Blood): sitios deduplicados (www incluido), regex y <all_urls> (' + ps.sites.map((x) => x.site).join(', ') + ')');
  check(core.translate('en', 'Configuración') === 'Settings' && core.translate('en', 'Última actualización') === 'Last updated' && core.translate('es', 'Configuración') === 'Configuración' && core.translate('en', 'texto sin traducir') === 'texto sin traducir', 'translate (Blood): i18n es→en con caída al texto original');
  const kmEs = core.keymap('windows', 'es');
  const kmEn = core.keymap('windows', 'en');
  check(kmEs.length === 52 && kmEs[0].k === 'Alt-Up' && kmEs[0].d === 'Mover línea hacia arriba' && kmEn[0].d === 'Move line up' && kmEs.some((x) => x.k === 'Ctrl-S' && x.d === 'Guardar'), 'keymap (Blood): tabla de atajos es/en para la pestaña Ayuda (' + kmEs.length + ' atajos)');
  check(core.searchUrl('greasyfork', 'twitch chat') === 'https://greasyfork.org/es/scripts?q=twitch%20chat' && core.searchUrl('greasyfork', '') === 'https://greasyfork.org/es/scripts' && core.searchUrl('nope', 'x') === '', 'searchUrl (Blood): URL de búsqueda codificada y proveedor desconocido vacío');
  check(core.faviconUrl('google', 'https://twitch.tv/x', 16) === 'https://www.google.com/s2/favicons?sz=16&domain=twitch.tv' && core.faviconUrl('google', '*.example.com', 0) === 'https://www.google.com/s2/favicons?sz=64&domain=example.com' && core.faviconUrl('duckduckgo', 'https://user@News.YCombinator.com:443/x', 32) === 'https://icons.duckduckgo.com/ip2/news.ycombinator.com.ico' && core.faviconUrl('native', 'twitch.tv', 16) === '' && core.faviconUrl('google', '', 16) === '', 'faviconUrl (Blood): Google / DuckDuckGo / nativo');
  check(core.badgeText('alltime', 0, 0, 7, false) === '7' && core.badgeText('running', 2, 2, 7, false) === '2' && core.badgeText('running', 0, 0, 7, false) === '' && core.badgeText('running_unique', 0, 3, 7, false) === '3' && core.badgeText('active', 1, 1, 0, false) === ' ' && core.badgeText('active', 0, 0, 9, false) === '' && core.badgeText('alltime', 1, 1, 7, true) === '' && core.badgeText('off', 1, 1, 7, false) === '', 'badgeText (Blood): modos off / sin texto / todas / en ejecucion / unicos y pausa');
  check(core.extDue(0, 0, 999999) === false && core.extDue(1, 999999, 1000000) === true && core.extDue(1000, 0, 5000) === true && core.extDue(1000, 4000, 5000) === true && core.extDue(1000, 4500, 5000) === false && core.extDue(1000, 5000, 5000) === false, 'extDue (Blood): Nunca / Siempre / intervalo en ms para recursos externos');
  check(core.popupOrder('name', [{ id: 'b', name: 'Beta', enabled: true, installedAt: 20 }, { id: 'a', name: 'alpha', enabled: false, installedAt: 10 }, { id: 'c', name: 'Gamma', enabled: true, installedAt: 30 }]).join(',') === 'a,b,c' && core.popupOrder('enabled', [{ id: 'b', name: 'Beta', enabled: false, installedAt: 20 }, { id: 'a', name: 'alpha', enabled: true, installedAt: 10 }, { id: 'c', name: 'Gamma', enabled: false, installedAt: 30 }]).join(',') === 'a,b,c' && core.popupOrder('position', [{ id: 'b', name: 'Beta', enabled: true, installedAt: 20 }, { id: 'a', name: 'alpha', enabled: false, installedAt: 10 }]).join(',') === 'a,b' && core.popupOrder('auto', [{ id: 'c', name: 'Gamma', enabled: true, installedAt: 30 }, { id: 'a', name: 'alpha', enabled: false, installedAt: 10 }]).join(',') === 'c,a', 'popupOrder (Blood): orden del popup por nombre, habilitado, posicion y automatico');
  check(core.translate('en', 'Servicio de Favicon:') === 'Favicon service:' && core.translate('en', 'Men\u00fa de Acciones') === 'Action Menu' && core.translate('en', 'Instancias de ejecuci\u00f3n de todos los tiempos') === 'All-time run instances', 'translate (Blood 2.9): cadenas nuevas de Configuracion avanzada');
}
}

// ---------------------------------------------------------------------------
// Matching de URLs (Blood)
// ---------------------------------------------------------------------------
const matchCases = {
  cosplay: {
    yes: ['https://cosplay-art.example.net/', 'https://www.cosplay-art.example.net/photoset/x', 'https://cloud-box.example.com/s/abc', 'https://www.cloud-box-alt.example.com/s/x', 'http://drive-box.example.net/x'],
    no: ['https://notcosplay-art.example.net/', 'https://cosplay-art.example.net.evil.com/', 'https://example.com/', 'ftp://cosplay-art.example.net/x']
  },
  streamline: {
    yes: ['https://www.twitch.tv/directory', 'https://twitch.tv/foo', 'https://m.twitch.tv/bar'],
    no: ['http://www.twitch.tv/', 'https://www.twitch.tv.evil.com/', 'https://example.com/']
  },
  gallery: {
    yes: ['https://gallery.example.com/x', 'https://www.gallery.example.com/album/1', 'http://cdn.gallery.example.com/a.jpg'],
    no: ['https://gallery.example.com.evil.com/', 'https://example.com/', 'http://notgallery.example.com/x']
  },
  blog: {
    yes: ['https://blog.example.org/', 'https://www.blog.example.org/x'],
    no: ['http://blog.example.org/', 'https://example.com/', 'https://blog.example.org.evil.com/']
  },
  streamtools: {
    yes: ['https://stream-tools.example.com/free-test', 'http://www.stream-tools.example.com/free-trial'],
    no: ['https://stream-tools.example.com/pricing', 'https://example.com/free-x']
  }
};
const scriptMatches = {
  cosplay: ['*://cosplay-art.example.net/*', '*://*.cosplay-art.example.net/*', '*://cloud-box.example.com/*', '*://*.cloud-box.example.com/*', '*://cloud-box-alt.example.com/*', '*://*.cloud-box-alt.example.com/*', '*://drive-box.example.net/*', '*://*.drive-box.example.net/*', '*://sync-box.example.org/*', '*://*.sync-box.example.org/*', '*://file-box.example.com/*', '*://*.file-box.example.com/*', '*://media-box.example.net/*', '*://*.media-box.example.net/*'],
  streamline: ['https://www.twitch.tv/*', 'https://twitch.tv/*', 'https://m.twitch.tv/*'],
  gallery: ['*://*.gallery.example.com/*'],
  blog: ['https://blog.example.org/*', 'https://www.blog.example.org/*'],
  streamtools: ['*://*.stream-tools.example.com/free-*']
};
for (const [id, t] of Object.entries(matchCases)) {
  for (const url of t.yes) check(scriptMatches[id].some((p) => core.match(p, url)), `match ${id} acepta ${url}`);
  for (const url of t.no) check(!scriptMatches[id].some((p) => core.match(p, url)), `match ${id} rechaza ${url}`);
}

// ---------------------------------------------------------------------------
// Metadatos (Blood)
// ---------------------------------------------------------------------------
{
  const src = "// ==UserScript==\n// @name         Demo Script\n// @namespace    https://demo.example/\n// @version      1.2.3\n// @description  Hola mundo\n// @match        *://*.demo.example/*\n// @match        https://otro.example/x*\n// @exclude      *://*.demo.example/privado/*\n// @grant        GM_getValue\n// @grant        GM_setValue\n// @connect      api.demo.example\n// @run-at       document-idle\n// @noframes\n// ==/UserScript==\n\nconsole.log('hola');\n";
  const m = core.parseMeta(src);
  check(m && m.ok === true && m.name === 'Demo Script' && m.version === '1.2.3', 'parseMeta: cabecera completa');
  check(m.matches.length === 2 && m.excludes.length === 1 && m.grants.length === 2 && m.connects.length === 1 && m.noframes === true, 'parseMeta: directivas');
  check(m.runAt === 'document_idle' && m.world === 'ISOLATED', 'parseMeta: runAt normalizado y mundo automático');
  check(m.errors.length === 0 && m.warnings.length === 0, 'parseMeta: sin errores ni avisos');
}
{
  const a = core.parseMeta('// ==UserScript==\n// @name A\n// @version 1.0\n// @match *://x.example/*\n// @grant none\n// ==/UserScript==\n');
  check(a.world === 'MAIN' && a.grants[0] === 'none', 'mundo MAIN con @grant none');
  const b = core.parseMeta('// ==UserScript==\n// @name B\n// @version 1.0\n// @match *://x.example/*\n// ==/UserScript==\n');
  check(b.world === 'MAIN', 'mundo MAIN sin @grant');
  const c = core.parseMeta('// ==UserScript==\n// @name C\n// @version 1.0\n// @match *://x.example/*\n// @grant GM_addStyle\n// @grant unsafeWindow\n// ==/UserScript==\n');
  check(c.world === 'MAIN', 'mundo MAIN con unsafeWindow');
  const d = core.parseMeta('// ==UserScript==\n// @name D\n// @version 1.0\n// @match *://x.example/*\n// @grant GM_getValue\n// ==/UserScript==\n');
  check(d.world === 'ISOLATED' && d.warnings.length === 0, 'mundo ISOLATED con APIs GM');
  const e = core.parseMeta('// ==UserScript==\n// @name E\n// @version 1.0\n// @match *://x.example/*\n// @grant GM_getValue\n// @world main\n// ==/UserScript==\n');
  check(e.world === 'MAIN', '@world main fuerza MAIN');
  const f = core.parseMeta('// ==UserScript==\n// @name F\n// @version 1.0\n// @match *://x.example/*\n// @inject-into content\n// ==/UserScript==\n');
  check(f.world === 'ISOLATED', '@inject-into content fuerza ISOLATED');
}
{
  const m = core.parseMeta("console.log('sin cabecera');");
  check(m.ok === false && m.errors.length === 2, 'parseMeta: sin cabecera → error');
  const bad = core.parseMeta('// ==UserScript==\n// @name X\n// @version 1.0\n// @match https://ejemplo.com\n// @match https://*.ok.example/*\n// ==/UserScript==\n');
  check(bad.ok === true, 'parseMeta: un @match inválido no invalida la cabecera');
  check(bad.warnings.some((w) => contains(w, 'no válido para Chrome') && contains(w, 'https://ejemplo.com')), 'parseMeta: avisa del @match inválido para Chrome');
  const none = core.parseMeta('// ==UserScript==\n// @name X\n// @match *://x.example/*\n// @grant none\n// @grant GM_addValueChangeListener\n// ==/UserScript==\n');
  check(none.warnings.some((w) => contains(w, 'No combines @grant none')), 'parseMeta: avisa de @grant none + APIs GM');
}
{
  const full = '// ==UserScript==\n// @name Full\n// @version 2.0\n// @copyright 2026 Yo\n// @icon64 https://ejemplo.com/i64.png\n// @website https://ejemplo.com\n// @source https://ejemplo.com/src\n// @tag productividad\n// @tag otro\n// @antifeature ads Mostramos anuncios\n// @antifeature:fr tracking Analyse\n// @sandbox JavaScript\n// @run-in incognito-tabs\n// @grant window.close\n// @grant GM_registerMenuCommand\n// @match *://x.example/*\n// @require https://cdn.example/lib.js#sha256=abcd\n// @resource icono https://cdn.example/icon.png\n// ==/UserScript==\n';
  const m = core.parseMeta(full);
  check(m.ok === true && m.copyright === '2026 Yo' && m.icon64 === 'https://ejemplo.com/i64.png', 'parseMeta: @copyright e @icon64');
  check(m.website === 'https://ejemplo.com' && m.source === 'https://ejemplo.com/src', 'parseMeta: @website y @source');
  check(JSON.stringify(m.tags) === JSON.stringify(['productividad', 'otro']), 'parseMeta: @tag múltiple');
  check(m.antifeatures.length === 2 && m.antifeatures[0].includes('ads'), 'parseMeta: @antifeature y variantes de idioma');
  check(m.sandbox === 'javascript' && m.runIn[0] === 'incognito-tabs', 'parseMeta: @sandbox y @run-in');
  check(m.grants.includes('window.close') && m.grants.includes('GM_registerMenuCommand'), 'parseMeta: @grant de window.* y GM_*');
  check(m.requires[0].includes('#sha256=abcd') && m.resources[0].startsWith('icono '), 'parseMeta: @require con SRI y @resource con nombre');
  const w = core.parseMeta('// ==UserScript==\n// @name X\n// @version 1.0\n// @match *://x.example/*\n// @sandbox raro\n// @run-in nada\n// ==/UserScript==\n');
  check(w.warnings.length === 2, 'parseMeta: avisa de @sandbox y @run-in desconocidos');
}

for (const id of Object.keys(scriptMatches)) {
  // cabeceras de prueba con dominios neutros RFC 2606 (no se empaqueta ningún script)
  const headers = {
    cosplay: scriptMatches.cosplay.map((p) => '// @match        ' + p).join('\n'),
    streamline: scriptMatches.streamline.map((p) => '// @match        ' + p).join('\n'),
    gallery: scriptMatches.gallery.map((p) => '// @match        ' + p).join('\n'),
    blog: scriptMatches.blog.map((p) => '// @match        ' + p).join('\n'),
    streamtools: scriptMatches.streamtools.map((p) => '// @match        ' + p).join('\n')
  };
  const src = '// ==UserScript==\n// @name ' + id + '\n// @version 1.0\n' + headers[id] + '\n// @grant none\n// ==/UserScript==\n';
  const m = core.parseMeta(src);
  check(m.ok === true && m.matches.length === scriptMatches[id].length && m.warnings.length === 0, 'parseMeta acepta los @match de ' + id);
}

// ---------------------------------------------------------------------------
// Planificador (Blood) → chrome.userScripts.register
// ---------------------------------------------------------------------------
const mainScript = { id: 'gallery', world: 'MAIN', runAt: 'document_start', matches: ['*://*.gallery.example.com/*'], excludeMatches: [], noframes: false, allFrames: false, enabled: true };
const isoScript = { id: 'streamline', world: 'USER_SCRIPT', runAt: 'document-idle', matches: ['https://www.twitch.tv/*', 'https://twitch.tv/*'], excludeMatches: ['https://www.twitch.tv/privado/*'], noframes: true, allFrames: true, enabled: true };
const styleScript = { id: 'tema', world: 'USER_SCRIPT', runAt: 'document_start', matches: ['https://example.com/*'], excludeMatches: [], noframes: false, allFrames: false, enabled: true };
{
  const plan = core.plan([mainScript, isoScript, styleScript], null);
  check(Array.isArray(plan) && plan.length === 3, 'plan: 3 scripts habilitados → 3 registros');
  const byId = Object.fromEntries((plan || []).map((r) => [r.id, r]));
  check(byId['sd-gallery'] && byId['sd-gallery'].world === 'MAIN' && byId['sd-gallery'].worldId === undefined, 'plan MAIN: world MAIN sin worldId');
  check(byId['sd-gallery'] && byId['sd-gallery'].runAt === 'document_start' && byId['sd-gallery'].allFrames === false, 'plan MAIN: runAt y allFrames');
  check(byId['sd-streamline'] && byId['sd-streamline'].world === 'USER_SCRIPT' && byId['sd-streamline'].worldId === 'scriptdeck', 'plan USER_SCRIPT: worldId scriptdeck');
  check(byId['sd-streamline'] && byId['sd-streamline'].runAt === 'document_idle' && byId['sd-streamline'].allFrames === false, 'plan: runAt normalizado y noframes → allFrames false');
  check(byId['sd-streamline'] && JSON.stringify(byId['sd-streamline'].excludeMatches) === JSON.stringify(['https://www.twitch.tv/privado/*']), 'plan: excludeMatches válidos');
  for (const r of plan || []) {
    const allowed = ['id', 'matches', 'excludeMatches', 'runAt', 'allFrames', 'world', 'worldId'];
    check(Object.keys(r).every((k) => allowed.includes(k)), 'plan: claves aptas para chrome.userScripts.register (' + r.id + ')');
    check(r.id.startsWith('sd-') && !Object.prototype.hasOwnProperty.call(r, 'js'), 'plan: id con prefijo sd- y sin js (lo añade el host)');
  }
  check(JSON.stringify(core.plan([Object.assign({}, mainScript, { enabled: false })], null)) === '[]', 'plan: script deshabilitado no se registra');
  const badMix = Object.assign({}, isoScript, { id: 'malo', matches: ['no es un patron', 'https://ok.example/*'], excludeMatches: ['tampoco', 'https://ok.example/privado/*'] });
  const out = core.plan([badMix], null);
  check(out.length === 1 && JSON.stringify(out[0].matches) === JSON.stringify(['https://ok.example/*']) && JSON.stringify(out[0].excludeMatches) === JSON.stringify(['https://ok.example/privado/*']), 'plan: filtra patrones inválidos');
  check(JSON.stringify(core.plan([Object.assign({}, isoScript, { id: 'sin', matches: ['tampoco'] })], null)) === '[]', 'plan: sin patrones válidos no se registra');
  var pruned = core.plan([mainScript], { gallery: false });
  check(JSON.stringify(pruned) === '[]', 'plan: enabledMap false excluye el script');
  check(JSON.stringify(core.plan([mainScript], { gallery: true }).map((r) => r.id)) === JSON.stringify(['sd-gallery']), 'plan: enabledMap true incluye el script');
  check(core.plan('no es una lista') === null, 'plan tolera entradas inválidas sin romper');
}

// ---------------------------------------------------------------------------
// Transpiladores (Blood)
// ---------------------------------------------------------------------------
{
  const js = core.transpileTS("const x: number = 1\nlet nombre: string = 'ana'\nfunction suma(a: number, b: number = 2, ...resto: any[]): number { return a + b }\nconst f = (a: string, b?: number): string => a + (b ?? 0)\nconst g = async (x: Foo<Bar>): Promise<void> => { console.log(x as any) }\n");
  check(contains(js, 'const x = 1') && !contains(js, ': number') && !contains(js, ': string'), 'TS: anotaciones eliminadas');
  check(contains(js, 'function suma(a, b = 2, ...resto) { return a + b }'), 'TS: parámetros con tipo, rest y retorno');
  check(contains(js, 'const f = (a, b) => a + (b ?? 0)'), 'TS: flecha con tipos');
  check(contains(js, 'const g = async (x) => { console.log(x) }'), 'TS: async genérico y as any');
}
{
  const js = core.transpileTS("interface Usuario {\n  nombre: string\n  edad?: number\n}\ntype Par = [number, number]\ntype Fn = (a: number) => void\nexport type { Par }\nenum Color { Rojo, Verde = 5, Azul }\nconst c: Color = Color.Azul\n");
  check(!contains(js, 'interface') && !contains(js, 'type Par') && !contains(js, 'export type'), 'TS: interface/type/export type fuera');
  check(contains(js, 'var Color = {"Rojo":0,"0":"Rojo","Verde":5,"5":"Verde","Azul":6,"6":"Azul"};'), 'TS: enum con mapeo inverso');
  check(contains(js, 'const c = Color.Azul'), 'TS: enum usable');
}
{
  const src = "abstract class Base<T> implements IFoo {\n  private readonly x: number = 1\n  static y: string\n  nombre?: string\n  constructor(public id: number, private nombre: string, x: number) {\n    this.x = x\n  }\n  public async saludar(msg: string = 'hola'): Promise<string> {\n    return msg as string\n  }\n  abstract hacer(): void\n  get valor(): number { return this.x }\n}\nclass Hija extends Base<string> {\n  hacer(): void { console.log('ok') }\n}\n";
  const js = core.transpileTS(src);
  check(contains(js, 'class Base {') && contains(js, 'x = 1') && !contains(js, 'private') && !contains(js, 'readonly') && !contains(js, 'implements IFoo'), 'TS: clase con modificadores e implements');
  check(contains(js, 'constructor(id, nombre, x) {this.id = id;this.nombre = nombre;'), 'TS: parameter properties en constructor');
  check(contains(js, "async saludar(msg = 'hola') {") && contains(js, 'return msg'), 'TS: método async con tipo de retorno');
  check(!contains(js, 'abstract') && contains(js, 'get valor() { return this.x }'), 'TS: getters y firmas abstractas');
  check(contains(js, 'class Hija extends Base {'), 'TS: extends con genéricos');
}
{
  const js = core.transpileTS("const m = new Map<string, number>()\nconst r = foo<Bar>(1, 2)\nconst o = { saludar(n: number): string { return String(n) }, x: 1 }\nconst arr: Array<string | null> = []\n");
  check(contains(js, 'new Map()') && contains(js, 'foo(1, 2)') && contains(js, 'saludar(n) { return String(n) }') && contains(js, 'const arr = []'), 'TS: genéricos en llamadas, métodos en objetos y arrays');
}
{
  const src = "import type { X } from './x'\nimport { y } from './y'\nexport const z: number = y + 1\nconst t = `hola ${nombre as string} y ${1 + 2}`\n";
  const js = core.transpileTS(src);
  check(!contains(js, 'import type') && contains(js, "import { y } from './y'") && contains(js, 'const z = y + 1') && !contains(js, 'export'), 'TS: import type/export fuera');
  check(contains(js, 'const t = `hola ${nombre as string} y ${1 + 2}`'), 'TS: plantillas intactas');
}
{
  const css = core.transpileSCSS("$primary: #3498db;\n$gap: 8px;\n.card {\n  color: $primary;\n  padding: $gap;\n  &:hover { color: red; }\n  .title { font-size: 2rem; }\n}\n");
  check(contains(css, '.card {\n  color: #3498db;\n  padding: 8px;\n}') && !contains(css, '$primary'), 'SCSS: variables y bloque base');
  check(contains(css, '.card:hover {\n  color: red;\n}') && contains(css, '.card .title {\n  font-size: 2rem;\n}'), 'SCSS: anidamiento y &');
}
check(contains(core.transpileSCSS('.a, .b { .c, &:hover { color: red; } }\n'), '.a .c, .b .c, .a:hover, .b:hover {'), 'SCSS: selectores múltiples (producto cartesiano)');
{
  const css = core.transpileSCSS("// comentario\n.x { background: url(https://ejemplo.com/a.png); /* keep */ color: red; // fin\n}\n");
  check(!contains(css, 'comentario') && !contains(css, '// fin') && contains(css, 'url(https://ejemplo.com/a.png)') && contains(css, '/* keep */'), 'SCSS: comentarios // y url() con https');
}
{
  const css = core.transpileSCSS('.card { color: blue; @media (max-width: 600px) { color: red; .title { display: none; } } }\n');
  check(contains(css, '.card {\n  color: blue;\n}') && contains(css, '@media (max-width: 600px) {\n.card {\n  color: red;\n}\n.card .title {\n  display: none;\n}\n}'), 'SCSS: @media anidado burbujeado');
}
{
  const css = core.transpileSCSS("@mixin borde($ancho, $color: #000) { border: $ancho solid $color; &:hover { border-color: red; } }\n.caja { @include borde(2px); }\n.roja { @include borde(3px, red); }\n");
  check(contains(css, 'border: 2px solid #000;') && contains(css, 'border: 3px solid red;') && contains(css, '.caja:hover {\n  border-color: red;\n}') && !contains(css, '@mixin') && !contains(css, '@include'), 'SCSS: mixins con parámetros por defecto y @include');
}
{
  const css = core.transpileSCSS("@mixin envolver($sel) { .#{$sel} { @content; } }\n@include envolver(caja) { color: green; }\n");
  check(contains(css, '.caja {\n  color: green;\n}'), 'SCSS: @content e interpolación #{...}');
}
{
  const css = core.transpileSCSS("@keyframes girar { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }\n@font-face { font-family: MiFuente; src: url('a.woff2'); }\n");
  check(contains(css, '@keyframes girar {') && contains(css, 'from {\n  transform: rotate(0deg);\n}') && contains(css, 'to {\n  transform: rotate(360deg);\n}') && contains(css, '@font-face {') && contains(css, 'font-family: MiFuente;'), 'SCSS: @keyframes y @font-face sin selector padre');
}
{
  const css = core.transpileSCSS('$c: red;\n$c: blue !default;\n.a { color: $c; --x: $c; }\n');
  check(contains(css, 'color: red;') && contains(css, '--x: red;'), 'SCSS: !default respeta el valor existente');
}
{
  const css = core.transpileSCSS("@use 'sass:math';\n@import url('https://fonts.example/x.css');\n.a { margin: 0; }\n");
  check(!contains(css, '@use') && contains(css, "@import url('https://fonts.example/x.css');") && contains(css, '.a {\n  margin: 0;\n}'), 'SCSS: @use fuera y @import conservado');
}
check(core.compile('javascript', 'let a = 1').output === 'let a = 1', 'compile: JavaScript passthrough');
check(core.compile('html', '<p>hola</p>').output === '<p>hola</p>', 'compile: HTML passthrough');
check(core.compile('css', '.a{color:red}').output === '.a{color:red}', 'compile: CSS passthrough');
check(core.compile('json', '{"a":1}').output === '{"a":1}', 'compile: JSON passthrough');
check(core.compile('typescript', 'const n: number = 1').transpiled === true, 'compile: TypeScript transpila');
check(core.compile('scss', '$c: red; .a { color: $c; }').output.includes('color: red;'), 'compile: SCSS transpila');
check(core.languageFor('foo.user.ts', '') === 'typescript' && core.languageFor('a.scss', '') === 'scss' && core.languageFor('x.user.js', '') === 'userscript', 'languageFor por extensión');

// ---------------------------------------------------------------------------
// Coherencia del glue JS (shims, puente, SW, UI)
// ---------------------------------------------------------------------------
{
  const coreJs = read('gm-core.js');
  const tUser = read('transport-user.js');
  const tMain = read('transport-main.js');
  const bridge = read('bridge.js');
  const bg = read('background.js');
  const popup = read('popup.js');
  const manager = read('manager.js');
  const apis = [
    'GM_info', 'GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_listValues', 'GM_setValues', 'GM_getValues', 'GM_deleteValues',
    'GM_addValueChangeListener', 'GM_removeValueChangeListener', 'GM_addStyle', 'GM_addElement', 'GM_setClipboard', 'GM_log',
    'GM_openInTab', 'GM_download', 'GM_xmlhttpRequest', 'GM_notification', 'GM_registerMenuCommand', 'GM_unregisterMenuCommand',
    'GM_getResourceText', 'GM_getResourceURL', 'GM_getTab', 'GM_saveTab', 'GM_getTabs', 'GM_cookie', 'GM_audio'
  ];
  for (const api of apis) check(contains(coreJs, 'g.' + api), 'gm-core.js implementa ' + api);
  check(contains(coreJs, 'g.GM = GM') && contains(coreJs, 'GM.info = info'), 'gm-core.js expone el namespace GM.* (promesas) y GM.info');
  for (const m of ['getValue(', 'setValue(', 'deleteValue(', 'listValues(', 'getValues(', 'setValues(', 'deleteValues(', 'addValueChangeListener(', 'removeValueChangeListener(', 'addStyle(', 'addElement(', 'setClipboard(', 'openInTab(', 'download(', 'getResourceText(', 'getResourceUrl(', 'notification(', 'registerMenuCommand(', 'unregisterMenuCommand(', 'getTab(', 'saveTab(', 'getTabs(', 'xmlHttpRequest(', 'cookie:', 'audio:', 'log(']) {
    check(contains(coreJs, m), 'GM.* incluye ' + m.replace('(', ''));
  }
  check(contains(coreJs, "hasGrant('window.close')") && contains(coreJs, "hasGrant('window.focus')") && contains(coreJs, "hasGrant('window.onurlchange')"), 'gm-core.js soporta window.close/focus/onurlchange con @grant');
  check(contains(coreJs, "urlchange") && contains(coreJs, 'setInterval(fire, 250)'), 'window.onurlchange detecta navegación SPA');
  check(contains(coreJs, 'META.handlerVersion') && !contains(coreJs, 'getManifest'), 'gm-core.js no depende de chrome.runtime.getManifest (no existe en USER_SCRIPT)');
  check(contains(tUser, '__SCRIPTDECK_ADAPTER__') && contains(tUser, 'SD_SCRIPT') === false && contains(tUser, 'sdScriptId'), 'transport-user.js expone el adaptador con sdScriptId');
  check(contains(tMain, '__SCRIPTDECK_ADAPTER__') && contains(tMain, "const CH = 'scriptdeck:'") && contains(tMain, 'expectsReply'), 'transport-main.js expone el adaptador vía postMessage');
  check(contains(bridge, "CHANNEL_PREFIX = 'scriptdeck:'") && contains(bridge, 'sdScriptId') && contains(bridge, 'sdChannel'), 'bridge.js es genérico y reenvía id y canal');
  check(!contains(bridge, '__SCRIPTDECK_META__'), 'bridge.js no depende de metadatos fijos');
  check(contains(bg, 'chrome.userScripts') && contains(bg, 'configureWorld') && contains(bg, 'onUserScriptMessage'), 'background.js usa la API userScripts y onUserScriptMessage');
  check(contains(bg, "USER_WORLD_ID = 'scriptdeck'"), 'background.js configura el worldId de Bloodmonkey');
  check(contains(bg, "BRIDGE_ID = 'sd-bridge'") && contains(bg, "js: ['bridge.js']"), 'background.js registra el puente fijo solo cuando hay scripts MAIN');
  check(contains(bg, 'SD_SAVE_SCRIPT') && contains(bg, 'SD_DELETE_SCRIPT') && contains(bg, 'SD_GET_STATE') && contains(bg, 'SD_FETCH_TEXT'), 'background.js expone mensajes de gestión de scripts');
  check(contains(bg, 'ScriptDeckCore.transpileTS') && contains(bg, 'ScriptDeckCore.transpileSCSS'), 'background.js compila TS/SCSS con el núcleo Blood');
  check(!contains(bg, 'SCRIPTDECK_CATALOG'), 'background.js no usa ningún catálogo fijo');
  check(contains(bg, 'ScriptDeckCore.connectAllowed') && contains(bg, 'SD_CONNECT_DECIDE') && contains(bg, 'connectPrompts'), 'background.js aplica @connect con avisos y decisiones');
  check(contains(bg, 'verifySri') && contains(bg, 'sha256') && contains(bg, 'md5'), 'background.js verifica SRI (sha256/md5) en @require/@resource');
  check(contains(bg, 'resourceData') && contains(bg, 'fetchExternal'), 'background.js descarga @resource y lo guarda');
  check(contains(bg, 'chrome.notifications') && contains(bg, 'chrome.contextMenus') && contains(bg, 'chrome.cookies') && contains(bg, 'chrome.tabs.update(sender.tab.id, { muted'), 'background.js usa notifications/contextMenus/cookies/audio');
  check(contains(popup, 'SD_GET_STATE') && contains(popup, 'SD_TOGGLE') && contains(popup, 'SD_OPEN_MANAGER') && contains(popup, 'SD_CONNECT_DECIDE') && contains(popup, 'SD_MENU_INVOKE'), 'popup.js lista scripts, permisos @connect y comandos de menú');
  check(contains(manager, 'SD_SAVE_SCRIPT') && contains(manager, 'SD_DELETE_SCRIPT') && contains(manager, 'SD_GET_SCRIPT') && contains(manager, 'SD_FETCH_TEXT') && contains(manager, 'SD_CONNECT_DECIDE'), 'manager.js guarda, borra, importa y decide permisos @connect');
  check(contains(manager, 'chrome.runtime.reload'), 'manager.js permite recargar la extensión tras activar el permiso');
  check(contains(bg, 'computeUpdatesFromNetwork') && contains(bg, 'SD_APPLY_UPDATE') && contains(bg, 'chrome.alarms'), 'background.js: actualizaciones automáticas (@updateURL/@downloadURL) con alarms');
  check(contains(bg, 'installPageUrl') && contains(bg, 'sd-install-link') && contains(bg, 'urlDetection') && contains(bg, 'url: installPageUrl(changeInfo.url)'), 'background.js: detección de URLs .user.js y menú contextual de instalación');
  check(contains(bg, 'getTrash') && contains(bg, 'SD_RESTORE_TRASH') && contains(bg, 'trashMode'), 'background.js: papelera con restaurar/eliminar');
  check(contains(bg, 'exportAll') && contains(bg, 'importAll') && contains(bg, 'SD_EXPORT_ALL') && contains(bg, 'SD_IMPORT_ALL'), 'background.js: exportar/importar respaldo JSON');
  check(contains(bg, 'reloadTabsForScript') && contains(bg, 'autoReload'), 'background.js: recarga automática de pestañas al activar/desactivar');
  check(contains(bg, 'SD_UPDATE_SCRIPT_SETTINGS') && contains(bg, 'runAtOverride') && contains(bg, 'checkUpdates'), 'background.js: ajustes por script (run-at, updates)');
  check(contains(bg, 'SD_SCRIPT_RUN') && contains(bg, 'getStats'), 'background.js: estadísticas de ejecución');
  check(contains(manager, 'SD_CHECK_UPDATES') && contains(manager, 'SD_APPLY_UPDATE') && contains(manager, 'SD_EXPORT_ALL') && contains(manager, 'SD_IMPORT_ALL') && contains(manager, 'SD_RESTORE_TRASH') && contains(manager, 'SD_SAVE_SETTINGS'), 'manager.js: UI de updates, papelera, ajustes y respaldo');
  check(contains(read('install.js'), 'SD_SAVE_SCRIPT') && contains(read('install.js'), 'antifeature'), 'install.js: página de confirmación de instalación con avisos @antifeature');
  check(contains(read('manager.html'), 'vendor/acorn.js'), 'manager.html carga Acorn vendorizado (sin CDN, CSP self)');
for (const cmFile of ['vendor/codemirror/codemirror.min.js', 'vendor/codemirror/codemirror.min.css', 'vendor/codemirror/mode/javascript.min.js', 'vendor/codemirror/mode/css.min.js', 'vendor/codemirror/addon/search.min.js', 'vendor/codemirror/addon/show-hint.min.js', 'vendor/codemirror/theme/material-darker.min.css']) {
  check(fs.existsSync(path.join(ROOT, cmFile)), 'CodeMirror vendorizado: ' + cmFile);
}
check(contains(read('manager.html'), 'vendor/codemirror/codemirror.min.js') && contains(read('manager.html'), 'id="editorHost"') && contains(read('manager.html'), 'id="navInstalled"') && contains(read('manager.html'), 'id="navSettings"') && contains(read('manager.html'), 'id="navUtilities"') && contains(read('manager.html'), 'id="navAbout"'), 'manager.html: UI tipo Tampermonkey con pestañas Instalados/Ajustes/Utilidades/Acerca de y host de CodeMirror');
check(contains(manager, 'CodeMirror(editorHostEl') && contains(manager, 'lineNumbers: true') && contains(manager, 'matchBrackets: true') && contains(manager, 'autoCloseBrackets: true') && contains(manager, 'showHint') && contains(manager, 'META_HINTS') && contains(manager, 'GM_HINTS'), 'manager.js: editor CodeMirror con resaltado, llaves, búsqueda y autocompletado de @ y GM.*');
check(contains(manager, 'showView(') && contains(manager, 'filteredScripts') && contains(manager, 'searchInput') && contains(manager, 'sortSelect') && contains(manager, 'filterSelect') && contains(manager, 'setActiveDetailTab'), 'manager.js: vistas, búsqueda/orden/filtro y pestañas Editor/Ajustes por script');
check(contains(manager, 'renderTrash') && contains(manager, 'renderSettingsView') && contains(manager, 'toast('), 'manager.js: utilidades (papelera, respaldo, ajustes globales) y avisos toast');
  check(fs.existsSync(path.join(ROOT, 'tools/scriptdeck-mcp.mjs')), 'existe tools/scriptdeck-mcp.mjs (servidor MCP)');
  const mcpSrv = read('tools/scriptdeck-mcp.mjs');
  check(contains(mcpSrv, 'scriptdeck_get_connection_code') && contains(mcpSrv, 'tools/call') && contains(mcpSrv, '101 Switching Protocols'), 'scriptdeck-mcp.mjs: servidor MCP stdio + puente WebSocket local');
  check(contains(bg, 'handleMcpTool') && contains(bg, 'SD_MCP_CONNECT') && contains(bg, 'parseMcpCode') && contains(bg, 'new WebSocket('), 'background.js: cliente WebSocket MCP y herramientas (list/get/put/patch/delete/validate/compile)');
  check(contains(bg, 'SD_MSG_REGISTER') && contains(bg, 'SD_MSG_PUBLISH') && contains(bg, 'SD_MSG_DIRECT') && contains(manager, 'SD_MCP_CONNECT') && contains(manager, 'mcpCode'), 'mensajería entre userscripts (estilo Tampermonkey 5.6) y UI MCP en Ajustes');
  check(contains(coreJs, 'tampermonkey:message') && contains(coreJs, 'SD_MSG_PUBLISH') && contains(coreJs, 'SD_MSG_REGISTER') && contains(tUser, '__SCRIPTDECK_INSTANCE__') && contains(tUser, 'sdInstance'), 'gm-core/transport-user: window.postMessage tampermonkey:* con event.source y event.data');
  check(contains(bg, 'webdavUpload') && contains(bg, 'webdavDownload') && contains(bg, 'SD_WEBDAV_UPLOAD') && contains(bg, 'SD_WEBDAV_DOWNLOAD') && contains(bg, 'sanitizeSettingsForExport'), 'background.js: sincronización WebDAV (subir/descargar y fusionar) sin exportar credenciales');
  check(contains(bg, 'delete copy.webdavPass') && contains(bg, 'delete copy.mcpCode'), 'los respaldos/exportaciones excluyen secretos (WebDAV, MCP)');
  check(contains(manager, 'SD_WEBDAV_UPLOAD') && contains(manager, 'SD_WEBDAV_DOWNLOAD') && contains(manager, 'webdavUrl'), 'manager.js: UI de sincronización WebDAV en Ajustes');
  check(contains(popup, 'Bloodmonkey') && contains(read('manager.html'), 'Bloodmonkey') && contains(manager, 'Bloodmonkey') && contains(read('install.html'), 'Bloodmonkey') && contains(coreJs, "scriptHandler: 'Bloodmonkey'")
    && !contains(read('popup.html'), 'Tampermonkey') && !contains(read('manager.html'), 'Tampermonkey') && !contains(read('install.html'), 'Tampermonkey') && !contains(manager, "'Tampermonkey"), 'marca Bloodmonkey en popup, Studio, página de instalación y GM_info (sin marca Tampermonkey visible)');
  check(contains(manager, 'siteUrlFor') && contains(manager, 'faviconUrl') && contains(manager, '_favicon') && contains(manager, "av.className = 'script-avatar has-link'") && contains(popup, 'popupSiteUrl') && contains(popup, '_favicon'), 'icono/favicon de la página asociada a cada script (con enlace al sitio) en Studio y popup');
  check(contains(manager, 'tagsInput') && contains(manager, 'tagsSaveBtn') && contains(bg, 'userTags') && contains(bg, 'patch.tags'), 'etiquetas editables por script (se suman a las @tag)');
  check(contains(bg, 'SD_GM_SYNC') && contains(bg, 'gmValues') && contains(coreJs, '__sdSyncGm') && contains(manager, 'renderGmStorage') && contains(manager, 'gmStorage'), 'visor de almacenamiento GM por script (instantánea sincronizada, incluida en respaldo)');
  check(contains(bg, 'queueGmSync') && contains(bg, 'gmSyncChain'), 'las sincronizaciones GM se serializan en el SW (sin carreras leer-modificar-escribir)');
  check(contains(bg, 'newScriptTemplate') && contains(manager, 'prefTemplate') && contains(manager, 'defaultTemplate'), 'plantilla personalizable para nuevos userscripts');
  check(contains(manager, 'siteListFor') && contains(manager, 'renderSitesStrip') && contains(manager, 'site-fav') && contains(read('manager.css'), '.site-fav'), 'columna Sitios estilo Tampermonkey: favicon-enlace por dominio asociado, globo para <all_urls> y +N si hay más de 8');
  check(contains(manager, 'siteListFor(s, 8)') && contains(manager, 'site-fav-more') && contains(manager, 'Se ejecuta en cualquier sitio web'), 'detalles de la columna Sitios (máx. 8 + contador, tooltip de patrón y caso wildcard)');
  check(contains(manager, 'parseSitePattern') && contains(manager, '.replace(/^\\.+|\\.+$/g, \'\')') && contains(popup, 'popupSiteFor'), 'patrones con subdominio comodín (*://*.dominio/*) se normalizan a https://dominio/ (favicon y enlace válidos)');
  check(fs.existsSync(path.join(ROOT, 'managed_schema.json')) && manifest.storage && manifest.storage.managed_schema === 'managed_schema.json', 'esquema de política gestionada managed_schema.json declarado en el manifest');
  const schema = JSON.parse(read('managed_schema.json'));
  check(schema.properties && schema.properties.settings && schema.properties.forceScripts && schema.properties.blockedHosts && schema.properties.disableScriptEditing && schema.properties.disableScriptDelete, 'managed_schema.json: ajustes forzados, scripts forzados, dominios bloqueados y bloqueos de edición/borrado');
  check(contains(bg, 'applyManagedPolicy') && contains(bg, 'normalizeManagedPolicy') && contains(bg, 'filterMatchesByPolicy') && contains(bg, 'chrome.storage.managed') && contains(bg, 'isHostBlocked'), 'background.js: política gestionada (chrome.storage.managed) con ajustes/scripts forzados y lista negra de dominios');
  check(contains(bg, 'Script gestionado por política') && contains(bg, 'disableScriptEditing') && contains(bg, 'disableScriptDelete'), 'background.js: protege scripts gestionados y bloqueos de edición/borrado');
  check(contains(manager, 'managedBanner') && contains(manager, 'renderManagedBanner') && contains(manager, 'applyManagedSettingLocks') && contains(manager, 'chip managed'), 'manager.js: banner de política gestionada, bloqueo de ajustes y chip «gestionado»');
  check(contains(bg, 'SD_GM_WRITE') && contains(bg, 'world: \'MAIN\'') && contains(manager, 'gmWrite') && contains(manager, 'gm-save-btn') && contains(manager, 'gm-del-btn') && contains(manager, 'gm-add-btn'), 'editor/borrado de almacenamiento GM desde el Studio (SD_GM_WRITE escribe en la pestaña abierta del sitio)');
  check(contains(bg, 'parseRegexLiteral') && contains(bg, 'buildRegexGate') && contains(bg, 'regexIncludes') && contains(popup, 'regexTest') && contains(bg, 'scriptMatchesUrl'), '@include/@exclude con regex: registrados con patrón amplio + puerta JS en tiempo de ejecución, badge y popup');
  check(contains(bg, 'wrapDocumentBody') && contains(bg, 'document_body') && contains(bg, 'document-body') && contains(manager, 'document-body') && contains(popup, 'document-body'), '@run-at document-body: registro en document_start y espera al <body> con MutationObserver');
  check(contains(bg, 'runContextMenuScript') && contains(bg, 'chrome.userScripts.execute') && contains(bg, 'SD_RUN_SCRIPT') && contains(read('blood/context.blood'), 'sd-run:') && contains(read('core.js'), 'sd-run:') && contains(popup, 'run-context-btn') && contains(popup, 'SD_RUN_SCRIPT'), '@run-at context-menu: ejecución manual desde popup y menú contextual con chrome.userScripts.execute (sin auto-registro)');
  check(contains(bg, "s.runAt !== 'context-menu'") && contains(bg, 'context-menu') && contains(manager, 'context-menu') && contains(popup, 'context-menu'), 'los scripts context-menu no se auto-registran y se marcan en Studio y popup');
  check(contains(manager, 'siteFromRegex') && contains(manager, 'isRegexPattern') && contains(popup, 'Heurística: @include con regex') && contains(manager, "replace(/^www\\./i, '')"), 'interfaces: dominio heurístico para @include regex y deduplicación www. en la tira Sitios');
  check(contains(manager, "String(g).toLowerCase() !== 'none'") && contains(popup, "String(g).toLowerCase() !== 'none'") && contains(manager, 'rxIncludes') && contains(popup, "' regex'"), 'interfaces: contador GM sin @grant none y patrones regex en Studio y popup');
  check(contains(read('popup.css'), 'overflow-x: hidden') && contains(read('manager.html'), 'favicon') && /Pendiente del roadmap: editor externo VS Code/.test(read('manager.html')), 'interfaces: popup sin scroll horizontal y vista Acerca de actualizada (permisos y roadmap)');
  const mgrCss = read('manager.css');
  const popCss = read('popup.css');
  check(contains(mgrCss, 'Bloodmonkey') && contains(mgrCss, '--header: #8c1224') && contains(mgrCss, '--header: #5e0b18') && contains(mgrCss, '--accent: #a3122a') && contains(mgrCss, '--row-selected: rgba(255, 238, 139, 0.6)') && contains(mgrCss, '.tm-tab-plus') && contains(mgrCss, 'html[data-theme=\'dark\']') && contains(mgrCss, '[hidden] {'), 'Studio: hoja de estilos propia (cabecera carmesí claro/oscuro, pestañas oscuras, tabla, claro + oscuro)');
  check(contains(manager, "theme: 'light'") && contains(manager, "const storedTheme = localStorage.getItem('sd-theme')") && contains(read('manager.html'), 'id="listHead"') && contains(read('manager.html'), 'tm-tab-plus') && contains(manager, 'listHeadEl') && contains(manager, 'script-item-updated') && contains(manager, 'sitesCell'), 'Studio: tema claro clásico por defecto, botón + en las pestañas y tabla con columnas Sitios/Última actualización');
  check(contains(manager, 'applyBulkAction') && contains(read('manager.html'), 'id="bulkBar"') && contains(read('manager.html'), 'id="selectAll"') && contains(read('manager.html'), 'class="row-select"') === false && contains(manager, 'row-select') && contains(read('manager.css'), '.bulk-bar'), 'UX estilo Tampermonkey: selección por fila, seleccionar todo y barra «Aplicar esto a todos los scripts seleccionados»');
  check(contains(manager, 'sortByHeader') && contains(read('manager.html'), 'data-sort="name"') && contains(read('manager.html'), 'data-sort="sites"') && contains(read('manager.html'), 'data-sort="updated"') && contains(manager, 'sort-arrow') && contains(manager, "siteCount"), 'UX estilo Tampermonkey: ordenación por cabecera (Nombre/Sitios/Última actualización) con flechas ▴▾ y número de fila');
  check(contains(read('manager.html'), 'editor-menubar') && contains(read('manager.html'), 'id="emSave"') && contains(read('manager.html'), 'id="emUndo"') && contains(read('manager.html'), 'id="emReplace"') && contains(manager, "cm.execCommand(cmd)") && contains(manager, 'runEditorCommand') && contains(manager, 'filterToggle'), 'UX estilo Tampermonkey: barra de menú del editor (Guardar/Deshacer/Rehacer/Buscar/Reemplazar) y botón de filtro');
  check(contains(bg, "size: String(s.source || '').length") && contains(read('manager.html'), 'th-ver') && contains(read('manager.html'), 'th-size') && contains(read('manager.html'), 'th-func') && contains(read('manager.html'), 'th-home') && contains(manager, 'sizeCell') && contains(manager, 'funcCell') && contains(manager, 'homeCell') && contains(manager, 'fmtSize'), 'tabla estilo Tampermonkey: columnas Versión, Tamaño, Funciones (GM/NET/actualización/require/regex) y Página de inicio');
  check(contains(manager, 'effectiveTheme') && contains(manager, "theme === 'auto'") && contains(read('manager.html'), 'value="auto"') && contains(read('manager.html'), 'saveUpdateBtn') && contains(read('manager.html'), 'Actualización de Userscript') && contains(read('manager.html'), '<h3>Apariencia</h3>'), 'Ajustes estilo Tampermonkey: secciones General / Actualización de Userscript / Apariencia y tema Automático (sistema)');
  check(contains(read('manager.html'), '<span>Ayuda</span>') && contains(read('manager.html'), 'Atajos de teclado') && contains(read('manager.html'), 'Ayuda y funcionamiento'), 'pestaña Ayuda con atajos de teclado y guía de funcionamiento');
  const mgrCss2 = read('manager.css');
  check(contains(read('manager.html'), '<span>Configuración</span>') && contains(read('manager.html'), '<h1 class="header_title">Bloodmonkey</h1>') && contains(read('manager.html'), 'por clevervi') && !contains(read('manager.html'), 'Jan Biniok') && contains(mgrCss2, '.tm-tab .count {\n  display: none;'), 'marca y pestañas: Configuración, wordmark Bloodmonkey por clevervi y sin contador visible en la pestaña');
  check(contains(read('manager.html'), 'id="filterBar" class="list-toolbar" hidden') && contains(read('manager.html'), 'th-funnel') && contains(manager, 'bar.hidden = !bar.hidden') && contains(mgrCss2, '.th-funnel .funnel-btn'), 'embudo en la cabecera de la tabla que despliega la barra de filtro/búsqueda (como Tampermonkey)');
  check(contains(mgrCss2, '.script-item .script-desc,') && contains(mgrCss2, '.script-item .script-meta,') && contains(mgrCss2, '.script-item .chip {\n  display: none;') && contains(manager, 'li.title = tipParts.join') && contains(manager, "addFeat('CTX'") && contains(manager, "addFeat('GES'"), 'filas compactas de una línea como Tampermonkey: descripción/metadatos en tooltip y estados en la columna Funciones (CTX/BODY/GES/↑)');
  check(contains(read('popup.css'), '.script .script-desc,') && contains(read('popup.css'), '.script .script-chips {\n  display: none;'), 'popup con filas compactas de estilo menú de Tampermonkey');
  check(contains(manager, 'cmpVersion') && contains(read('core.js'), "sort === 'version'") && contains(read('core.js'), "sort === 'size'") && contains(read('core.js'), "sort === 'runs'") && contains(read('manager.html'), 'id="thVer"') && contains(read('manager.html'), 'id="thSize"') && contains(read('manager.html'), 'id="thEnabled"') && contains(read('manager.html'), 'value="version"') && contains(read('manager.html'), 'value="size"'), 'UX estilo Tampermonkey: columnas Habilitado/Versión/Tamaño ordenables con flechas ▴▾');
  check(contains(manager, 'applyConfigMode') && contains(manager, 'sd-config-mode') && contains(read('manager.html'), 'id="prefConfigMode"') && contains(read('manager.html'), 'value="novato"') && contains(read('manager.html'), 'value="avanzado"') && contains(read('manager.html'), 'adv-only') && contains(read('manager.css'), "#viewSettings[data-mode='novato'] .adv-only"), 'Modo de configuración (Novato / Principiante / Avanzado) como Tampermonkey: oculta MCP/WebDAV/plantilla en modos básicos');
  const popHtml = read('popup.html');
  const popJs = read('popup.js');
  check(contains(popHtml, 'id="pmUpdates"') && contains(popHtml, 'id="pmNew"') && contains(popHtml, 'id="pmUtils"') && contains(popHtml, 'id="pmDashboard"') && contains(popHtml, 'id="pmHelp"') && contains(popJs, 'openManagerPage') && contains(popJs, "openManagerPage('action=new')") && contains(popJs, "openManagerPage('view=utilities')") && contains(read('manager.html'), 'id="navUtilities"'), 'popup estilo Tampermonkey: menú rápido (buscar actualizaciones, crear script, Utilidades, Panel de control, Ayuda) que abre el Studio en la vista correspondiente');
  check(contains(manager, "No hay ningún script instalado") && contains(manager, 'Obtener algunos scripts…') && contains(manager, 'link-btn') && contains(read('manager.css'), '.tm-tab.is-active::before') && contains(read('manager.css'), '.link-btn'), 'estado vacío centrado y orejas curvas de la pestaña activa como Tampermonkey');
  check(contains(bg, 'parseBlacklistHosts') && contains(bg, 'userBlacklist') && contains(bg, "blacklist: ''") && contains(bg, 'globalEnabled: true') && contains(bg, 'globalEnabled === false ? [] : all.filter') && contains(bg, "const syncKeys = ['blacklist', 'globalEnabled', 'pageFilterMode'"), 'background.js: lista negra de usuario (Ajustes → Seguridad) e interruptor global «Habilitado» que pausa todos los scripts');
  check(contains(read('manager.html'), 'id="pausedBar"') && contains(manager, 'resumeScriptsBtn') && contains(read('manager.html'), 'id="sfBlacklist"') && contains(read('manager.html'), 'id="saveSecurityBtn"') && contains(manager, 'pausedBarEl.hidden = settings.globalEnabled !== false'), 'Studio: sección Seguridad con lista negra y aviso «Userscripts en pausa» con botón Reanudar');
  check(contains(read('manager.html'), 'id="systemTagsBox"') && contains(read('manager.html'), 'id="newSystemTag"') && contains(read('manager.html'), 'id="tagsDatalist"') && contains(manager, 'renderSystemTags') && contains(read('manager.css'), '.sys-tag'), 'Ajustes → Etiquetas: etiquetas del sistema con chips de colores, añadir/quitar y sugerencias (datalist) en las etiquetas del script');
  check(contains(read('manager.html'), 'class="em-menu"') && contains(read('manager.html'), 'data-menu="file"') && contains(read('manager.html'), 'class="em-entry"') && contains(read('manager.html'), 'class="em-kbd"') && contains(manager, 'runEditorCommand') && contains(manager, 'closeEditorMenus') && contains(read('manager.css'), '.em-drop'), 'editor: barra de menú con desplegables Archivo / Editar / Búsqueda / Líneas y atajos como Tampermonkey');
  check(contains(read('popup.html'), 'id="pmEnabled"') && contains(read('popup.js'), 'renderGlobalEnabled') && contains(read('manager.js'), 'systemTagsDraft') && contains(read('manager.css'), '.em-entry:hover') && contains(read('popup.css'), '.pm-global'), 'popup: fila «Habilitado» para pausar/activar scripts y estilos del menú desplegable');
  const hostsBlood = read('blood/hosts.blood');
  check(fs.existsSync(path.join(ROOT, 'blood/hosts.blood')) && contains(hostsBlood, 'pub fn normalize_host') && contains(hostsBlood, 'pub fn parse_host_list') && contains(hostsBlood, 'pub fn hosts_block') && contains(hostsBlood, 'pub fn pattern_host') && contains(hostsBlood, 'pub fn filter_matches_text') && contains(hostsBlood, 'pub fn parse_tags') && contains(hostsBlood, 'pub fn merge_tags_text'), 'núcleo Blood 2.3: hosts.blood con normalización de dominios, lista negra, host de patrones, filtrado de matches y etiquetas');
  check(contains(read('blood/core.blood'), 'OP_PARSE_HOSTS: u32 = 9') && contains(read('blood/core.blood'), 'OP_MERGE_TAGS: u32 = 14') && contains(read('blood/core.blood'), 'CORE_VERSION: str = "3.12.1"') && contains(read('blood/core.blood'), 'OP_REL_TIME: u32 = 15') && contains(read('blood/core.blood'), 'OP_FUNC_BADGES: u32 = 16') && contains(read('blood/core.blood'), 'OP_SITE_KIND: u32 = 17') && contains(read('core.js'), 'parseHostList: parseHostList') && contains(read('core.js'), 'mergeTags: mergeTags') && contains(read('core.js'), 'normalizeTags: normalizeTags') && contains(read('core.js'), 'relTime: relTime') && contains(read('core.js'), 'funcBadges: funcBadges') && contains(read('core.js'), 'siteKind: siteKind') && contains(read('blood/core.blood'), 'OP_FILTER_SORT: u32 = 18') && contains(read('blood/core.blood'), 'OP_ROW_INFO: u32 = 19') && contains(read('core.js'), 'filterSort: filterSort') && contains(read('core.js'), 'rowInfo: rowInfo') && contains(read('blood/core.blood'), 'OP_SITES: u32 = 23') && contains(read('core.js'), 'parseSites: parseSites') && contains(read('blood/core.blood'), 'OP_I18N: u32 = 24') && contains(read('core.js'), 'translate: translate') && contains(read('blood/core.blood'), 'OP_HELP: u32 = 25') && contains(read('blood/core.blood'), 'OP_SEARCH_URL: u32 = 26') && contains(read('core.js'), 'keymap: keymap') && contains(read('core.js'), 'searchUrl: searchUrl') && contains(read('manager.js'), 'Core.keymap(') && contains(read('popup.js'), 'Core.searchUrl(') && contains(read('manager.html'), 'id="sfUserSearch"') && contains(read('manager.js'), 'Core.translate(') && contains(read('manager.js'), "$('prefLang')") && contains(read('manager.html'), 'id="prefLang"') && contains(read('popup.js'), 'applyPopupI18n') && contains(read('manager.js'), 'Core.filterSort(') && contains(read('manager.js'), 'Core.rowInfo(') && contains(read('manager.js'), 'Core.parseSites('), 'core.js expone las operaciones Blood 2.3–2.8 (hosts, etiquetas, presentación, filtro/orden, sitios, i18n, ayuda y búsqueda en WASM)');
  check(contains(bg, 'ScriptDeckCore.parseHostList') && contains(bg, 'ScriptDeckCore.hostBlocked') && contains(bg, 'ScriptDeckCore.filterMatches') && contains(bg, 'ScriptDeckCore.mergeTags') && contains(bg, 'ScriptDeckCore.normalizeTags') && contains(manager, 'Core.normalizeTags'), 'el glue JS delega lista negra, filtrado de patrones y etiquetas en el núcleo Blood (con respaldo JS)');
  check(contains(read('blood/meta.blood'), 'return "context-menu".clone()') && contains(read('blood/meta.blood'), 'return "document_body".clone()') && contains(read('blood/plan.blood'), 'run_at_norm == "context-menu"') && contains(read('blood/plan.blood'), '"document_body" { "document_start" }'), 'Blood 2.3: @run-at context-menu/document-body validados y planificados en el núcleo (context-menu no se auto-registra; document-body → document_start)');
  check(contains(popCss, 'Bloodmonkey') && contains(popCss, 'prefers-color-scheme: dark') && contains(read('install.css'), 'Bloodmonkey') && contains(read('install.html'), 'Bloodmonkey') && contains(read('install.css'), '#7a0f1e'), 'popup y página de instalación con estética propia Bloodmonkey');
  check(contains(manager, 'checkSyntax') && contains(manager, 'acorn') && contains(manager, 'Error de sintaxis JavaScript'), 'manager.js: chequeo de sintaxis JS con Acorn antes de guardar');
  check(contains(manager, 'applyTheme') && contains(manager, 'sd-theme') && contains(read('manager.css'), "html[data-theme='dark']"), 'manager.js/css: tema claro/oscuro conmutables');
  check(contains(read('vendor/acorn.js'), 'acorn') && fs.statSync(path.join(ROOT, 'vendor/acorn.js')).size > 50000, 'vendor/acorn.js presente (parser JS, MIT)');
  check(contains(coreJs, 'SD_SCRIPT_RUN'), 'gm-core.js registra la ejecución para estadísticas');
  check(contains(tUser, "indexOf('SD_SCRIPT_RUN') === -1") === false, 'transport-user.js envía peticiones con sdScriptId');
  check(!contains(popup, 'SCRIPTDECK_CATALOG') && !contains(manager, 'SCRIPTDECK_CATALOG'), 'ni popup ni gestor usan catálogo fijo');
  {
    const cfgBlood = read('blood/config.blood');
    check(fs.existsSync(path.join(ROOT, 'blood/config.blood')) && contains(cfgBlood, 'pub fn favicon_url_text') && contains(cfgBlood, 'pub fn badge_text') && contains(cfgBlood, 'pub fn ext_due_text') && contains(cfgBlood, 'pub fn popup_order_text') && contains(read('blood/core.blood'), 'OP_FAVICON_URL: u32 = 27') && contains(read('blood/core.blood'), 'OP_BADGE_TEXT: u32 = 28') && contains(read('blood/core.blood'), 'OP_EXT_DUE: u32 = 29') && contains(read('blood/core.blood'), 'OP_POPUP_ORDER: u32 = 31') && contains(read('core.js'), 'faviconUrl: faviconUrl') && contains(read('core.js'), 'badgeText: badgeText') && contains(read('core.js'), 'extDue: extDue') && contains(read('core.js'), 'popupOrder: popupOrder'), 'Blood 2.9: config.blood con favicon, insignia, externos y orden del popup (ops 27-29 y 31)');
    const mgrHtml = read('manager.html');
    check(contains(mgrHtml, 'id="prefFavicon"') && contains(mgrHtml, 'value="duckduckgo"') && contains(mgrHtml, 'Servicio de Favicon:') && contains(mgrHtml, 'id="sfUpdateDisabled"') && contains(mgrHtml, 'Actualizar scripts deshabilitados') && contains(mgrHtml, '<h3>Externos</h3>') && contains(mgrHtml, 'id="sfExternalsInterval"') && contains(mgrHtml, 'value="2592000000"') && contains(mgrHtml, 'id="saveExternalsBtn"') && contains(mgrHtml, '<h3>Men\u00fa de Acciones</h3>') && contains(mgrHtml, 'id="sfHideDisabled"') && contains(mgrHtml, 'id="sfPopupColumns"') && contains(mgrHtml, 'id="sfUserscriptOrder"') && contains(mgrHtml, 'id="sfBadgeMode"') && contains(mgrHtml, 'id="sfBadgeColor"') && contains(mgrHtml, 'id="saveActionMenuBtn"') && contains(mgrHtml, '<option value="action_menu">'), 'Configuracion avanzada TM: Servicio de Favicon, Actualizar scripts deshabilitados, Externos y Menu de Acciones');
    check(contains(manager, 'faviconProvider') && contains(manager, 'Core.faviconUrl(') && contains(manager, 'nativeFaviconUrl') && contains(manager, 'prefFavicon.addEventListener') && contains(manager, 'saveExternalsBtn.addEventListener') && contains(manager, 'saveActionMenuBtn.addEventListener') && contains(manager, "['off', 'click', 'action_menu', 'badge']"), 'manager.js: favicon segun proveedor con respaldo _favicon y guardado de las nuevas tarjetas');
    check(contains(bg, 'badgeMode:') && contains(bg, 'badgeColor:') && contains(bg, 'faviconService:') && contains(bg, 'externalsInterval:') && contains(bg, 'updateDisabled:') && contains(bg, 'hideDisabledInPopup:') && contains(bg, 'popupColumns:') && contains(bg, 'userscriptOrder:') && contains(bg, 'ScriptDeckCore.badgeText(') && contains(bg, 'ScriptDeckCore.extDue(') && contains(bg, 'externalsFetchedAt') && contains(bg, 's.enabled === false && !settings.updateDisabled'), 'background.js: ajustes nuevos, insignia en Blood, actualizar deshabilitados y reutilizacion de externos');
    check(contains(popup, 'Core.popupOrder(') && contains(popup, 'Core.faviconUrl(') && contains(popup, 'hideDisabledInPopup') && contains(popup, "listEl.dataset.cols") && contains(read('popup.css'), ".list[data-cols='3']"), 'popup: ocultar deshabilitados, columnas y orden en Blood, favicon segun proveedor');
  }
}

  {
    const edBlood = read('blood/editor.blood');
    const edCss = read('vendor/codemirror/theme/claude.css');
    const mgrHtml = read('manager.html');
    const mgrCss = read('manager.css');
    const manager = read('manager.js');
    check(fs.existsSync(path.join(ROOT, 'blood/editor.blood')) && contains(edBlood, 'pub fn editor_prefs_json') && contains(edBlood, 'pub fn editor_opts_json') && contains(read('blood/core.blood'), 'OP_EDITOR_PREFS: u32 = 32') && contains(read('blood/core.blood'), 'OP_EDITOR_OPTS: u32 = 33') && contains(read('blood/core.blood'), 'return editor_prefs_json(text)') && contains(read('blood/core.blood'), 'return editor_opts_json()'), 'Blood 3.0: editor.blood con preferencias (op 32) y opciones (op 33) del Editor');
    const edDef = core.editorPrefs(['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    check(edDef && edDef.theme === 'default' && edDef.zoom === '100' && edDef.keymap === 'windows' && edDef.indentWidth === '4' && edDef.tabSize === '4' && edDef.indentWith === 'spaces' && edDef.tabMode === 'indent' && edDef.highlightSelection === 'cursor' && edDef.enabled === true && edDef.wrap === false && edDef.reindent === true && edDef.saveOnBlur === false && edDef.noConfirm === true && edDef.highlightWs === true && edDef.trimWs === true && edDef.syntaxCheck === true && edDef.maxSyntaxSize === '1000000' && edDef.linterConfig === '' && edDef.autocomplete === true, 'core.editorPrefs: valores por defecto normalizados en Blood');
    const edCustom = core.editorPrefs(['monokai', '120', 'vim', '2', '8', 'tabs', 'smart', 'on', '0', '1', '0', '1', '0', '0', '0', '0', '500', '{"a":1}', '0']);
    check(edCustom.theme === 'monokai' && edCustom.zoom === '120' && edCustom.keymap === 'vim' && edCustom.indentWidth === '2' && edCustom.tabSize === '8' && edCustom.indentWith === 'tabs' && edCustom.tabMode === 'smart' && edCustom.highlightSelection === 'on' && edCustom.enabled === false && edCustom.wrap === true && edCustom.reindent === false && edCustom.saveOnBlur === true && edCustom.noConfirm === false && edCustom.highlightWs === false && edCustom.trimWs === false && edCustom.syntaxCheck === false && edCustom.maxSyntaxSize === '1000000' && edCustom.linterConfig === '{"a":1}' && edCustom.autocomplete === false, 'core.editorPrefs: campos personalizados y maxSyntaxSize fuera de rango corregido en Blood');
    const edBad = core.editorPrefs(['nope', '99', 'emacs2', '0', '12', 'tab', 'weird', 'x', 'maybe']);
    check(edBad.theme === 'default' && edBad.zoom === '100' && edBad.keymap === 'windows' && edBad.indentWidth === '4' && edBad.tabSize === '4' && edBad.indentWith === 'spaces' && edBad.tabMode === 'indent' && edBad.highlightSelection === 'cursor' && edBad.enabled === true, 'core.editorPrefs: valores no validos vuelven a los predeterminados');
    const edOpts = core.editorOpts();
    check(Array.isArray(edOpts.themes) && edOpts.themes.length === 8 && edOpts.themes[7][0] === 'claude' && edOpts.zooms.join(',') === '50,70,80,90,100,110,120,150' && edOpts.keymaps.length === 5 && edOpts.keymaps[4][0] === 'vim' && edOpts.widths.length === 11 && edOpts.indentWith.length === 2 && edOpts.tabModes.length === 3 && edOpts.highlightSelection.length === 3, 'core.editorOpts: listas de temas, zoom, mapeos, anchos, sangria, modo de tabulador y resaltado');
    check(core.translate('en', 'Habilitar editor mejorado') === 'Enable enhanced editor' && core.translate('en', 'Guardar contenido cuando el editor pierde el enfoque') === 'Save content when editor loses focus' && core.translate('en', 'Pesta\u00f1as') === 'Tabs' && core.translate('en', 'Cursor') === 'Cursor' && core.translate('en', 'Configuraci\u00f3n de Linter Personalizada:') === 'Custom linter configuration:', 'i18n: textos de la seccion Editor traducidos en Blood');
    check(contains(mgrHtml, 'id="editorSettingsCard"') && contains(mgrHtml, '<h3>Editor</h3>') && contains(mgrHtml, 'id="edEnabled"') && contains(mgrHtml, 'id="edTheme"') && contains(mgrHtml, 'id="edZoom"') && contains(mgrHtml, 'id="edKeymap"') && contains(mgrHtml, 'id="edIndentWidth"') && contains(mgrHtml, 'id="edTabSize"') && contains(mgrHtml, 'id="edIndentWith"') && contains(mgrHtml, 'id="edTabMode"') && contains(mgrHtml, 'id="edHighlightSel"') && contains(mgrHtml, 'id="edWrap"') && contains(mgrHtml, 'id="edReindent"') && contains(mgrHtml, 'id="edSaveOnBlur"') && contains(mgrHtml, 'id="edNoConfirm"') && contains(mgrHtml, 'id="edHighlightWs"') && contains(mgrHtml, 'id="edTrimWs"') && contains(mgrHtml, 'id="edSyntaxCheck"') && contains(mgrHtml, 'id="edMaxSyntax"') && contains(mgrHtml, 'id="edLinterConfig"') && contains(mgrHtml, 'id="edAutocomplete"') && contains(mgrHtml, 'id="edSaveBtn"'), 'manager.html: tarjeta Editor con todos los controles de Tampermonkey 5.5.1');
    check(contains(mgrHtml, 'vendor/codemirror/theme/claude.css') && contains(mgrHtml, 'vendor/codemirror/theme/monokai.min.css') && contains(mgrHtml, 'vendor/codemirror/keymap/vim.min.js') && contains(mgrHtml, 'vendor/codemirror/keymap/emacs.min.js') && contains(mgrHtml, 'vendor/codemirror/keymap/sublime.min.js') && contains(mgrHtml, 'vendor/codemirror/addon/edit/trailingspace.min.js') && contains(mgrHtml, 'vendor/codemirror/addon/search/match-highlighter.min.js') && contains(edCss, '.cm-s-claude'), 'manager.html: temas, keymaps y addons de CodeMirror cargados; tema Claude propio');
    check(!contains(mgrHtml, 'id="prefTabSize"') && !contains(mgrHtml, 'id="prefWrap"') && !contains(mgrHtml, 'id="prefAutocomplete"') && contains(mgrHtml, 'id="prefTheme"') && contains(mgrHtml, 'id="prefFontSize"') && contains(mgrHtml, 'id="prefFavicon"'), 'Configuracion: Apariencia conserva tema/fuente/favicon; tabulacion, ajuste y autocompletado viven en Editor');
    check(contains(manager, 'function normalizeEditorPrefs') && contains(manager, 'Core.editorPrefs(') && contains(manager, 'Core.editorOpts()') && contains(manager, 'function renderEditorOptions') && contains(manager, 'function applyEditorPrefs') && contains(manager, 'function editorCodeTheme') && contains(manager, 'function handleTab') && contains(manager, 'function buildExtraKeys') && contains(manager, 'function trimTrailingWhitespaceForSave') && contains(manager, 'savingDraft') && contains(manager, 'sd-editor') && contains(manager, 'touchedLines') && contains(manager, 'checkSyntax(true)') && contains(manager, 'highlightSelectionMatches') && contains(manager, 'showTrailingSpace') && contains(manager, 'indentOnInput') && contains(manager, "setOption('keyMap'") && contains(manager, "cm.on('blur'"), 'manager.js: preferencias del Editor en Blood, tema/zoom/keymap/sangria/ajuste, editor basico, guardado al perder foco y recorte de espacios');
    check(contains(mgrCss, '.legacy-textarea.is-basic') && contains(mgrCss, '.cm-trailingspace') && contains(mgrCss, '.cm-matchhighlight'), 'manager.css: editor basico (textarea visible) y estilos de espacios finales/coincidencias');
    for (const rel of ['vendor/codemirror/theme/claude.css', 'vendor/codemirror/theme/monokai.min.css', 'vendor/codemirror/theme/solarized.min.css', 'vendor/codemirror/theme/mdn-like.min.css', 'vendor/codemirror/theme/eclipse.min.css', 'vendor/codemirror/theme/railscasts.min.css', 'vendor/codemirror/theme/zenburn.min.css', 'vendor/codemirror/keymap/sublime.min.js', 'vendor/codemirror/keymap/emacs.min.js', 'vendor/codemirror/keymap/vim.min.js', 'vendor/codemirror/addon/edit/trailingspace.min.js', 'vendor/codemirror/addon/search/match-highlighter.min.js']) {
      check(fs.existsSync(path.join(ROOT, rel)) && fs.statSync(path.join(ROOT, rel)).size > 200, 'vendor CodeMirror presente: ' + rel);
    }
  }

  {
    const ctxBlood = read('blood/context.blood');
    const ntBlood = read('blood/notify.blood');
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const mgrCss = read('manager.css');
    const manager = read('manager.js');
    const ppJs = read('popup.js');
    check(fs.existsSync(path.join(ROOT, 'blood/context.blood')) && fs.existsSync(path.join(ROOT, 'blood/notify.blood')) && contains(ctxBlood, 'pub fn ctx_menu_plan_json') && contains(ctxBlood, 'pub fn user_css_clean') && contains(ntBlood, 'pub fn notify_opts_json') && contains(ntBlood, 'pub fn update_decide_json') && contains(ntBlood, 'pub fn update_notify_text') && contains(ntBlood, 'pub fn update_simple_text') && contains(read('blood/core.blood'), 'OP_CTX_PLAN: u32 = 34') && contains(read('blood/core.blood'), 'OP_NOTIFY_OPTS: u32 = 35') && contains(read('blood/core.blood'), 'OP_UPDATE_DECIDE: u32 = 36') && contains(read('blood/core.blood'), 'OP_UPDATE_NOTIFY: u32 = 37') && contains(read('blood/core.blood'), 'OP_UPDATE_SIMPLE: u32 = 38') && contains(read('blood/core.blood'), 'OP_USER_CSS: u32 = 39') && contains(read('blood/core.blood'), 'return ctx_menu_plan_json(text)') && contains(read('blood/core.blood'), 'return notify_opts_json(text)') && contains(read('blood/core.blood'), 'return update_decide_json(text)') && contains(read('blood/core.blood'), 'return update_notify_text(text)') && contains(read('blood/core.blood'), 'return update_simple_text(text)') && contains(read('blood/core.blood'), 'return user_css_clean(text)'), 'Blood 3.1: context.blood y notify.blood (menu contextual, notificaciones, actualizaciones y CSS) con ops 34-39');
    const plan = core.ctxMenuPlan([true, true, true], [['cmd', '1', 's1', 'Alfa', 'k1', 'Alfa - Hacer algo'], ['cmd', '1', 's1', 'Alfa', 'k2', 'Otro'], ['run', '1', 's3', 'Gamma', '', '']]);
    check(plan.root === 'Bloodmonkey' && plan.enabled === true && plan.items.length === 4 && plan.items[0].id === 'sd-ctx-grp:s1' && plan.items[0].parent === 'sd-menu-root' && plan.items[0].kind === 'group' && plan.items[0].title === 'Alfa' && plan.items[1].id === 'sd-cmd:k1' && plan.items[1].parent === 'sd-ctx-grp:s1' && plan.items[1].title === 'Hacer algo' && plan.items[2].id === 'sd-cmd:k2' && plan.items[3].id === 'sd-run:s3' && plan.items[3].parent === 'sd-menu-root', 'core.ctxMenuPlan(): plan del menú contextual con grupos, comandos anidados y scripts context-menu (OP_CTX_PLAN)');
    const planOff = core.ctxMenuPlan([false, true, true], [['cmd', '1', 's1', 'Alfa', 'k1', 'x']]);
    const planNoCmd = core.ctxMenuPlan([true, true, false], [['cmd', '1', 's1', 'Alfa', 'k1', 'x'], ['run', '1', 's3', 'Gamma', '', '']]);
    const planNoRun = core.ctxMenuPlan([true, false, true], [['cmd', '1', 's1', 'Alfa', 'k1', 'x'], ['run', '1', 's3', 'Gamma', '', '']]);
    check(planOff.enabled === false && planOff.items.length === 0 && planNoCmd.items.length === 1 && planNoCmd.items[0].kind === 'run' && planNoRun.items.length === 2 && planNoRun.items[0].kind === 'group' && planNoRun.items[1].kind === 'command' && !planNoRun.items.some((i) => i.kind === 'run'), 'core.ctxMenuPlan(): casillas Habilitar/Userscripts/Comandos filtran el menú');
    const def = core.notifyOpts(['', '', '', '', '', '', '']);
    const cus = core.notifyOpts(['notification', '015000', '0', '0', '1', '0', 'a{}</style>b']);
    const bad = core.notifyOpts(['nope', '12345', 'x', '', '', '', '']);
    check(def.updateNotification === 'changelog' && def.updateHideAfter === '60000' && def.silentScriptUpdate === true && def.contextMenuEnabled === true && def.contextMenuScripts === true && def.contextMenuCommands === true && def.userCss === '', 'core.notifyOpts(): valores por defecto de notificaciones, menú contextual y CSS');
    check(cus.updateNotification === 'notification' && cus.updateHideAfter === '15000' && cus.silentScriptUpdate === false && cus.contextMenuEnabled === false && cus.contextMenuScripts === true && cus.contextMenuCommands === false && cus.userCss === 'a{}<\\/style>b' && bad.updateNotification === 'changelog' && bad.updateHideAfter === '60000' && bad.silentScriptUpdate === true, 'core.notifyOpts(): normaliza valores y neutraliza </style> (OP_NOTIFY_OPTS)');
    const d1 = core.updateDecide(['0', '1', '1', '1']), d2 = core.updateDecide(['0', '1', '1', '0']), d3 = core.updateDecide(['0', '1', '0', '1']), d4 = core.updateDecide(['1', '1', '1', '1']), d5 = core.updateDecide(['0', '0', '1', '1']);
    check(d1.install === true && d1.ask === false && d2.install === false && d2.ask === true && d3.install === false && d3.ask === true && d4.install === false && d4.ask === false && d5.install === false && d5.ask === true, 'core.updateDecide(): sencilla+silenciosa+automática instala; compleja o no silenciosa pregunta; manual no instala (OP_UPDATE_DECIDE)');
    check(core.updateNotify(['changelog', '1', '0', '0']) === 'pending' && core.updateNotify(['off', '1', '0', '0']) === 'none' && core.updateNotify(['notification', '0', '1', '0']) === 'installed' && core.updateNotify(['off', '0', '0', '1']) === 'none' && core.updateNotify(['notification', '0', '0', '1']) === 'notify' && core.updateNotify(['changelog', '0', '0', '1']) === 'open', 'core.updateNotify(): notificación de scripts y de la propia extensión (OP_UPDATE_NOTIFY)');
    const srcA = '// ==UserScript==\n// @name D\n// @version 1\n// @match https://a.com/*\n// @grant GM_getValue\n// @connect api.a.com\n// @require https://cdn.a.com/x.js\n// ==/UserScript==\nx();';
    const srcB = srcA.replace('@version 1', '@version 2').replace('x();', 'y();');
    const srcC = srcB.replace('@grant GM_getValue', '@grant GM_getValue\n// @grant GM_setValue');
    const srcD = srcB.replace('api.a.com', 'api.b.com');
    const srcE = srcB.replace('https://cdn.a.com/x.js', 'https://cdn.a.com/x.js#sha256=abc');
    const srcF = srcB.replace('@match https://a.com/*', '@match https://b.com/*');
    check(core.updateSimple(srcA, srcB) === true && core.updateSimple(srcA, srcE) === true && core.updateSimple(srcA, srcC) === false && core.updateSimple(srcA, srcD) === false && core.updateSimple(srcA, srcF) === false, 'core.updateSimple(): versión/código nuevo o hash SRI es sencillo; nuevo @grant/@connect/@match es complejo (OP_UPDATE_SIMPLE)');
    check(core.userCss('x{}</STYLE>y') === 'x{}<\\/style>y' && core.userCss('') === '', 'core.userCss(): limpia el CSS Personalizado (OP_USER_CSS)');
    check(core.translate('en', 'Menú contextual') === 'Context Menu' && core.translate('en', 'Habilitar menú contextual') === 'Enable context menu' && core.translate('en', 'Userscripts que usan @run-at context-menu') === 'Userscripts using @run-at context-menu' && core.translate('en', 'Comandos de menú de userscript') === 'Script menu commands' && core.translate('en', 'No me preguntes por actualizaciones de scripts sencillas') === "Don't ask me for simple script updates" && core.translate('en', 'Ocultar notificación después de:') === 'Hide notification after:' && core.translate('en', 'CSS Personalizado:') === 'Custom CSS:' && core.translate('en', 'Mostrar notificación de actualización:') === 'Show update notification:' && core.translate('en', '15 Segundos') === '15 Seconds' && core.translate('en', 'Abrir registro de cambios') === 'Open changelog', 'i18n: textos de Menú contextual, notificaciones y CSS Personalizado en Blood');
    check(contains(mgrHtml, 'id="contextMenuCard"') && contains(mgrHtml, '<h3>Menú contextual</h3>') && contains(mgrHtml, 'id="sfCtxEnabled"') && contains(mgrHtml, 'Habilitar menú contextual') && contains(mgrHtml, 'id="sfCtxScripts"') && contains(mgrHtml, 'Userscripts que usan @run-at context-menu') && contains(mgrHtml, 'id="sfCtxCommands"') && contains(mgrHtml, 'Comandos de menú de userscript') && contains(mgrHtml, 'id="prefUpdateNotify"') && contains(mgrHtml, 'Mostrar notificación de actualización:') && contains(mgrHtml, '<option value="off">Desactivado</option>') && contains(mgrHtml, '<option value="notification">Mostrar notificación</option>') && contains(mgrHtml, '<option value="changelog">Abrir registro de cambios</option>') && contains(mgrHtml, 'id="prefUserCss"') && contains(mgrHtml, 'CSS Personalizado:') && contains(mgrHtml, 'id="sfSilentUpdate"') && contains(mgrHtml, 'No me preguntes por actualizaciones de scripts sencillas') && contains(mgrHtml, 'id="sfHideAfter"') && contains(mgrHtml, 'Ocultar notificación después de:') && contains(mgrHtml, '<option value="60000">1 Minuto</option>'), 'manager.html: tarjeta Menú contextual, notificación de actualización, CSS Personalizado y opciones de actualización de TM 5.5.1');
    check(contains(manager, 'function applyUserCss') && contains(manager, 'applyUserCss(settings.userCss)') && contains(manager, 'prefUpdateNotify.addEventListener') && contains(manager, 'prefUserCss.addEventListener') && contains(manager, "[sfCtxEnabled, 'contextMenuEnabled']") && contains(manager, 'Menú contextual guardado') && contains(manager, 'silentScriptUpdate: sfSilentUpdate') && contains(manager, 'updateHideAfter: sfHideAfter') && contains(mgrCss, '.user-css-area'), 'manager.js/css: CSS Personalizado aplicado, notificación de actualización, casillas de Menú contextual y opciones nuevas de Actualización');
    check(contains(ppJs, 'function applyPopupUserCss') && contains(ppJs, 'applyPopupUserCss(popupSettings.userCss)'), 'popup.js: el CSS Personalizado también se aplica al popup');
    check(contains(bg, 'updateNotification: \'changelog\'') && contains(bg, 'updateHideAfter: 60000') && contains(bg, 'silentScriptUpdate: true') && contains(bg, 'contextMenuEnabled: true') && contains(bg, 'contextMenuScripts: true') && contains(bg, 'contextMenuCommands: true') && contains(bg, 'userCss: \'\'') && contains(bg, 'ScriptDeckCore.notifyOpts(') && contains(bg, 'function saveSettings(patch)') && contains(bg, 'settingsSaveChain'), 'background.js: ajustes nuevos, normalización en Blood (op 35) y escritura serializada de ajustes');
    check(contains(bg, 'ScriptDeckCore.ctxMenuPlan(flags, entries)') && contains(bg, 'sd-ctx-grp:') === false && contains(bg, 'contextMenuKeys.set(String(it.id), String(it.key))') && contains(bg, "contextMenuKeys.set(String(it.id), 'run:' + String(it.scriptId))") && contains(bg, "group: '\\uD83D\\uDEE0\\uFE0F '"), 'background.js: menú contextual construido desde el plan de Blood (grupos, comandos y scripts context-menu)');
    check(contains(bg, 'ScriptDeckCore.updateSimple(') && contains(bg, 'ScriptDeckCore.updateDecide(') && contains(bg, 'ScriptDeckCore.updateNotify([') && contains(bg, 'showTimedNotification(') && contains(bg, 'notificationTimers') && contains(bg, 'function maybeNotifyAppUpdate(details)') && contains(bg, 'function handleNotificationClick(notifId)') && contains(bg, 'chrome.notifications.onClicked.addListener(handleNotificationClick)') && contains(bg, 'maybeNotifyAppUpdate(details)') && contains(bg, 'manager.html?view=about'), 'background.js: actualizaciones sencillas/complejas y notificaciones decididas en Blood, auto-cierre, aviso de actualización de la extensión y clic en notificaciones');
  }


  {
    const secBlood = read('blood/security.blood');
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const manager = read('manager.js');
    check(fs.existsSync(path.join(ROOT, 'blood/security.blood')) && contains(secBlood, 'pub fn security_opts_json') && contains(secBlood, 'pub fn page_filter_gate_js') && contains(secBlood, 'pub fn page_filter_decide') && contains(secBlood, 'pub fn connect_decide_text') && contains(secBlood, 'pub fn cookie_access_text') && contains(secBlood, 'pub fn sri_decision_text') && contains(read('blood/core.blood'), 'OP_SECURITY_OPTS: u32 = 40') && contains(read('blood/core.blood'), 'OP_PAGE_FILTER_GATE: u32 = 41') && contains(read('blood/core.blood'), 'OP_CONNECT_DECIDE: u32 = 42') && contains(read('blood/core.blood'), 'OP_COOKIE_ACCESS: u32 = 43') && contains(read('blood/core.blood'), 'OP_SRI_DECISION: u32 = 44') && contains(read('blood/core.blood'), 'return security_opts_json(text)') && contains(read('blood/core.blood'), 'return page_filter_gate_js(text)') && contains(read('blood/core.blood'), 'return connect_decide_text(text)') && contains(read('blood/core.blood'), 'return cookie_access_text(text)') && contains(read('blood/core.blood'), 'return sri_decision_text(text)'), 'Blood 3.2: security.blood (filtro de pagina, @connect, cookies, SRI y sandbox) con ops 40-44');
    const sdef = core.securityOpts(['', '', '', '', '', '', '']);
    const scus = core.securityOpts(['white', '  *ejemplo.com/*  \n\n*otro.com/*\n*ejemplo.com/*', '*stripe.com*\n/^https?:\\/\\/bank\\.tld\\//', 'strict', '!httponly', 'enforce', 'dom']);
    const sbad = core.securityOpts(['nope', '', '', 'always', 'some', 'nope', 'weird']);
    check(sdef.pageFilterMode === 'black' && sdef.pageWhitelist === '' && sdef.pageBlacklist === '' && sdef.connectMode === 'ask' && sdef.cookieAccess === 'all' && sdef.sriMode === 'supported' && sdef.sandboxMode === 'default', 'core.securityOpts(): valores por defecto de Seguridad (OP_SECURITY_OPTS)');
    check(scus.pageFilterMode === 'white' && scus.pageWhitelist === '*ejemplo.com/*\n*otro.com/*' && scus.pageBlacklist === '*stripe.com*\n/^https?:\\/\\/bank\\.tld\\//' && scus.connectMode === 'strict' && scus.cookieAccess === '!httponly' && scus.sriMode === 'enforce' && scus.sandboxMode === 'dom' && sbad.pageFilterMode === 'black' && sbad.connectMode === 'ask' && sbad.cookieAccess === 'all' && sbad.sriMode === 'supported' && sbad.sandboxMode === 'default', 'core.securityOpts(): listas limpias (trim, sin vacias ni duplicados) y valores invalidos a predeterminados');
    const gateRun = (code, url) => new Function('location', code + '\nreturn __sdPageSkip;')({ href: url });
    const gBlack = core.pageFilterGate('black', '', '*example.org/*\n*stripe.com*\n/^https?:\\/\\/bank\\.tld\\//');
    const gWhite = core.pageFilterGate('white', 'https://bueno.com/*\n*permitido.com/*', '');
    const gBoth = core.pageFilterGate('black+white', '*ok.com/*', '*malo.com/*');
    const gOff = core.pageFilterGate('off', '*a/*', '*b/*');
    const gEmpty = core.pageFilterGate('black', '', '');
    check(gOff === '' && gEmpty === '' && gBlack.indexOf('var __sdPageSkip=') === 0 && gateRun(gBlack, 'https://example.org/x') === true && gateRun(gBlack, 'https://sub.example.org/x') === true && gateRun(gBlack, 'https://stripe.com/pay') === true && gateRun(gBlack, 'https://bank.tld/a') === true && gateRun(gBlack, 'https://ok.com/') === false, 'core.pageFilterGate(): lista negra bloquea glob (*example.org/*, *stripe.com*) y regex (/^https?:\\/\\/bank/); el resto ejecuta (OP_PAGE_FILTER_GATE)');
    check(gateRun(gWhite, 'https://bueno.com/x') === false && gateRun(gWhite, 'https://x.permitido.com/a') === false && gateRun(gWhite, 'https://malo.com/') === true && gateRun(gBoth, 'https://ok.com/x') === false && gateRun(gBoth, 'https://malo.com/x') === true && gateRun(gBoth, 'https://otro.com/') === true, 'core.pageFilterGate(): lista blanca y modo Ambos (bloquea fuera de la blanca y lo que coincide con la negra)');
    check(core.connectDecide(['ask', '0', '0', '0', '0', '0']) === 'ask' && core.connectDecide(['casual', '0', '0', '0', '0', '0']) === 'allow' && core.connectDecide(['strict', '0', '0', '0', '0', '0']) === 'deny' && core.connectDecide(['paranoid', '1', '1', '0', '0', '0']) === 'ask' && core.connectDecide(['off', '1', '0', '0', '0', '0']) === 'allow' && core.connectDecide(['ask', '1', '1', '0', '0', '1']) === 'deny' && core.connectDecide(['ask', '1', '1', '0', '1', '0']) === 'allow', 'core.connectDecide(): modos off/casual/ask/strict/paranoid y permisos del usuario (OP_CONNECT_DECIDE)');
    check(core.cookieAccess('list', '!httponly', false) === 'strip' && core.cookieAccess('set', '!httponly', true) === 'deny' && core.cookieAccess('set', '!httponly', false) === 'allow' && core.cookieAccess('list', 'off', false) === 'deny' && core.cookieAccess('set', 'all', true) === 'allow' && core.sriDecision('supported', false, true) === 'ok' && core.sriDecision('supported', true, true) === 'verify' && core.sriDecision('ignore', true, true) === 'skip' && core.sriDecision('enforce', false, true) === 'require' && core.sriDecision('enforce', false, false) === 'ok', 'core.cookieAccess() y core.sriDecision(): politicas de cookies y SRI (OP_COOKIE_ACCESS, OP_SRI_DECISION)');
    check(core.translate('en', 'Modo de filtro de página:') === 'Page Filter Mode:' && core.translate('en', 'Lista blanca') === 'Whitelist' && core.translate('en', 'Páginas en lista negra:') === 'Blacklisted Pages:' && core.translate('en', 'Verificar @connect:') === 'Check @connect:' && core.translate('en', 'Preguntar si es desconocido') === 'Ask if unknown' && core.translate('en', 'Permitir que los scripts accedan a las cookies:') === 'Allow scripts to access cookies:' && core.translate('en', 'Todos excepto las cookies protegidas (HttpOnly)') === 'All except HttpOnly cookies' && core.translate('en', 'Integridad de subrecursos:') === 'Subresource Integrity:' && core.translate('en', 'Modo Sandbox:') === 'Sandbox Mode:' && core.translate('en', 'Forzar Sin Formato') === 'Force Raw', 'i18n: textos de Seguridad avanzada en Blood');
    check(contains(mgrHtml, 'id="securityCard"') && contains(mgrHtml, 'id="sfPageFilter"') && contains(mgrHtml, '<option value="black+white">Ambos</option>') && contains(mgrHtml, 'id="sfConnectMode"') && contains(mgrHtml, '<option value="paranoid">Siempre preguntar</option>') && contains(mgrHtml, 'id="sfCookieAccess"') && contains(mgrHtml, 'Todos excepto las cookies protegidas (HttpOnly)') && contains(mgrHtml, 'id="sfSriMode"') && contains(mgrHtml, '<option value="enforce">Forzar</option>') && contains(mgrHtml, 'id="sfSandboxMode"') && contains(mgrHtml, '<option value="raw+">Todo</option>') && contains(mgrHtml, 'id="sfPageWhitelist"') && contains(mgrHtml, 'Páginas en lista blanca:') && contains(mgrHtml, 'id="sfPageBlacklist"') && contains(mgrHtml, 'Páginas en lista negra:') && contains(mgrHtml, 'id="sfBlacklist"') && contains(mgrHtml, 'id="saveSecurityBtn"'), 'manager.html: tarjeta Seguridad con filtro de pagina, @connect, cookies, SRI, sandbox y lista negra de dominios');
    check(contains(manager, 'const sfPageFilter =') && contains(manager, 'const sfPageWhitelist =') && contains(manager, 'const sfConnectMode =') && contains(manager, 'const sfCookieAccess =') && contains(manager, 'const sfSriMode =') && contains(manager, 'const sfSandboxMode =') && contains(manager, 'pageFilterMode: sfPageFilter') && contains(manager, 'pageBlacklist: sfPageBlacklist') && contains(manager, 'connectMode: sfConnectMode') && contains(manager, 'cookieAccess: sfCookieAccess') && contains(manager, 'sriMode: sfSriMode') && contains(manager, 'sandboxMode: sfSandboxMode') && contains(manager, 'sfPageWhitelist.value = settings.pageWhitelist'), 'manager.js: Seguridad lee y guarda los nuevos ajustes');
    check(contains(bg, "pageFilterMode: 'black'") && contains(bg, "connectMode: 'ask'") && contains(bg, "cookieAccess: 'all'") && contains(bg, "sriMode: 'supported'") && contains(bg, "sandboxMode: 'default'") && contains(bg, 'ScriptDeckCore.securityOpts([') && contains(bg, 'currentSandboxMode') && contains(bg, "currentSandboxMode === 'raw' || currentSandboxMode === 'raw+'") && contains(bg, 'function pageGateFor(settings)') && contains(bg, 'function wrapPageGate(gate, body)') && contains(bg, 'buildCode(s, shims, handlerVersion, pageGate)') && contains(bg, 'wrapPageGate(pageGate || \'\', styleCode(s))') && contains(bg, 'wrapPageGate(pageGate || \'\', gated || body)'), 'background.js: ajustes de Seguridad, Modo Sandbox en effectiveWorld y compuerta del filtro de pagina en buildCode');
    check(contains(bg, 'ScriptDeckCore.sriDecision(st.sriMode, !!hash, remote)') && contains(bg, "SRI requerido para ") && contains(bg, '/^SRI requerido/.test(msg)') && contains(bg, 'ScriptDeckCore.connectDecide([') && contains(bg, 'settings.connectMode') && contains(bg, 'async function cookiePolicy(action, httpOnly)') && contains(bg, "if (policy === 'strip') return { ok: true, cookies: cookies.filter((c) => !c.httpOnly) };") && contains(bg, "return { ok: false, error: props.httpOnly ? 'cookies_httponly_forbidden' : 'cookies_disabled' };") && contains(bg, "existingCookie = await chrome.cookies.get(getDetails)") && contains(bg, "const syncKeys = ['blacklist', 'globalEnabled', 'pageFilterMode', 'pageWhitelist', 'pageBlacklist', 'sandboxMode'"), 'background.js: SRI, Verificar @connect, politica de cookies y re-sincronizacion al cambiar filtro/sandbox');
  }


  {
    const dlBlood = read('blood/downloads.blood');
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const manager = read('manager.js');
    const gmCore = read('gm-core.js');
    check(fs.existsSync(path.join(ROOT, 'blood/downloads.blood')) && contains(dlBlood, 'pub fn downloads_opts_json') && contains(dlBlood, 'pub fn download_decide_text') && contains(read('blood/core.blood'), 'OP_DOWNLOADS_OPTS: u32 = 45') && contains(read('blood/core.blood'), 'OP_DOWNLOAD_DECIDE: u32 = 46') && contains(read('blood/core.blood'), 'return downloads_opts_json(text)') && contains(read('blood/core.blood'), 'return download_decide_text(text)'), 'Blood 3.3: downloads.blood (Modo de Descarga y lista blanca de extensiones) con ops 45-46');
    const ddef = core.downloadsOpts(['', '']);
    const dcus = core.downloadsOpts(['nope', '  /\\.txt$/  \n\n .png \n.png\ninvalid\n/\\.(zip)$/']);
    const dchrome = core.downloadsOpts(['chrome', '.txt']);
    check(ddef.downloadsMode === 'default' && ddef.downloadWhitelist === '' && dcus.downloadsMode === 'default' && dcus.downloadWhitelist === '/\\.txt$/\n.png\ninvalid\n/\\.(zip)$/' && dchrome.downloadsMode === 'chrome', 'core.downloadsOpts(): normaliza el modo de descarga y limpia la lista blanca (OP_DOWNLOADS_OPTS)');
    const wlDef = ['/^[^\\.]*$/', '/\\.(mp[34a]|m4[ab]|m3u|wma|wav|aac|og[ag]|cda|flac)$/', '/\\.(avi|mkv|flv|divx|mpe?g|webm)$/', '/\\.(jpe?g|jpe|png|gif|bmp|tiff?|webp|hei[cf]|avif|jxl|svg|eps|ai|ico|dds|psd|xcf|raw|cr2|nef|arw)$/', '/\\.(srt|sub|idx)$/', '/\\.(ttf|otf|woff)$/', '/\\.(txt|pdf|json|yml|xml|csv)$/', '.iso', '/\\.(zip|tgz|tar|bin)$/', '/\\.r(ar|[0-9]{2,2})$/', '.rss'].join('\n');
    const dlOk = ['hola.txt', 'foto.PNG', 'song.mp3', 'a.zip', 'a.rar', 'x.iso', 'feed.rss', 'README', 'doc.pdf'].every((n) => core.downloadAllowed('default', wlDef, '', n) === true);
    const dlNo = ['virus.exe', 'x.js', 'x.sh', 'x.bat', 'archive.tar.gz', 'x.msi', 'x.html'].every((n) => core.downloadAllowed('default', wlDef, '', n) === false);
    check(dlOk && dlNo, 'core.downloadAllowed(): lista blanca por defecto permite txt/PNG/mp3/zip/rar/iso/rss/sin extension y bloquea exe/js/sh/bat/msi/html');
    const customWl = '.png\n/\\.(csv|tsv)$/\n/^informe/';
    check(core.downloadAllowed('default', wlDef, 'http://x/files/bueno.txt', '') === true && core.downloadAllowed('default', wlDef, 'http://x/files/malo.exe', '') === false && core.downloadAllowed('chrome', customWl, '', 'A.PNG') === true && core.downloadAllowed('chrome', customWl, '', 'a.CSV') === true && core.downloadAllowed('chrome', customWl, '', 'a.txt') === false && core.downloadAllowed('chrome', customWl, '', 'informe') === true && core.downloadAllowed('off', wlDef, '', 'hola.txt') === false && core.downloadAllowed('native', wlDef, '', 'hola.txt') === true, 'core.downloadAllowed(): nombre desde la URL, patrones .ext y /regex/ con $ implicito, y modo Desactivado deniega (OP_DOWNLOAD_DECIDE)');
    check(core.translate('en', 'Descargas') === 'Downloads' && core.translate('en', 'Modo de Descarga:') === 'Download Mode:' && core.translate('en', 'Nativo') === 'Native' && core.translate('en', 'API del Navegador') === 'Browser API' && core.translate('en', 'Extensiones de archivo en lista blanca:') === 'Whitelisted File Extensions:' && core.translate('en', 'Descargas guardadas') === 'Downloads saved' && core.translate('en', 'No se pudieron guardar las Descargas') === 'Could not save Downloads', 'i18n: textos de Descargas traducidos en Blood');
    check(contains(mgrHtml, 'id="downloadsCard"') && contains(mgrHtml, '<h3>Descargas</h3>') && contains(mgrHtml, 'id="sfDownloadMode"') && contains(mgrHtml, '<option value="default">Predeterminado</option>') && contains(mgrHtml, '<option value="off">Desactivado</option>') && contains(mgrHtml, '<option value="native">Nativo</option>') && contains(mgrHtml, '<option value="chrome">API del Navegador</option>') && contains(mgrHtml, 'id="sfDownloadWhitelist"') && contains(mgrHtml, 'Extensiones de archivo en lista blanca:') && contains(mgrHtml, 'id="saveDownloadsBtn"'), 'manager.html: tarjeta Descargas con Modo de Descarga y lista blanca de extensiones');
    check(contains(manager, 'const sfDownloadMode =') && contains(manager, 'const sfDownloadWhitelist =') && contains(manager, 'const saveDownloadsBtn =') && contains(manager, 'downloadsMode: sfDownloadMode') && contains(manager, 'downloadWhitelist: sfDownloadWhitelist') && contains(manager, 'sfDownloadWhitelist.value = settings.downloadWhitelist') && contains(manager, 'Descargas guardadas'), 'manager.js: Descargas lee y guarda modo + lista blanca normalizada');
    check(contains(bg, 'const DEFAULT_DOWNLOAD_WHITELIST = [') && contains(bg, 'downloadsMode: \'default\'') && contains(bg, 'downloadWhitelist: DEFAULT_DOWNLOAD_WHITELIST') && contains(bg, 'ScriptDeckCore.downloadsOpts([') && contains(bg, 'function filenameFromUrl(rawUrl)') && contains(bg, 'async function performNativeDownload(msg, sender, name)') && contains(bg, "if (mode === 'off')") && contains(bg, "error: 'not_enabled'") && contains(bg, "error: 'not_whitelisted'") && contains(bg, "error: 'not_supported'") && contains(bg, "mode === 'native'") && contains(bg, "mode === 'chrome'") && contains(bg, 'ScriptDeckCore.downloadAllowed(mode, settings.downloadWhitelist, msg.url, rawName') && contains(bg, "'data:' + mime + ';base64,' + bytesToBase64(bytes)"), 'background.js: GM_download aplica Modo de Descarga (default/off/native/chrome) y lista blanca con Blood; Nativo via data URL + <a download>');
    check(contains(gmCore, "msg.type === 'SD_NATIVE_DOWNLOAD'") && contains(gmCore, "a.download = String(msg.name || 'download')") && contains(gmCore, 'a.click()'), 'gm-core.js: recibe SD_NATIVE_DOWNLOAD y pulsa un <a download> para la descarga nativa');
  }


  {
    const bg = read('background.js');
    const manager = read('manager.js');
    check(contains(bg, 'let scriptsCache = null;') && contains(bg, 'let settingsCache = null;') && contains(bg, 'let connectGrantsCache = null;') && contains(bg, 'if (scriptsCache) return scriptsCache;') && contains(bg, 'if (settingsCache) return settingsCache;') && contains(bg, 'if (connectGrantsCache) return connectGrantsCache;') && contains(bg, 'settingsCache = next;') && contains(bg, 'scriptsCache = safeScriptsMap(data && data[STORE_SCRIPTS]);') && contains(bg, 'scriptsCache = safeScriptsMap(nv) ?') === false && contains(bg, 'scriptsCache = nv && typeof nv === \'object\' ? safeScriptsMap(nv) : null;') && contains(bg, 'connectGrantsCache = grants && typeof grants === \'object\' ? grants : {};') && contains(bg, 'settingsCache = nv && typeof nv === \'object\' ? applySettingsCache(Object.assign({}, DEFAULT_SETTINGS, nv)) : null;'), 'Rendimiento: caches en memoria del SW (scripts, settings, connectGrants) con invalidacion por chrome.storage.onChanged');
    check(contains(bg, 'const keys = cached') && contains(bg, 'data = (await chrome.storage.local.get(keys)) || {};') && contains(bg, 'const trashRaw = Array.isArray(data[STORE_TRASH]) ? data[STORE_TRASH] : [];') && contains(bg, 'const gmValues = data[STORE_GM_VALUES] && typeof data[STORE_GM_VALUES] === \'object\' ? data[STORE_GM_VALUES] : {};'), 'Rendimiento: SD_GET_STATE lee todo lo no cacheado en una sola llamada por lotes a chrome.storage.local');
    check(contains(bg, 'let knownRegIds = null;') && contains(bg, 'const lastRegSigs = new Map();') && contains(bg, 'await us.unregister({ ids: removed });') && contains(bg, 'await us.unregister({ ids: existingIds });') && contains(bg, 'await us.register(chunk.map(') && contains(bg, 'const BATCH_SIZE = 50;') && contains(bg, 'if (lastRegSigs.get(reg.id) === sig && knownRegIds.has(reg.id)) continue;') && contains(bg, 'let worldConfigured = false;') && contains(bg, 'configuredWorlds.has(reg.worldId)') && contains(bg, 'await us.configureWorld({ messaging: true, worldId: reg.worldId });') && contains(bg, 'function scriptWorldId(regId)') && contains(bg, 'lastBridgeSig') && contains(bg, 'lastMenuSig') && contains(bg, 'const bridgeSig = JSON.stringify([bridgeMatches') && contains(bg, 'const menuSig = JSON.stringify(['), 'Rendimiento: registro incremental de userScripts (solo nuevos/cambiados/eliminados), configureWorld por mundo solo si falta, puente MAIN y menu contextual solo si cambian');
    check(contains(bg, 'if (cur.updateIntervalHours !== next.updateIntervalHours) setupUpdateAlarm(next).catch(() => {});') && contains(bg, 'if (cur.contextMenuEnabled !== next.contextMenuEnabled || cur.contextMenuScripts !== next.contextMenuScripts || cur.contextMenuCommands !== next.contextMenuCommands || cur.uiLang !== next.uiLang)') && contains(bg, 'if (payload.deferSync) {') && contains(bg, 'SD_SYNC: async () => {') && contains(bg, 'let syncRunCount = 0;') && contains(bg, 'let lastSyncInfo = { at: 0, ms: 0, registered: 0, removed: 0, total: 0, runs: 0, apiAvailable: false };') && contains(manager, 'enabled: true, deferSync: true }') && contains(manager, "const syncRes = await send({ type: 'SD_SYNC' });"), 'Rendimiento: guardado de ajustes sin trabajo extra (alarma/menu), importacion en lote con deferSync + SD_SYNC unico y diagnostico lastSyncInfo');
  }


  {
    const manager = read('manager.js');
    const mgrHtml = read('manager.html');
    const popup = read('popup.js');
    const helpBlood = read('blood/help.blood');
    const kWin = core.keymap('windows', 'es'), kWinEn = core.keymap('windows', 'en');
    const kVs = core.keymap('vscode', 'es'), kVsEn = core.keymap('vscode', 'en');
    const kSb = core.keymap('sublime', 'es'), kSbEn = core.keymap('sublime', 'en');
    const kf = (arr, k) => (arr.find((x) => x.k === k) || {}).d || '';
    check(contains(helpBlood, 'fn keymap_rows') && contains(helpBlood, 'keymap_json') && kWin.length === 52 && kWinEn.length === 52 && kVs.length === 51 && kVsEn.length === 51 && kSb.length === 89 && kSbEn.length === 89 && core.keymap('emacs', 'es').length === 0 && core.keymap('vim', 'en').length === 0 && core.keymap('nope', 'es').length === 0, 'Blood 3.4: keymap_json por mapeo de teclas (windows 52, vscode 51, sublime 89; emacs/vim sin lista)');
    check(kf(kWin, 'Alt-Up') === 'Mover l\u00ednea hacia arriba' && kf(kWinEn, 'Alt-Up') === 'Move line up' && kf(kWin, 'Ctrl-D') === 'Eliminar L\u00ednea' && kf(kWinEn, 'Ctrl-D') === 'Delete Line' && kf(kVs, 'Ctrl-K Ctrl-0') === 'Plegar todo' && kf(kVsEn, 'Ctrl-K Ctrl-0') === 'Fold All' && kf(kVsEn, 'Shift-Ctrl-7') === 'Toggle Comment with Indent' && kf(kSb, 'Ctrl-Alt-Up') === 'A\u00f1adir cursor a la l\u00ednea anterior' && kf(kSbEn, 'Ctrl-Alt-Up') === 'Add cursor to previous line' && kf(kSbEn, 'Ctrl-K Ctrl-Space') === 'Set Sublime Mark' && JSON.stringify(kVs).indexOf('Shist') === -1, 'Ayuda: atajos de windows/vscode/sublime en espa\u00f1ol e ingl\u00e9s (sin la errata Shist- de Tampermonkey)');
    check(contains(mgrHtml, 'id="helpKeymapName"') && contains(manager, 'const helpKeymapName =') && contains(manager, "const mapping = (prefs.editor && prefs.editor.keymap) || 'windows';") && contains(manager, 'rows = Core.keymap(mapping, currentLang()) || [];') && contains(manager, "if (key === 'keymap') renderHelpKeymap();") && contains(manager, 'renderHelpKeymap();'), 'Ayuda: la tabla usa el Mapeo de teclas elegido en Configuraci\u00f3n > Editor y se regenera al cambiarlo o cambiar de idioma');
    check(core.translate('en', 'Ajustes guardados') === 'Settings saved' && core.translate('en', 'Cambios sin guardar') === 'Unsaved changes' && core.translate('en', 'Guardando\u2026') === 'Saving\u2026' && core.translate('en', 'Error de sintaxis JS') === 'JS syntax error' && core.translate('en', 'Recarga la pesta\u00f1a para aplicar') === 'Reload the tab to apply' && core.translate('en', 'Userscripts en pausa') === 'Userscripts paused' && core.translate('en', 'Buscando actualizaciones\u2026') === 'Checking for updates\u2026' && core.translate('en', 'Mapeo de teclas') === 'Key Mapping', 'i18n: textos din\u00e1micos (toasts, estados y avisos del popup) traducidos en Blood');
    check(contains(manager, 't.textContent = tr(text);') && contains(manager, 'p.textContent = tr(line);') && contains(manager, "saveStatusEl.textContent = tr(text || '');") && contains(popup, 'function trDyn(text)') && contains(popup, "footerHintEl.textContent = trDyn(text || '');") && contains(popup, 'lang = popupLang();'), 'Textos din\u00e1micos: toast/mensajes/estado del gestor y avisos del popup pasan por translate()');
  }


  {
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const manager = read('manager.js');
    const popup = read('popup.js');
    const incDef = core.securityOpts(['', '', '', '', '', '', '', '']);
    const incOff = core.securityOpts(['', '', '', '', '', '', '', 'off']);
    const incMatch = core.securityOpts(['', '', '', '', '', '', '', 'match']);
    const incBad = core.securityOpts(['', '', '', '', '', '', '', 'nope']);
    check(incDef.includeMode === 'default' && incOff.includeMode === 'off' && incMatch.includeMode === 'match' && incBad.includeMode === 'default', 'core.securityOpts(): normaliza includeMode (off/match/unsafe/default; invalido -> default) (OP_SECURITY_OPTS)');
    check(core.translate('en', 'Modo de inclusi\u00f3n de Userscript @include:') === 'Userscript @include Mode:' && core.translate('en', 'Tratar como @match') === 'Treat like @match' && core.translate('en', 'Inseguro') === 'Unsafe' && /^Disabled ignores @include; Treat like @match interprets it as Chrome patterns;/.test(core.translate('en', 'Desactivado ignora @include; Tratar como @match lo interpreta como patrones de Chrome; Inseguro y Predeterminado mantienen el comportamiento cl\u00e1sico (comodines y regex).')), 'i18n: textos de Modo de inclusi\u00f3n @include traducidos en Blood');
    check(contains(mgrHtml, 'id="sfIncludeMode"') && contains(mgrHtml, '<option value="match">Tratar como @match</option>') && contains(mgrHtml, '<option value="unsafe">Inseguro</option>') && contains(mgrHtml, 'Modo de inclusi\u00f3n de Userscript @include:') && contains(manager, "const sfIncludeMode = $('sfIncludeMode');") && contains(manager, "includeMode: sfIncludeMode ? sfIncludeMode.value : 'default',") && contains(manager, "sfIncludeMode.value = ['off', 'match', 'unsafe', 'default']"), 'Configuraci\u00f3n > Seguridad: selector \u00abModo de inclusi\u00f3n de Userscript @include\u00bb y guardado');
    check(contains(bg, "includeMode: 'default'") && contains(bg, 'let currentIncludeMode =') && contains(bg, 'function effectiveConditions(s, mode, fileAccess)') && contains(bg, 'const cond = effectiveConditions(s, currentIncludeMode);') && contains(bg, 'const includeModeSync =') && contains(bg, 'const cond = effectiveConditions(s, includeModeSync);') && contains(bg, "syncKeys = ['blacklist', 'globalEnabled', 'pageFilterMode', 'pageWhitelist', 'pageBlacklist', 'sandboxMode', 'includeMode', 'fileAccess']") && contains(bg, 'next.includeMode = so.includeMode;') && contains(bg, 'regexIncludes: cond.regexIncludes'), 'background.js: Modo @include aplicado a registro (doSyncAll), matching (matchesAny/scriptMatchesUrl), construir c\u00f3digo y re-sincronizaci\u00f3n');
    check(contains(popup, "popupSettings.includeMode") && contains(popup, "if (mode === 'default' || mode === 'unsafe') {") && contains(popup, "if (mode === 'off' && Array.isArray(s.includes)) {"), 'popup.js: el matching de la pesta\u00f1a actual respeta el Modo de inclusi\u00f3n @include');
  }


  {
    const manager = read('manager.js');
    const popup = read('popup.js');
    const tr = (s) => core.translate('en', s);
    check(tr('No se pudo actualizar: {0}') === 'Could not update: {0}' && tr('Activados {0} script(s)') === 'Enabled {0} script(s)' && tr('Desactivados {0} script(s)') === 'Disabled {0} script(s)' && tr('Guardado \u00ab{0}\u00bb v{1}') === 'Saved \u00ab{0}\u00bb v{1}' && tr('Desactivado \u00ab{0}\u00bb') === 'Disabled \u00ab{0}\u00bb' && tr('Activado \u00ab{0}\u00bb') === 'Enabled \u00ab{0}\u00bb' && tr('Revisados {0} scripts: {1} actualizaci\u00f3n(es) disponible(s)') === 'Checked {0} scripts: {1} update(s) available' && tr('Hay {0} actualizaci\u00f3n(es) disponibles en el Studio') === 'There are {0} update(s) available in the Studio' && tr('No hay actualizaciones nuevas') === 'No new updates' && tr('Ejecutado \u00ab{0}\u00bb en esta p\u00e1gina') === 'Ran \u00ab{0}\u00bb on this page' && tr('Error de sintaxis JavaScript{0}. Corrige el c\u00f3digo antes de guardar.') === 'JavaScript syntax error{0}. Fix the code before saving.' && tr('Guardado \u00ab{0}\u00bb v{1}') === core.translate('es', 'Guardado \u00ab{0}\u00bb v{1}') === false, 'i18n din\u00e1mico: plantillas con marcadores {0}/{1} traducidas en Blood (45 cadenas nuevas)');
    check(contains(manager, 'function trFmt(template, ...args)') && contains(manager, "trFmt('Guardado \u00ab{0}\u00bb v{1}', res.script.name, res.script.version)") && contains(manager, "trFmt('Activado \u00ab{0}\u00bb', s.name)") && contains(manager, "trFmt('Revisados {0} scripts: {1} actualizaci\u00f3n(es) disponible(s)', res.checked, n)") && contains(manager, "trFmt('No se pudo actualizar: {0}', (res && res.error) || 'error')") && contains(manager, "trFmt('Error de sintaxis JavaScript{0}. Corrige el c\u00f3digo antes de guardar.', syn.message)") && contains(manager, "trFmt('WebDAV: {0} nuevos, {1} actualizados, {2} sin cambios', res.imported, res.updated, res.skipped)") && contains(manager, "setStatus(trFmt('Exportado como {0}', fileName))"), 'manager.js: toasts, mensajes y estados din\u00e1micos usan trFmt() con plantillas y argumentos');
    check(contains(popup, 'function trFmtDyn(template, ...args)') && contains(popup, "trFmtDyn('Ejecutado \u00ab{0}\u00bb en esta p\u00e1gina', s.name)") && contains(popup, "trFmtDyn('Comando \u00ab{0}\u00bb enviado', m.name)") && contains(popup, "trFmtDyn('Error al registrar: {0}', res.registrationError.slice(0, 60))") && contains(popup, "trFmtDyn('Hay {0} actualizaci\u00f3n(es) disponibles en el Studio', list.length)") && contains(popup, "trFmtDyn('No se pudo buscar actualizaciones: {0}', (res && res.error) || 'error')") && contains(popup, "trDyn('No hay actualizaciones nuevas')"), 'popup.js: avisos din\u00e1micos del pie usan trFmtDyn()/trDyn()');
  }


  {
    const secBlood = read('blood/security.blood');
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const manager = read('manager.js');
    const bdef = core.blacklistOpts(['', '']);
    const bcus = core.blacklistOpts(['off', '  /^https?:\\/\\/malo\\.com\\//  \n\nmalo.com\nmalo.com']);
    const bsrv = core.blacklistOpts(['server', 'x.com']);
    check(fs.existsSync(path.join(ROOT, 'blood/security.blood')) && contains(secBlood, 'pub fn blacklist_opts_json') && contains(secBlood, 'pub fn blacklist_match_text') && contains(read('blood/core.blood'), 'OP_BLACKLIST_OPTS: u32 = 47') && contains(read('blood/core.blood'), 'OP_BLACKLIST_MATCH: u32 = 48') && contains(read('blood/core.blood'), 'return blacklist_opts_json(text)') && contains(read('blood/core.blood'), 'return blacklist_match_text(text)'), 'Blood 3.7: lista negra manual (OP_BLACKLIST_OPTS 47 y OP_BLACKLIST_MATCH 48)');
    check(bdef.blacklistSource === 'only_manual' && bdef.requireBlacklist === '' && bcus.blacklistSource === 'off' && bcus.requireBlacklist === '/^https?:\\/\\/malo\\.com\\//\nmalo.com' && bsrv.blacklistSource === 'only_manual', 'core.blacklistOpts(): normaliza fuente (off/only_manual; server->only_manual) y limpia los patrones');
    const wl = '/^https?:\\/\\/malo\\.com\\//\nmalo.com';
    check(core.blacklistMatch('off', wl, 'https://malo.com/a.js') === false && core.blacklistMatch('only_manual', wl, 'https://malo.com/a.js') === true && core.blacklistMatch('only_manual', wl, 'https://bueno.com/a.js') === false && core.blacklistMatch('only_manual', 'texto', 'https://bueno.com/texto/x.js') === true && core.blacklistMatch('only_manual', '/^https?:\\/\\/example\\.com\\//', 'https://example.com/x.js') === true && core.blacklistMatch('only_manual', '', 'https://malo.com/x') === false && core.blacklistMatch('only_manual', wl, '') === false, 'core.blacklistMatch(): /regex/ y texto literal contra la URL; Desactivado, lista vacia o URL vacia no bloquean');
    check(core.translate('en', 'Verificaci\u00f3n en Lista Negra') === 'Blacklist Check' && core.translate('en', 'Fuente de lista negra de userscript:') === 'Userscript blacklist source:' && core.translate('en', 'Solo manual') === 'Manual only' && core.translate('en', 'Remoto + manual (no disponible)') === 'Remote + manual (not available)' && core.translate('en', 'Userscript manual y lista negra @require:') === 'Manual userscript and @require blacklist:' && core.translate('en', 'Lista negra guardada') === 'Blacklist saved', 'i18n: textos de Verificaci\u00f3n en Lista Negra traducidos en Blood');
    check(contains(mgrHtml, 'id="blacklistCard"') && contains(mgrHtml, '<h3>Verificaci\u00f3n en Lista Negra</h3>') && contains(mgrHtml, 'id="sfBlacklistSource"') && contains(mgrHtml, '<option value="only_manual">Solo manual</option>') && contains(mgrHtml, '<option value="server" disabled>Remoto + manual (no disponible)</option>') && contains(mgrHtml, 'id="sfRequireBlacklist"') && contains(mgrHtml, 'Userscript manual y lista negra @require:') && contains(mgrHtml, 'id="saveBlacklistBtn"') && contains(manager, "const sfBlacklistSource = $('sfBlacklistSource');") && contains(manager, "const saveBlacklistBtn = $('saveBlacklistBtn');") && contains(manager, "blacklistSource: sfBlacklistSource ? sfBlacklistSource.value : 'only_manual',") && contains(manager, "toast(res && res.ok ? 'Lista negra guardada' : 'No se pudo guardar la Lista negra'"), 'Configuraci\u00f3n > Seguridad: tarjeta \u00abVerificaci\u00f3n en Lista Negra\u00bb (fuente, lista manual y Guardar)');
    check(contains(bg, "blacklistSource: 'only_manual'") && contains(bg, "requireBlacklist: ''") && contains(bg, 'ScriptDeckCore.blacklistOpts([') && contains(bg, 'async function urlBlacklisted(url)') && contains(bg, 'ScriptDeckCore.blacklistMatch(st.blacklistSource, st.requireBlacklist, u)') && contains(bg, "errors: ['URL en lista negra: ' + u]") && contains(bg, "fetchErrors.push('@require en lista negra: ' + reqUrlOnly)") && contains(bg, "fetchErrors.push('@resource ' + ent.name + ' en lista negra: ' + ent.url)") && contains(bg, "if (await urlBlacklisted(u.url)) return { ok: false, error: 'URL en lista negra: ' + u.url };") && contains(bg, "if (blocked) continue;"), 'background.js: lista negra aplicada al guardar (URL de origen/@updateURL/@downloadURL, @require y @resource), actualizar e importar');
  }


  {
    const secBlood = read('blood/security.blood');
    const coreBlood = read('blood/core.blood');
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const manager = read('manager.js');
    const popup = read('popup.js');
    check(contains(secBlood, 'pub fn file_access_opts_text') && contains(secBlood, 'pub fn file_access_decide_text') && contains(coreBlood, 'OP_FILE_ACCESS_OPTS: u32 = 49') && contains(coreBlood, 'OP_FILE_ACCESS_DECIDE: u32 = 50') && contains(coreBlood, 'return file_access_opts_text(text)') && contains(coreBlood, 'return file_access_decide_text(text)'), 'Blood 3.8: Permitir archivos locales (OP_FILE_ACCESS_OPTS 49 y OP_FILE_ACCESS_DECIDE 50)');
    check(core.fileAccessOpts('') === 'externals' && core.fileAccessOpts('all') === 'all' && core.fileAccessOpts(' OFF ') === 'off' && core.fileAccessOpts('nope') === 'externals' && core.fileAccessOpts('externals') === 'externals', 'core.fileAccessOpts(): normaliza all/externals/off (invalido o vacio -> externals)');
    const fa = [core.fileAccessDecide('all', 'page', false), core.fileAccessDecide('all', 'externals', false), core.fileAccessDecide('all', 'request', false), core.fileAccessDecide('off', 'page', false), core.fileAccessDecide('off', 'externals', true), core.fileAccessDecide('off', 'request', true), core.fileAccessDecide('externals', 'page', false), core.fileAccessDecide('externals', 'externals', false), core.fileAccessDecide('externals', 'request', true), core.fileAccessDecide('externals', 'request', false), core.fileAccessDecide('raro', 'otro', true)];
    check(fa.join(',') === 'true,true,true,false,false,false,true,true,true,false,false', 'core.fileAccessDecide(): all permite todo; off deniega todo; externals permite paginas y externos declarados y deniega peticiones a otros archivos');
    check(core.translate('en', 'Permitir que los scripts accedan a archivos locales:') === 'Allow scripts to access local files:' && core.translate('en', 'Todos los archivos locales') === 'All local files' && core.translate('en', 'Externos (@require y @resource)') === 'Externals (@require and @resource)' && core.translate('en', 'Permitir que los scripts accedan a archivos locales:') !== core.translate('es', 'Permitir que los scripts accedan a archivos locales:'), 'i18n: textos de Permitir archivos locales traducidos en Blood');
    check(contains(mgrHtml, 'id="sfFileAccess"') && contains(mgrHtml, '<option value="all">Todos los archivos locales</option>') && contains(mgrHtml, '<option value="externals">Externos (@require y @resource)</option>') && contains(mgrHtml, '<option value="off">Desactivado</option>') && contains(mgrHtml, 'Permitir que los scripts accedan a archivos locales:') && contains(mgrHtml, 'chrome://extensions') && contains(manager, "const sfFileAccess = $('sfFileAccess');") && contains(manager, "['all', 'externals', 'off'].indexOf(settings.fileAccess)") && contains(manager, "fileAccess: sfFileAccess ? sfFileAccess.value : 'externals',"), 'Configuracion > Seguridad: selector Permitir archivos locales (Todo / Externos / Desactivado) y persistencia');
    check(contains(bg, "fileAccess: 'externals'") && contains(bg, 'function fileAccessAllowed(context, declared, mode)') && contains(bg, 'function filterFileAccessMatches(matches, fileMode)') && contains(bg, 'function isFileUrl(url)') && contains(bg, 'filterFileAccessMatches(rawMatches, fileAccess)') && contains(bg, "currentFileAccess = fileAccessModeOf(st && st.fileAccess)") && contains(bg, "ScriptDeckCore.fileAccessOpts(next.fileAccess)") && contains(bg, "'includeMode', 'fileAccess']"), 'background.js: ajuste fileAccess (default externals), normalizacion en Blood, filtro de patrones file:// y re-sincronizacion al guardar');
    check(contains(bg, '!remote && !isFileUrl(url) && !/^data:/i.test(url)') && contains(bg, "'@require de archivo local bloqueado: ' + reqUrlOnly") && contains(bg, "'@resource ' + ent.name + ' de archivo local bloqueado: ' + ent.url") && contains(bg, "if (isFileUrl(msg.url)) {") && contains(bg, "return { ok: false, error: 'file_access_denied' };") && contains(bg, 'const gate = allowFile ? { ok: true } : await ensureConnect(scriptId, msg.url, pageUrl);') && contains(bg, 'No se pudo leer el archivo local: ') && contains(popup, "popupSettings.fileAccess === 'off'"), 'Aplicacion real: @require/@resource file:// bloqueados con off, peticiones GM a file:// filtradas por Blood (declarado/no declarado) y popup consciente de fileAccess');
  }


  {
    const mgr = read('manager.js');
    const popup = read('popup.js');
    const inst = read('install.js');
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const tr = (s) => core.translate('en', s);
    check(tr('Página no soportada (solo http/https)') === 'Unsupported page (http/https only)' && tr('{0}/{1} activos · {2} en esta página') === '{0}/{1} active · {2} on this page' && tr('No hay scripts instalados') === 'No scripts installed' && tr('Ejecutar en esta página') === 'Run on this page' && tr('«{0}» quiere acceder a {1}') === '«{0}» wants to access {1}' && tr('No se pudo hablar con el service worker: {0}') === 'Could not talk to the service worker: {0}' && tr('Bloodmonkey: abre {0} → Detalles → activa "Permitir secuencias de comandos del usuario" (en Chrome: "Allow User Scripts") y recarga la extensión.') === 'Bloodmonkey: open {0} → Details → enable "Allow User Scripts" and reload the extension.', 'i18n 2.34: textos dinámicos del popup y de instrucciones traducidos en Blood');
    check(tr('Actualizaciones disponibles ({0})') === 'Updates available ({0})' && tr('La papelera está vacía.') === 'The trash is empty.' && tr('¿Eliminar {0} script(s) seleccionado(s)?') === 'Delete {0} selected script(s)?' && tr('Búsqueda de Userscript guardada') === 'Userscript Search saved' && tr('Política gestionada activa') === 'Managed policy active' && tr('¿Guardar los cambios de «{0}»?') === 'Save changes to «{0}»?' && tr('Configurado') === 'Configured' && tr('Sin configurar') === 'Not configured' && tr('Descargado: {0} nuevos, {1} actualizados') === 'Downloaded: {0} new, {1} updated', 'i18n 2.34: toasts, estados, confirmaciones y avisos del gestor traducidos');
    check(tr('Por favor, habilita la configuración de extensión «Permitir scripts de usuario».') === 'Please enable the extension setting «Allow User Scripts».' && tr('Userscripts en pausa.') === 'Userscripts paused.' && tr('Abrir extensiones') === 'Open extensions' && tr('Copiar instrucciones') === 'Copy instructions' && tr('Ya lo activé: comprobar') === 'I enabled it: check' && tr('Cerrar el editor') === 'Close the editor' && tr('Tema claro / oscuro') === 'Light / dark theme' && tr('Número de fila') === 'Row number', 'i18n 2.34: banners, atributos (title/aria-label) y textos estáticos del gestor traducidos');
    check(tr('Instalar userscript · Bloodmonkey') === 'Install userscript · Bloodmonkey' && tr('Descargando el userscript…') === 'Downloading userscript…' && tr('NOMBRE') === 'NAME' && tr('DESCRIPCIÓN') === 'DESCRIPTION' && tr('Instalado «{0}» v{1}.') === 'Installed «{0}» v{1}.' && tr('No se pudo descargar el script: {0}') === 'Could not download the script: {0}' && tr('URL no válida.') === 'Invalid URL.' && tr('Contiene {0}: {1}') === 'Contains {0}: {1}', 'i18n 2.34: página de instalación (install.html/install.js) traducida');
    check(tr('Actualización disponible: {0} v{1}') === 'Update available: {0} v{1}' && tr('Hay {0} actualizaciones de userscripts disponibles') === '{0} userscript updates available' && tr('Actualizado: {0} v{1}') === 'Updated: {0} v{1}' && tr('Se actualizaron {0} usuarioscripts') === '{0} usuarioscripts were updated' && tr('¡Actualizado a la versión {0}!') === 'Updated to version {0}!' && tr('Haz clic aquí para ver los cambios recientes') === 'Click here to see the recent changes' && tr('Instalar userscript con Bloodmonkey') === 'Install userscript with Bloodmonkey', 'i18n 2.34: notificaciones y menú contextual del service worker traducidos');
    check(contains(mgr, "trFmt('Actualizaciones disponibles ({0})', updates.length)") && contains(mgr, "window.confirm(trFmt('¿Eliminar {0} script(s) seleccionado(s)?', ids.length)") && contains(mgr, "window.confirm(trFmt('¿Guardar los cambios de «{0}»?', currentName()))") && contains(mgr, "const I18N_ALLOW = '.top, .tm-tabs, #apiBanner, #pausedBar, #tamBot,") && contains(mgr, "send({ type: 'SD_SAVE_SETTINGS', settings: { uiLang: currentLang() } })") && contains(mgr, "if (settings.uiLang !== currentLang())") && contains(mgr, "if (p.textContent = tr('La papelera está vacía.');") === false && contains(mgr, "p.textContent = tr('La papelera está vacía.');") === true, 'Gestor: textos dinámicos con tr()/trFmt(), confirmaciones traducidas, banners/Tam en I18N_ALLOW y uiLang sincronizado con el SW');
    check(contains(popup, "trFmtDyn('{0}/{1} activos · {2} en esta página', active, scripts.length, onPage)") && contains(popup, "tabInfoEl.append(trDyn('Página actual:') + ' ')") && contains(popup, "title.textContent = trDyn('No hay scripts instalados')") && contains(popup, "runBtn.textContent = trDyn('Ejecutar en esta página')") && contains(popup, "title.textContent = trFmtDyn('«{0}» quiere acceder a {1}', p.scriptName, p.host)") && contains(popup, "subtitleEl.textContent = trFmtDyn('Userscripts nativos · Blood {0}', state.core.version)") && contains(popup, "trFmtDyn('No se pudo hablar con el service worker: {0}'"), 'Popup: estado, pestaña actual, prompts, lista vacía, chips y botón de ejecución pasan por trDyn()/trFmtDyn()');
    check(contains(inst, 'function applyInstallI18n()') && contains(inst, 'function installLang()') && contains(inst, "document.title = tr('Instalar userscript · Bloodmonkey')") && contains(inst, "trFmt('Instalado «{0}» v{1}.', res.script.name, res.script.version)") && contains(inst, "tr('URL no válida.')") && contains(inst, "tr('El archivo descargado no parece un userscript (no tiene cabecera // ==UserScript==).')") && contains(inst, "trFmt('Error inesperado: {0}', String((e && e.message) || e))"), 'Página de instalación: applyInstallI18n() traduce textos estáticos/atributos y tr()/trFmt() los dinámicos');
    check(contains(bg, "uiLang: 'es'") && contains(bg, "let currentUiLang = 'es';") && contains(bg, "function trSw(text)") && contains(bg, "function trSwFmt(template, ...args)") && contains(bg, "currentUiLang = st && (st.uiLang === 'en' || st.uiLang === 'pt' || st.uiLang === 'fr' || st.uiLang === 'de') ? st.uiLang : 'es'") && contains(bg, "next.uiLang = next.uiLang === 'en' || next.uiLang === 'pt' || next.uiLang === 'fr' || next.uiLang === 'de' ? next.uiLang : 'es'") && contains(bg, "trSwFmt('Actualización disponible: {0} v{1}', list[0].name, list[0].version)") && contains(bg, "trSwFmt('Hay {0} actualizaciones de userscripts disponibles', list.length)") && contains(bg, "trSwFmt('Actualizado: {0} v{1}', installed[0].name, installed[0].version)") && contains(bg, "trSwFmt('Se actualizaron {0} usuarioscripts', installed.length)") && contains(bg, "trSw('Instalar userscript con Bloodmonkey')") && contains(bg, "trSwFmt('¡Actualizado a la versión {0}!', newV) + '\\n' + trSw('Haz clic aquí para ver los cambios recientes')") && contains(bg, "|| cur.uiLang !== next.uiLang"), 'Service worker: uiLang en ajustes, trSw()/trSwFmt(), notificaciones de actualización y menú contextual traducidos; reconstruye el menú al cambiar idioma');
    check(contains(mgrHtml, 'Instala, edita y ejecuta tus propios userscripts sin scripts empaquetados ni catálogo fijo.') && contains(mgrHtml, 'Pendiente del roadmap: editor externo VS Code, sincronización OAuth (Drive/Dropbox/OneDrive) y port a Firefox.') && contains(mgrHtml, '— Autocompletado de directivas @ y APIs GM') && contains(mgrHtml, 'con chrome.userScripts y se ejecutan solos en las páginas que coinciden con sus @match/@include.'), 'Ayuda/Acerca: prosa reescrita en frases completas traducibles y roadmap actualizado');
  }


  {
    const mgr = read('manager.js');
    const popup = read('popup.js');
    const inst = read('install.js');
    const bg = read('background.js');
    const mgrHtml = read('manager.html');
    const i18nB = read('blood/i18n.blood');
    const tr = (s, l) => core.translate(l || 'en', s);
    check(contains(i18nB, 'fn pt_lookup(s: str) -> str') && contains(i18nB, 'lang == "pt" || lang == "pt-br" || lang == "pt_br"') && tr('Configuración', 'pt') === 'Configurações' && tr('Userscripts instalados', 'pt-br') === 'Userscripts instalados' && tr('Guardado «{0}» v{1}', 'pt_br') === 'Salvo «{0}» v{1}' && tr('No se pudo actualizar: {0}', 'pt') === 'Não foi possível atualizar: {0}' && tr('Página no soportada (solo http/https)', 'pt') === 'Página não suportada (somente http/https)' && tr('{0}/{1} activos · {2} en esta página', 'pt') === '{0}/{1} ativos · {2} nesta página' && tr('¿Eliminar el script «{0}»? Se moverá a la papelera.', 'pt') === 'Excluir o script «{0}»? Será movido para a lixeira.', 'Blood 3.10: catálogo pt-BR (641 entradas) con alias pt/pt-br/pt_br y plantillas traducidas');
    check(tr('Configuración', 'es') === 'Configuración' && tr('Configuración', 'fr') === 'Paramètres' && tr('Configuración', 'de') === 'Einstellungen' && tr('Configuración', 'it') === 'Configuración' && tr('Instalar userscript con Bloodmonkey', 'de') === 'userscript mit Bloodmonkey installieren' && tr('Instalar userscript con Bloodmonkey', 'pt') === 'Instalar userscript com Bloodmonkey' && tr('Actualización disponible: {0} v{1}', 'pt') === 'Atualização disponível: {0} v{1}' && tr('Página en lista negra', 'pt') === 'Página en lista negra' && tr('Configuración', 'en') === 'Settings' && tr('Configuración', 'pt') !== tr('Configuración', 'en'), 'Blood 3.10: es devuelve el original, en y pt traducen, idiomas sin catálogo (it) devuelven el original');
    const kmPt = core.keymap('windows', 'pt') || [], kmEn = core.keymap('windows', 'en') || [], kmEs = core.keymap('windows', 'es') || [];
    check(kmPt.length === 52 && JSON.stringify(kmPt) === JSON.stringify(kmEn) && JSON.stringify(kmEs) !== JSON.stringify(kmPt), 'Blood 3.10: el mapeo de teclas en pt usa las descripciones en inglés (respaldo) y en es las españolas');
    check(contains(mgrHtml, '<option value="pt">Português (Brasil)</option>') && contains(mgrHtml, '<option value="fr">Français</option>') && contains(mgrHtml, '<option value="de">Deutsch</option>') && contains(mgr, "if (p === 'en' || p === 'es' || p === 'pt' || p === 'fr' || p === 'de') return p;") && contains(mgr, "if (nav.indexOf('pt') === 0) return 'pt';") && contains(mgr, "if (lang === 'es') return s;") && contains(mgr, "['en', 'es', 'pt', 'fr', 'de', 'auto'].indexOf(prefLang.value) !== -1") && contains(mgr, "['en', 'es', 'pt', 'fr', 'de', 'auto'].indexOf(storedLang) !== -1"), 'Gestor: opciones Português (Brasil), Français y Deutsch; currentLang()/tr() y prefs.lang aceptan pt/fr/de');
    check(contains(popup, "if (p === 'en' || p === 'es' || p === 'pt' || p === 'fr' || p === 'de') return p;") && contains(popup, "if (nav.indexOf('pt') === 0) return 'pt';") && contains(popup, "if (lang === 'es') return s;") && contains(popup, "if (!s || lang === 'es') return s;") && contains(inst, "if (p === 'en' || p === 'es' || p === 'pt' || p === 'fr' || p === 'de') return p;") && contains(inst, "if (lang === 'es') return s;") && contains(inst, "if (lang === 'es' || !document.body) return;") && contains(inst, "installLang() === 'pt' ? 'pt-BR'") && contains(inst, "installLang() === 'fr' ? 'fr-FR'") && contains(inst, "installLang() === 'de' ? 'de-DE'"), 'Popup e instalación: detectan pt/fr/de (manual y automático por navegación) y traducen con Blood');
    check(contains(bg, "currentUiLang = st && (st.uiLang === 'en' || st.uiLang === 'pt' || st.uiLang === 'fr' || st.uiLang === 'de') ? st.uiLang : 'es'") && contains(bg, "next.uiLang = next.uiLang === 'en' || next.uiLang === 'pt' || next.uiLang === 'fr' || next.uiLang === 'de' ? next.uiLang : 'es'") && tr('Instalar userscript con Bloodmonkey', 'pt') === 'Instalar userscript com Bloodmonkey' && tr('Haz clic aquí para ver los cambios recientes', 'pt') === 'Clique aqui para ver as alterações recentes', 'Service worker: uiLang acepta pt (notificaciones y menú contextual en portugués)');
    const all = read('blood/i18n.blood');
    const miss = [];
    const src = read('manager.html') + read('popup.html') + read('install.html');
    check(tr('¡Actualizado a la versión {0}!', 'pt') === 'Atualizado para a versão {0}!' && tr('«{0}» quiere acceder a {1}', 'pt') === '«{0}» quer acessar {1}' && tr('Ejecutar en esta página', 'pt') === 'Executar nesta página' && tr('Actualizaciones disponibles ({0})', 'pt') === 'Atualizações disponíveis ({0})' && tr('Instalado «{0}» v{1}.', 'pt') === 'Instalado «{0}» v{1}.' && tr('Configurações', 'pt') === 'Configurações', 'i18n 2.35: claves de gestor, popup, instalación y SW en portugués');
  }


  {
    const bg = read('background.js');
    const mgr = read('manager.js');
    const html = read('manager.html');
    const tr = (s, l) => core.translate(l || 'en', s);
    check(contains(bg, 'webdavAutoSync: false') && contains(bg, 'async function webdavDownloadCore()') && contains(bg, 'async function webdavDownload() {') && contains(bg, 'function scheduleAutoWebdavSync(reason)') && contains(bg, 'function flushAutoWebdav(reason)') && contains(bg, 'async function autoWebdavUpload(reason)') && contains(bg, 'async function autoWebdavDownload(reason)') && contains(bg, "if (st.webdavAutoSync) autoWebdavDownload('startup').catch(() => {});") && contains(bg, "if (direct || settingsChanged) scheduleAutoWebdavSync('change');") && contains(bg, 'if (!autoWebdavInternal) {'), 'WebDAV automático: ajuste webdavAutoSync, subida con debounce tras cambios locales, descarga+mezcla al iniciar y supresión de bucles en descargas');
    check(contains(bg, 'async function factoryReset()') && contains(bg, 'SD_FACTORY_RESET: async () => await factoryReset()') && contains(bg, 'SD_WEBDAV_AUTO_INFO: async () =>') && contains(bg, 'SD_WEBDAV_AUTO_FLUSH: async () =>') && contains(bg, "error: trSw('La política gestionada impide restablecer de fábrica.')") && contains(bg, 'await chrome.storage.local.clear();') && contains(bg, 'knownRegIds = null;') && contains(bg, 'await syncAll();'), 'Reset de fábrica en el SW: bloquea con política gestionada, limpia storage.local y registros, recrea alarma y vuelve a defaults; handlers de diagnóstico WebDAV');
    check(contains(html, 'id="webdavAutoSync"') && contains(html, 'Subida automática tras los cambios (y fusión al iniciar el navegador)') && contains(html, 'id="maintenanceCard"') && contains(html, '<h3>Mantenimiento</h3>') && contains(html, 'id="restartExt"') && contains(html, 'id="factoryReset"') && contains(mgr, "const webdavAutoSyncCheck = $('webdavAutoSync');") && contains(mgr, "const factoryResetBtn = $('factoryReset');") && contains(mgr, "if (webdavAutoSyncCheck) webdavAutoSyncCheck.checked = !!settings.webdavAutoSync;") && contains(mgr, "webdavAutoSync: !!(webdavAutoSyncCheck && webdavAutoSyncCheck.checked)") && contains(mgr, "const res = await send({ type: 'SD_FACTORY_RESET' });") && contains(mgr, '¿Restablecer Bloodmonkey a los valores de fábrica? Se borrarán todos los scripts, ajustes y datos.'), 'UI: casilla WebDAV automático y tarjeta Mantenimiento (Reiniciar extensión / Restablecer valores de fábrica)');
    check(tr('Mantenimiento') === 'Maintenance' && tr('Mantenimiento', 'pt') === 'Manutenção' && tr('Restablecer valores de fábrica') === 'Factory reset' && tr('Restablecer valores de fábrica', 'pt') === 'Restaurar padrões de fábrica' && tr('La política gestionada impide restablecer de fábrica.') === 'The managed policy prevents a factory reset.' && tr('La política gestionada impide restablecer de fábrica.', 'pt') === 'A política gerenciada impede restaurar os padrões de fábrica.' && tr('Subida automática tras los cambios (y fusión al iniciar el navegador)', 'pt') === 'Envio automático após alterações (e mesclagem ao iniciar o navegador)' && tr('Bloodmonkey restablecido de fábrica') === 'Bloodmonkey reset to factory defaults' && tr('No se pudo restablecer de fábrica: {0}', 'pt') === 'Não foi possível restaurar os padrões de fábrica: {0}', 'i18n 2.36: textos de Mantenimiento, reset de fábrica y WebDAV automático en inglés y portugués');
  }

  {
    const bg = read('background.js');
    const mgr = read('manager.js');
    const html = read('manager.html');
    const tr = (s, l) => core.translate(l || 'en', s);
    check(contains(bg, "const STORE_REG_SIGS = 'regSigs';") && contains(bg, 'function hashRegSig(str)') && contains(bg, 'function regSigFor(s, handlerVersion, pageGate)') && contains(bg, 'async function loadRegSigs()') && contains(bg, 'await loadRegSigs();') && contains(bg, 'await saveRegSigsIfDirty();') && contains(bg, 'function isDuplicateRegError(e)') && contains(bg, 'regSigsDirty = true;'), '2.38: firmas de registro persistidas en storage.local (hash, carga, guardado y adopción de «Duplicate script ID»)');
    check(contains(bg, 'const SCRIPT_TIME_START_JS =') && contains(bg, 'const SCRIPT_TIME_END_JS =') && contains(bg, 'SD_SCRIPT_TIME: async (msg) => {') && contains(bg, 'function slowScriptMsOf(settings)') && contains(bg, 'slowScriptNotify: true') && contains(bg, 'slowScriptMs: 1000') && contains(bg, 'function updateStats(mutator)') && contains(bg, 'await updateStats('), '2.38: aviso de «script lento» (marcas de tiempo inyectadas, SD_SCRIPT_TIME, slowScriptNotify/slowScriptMs y stats serializadas)');
    check(contains(html, 'id="sfSlowNotify"') && contains(html, 'id="sfSlowMs"') && contains(mgr, "const sfSlowNotify = $('sfSlowNotify');") && contains(mgr, "const sfSlowMs = $('sfSlowMs');") && contains(mgr, 'slowScriptNotify: sfSlowNotify ? sfSlowNotify.checked : true') && contains(mgr, 'contentSig') && contains(mgr, 'rowCache') && contains(mgr, 'rowCache.set(s.id, li)') && contains(mgr, "trFmt('Tiempo máx. de ejecución: {0} s'"), '2.38: gestor (ajustes del aviso, tiempo máximo en Info) y lista con filas reutilizables (contentSig/rowCache)');
    check(tr('Script lento', 'es') === 'Script lento' && tr('Script lento') === 'Slow script' && tr('Script lento', 'pt') === 'Script lento' && tr('Script lento', 'fr') === 'Script lent' && tr('Script lento', 'de') === 'Langsames Skript' && tr('El userscript «{0}» ha tardado {1} s en ejecutarse en esta página.') === 'The userscript «{0}» took {1} s to run on this page.' && tr('El userscript «{0}» ha tardado {1} s en ejecutarse en esta página.', 'pt') === 'O userscript «{0}» levou {1} s para executar nesta página.' && tr('El userscript «{0}» ha tardado {1} s en ejecutarse en esta página.', 'fr') === 'Le userscript « {0} » a mis {1} s à s\'exécuter sur cette page.' && tr('El userscript «{0}» ha tardado {1} s en ejecutarse en esta página.', 'de') === 'Das Userscript „{0}“ hat auf dieser Seite {1} s zur Ausführung gebraucht.' && tr('Umbral de «script lento» (ms):') === 'Slow script threshold (ms):' && tr('Umbral de «script lento» (ms):', 'fr') === 'Seuil de « script lent » (ms):', '2.38: i18n del aviso de script lento en es/en/pt-BR/fr/de (653 entradas)');
  }

  {
    const bg = read('background.js');
    const gm = read('gm-core.js');
    const bridge = read('bridge.js');
    const tu = read('transport-user.js');
    const tm = read('transport-main.js');
    check(contains(bg, "const STORE_REG_SECRET = 'regSecret';") && contains(bg, 'function scriptTokenFor(id)') && contains(bg, 'async function ensureRegSecret()') && contains(bg, 'token: scriptTokenFor(s.id)') && contains(bg, 'const USERSCRIPT_MESSAGE_TYPES = new Set([') && contains(bg, 'function isInternalSender(sender)') && contains(bg, 'async function authorizeMessage(msg, sender)') && contains(bg, "return { ok: false, error: 'forbidden' };") && contains(bridge, 'SCRIPT_ROUTES') && contains(bridge, "error: 'forbidden'") && contains(tu, 'msg.sdToken = META.token') && contains(tm, 'msg.sdToken = META.token'), '2.39: autorización de mensajes (lista blanca de tipos de userscript, remitente interno, sdToken firmado con regSecret y puente MAIN filtrado)');
    check(contains(bg, 'function scriptWorldId(regId)') && contains(bg, 'configuredWorlds') && contains(bg, "if (reg.world === 'USER_SCRIPT') reg.worldId = scriptWorldId(reg.id);") && contains(bg, 'const wid = scriptWorldId(\'sd-\' + s.id);'), '2.39: un mundo aislado por script en USER_SCRIPT (worldId scriptdeck-<id> y messaging por mundo)');
    check(contains(gm, "'sdg1:'") && contains(gm, 'function gmProtect(raw)') && contains(gm, 'function gmUnprotect(stored)') && contains(gm, 'function sha256(bytes)') && contains(gm, 'META.gmLegacy') && contains(gm, 'localStorage.setItem(NS + key, prot === null ? raw : prot)') && contains(bg, 'const RESERVED_SCRIPT_IDS') && contains(bg, 'function safeScriptsMap(map)') && contains(bg, 'Object.create(null)'), '2.39: valores GM cifrados en reposo (SHA-256 CTR + MAC con el token del script, migración vía espejo del SW) y mapas de scripts sin prototipo');
  }

  {
    const readme = read('README.md');
    const readmeEn = read('README.en.md');
    const lic = read('LICENSE');
    const notices = read('THIRD-PARTY-NOTICES.md');
    const mcss = read('manager.css');
    check(fs.existsSync(path.join(ROOT, 'LICENSE')) && /^MIT License\n/.test(lic) && lic.includes('Copyright (c) 2026-2027 clevervi') && lic.includes('Permission is hereby granted, free of charge'), '2.40: licencia MIT del proyecto en LICENSE');
    check(notices.includes('CodeMirror 5.65.16') && notices.includes('Acorn') && notices.includes('MIT'), '2.40: avisos de terceros (CodeMirror 5.65.16 y Acorn, MIT) en THIRD-PARTY-NOTICES.md');
    check(!/Tampermonkey/.test(read('manifest.json')) && !/Tampermonkey/.test(read('manager.html')) && !/Tampermonkey/.test(read('popup.html')) && !/Tampermonkey/.test(read('install.html')) && !contains(read('manager.html'), 'Jan Biniok') && !contains(read('manager.html'), 'facebook.com/tampermonkey') && !contains(read('manager.html'), 'instagram.com/tampermonkey'), '2.40: marca propia Bloodmonkey en manifest e interfaz (sin marca, autor ni redes de Tampermonkey)');
    check(contains(read('manager.html'), '<h1 class="header_title">Bloodmonkey</h1>') && contains(read('manager.html'), 'por clevervi') && contains(read('manager.html'), 'https://github.com/clevervi/Bloodmonkey') && contains(read('manager.html'), '<strong>Bloo - Tu bot de servicio</strong>') && !contains(read('manager.html'), 'Tam - Tu bot') && contains(read('popup.html'), '<h1>Bloodmonkey</h1>') && contains(read('install.html'), '<h1>Bloodmonkey</h1>'), '2.40: cabecera Bloodmonkey (autor clevervi, GitHub del proyecto), mascota propia y popup/instalación sin ® de Tampermonkey');
    check(contains(mcss, '--header: #8c1224') && contains(mcss, '--header: #5e0b18') && contains(mcss, '--accent: #a3122a') && contains(read('install.css'), 'background-color: #7a0f1e') && (mcss.match(/--header-pattern: url\("data:image\/svg\+xml,/g) || []).length === 2 && !contains(mcss, 'L43 76'), '2.40: identidad visual propia (cabecera carmesí, patrón de gotas y acentos) en gestor e instalación');
    check(contains(read('core.js'), "root: 'Bloodmonkey'") && contains(read('background.js'), "root: 'Bloodmonkey'") && contains(read('background.js'), "title: 'Bloodmonkey'") && contains(read('background.js'), "Instalar userscript con Bloodmonkey") && contains(read('manager.js'), 'bloodmonkey-scripts.zip') && contains(read('background.js'), "no es un respaldo de Bloodmonkey"), '2.40: menú contextual, notificaciones, respaldos y exportación con el nombre Bloodmonkey');
    check(readme.includes('LICENSE') && readme.includes('THIRD-PARTY-NOTICES.md') && readme.includes('clevervi/Bloodmonkey') && readmeEn.includes('LICENSE') && readmeEn.includes('clevervi/Bloodmonkey') && /sin afiliaci/i.test(readme) && /not affiliated/i.test(readmeEn), '2.40: README (ES/EN) con licencia MIT, avisos de terceros, URL clevervi/Bloodmonkey y descargo de afiliación');
  }

  {
    const iconSvg = read('icons/icon.svg');
    const bannerSvg = read('docs/banner.svg');
    const mcss = read('manager.css');
    const icss = read('install.css');
    const bloodFiles = fs.readdirSync(path.join(ROOT, 'blood')).filter((f) => f.endsWith('.blood')).map((f) => read('blood/' + f)).join('\n');
    const valSrc = read('tools/validate.mjs');
    const forbidden = ['fap' + 'ello', 'tio' + 'eroge', 'stream' + 'erviewerbot', 'kirei' + 'cosplay'];
    check(fs.existsSync(path.join(ROOT, 'icons/icon.svg')) && iconSvg.includes('viewBox="0 0 128 128"') && iconSvg.includes('Bloodmonkey'), '2.41: icono vectorial propio en icons/icon.svg');
    check(fs.existsSync(path.join(ROOT, 'docs/banner.svg')) && bannerSvg.includes('Bloodmonkey') && !/ScriptDeck/i.test(bannerSvg), '2.41: docs/banner.svg actualizado a Bloodmonkey (sin restos de ScriptDeck)');
    check(fs.existsSync(path.join(ROOT, '.editorconfig')) && fs.existsSync(path.join(ROOT, '.gitattributes')), '2.41: higiene del repositorio (.editorconfig y .gitattributes)');
    check(forbidden.every((w) => !bloodFiles.toLowerCase().includes(w) && !valSrc.toLowerCase().includes(w)), '2.41: fixtures de prueba saneados con dominios RFC 2606');
    check(contains(mcss, '--ctrl-bg: #24242b') && contains(mcss, 'background: var(--ctrl-bg);') && contains(icss, 'background: var(--primary);') && contains(read('popup.css'), 'border-radius: 999px;'), '2.41: UI moderna coherente en claro y oscuro (controles dark-aware, interruptores píldora y botones primarios)');
    check(fs.existsSync(path.join(ROOT, 'tools/package.mjs')) && fs.existsSync(path.join(ROOT, 'tools/e2e-smoke.mjs')) && fs.existsSync(path.join(ROOT, '.github/workflows/release.yml')) && contains(read('.gitignore'), 'dist/'), '2.41: empaquetador ZIP, smoke test E2E, workflow de release y dist/ en .gitignore');
  }

console.log(fail ? `\n${fail} FALLOS de ${total}` : `\nTODO OK (${total} comprobaciones)`);
process.exit(fail ? 1 : 0);
