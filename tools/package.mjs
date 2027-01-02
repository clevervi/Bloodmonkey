#!/usr/bin/env node
// Bloodmonkey — empaquetador ZIP determinista sin dependencias externas.
// Incluye solo los archivos necesarios para ejecutar la extensión en Chromium
// más LICENSE y THIRD-PARTY-NOTICES.md. Excluye docs/, blood/, tools/, .github/, etc.
//
// Uso:
//   node tools/package.mjs
//   node tools/package.mjs --out dist
//   node tools/package.mjs --verify
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const verifyOnly = args.includes('--verify');
const outIdx = args.indexOf('--out');
const outDir = path.resolve(ROOT, outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : 'dist');

const ROOT_FILES = [
  'manifest.json',
  'managed_schema.json',
  'background.js',
  'bridge.js',
  'core.js',
  'gm-core.js',
  'transport-main.js',
  'transport-user.js',
  'manager.html',
  'manager.css',
  'manager.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'install.html',
  'install.css',
  'install.js',
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
];

const INCLUDE_FILES = [
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png',
  'wasm/core.wasm',
];

const INCLUDE_DIRS = ['vendor'];

const FORBIDDEN_PREFIXES = ['docs/', 'blood/', 'tools/', 'examples/', '.github/', '.git/', 'dist/'];

function walkDir(absDir, relPrefix, out) {
  const entries = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const abs = path.join(absDir, ent.name);
    const rel = `${relPrefix}/${ent.name}`;
    if (ent.isDirectory()) {
      walkDir(abs, rel, out);
    } else if (ent.isFile()) {
      out.push(rel);
    }
  }
}

// CRC-32 (IEEE 802.3)
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// Fecha fija DOS (1980-01-01 00:00:00) para salidas deterministas
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.zipPath, 'utf8');
    const data = entry.data;
    const crc = crc32(data);
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const compData = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(DOS_TIME, 10);
    lfh.writeUInt16LE(DOS_DATE, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compData.length, 18);
    lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra len

    localParts.push(lfh, nameBuf, compData);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4); // version made by
    cdh.writeUInt16LE(20, 6); // version needed
    cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(DOS_TIME, 12);
    cdh.writeUInt16LE(DOS_DATE, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compData.length, 20);
    cdh.writeUInt32LE(data.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk number
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE(0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42);

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compData.length;
  }

  const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function main() {
  const manifestPath = path.join(ROOT, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const version = manifest.version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Versión inválida en manifest.json: ${version}`);
  }

  const fileSet = new Set([...ROOT_FILES, ...INCLUDE_FILES]);
  for (const dir of INCLUDE_DIRS) {
    const absDir = path.join(ROOT, dir);
    if (!fs.existsSync(absDir)) throw new Error(`Falta carpeta requerida: ${dir}`);
    const found = [];
    walkDir(absDir, dir, found);
    for (const f of found) fileSet.add(f);
  }

  const sortedPaths = [...fileSet].sort((a, b) => a.localeCompare(b));

  // Validar que todo lo referenciado en manifest.json está incluido
  const manifestRefs = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    manifest.options_ui?.page,
    manifest.storage?.managed_schema,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
  ].filter(Boolean);

  for (const ref of manifestRefs) {
    if (!fileSet.has(ref)) {
      throw new Error(`El archivo referenciado en manifest.json no está en el paquete: ${ref}`);
    }
  }

  const entries = [];
  let rawBytes = 0;
  for (const rel of sortedPaths) {
    if (rel.includes('\\') || FORBIDDEN_PREFIXES.some((p) => rel.startsWith(p))) {
      throw new Error(`Ruta prohibida en el paquete: ${rel}`);
    }
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      throw new Error(`Falta archivo requerido para empaquetar: ${rel}`);
    }
    const data = fs.readFileSync(abs);
    rawBytes += data.length;
    entries.push({ zipPath: rel, data });
  }

  const zipBuf = buildZip(entries);
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const zipName = `bloodmonkey-v${version}.zip`;

  if (verifyOnly) {
    console.log(`OK verify: ${zipName} (${entries.length} archivos, ${rawBytes} B sin comprimir, ${zipBuf.length} B zip, sha256=${sha256})`);
    return;
  }

  fs.mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, zipName);
  const sumsPath = path.join(outDir, 'SHA256SUMS.txt');
  fs.writeFileSync(zipPath, zipBuf);
  fs.writeFileSync(sumsPath, `${sha256}  ${zipName}\n`, 'utf8');

  console.log(`Empaquetado: ${path.relative(ROOT, zipPath)}`);
  console.log(`  Archivos : ${entries.length}`);
  console.log(`  Bruto    : ${(rawBytes / 1024 / 1024).toFixed(2)} MiB (${rawBytes} B)`);
  console.log(`  ZIP      : ${(zipBuf.length / 1024 / 1024).toFixed(2)} MiB (${zipBuf.length} B)`);
  console.log(`  SHA-256  : ${sha256}`);
  console.log(`  Sumas    : ${path.relative(ROOT, sumsPath)}`);
}

main();
