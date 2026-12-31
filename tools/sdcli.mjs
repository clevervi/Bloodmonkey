#!/usr/bin/env node
// Bloodmonkey CLI — usa el mismo núcleo Blood (wasm/core.wasm) que la extensión.
//
// Uso:
//   node tools/sdcli.mjs version
//   node tools/sdcli.mjs languages
//   node tools/sdcli.mjs meta <archivo.user.js>
//   node tools/sdcli.mjs pattern <patron>          (valida un @match para Chrome)
//   node tools/sdcli.mjs plan <scripts.json> [--enabled id1,id2]
//   node tools/sdcli.mjs match <patron> <url>
//   node tools/sdcli.mjs ts <archivo.ts>
//   node tools/sdcli.mjs scss <archivo.scss>
//   node tools/sdcli.mjs compile <lenguaje> <archivo>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const core = require(path.join(root, 'core.js'));

const wasmPath = path.join(root, 'wasm', 'core.wasm');
if (!fs.existsSync(wasmPath)) {
  console.error('No existe wasm/core.wasm. Compila primero el paquete Blood (ver README).');
  process.exit(1);
}
if (!core.load(fs.readFileSync(wasmPath))) process.exit(1);

const args = process.argv.slice(2);
const cmd = args[0] || 'version';

function readFileArg(i) {
  const p = args[i];
  if (!p) {
    console.error('Falta la ruta del archivo');
    process.exit(2);
  }
  return fs.readFileSync(p, 'utf8');
}

function out(value) {
  if (typeof value === 'string') process.stdout.write(value.endsWith('\n') ? value : value + '\n');
  else process.stdout.write(JSON.stringify(value, null, 2) + '\n');
}

if (cmd === 'version') {
  out(core.version());
} else if (cmd === 'languages') {
  out(core.languages());
} else if (cmd === 'meta' || cmd === 'validate') {
  const m = core.parseMeta(readFileArg(1));
  if (!m) process.exit(1);
  out(m);
  process.exit(m.ok ? 0 : 1);
} else if (cmd === 'pattern') {
  out(core.validPattern(args[1] || '') ? '1' : '0');
} else if (cmd === 'plan') {
  // scripts.json: array de objetos { id, world, runAt, matches, excludeMatches, noframes, allFrames, enabled }
  const list = JSON.parse(readFileArg(1));
  let enabledIds = null;
  const flag = args.indexOf('--enabled');
  if (flag !== -1 && args[flag + 1]) {
    enabledIds = new Set(args[flag + 1].split(',').map((s) => s.trim()).filter(Boolean));
  }
  const enabledMap = {};
  if (enabledIds) for (const s of list) enabledMap[s.id] = enabledIds.has(s.id);
  const plan = core.plan(list, enabledIds ? enabledMap : null);
  if (!plan) process.exit(1);
  out(plan);
} else if (cmd === 'match') {
  out(core.match(args[1] || '', args[2] || '') ? '1' : '0');
} else if (cmd === 'ts') {
  const js = core.transpileTS(readFileArg(1));
  if (js === null) process.exit(1);
  out(js);
} else if (cmd === 'scss') {
  const css = core.transpileSCSS(readFileArg(1));
  if (css === null) process.exit(1);
  out(css);
} else if (cmd === 'compile') {
  const res = core.compile(args[1] || '', readFileArg(2));
  if (!res.ok) {
    console.error(res.error);
    process.exit(1);
  }
  out(res.output);
} else {
  console.error('Comando desconocido: ' + cmd);
  process.exit(2);
}
