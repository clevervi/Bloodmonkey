<div align="center">
  <img src="docs/banner.png" alt="Bloodmonkey: userscripts nativos para navegadores Chromium" width="100%">
</div>

# Tampermonkey (Bloodmonkey) 2.36

**Bloodmonkey** es un gestor de userscripts para navegadores basados en Chromium (Brave, Chrome, Edge…) que funciona como Tampermonkey: **no trae scripts de fábrica**. Tú instalas los tuyos (pegando código, importando archivos o desde una URL), los editas en el **Studio** y la extensión los registra dinámicamente con la API `chrome.userScripts`. La lógica de usuarios (metadatos, planificador, matching y transpiladores) está escrita en **[Blood](https://github.com/anomalyco/blood)** y se compila a **WebAssembly** (`wasm/core.wasm`).

## Cómo funciona (modelo Tampermonkey en MV3)

En Manifest V3 los content scripts de `chrome.scripting` tienen que ser ficheros fijos dentro del paquete de la extensión: no sirven para scripts que el usuario instala o edita. La forma oficial de ejecutar código arbitrario del usuario es la API **`chrome.userScripts`**, que es la que usa Tampermonkey en Chromium moderno:

1. **Los scripts viven en `chrome.storage.local`** (no en el paquete): código fuente, código compilado, metadatos, patrones, `@require` descargados, estado activado/desactivado…
2. **El service worker pide el plan al núcleo Blood** (`OP_PLAN`) y registra cada script habilitado con `chrome.userScripts.register`:
   - **Mundo `USER_SCRIPT`** (aislado) con `worldId: "scriptdeck"` y `configureWorld({ messaging: true, worldId: "scriptdeck" })`: es el modo por defecto para scripts con APIs `GM_*`. El mundo aislado recibe `chrome.runtime.sendMessage/onMessage` y sus mensajes llegan al SW por `chrome.runtime.onUserScriptMessage`.
   - **Mundo `MAIN`** (página): para scripts con `@grant none`/`unsafeWindow` o `@world main`. En MAIN no hay `chrome.runtime`, así que se registra un puente fijo `bridge.js` (content script aislado, solo mientras haya scripts MAIN activos) que reenvía por `window.postMessage` las peticiones `GM_xmlhttpRequest`/`GM_download`/`GM_openInTab`.
   - **Estilos (CSS/SCSS)**: se registran en `USER_SCRIPT` con un inyector que añade un `<style data-scriptdeck="…">` al `document_start`.
3. **Permiso de user scripts**: Chromium 138+ exige activar **«Permitir secuencias de comandos del usuario»** en la tarjeta de la extensión (Chrome: **Allow User Scripts**); en versiones anteriores basta el Modo desarrollador. Sin ese interruptor `chrome.userScripts` no existe y Bloodmonkey lo indica en el popup y en el Studio con instrucciones y un botón para recargar la extensión.
4. **Varios scripts coexisten** sin colisión: cada script lleva su `id` en los metadatos inyectados (`__SCRIPTDECK_META__`), en el canal del puente y en las claves de almacenamiento GM.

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

- El almacenamiento GM es síncrono y usa `localStorage` del origen con prefijo `__scriptdeck_gm__:<id>:`; el mismo formato en ambos mundos (mismo comportamiento que Tampermonkey cuando no hay almacenamiento privilegiado).
- `GM_xmlhttpRequest` y `GM_download` se ejecutan en el service worker (`fetch` sin CORS y `chrome.downloads`). En `MAIN` pasan por `bridge.js`; en `USER_SCRIPT` van directos por mensajería de user scripts.
- `GM_info.scriptHandler` es `Bloodmonkey` y `scriptHandlerVersion` es la versión de la extensión.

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

## Bloodmonkey 2.36: WebDAV automático y Mantenimiento (reinicio / reset de fábrica)

- **Sin cambios en el núcleo Blood** (sigue 3.10.0, 68 tests): solo se regenera `blood/i18n.blood` con **9 cadenas nuevas es/en/pt (650 entradas)** para Mantenimiento, reset de fábrica y WebDAV automático.
- **WebDAV automático** (Configuración > Sincronización WebDAV, modo avanzado): nueva casilla «Subida automática tras los cambios (y fusión al iniciar el navegador)» (`settings.webdavAutoSync`, desactivada por defecto; solo acepta `true`/`1`/`'1'`/`'true'`).
  - **Subida con debounce (8 s)**: los cambios locales en scripts, ajustes (salvo URL/usuario/contraseña de WebDAV, `webdavAutoSync` y `mcpCode`), papelera, actualizaciones, valores GM y permisos `@connect` programan una subida del respaldo; si se acumulan cambios mientras hay una subida en curso, se repite al terminar. Con el ajuste desactivado o sin URL http(s) no se programa nada.
  - **Fusión al iniciar**: en `chrome.runtime.onStartup`, si el ajuste está activo, se descarga y fusiona el respaldo remoto (`autoWebdavDownload('startup')`).
  - **Sin bucles**: las descargas (manuales o automáticas) escriben con la marca interna `autoWebdavInternal` y no disparan subidas.
  - **Diagnóstico**: `lastAutoWebdav` (`{ at, ok, action, error, scripts, reason }`), `SD_WEBDAV_AUTO_INFO` y `SD_WEBDAV_AUTO_FLUSH` (ejecuta ya la subida pendiente).
  - El respaldo exportado sigue sin incluir usuario/contraseña de WebDAV ni el código MCP; la URL sí se conserva (no es un secreto) y al importar se ignora.
- **Mantenimiento** (Utilidades, modo avanzado): nueva tarjeta con:
  - **Reiniciar extensión**: confirmación («Se recargará Tampermonkey para aplicar los cambios. ¿Continuar?») y `chrome.runtime.reload()`.
  - **Restablecer valores de fábrica**: confirmación; `SD_FACTORY_RESET` **se bloquea si hay política gestionada activa** («La política gestionada impide restablecer de fábrica.»); si no, desconecta MCP, cancela el debounce de WebDAV, limpia `chrome.storage.local`, desregistra todos los userscripts (`chrome.userScripts`), vacía comandos de menú, reinicia la alarma de actualizaciones, vuelve a los ajustes predeterminados y el gestor borra `localStorage` de la UI (`sd-lang`, tema, editor…) y se recarga en español.
- **i18n**: nuevas cadenas en español, inglés y portugués (650 entradas en Blood).
- Pruebas: `blood check` + **68** tests Blood; `validate.mjs` **494**; nueva UI 2.36 (**21**: normalización de `webdavAutoSync`, WebDAV desactivado/activado, debounce real de ~8 s con subida al servidor, cabecera Basic, respaldo sin secretos, descarga sin bucles, fusión startup, flush, casilla en UI, i18n es/en/pt, Reiniciar extensión, reset bloqueado por política y reset real desde la UI con recarga en español); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23), UI 2.28 (15), UI 2.29 (18), UI 2.30 (20), UI 2.31 (11), UI 2.32 (21), UI 2.33 (21), UI 2.34 (31) y UI 2.35 (33) en verde.

## Bloodmonkey 2.35: portugués (pt-BR) en Blood 3.10.0

- **Núcleo Blood 3.10.0** (`wasm/core.wasm` recompilado, 68 tests): el catálogo i18n pasa a ser multiidioma con **641 entradas en inglés y 641 en portugués de Brasil** (misma clave en español). `translate_text` acepta `en` y `pt` / `pt-br` / `pt_br` (sin distinguir mayúsculas); `es` y los idiomas sin catálogo (p. ej. `fr`) devuelven el texto original. `core.translate()` ya no filtra solo `en`.
- **Mapeo de teclas (Ayuda)**: en portugués usa las descripciones en inglés como respaldo hasta que se traduzcan (la cabecera «Mapeamento de teclas» sí sale en portugués).
- **Selector de idioma**: Configuración > General > Idioma añade **Português (Brasil)** (`pt`), además de Español, English y Automático (navegador). Con «Automático», un navegador `pt*` elige portugués; el resto de idiomas sigue cayendo a inglés.
- **Gestor**: `currentLang()`, `tr()`, `prefs.lang` (`sd-lang`) y `settings.uiLang` aceptan `pt`; la interfaz completa (pestañas, banners, Configuración, Seguridad, Ayuda/Acerca, Tam, toasts, confirmaciones, tooltips y aria-labels) se muestra en portugués con los textos ya traducidos en 2.34.
- **Popup** (`popup.js`) y **página de instalación** (`install.js`): detectan `pt` (manual o automático) y traducen textos estáticos y dinámicos; el tamaño en caracteres usa formato `pt-BR`.
- **Service worker** (`background.js`): `uiLang` admite `pt`; notificaciones de actualización, aviso de nueva versión y menú contextual («Instalar userscript com Tampermonkey») se traducen con el catálogo portugués.
- Pruebas: `blood check` + **68** tests Blood (incluye translate es/en/pt/pt-br/pt_br/fr y keymap pt); `validate.mjs` **490**; nueva UI 2.35 (**33**: Blood 3.10 y alias, notificaciones y menú del SW en portugués, gestor completo en portugués con banners/Segurança/Ajuda/toasts/confirmaciones, popup con prompts y pausa, página de instalación en portugués con URL inválida e instalación real, y vuelta a español); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23), UI 2.28 (15), UI 2.29 (18), UI 2.30 (20), UI 2.31 (11), UI 2.32 (21), UI 2.33 (21) y UI 2.34 (31) en verde.

## Bloodmonkey 2.34: i18n completo en inglés (Blood 3.9.0)

- **Núcleo Blood 3.9.0** (`wasm/core.wasm` recompilado, 68 tests): catálogo i18n ampliado de 382 a **641 entradas** (259 cadenas nuevas es→en) para textos dinámicos, páginas y notificaciones. Las plantillas con marcadores `{0}`, `{1}`, `{2}` se traducen y se rellenan en JS; las entradas con saltos de línea se evitaron (se componen por partes).
- **Popup** (`popup.js`): todos los textos dinámicos pasan por `trDyn()` / `trFmtDyn()`: subtítulo («Native userscripts · Blood X»), estado («3/3 active · 0 on this page»), página actual / no soportada, chips («1 GM APIs», «1 pattern»/«2 patterns», «Isolated»/«Page (MAIN)», «On this page»), estado vacío («No scripts installed», «Open manager»…), botón «Run on this page» y sus tooltips, avisos `@connect` (««Alpha» wants to access host», «Allow once / Always allow / Forbid», «Access denied», «Permission saved · retry the request»), toggles («Enabled»/«Disabled (scripts paused)») e instrucciones copiadas.
- **Gestor** (`manager.js`, `manager.html`): `tr()`/`trFmt()` en textos dinámicos y confirmaciones (actualizaciones disponibles, papelera vacía, «Delete the script «X»? It will be moved to the trash.», recarga, cambios sin guardar, GM storage, política gestionada, etiquetas, WebDAV, MCP, editor, tamaños, títulos y aria-labels); `toast()`/`setStatus()`/`showMessages()` ya traducían y ahora tienen sus entradas. `#apiBanner`, `#pausedBar` y `#tamBot` entran en `I18N_ALLOW`; los atributos `title`/`aria-label`/`placeholder` del propio contenedor también se traducen; las claves normalizan espacios internos (nodos HTML multilínea). Tarjeta Ayuda/Acerca reescrita en frases completas traducibles y roadmap al día (sin «i18n completa» pendiente).
- **Página de instalación** (`install.html` / `install.js`): i18n propio (`installLang()`, `tr()`, `trFmt()`, `applyInstallI18n()`): título, pestaña, etiquetas NAME/AUTHOR/DESCRIPTION/SOURCE/INCLUDE, aviso de seguridad, tarjeta (autor, descripción, mundo, riesgo, tamaño, chips), errores y resultado de instalación («Installed «X» v1.0.0.»).
- **Service worker** (`background.js`): ajuste `uiLang` (es/en) en `DEFAULT_SETTINGS`, normalizado en `saveSettings` y expuesto en `SD_GET_STATE`; `trSw()` / `trSwFmt()` traducen con Blood las notificaciones de actualización («Update available: X v2.0», «3 userscript updates available», «Updated: X v2.0», «2 userscripts were updated»), la notificación de nueva versión de la extensión («Updated to version X!» + «Click here to see the recent changes») y el menú contextual («Install userscript with Tampermonkey»). El menú se reconstruye al cambiar `uiLang`.
- **Sincronización del idioma**: al cambiar el idioma en Configuración > General, el gestor guarda `settings.uiLang` en el SW; al cargar estado, si difiere del idioma efectivo del gestor, lo sincroniza.
- Pruebas: `blood check` + **68** tests Blood; `validate.mjs` **483**; nueva UI 2.34 (**31**: Blood 3.9 y plantillas, notificaciones y menú del SW en inglés, banners/atributos/Ayuda/Tam/toasts/confirmaciones del gestor, popup dinámico con prompts y pausa, página de instalación en inglés con URL inválida e instalación real, y vuelta a español); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23), UI 2.28 (15), UI 2.29 (18), UI 2.30 (20), UI 2.31 (11), UI 2.32 (21) y UI 2.33 (21) en verde.

## Bloodmonkey 2.33: Seguridad > Permitir que los scripts accedan a archivos locales (Blood 3.8.0)

- **Núcleo Blood 3.8.0** (`wasm/core.wasm` recompilado, 68 tests): nuevas ops 49 `FILE_ACCESS_OPTS` (normaliza `all`/`externals`/`off`; vacío o inválido → `externals`, el predeterminado de Tampermonkey) y 50 `FILE_ACCESS_DECIDE` (contexto `page`/`externals`/`request` + `declared`). Wrappers `core.fileAccessOpts()` y `core.fileAccessDecide()` con respaldo JS.
- **Configuración > Seguridad**: nuevo selector «Permitir que los scripts accedan a archivos locales» con «Todos los archivos locales» / «Externos (@require y @resource)» / «Desactivado» y nota sobre «Permitir acceso a las URL de archivo» de Chrome/Brave (`chrome://extensions`).
- **Efecto real**:
  - `off`: los scripts no se registran para páginas `file://` (se retiran los patrones `file://` y `<all_urls>` pasa a `*://*/*`), no cuentan como activos en pestañas `file://` (popup y SW) y se bloquea el guardado de scripts con `@require`/`@resource` `file://` («@require de archivo local bloqueado: … (Permitir archivos locales: Desactivado)») y las peticiones `GM_xmlhttpRequest` a `file://`.
  - `externals` (predeterminado): páginas `file://` y `@require`/`@resource` locales permitidos; las peticiones GM a `file://` solo pasan si el archivo está declarado como `@require`/`@resource` del script (las demás → `file_access_denied`, sin pasar por @connect).
  - `all`: todo lo anterior sin restringir a archivos declarados.
  - Cambiar el ajuste re-sincroniza el registro al momento (los scripts solo `file://` se desregistran con `off` y vuelven a registrarse al reactivarlo).
- **No aplicable / fuera de alcance**: «Tipos de pestañas predeterminados para ejecutar scripts» (pestañas normales/incógnito) y «Almacenar datos en modo de incógnito»: en Chrome MV3 `chrome.userScripts` no permite filtrar por tipo de pestaña y el acceso a ventanas de incógnito lo controla el propio navegador («Permitir en ventanas de incógnito»); no se añaden interruptores vacíos. La lista negra remota sigue fuera (sin servidor propio).
- **i18n**: 4 cadenas nuevas (382 en total) para etiqueta, opciones y nota.
- Pruebas: `blood check` + **68** tests Blood; `validate.mjs` **473**; nueva UI 2.33 (**21**: Blood 3.8, normalización, registro `file://` con off/externals, filtro de patrones, bloqueo de `@require`/`@resource` locales, peticiones GM a `file://` declaradas/no declaradas, tarjeta y persistencia en UI, i18n); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23), UI 2.28 (15), UI 2.29 (18), UI 2.30 (20), UI 2.31 (11) y UI 2.32 (21) en verde.

## Bloodmonkey 2.32: Seguridad > Verificación en Lista Negra manual (Blood 3.7.0)

- **Núcleo Blood 3.7.0** (`wasm/core.wasm` recompilado, 67 tests): nuevas ops 47 `BLACKLIST_OPTS` (normaliza fuente `off`/`only_manual` y limpia la lista: trim, sin líneas vacías ni duplicados; `server`/inválidos caen a `only_manual`) y 48 `BLACKLIST_MATCH` (decide en Blood si una URL coincide con un patrón literal; las líneas `/regex/flags` las evalúa el glue JS y se comunican como `regexHit`). Wrappers `core.blacklistOpts()` y `core.blacklistMatch()` con respaldo JS.
- **Configuración > Seguridad**: nueva tarjeta «Verificación en Lista Negra» con «Fuente de lista negra de userscript» (Desactivado / Solo manual / Remoto + manual marcado como no disponible: no hay servidor propio) y «Userscript manual y lista negra @require» (una entrada por línea; `/patrón/flags` regex o texto literal contenido en la URL). Botón Guardar con normalización y toast.
- **Bloqueos en segundo plano**: al guardar un script se comprueban sus URLs (origen, `@updateURL`, `@downloadURL`) y las URLs de `@require` y `@resource`; si alguna coincide con la lista, el guardado falla con «URL en lista negra: …» / «@require en lista negra: …» / «@resource … en lista negra: …». Al aplicar una actualización (`applyUpdate`) y al importar un respaldo (`importAll`) también se omite/bloquea lo vetado. Con la fuente en «Desactivado» no se bloquea nada.
- **i18n**: 8 cadenas nuevas (378 en total) para la tarjeta, la nota y los toasts de guardado.
- Pruebas: `blood check` + **67** tests Blood; `validate.mjs` **466**; nueva UI 2.32 (**21**: Blood 3.7, normalización, bloqueo por origen/@updateURL/@downloadURL, `@require`/`@resource`, modo desactivado, actualización bloqueada y luego aplicada, importación, tarjeta y persistencia en UI, ruta `SD_SAVE_SCRIPT`, i18n inglés/español); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23), UI 2.28 (15), UI 2.29 (18), UI 2.30 (20) y UI 2.31 (11) en verde.

## Bloodmonkey 2.31: i18n de textos dinámicos con variables (Blood 3.6.0)

- **Núcleo Blood 3.6.0** (`wasm/core.wasm` recompilado, 66 tests): i18n ampliado con **53 cadenas nuevas (370 en total)**, incluidas plantillas con marcadores `{0}`, `{1}`, `{2}` («Guardado «{0}» v{1}» → Saved «{0}» v{1}, «Revisados {0} scripts: {1} actualización(es) disponible(s)» → Checked {0} scripts: {1} update(s) available, «Hay {0} actualización(es) disponibles en el Studio»...) y formas singulares/plurales («Activado {0} script» / «Activados {0} scripts»).
- **Gestor**: nuevo `trFmt(plantilla, ...args)`; toasts, mensajes y estados dinámicos pasan por plantillas traducidas: activar/desactivar scripts («Activado/Desactivado «Zeta»» → Enabled/Disabled «Zeta» y recuentos en lote), guardar («Guardado «Zeta» v1.0.0» → Saved «Zeta» v1.0.0; «Cambios sin guardar», «Guardando…», «Guardado»), errores con detalle («No se pudo actualizar: …» → Could not update: …), búsqueda de actualizaciones, respaldo JSON, WebDAV, ZIP, importación/instalación, etiquetas y sintaxis JS.
- **Popup**: `trFmtDyn(plantilla, ...args)` para avisos con variables: «Ejecutado «X» en esta página», «Comando «X» enviado», «Error al registrar: …», «No se pudo cambiar: …», «Hay N actualización(es) disponibles en el Studio», «No hay actualizaciones nuevas», «No se pudo buscar actualizaciones: …».
- En español se devuelven las plantillas originales (mismo comportamiento de siempre).
- Pruebas: `blood check` + **66** tests Blood; `validate.mjs` **460**; nueva UI 2.31 (**11**: plantillas en Blood, toasts/estados dinámicos del gestor y avisos variables del popup en inglés y español); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23), UI 2.28 (15), UI 2.29 (18) y UI 2.30 (20) en verde.

## Bloodmonkey 2.30: Seguridad > Modo de inclusión de Userscript @include (Blood 3.5.0)

- **Núcleo Blood 3.5.0** (`wasm/core.wasm` recompilado, 66 tests): `blood/security.blood` `OP_SECURITY_OPTS` (40) añade `includeMode` (`off` / `match` / `unsafe` / `default`, por defecto `default`) a la normalización de Seguridad; i18n: 4 cadenas nuevas (317 en total).
- **Configuración > Seguridad**: nuevo selector «Modo de inclusión de Userscript @include:» (Desactivado / Tratar como @match / Inseguro / Predeterminado) con nota explicativa; se guarda con el botón Guardar de la tarjeta y re-sincroniza los scripts.
- **Comportamiento** (como Tampermonkey 5.5.1):
  - `default` / `unsafe`: comportamiento clásico (@include válidos como @match y @include con `/regex/` mediante compuerta JS en tiempo de ejecución).
  - `match`: los @include con `/regex/` se ignoran (sin registro amplio `*://*/*`); los @include válidos siguen funcionando.
  - `off`: se ignoran todos los @include (solo @match/@exclude); un script que solo tenga @include deja de registrarse.
  - Se aplica en el registro (`doSyncAll` → `effectiveConditions`), en el matching (`matchesAny`, `scriptMatchesUrl`), al generar el código (`buildCode` y compuerta regex, también en `@run-at context-menu` manual) y en el popup (matching de la pestaña actual).
- Pruebas: `blood check` + **66** tests Blood; `validate.mjs` **457**; nueva UI 2.30 (**20**: normalización, registro por los 4 modos, matching en runtime y ejecución real en páginas locales con scripts @include regex/solo-@include); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23), UI 2.28 (15) y UI 2.29 (18) en verde.

## Bloodmonkey 2.29: Ayuda con el Mapeo de teclas completo e i18n de textos dinámicos (Blood 3.4.0)

- **Núcleo Blood 3.4.0** (`wasm/core.wasm` recompilado, 66 tests): `blood/help.blood` → `OP_HELP` (25) `Core.keymap(mapeo, idioma)` devuelve la tabla real de Tampermonkey 5.5.1 según el «Mapeo de teclas» del editor: **windows 52 atajos**, **vscode 51** y **sublime 89** (emacs y vim sin lista, como en Tampermonkey), en español e inglés. Las descripciones en inglés son traducciones propias completas (la Ayuda de Tampermonkey 5.5.1 deja el inglés sin traducir) y se corrige la errata «Shist-Ctrl-Z» de vscode.
- **i18n de textos dinámicos**: 34 cadenas nuevas (313 en total) para toasts, mensajes y estados del gestor («Ajustes guardados», «Cambios sin guardar», «Guardando…», «Error de sintaxis JS», «Guardado con avisos», «Recarga la pestaña para aplicar»...) y avisos del pie del popup («Userscripts en pausa», «Recarga la pestaña para aplicar», «Buscando actualizaciones…», «Instrucciones copiadas»...). `toast()`, `showMessages()` y `setStatus()` del gestor pasan por `tr()`; `setHint()` del popup pasa por `trDyn()` (comparten `localStorage['sd-lang']`). Los textos construidos con variables o fuera del diccionario siguen pendientes.
- **Ayuda > Editor**: la tarjeta «Mapeo de teclas» muestra el mapeo elegido en Configuración > Editor (`#helpKeymapName`), se regenera al cambiar el mapeo o el idioma y la cabecera se traduce (Mapeo de teclas / Key Mapping).
- Pruebas: `blood check` + **66** tests Blood; `validate.mjs` **452**; nueva UI 2.29 (**18**: tablas windows/vscode/sublime en es/en, emacs/vim sin lista, Ayuda siguiendo el mapeo del editor, toast y avisos del popup en inglés); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37), UI 2.27 (23) y UI 2.28 (15) en verde.

## Bloodmonkey 2.28: Rendimiento (cachés en el service worker, registro incremental e importación en lote)

Revisión de rendimiento medida en Brave headless (misma máquina, perfil limpio) antes y después de optimizar. Sin cambios en Blood (sigue 3.3.0, 66 tests): todo el trabajo es en `background.js` y `manager.js`.

- **Cachés en memoria del service worker** (`scripts`, `settings`, `connectGrants`): se actualizan con las escrituras propias y con `chrome.storage.onChanged` (importaciones, otros contextos o pruebas siguen siendo coherentes).
  - `ensureConnect` (cada `GM_xmlhttpRequest`, `GM_download`, `GM_cookie`...): **3 lecturas de `chrome.storage.local` por operación → 0**; de ~0,6 ms a ~0,04 ms por comprobación.
  - `SD_XHR` (30 peticiones locales encadenadas): **169,5 ms → 107,4 ms** (~37 % menos).
  - `SD_GET_STATE`: **9 lecturas de storage → 1 llamada por lotes**; de ~6,0 ms a ~0,6–1,6 ms por llamada (el gestor lo pide en cada refresco).
- **Registro incremental de `chrome.userScripts`**: antes cada sincronización hacía `unregister()` de todos y volvía a registrar/generar el código de todos; ahora solo se (des)registran los scripts nuevos, cambiados o eliminados (firma por script + `knownRegIds` en memoria).
  - Editar 1 script entre 21: **~650 ms → ~32 ms** (solo se re-registra ese).
  - Sincronización sin cambios: ~1–2,5 ms (0 registros, 0 bajas).
  - `configureWorld` se llama una sola vez por instancia del SW; el puente MAIN solo se actualiza si cambian sus patrones; el menú contextual solo se reconstruye si cambian sus 3 casillas o los scripts `@run-at context-menu`.
- **Importación en lote** (arrastrar/elegir varios archivos): los guardados usan `deferSync` y se hace un único `SD_SYNC` al final en lugar de una re-sincronización completa por archivo. 12 scripts: **987 ms → ~130–225 ms** (1 sola sincronización para los 12).
- **Guardado de ajustes**: `setupUpdateAlarm` solo se reprograma si cambia el intervalo de actualización; el menú contextual no se toca al guardar ajustes ajenos.
- **Comparación local con Tampermonkey 5.5.1** (mismo Brave headless, mismo script trivial `@grant none` `@run-at document-start`, servidor local; tiempo `performance.now()` al arrancar el script en la página): Tampermonkey 5.5.1 mediana ~200 ms (157–300 ms) frente a Scriptdesk 2.28 mediana ~47 ms (28–60 ms), unas 4 veces antes. Es una medición indicativa de arranque en página local, no un benchmark exhaustivo con scripts pesados.
- Diagnóstico: `lastSyncInfo` (en el SW) expone `{ ms, registered, removed, total, runs }` de la última sincronización.
- Pruebas: `blood check` + **66** tests Blood; `validate.mjs` **447**; nueva UI 2.28 (**15**: 0 lecturas de storage en rutas calientes, 1 por `SD_GET_STATE`, registro incremental, lote con `deferSync`, menú contextual condicional y umbrales amplios de latencia); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50), UI 2.26 (37) y UI 2.27 (23) en verde.

## Bloodmonkey 2.27: Descargas estilo Tampermonkey con Blood 3.3.0

- **Núcleo Blood 3.3.0** (`wasm/core.wasm` recompilado, 66 tests): nuevo `blood/downloads.blood` con:
  - `OP_DOWNLOADS_OPTS` (45) → `Core.downloadsOpts(...)`: normaliza «Modo de Descarga» (default/off/native/chrome) y la lista blanca de extensiones (trim, sin vacías ni duplicados, máx. 200 líneas de 1000 bytes).
  - `OP_DOWNLOAD_DECIDE` (46) → `Core.downloadAllowed(modo, lista, url, nombre)`: decide si la lista blanca permite guardar el archivo (líneas `.ext` como sufijo sin distinguir mayúsculas; líneas `/regex/` evaluadas en JS como en Tampermonkey con `$` implícito; el modo Desactivado deniega siempre; el nombre sale de `name` o se deriva de la URL).
  - i18n: 7 cadenas nuevas es→en (279 en total).
- **Configuración > Descargas** (modo avanzado): «Modo de Descarga:» (Predeterminado / Desactivado / Nativo / API del Navegador), «Extensiones de archivo en lista blanca:» con la lista por defecto de Tampermonkey (11 patrones: regex de audio/vídeo/imágenes/documentos/comprimidos y `.iso`/`.rss`) y aviso de no permitir ejecutables; botón Guardar.
- **GM_download**: «Desactivado» → error `not_enabled`; la lista blanca se aplica al nombre del archivo (o derivado de la URL) → `not_whitelisted`; «Predeterminado» y «API del Navegador» usan `chrome.downloads` (error `not_supported` si la API no está disponible); «Nativo» obtiene el contenido en el service worker y la página pulsa un `<a download>` con data URL (recibido por `gm-core.js` vía `SD_NATIVE_DOWNLOAD`).
- Pruebas: `blood check` + **66** tests Blood; `validate.mjs` **443**; nueva UI 2.27 (**23**, con descargas reales a disco en modo Predeterminado/API/Nativo y bloqueos por lista blanca); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57), UI 2.25 (50) y UI 2.26 (37) en verde.

## Bloodmonkey 2.26: Seguridad avanzada estilo Tampermonkey con Blood 3.2.0

- **Núcleo Blood 3.2.0** (`wasm/core.wasm` recompilado, 64 tests): nuevo `blood/security.blood` con:
  - `OP_SECURITY_OPTS` (40) → `Core.securityOpts(...)`: normaliza filtro de página, listas de páginas (trim, sin vacías ni duplicados, máx. 200 líneas de 1000 bytes), verificación de `@connect`, acceso a cookies, SRI y modo sandbox.
  - `OP_PAGE_FILTER_GATE` (41) → `Core.pageFilterGate(...)`: genera la compuerta JS que se inserta al principio del código registrado de cada script/estilo y decide en cada página con patrones glob (`*`, `?`) o `/regex/` según el modo Desactivado / Lista negra / Lista blanca / Ambos (una lista vacía no filtra). La compuerta también se aplica a los scripts `@run-at context-menu` al ejecutarlos a mano.
  - `OP_CONNECT_DECIDE` (42) → `Core.connectDecide(...)`: política de `@connect` (Desactivado / Casual / Preguntar si es desconocido / Estricto / Siempre preguntar), con prioridad de los permisos del usuario (prohibir, permitir siempre, permitir una vez) y `@connect none`.
  - `OP_COOKIE_ACCESS` (43) → `Core.cookieAccess(acción, modo, httpOnly)`: Todo / Todos excepto HttpOnly (oculta HttpOnly en `GM_cookie.list` y bloquea crear/borrar cookies HttpOnly) / Desactivado (`cookies_disabled`).
  - `OP_SRI_DECISION` (44) → `Core.sriDecision(modo, hayHash, remoto)`: Desactivado / Validar si es posible / Validar si se proporciona / Forzar (exige hash en `@require`/`@resource` remotos).
  - i18n: 21 cadenas nuevas es→en (272 en total).
- **Configuración > Seguridad**: tarjeta completa con «Modo de filtro de página» (Desactivado / Lista negra / Lista blanca / Ambos), «Verificar @connect», «Permitir que los scripts accedan a las cookies», «Integridad de subrecursos», «Modo Sandbox» (Predeterminado / Todo y Forzar Sin Formato → mundo MAIN / Forzar DOM → mundo aislado), «Páginas en lista blanca» y «Páginas en lista negra» (modo avanzado), además de la «Lista negra de dominios» existente.
- **Integración en el service worker**: compuerta del filtro en `buildCode` (scripts y estilos); `connectAllowedFor` usa la decisión de Blood; `GM_cookie` aplica la política de cookies; `fetchExternal` aplica la política SRI; `effectiveWorld` aplica el Modo Sandbox (respetando el Mundo explícito por script); guardar ajustes re-sincroniza solo si cambia lista negra, pausa global, filtro de páginas o sandbox.
- Añadido después en la sección Seguridad: modo de inclusión `@include` (2.30), Verificación en Lista Negra manual (2.32) y Permitir archivos locales (2.33). No aplica o queda fuera: API de Script de Contenido / cabeceras HTTP / CSP (nuestra arquitectura ya usa la API dinámica de userScripts), tipos de pestañas, comunicación con páginas colaboradoras, almacenamiento en incógnito y verificación remota en lista negra de userscripts (sin servidor propio).
- Pruebas: `blood check` + **64** tests Blood; `validate.mjs` **434**; nueva UI 2.26 (**37**); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30), UI 2.24 (57) y UI 2.25 (50) en verde.

## Bloodmonkey 2.25: Menú contextual, notificaciones de actualización y CSS Personalizado con Blood 3.1.0

- **Núcleo Blood 3.1.0** (`wasm/core.wasm` recompilado, 60 tests): nuevos `blood/context.blood` y `blood/notify.blood` con:
  - `OP_CTX_PLAN` (34) → `Core.ctxMenuPlan(...)`: plan del menú contextual (raíz Tampermonkey, grupos por script, comandos con la etiqueta sin el prefijo del script, scripts `@run-at context-menu` y filtros de las 3 casillas).
  - `OP_NOTIFY_OPTS` (35) → `Core.notifyOpts(...)`: normaliza notificación de actualización (off/notification/changelog), ocultar notificación tras (0/15/30 s, 1/5 min, 1 h), silencio de actualizaciones sencillas, las 3 casillas del Menú contextual y el CSS Personalizado.
  - `OP_UPDATE_DECIDE` (36) → `Core.updateDecide(...)`: ¿instalar una actualización automáticamente o dejarla pendiente? (automática + sencilla + silenciosa → instalar; compleja o no silenciosa → pendiente; comprobación manual → nada).
  - `OP_UPDATE_NOTIFY` (37) → `Core.updateNotify(...)`: qué hacer con la notificación (scripts: pendientes/instaladas/ninguna; propia extensión: off/notification/changelog).
  - `OP_UPDATE_SIMPLE` (38) → `Core.updateSimple(old, new)`: una actualización es sencilla si no cambian `@grant`, `@connect`, `@require`/`@resource` (los hashes SRI no cuentan), `@match`/`@include`/`@exclude`, `@run-at`, mundo, sandbox ni frames.
  - `OP_USER_CSS` (39) → `Core.userCss(css)`: limpia el CSS Personalizado (sin caracteres de control, neutraliza `</style`, tope 20000 bytes sin partir UTF-8).
  - i18n: 22 cadenas nuevas es→en (251 en total).
- **Configuración > Menú contextual** (avanzado, como TM 5.5.1): «Habilitar menú contextual», «Userscripts que usan @run-at context-menu» y «Comandos de menú de userscript» (activadas por defecto). `background.js` reconstruye el menú desde el plan de Blood: raíz Tampermonkey, enlace «Instalar userscript con Tampermonkey», grupos 🛠️ con comandos 🔧 y scripts ▶; el clic ejecuta el script `@run-at context-menu` o el comando `GM_registerMenuCommand`.
- **Configuración > Apariencia**: «Mostrar notificación de actualización» (Desactivado / Mostrar notificación / Abrir registro de cambios; por defecto Abrir registro) y «CSS Personalizado» (avanzado). Al actualizar la extensión se notifica «¡Actualizado a la versión X!» (clic → novedades) o se abre directamente el registro de cambios (Acerca de). El CSS se guarda en `settings.userCss` y se aplica al gestor y al popup (`#sd-user-css`).
- **Configuración > Actualización de Userscript**: «No me preguntes por actualizaciones de scripts sencillas» (activado por defecto) y «Ocultar notificación después de» (Nunca, 15/30 s, 1/5 min, 1 h; por defecto 1 minuto). Las actualizaciones sencillas se instalan solas si «Instalación automática» y el silencio están activos; las complejas (nuevos permisos, dependencias o patrones) quedan pendientes con notificación. La notificación respeta «Mostrar notificación de actualización» y se auto-cierra según «Ocultar notificación después de».
- **Ajustes serializados**: las escrituras de ajustes en el service worker se encadenan para que varios cambios seguidos (p. ej. varias casillas) no se pisen entre sí.
- Pruebas: `blood check` + **60** tests Blood; `validate.mjs` **422**; nueva UI 2.25 (**50**); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16), UI 2.23 (30) y UI 2.24 (57) en verde.

## Bloodmonkey 2.24: Editor estilo Tampermonkey 5.5.1 (Configuración > Editor, temas, keymaps y guardado) con Blood 3.0.0

- **Núcleo Blood 3.0.0** (`wasm/core.wasm` recompilado, 55 tests): nuevo `blood/editor.blood` con:
  - `OP_EDITOR_PREFS` (32) → `Core.editorPrefs(...)`: normaliza las 19 preferencias del editor (tema, zoom, mapeo de teclas, ancho de sangría, tamaño de tabulador, sangrar con, modo de tabulador, resaltado de coincidencias, editor mejorado, ajuste de línea, volver a sangrar al escribir, guardar al perder el enfoque, sin diálogo de confirmación, resaltar espacios finales, eliminar espacios al final, comprobación de sintaxis automática, tamaño máximo, linter personalizado y autocompletado) con valores permitidos y predeterminados de Tampermonkey.
  - `OP_EDITOR_OPTS` (33) → `Core.editorOpts()`: listas de temas, zoom, mapeos de teclas, anchos (1–11), sangría, modos de tabulador y resaltado.
  - i18n: 27 cadenas nuevas es→en para la tarjeta Editor (229 entradas en total).
- **Configuración > Editor** (solo modo avanzado, como Tampermonkey 5.5.1): *Habilitar editor mejorado*, *Tema* (Predeterminado, Monokai, Solarized, MDN-like, Eclipse, RailsCasts, ZenBurn y Claude propio), *Tamaño de fuente* (zoom 50/70/80/90/100/110/120/150% sobre la fuente de Apariencia), *Mapeo de teclas* (Windows, VSCode→Sublime, Sublime Text, Emacs, Vim), *Ancho de sangría* y *Tamaño de tabulador* (1–11), *Sangrar con* (Pestañas/Espacios), *Modo de tabulador* (Clásico/Inteligente/Sangría), *Resaltar coincidencias de selección* (Cursor/Encendido/Apagado), *Ajuste de línea*, *Volver a sangrar al escribir*, *Guardar contenido cuando el editor pierde el enfoque*, *No mostrar diálogo de confirmación al guardar*, *Resaltar espacios finales*, *Eliminar espacios en blanco al final de las líneas modificadas*, *Comprobación de sintaxis automática al escribir*, *Tamaño máximo de la comprobación de sintaxis automática*, *Configuración de Linter Personalizada* y botón *Guardar*. Las preferencias se guardan en `localStorage['sd-editor']` normalizadas por Blood (con migración de `sd-tab`/`sd-wrap`/`sd-autocomplete`); tabulación, ajuste de línea y autocompletado salen de Apariencia, que conserva Diseño UI (auto/claro/oscuro), Tamaño de fuente del editor (px), Servicio de Favicon y plantilla.
- **CodeMirror 5.65.16**: vendorizados los temas `monokai`, `solarized`, `mdn-like`, `eclipse`, `railscasts`, `zenburn` y el tema propio `claude` (`vendor/codemirror/theme/claude.css`); keymaps `sublime`, `emacs`, `vim`; addons `trailingspace` y `match-highlighter`. *Tema Predeterminado* sigue al tema de la interfaz (`default` en claro, `material-darker` en oscuro). `Ctrl+S`/`Cmd+S` y `Ctrl+Espacio` se mantienen; `Tab`/`Shift-Tab` respetan «Sangrar con», «Ancho de sangría» y «Modo de tabulador».
- **Guardado**: si «No mostrar diálogo de confirmación al guardar» está desactivado, *Guardar* pide confirmación (`¿Guardar los cambios de «…»?`); «Guardar contenido cuando el editor pierde el enfoque» guarda al salir del editor; «Eliminar espacios al final de las líneas modificadas» limpia las líneas tocadas antes de guardar; la comprobación automática al escribir respeta el interruptor y el tamaño máximo, pero guardar sigue validando siempre la sintaxis JS con Acorn.
- **Editor básico**: con «Habilitar editor mejorado» desactivado se muestra un `textarea` plano visible (`#sourceEditor.is-basic`) sincronizado con el borrador; al volver a CodeMirror se conserva lo editado.
- Pruebas: `blood check` + **55** tests Blood; `validate.mjs` **406**; nueva UI 2.24 (**57**); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16), UI 2.22 (16) y UI 2.23 (30) en verde.

## Bloodmonkey 2.23: Configuración avanzada estilo Tampermonkey (Menú de Acciones, Externos, Servicio de Favicon y más) con Blood 2.9.0

- **Núcleo Blood 2.9.0** (`wasm/core.wasm` recompilado, 54 tests): nuevo `blood/config.blood` con:
  - `OP_FAVICON_URL` (27) → `Core.faviconUrl(provider, site, size)`: URL del favicon para Google (`https://www.google.com/s2/favicons?sz=…&domain=…`) y DuckDuckGo (`https://icons.duckduckgo.com/ip2/…ico`); «Nativo» devuelve `""` y el glue usa la API `_favicon` de Chromium.
  - `OP_BADGE_TEXT` (28) → `Core.badgeText(mode, running, uniqueRunning, totalRuns, paused)`: texto de la insignia según el modo (desactivado, sin texto, todas las ejecuciones, en ejecución, únicos en ejecución) y pausa global.
  - `OP_EXT_DUE` (29) → `Core.extDue(intervalMs, lastMs, nowMs)`: ¿toca refrescar `@require`/`@resource`? (0 Nunca, 1 Siempre, o milisegundos).
  - `OP_POPUP_ORDER` (31) → `Core.popupOrder(mode, records)`: orden del menú de acción (automático, posición, nombre, habilitado) con ordenación estable.
  - i18n: 20 cadenas nuevas es→en (Favicon service, Native, Action Menu, Hide disabled scripts, Columns, Userscript order, Icon badge info/color, Externals, Update interval, Always/Never/Weekly/Every Month, etc.).
- **Configuración → Apariencia**: «Servicio de Favicon:» (Nativo por defecto, Google, DuckDuckGo); los avatares del Studio y del popup prueban `@icon` → proveedor externo → `_favicon` nativo como respaldo.
- **Configuración → Menú de Acciones** (modo avanzado): «Ocultar scripts deshabilitados», «Columnas:» (1/2/3), «Orden de userscript:» (Automático/Posición/Nombre/Habilitado), «Información de la insignia del icono:» (Desactivado/Sin texto/Todas las ejecuciones/En ejecución/Únicos en ejecución) y «Color de la insignia del icono:» (hex, por defecto `#ee3131`).
- **Insignia del icono** (`background.js`): `updateBadge` calcula el texto con `Core.badgeText` (modo «todas» suma las ejecuciones totales de `stats`), aplica el color configurado y se refresca al registrar una ejecución (`SD_SCRIPT_RUN`).
- **Configuración → Externos** (modo avanzado): «Intervalo de Actualización:» Siempre / Cada Día / Cada Semana / Cada Mes / Nunca. En actualizaciones (`applyUpdate` → `saveScript` con `fromUpdate`), si las URLs de `@require`/`@resource` no cambiaron y `Core.extDue` dice que no toca refrescar, se reutilizan los recursos guardados (`externalsFetchedAt`).
- **Configuración → Actualización de Userscript**: casilla «Actualizar scripts deshabilitados» (`settings.updateDisabled`); las comprobaciones automáticas ya no omiten los scripts deshabilitados si está activa; «Instalación automática» aplica las actualizaciones encontradas en comprobaciones automáticas y notifica el resultado.
- **Búsqueda de Userscript**: valor `action_menu` como Tampermonkey (se mantiene el alias `action` al normalizar).
- **Popup**: oculta los scripts deshabilitados si se pide, aplica el orden elegido con `Core.popupOrder`, muestra la lista en 1/2/3 columnas (`data-cols`) y usa el favicon del proveedor configurado.
- Pruebas: `blood check` + **54** tests Blood; `validate.mjs` **383**; nueva UI 2.23 (**30**); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19), UI 2.21 (16) y UI 2.22 (16) en verde.

## Bloodmonkey 2.22: Ayuda estilo Tampermonkey (Mapeo de teclas), Búsqueda de Userscript y fila «Buscar nuevos scripts…» en el popup (Blood 2.8.0)

- **Núcleo Blood 2.8.0** (`wasm/core.wasm` recompilado, 53 tests): nuevo `blood/help.blood` con:
  - `OP_HELP` (25) → `Core.keymap('windows', lang)`: tabla de 34 atajos del editor (Alt-Up/Down, Ctrl-Space, F2…F8, Ctrl-S…) en español e inglés para la pestaña Ayuda.
  - `OP_SEARCH_URL` (26) → `Core.searchUrl(provider, query)`: URL de búsqueda de usuarioscripts con el texto codificado (Greasy Fork / OpenUserJS).
- **Ayuda como Tampermonkey 5.5.1**: primera tarjeta «Editor» con «Mapeo de teclas *windows*» y la tabla de atajos (teclas alineadas a la derecha, columna de descripción), generada desde Blood y regenerada al cambiar de idioma; debajo siguen los bloques de Atajos de teclado, Ayuda y funcionamiento y Acerca de (versión real y Blood).
- **Configuración → Búsqueda de Userscript**: tarjeta nueva con «Integración de Búsqueda de Userscript:» y las 4 opciones de Tampermonkey (Desactivado / Al hacer clic / En el menú de acción / Añadir al texto de la insignia del icono), guardada en `settings.userSearch`.
- **Popup**: nueva fila «Buscar nuevos scripts…» (33px, icono de lupa) como el popup de Tampermonkey 5.5.1; abre Greasy Fork en una pestaña nueva y se oculta cuando la integración está en «Desactivado».
- **i18n**: nuevas cadenas traducidas en Blood (Userscript Search, Userscript Search integration, Disabled / On click / In the action menu / Add to icon badge text, Search for new scripts…, Key map, Keyboard shortcuts, Help and how it works).
- Pruebas: `blood check` + **53** tests Blood; `validate.mjs` **373**; nueva UI 2.22 (**16**); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20), UI 2.19 (19) y UI 2.21 (16) en verde.

## Bloodmonkey 2.21: i18n (Idioma) en el núcleo Blood 2.7.0 — interfaz en español e inglés

- **Núcleo Blood 2.7.0** (`wasm/core.wasm` recompilado, 52 tests): nuevo `blood/i18n.blood` con `OP_I18N` (24) → `Core.translate(lang, text)` (con caché en `core.js`). La clave es el texto original en español y el catálogo (172 entradas) traduce al inglés; si no hay traducción o el idioma es `es`, devuelve el texto tal cual.
- **Selector «Idioma:» en Configuración → General** (como Tampermonkey): `Español` (por defecto), `English` y `Automático (navegador)`; se guarda en `localStorage` (`sd-lang`) y se aplica al instante sin recargar.
- **Interfaz traducida**: pestañas (Installed userscripts / Settings / Utilities / Help), cabecera de la tabla (Enabled, Name, Version, Size, Sites, Features, Homepage, Last updated, Actions), barra de filtro y orden (All / Enabled / Disabled / With update, All tags, Most executed…), acciones masivas, Configuración (General, Appearance, Tags, Script Update, Security, MCP integration, WebDAV sync y sus etiquetas/opciones), Utilidades (General, Cloud, Import from file, Zip, File, Import from URL, Userscripts, Trash), editor (subpestañas Editor/Settings, menú File/Edit/Selection/Search/Go to/Developer y sus entradas, Configuración del script: Details/General/Script tags y filas Size/Last updated/Executions), estado vacío y **popup** (Enabled y menú rápido).
- La traducción se aplica recorriendo los nodos de texto y atributos (`placeholder`, `title`, `aria-label`) de las zonas estáticas, recordando el texto original para poder volver a español; los textos dinámicos propios usan `tr()`. Los avisos toast y la burbuja de Tam siguen en español (pendiente de la próxima pasada de i18n).
- Pruebas: `blood check` + **52** tests Blood; `validate.mjs` **371**; nueva UI 2.21 (**16**: cambio es→en en Studio/editor/ajustes/utilidades/popup, persistencia y vuelta a es); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21), UI 2.16 (20) y UI 2.19 (19) en verde.

## Bloodmonkey 2.20: sitios de cada script en Blood 2.6.0, menos repintados y revisión de la 2.19

- **Núcleo Blood 2.6.0** (`wasm/core.wasm` recompilado, 51 tests): nuevo `blood/sites.blood` con `OP_SITES` (23) → `Core.parseSites(patterns)`: analiza los patrones `@match`/`@include` de un script (comodines `*`, subdominios `*.`, puertos, usuario, `<all_urls>`, `*://*/*`, regex `/.../` con dominio, deduplicación por dominio ignorando `www.`) y devuelve `{ sites: [{ host, hostname, site, pattern }], wildcard, total }`. El Studio lo usa en `siteListFor` (columna Sitios, avatares y conteo de sitios) con caché por script; el analizador JS queda como respaldo si no hay WASM.
- **Menos repintados (más velocidad)**: `renderList()` calcula una firma de todo lo que afecta a las filas (scripts, filtros, selección, actualizaciones y ejecuciones) y **no reconstruye el DOM si nada ha cambiado**; un cambio de `chrome.storage` ajeno a la lista conserva los nodos existentes.
- **Ctrl+K más seguro**: mientras hay un script abierto en el editor ya no cierra el editor ni cambia de vista; en la lista o en Configuración/Utilidades/Ayuda abre Userscripts instalados y enfoca la búsqueda.
- **Revisión**: doble comprobación de ids únicos en `manager.html` (sin duplicados), pruebas de `parseSites`, de la columna Sitios generada desde Blood, del ahorro de repintados y de Ctrl+K con el editor abierto (UI 2.19 ampliada a **19** comprobaciones).
- Pruebas: `blood check` + **51** tests Blood; `validate.mjs` **370**; UI 2.19 (**19**); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21) y UI 2.16 (20) en verde.

## Bloodmonkey 2.19: más rápido y con mejoras sobre Tampermonkey (filtro/orden y filas en Blood 2.5.0)

- **Núcleo Blood 2.5.0** (`wasm/core.wasm` recompilado, 50 tests): nuevo `blood/filter.blood` con dos operaciones nuevas expuestas en `core.js`:
  - `OP_FILTER_SORT` (18) → `Core.filterSort(records, opts)`: aplica en una sola llamada al WASM la búsqueda de texto (nombre, descripción, namespace, etiquetas y patrones), el filtro de estado (todos/activados/desactivados/con actualización), el **filtro por etiqueta** y el orden (nombre, actualización, habilitado, sitios, versión, tamaño y **ejecuciones**), con selección estable. Antes se hacía con `filter` + `sort` + `localeCompare` en JS en cada repintado.
  - `OP_ROW_INFO` (19) → `Core.rowInfo(script, now)`: calcula de una vez tamaño legible (`476 B`, `1.50 KB`), tiempo relativo (`1 min`), insignias de Funciones (`lock`, `star`, `db`, `net`) y tipo de Sitio (`all`, `https`, `mixed`, `none`). El Studio pasa de 3 llamadas al WASM por fila a 1.
  - Respaldo JS equivalente en `core.js` si el WASM no está disponible.
- **Mejoras sobre Tampermonkey en la lista**:
  - Selector **«Todas las etiquetas»** en la barra de filtro (filtra por `#tag` de cabecera o propias).
  - Nuevo orden **«Más ejecutados»** (estadísticas de ejecución).
  - Atajo **Ctrl+K / Ctrl+P** para abrir Userscripts instalados, desplegar el filtro y enfocar la búsqueda; **Escape** limpia la búsqueda.
- **Corrección**: el botón «Abrir página de extensiones» de Utilidades tenía un `id` duplicado con el del banner y no hacía nada; ahora usa `openExtensions2` y abre la página de extensiones.
- Pruebas: `blood check` + **50** tests Blood; `validate.mjs` **369**; nueva prueba UI 2.19 (**14**); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21) y UI 2.16 (20) en verde.

## Bloodmonkey 2.18: clon 1:1 de la interfaz de Tampermonkey 5.5.1 (marca Tampermonkey) y presentación en Blood 2.4.0

- **Marca Tampermonkey en toda la UI**: cabecera con el logo (cuadrado blanco y ojos verdes), wordmark `Tampermonkey®`, «por Jan Biniok» con iconos sociales, `v5.5.1` y marca de agua; manifest `name/short_name: Tampermonkey` (versión real 2.18.0), `GM_info.scriptHandler = 'Tampermonkey'`, popup y página de instalación con la misma marca. Se conservan `worldId: scriptdeck`, prefijo `sd-`, `__scriptdeck_gm__` y `scriptdeck-backup`.
- **Lista de scripts medida de la extensión real** (capturas y estilos calculados de Tampermonkey 5.5.1 en Brave): pestañas negras con botón `+` y orejas curvas, cabecera de tabla de 51px con embudo, filas blancas de 44px separadas 5px, columnas exactas (selección, `#`, Habilitado con interruptor azul, Nombre, Versión sin «v», Tamaño, Sitios con favicons/globo/candado, Funciones con candado/estrella/monedas, Página de inicio con casa, Última actualización relativa «0 min / 9 min / 2 h», Acciones con editar y eliminar). La barra masiva solo aparece al seleccionar y la tabla vacía muestra las dos filas clásicas.
- **Editor como Tampermonkey**: pestaña propia «Editar - Nombre versión ×» en la barra, cabecera con icono/título/autor, subpestañas Editor/Configuración, barra de menús gris `#d3d3d3` (Archivo, Editar, Selección, Buscar, Ir a, Desarrollador) con Lín/Col, CodeMirror a pantalla completa con métricas reales (13.26px, canal 55px, comentarios ámbar) y las opciones del script movidas a la subpestaña Configuración (Detalles, General, Etiquetas de script, Almacenamiento GM, Metadatos).
- **Configuración y Utilidades en filas de 3 columnas** como Tampermonkey y modo Novato por defecto: General, Apariencia, Etiquetas, Actualización de Userscript, Seguridad (+ MCP y WebDAV en Avanzado); Utilidades con General (qué incluir en el respaldo), Nube (WebDAV + exportar/copias/revocar token), Importar desde archivo, Zip (exportación `.zip` real sin compresión), Archivo, Importar desde URL (+ Userscripts y Papelera en Avanzado).
- **Página de instalación oscura** de Tampermonkey (cabecera ámbar, pestaña Instalar, tabla NOMBRE/AUTOR/DESCRIPCIÓN/FUENTE/INCLUIR, aviso de seguridad, pestaña Código fuente, botones Instalar/Cancelar) y **bot de servicio «Tam»** con burbuja de consejos y mascota en la esquina inferior derecha.
- **Núcleo Blood 2.4.0** (`wasm/core.wasm` recompilado, 48 tests): nuevo `blood/ui.blood` con `OP_REL_TIME` (15), `OP_FUNC_BADGES` (16) y `OP_SITE_KIND` (17) expuestas en `core.js` como `relTime`, `funcBadges` y `siteKind`, usadas por el Studio para la última actualización relativa y las insignias de Funciones/Sitios (con respaldo JS).
- Pruebas: `blood check` + **48** tests Blood; `validate.mjs` **365**; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21) y UI 2.16 (20) en verde.

## Bloodmonkey 2.17: lógica de UI en el núcleo Blood 2.3.0 (WASM)

- **Blood 2.3.0** (recompilado `wasm/core.wasm`, 45 tests Blood en verde) con un módulo nuevo `blood/hosts.blood` y operaciones nuevas (`OP_PARSE_HOSTS` … `OP_MERGE_TAGS`) expuestas por `core.js`:
  - `normalize_host` / `parse_host_list`: normalización de dominios (minúsculas, sin esquema/ruta/usuario/puerto/`*`, sin puntos sobrantes) para la lista negra.
  - `hosts_block` / `host_in_list`: coincidencia exacta o de subdominio (con límite de punto) contra la lista negra.
  - `pattern_host`: extrae el host de un patrón `@match` (`*://*.twitch.tv/*` → `twitch.tv`).
  - `filter_matches_text`: filtra patrones vetados (usado al planificar registros).
  - `parse_tags` / `merge_tags_text`: etiquetas normalizadas y unión deduplicada cabecera + usuario.
- **`@run-at context-menu` y `document-body` ahora en Blood**: `meta.blood` los valida y normaliza (`context-menu`, `document_body`, sin avisos falsos) y `plan.blood` omite los `context-menu` del auto-registro y mapea `document_body` → `document_start`.
- **Glue JS adelgazado**: el service worker (`parseBlacklistHosts`, `isHostBlocked`, `managedPatternHost`, `filterMatchesByPolicy`, `mergedTags`, normalización de etiquetas) y el Studio (`Core.normalizeTags`) delegan en el núcleo Blood, con respaldo JS si el WASM no está disponible. Se limpian además los registros en memoria (comandos de menú, audio, mensajería) al eliminar un script.
- Pruebas: `blood check` + **45** tests Blood; `validate.mjs` **365**; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21) y UI 2.16 (20) en verde.

## Bloodmonkey 2.16: Seguridad (lista negra), Etiquetas del sistema, pausa global y menú desplegable del editor

- **Configuración → Seguridad**: **lista negra de dominios** del usuario (uno por línea o separados por comas; admite `*.dominio`). Ningún userscript se registra ni se ejecuta en esos dominios (en scripts mixtos solo se registran los dominios permitidos); se combina con `blockedHosts` de la política gestionada y afecta al registro, al badge y a la puerta de `@include` regex. Guardar re-sincroniza al momento.
- **Configuración → Etiquetas**: **etiquetas del sistema** con chips de colores (como TM), añadir con Enter/botón, quitar con `×` y guardar; se usan como sugerencias (`datalist`) en las etiquetas de cada script.
- **Pausa global «Habilitado»** (como el toggle del popup de TM): fila **Habilitado ✓** en el popup que activa/pausa *todos* los usuarioscripts (ajuste `globalEnabled`); al pausar se dan de baja todos los registros de `chrome.userScripts` y el Studio muestra la barra **«Userscripts en pausa»** con botón **Reanudar scripts**.
- **Editor con barra de menú desplegable** como Tampermonkey: **Archivo** (Guardar Ctrl+S, Descartar cambios, Eliminar, Cerrar), **Editar** (Deshacer, Rehacer, Cortar, Copiar, Pegar, Seleccionar todo, Alternar comentario), **Búsqueda** (Buscar, Buscar siguiente/anterior, Reemplazar…) y **Líneas** (sangría, mover línea arriba/abajo, eliminar línea, unir líneas, auto-indentar), con submenús, atajos visibles y comportamiento de barra de menús (pasar el ratón con uno abierto cambia de menú); el indicador muestra **lenguaje + Lín/Col** en vivo.
- Pruebas: `validate.mjs` **361**; nueva UI 2.16 **20/20**; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14) y UI 2.15 (21) en verde.

## Bloodmonkey 2.15: más UI/UX de Tampermonkey (orden por más columnas, modo de configuración, menú del popup y orejas de pestaña)

- **Tabla**: cabeceras ordenables también para **Habilitado**, **Versión** (comparación numérica real: 1.2.0 < 1.10.0 < 2.0.0) y **Tamaño**, con flechas ▴/▾; nuevas opciones «Versión» y «Tamaño» en el selector de orden.
- **Modo de configuración** (como Tampermonkey): selector **Novato / Principiante / Avanzado** en *Configuración → General* (persistido en `sd-config-mode` y aplicado al recargar). En Novato/Principiante se ocultan las secciones avanzadas (Integración MCP, Sincronización WebDAV y plantilla); en Avanzado se ve todo (por defecto Avanzado para no esconder funciones).
- **Pestañas**: orejas curvas `::before`/`::after` en la pestaña activa, como las pestañas de Tampermonkey.
- **Estado vacío**: filas centradas «No hay ningún script instalado» y enlace «Obtener algunos scripts…» (abre Utilidades con el cuadro de URL), como TM.
- **Popup**: **menú rápido estilo Tampermonkey** debajo de la lista con filas de 33px e iconos: *Buscar actualizaciones de usuarioscripts* (muestra el resultado en el pie), *Crear un nuevo script…* (`manager.html?action=new`, abre el editor en borrador), *Utilidades ›* (`?view=utilities`), *Panel de control* y *Ayuda* (`?view=about`). El Studio lee `?view=` y `?action=new` al arrancar.
- Pruebas: `validate.mjs` **356**; nueva UI 2.15 **21/21**; UI 2.12 (22/22), UI 2.13 (14/14) y regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37) en verde.

## Bloodmonkey 2.14: filas compactas y detalles finales de la UI de Tampermonkey

- **Lista de usuarios como la tabla real de Tampermonkey 5**:
  - Filas **compactas de una línea** (como TM): la descripción, los metadatos y las etiquetas ya no ocupan espacio en la fila; se muestran en el **tooltip** de la fila. Los estados (`BODY`, `CTX`, `GES`, `↑` actualización disponible) pasan a la columna **Funciones** junto a `GM`, `NET`, `↻`, `REQ`, `.*`.
  - **Embudo en la cabecera** de la tabla (primera columna, como TM): al pulsarlo se despliega la barra de búsqueda/orden/filtro y se enfoca el buscador (la barra queda oculta por defecto).
  - Anchos de columna ajustados (`Versión`, `Tamaño`, `Página de inicio`, `Última actualización`, `Acciones`) con ocultación adaptativa en ventanas estrechas.
  - Pestaña renombrada a **Configuración** (como TM) y **sin contador visible** en la pestaña (el número sigue en el DOM para las pruebas); wordmark **Bloodmonkey®** en la cabecera.
  - Estado vacío centrado estilo TM («No hay scripts instalados…»).
- **Popup**: filas compactas de estilo menú de Tampermonkey (icono + nombre + versión + casilla; descripción y chips quedan en el DOM para accesibilidad/pruebas pero no ocupan espacio); los botones de comando y «Ejecutar en esta página» siguen visibles.
- Pruebas: `validate.mjs` **352**; UI 2.13 (14/14), UI 2.12 (22/22) y regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37) en verde.

## Bloodmonkey 2.13: todas las vistas de Tampermonkey (columnas completas, Ajustes por secciones, tema automático y Ayuda)

- **Tabla de usuarios con las columnas de Tampermonkey 5**: `#`, selección, `Habilitado`, icono, `Nombre`, **`Versión`**, **`Tamaño`** (B/KB/MB del código), `Sitios`, **`Funciones`** (insignias `GM`, `NET`, `↻` actualizaciones, `REQ`, `.*` regex con tooltip), **`Página de inicio`** (globo-enlace al `@homepageURL`/`@website`), `Última actualización` y `Acciones`. Las columnas secundarias se ocultan de forma adaptativa en pantallas estrechas. `summary` incluye ahora `size`.
- **Ajustes organizados como Tampermonkey**: secciones **General**, **Actualización de Userscript** (con su propio botón Guardar), **Apariencia y editor**, **Integración MCP** y **Sincronización WebDAV**.
- **Tema Automático (sistema)**: nueva opción *Automático (sistema)* en *Tema* (como «Diseño: Predeterminado» de TM): sigue `prefers-color-scheme` en vivo (cabecera verde en claro, ámbar en oscuro) sin recargar; el botón de la cabecera fija un tema explícito. Por defecto sigue en claro clásico.
- **Pestaña Ayuda** (antes «Acerca de») con tres bloques estilo TM: *Acerca de* (versiones y permisos), *Atajos de teclado* y *Ayuda y funcionamiento*.
- Pruebas: `validate.mjs` **348**; nueva UI 2.13 **14/14**; UI 2.12 **22/22**; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35) y 2.9 (37).

## Bloodmonkey 2.12: más UX de Tampermonkey (selección múltiple, orden por cabecera, barra de menú del editor)

- **Tabla de usuarios estilo Tampermonkey**:
  - Columna **#** con el número de fila y **casilla de selección por fila** + **seleccionar todo** en la cabecera.
  - **Cabeceras ordenables** (`Nombre`, `Sitios`, `Última actualización`) con flechas ▴/▾ al hacer clic; también se añade «Número de sitios» al selector de orden.
  - **Barra de acciones masivas** debajo de la tabla: «Aplicar esto a todos los scripts seleccionados: [Habilitar / Deshabilitar / Exportar / Eliminar] [Aplicar]», con contador de seleccionados. Exportar descarga un respaldo JSON (`bloodmonkey-seleccionados.json`); Eliminar respeta la papelera y la política gestionada; Habilitar/Deshabilitar usan `SD_TOGGLE`.
  - **Botón de filtro (embudo)** que enfoca el buscador; filas seleccionadas resaltadas en amarillo como en TM.
- **Editor**: **barra de menú** gris `#d3d3d3` (como `.editormenu` de TM; `#a9a9a9` en oscuro) con *Guardar, Deshacer, Rehacer, Buscar, Reemplazar* e indicador «CodeMirror · lenguaje»; *Reemplazar* abre el diálogo de búsqueda/reemplazo de CodeMirror.
- Pruebas: `validate.mjs` 345; nueva UI 2.12 **22/22**; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35) y 2.9 (37).

## Bloodmonkey 2.11: réplica fiel de la interfaz de Tampermonkey 5

Tras analizar la extensión real (Tampermonkey 5.5.1: su `style.css`, su DOM y capturas reales en Brave headless, en claro y oscuro), el Studio se ha rehecho para parecerse de verdad a Tampermonkey:

- **Cabecera**: barra verde `#056b00` (ámbar `#855f16` en oscuro) con marca de agua repetida del logo, wordmark grande a la izquierda y versión; botones de utilidades translúcidos a la derecha.
- **Pestañas**: barra **negra** con las pestañas alineadas a la derecha (`radio 6px 6px 0 0`), botón **+** cuadrado para nuevo script, activa del color de la página (`#eeeeed` claro / `#2a2a2a` oscuro) y el resto `#555` / `#363636` como Tampermonkey.
- **Lista de usuarios**: tabla blanca a todo el ancho con cabecera `Habilitado · Nombre · Sitios · Última actualización · Acciones`, casillas nativas (azul en claro, dorada en oscuro), icono, nombre en azul, versión, descripción, metadatos, favicons en su columna, fecha y acciones; hover con degradado superior `#eeeeec` (claro) / `#855f16` (oscuro) y fila seleccionada amarilla (`rgba(255,238,139,.6)`), como en TM.
- **Ajustes, Utilidades y Acerca de**: bloques blancos a todo el ancho separados por huecos de 5px `#eeeeed` (oscuro `#323231` con borde `#2a2a2a`), título de sección en columna izquierda y formularios en dos columnas con controles nativos (inputs/selects blancos, botones grises nativos, checkboxes con el color de acento).
- **Editor**: bloque blanco con barra de título y pestañas *Editor / Ajustes* minimalistas, CodeMirror a todo el ancho en tema claro (oscuro en oscuro).
- **Popup**: filas planas con separadores (blanco o `#323231` según el tema del sistema, como TM), sin cabecera oscura, casillas nativas, chips y pie fijo.
- **Página de instalación**: cabecera verde con marca de agua, fondo `#eeeeed`, bloque blanco y botones nativos.
- Se conservan todos los IDs/ganchos y funcionalidades; el tema oscuro se activa con el botón de la cabecera o en *Ajustes → Tema* (por defecto claro).

## Bloodmonkey 2.10: interfaz clásica estilo Tampermonkey

- **Studio (gestor) rediseñado con la estética clásica de Tampermonkey** (tema claro por defecto; el tema oscuro sigue disponible y se cambia con el botón de la cabecera o en *Ajustes → Tema*):
  - Cabecera oscura con logo, nombre y versión; barra de pestañas clásica (*Userscripts instalados / Ajustes / Utilidades / Acerca de*) con la activa en azul.
  - Lista tipo tabla: cabecera **ACTIVADO · SCRIPT · ACCIONES**, filas blancas con separadores, nombre del script en azul y negrita (como enlace), versión en etiqueta, descripción, metadatos, favicons de sitios y botones de editar/exportar/eliminar; interruptor clásico verde.
  - Vista de detalle con barra de título y pestañas *Editor* / *Ajustes*, editor CodeMirror en tema claro (oscuro en tema oscuro), paneles con cabeceras degradadas azul-gris para *Ajustes*, *Utilidades* y *Acerca de*, botones e inputs con aspecto clásico de escritorio.
  - Almacenamiento GM, etiquetas, tabla de metadatos, banners de política gestionada/permisos y toasts reestilizados al mismo look.
- **Popup, página de instalación y página de confirmación** con la misma estética clásica (cabecera oscura, lista blanca con nombres azules, interruptores y botones clásicos, pie fijo).
- Se conservan todos los IDs/ganchos de la interfaz y las funcionalidades previas; los E2E se actualizaron al tema claro por defecto (el botón de tema cambia a oscuro).
- Pruebas: `validate.mjs` 342; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35) y 2.9 (37).

## Bloodmonkey 2.9: `@include` regex, `@run-at document-body|context-menu` y revisión de interfaces

- **`@include` / `@exclude` con regex** (`/patrón/` o `/patrón/flags`): se pueden usar solos o combinados con `@match`. Chrome no acepta regex como match pattern, así que el script se registra con un patrón amplio (`*://*/*`) y una **puerta JS** generada en el código decide en tiempo de ejecución (comprueba los `@match` reales, los `@include` regex y los `@exclude` regex, y respeta `blockedHosts`). El badge, el popup, la lista *Sitios* (con heurística para sacar el dominio del regex) y la papelera de patrones lo tienen en cuenta; ya no se muestra el aviso de «no se evalúan».
- **`@run-at document-body`**: el script se registra en `document_start` y espera a que exista `document.body` (MutationObserver + `DOMContentLoaded`) antes de ejecutarse.
- **`@run-at context-menu`**: estos scripts **no se auto-registran**; se ejecutan a mano en la página activa desde el popup (**Ejecutar en esta página**) o desde el menú contextual de Bloodmonkey (submenú *Ejecutar: …*), usando `chrome.userScripts.execute` en el mundo correcto (`USER_SCRIPT` con `worldId: scriptdeck` y mensajería, o `MAIN`). Solo se ejecutan si la URL coincide y el script está activo.
- **Revisión de interfaces (capturas reales del Studio, popup y página de instalación, en oscuro y claro)**:
  - Corregido el contador «1 GM» que aparecía en scripts con `@grant none` (ahora solo cuenta APIs GM reales) y los scripts solo-regex ya no muestran «0 matches» sino «N regex».
  - La tira *Sitios* deduplica `www.dominio` con `dominio` (como Tampermonkey) y saca el dominio de los `@include` con regex (p. ej. `/^https:\/\/docs\.ejemplo\.org\//` → `docs.ejemplo.org`).
  - El popup ya no muestra scrollbar horizontal; la vista *Acerca de* actualiza permisos y estado real del roadmap.
  - Chips nuevos en Studio y popup para `context-menu`, `document-body` y `regex`.

## Bloodmonkey 2.8: iconos corregidos, editor de almacenamiento GM y despliegue gestionado

- **Iconos de sitio corregidos (patrones con subdominio comodín)**: los patrones habituales tipo `*://*.twitch.tv/*` o `https://*.youtube.com/watch*` se normalizan a `https://twitch.tv/` / `https://youtube.com/` (antes se generaba `https://.twitch.tv/`, un enlace y un `pageUrl` de favicon inválidos, así que el icono y el enlace de la mayoría de scripts reales fallaban). Afecta al avatar, a la tira *Sitios* y al popup; los patrones `file://`/no web ya no muestran el globo. El título del botón de la extensión también es ya «Bloodmonkey».
- **Editor/borrado de almacenamiento GM en el Studio** (*Ajustes del script → Almacenamiento GM*): además de ver la instantánea sincronizada, ahora puedes editar valores (en JSON), añadir claves nuevas y borrar claves. `SD_GM_WRITE` escribe en el `localStorage` real de una pestaña abierta del sitio (mundo MAIN vía `chrome.scripting.executeScript`), actualiza la instantánea del SW y avisa si no hay ninguna pestaña abierta de ese origen. Recarga la página para que el script lea los cambios.
- **Despliegue gestionado (`chrome.storage.managed`)**: nuevo `managed_schema.json` (declarado en el manifest) y `docs/MANAGED_POLICY.md`. Políticas: `settings` (ajustes forzados y bloqueados en el Studio), `forceScripts` (userscripts forzados con chip *gestionado*, no editables/desactivables/eliminables, que se instalan y actualizan solos y se retiran al salir de la política), `blockedHosts` (lista negra de dominios: ningún userscript se ejecuta en ellos; en scripts mixtos solo se registran los dominios permitidos), `disableScriptEditing` y `disableScriptDelete`. El Studio muestra un banner con la política activa.
- **Arreglo del refresco del Studio**: cualquier cambio en `chrome.storage.local` refresca el Studio con debounce (antes solo `scripts`/`gmValues`, lo que dejaba la papelera desactualizada al borrar) y `refreshState` vuelve a aplicar el layout (el editor vuelve a su estado vacío al eliminar el script seleccionado).
- Pruebas: `validate.mjs` 332 comprobaciones; E2E 2.7 ampliado 39/39 (iconos comodín, editor GM); E2E 2.8 política gestionada 35/35; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25) y WebDAV (13).

## Bloodmonkey 2.7: iconos de sitio, etiquetas, almacenamiento GM y plantilla

- **Marca Bloodmonkey**: la extensión pasa a llamarse **Bloodmonkey** (manifest, popup, Studio, página de instalación y `GM_info.scriptHandler`). Se mantienen sin cambios los identificadores internos (`worldId: "scriptdeck"`, prefijo `sd-`, claves `__scriptdeck_gm__:`/`scriptdeck-backup`) para no romper scripts ni respaldos existentes.
- **Icono de la página asociada (estilo Tampermonkey)**:
  - El avatar de cada script es un **enlace** que abre el sitio asociado (primer `@match`/`@include` con host real). Si el script tiene `@icon`, se usa ese icono; si no, el **favicon de la página** mediante la API `_favicon` de Chromium (permiso `favicon`), y si falla, la inicial.
  - Debajo de cada script hay una tira **Sitios** con un favicon-enlace por dominio asociado (deduplicado por dominio, máx. 8 + `+N`), con tooltip «Abrir host · patrón». Si el script aplica a toda la web (`<all_urls>`, `*://*/*`) se muestra un icono de globo. También en el popup.
  - Cómo lo hace Tampermonkey (revisado en su código, `src/options.js` → `createImagesFromScript` / `HtmlUtil.createFavicon`): la tabla de instalados tiene una columna **Sites** con un favicon por cada `@include`/`@match` (deduplicado por dominio, hasta 8 y luego `...`, globo `web.png` para comodines totales y `?` si no se puede analizar), con el patrón como `title`; aparte, el `@icon` (16 px) se muestra junto al nombre y el `@icon64` en la cabecera de detalles. Bloodmonkey replica esa idea con enlaces reales al sitio.
- **Etiquetas editables**: en *Ajustes del script* puedes escribir etiquetas propias (`userTags`) que se suman a las `@tag` de la cabecera y se muestran como chips `#etiqueta` en la lista y en la tabla de metadatos.
- **Visor de almacenamiento GM (solo lectura)**: el shim sincroniza una instantánea de `GM_setValue` por origen con el service worker (al iniciar y tras cada cambio, serializada en el SW para evitar carreras). En *Ajustes del script → Almacenamiento GM* ves origen → claves/valores; la instantánea se incluye en Exportar/WebDAV y se elimina al borrar definitivamente el script.
- **Plantilla personalizable**: en *Ajustes → Editor* puedes definir la plantilla que usa «+ Nuevo script» (por defecto la integrada de JavaScript).

## Integración MCP, WebDAV y Message Passing (2.6)

- **Bloodmonkey MCP** (`tools/scriptdeck-mcp.mjs`): servidor MCP por stdio (JSON-RPC, sin dependencias) + puente WebSocket local. Herramientas: `scriptdeck_get_connection_code`, `scriptdeck_list`, `scriptdeck_get`, `scriptdeck_put`, `scriptdeck_patch`, `scriptdeck_delete`, `scriptdeck_validate`, `scriptdeck_compile`. Flujo: el asistente llama a `scriptdeck_get_connection_code`, el usuario pega el código en **Studio → Ajustes → Integración MCP → Conectar** y la extensión (service worker) abre el WebSocket local; el código se guarda para reconectar. Configuración MCP de ejemplo:
  ```json
  { "mcpServers": { "scriptdeck": { "command": "node", "args": ["C:\\ruta\\Scriptdesk\\tools\\scriptdeck-mcp.mjs"] } } }
  ```
- **Sincronización WebDAV** (Ajustes → Sincronización WebDAV): URL del archivo JSON, usuario y contraseña/token (Basic auth). *Subir ahora* hace `PUT` del respaldo; *Descargar y fusionar* hace `GET`, importa scripts nuevos y actualiza los que tengan `updatedAt` más reciente sin tocar ajustes ni credenciales locales. Los respaldos/exportaciones **nunca incluyen secretos** (webdavUser/webdavPass/mcpCode) y al importar tampoco se aceptan del archivo.
- **Message Passing entre userscripts** (estilo Tampermonkey 5.6, solo scripts en sandbox `USER_SCRIPT`): `window.postMessage(data, 'tampermonkey:self')` (síncrono), `'tampermonkey:*'` (difusión al resto de instancias) o `'tampermonkey:<id>'` (directo, usando `event.source`); se recibe con `window.addEventListener('tampermonkey:message', ev => …)` con `ev.source` y `ev.data`. El SW registra cada instancia (script+documento) y enruta los mensajes entre pestañas y frames.

## Interfaz tipo Tampermonkey (2.5)

El Studio (`manager.html`) se reorganizó con la estructura y flujo de Tampermonkey **sin perder ninguna función previa**:

- **Pestañas principales**: *Userscripts instalados* (con contador), *Ajustes*, *Utilidades* y *Acerca de*.
- **Userscripts instalados**: buscador en vivo, orden (nombre / última modificación / activados primero) y filtro (todos / activados / desactivados / con actualización); cada fila muestra interruptor, icono/avatar, nombre + versión, descripción, mundo/lenguaje/matches/GM/ejecuciones/última actualización, chips de actualización pendiente / modificado local / `@antifeature`, y acciones (editar, exportar, eliminar).
- **Vista de detalle del script**: cabecera con volver, nombre, id y acciones (Guardar, Exportar, Eliminar) + pestañas **Editor** y **Ajustes**.
  - **Editor**: CodeMirror vendorizado (`vendor/codemirror/`, sin CDN) con resaltado JavaScript/CSS, numeración de líneas, coincidencia y autocierre de llaves, buscar/reemplazar (Ctrl+F), `Ctrl+S` para guardar, tabulación, autocompletado de directivas `@` y APIs `GM_*`/`GM.*` (al escribir `@` o con Ctrl+Espacio), chequeo de sintaxis con Acorn antes de guardar (indica línea/columna y bloquea el guardado si hay error), barra de herramientas (lenguaje, mundo, `@run-at`, activo, buscar updates), resumen de metadatos en vivo y mensajes.
  - **Ajustes del script**: tabla de metadatos completa (nombre, namespace, versión, autor, licencia, homepage, update/download URL, `@match`/`@include`/`@exclude`, `@grant`, `@connect`, `@require`, `@resource`, `@tag`, `@antifeature`, lenguaje, mundo), estadísticas de ejecución, origen, aviso de modificación local y permisos `@connect` revocables.
- **Ajustes globales**: recarga automática de pestañas, detección de URLs de userscript, búsqueda de updates al iniciar, intervalo y modo de papelera; además **Editor y apariencia**: tema oscuro/claro, tamaño de fuente, tabulación (2/4), ajuste de línea y autocompletado (se recuerdan en `localStorage`).
- **Utilidades**: nuevo userscript, importar archivos, instalar desde URL, buscar actualizaciones, exportar/importar respaldo JSON, papelera con restaurar/eliminar/vaciar y acceso a la página de extensiones.
- **Acerca de**: versiones de la extensión y del núcleo Blood, nº de scripts, permisos y resumen de funciones/roadmap.
- Avisos **toast** para acciones (guardar, activar/desactivar, importar/exportar, actualizaciones) y barras superiores para permisos `@connect` y actualizaciones pendientes.

## Editor (2.4)

- **Chequeo de sintaxis JavaScript** con **Acorn** vendorizado (`vendor/acorn.js`, sin CDN) antes de guardar: en TypeScript se transpila primero con Blood y se valida el JavaScript resultante. Si hay error se indica línea/columna y no se guarda.
- **Tema claro/oscuro** conmutable desde el botón *Tema* del Studio (se recuerda en `localStorage`).
- Plantillas JS / TypeScript / SCSS al crear scripts, tabulación con Tab, `Ctrl+S` para guardar, `@run-at` override y búsqueda de updates por script, barra de actualizaciones, papelera, ajustes y respaldo JSON en el propio Studio.

Añadido después (ver `docs/TAMPERMONKEY_PARITY.md`): editor CodeMirror con resaltado/autocompletado (2.24), i18n es/en (2.21–2.34), sync WebDAV y MCP propio (2.6) y despliegue gestionado (2.8).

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
docs/             banner del README
```

## Notas

- **No hay scripts fijos**: `tools/validate.mjs` comprueba que no existan `scripts/`, `meta/`, `main/`, `catalog.js` ni generador de catálogo en el repositorio.
- Los scripts se guardan solo en `chrome.storage.local` del navegador (con `unlimitedStorage` para scripts grandes como Streamline). No hay servidor propio ni telemetría.
- El puente opcional de Streamline hacia el mundo de la página (`window.TwitchPP`, que inyecta un `<script>` inline desde el mundo aislado) queda bloqueado por la CSP de MV3; el propio script lo tolera por diseño y el panel sigue operativo.
- Si el navegador no expone `chrome.userScripts` (interruptor sin activar), el Studio y el popup muestran un aviso con instrucciones y botones para abrir la página de extensiones, copiarlas o recargar Bloodmonkey.
- El repositorio es privado y no contiene credenciales ni rutas locales.

<p align="center"><sub>Bloodmonkey · Gestor dinámico de userscripts sobre Manifest V3 con núcleo Blood (WASM) para navegadores basados en Chromium</sub></p>
