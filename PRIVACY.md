# Política de privacidad de Bloodmonkey

**Vigente desde:** 2 de enero de 2027 · **Aplica a:** extensión Bloodmonkey 2.41.x (Brave / Chromium, Manifest V3)

Bloodmonkey es una extensión de navegador de código abierto (licencia MIT) que permite instalar, editar y ejecutar userscripts. Esta política explica qué datos trata la extensión, dónde se guardan y con quién se comparten. Resumen: **no hay telemetría, publicidad, rastreadores ni venta de datos; el proyecto no opera servidores y nada se envía a sus autores**.

## 1. Qué guarda la extensión en tu navegador

Todo queda en tu dispositivo:

- **`chrome.storage.local`**: código y metadatos de los userscripts que instalas, ajustes, papelera, historial de actualizaciones, estadísticas de ejecución, permisos `@connect` concedidos, solicitudes de conexión, secreto local para firmar mensajes, copia espejo de los valores GM y respaldos. Si configuras la sincronización **WebDAV**, la URL y las credenciales se guardan aquí (no se incluyen en los respaldos exportados). Si activas el servidor **MCP** local, también se guarda su código de conexión.
- **`localStorage` de cada sitio**: los valores de `GM_setValue` de los userscripts que se ejecutan en ese origen, **cifrados** (SHA-256 en modo contador + MAC con el token del script). En las páginas de la propia extensión: preferencias de interfaz (tema, idioma, etc.).
- **Cookies**: solo se leen o escriben si un userscript llama a `GM_cookie` / `GM_cookies`, según el ajuste de seguridad «Acceso a cookies» que elijas. La extensión no usa cookies para rastrear.
- **Portapapeles**: solo escritura, y solo si un userscript llama a `GM_setClipboard`.
- **Descargas**: solo si un userscript usa `GM_download` o si tú exportas un respaldo/ZIP.

## 2. Conexiones de red

Solo se realizan cuando tú las inicias o cuando lo pide un userscript que tú has instalado:

- **Actualizaciones e instalación por URL**: comprobación de `@updateURL`/`@downloadURL` o descarga de un script desde una URL, con el intervalo que configures.
- **Dependencias de un script**: descarga de `@require`, `@resource`, iconos o datos declarados en la cabecera del userscript.
- **`GM_xmlhttpRequest` / `GM_download`**: solo a los dominios declarados en `@connect` o aprobados por ti.
- **Sincronización WebDAV**: solo al servidor que tú configures.
- **Servidor MCP local** (`tools/scriptdeck-mcp.mjs`): WebSocket en `127.0.0.1` con el código de conexión que generes; no hay servidor remoto.
- **Nada se envía a Google, Brave, Microsoft ni a los autores de Bloodmonkey.** No hay analítica ni comprobación de versión contra servidores propios.

Los userscripts que instales pueden hacer sus propias peticiones según sus permisos y cabeceras; Bloodmonkey no controla lo que hace cada script. Revisa el código de un script antes de instalarlo.

## 3. Permisos

| Permiso | Para qué se usa |
| :--- | :--- |
| `userScripts` | Funcionalidad principal: registrar y ejecutar los userscripts que instala el usuario (no se empaqueta ninguno) mediante `chrome.userScripts`. |
| `scripting` | Insertar el puente fijo `bridge.js` en páginas con scripts en mundo `MAIN` y abrir la página de instalación de scripts detectados. |
| `storage`, `unlimitedStorage` | Guardar localmente scripts, ajustes, valores GM, estadísticas y respaldos. |
| `downloads` | API `GM_download` para userscripts y exportación de respaldos/ZIP. |
| `tabs` | Saber en qué URL está la pestaña activa para el popup y para ejecutar scripts `@run-at context-menu`. |
| `clipboardWrite` | API `GM_setClipboard` cuando un userscript la invoca. |
| `notifications` | Avisos de actualizaciones de scripts y de «script lento». |
| `cookies` | API `GM_cookie` para userscripts, según el ajuste de acceso a cookies. |
| `alarms` | Comprobaciones periódicas de actualizaciones con el intervalo configurado. |
| `contextMenus` | Entradas del menú contextual de Bloodmonkey y «Instalar userscript» en enlaces `.user.js`. |
| `favicon` | Mostrar el icono del sitio asociado a cada script en la lista del gestor. |
| `<all_urls>` (host) | Los userscripts declaran sus propios `@match`/`@include` sobre cualquier sitio, y `GM_xmlhttpRequest` necesita acceso a los dominios declarados en `@connect` y aprobados por el usuario. |

## 4. Seguridad

Un mundo aislado por script, valores GM cifrados en reposo, mensajes del service worker autorizados con lista blanca de tipos y token por script, SRI en `@require`/`@resource`, `@connect` con confirmación por dominio y filtro de páginas. Detalles en [SECURITY.md](SECURITY.md) y [docs/AUDITORIA.md](docs/AUDITORIA.md).

## 5. Conservación y borrado

Los datos viven en tu navegador. Se borran al desinstalar la extensión (almacenamiento de la extensión) o al usar **Configuración → Mantenimiento → Restablecer valores de fábrica**. Los valores GM guardados en el `localStorage` de los sitios pueden requerir que borres los datos de ese sitio. Los autores de Bloodmonkey no conservan ninguna copia.

## 6. Menores

Bloodmonkey no está dirigida específicamente a menores de 13 años y no recopila datos personales de ningún usuario.

## 7. Cambios en esta política

Si cambia, se actualizará este archivo en el repositorio y los cambios relevantes se anotarán en [CHANGELOG.md](CHANGELOG.md).

## 8. Contacto

Dudas sobre privacidad: abre un *issue* en https://github.com/clevervi/Bloodmonkey/issues. Para vulnerabilidades, usa los avisos de seguridad privados: https://github.com/clevervi/Bloodmonkey/security/advisories/new.

---

# Bloodmonkey Privacy Policy (English)

**Effective:** January 2, 2027 · **Applies to:** Bloodmonkey 2.41.x (Brave / Chromium, Manifest V3)

Bloodmonkey is an open-source (MIT) browser extension that lets you install, edit and run userscripts. This policy explains what data it handles, where it is stored and with whom it is shared. Summary: **no telemetry, ads, trackers or data selling; the project runs no servers and sends nothing to its authors**.

## 1. What the extension stores on your device

Everything stays on your device:

- **`chrome.storage.local`**: source and metadata of the userscripts you install, settings, trash, update history, run statistics, granted `@connect` permissions, connection prompts, local message-signing secret, mirror copy of GM values and backups. If you configure **WebDAV** sync, its URL and credentials are stored here (never included in exported backups). If you enable the local **MCP** server, its connection code is stored here too.
- **Each site's `localStorage`**: `GM_setValue` values of the userscripts running on that origin, **encrypted** (SHA-256 counter mode + MAC with the script's token). On the extension's own pages: UI preferences (theme, language, etc.).
- **Cookies**: read or written only when a userscript calls `GM_cookie` / `GM_cookies`, according to the "Cookie access" setting you choose. The extension does not use cookies for tracking.
- **Clipboard**: write-only, and only when a userscript calls `GM_setClipboard`.
- **Downloads**: only when a userscript uses `GM_download` or when you export a backup/ZIP.

## 2. Network connections

They only happen when you start them or when a userscript you installed requests them:

- **Updates and installation by URL**: checking `@updateURL`/`@downloadURL` or downloading a script from a URL, at the interval you configure.
- **Script dependencies**: downloading `@require`, `@resource`, icons or data declared in the userscript header.
- **`GM_xmlhttpRequest` / `GM_download`**: only to domains declared in `@connect` or approved by you.
- **WebDAV sync**: only to the server you configure.
- **Local MCP server** (`tools/scriptdeck-mcp.mjs`): WebSocket on `127.0.0.1` with the connection code you generate; no remote server.
- **Nothing is sent to Google, Brave, Microsoft or the Bloodmonkey authors.** No analytics or self-hosted version checks.

Userscripts you install may make their own requests according to their permissions and headers; Bloodmonkey does not control what each script does. Review a script before installing it.

## 3. Permissions

Same table as above (English): see the Spanish table; summary: `userScripts` runs user-installed scripts; `scripting` injects the fixed MAIN-world bridge and opens install pages; `storage`/`unlimitedStorage` store data locally; `downloads` for `GM_download` and backups; `tabs` for the popup and context-menu scripts; `clipboardWrite` for `GM_setClipboard`; `notifications` for update/slow-script notices; `cookies` for `GM_cookie` per the user's setting; `alarms` for scheduled update checks; `contextMenus` for the extension menu and install links; `favicon` to show each script's site icon; `<all_urls>` because userscripts match any site the user chooses and `GM_xmlhttpRequest` needs access to user-approved `@connect` domains.

## 4. Security

One isolated world per script, GM values encrypted at rest, service-worker messages authorized with a type whitelist and a per-script token, SRI on `@require`/`@resource`, `@connect` with per-domain confirmation and a page filter. See [SECURITY.md](SECURITY.md) and [docs/AUDITORIA.md](docs/AUDITORIA.md).

## 5. Retention and deletion

Data lives in your browser. It is deleted when you uninstall the extension or use **Settings → Maintenance → Factory reset**. GM values stored in a site's `localStorage` may require clearing that site's data. The Bloodmonkey authors keep no copy.

## 6. Children

Bloodmonkey is not specifically directed to children under 13 and does not collect personal data from any user.

## 7. Changes to this policy

If it changes, this file will be updated in the repository and relevant changes will be noted in [CHANGELOG.md](CHANGELOG.md).

## 8. Contact

Privacy questions: open an issue at https://github.com/clevervi/Bloodmonkey/issues. For vulnerabilities, use private security advisories: https://github.com/clevervi/Bloodmonkey/security/advisories/new.