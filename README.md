<p align="center"><strong>Español</strong> · <a href="README.en.md">English</a></p>

<div align="center">
  <img src="docs/banner.png" alt="Bloodmonkey: userscripts nativos con núcleo Blood (WASM) para navegadores Chromium" width="100%">
</div>

<h1 align="center">Bloodmonkey</h1>

<p align="center"><strong>Gestor dinámico de userscripts para Brave, Chrome y Edge (Manifest V3).<br>
Compatible con Tampermonkey 5.5.1 (reimplementación independiente) con toda la lógica en Blood compilado a WebAssembly.</strong></p>

<p align="center">
  <a href="manifest.json"><img alt="versión" src="https://img.shields.io/badge/versi%C3%B3n-2.41.0-8c1224?style=flat-square"></a>
  <a href="blood/package.blood"><img alt="núcleo Blood" src="https://img.shields.io/badge/Blood%20WASM-3.12.1-333333?style=flat-square"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-333333?style=flat-square">
  <a href="LICENSE"><img alt="licencia MIT" src="https://img.shields.io/badge/licencia-MIT-2f7d32?style=flat-square"></a>
  <a href="https://github.com/clevervi/Bloodmonkey/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/clevervi/Bloodmonkey/actions/workflows/ci.yml/badge.svg?branch=main"></a>
</p>

<p align="center">
  <a href="#instalación-en-brave--chrome--edge">Instalación</a> ·
  <a href="#por-qué-bloodmonkey">Por qué</a> ·
  <a href="#resumen-de-la-comparativa-bloodmonkey-2410-vs-tampermonkey-551">Comparativa</a> ·
  <a href="SECURITY.md">Seguridad</a> ·
  <a href="#documentación">Documentación</a>
</p>

**Bloodmonkey** no trae scripts de fábrica: es un gestor completo. Guarda los userscripts en `chrome.storage.local`, los registra en caliente con `chrome.userScripts` y ejecuta cada uno en su mundo (aislado `USER_SCRIPT` o página `MAIN`), con `document-start` real, sin publicar una versión nueva de la extensión por cada script.

**Bloodmonkey** es una reimplementación independiente: cubre lo que hace Tampermonkey 5.5.1 **midiendo su comportamiento** (sin copiar su código, CSS, iconos ni textos) y, donde los datos lo demuestran, lo mejora. No está afiliada ni patrocinada por Tampermonkey.

## Demo

<p align="center"><img src="docs/capturas/demo.gif" alt="Demo de Bloodmonkey: gestor, búsqueda, editor, configuración y tema oscuro" width="820"></p>

*Grabación real del gestor y el editor (Brave 158 headless, perfil limpio).*

## Por qué Bloodmonkey

- **Paridad medida, no prometida.** La misma suite de 21 pruebas de APIs y directivas pasa en Tampermonkey 5.5.1 y en Bloodmonkey. Matriz completa en [docs/TAMPERMONKEY_PARITY.md](docs/TAMPERMONKEY_PARITY.md).
- **Más rápido donde se nota.** En el mismo Brave, misma máquina y perfiles limpios ([docs/COMPARATIVA.md](docs/COMPARATIVA.md)):
  - `GM_xmlhttpRequest`: 50 peticiones locales en **~0,3 s** frente a **~7,3 s** de Tampermonkey 5.5.1.
  - Paquete: **~2,1 MB** (50 archivos) frente a **~5,2 MB** (85 archivos).
  - `@run-at document-start`: el script corre a **~30 ms** con la página aún cargando; Tampermonkey arranca a ~80–95 ms en una página con un recurso lento y a ~105 ms en una página instantánea (ya cargada).
  - `@grant none` se ejecuta en el mundo de la página sin envoltorios; los scripts con `GM_*` van a un mundo aislado propio con `configureWorld({ messaging: true })`.
- **Seguridad auditada.** Un mundo aislado por script (`scriptdeck-<id>`), mensajes del service worker firmados con un token por script y lista blanca de tipos, valores GM cifrados en reposo (la página no puede leerlos ni falsificarlos), SRI en `@require`/`@resource`, `@connect` con confirmación por dominio, filtro de páginas, listas negras, acceso a archivos locales restringido y «reset de fábrica» bloqueado por política gestionada. Detalles en [SECURITY.md](SECURITY.md) y [docs/AUDITORIA.md](docs/AUDITORIA.md).
- **Avisos de rendimiento**: si un userscript tarda más de lo normal (`slowScriptMs`, 1 s por defecto) en ejecutarse, queda anotado (tiempo máximo y nº de veces en la pestaña Info del editor) y avisa con una notificación, como máximo una vez por script cada 10 minutos.
- **Todo en Blood.** Parseo de cabeceras, matching de URLs, planificador, filtros y orden del gestor, seguridad, i18n y lógica de UI viven en `blood/*.blood` → `wasm/core.wasm`. El JS es solo la glue que necesita Chrome.
- **5 idiomas** (español, English, português do Brasil, français, Deutsch) con detección automática y el catálogo (653 claves) en el núcleo.
- **TypeScript y SCSS** compilados a JS/CSS en el propio núcleo, sin dependencias externas.

## Capturas

| Gestor (userscripts instalados) | Editor |
| :---: | :---: |
| ![Gestor](docs/capturas/gestor.png) | ![Editor](docs/capturas/editor.png) |
| **Popup** | **Instalación** |
| ![Popup](docs/capturas/popup.png) | ![Instalación](docs/capturas/instalacion.png) |

*Capturas reales tomadas con Brave 158 en modo headless sobre perfiles limpios; scripts de demostración incluidos en el banco de pruebas.*

## Instalación en Brave / Chrome / Edge

1. Abre `brave://extensions` (o `chrome://extensions`) y activa el **modo de desarrollador**.
2. Pulsa **Cargar descomprimida** y elige esta carpeta (la que contiene `manifest.json`).
3. En la tarjeta de **Bloodmonkey** → **Detalles**, activa **«Permitir secuencias de comandos del usuario»** y pulsa **Recargar** en la extensión.
4. Abre el **Studio** desde el popup o desde *Opciones de extensión*. Si tenías Tampermonkey, desactívalo para no ejecutar dos veces los mismos scripts.

> Chromium 138+ exige el interruptor del paso 3 para exponer `chrome.userScripts`. Si falta, el Studio y el popup lo detectan y explican cómo activarlo.

## Resumen de la comparativa (Bloodmonkey 2.41.0 vs Tampermonkey 5.5.1)

| Dato medido (Brave 158, misma máquina, perfiles limpios) | Tampermonkey 5.5.1 | Bloodmonkey 2.41.0 |
| :--- | ---: | ---: |
| Suite de compatibilidad (21 pruebas) | 21/21 | 21/21 |
| Paquete de la extensión (sin comprimir / gzip) | 5,21 MB / 1,70 MB | **2,11 MB / 0,64 MB** |
| `GM_xmlhttpRequest`, 50 peticiones locales | 7,37 s | **0,27 s** |
| Carga con 200 scripts: 1.er script → último | 0,84 s → 0,95 s | **0,05 s → 0,67 s** |
| Carga con 500 scripts: `DOMContentLoaded` / último script | 0,29 s / **0,97 s** | **0,05 s** / 2,28 s |
| Alta de 500 scripts | 709 s (diálogo por URL, 1,4 s c/u) | **1,9 s** (importación en lote) |
| Abrir un script de 300 KB en el editor | 607 ms (pestaña nueva) | **487 ms** (misma pestaña) |
| Memoria del service worker con 500 scripts | 37,6 MiB usados | **15,2 MiB** usados |
| `@require` con SRI incorrecto | ejecuta el script sin la librería | **rechaza la instalación** |

Metodología, todas las cifras, capturas lado a lado y limitaciones: [docs/COMPARATIVA.md](docs/COMPARATIVA.md).

## Cómo funciona

1. **Los scripts viven en `chrome.storage.local`**: fuente, código compilado, metadatos, patrones, `@require`/`@resource`, valores GM.
2. **El service worker pide el plan al núcleo Blood** (`OP_PLAN`) y registra cada script habilitado con `chrome.userScripts.register`, por lotes y de forma incremental (para cada sincronización solo se registran los scripts nuevos o cambiados).
3. **Mundo `USER_SCRIPT`** propio para cada script con `GM_*` (`worldId: "scriptdeck-<id>"` y `configureWorld({ messaging: true })` por mundo); **mundo `MAIN`** para `@grant none`/`@grant unsafeWindow`, con un puente fijo (`bridge.js`) solo si hay scripts en `MAIN`.
4. **Las APIs `GM_*` / `GM.*`** viven en `gm-core.js`; [guía de uso y referencia](docs/GUIA.md) con directivas, lenguajes y ciclo de vida.

## Documentación

| Documento | Contenido |
| :--- | :--- |
| [docs/GUIA.md](docs/GUIA.md) | Guía de uso: instalación, Studio, cabeceras, APIs `GM_*`/`GM.*`, lenguajes, arquitectura y desarrollo |
| [docs/COMPARATIVA.md](docs/COMPARATIVA.md) | Banco de pruebas reproducible, resultados y veredicto frente a Tampermonkey 5.5.1 |
| [docs/TAMPERMONKEY_PARITY.md](docs/TAMPERMONKEY_PARITY.md) | Matriz de paridad, brechas y lo que no conviene copiar |
| [docs/TIENDA.md](docs/TIENDA.md) | Kit de publicación en Chrome Web Store y Edge Add-ons: textos, permisos, capturas y checklist |
| [PRIVACY.md](PRIVACY.md) | Política de privacidad (ES/EN) |
| [SECURITY.md](SECURITY.md) | Modelo de seguridad, versiones con soporte y cómo reportar vulnerabilidades |
| [docs/AUDITORIA.md](docs/AUDITORIA.md) | Auditoría de seguridad (2.39.0): hallazgos, correcciones, pruebas y riesgos residuales |
| [LICENSE](LICENSE) | Licencia MIT del proyecto |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | Licencias del código de terceros (CodeMirror 5.65.16 y Acorn, MIT) |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Entorno, reglas del proyecto, pruebas y estilo de commits |
| [CHANGELOG.md](CHANGELOG.md) | Historial de versiones |
| [docs/MANAGED_POLICY.md](docs/MANAGED_POLICY.md) | Aprovisionamiento gestionado (`chrome.storage.managed`) |
| [README.en.md](README.en.md) | English version |

## Pruebas

```powershell
# Núcleo WASM + comprobaciones del repositorio (no necesita clang)
node tools\validate.mjs                  # 516 comprobaciones

# Smoke test E2E real sobre Brave/Chromium headless
node tools\e2e-smoke.mjs

# Generar ZIP limpio de la extensión + SHA256SUMS.txt en dist/
node tools\package.mjs

# Paquete Blood
cd blood
blood check .
blood test --engine vm                   # 68 tests
```

El repositorio incluye integración continua ([.github/workflows/ci.yml](.github/workflows/ci.yml): `validate.mjs`, empaquetado ZIP, smoke test E2E en Chromium y `blood check` / `blood test`) y publicación automática de releases al crear un tag `v*` ([.github/workflows/release.yml](.github/workflows/release.yml)).

## Licencia

MIT © 2026-2027 clevervi. Ver [LICENSE](LICENSE) y [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## Estructura y notas

- `blood/`, `wasm/core.wasm`, `core.js`: núcleo y glue. `background.js`: service worker. `gm-core.js`, `transport-*.js`, `bridge.js`: APIs GM y transporte. `manager.*`, `popup.*`, `install.*`: interfaz. `tools/`: CLI, validador y servidor MCP.
- Código propio bajo licencia MIT ([LICENSE](LICENSE)). CodeMirror 5.65.16 (MIT) y Acorn (MIT) están vendorizados en `vendor/`; avisos en [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
- **Bloodmonkey** es un proyecto independiente, sin afiliación con Tampermonkey. Tampermonkey® es una marca de su autor y se menciona solo como referencia de compatibilidad; el repositorio no distribuye código, CSS, iconos ni textos de Tampermonkey (las capturas de Tampermonkey de la comparativa se incluyen únicamente para comparar).
- Repositorio público; no contiene credenciales ni rutas locales. Notas de publicación: [docs/PUBLICAR.md](docs/PUBLICAR.md).