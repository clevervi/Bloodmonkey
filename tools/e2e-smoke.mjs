#!/usr/bin/env node
// Bloodmonkey — smoke test E2E real sobre Chromium/Brave headless vía CDP.
// Sin dependencias npm (usa fetch y WebSocket nativos de Node 22+).
//
// Uso:
//   node tools/e2e-smoke.mjs
//   node tools/e2e-smoke.mjs --browser "C:\ruta\a\brave.exe"
//   CHROME_BIN=/usr/bin/chromium node tools/e2e-smoke.mjs
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

let fail = 0;
let total = 0;
function check(cond, label, detail) {
  total++;
  if (!cond) {
    fail++;
    console.log('FAIL:', label, detail ? `— ${detail}` : '');
  } else {
    console.log('ok  :', label);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getArg(flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : '';
}

function findBrowser() {
  const explicit = getArg('--browser') || process.env.CHROME_BIN || '';
  if (explicit && fs.existsSync(explicit)) return explicit;

  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
        'C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : [
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
          '/usr/bin/google-chrome',
          '/usr/bin/brave-browser',
        ];

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function getJson(url, method = 'GET') {
  const res = await fetch(url, { method });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res.json();
}

async function waitForCdp(port, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      return await getJson(`http://127.0.0.1:${port}/json/list`);
    } catch (_) {
      await sleep(250);
    }
  }
  throw new Error('CDP no respondió a tiempo');
}

function connectWs(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const errors = [];

    ws.addEventListener('open', () => {
      resolve({
        errors,
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          try { ws.close(); } catch (_) {}
        },
      });
    });

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.method === 'Runtime.exceptionThrown') {
        const desc = msg.params?.exceptionDetails?.exception?.description
          || msg.params?.exceptionDetails?.text
          || 'Uncaught exception';
        errors.push(desc);
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.rej(new Error(JSON.stringify(msg.error)));
        else p.res(msg.result);
      }
    });

    ws.addEventListener('error', reject);
  });
}

async function evalIn(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'Eval error');
  }
  return r.result ? r.result.value : undefined;
}

async function waitForExtPage(cdp, extId, timeoutMs = 15000) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const state = await evalIn(cdp, `({
        href: location.href,
        ready: document.readyState,
        hasRuntime: typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.sendMessage)
      })`);
      last = state;
      if (state && state.href.startsWith(`chrome-extension://${extId}/`) && state.ready === 'complete' && state.hasRuntime) {
        return;
      }
    } catch (e) {
      last = String(e.message || e);
    }
    await sleep(200);
  }
  throw new Error(`La página de la extensión no inicializó chrome.runtime (último estado: ${JSON.stringify(last)})`);
}

const SMOKE_SCRIPT = `// ==UserScript==
// @name         Smoke Test Demo
// @namespace    https://smoke.example.com/demo
// @version      1.0.0
// @description  Userscript temporal para el smoke test E2E de Bloodmonkey.
// @author       Bloodmonkey CI
// @match        https://example.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  GM_setValue('smoke_ok', true);
})();
`;

function parseRgb(str) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(str || '');
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function luminance(rgb) {
  if (!rgb) return 255;
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

async function main() {
  const browserBin = findBrowser();
  if (!browserBin) {
    console.error('No se encontró Brave/Chromium/Chrome. Define CHROME_BIN o usa --browser <ruta>.');
    process.exit(1);
  }
  console.log('Navegador:', browserBin);

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    res.end(SMOKE_SCRIPT);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const demoUrl = `http://127.0.0.1:${server.address().port}/smoke-demo.user.js`;

  const port = await getFreePort();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-e2e-'));
  const browserArgs = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-component-extensions-with-background-pages',
    '--disable-dev-shm-usage',
    ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    `--disable-extensions-except=${ROOT}`,
    `--load-extension=${ROOT}`,
    '--window-size=1280,800',
    'about:blank',
  ];

  const proc = spawn(browserBin, browserArgs, { stdio: 'ignore' });
  let cdp = null;
  let savedId = null;

  try {
    await waitForCdp(port);

    let extId = null;
    let lastTargets = [];
    for (let i = 0; i < 60; i++) {
      const targets = await getJson(`http://127.0.0.1:${port}/json/list`);
      lastTargets = targets.map((t) => `${t.type}:${t.url}`);
      for (const t of targets) {
        const m = /^chrome-extension:\/\/([a-p]{32})\/background\.js$/.exec(t.url || '');
        if (m) { extId = m[1]; break; }
      }
      if (extId) break;
      await sleep(250);
    }
    check(Boolean(extId), 'extensión cargada en navegador headless', extId || `targets=${JSON.stringify(lastTargets)}`);
    if (!extId) return;

    const target = await getJson(`http://127.0.0.1:${port}/json/new?chrome-extension://${extId}/manager.html`, 'PUT');
    cdp = await connectWs(target.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await waitForExtPage(cdp, extId);
    await sleep(400);

    // 1. Estado inicial del gestor y núcleo Blood WASM
    const mgrInfo = await evalIn(cdp, `(async () => {
      const state = await chrome.runtime.sendMessage({ type: 'SD_GET_STATE' });
      return {
        title: document.title,
        version: chrome.runtime.getManifest().version,
        ok: !!(state && state.ok),
        coreAvailable: !!(state && state.core && state.core.available),
        coreVersion: state && state.core ? state.core.version : ''
      };
    })()`);
    check(mgrInfo.title === 'Bloodmonkey', 'manager.html: título es Bloodmonkey', mgrInfo.title);
    check(mgrInfo.version === MANIFEST.version, `manager.html: versión coincide (${MANIFEST.version})`, mgrInfo.version);
    check(mgrInfo.ok && mgrInfo.coreAvailable, 'service worker: SD_GET_STATE ok y núcleo Blood WASM activo', JSON.stringify(mgrInfo));

    // 2. Guardar un userscript de prueba y comprobar que se renderiza
    const saveRes = await evalIn(cdp, `(async () => {
      const r = await chrome.runtime.sendMessage({
        type: 'SD_SAVE_SCRIPT',
        payload: { source: ${JSON.stringify(SMOKE_SCRIPT)}, language: 'userscript' }
      });
      return r && r.ok ? { ok: true, id: r.script && r.script.id } : { ok: false, error: r && r.error };
    })()`);
    savedId = saveRes.id || null;
    check(saveRes.ok && Boolean(savedId), 'SD_SAVE_SCRIPT: guarda script de prueba', JSON.stringify(saveRes));

    await cdp.send('Page.navigate', { url: `chrome-extension://${extId}/manager.html` });
    await waitForExtPage(cdp, extId);
    await sleep(500);

    const rowCount = await evalIn(cdp, `document.querySelectorAll('#scriptList .script-item').length`);
    check(rowCount === 1, 'manager.html: lista renderiza el script guardado', `filas=${rowCount}`);

    // 3. Verificar tema oscuro (fondo y controles de formulario oscuros)
    const darkColors = await evalIn(cdp, `(() => {
      document.documentElement.setAttribute('data-theme', 'dark');
      const nav = document.getElementById('navSettings');
      if (nav) nav.click();
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const sel = document.getElementById('prefTheme');
      const selBg = sel ? getComputedStyle(sel).backgroundColor : '';
      return { bodyBg, selBg };
    })()`);
    check(luminance(parseRgb(darkColors.bodyBg)) < 45, 'manager.html oscuro: fondo de body es oscuro', darkColors.bodyBg);
    check(luminance(parseRgb(darkColors.selBg)) < 80, 'manager.html oscuro: controles de formulario son oscuros', darkColors.selBg);

    const mgrErrors = cdp.errors.splice(0);
    check(mgrErrors.length === 0, 'manager.html: cero excepciones JS no capturadas', mgrErrors.join(' | '));

    // 4. Popup sin overflow horizontal y listando el script
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 388, height: 580, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `chrome-extension://${extId}/popup.html` });
    await waitForExtPage(cdp, extId);
    await sleep(500);
    const popInfo = await evalIn(cdp, `({
      items: document.querySelectorAll('#list .script').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth
    })`);
    check(popInfo.items === 1, 'popup.html: lista el script guardado', `items=${popInfo.items}`);
    check(!popInfo.overflow, 'popup.html: sin scroll horizontal', `${popInfo.sw} > ${popInfo.cw}`);
    const popErrors = cdp.errors.splice(0);
    check(popErrors.length === 0, 'popup.html: cero excepciones JS no capturadas', popErrors.join(' | '));

    // 5. Página de instalación con URL local
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 780, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `chrome-extension://${extId}/install.html?url=${encodeURIComponent(demoUrl)}` });
    await waitForExtPage(cdp, extId);
    await sleep(700);
    const instInfo = await evalIn(cdp, `({
      name: (document.getElementById('name') || {}).textContent || '',
      chips: document.querySelectorAll('#chips .chip').length,
      srcLen: ((document.getElementById('source') || {}).textContent || '').length
    })`);
    check(instInfo.name.includes('Smoke Test Demo'), 'install.html: muestra el nombre del script', instInfo.name);
    check(instInfo.chips >= 2 && instInfo.srcLen > 100, 'install.html: muestra chips y código fuente', JSON.stringify(instInfo));
    const instErrors = cdp.errors.splice(0);
    check(instErrors.length === 0, 'install.html: cero excepciones JS no capturadas', instErrors.join(' | '));

    // 6. Borrado permanente del script de prueba
    if (savedId) {
      const delRes = await evalIn(cdp, `(async () => {
        return await chrome.runtime.sendMessage({ type: 'SD_DELETE_SCRIPT', id: ${JSON.stringify(savedId)}, permanent: true });
      })()`);
      check(Boolean(delRes && delRes.ok), 'SD_DELETE_SCRIPT: borrado permanente del script de prueba', JSON.stringify(delRes));
    }
  } finally {
    if (cdp) cdp.close();
    proc.kill();
    server.close();
    await sleep(300);
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (_) {}
  }

  console.log(fail ? `\n${fail} FALLOS de ${total}` : `\nE2E SMOKE OK (${total} comprobaciones)`);
  process.exit(fail ? 1 : 0);
}

main().catch((err) => {
  console.error('Error fatal en E2E smoke:', err);
  process.exit(1);
});
