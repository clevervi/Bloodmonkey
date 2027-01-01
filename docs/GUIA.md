# Guía y referencia — Bloodmonkey

> Documentación de uso: cómo funciona la extensión, instalación, el Studio, las directivas de cabecera,
> las APIs `GM_*` / `GM.*`, los lenguajes soportados, el ciclo de vida de los scripts y la arquitectura.
> Para una presentación corta, vuelve al [README](../README.md).

## Cómo funciona (modelo Tampermonkey en MV3)

En Manifest V3 los content scripts de `chrome.scripting` tienen que ser ficheros fijos dentro del paquete de la extensión: no sirven para scripts que el usuario instala o edita. La forma oficial de ejecutar código arbitrario del usuario es la API **`chrome.userScripts`**, que es la que usa Tampermonkey en Chromium moderno:

1. **Los scripts viven en `chrome.storage.local`** (no en el paquete): código fuente, código compilado, metadatos, patrones, `@require` descargados, estado activado/desactivado…
2. **El service worker pide el plan al núcleo Blood** (`OP_PLAN`) y registra cada script habilitado con `chrome.userScripts.register`:
   - **Mundo `USER_SCRIPT`** (aislado), **uno por script** desde 2.39: `worldId: "scriptdeck-<id>"` y `configureWorld({ messaging: true, worldId })` para cada mundo (una vez por sesión del service worker). Es el modo por defecto para scripts con APIs `GM_*`; así dos scripts no comparten objeto global ni funciones `GM_*`. El mundo aislado recibe `chrome.runtime.sendMessage/onMessage` y sus mensajes llegan al SW por `chrome.runtime.onUserScriptMessage`.
   - **Mundo `MAIN`** (página): para scripts con `@grant none`/`unsafeWindow` o `@world main`. En MAIN no hay `chrome.runtime`, así que se registra un puente fijo `bridge.js` (content script aislado, solo mientras haya scripts MAIN activos) que reenvía por `window.postMessage` las peticiones `GM_xmlhttpRequest`/`GM_download`/`GM_openInTab`.
   - **Estilos (CSS/SCSS)**: se registran en `USER_SCRIPT` con un inyector que añade un `<style data-scriptdeck="…">` al `document_start`.
3. **Permiso de user scripts**: Chromium 138+ exige activar **«Permitir secuencias de comandos del usuario»** en la tarjeta de la extensión (Chrome: **Allow User Scripts**); en versiones anteriores basta el Modo desarrollador. Sin ese interruptor `chrome.userScripts` no existe y Bloodmonkey lo indica en el popup y en el Studio con instrucciones y un botón para recargar la extensión.
4. **Varios scripts coexisten** sin colisión ni interferencias: cada script lleva su `id` en los metadatos inyectados (`__SCRIPTDECK_META__`), en el canal del puente, en las claves de almacenamiento GM y en su propio mundo aislado. Solo los scripts en `MAIN` comparten el contexto de la página (es inherente a ejecutarse en ella).

## Instalación en Brave / Chromium

1. Abre `brave://extensions` (o `chrome://extensions`) y activa el **Modo de desarrollador**.
2. Pulsa **Cargar descomprimida** y elige la carpeta de este repositorio (la que contiene `manifest.json`).
3. En la tarjeta de **Bloodmonkey**, abre **Detalles** y activa **«Permitir secuencias de comandos del usuario»** (en Chrome, *Allow User Scripts*).
4. Vuelve a `brave://extensions` y pulsa **Recargar** en Bloodmonkey (o usa el botón **Recargar Bloodmonkey** del Studio). También puedes cerrar y abrir el navegador tras activar el interruptor.
5. Abre el **Studio** desde el popup (icono de barras) o desde los detalles de la extensión → *Opciones de extensión*.
6. **Desactiva Tampermonkey** (o los scripts equivalentes) para evitar ejecuciones duplicadas.

La extensión se instala **vacía**: no hay scripts, catálogo ni metadatos empaquetados.

## El Studio (gestor de scripts)

`manager.html` (se abre en una pestaña) permite:

- **+ Nuevo**: plantilla de userscript JavaScript; al cambiar el lenguaje a TypeScript o SCSS se ofrece la plantilla correspondiente.
- **Importar…**: selecciona uno o varios archivos `.user.js`, `.ts`, `.user.ts`, `.scss`, `.css`… Si traen cabecera `// ==UserScript==` se instalan directamente; si no, se abren en el editor con una plantilla de cabecera para que añadas tus `@match`.
- **Instalar desde URL…**: descarga el script (http/https) y lo instala; guarda la URL como origen. Los `@require` se descargan en el momento de guardar y se almacenan con el script.
- **Editor**: código fuente, selector de **lenguaje** (Automático / JavaScript / TypeScript / SCSS / CSS), selector de **mundo** (Automático / Página MAIN / Aislado), interruptor **Activo**, resumen en vivo de la cabecera parseada por Blood (nombre, versión, matches, mundo, `@run-at`, GM, avisos/errores), mensajes de guardado y pista de compilación. La tarjeta **Configuración > Editor** (2.24) permite elegir tema de CodeMirror, zoom, mapeo de teclas, sangría, tabulador, ajuste de línea, resaltados y opciones de guardado.
- **Guardar** (o `Ctrl+S`): valida la cabecera con Blood, compila TypeScript/SCSS, descarga `@require`, guarda en `chrome.storage.local` y re-sincroniza los registros.
- **Activar/Desactivar**, **Exportar** (descarga el fuente) y **Eliminar** (con confirmación).

El **popup** lista los scripts instalados con su estado, los que coinciden con la pestaña actual, interruptores para activar/desactivar, recarga de la pestaña y acceso al Studio. El badge del icono cuenta los scripts activos que coinciden con la URL.

### Cabecera de los scripts

```js
// ==UserScript==
// @name         Mi script
// @namespace    local
// @version      1.0.0
// @description  Qué hace
// @match        https://*.ejemplo.com/*
// @match        https://otro.example/ruta*
// @exclude      https://*.ejemplo.com/privado/*
// @require      https://cdn.example/lib.js
// @grant        GM_getValue
// @grant        GM_xmlhttpRequest
// @run-at       document-start
// ==/UserScript==
```

- `@match`, `@exclude-match` y los `@include`/`@exclude` que sean patrones válidos de Chrome se validan con Blood (`valid_match_pattern`); un `@match` inválido se avisa y se ignora. El script necesita al menos un patrón válido.
- `@run-at`: `document-start` (por defecto), `document-end` o `document-idle` (se aceptan con guion o guion bajo).
- **Mundo**: automático → `MAIN` si tiene `@grant none`, sin `@grant` o `@grant unsafeWindow`; `USER_SCRIPT` (aislado) si usa otras APIs `GM_*`. Se puede forzar con `@world main|isolated` o con el selector del editor.
- `@require` y `@resource`: se descargan al guardar (con SRI opcional) y se guardan con el script; `@require` se inyecta antes del código y los `@resource` están disponibles con `GM_getResourceText` / `GM_getResourceURL` / `GM.*`.
- `@noframes` desactiva `allFrames`; `@all-frames` lo activa.

### APIs `GM_*` / `GM.*`

La implementación compartida vive en `gm-core.js`; cada mundo aporta su transporte (`transport-user.js`
en `USER_SCRIPT` con `chrome.runtime.sendMessage`/`onUserScriptMessage`, y `transport-main.js` +
`bridge.js` en `MAIN` por `window.postMessage`). APIs disponibles:

- **Almacenamiento**: `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_listValues`,
  `GM_setValues`, `GM_getValues`, `GM_deleteValues`, `GM_addValueChangeListener`,
  `GM_removeValueChangeListener` (y sus equivalentes `GM.getValue`… con promesas).
- **DOM / utilidades**: `GM_addStyle`, `GM_addElement`, `GM_setClipboard`, `GM_log`, `GM_info`, `unsafeWindow`.
- **Red y descargas**: `GM_xmlhttpRequest` (cabeceras, `context`, `timeout`, `anonymous`, `redirect`,
  `nocache`/`revalidate`, `user`/`password`, body string/objeto JSON/`Blob`/`ArrayBuffer`/`URLSearchParams`,
  `responseType` `text`/`json`/`arraybuffer`/`blob`/`document`, `onprogress`, `onloadstart`,
  `onload`/`onerror`/`onabort`/`ontimeout`/`onreadystatechange`, `abort`), `GM_download`, `GM_openInTab`.
- **Recursos**: `GM_getResourceText`, `GM_getResourceURL` (`@resource` descargado y guardado en base64).
- **Interacción**: `GM_registerMenuCommand`, `GM_unregisterMenuCommand` (menú en el popup + menú
  contextual «Bloodmonkey»), `GM_notification` (notificaciones del navegador con `onclick`/`ondone`, `url`, `tag`).
- **Pestañas / cookies / audio**: `GM_getTab`, `GM_saveTab`, `GM_getTabs`, `GM_cookie.list/set/delete`
  (permiso `cookies` y acceso limitado a las URLs que el script matchea), `GM_audio.setMute/getState/addStateChangeListener/removeStateChangeListener`.
- **Ventana**: `window.onurlchange` (SPA), `window.close`, `window.focus` (solo con `@grant`).
- **Namespace `GM.*`**: `GM.info`, `GM.getValue`, `GM.setValue`, `GM.deleteValue`, `GM.listValues`,
  `GM.getValues`, `GM.setValues`, `GM.deleteValues`, `GM.addValueChangeListener`,
  `GM.removeValueChangeListener`, `GM.addStyle`, `GM.addElement`, `GM.setClipboard`, `GM.openInTab`,
  `GM.download`, `GM.getResourceText`, `GM.getResourceUrl`, `GM.notification`, `GM.registerMenuCommand`,
  `GM.unregisterMenuCommand`, `GM.getTab`, `GM.saveTab`, `GM.getTabs`, `GM.xmlHttpRequest`,
  `GM.cookie.list/set/delete`, `GM.audio.*`, `GM.log`.

### `@connect`, `@resource`, SRI y directivas nuevas (2.2)

- **`@connect` aplicado**: `GM_xmlhttpRequest`, `GM_download` y `GM_cookie` solo acceden a los dominios
  permitidos por el script (`@connect dominio`, subdominios, `self`, `localhost`, IP, `*`). Si un
  script intenta otro dominio, la petición se bloquea con `connect_not_allowed:<host>` y el popup/Studio
  muestra un aviso para **Permitir una vez / Permitir siempre / Prohibir** (la decisión se guarda por
  script y dominio; también se comprueba la URL final tras redirecciones). Las reglas viven en Blood
  (`connect_allows`).
- **`@resource`**: se descarga al guardar y se expone con `GM_getResourceText` / `GM_getResourceURL`
  (`data:` URL). **SRI**: `@require` y `@resource` aceptan `#sha256=…` / `#md5=…` (uno o varios,
  separados por `,` o `;`); si el hash no coincide la instalación se rechaza.
- **Directivas nuevas**: `@tag`, `@antifeature` (con variantes de idioma), `@sandbox raw|javascript|dom`,
  `@unwrap`, `@run-in`, `@copyright`, `@icon64`, `@website`, `@source`, `@grant window.close|window.focus|window.onurlchange`.
- **Permisos**: se añaden `notifications`, `cookies`, `alarms` y `contextMenus`.

- El almacenamiento GM es síncrono y usa `localStorage` del origen con prefijo `__scriptdeck_gm__:<id>:`. Desde 2.39 el valor se guarda **cifrado** (`sdg1:<nonce>:<mac>:<base64>`, SHA-256 CTR + MAC con el token del script): la página no puede leerlo ni falsificarlo y un valor alterado se ignora. Los valores en claro de versiones anteriores se migran solos al iniciar el script usando el espejo del service worker. El service worker refleja los valores para el visor y los respaldos.
- `GM_xmlhttpRequest` y `GM_download` se ejecutan en el service worker (`fetch` sin CORS y `chrome.downloads`). En `MAIN` pasan por `bridge.js`; en `USER_SCRIPT` van directos por mensajería de user scripts.
- `GM_info.scriptHandler` es `Bloodmonkey` y `scriptHandlerVersion` es la versión de la extensión.
- **Seguridad (2.39)**: los mensajes del service worker solo atienden handlers de gestión a las páginas internas de la extensión; los userscripts y el puente `MAIN` solo pueden usar las APIs de script y deben presentar el `sdToken` de su script. Más detalles en [SECURITY.md](../SECURITY.md) y [AUDITORIA.md](AUDITORIA.md).

- **Aviso de «script lento»**: el código inyectado mide el tiempo síncrono de cada userscript (dos marcas de `performance.now()` alrededor del código del usuario, sin envolverlo). Si supera el umbral configurable (`slowScriptMs`, 1000 ms por defecto, 100–60000), el script cuenta como lento: se anota en sus estadísticas (pestaña Info del editor: «Tiempo máx. de ejecución», «Script lento ×N») y se muestra una notificación, como máximo una vez por script cada 10 minutos. Se configura en Configuración > Actualización de Userscript (modo avanzado): casilla «Avisar si un userscript tarda demasiado en ejecutarse» y campo «Umbral de «script lento» (ms)».

## Lenguajes soportados

El núcleo Blood registra los lenguajes y compila los que necesitan transformación:

| Lenguaje | Extensiones | Tratamiento |
| :--- | :--- | :--- |
| **TypeScript** | `.ts`, `.mts`, `.cts`, `.user.ts` | Transpilado a JavaScript por `ts.blood` |
| **SCSS / Sass** | `.scss`, `.sass` | Transpilado a CSS por `scss.blood` (se inyecta como estilo) |
| **JavaScript** | `.js`, `.mjs`, `.cjs`, `.user.js` | Directo |
| **CSS** | `.css` | Directo (se inyecta como estilo) |
| **HTML / JSON** | `.html`, `.json` | Passthrough en el núcleo y en `compile`/CLI; no se instalan como userscripts |

### TypeScript → JavaScript

Elimina anotaciones en variables, parámetros, retornos y campos; quita `interface`, `type`, `import type`, `export type`, `declare`, `abstract`, `implements`, `public/private/protected/readonly/override`, `?` opcional, aserciones `as`/`satisfies` y `!` no-nulo; procesa genéricos en funciones, clases y llamadas (`new Map<string, number>()`); convierte `enum` en objetos JS con mapeo inverso; soporta parámetros-propiedad en constructores, parámetros rest y por defecto, funciones flecha (incluidas genéricas), `async`, getters/setters y plantillas literales. No transforma sintaxis de etapa 3+ (decoradores, etc.).

### SCSS → CSS

Variables `$x: valor;` (con `!default` y `!global`), sustitución de `$var` e interpolación `#{...}`, anidamiento con `&`, listas de selectores (producto cartesiano), `@media`/`@supports`/`@layer` anidados, `@keyframes`/`@font-face`/`@page`/`@property` sin selector padre, mixins con parámetros por defecto, `@include` con y sin bloque (`@content`), comentarios `//` (respetando `url(...)`, `https://` y `/* */`), `@use`/`@forward` descartados y `@import` conservado. **No** evalúa funciones Sass (`darken()`, `rgba()`…) ni bucles/condicionales (`@if`, `@each`, `@for`): se dejan tal cual; escribe valores CSS directamente.

### Ejemplos

`examples/hola.user.ts` y `examples/tema.scss` incluyen cabecera y se pueden importar directamente en el Studio. También se pueden compilar con el CLI:

```powershell
node tools/sdcli.mjs compile typescript examples/hola.user.ts > hola.user.js
node tools/sdcli.mjs compile scss examples/tema.scss > tema.css
```

## Ciclo de vida de los scripts (2.3)

- **Actualizaciones**: `@updateURL` / `@downloadURL` (`none` desactiva) + `chrome.alarms` con intervalo configurable (1–168 h, por defecto 12). El núcleo Blood compara versiones (`version_cmp`); si hay una nueva se guarda como pendiente, se notifica al navegador y el Studio muestra una barra con **Actualizar / Descartar**. Editar un script instalado desde URL lo marca como *modificado localmente* (se avisa antes de sobrescribir). Botón **Buscar actualizaciones** manual.
- **Instalación con confirmación**: `install.html?url=…` muestra icono, nombre, versión, autor, descripción, `@match`, `@grant`, `@connect`, `@require`/`@resource`, avisos de `@antifeature` y el código fuente antes de instalar. Al navegar a una URL `.user.js`/`.user.css`/`.user.ts`/`.user.scss` (opción *Detectar URLs*), la pestaña se redirige a esa página. El menú contextual de enlaces añade **Instalar userscript con Bloodmonkey**.
- **Papelera y respaldos**: al eliminar, el script va a la **Papelera** (modo configurable: papelera o permanente) con **Restaurar / Eliminar / Vaciar**. **Exportar** descarga un JSON con scripts, ajustes y permisos `@connect`; **Importar** lo restaura.
- **Ajustes por script** (panel Info del editor): `@run-at` override, activar/desactivar búsqueda de updates, permisos `@connect` concedidos (revocables por dominio), origen, aviso de modificación local y **estadísticas de ejecución** (nº de veces y última ejecución; las cuenta el shim con `SD_SCRIPT_RUN`).
- **Ajustes globales** (botón *Ajustes*): recarga automática de pestañas al activar/desactivar un script, detección de URLs de userscript, comprobar updates al iniciar, intervalo y modo de papelera.
- **UI**: barra de actualizaciones, aviso de permisos `@connect` también en el popup y el Studio.

## Arquitectura: Blood → WASM + glue JS

```
blood/*.blood  ──(blood build, LLVM/Clang)──►  wasm/core.wasm
                                                   ▲
core.js (glue JS: carga y ABI sd_call) ────────────┘
   ├── background.js  (service worker: storage, userScripts, puente, GM_* asíncrono)
   ├── popup.js       (UI compacta)
   ├── manager.js     (Studio)
   └── tools/sdcli.mjs (CLI con el mismo WASM)
```

- **Núcleo en Blood** (`blood/`): paquete `scriptdeck-core`, sin capacidades del sistema (`caps: []`), exporta `sd_call(op, input, out)` y `sd_root`. El ABI devuelve `n` bytes escritos o `-n` si el búfer de salida es pequeño (el host reintenta con un búfer mayor).
- **Glue JS obligatorio**: un módulo WASM no puede llamar a las APIs de Chrome (`chrome.userScripts`, `chrome.storage`, `chrome.tabs`…). Blood decide **qué hacer** (metadatos, validación de patrones, plan de registros, matching, compilación de lenguajes) y JS solo habla con el navegador.
- **CSP** (`manifest.json`): `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'` — necesario para instanciar WASM en MV3 sin `unsafe-eval`.

### Módulos Blood

| Fichero | Contenido |
| :--- | :--- |
| `blood/core.blood` | Exportaciones WASM y `dispatch` de operaciones (`OP_VERSION`, `OP_PARSE_META`, `OP_PLAN`, `OP_MATCH`, `OP_LANGUAGES`, `OP_PATTERN_VALID`, `OP_TRANSPILE_TS`, `OP_TRANSPILE_SCSS`, `OP_PASSTHROUGH`, `OP_VALIDATE`) |
| `blood/meta.blood` | Parser del bloque `==UserScript==` (directivas, `@run-at`, `@world`, `@grant`, validaciones y avisos) |
| `blood/match.blood` | Matching de URLs y `valid_match_pattern` (patrones válidos para la API de Chrome) |
| `blood/plan.blood` | Planificador para `chrome.userScripts.register` (`world` MAIN/USER_SCRIPT, `worldId`, `runAt` normalizado, `allFrames`, `matches`/`excludeMatches` filtrados) |
| `blood/ts.blood` | Transpilador **TypeScript → JavaScript** |
| `blood/scss.blood` | Transpilador **SCSS → CSS** |
| `blood/langs.blood` | Registro de lenguajes (`languages_json`) y passthrough |
| `blood/json.blood`, `blood/util.blood` | Serialización JSON y utilidades de texto/bytes |
| `blood/package.blood` | Manifiesto del paquete Blood (`entry: scriptdeck.root`) |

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

# Validar la extensión completa (manifest, estructura sin scripts fijos, núcleo WASM,
# patrones, planificador, matching, metadatos, transpiladores y coherencia del glue JS)
node tools\validate.mjs

# CLI con el mismo núcleo que usa la extensión
node tools\sdcli.mjs version
node tools\sdcli.mjs languages
node tools\sdcli.mjs meta examples\hola.user.ts
node tools\sdcli.mjs pattern "*://*.ejemplo.com/*"
node tools\sdcli.mjs match "*://*.ejemplo.com/*" "https://ejemplo.com/a"
node tools\sdcli.mjs plan scripts.json --enabled a,b
node tools\sdcli.mjs compile scss examples\tema.scss
```

`scripts.json` para `plan` es un array de objetos `{ id, world, runAt, matches, excludeMatches, noframes, allFrames, enabled }`.

### Estructura del repositorio

```
blood/            paquete Blood scriptdeck-core (fuente del núcleo)
wasm/core.wasm    núcleo compilado (generado; se versiona para cargar la extensión tal cual)
core.js           glue JS: carga del WASM y API síncrona (también para Node/CLI)
background.js     service worker: storage, compilación, plan Blood, userScripts, puente, GM_* asíncrono, badge
gm-core.js        implementación compartida de APIs GM_* / GM.* (storage, DOM, recursos, menú, notificaciones, cookies, audio, XHR)
transport-user.js adaptador de transporte para USER_SCRIPT (sendMessage/onUserScriptMessage)
transport-main.js adaptador de transporte para MAIN (window.postMessage)
bridge.js         puente genérico ISOLATED para scripts en MAIN (se registra solo si hay scripts MAIN)
manager.html/css/js  Studio: instalar, importar, editar, compilar y gestionar scripts
popup.html/css/js interfaz del popup
examples/         ejemplos importables de TypeScript y SCSS
install.html/css/js página de confirmación de instalación de usuarioscripts
vendor/acorn.js   parser JavaScript vendorizado para el chequeo de sintaxis del Studio
vendor/codemirror/ CodeMirror 5 vendorizado (editor con resaltado, búsqueda, autocompletado)
tools/            build_wasm.ps1, sdcli.mjs, validate.mjs, scriptdeck-mcp.mjs (servidor MCP)
icons/            iconos PNG de la extensión
docs/             guía (GUIA.md), comparativa (COMPARATIVA.md), paridad, política gestionada, banner y capturas
CHANGELOG.md      historial de versiones
README.en.md      presentación en inglés
.github/          integración continua (validate.mjs + blood check/test)
```

## Notas

- **No hay scripts fijos**: `tools/validate.mjs` comprueba que no existan `scripts/`, `meta/`, `main/`, `catalog.js` ni generador de catálogo en el repositorio.
- El idioma de la interfaz (español, English, português do Brasil, français, Deutsch) se elige en Configuración > General o se detecta del navegador; los textos viven en `blood/i18n.blood`.
- Los scripts se guardan solo en `chrome.storage.local` del navegador (con `unlimitedStorage` para scripts grandes como Streamline). No hay servidor propio ni telemetría.
- El puente opcional de Streamline hacia el mundo de la página (`window.TwitchPP`, que inyecta un `<script>` inline desde el mundo aislado) queda bloqueado por la CSP de MV3; el propio script lo tolera por diseño y el panel sigue operativo.
- Si el navegador no expone `chrome.userScripts` (interruptor sin activar), el Studio y el popup muestran un aviso con instrucciones y botones para abrir la página de extensiones, copiarlas o recargar Bloodmonkey.
- El repositorio es privado y no contiene credenciales ni rutas locales.

<p align="center"><sub>Bloodmonkey · Gestor dinámico de userscripts sobre Manifest V3 con núcleo Blood (WASM) para navegadores basados en Chromium</sub></p>
