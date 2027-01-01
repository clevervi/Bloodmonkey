# Paridad con Tampermonkey 5.5.1 — estado en Bloodmonkey 2.40.0

> Qué hace Tampermonkey 5.5.1, qué cubre ya Bloodmonkey y qué queda pendiente, con el estado real a 2.40.0.
> La matriz se apoya en tres fuentes: la **suite de compatibilidad** de 21 pruebas ejecutada en Tampermonkey 5.5.1 y en
> Bloodmonkey con el mismo Brave y la misma máquina ([COMPARATIVA.md](COMPARATIVA.md)), las **508 comprobaciones** de
> `tools/validate.mjs`, los **68 tests** del núcleo Blood y las suites E2E/UI del proyecto.
>
> Tampermonkey se ha tratado como **caja negra**: se ha medido su comportamiento y leído su documentación pública.
> Bloodmonkey es una implementación propia (licencia MIT, marca e iconos propios); no copia código, CSS, JS, iconos ni textos de Tampermonkey.
> Tampermonkey® se menciona solo como referencia de compatibilidad; desde la 2.40.0 la interfaz usa la marca Bloodmonkey.

Leyenda: ✅ completo · 🟡 parcial o con matices · ❌ no implementado · ➖ no aplica / descontinuado en Tampermonkey MV3

## 1. Resumen por área

| Área | Tampermonkey 5.5.1 | Bloodmonkey 2.40.0 |
| :--- | :--- | :--- |
| Ejecución dinámica de scripts (`chrome.userScripts`, sin scripts en el paquete) | ✅ | ✅ registro propio por script, mundo aislado propio por script (`scriptdeck-<id>`) y mundo `MAIN` con puente |
| Marca e identidad | ™ de su autor | ✅ desde 2.40: Bloodmonkey, iconos, cabecera carmesí, textos y mascota propios; licencia MIT |
| APIs `GM_*` y `GM.*` | ✅ | ✅ 21/21 pruebas de la suite; rendimiento de `GM_xmlhttpRequest` medido |
| Directivas de cabecera | ✅ | ✅ incluidas `@sandbox`, `@unwrap`, `@run-in`, `@tag`, `@antifeature`, `@include` regex, `@run-at document-body|context-menu`, SRI |
| Instalación, actualizaciones, papelera, export/import | ✅ | ✅ más detección de SRI incorrecto (TM 5.5.1 ejecuta el script; Bloodmonkey no lo instala) |
| Editor | ✅ CodeMirror 5 + autocompletado + lint | ✅ CodeMirror 5.65.16 + autocompletado + chequeo con Acorn + temas + keymaps |
| Gestor parecido al dashboard de Tampermonkey | ✅ | ✅ pestañas Installed/Settings/Utilities/Help, ajustes, seguridad, etiquetas, almacenamiento GM |
| Sync y backup | ✅ Drive/Dropbox/OneDrive/Yandex/WebDAV/Browser Sync | 🟡 WebDAV (manual y automático) + export/import JSON/ZIP; sin nubes OAuth |
| Integraciones | ✅ MCP, VS Code web/local, búsqueda de userscripts | 🟡 MCP propio, búsqueda en Greasy Fork; sin editor VS Code externo |
| Otros navegadores | ✅ Chrome, Edge, Firefox, Safari, mobile | ❌ solo navegadores Chromium (Brave/Chrome/Edge) |
| Idiomas | 40+ locales | 🟡 es, en, pt-BR, fr, de (catálogo completo en los 5) |

## 2. APIs `GM_*` y `GM.*`

| Capacidad | Estado | Notas |
| :--- | :---: | :--- |
| Namespace `GM.*` con promesas (`GM.getValue`, `GM.setValue`, `GM.xmlHttpRequest`, `GM.info`, `GM.addStyle`, `GM.notification`, `GM.openInTab`, `GM.download`, `GM.getResourceText/Url`, `GM.registerMenuCommand`, `GM.cookie`, `GM.audio`, …) | ✅ | Mismo `gm-core.js` para los dos mundos; en la suite de compatibilidad pasan las 21 pruebas en ambos gestores |
| `GM_getValue` / `GM_setValue` / `GM_deleteValue` / `GM_listValues` / `GM_getValues` / `GM_setValues` / `GM_deleteValues` | ✅ | Síncronas en el sandbox (respaldo `localStorage` del origen, prefijo `__scriptdeck_gm__:<id>:`), sincronizadas con el service worker para el visor y el respaldo |
| `GM_addValueChangeListener` / `GM_removeValueChangeListener` | ✅ | Avisa con `remote=false` en cambios locales y `remote=true` en los de otro script o pestaña |
| `GM_registerMenuCommand` / `GM_unregisterMenuCommand` | ✅ | Menú del popup, menú contextual «Tampermonkey» y fusión de comandos entre frames; plan en Blood |
| `GM_notification` | ✅ | Notificación del navegador con `onclick`, `ondone`, `url`, `tag`, `timeout` |
| `@resource` + `GM_getResourceText` / `GM_getResourceURL` | ✅ | Se descarga al guardar, se guarda en el script y se sirve como texto o `data:` URL |
| `GM_addElement`, `GM_addStyle`, `GM_log`, `GM_setClipboard` | ✅ | |
| `GM_getTab` / `GM_saveTab` / `GM_getTabs` | ✅ | Objeto persistente por pestaña, guardado en el service worker |
| `GM_cookie.list/set/delete` | ✅ | Permiso `cookies`; acceso limitado a las URLs que el script casa |
| `GM_audio.setMute/getState/addStateChangeListener/removeStateChangeListener` | ✅ | |
| `window.onurlchange`, `window.close`, `window.focus` (con `@grant`) | ✅ | |
| Mensajería entre userscripts (canal entre frames y pestañas) | ✅ | `GM_*` de mensajería + evento `tampermonkey:message`; enrutado en el service worker |
| Aislamiento entre scripts instalados | ✅ | ✅ desde 2.39: un mundo aislado por script (`worldId: scriptdeck-<id>`), sin globales ni `GM_*` compartidas; mensajes firmados con un token por script |
| Almacenamiento GM privado | ✅ | ✅ desde 2.39: valores cifrados en reposo en `localStorage` (`sdg1:` con SHA-256 CTR + MAC); la página no puede leerlos ni falsificarlos |
| Ocultar las funciones `GM_*` no declaradas en `@grant` | ✅ | 🟡 `gm-core.js` expone todas las funciones en el mundo del script; las restricciones reales (`@connect`, cookies, privacidad) se aplican en el service worker con los metadatos y el token del script |
| `GM_xmlhttpRequest` | ✅ | `responseType` text/json/arraybuffer/blob/document, `onprogress`, `onloadstart`, `onreadystatechange`, `abort`, `redirect`, `nocache`, `user`/`password`, body JSON/`Blob`/`ArrayBuffer`/`URLSearchParams` |
| `GM_download` | ✅ | Modo de descarga configurable (predeterminado / desactivado / nativo / API del navegador) con lista blanca de extensiones |
| `GM_info` | ✅ | `scriptHandler`, `scriptHandlerVersion`, `script`, `scriptMetaStr`, `sandboxMode`, `downloadMode`, `userAgentData` y más |
| `@connect` aplicado de verdad | ✅ | Dominios permitidos (`dominio`, subdominios, `self`, `localhost`, IP, `*`), bloqueo con `connect_not_allowed:<host>` y aviso Permitir una vez / siempre / prohibir; modo configurable en Seguridad (`off`/`casual`/`ask`/`strict`/`paranoid`) |
| `unsafeWindow` | ✅ | En el mundo aislado es un proxy con acceso real al `window` de la página; si el script declara `@grant unsafeWindow` se registra directamente en `MAIN` (el `window` es el de la página) |
| `@sandbox raw` / `javascript` / `dom`, `@unwrap` | ✅ | Resueltos en Blood (`effectiveWorld`) |
| `@run-in normal-tabs` / `incognito-tabs` | 🟡 | Se reconoce la directiva; en Chromium no hay registro separado por tipo de pestaña |
| `@include` con regex (`/patrón/flags`) y globs | ✅ | Modo de inclusión configurable en Seguridad (Desactivado / Tratar como `@match` / Inseguro / Predeterminado) |
| `@run-at document-body`, `context-menu` | ✅ | `document-body` se registra en `document_start` y espera al `<body>`; `context-menu` se lanza a mano desde el popup/menú |
| `@tag`, `@antifeature` (con variantes de idioma), `@copyright`, `@icon64`, `@website`, `@source` | ✅ | Etiquetas del sistema, etiquetas de usuario y aviso de antifeature en la instalación |
| SRI (`#sha256=` / `#md5=` / `#sha1=`) en `@require` y `@resource` | ✅ | Si el hash no coincide la instalación se rechaza (medido: TM 5.5.1 ejecuta el script aunque el `@require` falle el SRI) |
| `GM_webRequest` / `@webRequest` | ➖ | Descontinuado en Tampermonkey MV3 (5.2+); no se implementa |

## 3. Ejecución y ciclo de vida

| Capacidad | Estado | Notas |
| :--- | :---: | :--- |
| Registro dinámico sin scripts empaquetados | ✅ | `tools/validate.mjs` comprueba que no existan `scripts/`, `meta/`, `main/`, `catalog.js` ni generador de catálogo |
| `@run-at document-start` real | ✅ | Medido en una página con un recurso de 1,5 s: ambos ejecutan con la página a medias (`readyState=loading`, sin `<body>`); Bloodmonkey a ~29 ms en caliente (~116 ms en frío) y Tampermonkey a ~82–94 ms. En una página instantánea el script de Bloodmonkey llega a ~27 ms (`loading`) y el de Tampermonkey a ~107 ms (`complete`, ya cargada) |
| Página de confirmación al abrir un `.user.js` (detección de URL, instalación desde archivo/portapapeles/URL) | ✅ | `install.html?url=…`: icono, nombre, versión, autor, descripción, `@match`, `@grant`, avisos, SRI |
| Actualizaciones: `@updateURL` / `@downloadURL`, alarmas, aviso de nueva versión, aplicar actualización, "modified locally" | ✅ | Intervalo configurable, notificación y barra de actualizaciones; no se actualiza un script editado localmente sin avisar |
| Papelera (modo papelera / permanente), restaurar, vaciar | ✅ | |
| Exportar / importar (JSON/ZIP, con ajustes, `connectGrants` y valores GM) | ✅ | El respaldo no exporta secretos locales (WebDAV, MCP) |
| Ajustes por script en el gestor (overrides de `@run-at`, mundo, `@connect`, etiquetas, papelera) | ✅ | Pestaña «Info» del editor |
| Visor/editor del almacenamiento GM de cada script | ✅ | |
| Estadísticas de ejecución (nº de ejecuciones, última vez) | ✅ | El contador lo mantiene el service worker |
| Recarga automática de pestañas al activar/desactivar | ✅ | Ajuste global |
| «El script ralentiza la página» | ✅ | `slowScriptMs` (1000 ms por defecto, 100–60000): el código inyectado mide el tiempo síncrono y cuenta como lento lo que lo supera; notificación con límite de una por script cada 10 min (`slowScriptNotify`) y tiempo máximo / nº de veces en la pestaña Info. Tampermonkey avisa cuando la evaluación de sus patrones tarda más de 1 s |
| «Restart Tampermonkey» / «Factory reset» | ✅ | Con confirmación y bloqueo del reset si hay política gestionada |

## 4. Editor

| Capacidad | Estado | Notas |
| :--- | :---: | :--- |
| CodeMirror con resaltado, numeración, plegado, búsqueda/reemplazo, bookmarks, selección múltiple | ✅ | CodeMirror 5.65.16 vendorizado (MIT) |
| Temas del editor, tamaño de fuente, ancho de sangría, tabulador, modo de tabulador | ✅ | |
| Mapeo de teclas (Windows / VSCode / Sublime / Emacs / Vim) | ✅ | Lista en Blood; en fr/de/pt se muestran las descripciones en inglés como respaldo |
| Autocompletado de `GM_*` y directivas, chequeo de sintaxis | ✅ | Chequeo con Acorn antes de guardar, aviso «Error de sintaxis JavaScript» |
| Plantillas de script nuevo (JS / TS / SCSS) y aviso de cambios sin guardar | ✅ | |
| Selector de lenguaje (JavaScript / TypeScript / SCSS / CSS) y de mundo | ✅ | Compilación TypeScript→JS y SCSS→CSS en Blood |
| Editor externo VS Code (web o local) vía Tampermonkey Editors | ❌ | Pendiente; requiere una extensión compañera |

## 5. Gestor, ajustes y seguridad

| Capacidad | Estado | Notas |
| :--- | :---: | :--- |
| Pestañas Userscripts instalados / Configuración / Utilidades / Ayuda | ✅ | Réplica de la disposición y la estética de Tampermonkey 5.5.1 |
| Buscar, filtrar (estado, actualizaciones, etiqueta), ordenar por columnas, selección múltiple y acciones en lote | ✅ | Filtro, orden y sitios calculados en Blood (`filterSort`) |
| Etiquetas `@tag`, etiquetas de usuario y etiquetas del sistema | ✅ | |
| Modos de configuración (Novato / Principiante / Avanzado) | ✅ | |
| Temas claro / oscuro / automático y tamaño de fuente | ✅ | |
| Idioma (es, en, pt-BR, fr, de) con detección automática del navegador | ✅ | Catálogo en Blood (`translate_text`, 653 claves por idioma) |
| Seguridad: verificación de `@connect`, filtro de página (lista blanca/negra, glob y regex), lista negra de usuarioscripts y `@require`, acceso a archivos locales, modo sandbox, modo de inclusión de `@include` | ✅ | Reglas en Blood (`security.blood`) |
| Badge configurable (modo, color, texto) | ✅ | `badgeMode`, `badgeColor`, texto en Blood |
| Menú contextual configurable, notificaciones de actualización, CSS personalizado | ✅ | |
| Popup: coincidencias con la pestaña, toggles, pausa global, comandos de menú de los scripts, búsqueda de userscripts (Greasy Fork), ajustes de columnas/orden | ✅ | |
| Panel de almacenamiento GM, exportar ZIP, bot de servicio (Tam) | ✅ | |
| Aprovisionamiento gestionado (`chrome.storage.managed`, `jsonImport` con hash, `haltOnError`, scripts de sistema) | ✅ | Ver [MANAGED_POLICY.md](MANAGED_POLICY.md) |

## 6. Sync, backup e integraciones

| Capacidad | Estado | Notas |
| :--- | :---: | :--- |
| WebDAV (TamperDAV, Nextcloud, etc.) | ✅ | Subida/bajada manual, fusión, y subida automática con debounce + fusión al iniciar el navegador |
| Google Drive, Dropbox, OneDrive, Yandex Disk, Browser Sync | ❌ | Requieren apps OAuth registradas; fuera de alcance por ahora |
| Export/import completo y copias de seguridad | ✅ | JSON y ZIP (con `options.json`, `storage.json`, `global.json`) |
| Servidor MCP (listar, leer, crear, parchear, borrar scripts desde un asistente de IA) | ✅ | `tools/scriptdeck-mcp.mjs` con WebSocket local y código de conexión |
| Editor externo VS Code | ❌ | Ver arriba |
| Búsqueda de userscripts (Greasy Fork) | ✅ | Desde el popup y el gestor |
| Firefox / Safari / móvil | ❌ | Solo navegadores Chromium (`chrome.userScripts`) |

## 7. Lo que no conviene copiar

- **Telemetría y publicidad**: Tampermonkey mide estadísticas anónimas y su web tiene anuncios; Bloodmonkey no envía nada.
- **`@webRequest` / `GM_webRequest`**: descontinuado en MV3.
- **API de content scripts legacy** (wrapper como content script fijo): peor rendimiento y sin `document-start` real; Bloodmonkey usa el registro dinámico.
- **Compatibilidad GreaseMonkey obsoleta** (`for each`, `wrappedJSObject`, `@nocompat`).
- **Sync OAuth propietario**: requiere credenciales y apps registradas; WebDAV + export/import cubren el mismo caso de forma autocontenida.
- **Funciones solo de Firefox** (containers, `cloneInto`/`exportFunction`).

## 8. Brechas priorizadas

1. **Editor externo VS Code** (web/local) — la única pieza de edición que falta para igualar del todo a Tampermonkey 5.5.1.
2. **Filtrar las funciones `GM_*` según `@grant`** — `gm-core.js` expone todas; Tampermonkey solo deja las declaradas (ver [AUDITORIA.md](AUDITORIA.md), A-8).
3. **Nubes OAuth** (Drive/Dropbox/OneDrive/Yandex) — coste alto (registro de apps, secretos); WebDAV ya cubre el uso técnico.
4. **Firefox / Safari** — requiere una capa de compatibilidad (`browser.userScripts`, `cloneInto`, …) y no hay navegador de pruebas en el entorno actual.
5. **Detección del motivo de fallo de un script** (errores capturados de userscript, consola por script) — Tampermonkey muestra errores por script; Bloodmonkey registra el error de registro y los `console.error` con prefijo.

> El aviso de «script lento» (antes en esta lista) está implementado desde 2.38.0: ver la fila correspondiente en §3.

## 9. Cómo se comprueba

- `node tools/validate.mjs` → **508 comprobaciones** sobre el repositorio y el núcleo WASM.
- `cd blood && blood check .` y `blood test --engine vm` → **68 tests**.
- Suite E2E/UI del proyecto (instalación, editor, gestor, i18n, seguridad, WebDAV, MCP, …).
- Banco comparativo con Tampermonkey 5.5.1 real: [COMPARATIVA.md](COMPARATIVA.md).
- [docs/GUIA.md](GUIA.md) para el uso de la extensión y la referencia de directivas y APIs.