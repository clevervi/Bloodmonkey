#!/usr/bin/env node
// Validación local de ScriptDeck: manifest, catálogo, meta/, main/, núcleo Blood
// (wasm/core.wasm) y transpiladores. Uso: node tools/validate.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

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

// ---------------------------------------------------------------------------
// manifest.json
// ---------------------------------------------------------------------------
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
check(manifest.manifest_version === 3, 'manifest v3');
check(manifest.permissions.includes('scripting') && manifest.permissions.includes('storage'), 'permissions scripting/storage');
check(manifest.permissions.includes('userScripts'), 'permiso userScripts');
check(Number(manifest.minimum_chrome_version) >= 120, 'minimum_chrome_version >= 120');
check(manifest.host_permissions.includes('<all_urls>'), 'host_permissions <all_urls>');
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
check(fs.existsSync(path.join(ROOT, manifest.background.service_worker)), 'service worker existe');
check(fs.existsSync(path.join(ROOT, manifest.action.default_popup)), 'popup existe');

// ---------------------------------------------------------------------------
// Núcleo Blood (WASM)
// ---------------------------------------------------------------------------
const wasmPath = path.join(ROOT, 'wasm', 'core.wasm');
check(fs.existsSync(wasmPath), 'wasm/core.wasm existe');
const wasmBytes = fs.readFileSync(wasmPath);
check(wasmBytes.subarray(0, 4).toString('hex') === '0061736d', 'wasm/core.wasm tiene cabecera WebAssembly');
check(core.load(wasmBytes), 'core.js carga wasm/core.wasm en Node');
check(core.available(), 'núcleo Blood disponible');
check(core.version() === '2.0.0', 'versión del núcleo = 2.0.0 (' + core.version() + ')');
const langs = core.languages();
const langIds = langs.map((l) => l.id);
for (const id of ['javascript', 'typescript', 'css', 'scss', 'html', 'json', 'userscript']) {
  check(langIds.includes(id), 'lenguaje registrado: ' + id);
}
check(langs.filter((l) => l.transpile).map((l) => l.id).sort().join(',') === 'scss,typescript', 'lenguajes con transpilador: typescript, scss');

// ---------------------------------------------------------------------------
// Catálogo y artefactos
// ---------------------------------------------------------------------------
const ctx = {};
ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'catalog.js'), 'utf8'), ctx);
const catalog = ctx.SCRIPTDECK_CATALOG;
check(Array.isArray(catalog) && catalog.length === 5, 'catálogo con 5 scripts');
for (const s of catalog) {
  check(fs.existsSync(path.join(ROOT, s.file)), 'script existe ' + s.file);
  check(fs.existsSync(path.join(ROOT, s.meta)), 'meta existe ' + s.meta);
  check(typeof s.mainMeta === 'string' && s.mainMeta.startsWith('main/'), 'mainMeta en main/ para ' + s.id);
  check(fs.existsSync(path.join(ROOT, s.mainMeta)), 'mainMeta existe ' + s.mainMeta);
  if (fs.existsSync(path.join(ROOT, s.meta)) && fs.existsSync(path.join(ROOT, s.mainMeta))) {
    const loadMeta = (p) => {
      const sb = {};
      sb.globalThis = sb;
      vm.runInNewContext(fs.readFileSync(path.join(ROOT, p), 'utf8'), sb);
      return sb.__SCRIPTDECK_META__;
    };
    const mm = loadMeta(s.meta);
    const mn = loadMeta(s.mainMeta);
    check(!!mm && mm.id === s.id && mm.version === s.version, 'meta/ coherente con catálogo ' + s.id);
    check(!!mn && JSON.stringify(mn) === JSON.stringify(mm), 'main/ es copia idéntica de meta/ ' + s.id);
    check(JSON.stringify(mm.matches) === JSON.stringify(s.matches), 'matches de meta = catálogo ' + s.id);
    check(mm.rawHeader.includes('==UserScript==') && mm.rawHeader.includes('==/UserScript=='), 'rawHeader completo ' + s.id);
  }
  const header = core.parseMeta(s.rawHeader);
  check(header && header.ok === true && header.name === s.name, 'Blood parseMeta acepta el header de ' + s.id);
}
check(new Set(catalog.map((s) => s.mainMeta)).size === catalog.length, 'cada script tiene su propia ruta main/ (sin colisión MAIN/ISOLATED)');

// ---------------------------------------------------------------------------
// Planificador (Blood) → registros de chrome.scripting
// ---------------------------------------------------------------------------
const allEnabled = {};
for (const s of catalog) allEnabled[s.id] = true;
const plan = core.plan(catalog, allEnabled);
check(Array.isArray(plan) && plan.length === 9, 'plan con los 5 scripts activos = 9 registros (' + (plan && plan.length) + ')');
if (Array.isArray(plan)) {
  const ids = plan.map((r) => r.id);
  check(new Set(ids).size === ids.length, 'ids de registro únicos: ' + ids.join(', '));
  const missing = [];
  for (const r of plan) for (const f of r.js) if (!fs.existsSync(path.join(ROOT, f))) missing.push(r.id + ': ' + f);
  check(missing.length === 0, 'todos los ficheros del plan existen' + (missing.length ? ' → ' + missing.join('; ') : ''));
  const mains = plan.filter((r) => r.world === 'MAIN');
  const isos = plan.filter((r) => r.world === 'ISOLATED');
  check(mains.length === 4 && mains.every((r) => r.id.endsWith('-main') && r.js[0].startsWith('main/') && r.js[1] === 'shim-main.js' && r.js.length === 3), '4 registros MAIN con [main/<id>.meta.js, shim-main.js, script]');
  check(isos.length === 5 && isos.every((r) => r.js[0].startsWith('meta/') && ['bridge.js', 'shim.js'].includes(r.js[1])), '5 registros ISOLATED con [meta/<id>.meta.js, bridge/shim, ...]');
  check(plan.every((r) => r.runAt === 'document_start' && r.persistAcrossSessions === true && r.allFrames === false), 'todos document_start, persistentes y sin allFrames');
  check(isos.some((r) => r.id === 'sd-streamline' && r.js[1] === 'shim.js' && r.js[2] === 'scripts/streamline.user.js'), 'Streamline va en ISOLATED con shim.js');
  check(!ids.includes('sd-streamline-main'), 'Streamline no tiene registro MAIN');
  for (const s of catalog) {
    if (s.world === 'MAIN') {
      const bridge = plan.find((r) => r.id === 'sd-' + s.id);
      const main = plan.find((r) => r.id === 'sd-' + s.id + '-main');
      check(bridge && bridge.js[0] === s.meta && main && main.js[0] === s.mainMeta && bridge.js[0] !== main.js[0], 'meta distinto en MAIN/ISOLATED para ' + s.id);
    }
  }
}
const noneEnabled = {};
for (const s of catalog) noneEnabled[s.id] = false;
check(JSON.stringify(core.plan(catalog, noneEnabled)) === '[]', 'plan con todo desactivado = []');
check(core.plan(catalog, { ...allEnabled, fapello: false }).length === 7, 'desactivar fapello deja 7 registros');
check(core.plan('no es un catálogo') === null, 'plan tolera catálogo inválido sin romper');

// ---------------------------------------------------------------------------
// Matching (Blood)
// ---------------------------------------------------------------------------
const matchCases = {
  kirei: {
    yes: ['https://kireicosplay.com/', 'https://www.kireicosplay.com/photoset/x', 'https://terabox.com/s/abc', 'https://www.1024terabox.com/s/x', 'http://nephobox.com/x'],
    no: ['https://notkireicosplay.com/', 'https://kireicosplay.com.evil.com/', 'https://example.com/', 'ftp://kireicosplay.com/x']
  },
  streamline: {
    yes: ['https://www.twitch.tv/directory', 'https://twitch.tv/foo', 'https://m.twitch.tv/bar'],
    no: ['http://www.twitch.tv/', 'https://www.twitch.tv.evil.com/', 'https://example.com/']
  },
  fapello: {
    yes: ['https://fapello.com/x', 'https://www.fapello.com/model/1', 'http://cdn.fapello.com/a.jpg'],
    no: ['https://fapello.com.evil.com/', 'https://example.com/', 'http://notfapello.com/x']
  },
  tioeroge: {
    yes: ['https://tioeroge.com/', 'https://www.tioeroge.com/x'],
    no: ['http://tioeroge.com/', 'https://example.com/', 'https://tioeroge.com.evil.com/']
  },
  streamerviewerbot: {
    yes: ['https://streamerviewerbot.com/free-test', 'http://www.streamerviewerbot.com/free-trial'],
    no: ['https://streamerviewerbot.com/pricing', 'https://example.com/free-x']
  }
};
for (const s of catalog) {
  const t = matchCases[s.id];
  for (const url of t.yes) check(s.matches.some((p) => core.match(p, url)), `match ${s.id} acepta ${url}`);
  for (const url of t.no) check(!s.matches.some((p) => core.match(p, url)), `match ${s.id} rechaza ${url}`);
}

// ---------------------------------------------------------------------------
// Transpiladores (Blood)
// ---------------------------------------------------------------------------
function contains(hay, needle) { return typeof hay === 'string' && hay.includes(needle); }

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

console.log(fail ? `\n${fail} FALLOS de ${total}` : `\nTODO OK (${total} comprobaciones)`);
process.exit(fail ? 1 : 0);
