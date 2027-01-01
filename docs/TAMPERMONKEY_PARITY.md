# ScriptDeck vs Tampermonkey — investigación y brechas para la paridad

> Investigación hecha el 2026-12-30 sobre la documentación oficial de Tampermonkey y sus repositorios públicos
> (`tampermonkey`, `tampermonkey-editors`, `tampermonkey-mcp`, `tamperdav`, `tampermonkey-i18n`,
> `tampermonkey-layout`, `utils`) comparada con ScriptDeck 2.1.0.
> Las referencias de versión (`v5.3+`, `v5.4+`, `v5.6+`…) son las que indica la documentación de Tampermonkey.

## 1. Resumen ejecutivo

ScriptDeck ya tiene la **base de ejecución** que hace falta en MV3 y que Tampermonkey llama
*UserScripts API Dynamic*: registro dinámico con `chrome.userScripts`, `document_start` real,
mundo aislado propio (`USER_SCRIPT`, `worldId: "scriptdeck"`) y mundo `MAIN` con puente, más un
gestor propio (Studio), metadatos/matching/planificador en Blood (WASM) y transpiladores
TypeScript/SCSS. Eso cubre el "núcleo duro" de un gestor de userscripts.

Para **igualar a Tampermonkey** faltan cuatro bloques grandes:

1. **Compatibilidad de APIs y directivas**: el namespace `GM.*` (promesas), `GM_registerMenuCommand`,
   `GM_notification`, `@resource` + `GM_getResource*`, `GM_addElement`, `GM_setValues/getValues/deleteValues`,
   `GM_getTab/saveTab/getTabs`, `GM_cookie`, `GM_audio`, `window.onurlchange/close/focus`,
   `GM_xmlhttpRequest` completo, mensajería entre userscripts (v5.6), `@connect` aplicado de verdad,
   `@sandbox`/`@unwrap`, `@run-in`, `@tag`, `@antifeature`, `@run-at document-body/context-menu`,
   `@include` con regex, SRI en `@require`/`@resource`.
2. **Ciclo de vida de los scripts**: página de confirmación de instalación (al abrir un `.user.js` o
   desde URL), actualizaciones automáticas (`@updateURL`/`@downloadURL`, alarmas, diff, notificación,
   "modified locally"), papelera/backups, exportar/importar (JSON/ZIP con storage y ajustes),
   ajustes por script (overrides, whitelist de `@connect`, visor de storage, estadísticas de ejecución).
3. **Experiencia de gestor**: editor con resaltado/autocompletado/chequeo de sintaxis/buscar-reemplazar
   y plantillas, dashboard con búsqueda/filtros/etiquetas/acciones en lote, ajustes globales
   (modo de configuración, temas, idioma), badge configurable, i18n (Tampermonkey tiene 40+ idiomas),
   notificaciones, menú contextual, recarga automática de pestañas al activar/desactivar.
4. **Integraciones**: sincronización (Google Drive, Dropbox, OneDrive, Yandex Disk, WebDAV/TamperDAV,
   Browser Sync), despliegue gestionado por `chrome.storage.managed`, editor externo (VS Code web/local
   vía *Tampermonkey Editors*) y **MCP** (Tampermonkey MCP: un asistente de IA puede listar, leer,
   crear, parchear y borrar scripts).

## 2. Qué es cada repositorio de Tampermonkey (fuentes)

| Repo | Qué contiene | Papel real |
| :--- | :--- | :--- |
| `Tampermonkey/tampermonkey` | Código fuente **hasta la v2.9** (después pasó a licencia propietaria). `src/background.js` (~234 KB: núcleo/SW, sync, updates), `content.js` (~48 KB), `environment.js` (~50 KB: implementación de `GM_*`), `parser.js` (metadatos), `compat.js`, `emulation.js`, `xmlhttprequest.js`, `syncinfo.js`, `fire.js`/`ask.js` (diálogos de instalación/actualización/preguntas), `options.js` (~106 KB: dashboard) + `action.js` (popup), `jslint.js` (chequeo de sintaxis), `curtain.js`. | Referencia de arquitectura histórica: background grande + content script que inyecta el sandbox; los `GM_*` viven en `environment.js`; el instalador/actualizador son páginas propias (`fire.html`, `ask.html`). |
| `Tampermonkey/tampermonkey-editors` | Extensión compañera en TypeScript + Vue 3 + webpack: `src/background` (websocket, config, `find_tm`), `src/tab/page` (monta un editor **VS Code for Web / vscode.dev** sobre File System Access API + OPFS/memoria), popup con "Open vscode.dev" o código de conexión para VS Code local. | Editor externo real: abre los scripts en VS Code (web o local) mediante el sistema de archivos virtual; también es el puente que usa el MCP. |
| `Tampermonkey/tampermonkey-mcp` | Servidor **MCP** (stdio o HTTP) + WebSocket local con código de conexión (`<puerto><token><echo>`). Herramientas: `tampermonkey_get_connection_code`, `tampermonkey_list`, `tampermonkey_get`, `tampermonkey_patch`, `tampermonkey_put`, `tampermonkey_delete` (put/delete requieren TM 5.6+ y Editors 1.0.6+). | Integración con asistentes de IA: leer/modificar/crear/borrar userscripts de Tampermonkey desde un agente. |
| `Tampermonkey/tamperdav` | Servidor Node "WebDAV-like" (`GET/HEAD/OPTIONS/PUT/PROPFIND/MKCOL/DELETE/SUBSCRIBE`): Tampermonkey sincroniza los scripts a `Tampermonkey/sync/<uuid>` y se pueden editar con editor externo (`find_script_in_meta.js` ayuda a localizarlos). | Sync con disco / WebDAV (autoalojado) y edición externa. |
| `Tampermonkey/tampermonkey-i18n` | Traducciones de la extensión: ~695 mensajes en 40+ locales (`en/messages.json` ~71 KB). | Inventario completo de funciones de UI: sync, trash, updates, sandbox, seguridad, editor, deployment, ajustes… |
| `Tampermonkey/tampermonkey-layout` | Hoja de estilos `default/darker.css` (tema oscuro del dashboard). | Temas visuales del panel. |
| `Tampermonkey/utils` | `requires/gh_2215_make_GM_xhr_more_parallel_again.js` (parche que se inyecta en `@require`). | Utilidades de build para scripts requeridos. |

Además se consultó la documentación oficial (`tampermonkey.net/documentation.php`: índice completo de
directivas y APIs; y secciones `GM_values`, `externals`, `connect`, `sandbox`, `run_in`, `run_at`,
`message_passing`, `content_script_api`, `deploying`, etc.).

Fuentes:
- https://www.tampermonkey.net/documentation.php (índice de directivas y APIs; secciones citadas)
- https://www.tampermonkey.net/faq.php
- https://github.com/Tampermonkey/tampermonkey (fuente hasta 2.9)
- https://github.com/Tampermonkey/tampermonkey-editors
- https://github.com/Tampermonkey/tampermonkey-mcp
- https://github.com/Tampermonkey/tamperdav
- https://github.com/Tampermonkey/tampermonkey-i18n (695 mensajes, locales `en`, `es`, `pt_BR`…)
- https://github.com/Tampermonkey/tampermonkey-layout
- https://github.com/Tampermonkey/utils

## 3. Lo que ScriptDeck 2.1.0 ya tiene

- **Ejecución dinámica** con `chrome.userScripts` (sin scripts empaquetados): almacenamiento en
  `chrome.storage.local`, plan Blood, `configureWorld({ messaging: true, worldId: "scriptdeck" })`,
  registro en `USER_SCRIPT` (aislado) o `MAIN` (con `bridge.js` fijo en ISOLATED), estilos CSS/SCSS con
  inyector `<style data-scriptdeck>`.
- **Núcleo Blood 2.1.0 (WASM)**: `OP_PARSE_META`, `OP_PLAN`, `OP_MATCH`, `OP_PATTERN_VALID`, `OP_LANGUAGES`,
  `OP_TRANSPILE_TS`, `OP_TRANSPILE_SCSS`, `OP_PASSTHROUGH`, `OP_VALIDATE`; 36 tests Blood, 203
  comprobaciones en `tools/validate.mjs`, E2E de 122 comprobaciones.
- **Studio** (`manager.html`): nuevo script, importar archivos, instalar desde URL, editor plano con
  selección de lenguaje (auto/JS/TS/SCSS/CSS) y mundo (auto/MAIN/aislado), resumen de metadatos en vivo,
  guardar/compilar, activar/desactivar, exportar el fuente y eliminar. `@require` se descarga y se guarda.
- **Popup**: lista de scripts instalados, coincidencias con la pestaña, toggles, recarga de pestaña,
  acceso al Studio, badge con el número de scripts activos que coinciden.
- **APIs** (shims): `GM_info`, `GM_getValue`, `GM_setValue`, `GM_deleteValue`, `GM_listValues`,
  `GM_addValueChangeListener`, `GM_removeValueChangeListener`, `GM_addStyle`, `GM_setClipboard`,
  `GM_openInTab`, `GM_download`, `GM_xmlhttpRequest` (básico), `unsafeWindow`.
- **Directivas**: `@name`, `@namespace`, `@version`, `@description`, `@author`, `@license`, `@homepage`,
  `@homepageURL`, `@supportURL`, `@downloadURL`, `@updateURL`, `@icon`, `@match`, `@include`, `@exclude`,
  `@exclude-match`, `@grant`, `@connect`, `@require`, `@resource` (se reconoce, no se descarga), `@run-at`
  (start/end/idle), `@noframes`, `@all-frames`, `@world`, `@inject-into`, `@language` (+ alias propios).
- **Idioma/UI**: español, un solo tema oscuro, sin i18n ni temas configurables.

## 4. Matriz de paridad

Leyenda: ✅ lo tenemos · 🟡 parcial · ❌ falta · ➖ no aplica / descontinuado en MV3 de Tampermonkey

### 4.1 APIs `GM_*` y `GM.*`

| Capacidad | Tampermonkey | ScriptDeck 2.1 | Estado |
| :--- | :--- | :--- | :--- |
| Namespace `GM.*` basado en promesas (`GM.getValue`, `GM.setValue`, `GM.xmlHttpRequest`, `GM.info`, `GM.addStyle`, `GM.notification`, `GM.openInTab`, `GM.download`, `GM.getResourceText/Url`, `GM.registerMenuCommand`, `GM.cookie`, `GM.audio`, `GM.getTab/saveTab/getTabs`, `GM.addElement`, `GM.log`, `GM.setClipboard`, `GM.addValueChangeListener`, `GM.setValues/getValues/deleteValues`) | Sí | No | ❌ (hoy solo existen los `GM_*` síncronos/clásicos) |
| `GM_setValues` / `GM_getValues` / `GM_deleteValues` (v5.3+) | Sí | No | ❌ |
| `GM_registerMenuCommand` / `GM_unregisterMenuCommand` (id, accessKey, autoClose, title, clickedFrame; menú en popup + menú contextual + fusión entre frames) | Sí | No | ❌ |
| `GM_notification` (details/onDone; tag, image, highlight, silent, timeout, url, onclick) | Sí | No | ❌ |
| `@resource` + `GM_getResourceText` / `GM_getResourceURL` | Sí | `@resource` se parsea pero no se descarga ni se expone | ❌ |
| `GM_addElement` (crea `<script>`/`<img>`/`<style>` saltando CSP de página) | Sí | No | ❌ |
| `GM_log` | Sí | No | ❌ |
| `GM_getTab` / `GM_saveTab` / `GM_getTabs` (objeto persistente por pestaña) | Sí | No | ❌ |
| `GM_cookie.list/set/delete` (permiso `cookies`, control por `@match`/`@include`) | Sí | No | ❌ |
| `GM_audio.setMute/getState/addStateChangeListener/removeStateChangeListener` (v5.4+) | Sí | No | ❌ |
| `window.onurlchange` (SPA), `window.close`, `window.focus` (con `@grant`) | Sí | No | ❌ |
| Mensajería entre userscripts (v5.6+: canal dedicado entre frames y pestañas del mismo perfil; solo scripts en sandbox) | Sí | No | ❌ |
| `GM_xmlhttpRequest` | Completo: `responseType` `arraybuffer`/`blob`/`json`/`stream`, `onprogress`/`onloadstart`/`onreadystatechange`, `responseXML`, `overrideMimeType`, `redirect`, `cookie`/`cookiePartition`, `binary`, `nocache`, `revalidate`, `user`/`password`, body `Blob`/`File`/`FormData`/`URLSearchParams`, `abort`, `GM.xmlHttpRequest` promesa | Básico: method/url/headers/data/texto/timeout/json/anon/abort, `onload`/`onerror`/`ontimeout`/`onabort`/`onreadystatechange` (solo final) | 🟡 |
| `GM_info` | `scriptHandler`, `version`, `scriptMetaStr`, `scriptUpdateURL`, `scriptWillUpdate`, `sandboxMode`, `isIncognito`, `downloadMode`, `userAgentData`, `script.{name,namespace,version,description,author,license?,grant,matches,includes,excludes,connects,resources,run-at,run-in,updateURL,downloadURL,supportURL,homepage,icon,antifeatures,options…}` | Subconjunto (`scriptHandler`, `scriptHandlerVersion`, `version`, `script.{name,namespace,version,description,matches,grants,runAt,noframes}`, `scriptMetaStr`) | 🟡 |
| `@connect` aplicado | Obligatorio: dominios permitidos (dominio, subdominio, `self`, `localhost`, IP, `*`); diálogo *Allow once / Always allow domain / Always forbid*; whitelist/blacklist por script y por usuario; comprueba URL inicial y final; `@connect *` habilita "Allow all domains" | Se parsea y se muestra el contador, **no se aplica** | ❌ |
| `unsafeWindow` | Sí (modos Raw/JavaScript) | Sí (en MAIN es `window`; en `USER_SCRIPT` es el `window` aislado del wrapper) | 🟡 |
| `GM_webRequest` / `@webRequest` | Experimental; **no disponible en MV3 5.2+** | No | ➖ |
| `@sandbox raw / JavaScript / DOM`, `@unwrap`, `@grant window.close/focus/onurlchange` | Sí (4.18+/4.20+) | Solo dos mundos (MAIN / USER_SCRIPT) sin `@sandbox`/`@unwrap` | ❌ |
| `@run-in normal-tabs / incognito-tabs` (v5.3+) | Sí (Firefox: containers) | No | ❌ |
| `@include` con regex `/…/` y globs `*` | Sí | Solo patrones válidos para Chrome (`@include` regex se ignora con aviso) | 🟡 |
| `@run-at` `document-body`, `context-menu` (v5.5+) | Sí | Solo `document-start`, `document-end`, `document-idle` | 🟡 |
| `@tag` (etiquetas y system tags) | Sí | No | ❌ |
| `@antifeature` (+ i18n `@antifeature:xx`) | Sí (aviso en instalación) | No | ❌ |
| `@copyright`, `@icon64`, `@website`, `@source`, `@compatible`/`@incompatible` | Sí | No (solo `@license`, `@homepage*`, `@icon`) | 🟡 |
| SRI (`#sha256=…`/`#md5=…`) en `@require` y `@resource` | Sí | No | ❌ |

### 4.2 Instalación, actualizaciones y ciclo de vida

| Capacidad | Tampermonkey | ScriptDeck 2.1 | Estado |
| :--- | :--- | :--- | :--- |
| Página de confirmación de instalación (nombre, icono, descripción, versión, fuente, avisos de antifeature, permisos) al abrir un `.user.js` | Sí (`fire.html`/`ask.js`) | No: instalar desde URL en el Studio guarda directo, sin confirmación | ❌ |
| Detección de URL de userscript ("Userscript URL detection") y opciones (al hacer clic / en menú) | Sí | No | ❌ |
| Instalar desde archivo / portapapeles / URL / desde la web | Sí | Archivo y URL en el Studio (sin confirmación ni diff) | 🟡 |
| Reinstalar / actualizar con diff y aviso de cambios locales ("modified locally") | Sí | No | ❌ |
| Búsqueda de userscripts ("Find new scripts…", integración de búsqueda en popup/menú) | Sí | No | ❌ |
| Menú contextual del navegador (instalar userscript, comandos de usuario, etc.) | Sí | No | ❌ |
| Chequeo periódico de actualizaciones (intervalos: 6 h, 12 h, día, semana, mes) | Sí | No | ❌ |
| `@updateURL` / `@downloadURL` (`none` desactiva), comparación de versiones, notificación de nueva versión | Sí | Solo se parsean y guardan | ❌ |
| Actualización deshabilitada si el script se editó localmente; aplicar update con diff | Sí | No | ❌ |
| Papelera (modo: permanente / papelera virtual / limpiar al cerrar sesión) + restaurar | Sí | Borrado permanente | ❌ |
| Backups y "Restore all" / "Show backups" | Sí | No | ❌ |
| Exportar / importar scripts (JSON/ZIP, con opciones: settings, storage, externals) | Sí | Exporta solo el fuente de un script | 🟡 |
| "Script executed N times", última ejecución, scripts en ejecución | Sí | No | ❌ |
| Recarga automática de pestañas al activar/desactivar un script | Sí | No (avisa recargar manualmente) | ❌ |
| Aviso "el script ralentiza la página" | Sí | No | ❌ |

### 4.3 Editor

| Capacidad | Tampermonkey | ScriptDeck 2.1 | Estado |
| :--- | :--- | :--- | :--- |
| Resaltado de sintaxis, numeración de líneas, plegado | Sí (CodeMirror/Monaco con keymaps Vim/Emacs/Sublime, búsqueda/reemplazo, bookmarks, temas, tamaño de fuente, tab) | `<textarea>` plano | ❌ |
| Autocompletado y chequeo de sintaxis / lint (JSHint + config personalizable; "No syntax errors were found") | Sí | No | ❌ |
| Plantillas ("New userscript template", "Save content when editor loses focus", "Don't show confirmation dialog on save") | Sí | Plantillas fijas JS/TS/SCSS al crear | 🟡 |
| Aviso de cambios sin guardar / descartar cambios | Sí | No (se pierde al cambiar de script) | ❌ |
| Editor externo: **VS Code for Web / VS Code local** vía *Tampermonkey Editors* + File System Access API | Sí | No | ❌ |
| Editar el "fixed source" / compatibilidad (`for each`, wrappedJSObject) | Sí | No | ➖/❌ |
| Chequeo de sintaxis máximo por tamaño, linter custom | Sí | No | ❌ |

> **Actualización 2.24.0 (Blood 3.0.0)**: la sección «Editor» de Configuración replica los controles de Tampermonkey 5.5.1 (editor mejorado sí/no, tema con 8 opciones incluido Claude propio, zoom 50–150%, mapeo de teclas Windows/VSCode/Sublime/Emacs/Vim, ancho de sangría y tamaño de tabulador 1–11, sangrar con pestañas/espacios, modo de tabulador clásico/inteligente/sangría, resaltar coincidencias, ajuste de línea, volver a sangrar al escribir, guardar al perder el foco, confirmación al guardar, resaltar espacios finales, recortar espacios en líneas modificadas, comprobación de sintaxis automática con tamaño máximo y Linter personalizado) normalizada en Blood (`Core.editorPrefs`) y aplicada a CodeMirror con keymaps, temas y addons vendorizados; el chequeo de sintaxis sigue siendo Acorn (el Linter personalizado se guarda pero aún no ejecuta reglas).

### 4.4 Gestor / dashboard y ajustes

| Capacidad | Tampermonkey | ScriptDeck 2.1 | Estado |
| :--- | :--- | :--- | :--- |
| Dashboard con pestañas (Installed Userscripts / Settings / Utilities / About) | Sí | Studio de una sola vista | 🟡 |
| Buscar, filtrar, ordenar, selección múltiple y acciones en lote (activar/desactivar/eliminar/exportar) | Sí | Lista simple sin búsqueda ni filtros | ❌ |
| Etiquetas `@tag` y system tags; orden de scripts ("Script order") | Sí | No | ❌ |
| Pestaña de ajustes por script: overrides de includes/matches/excludes, `@run-at`, sandbox, whitelist de `@connect`, `check_for_updates`, blacklist, "Factory reset", "Reinstall" | Sí | No | ❌ |
| Visor/editor del storage de cada script ("Userscript storage", editar valores) | Sí | No | ❌ |
| Modos de configuración (Novice / Casual / Advanced / Developer) | Sí | No | ❌ |
| Temas (claro/oscuro/darker + CSS propio) | Sí | Un tema oscuro | ❌ |
| Idioma (40+ locales) | Sí | Solo español | ❌ |
| Ajustes de seguridad: modo `@connect` (Always ask/Always allow/Always forbid), permitir cookies/archivos locales por script, blacklist manual de userscripts y `@require` | Sí | No | ❌ |
| Blacklist de scripts (aviso "one of your scripts is blacklisted") | Sí | No | ❌ |
| Icono/badge configurable (color, texto, info: nº de scripts / únicos / nombres) | Sí | ✅ 2.23: modos off/active/alltime/running/running_unique, color hex y texto calculado en Blood (`Core.badgeText`) | ✅ |
| Popup: comandos de menú de usuario (`GM_registerMenuCommand`), "Search for userscripts for this page", estado por script integrado | Sí | Lista + toggles + abrir Studio + recargar | 🟡 |

> **Actualización 2.23.0 (Blood 2.9.0)**: además del badge configurable, el popup admite ocultar scripts deshabilitados, 1–3 columnas y orden (automático/posición/nombre/habilitado) desde «Menú de Acciones»; «Servicio de Favicon» (Nativo/Google/DuckDuckGo) se resuelve con `Core.faviconUrl` y respaldo `_favicon`; «Externos» fija cada cuánto se refrescan `@require`/`@resource` (`Core.extDue`) reutilizando los guardados en actualizaciones; y «Actualizar scripts deshabilitados» controla las comprobaciones automáticas.
| Notificaciones del navegador (actualizaciones, sync, scripts lentos) | Sí | No | ❌ |
| Ajustes de "Content Script API" (Content Script / UserScripts API / Dynamic) | Sí | Solo dynamic (nuestro modelo) | ➖ (ya usamos el mejor) |
| Modificar CSP de la página ("Add TM to CSP") para scripts que inyectan inline | Sí | No | ❌ (bajo impacto) |

> **Actualización 2.25.0 (Blood 3.1.0)**: paridad de configuración con Tampermonkey 5.5.1: «Menú contextual» con sus 3 casillas (plan de menú en Blood: raíz Tampermonkey, grupos por script, comandos `GM_registerMenuCommand` y scripts `@run-at context-menu`), «Mostrar notificación de actualización» (Desactivado/Mostrar notificación/Abrir registro de cambios), «CSS Personalizado» aplicado al gestor y al popup (neutralizando `</style>` y con tope de 20 KB en Blood), «No me preguntes por actualizaciones de scripts sencillas» (las actualizaciones que solo cambian versión/código se instalan solas; las que añaden `@grant`/`@connect`/`@require`/`@resource`/`@match`/`@run-at`/mundo quedan pendientes con notificación) y «Ocultar notificación después de».

> **Actualización 2.26.0 (Blood 3.2.0)**: Seguridad avanzada: «Modo de filtro de página» (Desactivado / Lista negra / Lista blanca / Ambos) con «Páginas en lista blanca» y «Páginas en lista negra» (glob y `/regex/`, compuerta generada por Blood en cada script/estilo); «Verificar @connect» (Desactivado / Casual / Preguntar si es desconocido / Estricto / Siempre preguntar) respetando permisos del usuario y `@connect none`; «Permitir que los scripts accedan a las cookies» (Todo / Todos excepto HttpOnly / Desactivado) en `GM_cookie`; «Integridad de subrecursos» (Desactivado / Validar si es posible / Validar si se proporciona / Forzar) en `@require`/`@resource`; y «Modo Sandbox» (Predeterminado / Todo / Forzar Sin Formato / Forzar DOM) sobre el mundo de registro. No se implementan (no aplican a nuestra API dinámica o quedan para después): API de Script de Contenido, cabeceras HTTP/CSP, tipos de pestañas, archivos locales, páginas colaboradoras, modo `@include`, incógnito y lista negra remota.

> **Actualización 2.27.0 (Blood 3.3.0)**: sección «Descargas» con «Modo de Descarga» (Predeterminado / Desactivado / Nativo / API del Navegador) y «Extensiones de archivo en lista blanca» (11 patrones por defecto estilo Tampermonkey: regex `/.../` y `.ext`). `GM_download` aplica el modo (errores `not_enabled` / `not_whitelisted` / `not_supported`) y la lista blanca al nombre del archivo o al derivado de la URL; el modo «Nativo» descarga el contenido desde el SW y lo entrega a la página como data URL para un `<a download>`.

### 4.5 Sync, backup y despliegue

| Capacidad | Tampermonkey | ScriptDeck 2.1 | Estado |
| :--- | :--- | :--- | :--- |
| Sync en la nube: Google Drive, Dropbox, OneDrive, Yandex Disk, WebDAV (TamperDAV), Browser Sync | Sí | No | ❌ |
| Log de sync, resolución de conflictos ("CONFLICT: modified by another tab") | Sí | No | ❌ |
| WebDAV hacia disco (TamperDAV: `Tampermonkey/sync/<uuid>`) | Sí | No | ❌ |
| Export/Import completo (scripts + settings + storage + externals) en JSON/ZIP | Sí | No | ❌ |
| Aprovisionamiento gestionado por `chrome.storage.managed` (`jsonImport` con hash, `haltOnError`, `installAsSystemScripts`, scripts de sistema) | Sí (5.5+) | No | ❌ |
| "Restart Tampermonkey", "Factory reset" | Sí | No | ❌ |

### 4.6 Integraciones / ecosistema

| Capacidad | Tampermonkey | ScriptDeck 2.1 | Estado |
| :--- | :--- | :--- | :--- |
| Servidor **MCP** (list/get/patch/put/delete + código de conexión + WebSocket local) | Sí (`tampermonkey-mcp`) | No | ❌ |
| Editor externo VS Code (web/local) | Sí (`tampermonkey-editors`) | No | ❌ |
| Búsqueda de userscripts / integración con hosters (userscripts.org, GreasyFork…) | Sí | No | ❌ |
| Despliegue corporativo / provisioning | Sí (5.5+) | No | ❌ |
| Firefox (`browser.userScripts`, `cloneInto`, containers, `exportFunction`) | Sí | Solo Chromium (Brave/Chrome/Edge) | ❌ |

## 5. Lo que NO conviene copiar

- **Telemetría/Matomo y publicidad**: Tampermonkey mide estadísticas anónimas y su web tiene anuncios; ScriptDeck no debe enviar nada.
- **`@webRequest` / `GM_webRequest`**: descontinuado en MV3 (5.2+); no merece la pena.
- **"Content Script API" legacy** (inyectar el wrapper como content script sin `document-start` real): nosotros ya usamos el modo dinámico, que es el bueno.
- **Compatibilidad GreaseMonkey obsoleta** (`for each`, `wrappedJSObject`, `@nocompat`): solo relevante para scripts muy antiguos.
- **Sync con OAuth propietario** (Drive/Dropbox/OneDrive/Yandex): requiere registrar apps y credenciales; empezar por **WebDAV** y export/import JSON, que son autocontenidos y compatibles con TamperDAV/Nextcloud.
- **Funciones solo-Firefox** (containers, `cloneInto`/`exportFunction`, `isFirstPartyIsolation`).

## 6. Brechas priorizadas (roadmap propuesto)

### P0 — "que los userscripts reales funcionen y se actualicen como en Tampermonkey"

1. **Namespace `GM.*` (API de promesas) + `GM.info`** (S/M): un objeto `GM` en ambos shims que envuelva
   las funciones existentes (`GM.getValue` → `Promise.resolve(GM_getValue(...))`, `GM.xmlHttpRequest` →
   promesa con `.abort`, `GM.addStyle`, `GM.setClipboard`, `GM.openInTab`, `GM.download`, etc.).
   Con esto, la mayoría de scripts modernos (que usan `GM.*` en vez de `GM_*`) empiezan a funcionar.
2. **`GM_registerMenuCommand` / `GM_unregisterMenuCommand`** (M): registro por script/frame en el SW
   (id de comando, nombre, accessKey, autoClose, title, clickedFrame); pintar los comandos en el popup
   (bajo cada script o en un submenú) y en el menú contextual de la página (`chrome.contextMenus`),
   reenviar el clic al frame/pestaña correspondiente.
3. **`GM_notification`** (S/M): permiso `notifications`; `chrome.notifications.create/update` por tag,
   `onClicked`/`onClosed` → callback al script; `url` + `onclick` con `preventDefault`.
4. **`@resource` + `GM_getResourceText` / `GM_getResourceURL`** (M): descargar recursos al guardar (como
   `@require`), guardarlos en storage (`data:`/base64; texto plano para `getResourceText`), exponerlos en
   ambos shims; añadir **SRI** (`#sha256=`/`#md5=`) para `@require` y `@resource` verificando el hash en
   el SW (`crypto.subtle.digest`).
5. **Relleno de APIs** (M): `GM_addElement` (crear nodo con atributos, `textContent`, `src`), `GM_log`,
   `GM_setValues`/`GM_getValues`/`GM_deleteValues`, `GM_getTab`/`GM_saveTab`/`GM_getTabs` (estado por
   pestaña en `chrome.storage.session` o mapa en el SW), `window.onurlchange` (historial/`popstate` en el
   shim), `window.close`/`window.focus` (mensajes `SD_TAB_CLOSE`/`SD_TAB_FOCUS`).
6. **`GM_xmlhttpRequest` completo** (M/L): `responseType` `arraybuffer`/`blob`/`json`/`document`/`stream`
   (streaming por `chrome.ports` si se quiere), `onprogress`/`onloadstart`, `responseXML`,
   `overrideMimeType`, `redirect`, `binary`/`nocache`/`revalidate`, body `Blob`/`File`/`FormData`,
   `user`/`password`; ajustar el `abort` en ambos mundos y en la versión promesa.
7. **`@connect` aplicado de verdad** (M/L): validar dominio (inicial y final, redirecciones), `self`,
   `localhost`, IP, `*`; por script: whitelist de usuario + estado (`ask`/`allow`/`forbid`); diálogo al
   usuario (página/aviso del Studio) con *Permitir una vez / Permitir siempre este dominio / Prohibir
   siempre*; guardar la decisión en storage; bloquear `GM_xhr`/`GM_download`/`GM_cookie` no permitidos.
8. **Actualizaciones** (L): `chrome.alarms` con intervalo configurable; por script con `@updateURL` o
   `@downloadURL` (o `@downloadURL none` para desactivar), descargar, comparar versión (comparador
   semántico en Blood), detectar edición local (`source` distinta de la instalada), mostrar diff
   (texto) y aplicar; notificación `chrome.notifications` + aviso en Studio/popup; "Check for updates"
   manual; opción global de intervalo y de actualizar scripts deshabilitados.
9. **Instalación con confirmación** (M): página `install.html` con metadatos, icono, descripción, avisos
   (`@antifeature`), permisos (`@connect`, `@grant`) y botones Instalar/Cancelar; detectar navegaciones
   a `.user.js`/`.user.css` (o `content-type` de userscript) para redirigir a esa página (patrón
   *fire.js* de Tampermonkey); menú contextual "Instalar userscript…" desde enlaces.
10. **Papelera, backups y export/import** (M): borrado a papelera (restaurar/eliminar definitivo),
    export/import JSON/ZIP con opciones (scripts, ajustes, storage, externals) y copia de seguridad
    automática antes de sobrescribir.
11. **Ajustes por script + visor de storage + estadísticas** (M): pestañas en el Studio: *Editor*,
    *Ajustes* (overrides de `@run-at`, sandbox, user matches/includes/excludes, whitelist `@connect`,
    activar/desactivar updates, reinstalar, reset), *Storage* (ver/editar/borrar valores GM del script),
    *Info* (versión, origen, nº de ejecuciones, última ejecución, errores de registro).
12. **Editor con resaltado y chequeo** (L): integrar CodeMirror 6 o Ace vendorizado (sin CDN; CSP
    `'self'`), numeración, plegado, buscar/reemplazar, autocompletado de directivas `@` y APIs `GM_*`,
    plantillas, atajos, guardar con `Ctrl+S`, aviso de cambios sin guardar; chequeo de sintaxis JS
    (parser acorn vendorizado o validador básico en Blood) y resaltado de errores.
13. **i18n y temas** (M): base `_locales` (es/en al menos) para popup/Studio/errores; tema claro/oscuro.

### P1 — paridad avanzada

- `@tag` + etiquetas del sistema, orden de scripts (`position`), búsqueda/filtros y acciones en lote.
- `@antifeature` (aviso en instalación y chip en la lista).
- `@run-in normal-tabs/incognito-tabs` (filtrar en el SW con `sender.tab.incognito` y
  `chrome.extension.isAllowedIncognitoAccess()`), `@sandbox`/`@unwrap` (mapear a MAIN/USER_SCRIPT),
  `@run-at document-body` y `context-menu` (registro "bajo demanda" + clic en menú), `@include` regex
  (registrar con patrón amplio y comprobar en el wrapper antes de ejecutar), `@copyright`, `@icon64`,
  `@website`/`@source`.
- Badge configurable (color, contador/únicos/nombres), recarga automática de pestañas al activar/desactivar,
  aviso "script ralentiza la página", notificaciones de la extensión.
- Blacklist manual de userscripts/`@require`, revisión de permisos al actualizar (`@connect` nuevo,
  `@grant` nuevo), aviso de "origen desconocido" en scripts pegados/importados sin URL.
- Plantillas de script guardadas y "guardar sin confirmación"/autosave del editor.
- Página de búsqueda de userscripts (enlaces a GreasyFork/OpenUserJS/userscripts.org según la URL de
  la pestaña) — sin telemetría.

### P2 — ecosistema

- **WebDAV sync** (cliente WebDAV + protocolo TamperDAV: `PROPFIND/PUT/GET/DELETE/MKCOL/SUBSCRIBE`),
  y después proveedores OAuth (Drive/Dropbox/OneDrive) si se quieren.
- **Despliegue gestionado**: `chrome.storage.managed` con `jsonImport` + hash, scripts de sistema.
- **ScriptDeck MCP**: servidor MCP (stdio/HTTP) + WebSocket local con código de conexión, herramientas
  `list/get/patch/put/delete/run/validate/compile` sobre los scripts del Studio (encaja con el núcleo
  Blood y con el CLI `tools/sdcli.mjs`). Es la mayor oportunidad de diferenciación frente a Tampermonkey.
- **Editor externo**: abrir los scripts en VS Code web/local (File System Access API) o exponer el
  almacén por el MCP.
- **Firefox** (`browser.userScripts`, `world: 'MAIN'`/`USER_SCRIPT`, sin `worldId`): portar el glue JS.

## 7. Estimación y orden sugerido

| Fase | Contenido | Esfuerzo aproximado |
| :--- | :--- | :--- |
| **2.2 "Compatibilidad GM"** | `GM.*`, menu commands, notificaciones, `@resource` + SRI, relleno de APIs (`addElement`, `log`, `setValues/getValues/deleteValues`, tabs, `window.*`), `GM_xmlhttpRequest` completo, `@connect` | 2–3 semanas de trabajo efectivo |
| **2.3 "Ciclo de vida"** | Actualizaciones (`alarms`, versiones, diff, notificación), página de instalación + detección `.user.js`, papelera/backups, export/import, ajustes por script + storage viewer + stats, recarga automática | 2–3 semanas |
| **2.4 "Editor y UI"** | Editor con resaltado/lint/autocompletado, plantillas, i18n, temas, dashboard con pestañas, búsqueda/filtros/etiquetas, badge configurable | 2–3 semanas |
| **3.0 "Ecosistema"** | Sync WebDAV, MCP propio, despliegue gestionado, (opcional) editor externo y Firefox | 3–4 semanas |

Cada fase debe cerrar con tests Blood, `tools/validate.mjs` y E2E en Brave headless como hasta ahora.

## 8. Cómo encaja con el núcleo Blood

- **Blood** (WASM) ya hace metadatos, matching, validación de patrones, plan y transpiladores; conviene
  añadir ahí el **comparador de versiones** (semver), la **validación de `@connect`/dominios**, el
  **hash SRI** (o dejar el digest en JS con `crypto.subtle` y la comparación en Blood) y el **parseo de
  nuevas directivas** (`@tag`, `@antifeature`, `@sandbox`, `@unwrap`, `@run-in`, `@copyright`, `@icon64`,
  `@website`, `@source`, `@grant window.*`).
- **JS/glue**: todo lo que toque APIs de Chrome (`alarms`, `notifications`, `contextMenus`, `cookies`,
  `storage.session`, `storage.managed`, `tabs.update`), la UI (editor, dashboard) y los shims.
- Los `GM.*` prometidos se implementan como capa fina sobre los shims actuales, sin duplicar lógica.

## 9. Checklist de paridad (para ir marcando)

- [ ] `GM.*` promesas + `GM.info`
- [ ] `GM_setValues` / `GM_getValues` / `GM_deleteValues`
- [ ] `GM_registerMenuCommand` / `GM_unregisterMenuCommand` (+ popup + context menu)
- [ ] `GM_notification`
- [ ] `@resource` + `GM_getResourceText` / `GM_getResourceURL`
- [ ] SRI en `@require` y `@resource`
- [ ] `GM_addElement`, `GM_log`
- [ ] `GM_getTab` / `GM_saveTab` / `GM_getTabs`
- [ ] `GM_cookie.*` y `GM_audio.*`
- [ ] `window.onurlchange`, `window.close`, `window.focus`
- [ ] Mensajería entre userscripts (v5.6)
- [ ] `GM_xmlhttpRequest` completo + `GM.xmlHttpRequest`
- [ ] `@connect` aplicado (diálogo + whitelist)
- [ ] `@sandbox` / `@unwrap` / `@run-in`
- [ ] `@tag`, `@antifeature`, `@copyright`, `@icon64`, `@website`, `@source`
- [ ] `@run-at document-body` / `context-menu`
- [ ] `@include` regex
- [ ] Actualizaciones automáticas + notificación + diff + "modified locally"
- [ ] Página de instalación + detección `.user.js` + menú contextual
- [ ] Papelera + backups + export/import JSON/ZIP
- [ ] Ajustes por script (overrides, `@connect`, updates) + storage viewer + stats
- [ ] Editor con resaltado/lint/autocompletado/plantillas
- [ ] i18n y temas
- [ ] Badge configurable + recarga automática de pestañas
- [ ] WebDAV sync + despliegue gestionado
- [ ] ScriptDeck MCP
- [ ] Firefox


## Actualización 2.5.0 — UI/UX tipo Tampermonkey

Hecho en esta iteración:
- Dashboard con pestañas *Userscripts instalados / Ajustes / Utilidades / Acerca de* (estructura tipo Tampermonkey).
- Lista con buscador, orden, filtro, interruptor, icono, metadatos, estadísticas y acciones por fila.
- Vista de detalle por script con pestañas *Editor* y *Ajustes* (tabla de metadatos, permisos `@connect` revocables, stats, origen).
- Editor **CodeMirror** vendorizado: resaltado de sintaxis, numeración, coincidencia/autocierre de llaves, buscar/reemplazar, `Ctrl+F`, `Ctrl+S`, tabulación, autocompletado de directivas `@` y APIs GM, preferencias de fuente/tabulación/wrap/autocompletado.
- Ajustes globales y de apariencia (tema oscuro/claro persistente) en su propia vista; Utilidades con instalación, actualizaciones, respaldo, papelera y extensión; Acerca de con versiones.
- Sin perder funciones previas: E2E 2.2 (155), E2E 2.3 (30) y prueba de UI 2.5 (30) en verde.

Pendiente: `@tag` editable y system tags, visor/editor de storage GM por script, i18n completa (es/en+), plantillas de usuario personalizables, sync WebDAV/nube, MCP propio, despliegue gestionado (`chrome.storage.managed`), editor externo y port a Firefox.


## Actualización 2.6.0 — MCP, WebDAV y Message Passing

Hecho en esta iteración:
- **ScriptDeck MCP** (`tools/scriptdeck-mcp.mjs`): servidor MCP stdio + WebSocket local; herramientas list/get/put/patch/delete/validate/compile + get_connection_code; UI en Ajustes → Integración MCP (conectar/desconectar, reconexión automática, código persistido).
- **Sync WebDAV**: subir respaldo JSON (PUT) y descargar/fusionar por `updatedAt` (GET) con Basic auth; credenciales nunca exportadas; UI en Ajustes.
- **Message Passing** entre userscripts sandbox (Tampermonkey 5.6): `window.postMessage(data, 'tampermonkey:self|*|<id>')` + evento `tampermonkey:message` con `event.source`/`event.data`, enrutado por el SW entre frames y pestañas.
- Pruebas: `validate.mjs` 315 comprobaciones; E2E MCP+Message Passing 25/25; E2E WebDAV 13/13; regresiones 2.2 (155), 2.3 (30) y UI 2.5 (30).

Pendiente: `@tag` editable y system tags, visor/editor de storage GM por script, i18n completa, plantillas de usuario personalizables, despliegue gestionado (`chrome.storage.managed`), editor externo VS Code, sincronización OAuth (Drive/Dropbox/OneDrive), `@include` regex/@run-at document-body/context-menu y port a Firefox.


## Actualización 2.7.0 — Bloodmonkey, iconos de sitio y almacenamiento GM

Investigación de Tampermonkey (fuente en `tm-research/tampermonkey`):
- `src/options.js` → `createImagesFromScript()` / `createFavicon()`: la tabla de scripts instalados tiene una columna **Sites** con un favicon de 16 px por cada `@include`/`@match`; se deduce el dominio, se deduplica por dominio, se muestran como máximo 8 y luego `...`; los comodines totales (`*://*/*`, `<all_urls>`) usan `images/web.png` (globo) y los patrones no analizables un `?`; el `title` de cada favicon es el patrón. Los favicons de TM son `<img>` (no enlaces).
- El `@icon` (16 px) es independiente del favicon del sitio: se muestra junto al nombre del script (`createScriptItem`, `use_icon = i.icon && !i.nativeScript`); el `@icon64` se usa en la cabecera de la vista de detalles. El nombre se recorta a 35 caracteres en la lista.

Hecho en Bloodmonkey:
- **Marca Bloodmonkey** (2.7.0) en manifest, popup, Studio, página de instalación y `GM_info.scriptHandler`; se conservan identificadores internos (`worldId: "scriptdeck"`, `sd-*`, `__scriptdeck_gm__:`).
- **Favicon del sitio con enlace**: avatar-enlace al sitio asociado (`@icon` → `_favicon` de Chromium → inicial) + tira *Sitios* con favicon-enlace por dominio deduplicado (máx. 8 + `+N`), tooltip host + patrón, globo para `<all_urls>`; también en popup y fallback en la página de instalación. Permiso `favicon`.
- **Etiquetas editables** (`userTags` + `@tag`), chips en la lista y tabla de metadatos (`SD_UPDATE_SCRIPT_SETTINGS` patch `tags`).
- **Visor de almacenamiento GM por script** (solo lectura): instantánea sincronizada por el shim (`__sdSyncGm` → `SD_GM_SYNC`, `gmValues`), cola `queueGmSync` en el SW, incluida en Exportar/WebDAV; se limpia al borrar definitivamente el script.
- **Plantilla personalizable** para «+ Nuevo script» (`newScriptTemplate` en Ajustes → Editor).
- Pruebas: `validate.mjs` 325 comprobaciones; E2E 2.7 (iconos/favicon, etiquetas, visor GM, plantilla) 29/29; regresiones 2.2, 2.3, UI 2.5, MCP/Message Passing 2.6 y WebDAV en verde.

Pendiente: i18n completa (es/en+), despliegue gestionado (`chrome.storage.managed`), editor externo VS Code, sincronización OAuth (Drive/Dropbox/OneDrive), `@include` regex y `@run-at document-body|context-menu`, port a Firefox, editor/borrado de storage GM desde el Studio.


## Actualización 2.8.0 — iconos corregidos, editor GM y política gestionada

Hecho en esta iteración:
- **Fix de iconos con subdominios comodín**: `parseSitePattern` / `popupSiteFor` convierten `*://*.twitch.tv/*` en `https://twitch.tv/` (y conservan esquema http/https, puerto y ruta), evitando hosts con punto inicial (`https://.twitch.tv/`) que rompían el enlace y el `_favicon`. `file://` y esquemas no web ya no cuentan como «toda la web».
- **Editor/borrado del almacenamiento GM** desde el Studio: `SD_GM_WRITE` (escritura real en `localStorage` del origen vía `chrome.scripting.executeScript` en MAIN + actualización serializada de `gmValues`), con añadir/editar/borrar claves en JSON, validación y errores claros si no hay pestaña abierta del sitio.
- **Despliegue gestionado (`chrome.storage.managed`)**: `managed_schema.json`, `docs/MANAGED_POLICY.md` y `docs/managed-policy.example.json`; ajustes forzados, `forceScripts` (scripts gestionados), `blockedHosts` (lista negra de dominios aplicada al plan de registro), `disableScriptEditing` y `disableScriptDelete`; banner en Ajustes, chip «gestionado», controles bloqueados y protecciones en el SW.
- **Refresco del Studio**: listener de `chrome.storage.onChanged` con debounce para cualquier cambio local + `renderLayout` tras refrescar (papelera y estado vacío correctos tras eliminar).
- Pruebas: `validate.mjs` 332; E2E 2.7 (39), E2E 2.8 política gestionada (35); regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP/Message Passing (25), WebDAV (13).

Pendiente: i18n completa (es/en+), editor externo VS Code, sincronización OAuth (Drive/Dropbox/OneDrive), `@include` regex y `@run-at document-body|context-menu`, port a Firefox.


## Actualización 2.9.0 — `@include` regex, `@run-at document-body|context-menu` y revisión de UI

Hecho en esta iteración:
- **`@include`/`@exclude` regex**: `parseRegexLiteral` en el SW; el registro añade `*://*/*` cuando hay regex incluidas y `buildRegexGate` genera una puerta JS (matches reales + regex includes − regex excludes − blockedHosts); `scriptMatchesUrl` en SW y `matches()`/`regexTest` en popup para badge, popup y modo manual; chips y tabla de metadatos actualizados; la lista *Sitios* extrae el dominio del regex como heurística.
- **`@run-at document-body`**: se guarda como `document_body`, se registra en `document_start` y `wrapDocumentBody` espera a `<body>` con MutationObserver/DOMContentLoaded.
- **`@run-at context-menu`**: se guarda como `context-menu`, no se auto-registra; `runContextMenuScript`/`SD_RUN_SCRIPT` lo ejecuta con `chrome.userScripts.execute` (mundo MAIN o USER_SCRIPT con `worldId: scriptdeck` y messaging); botón en el popup, entradas en el menú contextual (`sd-run:<id>`) y validación de URL/estado/blockedHosts.
- **Revisión visual de interfaces** (capturas de Studio oscuro/claro, editor, ajustes de script, ajustes globales, utilidades, acerca de, ventana estrecha, popup y página de instalación): corregido «1 GM» con `@grant none`, «0 matches» en scripts regex, deduplicación `www.` en *Sitios*, scrollbar horizontal del popup, permisos/roadmap en *Acerca de*.
- Pruebas: `validate.mjs` 336; E2E 2.9 (37/37); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7 y 2.8.

Pendiente: i18n completa (es/en+), editor externo VS Code, sincronización OAuth (Drive/Dropbox/OneDrive) y port a Firefox.


## Actualización 2.10.0 — interfaz clásica estilo Tampermonkey

- **Studio**: nueva hoja de estilos `manager.css` con estética clásica de Tampermonkey (cabecera oscura, pestañas con activa azul, lista tipo tabla con cabecera ACTIVADO/SCRIPT/ACCIONES, filas compactas, nombre azul, chips, interruptor verde clásico, CodeMirror claro, paneles con cabeceras degradadas azul-gris). Tema claro por defecto y variante oscura (`html[data-theme='dark']`); botón de tema y selector de *Ajustes → Tema* siguen funcionando.
- **Popup** (`popup.css`), **página de instalación** (`install.css`) y su página de confirmación reestilizados en la misma línea clásica (claro, cabecera oscura, botones clásicos, nombres azules).
- Ajustes de comportamiento: `[hidden]` respetado globalmente (banner/barra de updates ya no se muestran vacíos por CSS), contador de pestaña activa con contraste corregido, gramática «1 patrón» en el popup, cabecera de tabla `#listHead` que se oculta sin scripts.
- Pruebas: `validate.mjs` 342; E2E 2.2 (155), 2.3 (30), UI 2.5 (30, adaptado al tema claro por defecto), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35) y 2.9 (37).

Pendiente: i18n completa (es/en+), editor externo VS Code, sincronización OAuth (Drive/Dropbox/OneDrive) y port a Firefox.


## Actualización 2.11.0 — réplica fiel de la interfaz de Tampermonkey 5.5.1

Investigación con la extensión real (CRX 5.5.1 desempaquetado en `tm-shots/tm-ext`, cargado en Brave headless y capturado en claro/oscuro):
- Paleta real: cabecera `#056b00` (claro) / `#855f16` (oscuro) con imagen de marca de agua; barra de pestañas negra con pestañas a la derecha (`#555`/`#eee`, `#363636`/`#2a2a2a`, radio 6px 6px 0 0) y botón `+` (`#888`/`#505050`); página `#eeeeed` (claro) / `#323231` (oscuro); secciones blancas o `#323231` con hueco de 5px (`#eeeeed` / `#2a2a2a`); `.section_head` en columna izquierda de 10em con padding 20px; filas con hover `linear-gradient(to bottom, #EEEEEC 2.2em, transparent 2.2em)` en claro y `#855f16` en oscuro; fila seleccionada `rgba(255,238,139,.6)`; controles nativos blancos; popup de filas planas sin cabecera.
- Reescritos `manager.css`, `popup.css`, `install.css`; `manager.html` (botón + en la barra de pestañas, cabecera de tabla de 6 columnas, sin estilos inline en ajustes) y `manager.js` (columnas Sitios y Última actualización separadas en cada fila).
- Pruebas: `validate.mjs` 342; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35) y 2.9 (37) en verde con la nueva UI.


## Actualización 2.12.0 — más UX de Tampermonkey

- **Lista**: columnas `#` (número de fila) y casilla de selección por fila + seleccionar todo; cabeceras ordenables con flechas ▴/▾ (Nombre, Sitios, Última actualización) y orden por nº de sitios; botón embudo que enfoca el buscador; barra inferior «Aplicar esto a todos los scripts seleccionados» con acciones masivas reales (Habilitar, Deshabilitar, Exportar JSON, Eliminar respetando papelera/política) y contador de seleccionados; filas seleccionadas en amarillo.
- **Editor**: barra de menú tipo `.editormenu` de TM (`#d3d3d3` claro, `#a9a9a9` oscuro) con Guardar, Deshacer, Rehacer, Buscar, Reemplazar (diálogo de CodeMirror) e indicador de modo.
- Pruebas: `validate.mjs` 345; `chk_v212` 22/22; regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8 y 2.9 en verde.


## Actualización 2.13.0 — todas las vistas de Tampermonkey

- **Lista**: columnas Versión, Tamaño (bytes del código en `summarize().size`), Funciones (insignias GM/NET/↻/REQ/.* con tooltips) y Página de inicio (globo-enlace) añadidas a la tabla; grid de 12 columnas con ocultación adaptativa; versión fuera de la celda de nombre.
- **Ajustes**: reorganizados en General, Actualización de Userscript (botón Guardar propio), Apariencia y editor, Integración MCP y Sincronización WebDAV.
- **Tema Automático**: `effectiveTheme()` + `prefs.theme = 'auto'` con `matchMedia('(prefers-color-scheme: dark)')` y listener de cambios; el botón de tema sale de auto y fija claro/oscuro.
- **Ayuda**: pestaña renombrada y ampliada con Acerca de + Atajos de teclado + Ayuda y funcionamiento.
- Pruebas: `validate.mjs` 348; `chk_v213` 14/14, `chk_v212` 22/22 y regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8 y 2.9 en verde.


## Actualización 2.14.0 — filas compactas y detalles finales de la UI de Tampermonkey

- **Tabla**: filas de una sola línea (descripción/metadatos/etiquetas pasan al `title` de la fila; los `.chip`, `.script-desc` y `.script-meta` siguen en el DOM ocultos por CSS para pruebas y accesibilidad); insignias nuevas en Funciones (`↑`, `GES`, `CTX`, `BODY`); embudo movido a la primera columna de la cabecera y barra de filtro plegable (`#filterBar` oculta, el embudo la despliega y enfoca `#searchInput`); grid de 13 columnas con anchos ajustados (Versión/Tamaño/Página de inicio/Última actualización/Acciones) y 6 breakpoints; pestaña «Configuración», contador de pestaña oculto y wordmark «Bloodmonkey®».
- **Popup**: filas compactas tipo menú (descripción y chips ocultos por CSS, presentes en el DOM).
- Pruebas: `validate.mjs` 352; regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12 y UI 2.13 en verde.


## Actualización 2.15.0 — más UI/UX de Tampermonkey

- **Orden**: cabeceras Habilitado/Versión/Tamaño ordenables (comparador numérico de versiones `cmpVersion`), selector de orden con Versión y Tamaño.
- **Modo de configuración**: `#prefConfigMode` (novato/principiante/avanzado) persistido en `sd-config-mode`; `applyConfigMode()` fija `#viewSettings[data-mode]` y CSS oculta `.adv-only` (MCP, WebDAV, plantilla) en modos básicos.
- **Pestañas**: orejas curvas `::before`/`::after` en `.tm-tab.is-active` con el color de la pestaña activa.
- **Estado vacío**: `sidebarEmpty` con «No hay ningún script instalado» + botón «Obtener algunos scripts…» que abre Utilidades con el cuadro de URL.
- **Popup**: menú rápido `.pm-row` (33px, iconos) con Buscar actualizaciones, Crear nuevo script, Utilidades, Panel de control y Ayuda; `openManagerPage(query)` abre `manager.html?view=…` / `?action=new` y el Studio procesa esos parámetros al arrancar.
- Pruebas: `validate.mjs` 356; `chk_v215` 21/21; regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12 y UI 2.13 en verde.


## Actualización 2.16.0 — Seguridad, Etiquetas del sistema, pausa global y menú desplegable del editor

- **Lista negra de usuario**: `settings.blacklist` + `parseBlacklistHosts`/`userBlacklist` (cache en `getSettings`/`saveSettings`); `isHostBlocked` y `filterMatchesByPolicy` combinan lista de usuario y `blockedHosts` gestionados; la puerta regex y el badge también la respetan; `SD_SAVE_SETTINGS` re-sincroniza al cambiar `blacklist` o `globalEnabled`. UI en Configuración → Seguridad (`#sfBlacklist`, `#saveSecurityBtn`).
- **Pausa global**: `settings.globalEnabled` (por defecto true); `doSyncAll` no registra nada si está desactivado; fila `#pmEnabled` en el popup (Habilitado ✓ / Deshabilitado ✕) y barra `#pausedBar` + `#resumeScriptsBtn` en el Studio.
- **Etiquetas del sistema**: `settings.systemTags` con chips `.sys-tag.t0..t6`, alta/baja y guardado; `systemTagsDirty` evita que un refresco pise cambios sin guardar; `#tagsDatalist` para sugerencias en las etiquetas del script.
- **Editor**: barra `.editor-menubar` con menús `.em-menu`/`.em-drop`/`.em-entry` (Archivo, Editar, Búsqueda, Líneas), `runEditorCommand`, apertura al clic, cambio con hover y cierre al hacer clic fuera; `emInfo` muestra `CodeMirror · lenguaje · Lín X, Col Y`.
- Pruebas: `validate.mjs` 361; `chk_v216` 20/20; regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13 y UI 2.15 en verde.


## Actualización 2.17.0 — lógica de UI en el núcleo Blood 2.3.0

- **Blood 2.3.0**: nuevo `blood/hosts.blood` (`normalize_host`, `parse_host_list`, `hosts_block`/`host_in_list`, `pattern_host`, `filter_matches_text`, `parse_tags`, `merge_tags_text`) y ops 9–14 en `core.blood`/`core.js` (`parseHostList`, `hostBlocked`, `patternHost`, `filterMatches`, `normalizeTags`, `mergeTags`).
- **meta.blood/plan.blood**: `@run-at context-menu` y `document-body` validados/normalizados en Blood; el plan omite `context-menu` y mapea `document_body` → `document_start`.
- **background.js / manager.js**: lista negra, filtrado de patrones y etiquetas delegados al WASM con respaldo JS; limpieza de `menuCommands`/`audioListeners`/`msgInstances` al eliminar un script.
- Pruebas: Blood 45/45; `validate.mjs` 365; regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15 y UI 2.16 en verde.


## Actualización 2.18.0 — clon 1:1 de la interfaz de Tampermonkey 5.5.1 (marca Tampermonkey)

- **Marca Tampermonkey**: cabecera (logo, wordmark `Tampermonkey®`, «por Jan Biniok» + iconos, `v5.5.1`, marca de agua), manifest `name/short_name: Tampermonkey` (2.18.0), `GM_info.scriptHandler = 'Tampermonkey'`, popup e instalación con la misma marca. Se mantienen `worldId: scriptdeck`, prefijo `sd-`, `__scriptdeck_gm__` y `scriptdeck-backup`.
- **Lista de scripts** con medidas reales de Tampermonkey 5.5.1 (1400px): cabecera 57px, pestañas 28px sobre barra `#030303`, `+` de 34px, orejas curvas, tabla de 12 columnas (32/20/74/29/659/58/61/70/74/108/135/80), filas de 44px con hueco de 5px, interruptor azul `#0190b6`, Versión sin «v», Última actualización relativa, iconos candado `#c69817` / estrella `#5c8e23` / monedas / globo / casa / editar / eliminar, barra masiva solo con selección y estado vacío en dos filas.
- **Editor**: pestaña «Editar - Nombre versión ×», cabecera con icono/título/autor, subpestañas Editor/Configuración, menú `#d3d3d3` (Archivo, Editar, Selección, Buscar, Ir a, Desarrollador) con Lín/Col, CodeMirror 13.26px/17.24px con canal de 55px y comentarios `#aa5500`; opciones en Configuración (Detalles, General, Etiquetas de script, GM, Metadatos).
- **Configuración / Utilidades**: filas de 3 columnas (título 20px, etiquetas 204px, controles 505px), modo Novato por defecto; Utilidades con General, Nube, Importar desde archivo, Zip (`.zip` real), Archivo, Importar desde URL y, en Avanzado, Userscripts y Papelera.
- **Instalación** oscura estilo Tampermonkey (cabecera ámbar, pestaña Instalar, tabla de metadatos, aviso, Código fuente, Instalar/Cancelar) y **bot Tam** con burbuja y mascota.
- **Blood 2.4.0**: `blood/ui.blood` con `OP_REL_TIME`, `OP_FUNC_BADGES`, `OP_SITE_KIND` (`relTime`, `funcBadges`, `siteKind` en `core.js`).
- Pruebas: Blood 48/48; `validate.mjs` 365; regresiones 2.2 (155), 2.3 (30), UI 2.5 (30), MCP (25), WebDAV (13), 2.7 (39), 2.8 (35), 2.9 (37), UI 2.12 (22), UI 2.13 (14), UI 2.15 (21) y UI 2.16 (20) en verde.


## Actualización 2.19.0 — rendimiento y mejoras sobre Tampermonkey (Blood 2.5.0)

- **Blood 2.5.0**: nuevo `blood/filter.blood` con `OP_FILTER_SORT` (18) y `OP_ROW_INFO` (19); `core.js` expone `filterSort` y `rowInfo` (con respaldo JS).
  - `filterSort`: búsqueda de texto + filtro de estado + filtro por etiqueta + orden (nombre, actualización, habilitado, sitios, versión, tamaño, ejecuciones) en una llamada al WASM, con selección estable.
  - `rowInfo`: tamaño, tiempo relativo, insignias de Funciones y tipo de Sitio en una sola llamada por fila.
- **Studio**: `filteredScripts()` y `renderList()` delegan en Blood; nuevo selector de etiquetas `#filterTag`, orden «Más ejecutados», atajo Ctrl+K / Ctrl+P y Escape para limpiar la búsqueda; corregido el `id` duplicado del botón de extensiones en Utilidades (`openExtensions2`).
- Pruebas: Blood 50/50; `validate.mjs` 369; nueva UI 2.19 (14); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15 y UI 2.16 en verde.


## Actualización 2.20.0 — sitios en Blood 2.6.0, sin repintados innecesarios y revisión

- **Blood 2.6.0**: nuevo `blood/sites.blood` con `OP_SITES` (23) → `Core.parseSites(patterns)` (comodines, subdominios, puertos, `<all_urls>`, regex con dominio, deduplicación sin `www.`), con respaldo JS en `core.js`.
- **Studio**: `siteListFor` delega en Blood con caché por script (columna Sitios, avatares y conteo); `renderList()` omite la reconstrucción del DOM cuando la firma de filas no cambia; Ctrl+K no cierra el editor si hay un script abierto.
- Pruebas: Blood 51/51; `validate.mjs` 370; UI 2.19 (19, con `parseSites`, Sitios desde Blood, ahorro de repintados y Ctrl+K en edición); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15 y UI 2.16 en verde.


## Actualización 2.21.0 — i18n en Blood 2.7.0 (Español / English / Automático)

- **Blood 2.7.0**: nuevo `blood/i18n.blood` con `OP_I18N` (24) → `Core.translate(lang, text)` (172 entradas es→en, caché en `core.js`, caída al texto original).
- **Studio**: selector «Idioma:» (`#prefLang`) en Configuración → General (Español por defecto, English, Automático); `applyI18n()` traduce nodos de texto y atributos de las zonas estáticas recordando el original, y `tr()` se usa en los textos dinámicos (estado vacío, Detalles, almacenamiento GM, metadatos). El popup aplica el mismo idioma (`applyPopupI18n`).
- Pruebas: Blood 52/52; `validate.mjs` 371; nueva UI 2.21 (16); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16 y UI 2.19 en verde.


## Actualización 2.22.0 — Ayuda estilo Tampermonkey, Búsqueda de Userscript y popup (Blood 2.8.0)

- **Blood 2.8.0**: nuevo `blood/help.blood` con `OP_HELP` (25) → `Core.keymap(platform, lang)` (34 atajos es/en) y `OP_SEARCH_URL` (26) → `Core.searchUrl(provider, query)` (Greasy Fork / OpenUserJS, codificación percent).
- **Ayuda**: tarjeta «Editor» con «Mapeo de teclas windows» y la tabla de atajos como Tampermonkey 5.5.1 (datos desde Blood, se regenera al cambiar de idioma); se conservan Atajos de teclado, Ayuda y funcionamiento y Acerca de (4 bloques).
- **Configuración**: nueva tarjeta «Búsqueda de Userscript» con «Integración de Búsqueda de Userscript:» (Desactivado / Al hacer clic / En el menú de acción / Añadir al texto de la insignia del icono) guardada en `settings.userSearch`.
- **Popup**: fila «Buscar nuevos scripts…» (#pmSearch, 33px) que abre Greasy Fork en una pestaña nueva; se oculta con la integración desactivada.
- Pruebas: Blood 53/53; `validate.mjs` 373; nueva UI 2.22 (16); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19 y UI 2.21 en verde.

## Actualización 2.24.0 - Editor estilo Tampermonkey (Blood 3.0.0)

- **Blood 3.0.0**: nuevo `blood/editor.blood` con `OP_EDITOR_PREFS` (32) → `Core.editorPrefs(campos)` (normaliza tema, zoom, keymap, sangría, tabulador, resaltados, guardado y sintaxis con valores permitidos y predeterminados) y `OP_EDITOR_OPTS` (33) → `Core.editorOpts()` (temas, zoom, keymaps, anchos 1–11, sangrar con, modos de tabulador y resaltado). 27 cadenas i18n nuevas (229 entradas).
- **Configuración > Editor** (modo avanzado): tarjeta con todos los controles de la sección Editor de Tampermonkey 5.5.1 y botón Guardar; preferencias en `localStorage['sd-editor']`; migración de `sd-tab`/`sd-wrap`/`sd-autocomplete`; Apariencia conserva tema de UI, fuente en px, favicon y plantilla.
- **CodeMirror**: temas vendorizados (monokai, solarized, mdn-like, eclipse, railscasts, zenburn) + `claude.css` propio; keymaps sublime/emacs/vim; addons trailingspace y match-highlighter; tema Predeterminado sigue al tema de la UI; zoom por porcentaje; Tab/Shift-Tab según sangrar con, ancho y modo de tabulador.
- **Guardado y sintaxis**: confirmación opcional al guardar, guardado al perder el foco, recorte de espacios finales en líneas modificadas, interruptor de comprobación automática con tamaño máximo (guardar sigue validando siempre), y editor básico con textarea plano.
- Pruebas: Blood 55/55; `validate.mjs` 406; nueva UI 2.24 (57); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22 y UI 2.23 en verde.

Pendiente: notificación de actualización configurable, menú contextual completo, Seguridad avanzada (@connect/sandbox/lista negra de páginas), Descargas, sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, i18n de textos dinámicos, keymaps de Ayuda según el mapeo de teclas y port a Firefox.

## Actualización 2.25.0 - Menú contextual, notificaciones de actualización y CSS Personalizado (Blood 3.1.0)

- **Blood 3.1.0**: nuevos `blood/context.blood` y `blood/notify.blood` con `OP_CTX_PLAN` (34) → `Core.ctxMenuPlan`, `OP_NOTIFY_OPTS` (35) → `Core.notifyOpts`, `OP_UPDATE_DECIDE` (36) → `Core.updateDecide`, `OP_UPDATE_NOTIFY` (37) → `Core.updateNotify`, `OP_UPDATE_SIMPLE` (38) → `Core.updateSimple` y `OP_USER_CSS` (39) → `Core.userCss`; 22 cadenas i18n nuevas (251 en total). Cada wrapper de `core.js` tiene respaldo JS.
- **Configuración**: nueva tarjeta «Menú contextual» (Habilitar menú contextual, Userscripts que usan @run-at context-menu, Comandos de menú de userscript), «Mostrar notificación de actualización» y «CSS Personalizado» en Apariencia, y «No me preguntes por actualizaciones de scripts sencillas» + «Ocultar notificación después de» en Actualización de Userscript.
- **Service worker**: menú contextual reconstruido desde el plan de Blood (🛠️ grupo, 🔧 comando, ▶ script context-menu); notificaciones de actualizaciones de scripts con auto-cierre y respeto a «Mostrar notificación de actualización»; aviso de actualización de la propia extensión (notificación con clic a novedades o apertura directa de Acerca de); escrituras de ajustes serializadas.
- Pruebas: Blood 60/60; `validate.mjs` 422; nueva UI 2.25 (50); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23 y UI 2.24 en verde.

Pendiente: Seguridad avanzada (@connect/sandbox/lista negra de páginas), Descargas, sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, i18n de textos dinámicos, keymaps de Ayuda según el mapeo de teclas y port a Firefox.

## Actualización 2.26.0 - Seguridad avanzada (Blood 3.2.0)

- **Blood 3.2.0**: nuevo `blood/security.blood` con `OP_SECURITY_OPTS` (40) → `Core.securityOpts`, `OP_PAGE_FILTER_GATE` (41) → `Core.pageFilterGate`, `OP_CONNECT_DECIDE` (42) → `Core.connectDecide`, `OP_COOKIE_ACCESS` (43) → `Core.cookieAccess` y `OP_SRI_DECISION` (44) → `Core.sriDecision`; 21 cadenas i18n nuevas (272 en total). Cada wrapper de `core.js` tiene respaldo JS.
- **Configuración > Seguridad**: Modo de filtro de página, Páginas en lista blanca/negra, Verificar @connect, Permitir que los scripts accedan a las cookies, Integridad de subrecursos y Modo Sandbox (se conserva la Lista negra de dominios).
- **Service worker**: compuerta del filtro de páginas en scripts y estilos (también en `@run-at context-menu` manual), política de `@connect`, cookies y SRI delegadas en Blood, Modo Sandbox en `effectiveWorld` y re-sincronización solo cuando cambia algo relevante.
- Pruebas: Blood 64/64; `validate.mjs` 434; nueva UI 2.26 (37); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24 y UI 2.25 en verde.

Pendiente: Descargas, sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, i18n de textos dinámicos, keymaps de Ayuda según el mapeo de teclas, controles restantes de Seguridad (archivos locales, pestañas, incógnito, `@include`, lista negra remota) y port a Firefox.

## Actualización 2.27.0 - Descargas (Blood 3.3.0)

- **Blood 3.3.0**: nuevo `blood/downloads.blood` con `OP_DOWNLOADS_OPTS` (45) → `Core.downloadsOpts` y `OP_DOWNLOAD_DECIDE` (46) → `Core.downloadAllowed`; 7 cadenas i18n nuevas (279 en total).
- **Configuración > Descargas** (avanzado): Modo de Descarga, lista blanca de extensiones con la lista por defecto de TM y aviso de ejecutables.
- **GM_download**: modos Predeterminado / Desactivado / Nativo / API del Navegador, lista blanca por nombre o URL y descarga nativa vía `SD_NATIVE_DOWNLOAD` + `<a download>`.
- Pruebas: Blood 66/66; `validate.mjs` 443; nueva UI 2.27 (23); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25 y UI 2.26 en verde.

Pendiente: sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, i18n de textos dinámicos, keymaps de Ayuda según el mapeo de teclas, controles restantes de Seguridad (archivos locales, pestañas, incógnito, `@include`, lista negra remota), otros idiomas y port a Firefox.

## Actualización 2.28.0 - Rendimiento (sin cambios en Blood 3.3.0)

- **Cachés del SW** (`scripts`, `settings`, `connectGrants`) con invalidación por `chrome.storage.onChanged`: `ensureConnect` pasa de 3 lecturas de storage por operación a 0; `SD_GET_STATE` de 9 lecturas a 1 llamada por lotes (~6 ms → ~1 ms).
- **Registro incremental** de `chrome.userScripts` (solo scripts nuevos, cambiados o eliminados; `knownRegIds` + firma por script), `configureWorld` una vez, puente MAIN y menú contextual condicionales.
- **Importación en lote** con `deferSync` + un único `SD_SYNC` (12 scripts: ~987 ms → ~130–225 ms).
- **Comparación local indicativa con Tampermonkey 5.5.1**: script trivial `@grant none` `@run-at document-start` en página local; arranque del script ~47 ms de mediana (Scriptdesk) frente a ~200 ms (Tampermonkey 5.5.1).
- Pruebas: Blood 66/66; `validate.mjs` 447; nueva UI 2.28 (15); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26 y UI 2.27 en verde.

Pendiente: sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, i18n de textos dinámicos, keymaps de Ayuda según el mapeo de teclas, controles restantes de Seguridad (archivos locales, pestañas, incógnito, `@include`, lista negra remota), otros idiomas y port a Firefox.

## Actualización 2.29.0 - Ayuda con Mapeo de teclas completo e i18n de textos dinámicos (Blood 3.4.0)

- **Blood 3.4.0**: `OP_HELP` (25) → `Core.keymap(mapeo, idioma)` devuelve la tabla real de Tampermonkey 5.5.1 para windows (52), vscode (51) y sublime (89); emacs y vim sin lista. Descripciones en español e inglés (traducidas propias; se corrige «Shist-Ctrl-Z»).
- **Ayuda > Editor**: la tarjeta sigue el «Mapeo de teclas» de Configuración > Editor y se regenera al cambiarlo o cambiar de idioma.
- **i18n dinámico**: `toast()`, `showMessages()` y `setStatus()` del gestor y `setHint()` del popup pasan por `translate()`; 34 cadenas nuevas (313 en total). Pendientes los textos con variables.
- Pruebas: Blood 66/66; `validate.mjs` 452; nueva UI 2.29 (18); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27 y UI 2.28 en verde.

Pendiente: sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, textos dinámicos con variables, controles restantes de Seguridad (archivos locales, pestañas, incógnito, `@include`, lista negra remota), otros idiomas y port a Firefox.

## Actualización 2.30.0 - Seguridad: Modo de inclusión de Userscript @include (Blood 3.5.0)

- **Blood 3.5.0**: `OP_SECURITY_OPTS` (40) añade `includeMode` (off/match/unsafe/default); 4 cadenas i18n nuevas (317 en total).
- **Configuración > Seguridad**: selector «Modo de inclusión de Userscript @include» con nota; por defecto Predeterminado.
- **Service worker/popup**: `effectiveConditions()` aplica el modo al registro, al matching (`matchesAny`/`scriptMatchesUrl`), a la compuerta del código y al popup.
- Pruebas: Blood 66/66; `validate.mjs` 457; nueva UI 2.30 (20); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27, UI 2.28 y UI 2.29 en verde.

Pendiente: sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, textos dinámicos con variables, otros controles de Seguridad (archivos locales, pestañas, incógnito, lista negra remota), otros idiomas y port a Firefox.

## Actualización 2.31.0 - i18n de textos dinámicos con variables (Blood 3.6.0)

- **Blood 3.6.0**: 53 cadenas i18n nuevas (370 en total) con plantillas de marcadores `{0}`, `{1}`, `{2}` y formas singulares/plurales.
- **Gestor/popup**: `trFmt()` y `trFmtDyn()` sustituyen los argumentos en las plantillas traducidas; toasts, mensajes, estados y avisos dinámicos con variables en inglés.
- Pruebas: Blood 66/66; `validate.mjs` 460; nueva UI 2.31 (11); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27, UI 2.28, UI 2.29 y UI 2.30 en verde.

Pendiente: lista negra manual de userscripts/@require, sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code, otros controles de Seguridad (archivos locales, pestañas, incógnito, lista negra remota), otros idiomas y port a Firefox.

## Actualización 2.32.0 - Seguridad: Verificación en Lista Negra manual (Blood 3.7.0)

- **Blood 3.7.0**: ops 47 `BLACKLIST_OPTS` y 48 `BLACKLIST_MATCH`; 8 cadenas i18n nuevas (378 en total).
- **Seguridad > Verificación en Lista Negra**: fuente Desactivado / Solo manual (Remoto + manual no disponible) y lista manual de userscripts y `@require`/`@resource` (`/regex/flags` o texto literal).
- **Aplicación real**: bloqueo al guardar/actualizar por URL de origen, `@updateURL`, `@downloadURL`, `@require` y `@resource`; omisión de scripts vetados al importar respaldos.
- Pruebas: Blood 67/67; `validate.mjs` 466; nueva UI 2.32 (21); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27, UI 2.28, UI 2.29, UI 2.30 y UI 2.31 en verde.

Pendiente: «Permitir archivos locales» y otros controles de Seguridad (tipos de pestañas, incógnito, lista negra remota), más idiomas, sincronización OAuth (Drive/Dropbox/OneDrive), editor externo VS Code y port a Firefox.

## Actualización 2.33.0 - Seguridad: Permitir que los scripts accedan a archivos locales (Blood 3.8.0)

- **Blood 3.8.0**: ops 49 `FILE_ACCESS_OPTS` y 50 `FILE_ACCESS_DECIDE`; 4 cadenas i18n nuevas (382 en total).
- **Seguridad > Permitir que los scripts accedan a archivos locales**: `all` (Todos los archivos locales), `externals` (Externos @require y @resource, predeterminado de TM) y `off` (Desactivado).
- **Aplicación real**: con `off` se retiran los patrones `file://` del registro (`<all_urls>` → `*://*/*`), se bloquean `@require`/`@resource` locales al guardar y las peticiones GM a `file://`; con `externals` las peticiones GM a `file://` solo se permiten para archivos declarados por el script; con `all`, cualquiera. Cambiar el ajuste re-sincroniza al momento.
- **No aplicable en Chrome MV3 (sin interruptores vacíos)**: tipos de pestañas (normales/incógnito) y almacenamiento en modo incógnito; el acceso a incógnito lo controla el navegador («Permitir en ventanas de incógnito») y `chrome.userScripts` no filtra por tipo de pestaña. Lista negra remota: sin servidor propio.
- Pruebas: Blood 68/68; `validate.mjs` 473; nueva UI 2.33 (21); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27, UI 2.28, UI 2.29, UI 2.30, UI 2.31 y UI 2.32 en verde.

Pendiente: más idiomas y pulido de textos de fondo, sincronización OAuth (Drive/Dropbox/OneDrive; requiere client IDs externos), editor externo VS Code (requiere extensión compañera) y port a Firefox.

## Actualización 2.34.0 - i18n completo en inglés (Blood 3.9.0)

- **Blood 3.9.0**: catálogo i18n de 382 a 641 entradas (259 cadenas nuevas es→en).
- **Popup**: todos los textos dinámicos (estado, pestaña actual, chips, lista vacía, prompts @connect, botones, tooltips) traducidos con trDyn/trFmtDyn.
- **Gestor**: textos dinámicos, confirmaciones, banners, atributos title/aria-label/placeholder, Tam y tarjeta Ayuda/Acerca traducidos; roadmap al día.
- **Página de instalación**: i18n completo (estático y dinámico).
- **Service worker**: ajuste uiLang + trSw/trSwFmt para notificaciones de actualización, aviso de nueva versión y menú contextual; el gestor sincroniza uiLang al cambiar idioma.
- Pruebas: Blood 68/68; `validate.mjs` 483; nueva UI 2.34 (31); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27, UI 2.28, UI 2.29, UI 2.30, UI 2.31, UI 2.32 y UI 2.33 en verde.

Pendiente: más idiomas (portugués, francés…), WebDAV automático, reinicio/reset de fábrica, sincronización OAuth (Drive/Dropbox/OneDrive; requiere client IDs externos), editor externo VS Code (requiere extensión compañera) y port a Firefox.

## Actualización 2.35.0 - portugués (pt-BR) en Blood 3.10.0

- **Blood 3.10.0**: i18n multiidioma con 641 entradas en inglés y 641 en pt-BR; \`translate_text\` acepta \`pt\`/\`pt-br\`/\`pt_br\`; \`es\` y otros idiomas devuelven el original.
- **Interfaz**: nueva opción de idioma «Português (Brasil)»; gestor, popup, página de instalación y SW (notificaciones + menú contextual) traducidos.
- **Ayuda**: el mapeo de teclas en pt usa inglés como respaldo.
- Pruebas: Blood 68/68; \`validate.mjs\` 490; nueva UI 2.35 (33); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27, UI 2.28, UI 2.29, UI 2.30, UI 2.31, UI 2.32, UI 2.33 y UI 2.34 en verde.

Pendiente: más idiomas (francés, alemán…), WebDAV automático, reinicio/reset de fábrica, sincronización OAuth (Drive/Dropbox/OneDrive; requiere client IDs externos), editor externo VS Code (requiere extensión compañera) y port a Firefox.

## Actualización 2.36.0 - WebDAV automático y Mantenimiento (reinicio / reset de fábrica)

- **WebDAV automático**: ajuste `webdavAutoSync` + casilla en Configuración > Sincronización WebDAV; subida con debounce (8 s) tras cambios locales, fusión al iniciar el navegador, sin bucles en descargas; handlers `SD_WEBDAV_AUTO_INFO`/`SD_WEBDAV_AUTO_FLUSH`.
- **Mantenimiento** (Utilidades): «Reiniciar extensión» y «Restablecer valores de fábrica» (`SD_FACTORY_RESET`; bloqueado con política gestionada activa; limpia storage, registros, comandos, alarma y UI, y recarga en español).
- **Blood 3.10.0** sin cambios de versión; i18n con 9 cadenas nuevas es/en/pt (650 entradas).
- Pruebas: Blood 68/68; `validate.mjs` 494; nueva UI 2.36 (21); regresiones 2.2, 2.3, UI 2.5, MCP, WebDAV, 2.7, 2.8, 2.9, UI 2.12, UI 2.13, UI 2.15, UI 2.16, UI 2.19, UI 2.21, UI 2.22, UI 2.23, UI 2.24, UI 2.25, UI 2.26, UI 2.27, UI 2.28, UI 2.29, UI 2.30, UI 2.31, UI 2.32, UI 2.33, UI 2.34 y UI 2.35 en verde.

Pendiente: más idiomas (francés, alemán…), sincronización OAuth (Drive/Dropbox/OneDrive; requiere client IDs externos), editor externo VS Code (requiere extensión compañera) y port a Firefox.
