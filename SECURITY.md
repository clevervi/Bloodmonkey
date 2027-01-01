# Seguridad

## Versiones con soporte

| Versión | Soporte |
| :--- | :--- |
| 2.41.x | ✅ |
| < 2.41 | ❌ — actualiza: incluye las correcciones de seguridad de la 2.39 (autorización de mensajes entre páginas, userscripts y service worker, mundos aislados por script y GM cifrado; ver [docs/AUDITORIA.md](docs/AUDITORIA.md)), la marca propia y el rediseño visual 2.41 |

## Cómo reportar una vulnerabilidad

- **No abras un issue público** con detalles explotables.
- Usa los **avisos de seguridad de GitHub** del repositorio (*Security → Report a vulnerability*) o escribe en privado a quien mantiene el repositorio.
- Incluye: versión de Bloodmonkey y del navegador, pasos para reproducir, impacto y, si puedes, una prueba de concepto mínima (un userscript o una página HTML sirven).
- Compromiso: acuse de recibo en 48 h, evaluación y plan de corrección en 7 días; crédito en el [CHANGELOG](CHANGELOG.md) si lo deseas.

## Modelo de seguridad (resumen)

- **Núcleo Blood (WASM) aislado**: el paquete `blood/` no declara capacidades del sistema (`caps: []`); el JS es solo glue de Chrome.
- **Ejecución dinámica**: los scripts se registran con `chrome.userScripts` desde `chrome.storage.local`; el paquete de la extensión no incluye ningún userscript.
- **Un mundo aislado por script (2.39)**: cada script con `GM_*` se registra en su propio mundo (`worldId: scriptdeck-<id>`), con su propio objeto global, su `__SCRIPTDECK_META__` y su token. No comparte globales ni funciones `GM_*` con otros scripts (antes todos compartían `scriptdeck`).
- **Autorización de mensajes (2.39)**: el service worker solo atiende a las páginas internas de la extensión (`sender.id` propio y `sender.url` bajo `chrome-extension://<id>/`) con cualquier handler `SD_*`. Los mensajes de userscripts o del puente `MAIN` (URL de la página) solo pueden usar las APIs de script (`USERSCRIPT_MESSAGE_TYPES`) y deben traer el `sdToken` del script (`hash(regSecret, id)`). El puente `bridge.js` además descarta los tipos no permitidos antes de reenviarlos y responde `forbidden`. Todo lo demás devuelve `{ ok: false, error: 'forbidden' }`.
- **Tokens por script**: secreto local de 128 bits (`regSecret`, en `storage.local`, no se exporta en respaldos); cada script registrado lleva su token en `__SCRIPTDECK_META__` y el secreto entra en la firma de registro (si faltara, los scripts se re-registran con tokens nuevos). En el mundo `MAIN` la página puede leer ese token (es inherente: el script corre en la página), por lo que allí solo puede actuar como ese script y nunca acceder a handlers de gestión.
- **Almacenamiento GM cifrado en reposo (2.39)**: los valores de `GM_getValue/GM_setValue` se guardan en `localStorage` cifrados (`sdg1:` + nonce + MAC + cifrado; SHA-256 CTR y MAC con el token del script). La página no puede leerlos ni falsificarlos; un valor alterado se ignora. Los valores en claro de versiones anteriores se migran usando el espejo de confianza del service worker.
- **SRI** en `@require` y `@resource` (si el hash no coincide, la instalación se rechaza).
- **`@connect`**: peticiones GM solo a los dominios declarados (o concedidos por el usuario); por defecto se pide permiso.
- **Filtro de páginas, lista negra de scripts y de `@require`, acceso a archivos locales, modo sandbox** y modo de inclusión de `@include`, configurables en Seguridad.
- **CSP** (`manifest.json`): `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`; la interfaz construye el DOM con `textContent`/createElement, sin `innerHTML` con datos de scripts.
- **Importación/exportación**: los respaldos no incluyen secretos locales (usuario/contraseña WebDAV, código MCP, `regSecret`); los ids reservados (`__proto__`, `constructor`, `prototype`) se neutralizan y los mapas de scripts se guardan sin prototipo.
- **Permisos**: `userScripts`, `scripting`, `storage`, `unlimitedStorage`, `downloads`, `tabs`, `clipboardWrite`, `notifications`, `cookies`, `alarms`, `contextMenus`, `favicon` y `host_permissions: <all_urls>` (necesarios para registrar y ejecutar userscripts y para `GM_xmlhttpRequest` sin CORS).

## Limitaciones conocidas (no son vulnerabilidades de la extensión)

- **Scripts en `MAIN`**: los scripts con `@grant none`, `@grant unsafeWindow` o `@world main` se ejecutan en el contexto de la página: la página puede leer su código y su token y actuar como el script en las APIs de script (nunca en handlers de gestión). Úsalos solo con scripts de confianza; para scripts con `GM_*` el registro usa el mundo aislado.
- **Valores GM en `localStorage`**: aunque van cifrados, la página puede borrar o revertir las claves (no leerlas ni falsificarlas). Los valores viven por origen en `localStorage` y se reflejan en el service worker para el visor y los respaldos.
- **`@grant` no oculta funciones `GM_*`**: todas las funciones de `gm-core.js` existen en el mundo del script; las restricciones reales (`@connect`, cookies, privacidad del almacenamiento) se aplican en el service worker con los metadatos del script y su token.
- **WebDAV** viaja por la URL configurada (usa `https://`); las credenciales se guardan en `storage.local` y no se exportan.
- **El servidor MCP** (`tools/scriptdeck-mcp.mjs`) se conecta a un WebSocket local con un código de conexión; quien tenga ese código puede gestionar los scripts.

## Auditoría

- [docs/AUDITORIA.md](docs/AUDITORIA.md): revisión de seguridad y de robustez (2.39.0), hallazgos, correcciones, pruebas (`chk_v240`, `chk_v241`) y riesgos residuales.
- [docs/COMPARATIVA.md](docs/COMPARATIVA.md): banco de pruebas y comparación medida con Tampermonkey 5.5.1.
