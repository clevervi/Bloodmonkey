# Kit de publicación en Chrome Web Store (y Edge Add-ons)

Todo lo necesario para publicar **Bloodmonkey 2.41.x**: textos listos para copiar, justificaciones de permisos, política de privacidad y recursos gráficos en `docs/tienda/`. La cuenta de desarrollador y el envío del formulario son personales (requieren tu email y el pago único de 5 USD de Google).

## 1. Recursos incluidos

| Archivo | Tamaño | Dónde va en la tienda |
| :--- | :--- | :--- |
| `docs/tienda/01-gestor.png` | 1280×800 | Captura 1 (gestor, tema claro) |
| `docs/tienda/02-editor.png` | 1280×800 | Captura 2 (editor de código) |
| `docs/tienda/03-configuracion.png` | 1280×800 | Captura 3 (configuración) |
| `docs/tienda/04-gestor-oscuro.png` | 1280×800 | Captura 4 (gestor, tema oscuro) |
| `docs/tienda/05-popup.png` | 1280×800 | Captura 5 (popup y características) |
| `docs/tienda/promo-440x280.png` | 440×280 | *Small promo tile* |
| `docs/tienda/marquee-1400x560.png` | 1400×560 | *Marquee promo tile* (opcional) |
| `docs/tienda/icon-128.png` | 128×128 | Icono de la tienda (ya va también en el ZIP) |

- **ZIP para subir**: el de la release (`bloodmonkey-v2.41.0.zip`, publicado por `release.yml` con `SHA256SUMS.txt`) o `node tools/package.mjs --out dist`. Contiene solo la extensión con `manifest.json` en la raíz.
- **Política de privacidad** (URL pública): `https://github.com/clevervi/Bloodmonkey/blob/main/PRIVACY.md`

## 2. Antes de empezar

1. Cuenta de desarrollador en <https://chrome.google.com/webstore/devconsole> (5 USD, pago único; verifica el email y activa 2FA).
2. Datos del perfil de desarrollador: nombre (p. ej. *clevervi*), email de contacto y sitio web (`https://github.com/clevervi/Bloodmonkey`).
3. Decide el **email de contacto** que pondrás en la ficha (se muestra en la tienda; no está en el repositorio).
4. Comprueba que la release que vas a subir tiene el CI en verde.

## 3. Ficha de la tienda (textos para copiar)

### Nombre
`Bloodmonkey`

> No uses «Tampermonkey» en el nombre, icono ni capturas. En la descripción sí puede mencionarse como referencia de compatibilidad («compatible con userscripts de Tampermonkey»), dejando claro que es un proyecto independiente.

### Descripción corta (máx. 132 caracteres)

- **ES (99)**: `Gestor dinámico de userscripts para Brave y Chromium: núcleo Blood (WASM), APIs GM_*, WebDAV y MCP.`
- **EN (94)**: `Dynamic userscript manager for Brave & Chromium: Blood (WASM) core, GM_* APIs, WebDAV and MCP.`

El formulario de la tienda solo tiene un idioma principal; usa **Español** como idioma de la ficha y, si quieres, añade más adelante una ficha localizada (requiere `_locales` en el manifest, hoy no existe).

### Categoría
`Developer Tools` (alternativa: `Productivity`). Visibilidad: **pública**, gratis, todos los países.

### Descripción larga (ES)

```text
Bloodmonkey es un gestor de userscripts para Brave, Chrome y Edge (Manifest V3): instala, edita y ejecuta tus propios userscripts en las páginas que elijas, sin scripts empaquetados ni catálogo fijo. Toda la lógica (cabeceras, matching, planificador, filtros, seguridad y traducciones) vive en un núcleo propio escrito en Blood y compilado a WebAssembly.

⚠️ IMPORTANTE EN CHROME 138 O POSTERIOR
Chrome exige activar un interruptor para que cualquier gestor de userscripts funcione. Después de instalar Bloodmonkey:
1. Abre chrome://extensions (o brave://extensions).
2. Entra en «Detalles» de Bloodmonkey.
3. Activa «Permitir secuencias de comandos del usuario» (Allow User Scripts).
4. Recarga la extensión.
Sin ese interruptor, Chrome bloquea la API userScripts y los scripts no se ejecutan. Bloodmonkey te avisa si falta.

QUÉ HACE
• Instala userscripts desde una URL, un archivo o pegando el código, con editor propio (resaltado, autocompletado, búsqueda y chequeo de sintaxis).
• Ejecuta cada script en su propio mundo aislado (o en la página si el script lo pide), con @run-at document-start, document-body, document-idle y context-menu.
• Compatible con userscripts de Tampermonkey/Greasemonkey: cabeceras @name, @match, @include, @exclude, @grant, @require, @resource, @connect, @updateURL, @downloadURL; además compila TypeScript y SCSS en el propio núcleo.
• APIs GM_* clásicas y GM.* con promesas: almacenamiento, peticiones HTTP, descargas, estilos, elementos, menú, notificaciones, pestañas, cookies, portapapeles y mensajería entre scripts.
• Lista con búsqueda, orden, sitios asociados, funciones permitidas, última actualización, papelera, acciones masivas y actualizaciones automáticas.
• Sincronización WebDAV opcional, respaldos JSON/ZIP, despliegue gestionado con chrome.storage.managed y servidor MCP local opcional para asistentes de IA.
• 5 idiomas (español, English, português, français, Deutsch) y temas claro y oscuro.

SEGURIDAD Y PRIVACIDAD
• Un mundo aislado por script: los scripts no comparten variables globales entre sí.
• Valores GM cifrados en reposo: la página no puede leerlos ni falsificarlos.
• Mensajes del service worker autorizados con lista blanca de tipos y token por script.
• SRI en @require/@resource (si el hash no coincide, no se instala), @connect con confirmación por dominio y filtro de páginas.
• Sin telemetría, sin publicidad y sin venta de datos. Todo lo que guarda permanece en tu navegador.
• Código abierto con licencia MIT: https://github.com/clevervi/Bloodmonkey

NOTAS
• Bloodmonkey es un proyecto independiente, sin afiliación con Tampermonkey. Tampermonkey es una marca de su autor y se menciona solo como referencia de compatibilidad.
• El gestor no incluye ningún userscript: tú eliges qué instalar.
• Las conexiones de red solo se hacen cuando tú o tus scripts las pedís (actualizaciones, @require/@resource, GM_xmlhttpRequest a dominios autorizados o vuestro servidor WebDAV).
• Documentación: https://github.com/clevervi/Bloodmonkey/blob/main/docs/GUIA.md · Fallos y sugerencias: https://github.com/clevervi/Bloodmonkey/issues
```

### Long description (EN)

```text
Bloodmonkey is a userscript manager for Brave, Chrome and Edge (Manifest V3): install, edit and run your own userscripts on the pages you choose, with no bundled scripts and no fixed catalogue. All logic (headers, matching, scheduler, filters, security and translations) lives in its own core written in Blood and compiled to WebAssembly.

⚠️ IMPORTANT ON CHROME 138+
Chrome requires a toggle for any userscript manager to work. After installing Bloodmonkey:
1. Open chrome://extensions (or brave://extensions).
2. Open Bloodmonkey → Details.
3. Enable «Allow User Scripts».
4. Reload the extension.
Without that toggle Chrome blocks the userScripts API and scripts will not run. Bloodmonkey warns you when it is missing.

WHAT IT DOES
• Installs userscripts from a URL, a file or pasted code, with its own editor (highlighting, autocomplete, search and syntax check).
• Runs each script in its own isolated world (or in the page when the script asks for it), with @run-at document-start, document-body, document-idle and context-menu.
• Compatible with Tampermonkey/Greasemonkey userscripts: @name, @match, @include, @exclude, @grant, @require, @resource, @connect, @updateURL, @downloadURL headers; also compiles TypeScript and SCSS in its own core.
• Classic GM_* APIs and promise-based GM.* APIs: storage, HTTP requests, downloads, styles, elements, menu, notifications, tabs, cookies, clipboard and script messaging.
• List with search, sorting, related sites, allowed functions, last update, trash, bulk actions and automatic updates.
• Optional WebDAV sync, JSON/ZIP backups, managed deployment via chrome.storage.managed and an optional local MCP server for AI assistants.
• 5 languages (Spanish, English, português, français, Deutsch) and light/dark themes.

SECURITY AND PRIVACY
• One isolated world per script: scripts do not share global variables with each other.
• GM values encrypted at rest: pages cannot read or forge them.
• Service-worker messages authorized with a type whitelist and a per-script token.
• SRI on @require/@resource (mismatch refuses install), @connect with per-domain confirmation and a page filter.
• No telemetry, no ads and no data selling. Everything it stores stays in your browser.
• Open source under the MIT license: https://github.com/clevervi/Bloodmonkey

NOTES
• Bloodmonkey is an independent project, not affiliated with Tampermonkey. Tampermonkey is a trademark of its author and is mentioned only as a compatibility reference.
• The manager bundles no userscripts: you choose what to install.
• Network connections only happen when you or your scripts ask for them (updates, @require/@resource, GM_xmlhttpRequest to approved domains or your WebDAV server).
• Docs: https://github.com/clevervi/Bloodmonkey/blob/main/docs/GUIA.md · Issues: https://github.com/clevervi/Bloodmonkey/issues
```

## 4. Prácticas de privacidad (pestaña *Privacy practices*)

### Propósito único (*Single purpose*)

- **ES**: `Bloodmonkey es un gestor de userscripts: permite al usuario instalar, editar, organizar y ejecutar sus propios userscripts en las páginas web que elija, con APIs de compatibilidad (GM_*) y herramientas de gestión (editor, actualizaciones, respaldos y sincronización opcional).`
- **EN**: `Bloodmonkey is a userscript manager: it lets the user install, edit, organize and run their own userscripts on the websites they choose, with compatibility APIs (GM_*) and management tools (editor, updates, backups and optional sync).`

### Justificación de permisos (ES)

| Permiso | Texto para el formulario |
| :--- | :--- |
| `userScripts` | `Funcionalidad principal: registra y ejecuta los userscripts que instala el usuario (la extensión no incluye ninguno) en las páginas que declaran, mediante chrome.userScripts, solo después de que el usuario instale el script y active «Permitir secuencias de comandos del usuario».` |
| `scripting` | `Inserta el puente fijo bridge.js (content script propio) en páginas donde el usuario tiene scripts en mundo MAIN y abre la página de instalación cuando el usuario navega a un enlace .user.js.` |
| `storage` | `Guarda localmente los scripts del usuario, sus ajustes, valores GM y respaldos en chrome.storage.local.` |
| `unlimitedStorage` | `El código de los userscripts, los respaldos y los metadatos pueden superar la cuota por defecto; todo permanece en el navegador.` |
| `downloads` | `API GM_download para userscripts y exportación de respaldos JSON/ZIP solicitada por el usuario.` |
| `tabs` | `Consulta la URL de la pestaña activa para mostrar en el popup qué userscripts se ejecutan en esa página y para lanzar scripts @run-at context-menu a petición del usuario.` |
| `clipboardWrite` | `API GM_setClipboard para userscripts, solo cuando el script la invoca.` |
| `notifications` | `Avisos de actualizaciones de userscripts y aviso de «script lento» configurable por el usuario.` |
| `cookies` | `API GM_cookie para userscripts; solo se usa cuando un script instalado por el usuario la invoca y el ajuste de acceso a cookies del usuario lo permite.` |
| `alarms` | `Programa las comprobaciones periódicas de actualizaciones de userscripts con el intervalo que elige el usuario.` |
| `contextMenus` | `Añade las entradas del menú contextual de Bloodmonkey para scripts @run-at context-menu y «Instalar userscript» en enlaces .user.js.` |
| `favicon` | `Muestra el icono del sitio asociado a cada script en la lista del gestor.` |
| Hosts `<all_urls>` | `Los userscripts declaran sus propios @match/@include sobre cualquier sitio que elija el usuario y GM_xmlhttpRequest necesita acceso entre orígenes a los dominios declarados en @connect y aprobados por el usuario.` |

### Permission justifications (EN)

| Permission | Text for the form |
| :--- | :--- |
| `userScripts` | `Core feature: registers and runs the user-installed userscripts (none are bundled with the extension) on the pages they declare, through chrome.userScripts, only after the user installs a script and enables "Allow User Scripts".` |
| `scripting` | `Injects the bundled fixed bridge.js content script on pages where the user has MAIN-world scripts, and opens the install page when the user navigates to a .user.js link.` |
| `storage` | `Stores the user's scripts, settings, GM values and backups locally in chrome.storage.local.` |
| `unlimitedStorage` | `Userscript source code, backups and metadata can exceed the default quota; everything stays in the browser.` |
| `downloads` | `GM_download API for userscripts and user-requested JSON/ZIP backup export.` |
| `tabs` | `Reads the active tab URL to show in the popup which userscripts run on that page and to launch @run-at context-menu scripts on user request.` |
| `clipboardWrite` | `GM_setClipboard API for userscripts, only when a script explicitly calls it.` |
| `notifications` | `Userscript update notifications and the user-configurable "slow script" warning.` |
| `cookies` | `GM_cookie API for userscripts; only used when a user-installed script calls it and the user's cookie-access setting allows it.` |
| `alarms` | `Schedules periodic userscript update checks at the interval chosen by the user.` |
| `contextMenus` | `Adds the Bloodmonkey context-menu entries for @run-at context-menu scripts and "Install userscript" on .user.js links.` |
| `favicon` | `Shows the icon of the site associated with each script in the manager list.` |
| Hosts `<all_urls>` | `Userscripts declare their own @match/@include on any site the user chooses, and GM_xmlhttpRequest needs cross-origin access to the @connect domains declared by the script and approved by the user.` |

### Código remoto (*Remote code*)

Marca **«Sí, estoy usando código remoto»** y justifícalo (es la respuesta honesta: se ejecuta código que no está en el paquete, aunque sea código que instala el usuario y por la API documentada). Texto sugerido:

- **ES**:
```text
La extensión no incluye ni carga código remoto propio: su JavaScript, su CSS y el núcleo Blood en WebAssembly van dentro del paquete, y no usa eval(), new Function() ni etiquetas <script> externas. El único código ajeno al paquete es (1) el de los userscripts que el usuario instala o escribe voluntariamente, que se ejecuta exclusivamente a través de la API documentada chrome.userScripts (excepción de Manifest V3 para gestores de userscripts) y solo después de que el usuario active «Permitir secuencias de comandos del usuario»; y (2) las dependencias @require/@resource que declara ese userscript, descargadas únicamente cuando el usuario instala o actualiza ese script y ejecutadas en el mismo mundo de userScripts. No se ejecuta código remoto para la lógica de la extensión.
```
- **EN**:
```text
The extension ships and loads no remote code of its own: its JavaScript, CSS and Blood WebAssembly core are included in the package, and it never uses eval(), new Function() or external <script> tags. The only code outside the package is (1) userscripts that the user voluntarily installs or writes, executed exclusively through the documented chrome.userScripts API (the Manifest V3 exception for user script managers) and only after the user enables "Allow User Scripts"; and (2) the @require/@resource dependencies declared by such a userscript, downloaded only when the user installs or updates that script and run in the same userScripts world. No remote code is executed for the extension's own logic.
```

> Chrome permite ejecutar lógica de una fuente remota «solo a través de una API documentada» y nombra `userScripts` como una de ellas; la exención cubre únicamente el código que corre por esa API. Si el revisor pidiera aclaraciones, remite a esta justificación y a las notas de revisión.

### Uso de datos (*Data usage*)

- La extensión **no recopila ni transmite datos** al desarrollador: no hay analítica, publicidad ni servidores propios. Todo el procesamiento es local y las únicas salidas de red son peticiones que inicia el usuario o sus scripts.
- Si el formulario pregunta por datos **tratados en el dispositivo**, marca únicamente:
  - **Contenido del sitio web** (los userscripts leen y modifican páginas por indicación del usuario) y
  - **Actividad del usuario** (estadísticas locales de ejecución/actualizaciones, visibles solo para el usuario).
  - **No** marques datos de identificación personal, salud, financieros, ubicación, comunicaciones personales ni historial de navegación.
- Certifica las tres casillas (no se vende; no se usa para fines no relacionados; no se usa para evaluar solvencia).
- **URL de la política de privacidad**: `https://github.com/clevervi/Bloodmonkey/blob/main/PRIVACY.md`

### Notas para revisores (*Notes for reviewers*)

```text
Bloodmonkey is a userscript manager (same category as Tampermonkey/Greasemonkey). Userscripts are supplied by the user at runtime and cannot be bundled, which is why the extension requires the userScripts permission; this is its core purpose.

How to test:
1. Install the extension. On Chrome 138+, open chrome://extensions → Bloodmonkey → Details → enable "Allow User Scripts", then reload. (The extension shows a banner explaining this toggle when it is off.)
2. Open the popup, then the manager (options page). You can create a script with the + button, or install one by URL from the repository examples (https://github.com/clevervi/Bloodmonkey/tree/main/examples).
3. Enable the script, visit a URL matching its @match header and observe the page being modified by the user script.
4. The manager includes 9 demo scripts only when imported by the user; nothing is preinstalled.

Permissions are used only for the features listed in their justifications. Network requests happen only for user-requested script updates/installs, @require/@resource dependencies declared in a user script, GM_xmlhttpRequest calls to @connect-approved domains, the WebDAV server the user configures, or the optional local MCP WebSocket on 127.0.0.1. There is no telemetry, no ads and no data selling. Source code: https://github.com/clevervi/Bloodmonkey
```

## 5. Pasos en el Developer Dashboard

1. <https://chrome.google.com/webstore/devconsole> → **Add new item** → sube `bloodmonkey-v2.41.0.zip`.
2. Rellena **Store listing**: nombre, descripción corta y larga, categoría, idioma, icono (`icon-128.png`), capturas 1–5, promo tile 440×280 y marquee 1400×560, URL de la política de privacidad y URL de la página web (`https://github.com/clevervi/Bloodmonkey`).
3. Rellena **Privacy practices**: propósito único, justificación de cada permiso, código remoto, uso de datos y notas para revisores (sección 4 de este documento).
4. **Distribution**: visibilidad pública, gratis, todos los países.
5. **Submit for review**. Con `userScripts`, `<all_urls>` y `cookies` la revisión suele ser manual: cuenta con horas o varias semanas y responde con detalle si piden aclaraciones.
6. Tras la aprobación, publica y comprueba la ficha pública. Para cada actualización: sube la versión (p. ej. `2.42.0`), deja que `release.yml` genere el ZIP nuevo y súbelo en el mismo elemento (*Package → Upload new package*).

## 6. Edge Add-ons (opcional, gratis)

1. <https://partner.microsoft.com/dashboard/microsoftedge> → *Create new extension*.
2. Sube el mismo ZIP (Chrome MV3 es compatible con Edge) y rellena la ficha con los mismos textos (EN o ES), icono, capturas y política de privacidad.
3. Revisión de Microsoft; el mismo ZIP sirve para Brave/Chrome desde la Chrome Web Store.

## 7. Motivos de rechazo típicos y cómo evitarlos

- **Falta política de privacidad o URL rota** → usa `PRIVACY.md` en `main` (ya publicado).
- **Justificaciones vagas** («se usa para la funcionalidad») → usa los textos de la sección 4; explican funcionalidad, disparador y límite.
- **Código remoto no declarado** → marca «Sí» y pega la justificación de `userScripts`.
- **Descripción que no explica el interruptor *Allow User Scripts*** → está en la descripción larga y en las notas de revisión.
- **Capturas con tamaño incorrecto** → las de `docs/tienda/` ya son 1280×800 exactos.
- **Marca o capturas de Tampermonkey** → ninguna captura de la tienda muestra Tampermonkey; en el texto solo se menciona como compatibilidad.
- **Permisos sin justificar** (`cookies`, `<all_urls>`, `tabs`) → todos tienen fila propia en la tabla.

## 8. Checklist final

- [ ] Cuenta de desarrollador verificada y tasa pagada.
- [ ] ZIP de la release subido (con `manifest.json` en la raíz y versión nueva si toca).
- [ ] Ficha: nombre, descripción corta (≤132), descripción larga, categoría, idioma, icono, 5 capturas, promo tile (y marquee).
- [ ] URL de privacidad: `https://github.com/clevervi/Bloodmonkey/blob/main/PRIVACY.md`.
- [ ] Prácticas de privacidad completas (propósito, 13 justificaciones, código remoto, uso de datos, notas de revisión).
- [ ] Visibilidad pública, gratis, todos los países.
- [ ] Enviado a revisión y, al aprobarse, publicado.