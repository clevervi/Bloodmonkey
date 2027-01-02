<p align="center"><a href="README.md">Español</a> · <strong>English</strong></p>

<div align="center">
  <img src="docs/banner.png" alt="Bloodmonkey: native userscripts with a Blood (WASM) core for Chromium browsers" width="100%">
</div>

<h1 align="center">Bloodmonkey</h1>

<p align="center"><strong>Dynamic userscript manager for Brave, Chrome and Edge (Manifest V3).<br>
Compatible with Tampermonkey 5.5.1 (independent reimplementation) with all the logic in Blood compiled to WebAssembly.</strong></p>

<p align="center">
  <a href="manifest.json"><img alt="version" src="https://img.shields.io/badge/version-2.41.0-8c1224?style=flat-square"></a>
  <a href="blood/package.blood"><img alt="Blood core" src="https://img.shields.io/badge/Blood%20WASM-3.12.1-333333?style=flat-square"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-333333?style=flat-square">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f7d32?style=flat-square"></a>
  <a href="https://github.com/clevervi/Bloodmonkey/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/clevervi/Bloodmonkey/actions/workflows/ci.yml/badge.svg?branch=main"></a>
</p>

<p align="center">
  <a href="#install-on-brave--chrome--edge">Install</a> ·
  <a href="#why-bloodmonkey">Why</a> ·
  <a href="#benchmark-summary-bloodmonkey-2410-vs-tampermonkey-551">Benchmark</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="#documentation">Documentation</a>
</p>

**Bloodmonkey** ships no bundled scripts: it is a full manager. It stores userscripts in `chrome.storage.local`, registers them on the fly with `chrome.userScripts` and runs each one in its own world (isolated `USER_SCRIPT` or page `MAIN`), with real `document-start`, without releasing a new extension version for every script.

**Bloodmonkey** is an independent reimplementation: it covers what Tampermonkey 5.5.1 does by **measuring its behaviour** (no Tampermonkey code, CSS, icons or texts copied) and improves on it where the data shows it. It is not affiliated with or endorsed by Tampermonkey.

## Demo

<p align="center"><img src="docs/capturas/demo.gif" alt="Bloodmonkey demo: manager, search, editor, settings and dark theme" width="820"></p>

*Real capture of the manager and editor (Brave 158 headless, clean profile).*

## Why Bloodmonkey

- **Measured parity, not promises.** The same 21-test API and directive suite passes on Tampermonkey 5.5.1 and on Bloodmonkey. Full matrix in [docs/TAMPERMONKEY_PARITY.md](docs/TAMPERMONKEY_PARITY.md).
- **Faster where it shows.** Same Brave, same machine, clean profiles ([docs/COMPARATIVA.md](docs/COMPARATIVA.md), Spanish):
  - `GM_xmlhttpRequest`: 50 local requests in **~0.3 s** vs **~7.3 s** on Tampermonkey 5.5.1.
  - Package size: **~2.1 MB** (50 files) vs **~5.2 MB** (85 files).
  - `@run-at document-start`: the script runs at **~30 ms** while the page is still loading; Tampermonkey starts at ~80–95 ms on a page with a slow resource and at ~105 ms on an instant page (already loaded).
  - `@grant none` runs in the page world with no wrapper; scripts using `GM_*` go to a dedicated isolated world via `configureWorld({ messaging: true })`.
- **Audited security.** One isolated world per script (`scriptdeck-<id>`), service-worker messages signed with a per-script token and a type whitelist, GM values encrypted at rest (pages cannot read or forge them), SRI on `@require`/`@resource`, `@connect` with per-domain confirmation, page filter, blacklists, restricted local-file access and factory reset blocked by managed policy. Details in [SECURITY.md](SECURITY.md) and [docs/AUDITORIA.md](docs/AUDITORIA.md) (Spanish).
- **Performance notices**: when a userscript takes longer than expected to run (`slowScriptMs`, 1 s by default), Bloodmonkey records it (max run time and count in the editor's Info tab) and shows a notification, at most once per script every 10 minutes.
- **Everything in Blood.** Header parsing, URL matching, the planner, manager filters/sorting, security, i18n and UI logic live in `blood/*.blood` → `wasm/core.wasm`. JS is only the glue Chrome requires.
- **5 languages** (Spanish, English, Brazilian Portuguese, French, German) with automatic detection and the catalogue (653 keys) in the core.
- **TypeScript and SCSS** compiled to JS/CSS inside the core, no external dependencies.

## Screenshots

| Manager (installed userscripts) | Editor |
| :---: | :---: |
| ![Manager](docs/capturas/gestor.png) | ![Editor](docs/capturas/editor.png) |
| **Popup** | **Install page** |
| ![Popup](docs/capturas/popup.png) | ![Install](docs/capturas/instalacion.png) |

*Real screenshots taken with Brave 158 in headless mode on clean profiles; demo scripts from the benchmark.*

## Install on Brave / Chrome / Edge

1. Open `brave://extensions` (or `chrome://extensions`) and enable **developer mode**.
2. Click **Load unpacked** and pick this folder (the one containing `manifest.json`).
3. In the **Bloodmonkey** card → **Details**, enable **“Allow User Scripts”** and click **Reload** on the extension.
4. Open the **Studio** from the popup or from *Extension options*. If Tampermonkey is installed, disable it so the same scripts do not run twice.

> Chromium 138+ requires the switch from step 3 to expose `chrome.userScripts`. If it is missing, the Studio and the popup detect it and explain how to turn it on.

## Benchmark summary (Bloodmonkey 2.41.0 vs Tampermonkey 5.5.1)

| Measurement (Brave 158, same machine, clean profiles) | Tampermonkey 5.5.1 | Bloodmonkey 2.41.0 |
| :--- | ---: | ---: |
| Compatibility suite (21 tests) | 21/21 | 21/21 |
| Extension package (uncompressed / gzip) | 5.21 MB / 1.70 MB | **2.11 MB / 0.64 MB** |
| `GM_xmlhttpRequest`, 50 local requests | 7.37 s | **0.27 s** |
| Page load with 200 scripts: first → last script | 0.84 s → 0.95 s | **0.05 s → 0.67 s** |
| Page load with 500 scripts: `DOMContentLoaded` / last script | 0.29 s / **0.97 s** | **0.05 s** / 2.28 s |
| Installing 500 scripts | 709 s (URL dialog, 1.4 s each) | **1.9 s** (bulk import) |
| Opening a 300 KB script in the editor | 607 ms (new tab) | **487 ms** (same tab) |
| Service worker memory with 500 scripts | 37.6 MiB used | **15.2 MiB** used |
| Wrong SRI on a `@require` | runs the script without the library | **refuses the install** |

Method, every number, side-by-side screenshots and limitations: [docs/COMPARATIVA.md](docs/COMPARATIVA.md) (Spanish).

## How it works

1. **Scripts live in `chrome.storage.local`**: source, compiled code, metadata, patterns, `@require`/`@resource`, GM values.
2. **The service worker asks the Blood core for the plan** (`OP_PLAN`) and registers every enabled script with `chrome.userScripts.register`, in batches and incrementally (each sync only registers new or changed scripts).
3. **`USER_SCRIPT` world**, one per script using `GM_*` (`worldId: "scriptdeck-<id>"` and `configureWorld({ messaging: true })` per world); **`MAIN` world** for `@grant none`/`@grant unsafeWindow`, with a fixed bridge (`bridge.js`) only when `MAIN` scripts exist.
4. **`GM_*` / `GM.*` APIs** live in `gm-core.js`; the [user guide](docs/GUIA.md) (Spanish) covers directives, languages and lifecycle.

## Documentation

| Document | Content |
| :--- | :--- |
| [docs/GUIA.md](docs/GUIA.md) | User guide: install, Studio, headers, `GM_*`/`GM.*` APIs, languages, architecture and development (Spanish) |
| [docs/COMPARATIVA.md](docs/COMPARATIVA.md) | Reproducible benchmark, results and verdict vs Tampermonkey 5.5.1 (Spanish) |
| [docs/TAMPERMONKEY_PARITY.md](docs/TAMPERMONKEY_PARITY.md) | Parity matrix, gaps and what not to copy (Spanish) |
| [docs/TIENDA.md](docs/TIENDA.md) | Chrome Web Store / Edge Add-ons publishing kit: listing texts, permissions, screenshots and checklist (Spanish) |
| [PRIVACY.md](PRIVACY.md) | Privacy policy (Spanish / English) |
| [SECURITY.md](SECURITY.md) | Security model, supported versions and how to report vulnerabilities (Spanish) |
| [docs/AUDITORIA.md](docs/AUDITORIA.md) | Security audit (2.39.0): findings, fixes, tests and residual risks (Spanish) |
| [LICENSE](LICENSE) | MIT license of the project |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | Third-party licenses (CodeMirror 5.65.16 and Acorn, MIT) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Environment, project rules, tests and commit style (Spanish) |
| [CHANGELOG.md](CHANGELOG.md) | Release history (Spanish) |
| [docs/MANAGED_POLICY.md](docs/MANAGED_POLICY.md) | Managed deployment (`chrome.storage.managed`) (Spanish) |

## Tests

```powershell
# WASM core + repository checks (no clang needed)
node tools\validate.mjs                  # 516 checks

# Real E2E smoke test on headless Brave/Chromium
node tools\e2e-smoke.mjs

# Build clean extension ZIP + SHA256SUMS.txt in dist/
node tools\package.mjs

# Blood package
cd blood
blood check .
blood test --engine vm                   # 68 tests
```

Continuous integration is configured in [.github/workflows/ci.yml](.github/workflows/ci.yml) (`validate.mjs`, ZIP packaging, Chromium E2E smoke test and `blood check` / `blood test`), and automated tagged releases (`v*`) in [.github/workflows/release.yml](.github/workflows/release.yml).

## License

MIT © 2026-2027 clevervi. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Layout and notes

- `blood/`, `wasm/core.wasm`, `core.js`: core and glue. `background.js`: service worker. `gm-core.js`, `transport-*.js`, `bridge.js`: GM APIs and transport. `manager.*`, `popup.*`, `install.*`: UI. `tools/`: CLI, validator and MCP server.
- Own code under the MIT license ([LICENSE](LICENSE)). CodeMirror 5.65.16 (MIT) and Acorn (MIT) are vendored in `vendor/`; see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **Bloodmonkey** is an independent project, not affiliated with Tampermonkey. Tampermonkey® is a trademark of its author and is mentioned only as a compatibility reference; the repository ships no Tampermonkey code, CSS, icons or texts (Tampermonkey screenshots in the comparison are included for comparison only).
- Public repository; it contains no credentials or local paths. Publication notes: [docs/PUBLICAR.md](docs/PUBLICAR.md) (Spanish).