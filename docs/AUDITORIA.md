# Auditoría de seguridad y robustez (2.39.0)

> Revisión hecha el 1 de enero de 2027 sobre Bloodmonkey 2.38.0 y corregida en la **2.39.0**.
> Combina revisión estática del código (flujo de mensajes, sinks DOM, URLs, permisos, CSP) con sondas dinámicas
> E2E sobre Brave headless y suites de regresión. Las pruebas citadas (`chk_v240`, `chk_v241`) se ejecutan con el
> mismo arnés CDP que el resto del proyecto; se mantienen fuera del repositorio por tamaño.
>
> **Nota (2.40.0):** las correcciones de esta auditoría siguen vigentes. La 2.40.0 cambia la marca a Bloodmonkey (iconos, textos y cabecera propios), añade la licencia MIT y `GM_info.scriptHandler = 'Bloodmonkey'`; no modifica el modelo de seguridad.

## Resumen

| # | Severidad | Hallazgo | Estado |
| :--- | :--- | :--- | :--- |
| A-1 | **Crítica** | Cualquier userscript o cualquier página con un script `MAIN` activo podía invocar **cualquier** handler `SD_*` del service worker (leer todos los scripts/ajustes/valores GM, cambiar ajustes, WebDAV, MCP, reset de fábrica…) | Corregido en 2.39.0 |
| A-2 | Alta | Polución de prototipos al importar respaldos con ids `__proto__` / `constructor` / `prototype` | Corregido en 2.39.0 |
| A-3 | Alta | Los valores de `GM_setValue` se guardaban en claro en el `localStorage` del origen: la página podía leerlos y falsificarlos | Corregido en 2.39.0 |
| A-4 | Alta | Todos los scripts `USER_SCRIPT` compartían mundo global (`scriptdeck`): se veían sus globales y el último en ejecutarse redefinía `GM_*` (un `GM_setValue` tardío escribía en el namespace de otro script) | Corregido en 2.39.0 |
| A-5 | Media | El puente `MAIN` descartaba en silencio los tipos no permitidos (promesas colgadas) | Corregido en 2.39.0 |
| A-6 | Info | Sin patrones de inyección DOM en las páginas de la extensión (`innerHTML` solo con iconos estáticos; sin `eval`/`new Function`; URLs de `<a>`/`<img>` validadas) | Sin cambios |
| A-7 | Limitación | Scripts en `MAIN`: la página comparte su contexto y puede leer su código y su token (inherente a ejecutarse en la página) | Documentado |
| A-8 | Limitación | `@grant` no oculta las funciones `GM_*` no declaradas (las restricciones reales se aplican en el service worker con los metadatos del script) | Pendiente de paridad |
| A-9 | Limitación | La página puede borrar o revertir las claves GM del `localStorage` (no leerlas ni falsificarlas) | Documentado |

## A-1 · Autorización de mensajes (crítica, corregida)

**Qué pasaba.** `dispatchMessage()` atendía `HANDLERS[msg.type]` sin comprobar el remitente, y tanto `chrome.runtime.onMessage`
como `chrome.runtime.onUserScriptMessage` desembocaban en él. Los handlers no distinguían entre una página interna de la
extensión y un mensaje de un userscript o del puente `MAIN` (`bridge.js` reenvía al service worker lo que cualquier script
de la página publique por `window.postMessage` con un canal `scriptdeck:*`).

**Evidencia (sondas antes del arreglo).**

| Sonda | Resultado antes de 2.39.0 |
| :--- | :--- |
| Userscript en mundo aislado → `SD_GET_STATE` | `ok:true`, lista completa de scripts (con `gmValues` y `connectGrants`) |
| Userscript → `SD_EXPORT_ALL` | `ok:true` con todos los scripts y valores GM |
| Script `MAIN` → `SD_EXPORT_ALL` | `ok:true` |
| Página normal (sin userscript) → `window.postMessage({__scriptdeck:'req', ch:'scriptdeck:fake', payload:{type:'SD_GET_STATE'}})` | respuesta del service worker con el estado de la extensión |

**Impacto.** Con un script en `MAIN` activo (p. ej. cualquiera con `@grant none` que case con el sitio), **cualquier web**
abierta podía leer todos los scripts y valores GM, cambiar ajustes (por ejemplo `webdavUrl` + `webdavAutoSync` para subir
todo el respaldo a un servidor propio), lanzar `SD_MCP_CONNECT`, borrar scripts o hacer un reset de fábrica. Un userscript
instalado (aunque estuviera en mundo aislado) tenía el mismo acceso a los handlers de gestión.

**Corrección (2.39.0).**

- `dispatchMessage` valida primero con `authorizeMessage(msg, sender)`:
  - **internas**: `sender.id === chrome.runtime.id` y `sender.url` bajo `chrome-extension://<id>/` → cualquier handler `SD_*`;
  - **userscripts / puente `MAIN`** (la URL del remitente es la de la página): solo `USERSCRIPT_MESSAGE_TYPES` y con
    `sdToken` igual a `hash(regSecret, sdScriptId)`;
  - cualquier otra cosa → `{ ok: false, error: 'forbidden' }` (no se ejecuta el handler).
- **Tokens**: `regSecret` (128 bits, `storage.local`, no se exporta en respaldos) se crea al primer uso; cada script
  registrado lleva `token` en `__SCRIPTDECK_META__`, y `transport-user.js` / `transport-main.js` añaden `sdToken` a cada
  mensaje. El secreto entra en la firma de registro (`regSigFor`), así que si faltara o cambiara los scripts se vuelven a
  registrar con tokens nuevos. Un `Duplicate script ID` de Chrome al arrancar se adopta sin error y un registro perdido se
  recupera solo.
- `bridge.js` filtra los tipos con `SCRIPT_ROUTES` (solo APIs de script) y responde `forbidden` a los demás.
- `factoryReset()` limpia `regSigs`, `regSecret` y `knownRegIds` en memoria.

**Verificación (`chk_v240`, 18 comprobaciones).** Los 14 handlers de gestión responden `forbidden` desde un userscript y
desde un script `MAIN`; las APIs legítimas (`GM_setValue/getValue`, `GM_xmlhttpRequest`, `SD_XHR`) siguen funcionando; una
página que forja mensajes por el puente recibe `forbidden` para `SD_GET_STATE`, `SD_EXPORT_ALL`, `SD_XHR` sin token o con
token falso o con el token de otro script (canal de un script aislado); con el token del script `MAIN` solo consigue
`SD_XHR` (inherente a `MAIN`). Las suites existentes (155 comprobaciones E2E de APIs, gestión, etc.) siguen en verde.

## A-2 · Polución de prototipos al importar (alta, corregida)

**Qué pasaba.** `importAll()` aceptaba `rec.id` sin restricciones y lo usaba como clave de un objeto normal
(`scripts[id] = …`). Un respaldo con `id: "__proto__"` cambiaba el prototipo del mapa de scripts; `id: "constructor"` o
`"prototype"` colisionaban con propiedades heredadas. Lo mismo podía ocurrir con las claves de `gmValues` importadas.
Aunque el respaldo lo importa el usuario, puede venir de WebDAV (remoto) o de un archivo de terceros.

**Corrección.** `RESERVED_SCRIPT_IDS = ['__proto__', 'constructor', 'prototype']`; `safeScriptsMap()` guarda los mapas de
scripts en objetos `Object.create(null)` (en `getScriptsMap`, `setScriptsMap` y el listener de `chrome.storage.onChanged`);
`importAll` rechaza ids reservados (genera un id nuevo) y se saltan las claves reservadas en `gmValues`.

**Verificación (`chk_v240`).** Importar tres scripts con ids `__proto__`, `constructor` y `prototype` crea tres scripts con
ids nuevos, el mapa devuelto no tiene prototipo, `Object.prototype` no queda contaminado, `gmValues` no gana claves
reservadas y `SD_GET_SCRIPT` con esos ids responde que no existe.

## A-3 · Valores GM legibles y falsificables por la página (alta, corregida)

**Qué pasaba.** `GM_setValue` se apoyaba en `localStorage` del origen con el prefijo `__scriptdeck_gm__:<scriptId>:<clave>`.
El `localStorage` es el mismo para la página y para los mundos aislados: una sonda en la propia página leyó el valor
`top-secret-123` guardado por un userscript y vio la clave completa (`ls_probe.cjs`). Además, la página podía reescribir
la clave y el script aceptaba el valor manipulado.

**Corrección (2.39.0).** Los valores se guardan cifrados en reposo con una clave que solo está en el mundo aislado del
script (`META.token`):

- formato `sdg1:<nonce hex 16>:<mac hex 16>:<base64>`; cifrado SHA-256 en modo contador; MAC = SHA-256(clave + separador +
  nonce + cifrado) truncado a 8 bytes; todo síncrono (implementación propia de SHA-256 en `gm-core.js`, sin dependencias);
- `GM_getValue` lee de una caché en memoria y descifra comprobando el MAC: un valor alterado se ignora y se devuelve el
  valor por defecto;
- los eventos `storage` entre pestañas también descifran antes de avisar a los listeners (`remote=true`);
- **migración**: al iniciar el script se cifran los valores en claro de versiones ≤ 2.38 usando el espejo de confianza del
  service worker (`META.gmLegacy`); un texto en claro puesto por la página **no** se convierte en valor válido.

**Verificación (`chk_v241`).** En el `localStorage` de la página solo hay valores `sdg1:…`; `top-secret-123` no aparece;
tras sustituir el valor por `"hacked"` la siguiente carga devuelve el valor por defecto; un valor heredado en claro con
espejo en el SW (`mirror-old`) se migra a cifrado y la página no puede inyectar otro (`page-tampered` se ignora).
Las pruebas de APIs GM de `e2e_v22` (set/get/getValues/setValues/deleteValues/listValues, listeners locales y remotos)
siguen en verde.

## A-4 · Aislamiento entre userscripts (alta, corregida)

**Qué pasaba.** Todos los scripts en `USER_SCRIPT` se registraban con el mismo `worldId: "scriptdeck"`; Chrome crea un
único mundo aislado por `worldId`, así que compartían objeto global. Sonda `world_probe.cjs` antes del arreglo:

- el script B veía `window.__aGlobal` y `window.__probeShared` del script A;
- cada script redefinía las funciones `GM_*` globales: un `GM_setValue` ejecutado en un `setTimeout` del script A acabó
  escribiendo en el namespace de B (el namespace de A quedó vacío).

**Corrección.** Un mundo por script: `worldId = "scriptdeck-" + <scriptId>` (`scriptWorldId()`), con
`configureWorld({ worldId, messaging: true })` por mundo (una vez por sesión del SW, y también para la ejecución manual de
scripts `@run-at context-menu`). El plan de Blood sigue emitiendo el mundo común y el service worker lo particulariza por
registro.

**Verificación (`chk_v241`).** Cada script registrado tiene su `worldId` (`scriptdeck-<id>`); el script B no ve los
globales de A; el `GM_setValue` tardío de A va a su namespace; las pruebas UI/E2E existentes siguen en verde.

## A-5 · Respuesta del puente a tipos no permitidos (media, corregida)

`bridge.js` ahora responde `{ ok: false, error: 'forbidden' }` cuando un mensaje de la página pide un tipo fuera de
`SCRIPT_ROUTES` (si espera respuesta), en lugar de descartarlo en silencio; un userscript en `MAIN` que llamara a un
handler no permitido recibe el error en vez de una promesa colgada.

## A-6 · Revisión de inyección y URLs (sin hallazgos)

- Páginas de la extensión (`manager.js`, `popup.js`, `install.js`): no hay `innerHTML`/`insertAdjacentHTML`/`document.write`
  con datos de scripts; los únicos `innerHTML` son iconos SVG estáticos (`TM_ICONS`). Nombres, descripciones, etiquetas y
  avisos se pintan con `textContent`.
- `homepage` se enlaza solo si empieza por `http(s)://`; `@icon` solo si es `https?://` o `data:image/`; los favicons se
  derivan del sitio del script; `install.html` valida `?url=` como `http(s)` antes de enlazarlo o pedirlo.
- Sin `eval`, `new Function` ni `setTimeout('cadena')` en el código de la extensión.
- CSP `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`, sin `web_accessible_resources`.
- Permisos revisados: los declarados son los que usan las APIs (ver [SECURITY.md](../SECURITY.md)).

## A-7..A-10 · Limitaciones y riesgos residuales

- **A-7 · `MAIN` es la página.** Un script registrado en `MAIN` (`@grant none`, `@grant unsafeWindow`, `@world main`)
  comparte contexto con la página: la página puede leer su código, su `__SCRIPTDECK_META__` y su token, y actuar como él
  en las APIs de script. No puede usar handlers de gestión (probado en `chk_v240`). Recomendación: usar `@grant` con APIs
  `GM_*` (mundo aislado) salvo que el script necesite de verdad el DOM de la página.
- **A-8 · `@grant` no filtra las funciones `GM_*`.** `gm-core.js` define todas las funciones `GM_*`/`GM.*` en el mundo del
  script aunque la cabecera no las declare. Las restricciones de seguridad reales (`@connect`, cookies limitadas por
  `@match`/`@include`, privacidad de almacenamiento, permisos de descarga) se aplican en el service worker con los
  metadatos reales del script y su token. Tampermonkey oculta las funciones no declaradas; es una diferencia de paridad
  pendiente.
- **A-9 · Integridad del `localStorage`.** La página puede borrar o revertir las claves GM (denegación de servicio o
  volver a un valor antiguo) aunque no puede leerlas ni falsificarlas. Los valores viven por origen en `localStorage`
  (límite del navegador por origen) y se reflejan en el service worker para el visor y los respaldos.
- **A-10 · Robustez revisada sin hallazgos abiertos**: `getSettings()`/`getScriptsMap()` toleran almacenamiento corrupto;
  las estadísticas se escriben en serie (`updateStats`); `factoryReset()` limpia firmas, secreto y registros; el registro
  en lotes cae a individual si un bloque falla y adopta `Duplicate script ID`; las importaciones ignoran registros sin
  `name`/`source`; los handlers de tab/cookie/audio exigen `sender.tab` y validan parámetros.

## Cómo se ha comprobado

| Prueba | Qué cubre | Resultado |
| :--- | :--- | :--- |
| `node tools/validate.mjs` | 508 comprobaciones estáticas sobre el repositorio y el WASM (incluye las 3 de 2.39: autorización, mundos por script y GM cifrado, y 7 de 2.40: licencia MIT, avisos de terceros y marca propia Bloodmonkey) | OK |
| `blood check .` / `blood test --engine vm` | Paquete Blood y 68 tests | OK |
| `chk_v240` | Autorización de mensajes, tokens, puente y ids reservados (18) | OK |
| `chk_v241` | Mundos por script, GM cifrado, manipulación y migración (9) | OK |
| Suites UI/E2E (`chk_v212..v241`, `e2e_v22..v30`) | Regresión completa de la extensión | OK |