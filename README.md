<div align="center">
  <img src="docs/banner.png" alt="ScriptDeck: userscripts nativos para navegadores Chromium" width="100%">
</div>

# ScriptDeck 2.0

**ScriptDeck** es una extensión para navegadores basados en Chromium (Brave, Chrome, Edge…) que ejecuta userscripts como content scripts nativos y **no depende de Tampermonkey**. La lógica de usuarios (metadatos, planificador de registros, matching y transpiladores) está escrita en **[Blood](https://github.com/anomalyco/blood)** y se compila a **WebAssembly** (`wasm/core.wasm`).

## Arquitectura: Blood → WASM + glue JS

```
blood/*.blood  ──(blood build, LLVM/Clang)──►  wasm/core.wasm
                                                   ▲
core.js (glue JS: carga y ABI sd_call) ────────────┘
   ├── background.js  (service worker: plan de registros, GM_* asíncrono)
   ├── popup.js       (UI: matching y versión del núcleo)
   └── tools/sdcli.mjs (CLI con el mismo WASM)
```

- **Núcleo en Blood** (`blood/`): paquete `scriptdeck-core`, sin capacidades del sistema (`caps: []`), exporta `sd_call(op, input, out)` y `sd_root`. El ABI devuelve `n` bytes escritos o `-n` si el búfer de salida es pequeño (el host reintenta con un búfer mayor).
- **Glue JS obligatorio** (`core.js`, shims y service worker): un módulo WASM no puede llamar a las APIs de Chrome (`chrome.scripting`, `chrome.storage`, `chrome.tabs`…). El reparto es: **Blood decide qué hacer** (metadatos, plan de registros, matching, compilación de lenguajes) y **JS solo habla con el navegador**. Si el WASM no estuviera disponible, `background.js` tiene un respaldo JS del planificador.
- **CSP** (`manifest.json`): `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'` — necesario para instanciar WASM en MV3 sin `unsafe-eval`.

### Módulos Blood

| Fichero | Contenido |
| :--- | :--- |
| `blood/core.blood` | Exportaciones WASM y `dispatch` de operaciones (`OP_VERSION`, `OP_PARSE_META`, `OP_PLAN`, `OP_MATCH`, `OP_LANGUAGES`, `OP_TRANSPILE_TS`, `OP_TRANSPILE_SCSS`, `OP_PASSTHROUGH`, `OP_VALIDATE`) |
| `blood/meta.blood` | Parser del bloque `==UserScript==` (directivas, `@run-at`, `@world`, `@grant`, validaciones y avisos) |
| `blood/match.blood` | Matching de patrones `@match` (`*://*.host/ruta*`, `<all_urls>`, esquema, puerto, path) |
| `blood/plan.blood` | Planificador de registros para `chrome.scripting.registerContentScripts` (mundo `MAIN`/`ISOLATED`, puente, `runAt` normalizado, `mainMeta`) |
| `blood/ts.blood` | Transpilador **TypeScript → JavaScript** |
| `blood/scss.blood` | Transpilador **SCSS → CSS** |
| `blood/langs.blood` | Registro de lenguajes (`languages_json`) y passthrough |
| `blood/json.blood`, `blood/util.blood` | Serialización JSON y utilidades de texto/bytes |
| `blood/package.blood` | Manifiesto del paquete Blood (`entry: scriptdeck.root`) |

## Lenguajes soportados

El núcleo Blood registra los lenguajes y compila los que necesitan transformación:

| Lenguaje | Extensión | Tratamiento |
| :--- | :--- | :--- |
| **TypeScript** | `.ts`, `.mts`, `.cts`, `.user.ts` | Transpilado a JavaScript por `ts.blood` |
| **SCSS / Sass** | `.scss`, `.sass` | Transpilado a CSS por `scss.blood` |
| **JavaScript** | `.js`, `.mjs`, `.cjs`, `.user.js` | Passthrough |
| **CSS** | `.css` | Passthrough |
| **HTML** | `.html`, `.htm` | Passthrough |
| **JSON** | `.json` | Passthrough |

### TypeScript → JavaScript

Elimina anotaciones en variables, parámetros, retornos y campos; quita `interface`, `type`, `import type`, `export type`, `declare`, `abstract`, `implements`, `public/private/protected/readonly/override`, `?` opcional, aserciones `as`/`satisfies` y `!` no-nulo; procesa genéricos en funciones, clases y llamadas (`new Map<string, number>()`); convierte `enum` en objetos JS con mapeo inverso; soporta parámetros-propiedad en constructores, parámetros rest y por defecto, funciones flecha (incluidas genéricas), `async`, getters/setters y plantillas literales. No transforma sintaxis de etapa 3+ (decoradores, etc.).

### SCSS → CSS

Variables `$x: valor;` (con `!default` y `!global`), sustitución de `$var` e interpolación `#{...}`, anidamiento de reglas con `&`, listas de selectores (producto cartesiano), `@media`/`@supports`/`@layer` anidados burbujeados, `@keyframes`/`@font-face`/`@page`/`@property` sin selector padre, mixins con parámetros por defecto, `@include` con y sin bloque (`@content`), comentarios `//` (respetando `url(...)`, `https://` y `/* */`), `@use`/`@forward` descartados y `@import` conservado. **No** evalúa funciones Sass (`darken()`, `rgba()`…) ni bucles/condicionales (`@if`, `@each`, `@for`): se dejan tal cual, así que en esos casos escribe valores CSS directamente.

### Ejemplos

```powershell
node tools/sdcli.mjs compile typescript examples/hola.user.ts > hola.user.js
node tools/sdcli.mjs compile scss examples/tema.scss > tema.css
```

## Cómo funciona la inyección

- **Registro nativo y persistente.** `background.js` pide el plan al núcleo Blood (`ScriptDeckCore.plan`, op `OP_PLAN`) y registra cada script con `chrome.scripting.registerContentScripts` en `document_start` y `persistAcrossSessions: true`. No usa `chrome.userScripts` ni el interruptor *Allow User Scripts*.
- **Mundos de ejecución.**
  - `MAIN` (scripts con `@grant none`/`unsafeWindow`, o `@world main`): dos registros — un puente en `ISOLATED` (`[meta/<id>.meta.js, bridge.js]`) y el script real en `MAIN` (`[main/<id>.meta.js, shim-main.js, script]`).
  - `ISOLATED` (scripts con APIs `GM_*`): un registro `[meta/<id>.meta.js, shim.js, script]`, con acceso directo a `chrome.runtime`.
- **Metadatos sin colisión (`meta/` vs `main/`).** Chromium omite ejecutar en `MAIN` un fichero JS que ya cargó otro registro en el mismo frame; por eso los registros `-main` usan una copia del meta en `main/<id>.meta.js` (idéntica a `meta/<id>.meta.js`, pero con otra ruta). El planificador Blood emite `mainMeta` para cada script.
- **APIs `GM_*`** (shims en JS): `GM_info`, `GM_getValue`/`GM_setValue`/`GM_deleteValue`/`GM_listValues`/`GM_addValueChangeListener`, `GM_addStyle`, `GM_setClipboard`, `GM_openInTab`, `GM_download`, `GM_xmlhttpRequest` (con `onload`/`onerror`/`onabort`/`ontimeout`), `unsafeWindow`. En `MAIN` el almacenamiento usa `localStorage` del origen (mismo formato que `ISOLATED`) y las operaciones asíncronas se delegan al puente.
- **Badge y popup.** El icono muestra cuántos scripts activos coinciden con la URL actual; el popup lista los 5 scripts, permite activarlos/desactivarlos y avisa cuándo recargar la pestaña.

## Comparativa de gestores de userscripts

| Criterio | ScriptDeck | Tampermonkey | Violentmonkey | Greasemonkey |
| :--- | :--- | :--- | :--- | :--- |
| **Enfoque** | Ejecutor ligero de catálogo local con núcleo propio en Blood (WASM) | Gestor completo de userscripts | Gestor completo open source | Gestor clásico para Firefox |
| **Navegadores** | Basados en Chromium: Chrome, Edge, Brave, Opera… | Chrome, Edge, Firefox, Safari y Opera | Chrome, Edge, Firefox, Opera y otros WebExtensions | Firefox (escritorio y Android) |
| **Motor de inyección** | Content scripts nativos con `chrome.scripting` | API `userScripts` e inyección gestionada por la extensión | API `userScripts` e inyección gestionada por la extensión | API de WebExtensions |
| **Permiso `userScripts` en Chromium MV3** | No necesario | Sí: interruptor **Allow User Scripts** (Chrome 138+) o modo desarrollador | Sí: interruptor **Allow User Scripts** (Chrome 138+) o modo desarrollador | No aplica |
| **Inicio de ejecución** | `document_start`, en mundos `ISOLATED` o `MAIN` | Según metadatos del script | Según metadatos del script | Según metadatos del script |
| **Lenguajes** | JavaScript, TypeScript, SCSS, CSS, HTML y JSON (transpiladores propios en Blood) | JavaScript (preprocesadores vía `@require`) | JavaScript (preprocesadores vía `@require`) | JavaScript |
| **Instalar scripts desde URL o archivo** | No: catálogo local del proyecto | Sí | Sí | Sí |
| **Editor integrado** | No | Sí | Sí | Sí (básico) |
| **Actualización automática de scripts** | No: se actualiza con la extensión | Sí | Sí | Sí |
| **Sincronización en la nube** | No | Sí | Sí (Dropbox, OneDrive, Google Drive, WebDAV y otros) | No (copia manual) |
| **Cobertura de APIs `GM_*`** | Parcial: almacenamiento, estilos, portapapeles, pestañas, descargas, XHR, info y `unsafeWindow` | Amplia | Amplia | API moderna `GM.*` basada en promesas |
| **Control por script** | Popup con estado, scripts aplicables a la pestaña, interruptor y recarga | Panel de control | Panel de control | Menú del mono |
| **Interfaz** | Popup compacto | Panel completo | Panel completo | Menú compacto |
| **Código fuente** | Repositorio del proyecto | Propietario | Abierto (MIT) | Abierto (MIT) |

> Nota: las funciones de Tampermonkey, Violentmonkey y Greasemonkey se contrastaron con su documentación pública; pueden variar según el navegador y la versión.

## Instalación en Brave / Chromium

1. Abre `brave://extensions` (o `chrome://extensions`) y activa el **Modo de desarrollador**.
2. Pulsa **Cargar descomprimida** y elige la carpeta de este repositorio (la que contiene `manifest.json`).
3. Abre el popup de ScriptDeck y activa los scripts que quieras (en una instalación nueva empiezan desactivados).
4. Si actualizas los ficheros en disco, pulsa **Recargar** en la tarjeta de la extensión y recarga las pestañas abiertas.
5. **Desactiva Tampermonkey** (o los scripts equivalentes) para evitar que los usuarios se ejecuten dos veces.

## Desarrollo

```powershell
# Comprobar y probar el paquete Blood (no necesita Clang)
cd blood
blood check .
blood test --engine vm

# Compilar el núcleo a WebAssembly (requiere Blood y LLVM/Clang con wasm-ld)
.\tools\build_wasm.ps1 -Clang "C:\ruta\clang.exe" -WasmLd "C:\ruta\wasm-ld.exe"
# o directamente:
cd blood
blood build scriptdeck.root --target wasm32-unknown-unknown --emit cdylib -o ..\wasm\core.wasm

# Volver a generar catalog.js, meta/, main/ y scripts/ desde los .user.js originales
python tools\build_catalog.py --src "C:\ruta\a\mis\userscripts"

# Validar la extensión completa (manifest, artefactos, núcleo WASM, plan, matching, transpiladores)
node tools\validate.mjs

# CLI con el mismo núcleo que usa la extensión
node tools\sdcli.mjs version
node tools\sdcli.mjs languages
node tools\sdcli.mjs meta scripts\fapello.user.js
node tools\sdcli.mjs plan catalog.js --enabled fapello,streamline
node tools\sdcli.mjs match "*://*.fapello.com/*" "https://fapello.com/modelo/1"
node tools\sdcli.mjs compile scss examples\tema.scss
```

### Estructura del repositorio

```
blood/            paquete Blood scriptdeck-core (fuente del núcleo)
wasm/core.wasm    núcleo compilado (generado; se versiona para cargar la extensión tal cual)
core.js           glue JS: carga del WASM y API síncrona (también para Node/CLI)
background.js     service worker: plan Blood, registro de scripts, GM_* asíncrono, badge
shim.js           APIs GM_* para scripts en ISOLATED
shim-main.js      APIs GM_* para scripts en MAIN (storage por localStorage)
bridge.js         puente ISOLATED para scripts en MAIN (mensajes al service worker)
popup.html/css/js interfaz del popup
catalog.js        catálogo de scripts (generado por tools/build_catalog.py)
meta/*.meta.js    metadatos para registros ISOLATED (generado)
main/*.meta.js    copia de metadatos para registros MAIN (generado)
scripts/*.user.js userscripts empaquetados (generado)
examples/         ejemplos de TypeScript y SCSS para compilar con el núcleo
tools/            build_catalog.py, build_wasm.ps1, sdcli.mjs, validate.mjs
icons/            iconos PNG de la extensión
docs/             banner del README
```

## Notas

- Los scripts se ejecutan en `document_start`; la carga de la extensión no requiere permisos adicionales más allá de `scripting`, `storage`, `downloads`, `tabs`, `clipboardWrite` y `<all_urls>`.
- El puente opcional de Streamline hacia el mundo de la página (`window.TwitchPP`, que inyecta un `<script>` inline desde `ISOLATED`) queda bloqueado por la CSP de MV3; el propio script lo tolera por diseño y el panel sigue operativo.
- El repositorio es privado y no contiene credenciales ni rutas locales; la carpeta de userscripts originales se pasa por parámetro a `tools/build_catalog.py`.

<p align="center"><sub>ScriptDeck · Extensión Manifest V3 con núcleo Blood (WASM) para navegadores basados en Chromium</sub></p>
