# Comparativa medida: Bloodmonkey frente a Tampermonkey 5.5.1

> Banco de pruebas reproducible con el mismo Brave, la misma máquina y perfiles limpios para los dos gestores.
> Tampermonkey se ha tratado como **caja negra**: se ha medido lo que hace su extensión real 5.5.1.
> Resultados en bruto: [`docs/bench/`](bench/README.md). Fecha de las medidas: 1 de enero de 2027.
>
> Las tablas de las secciones 1 a 5 se midieron con Bloodmonkey **2.37.0**; la sección **6.1** recoge lo medido después en **2.38.0** (firmas de registro persistidas, lista del gestor reutilizable y aviso de «script lento») los cambios de **2.39.0** (correcciones de seguridad sin coste apreciable: mismo rendimiento, +16 KB de paquete) y los de **2.40.0** (marca propia Bloodmonkey y licencia MIT; sin cambios de motor: ver 6.3).

## 1. Veredicto en una tabla

| Aspecto | Tampermonkey 5.5.1 | Bloodmonkey 2.40.0 | Ventaja |
| :--- | :--- | :--- | :--- |
| Suite de compatibilidad (21 pruebas de APIs y directivas) | 21/21 | 21/21 | empate |
| Tamaño del paquete (sin comprimir / gzip -9) | 5,21 MB / 1,70 MB (85 archivos) | **2,09 MB / 0,63 MB** (50 archivos) | **Bloodmonkey** (2,5× / 2,7× más pequeño) |
| `GM_xmlhttpRequest`, 50 peticiones locales | 7.369 ms (147 ms por petición) | 274 ms (5,5 ms por petición) | **Bloodmonkey** (27×) |
| `GM_getValue` / `GM_getValues` (200 ops) | 1,4 ms / 2,2 ms | 0,3 ms / 0,7 ms | **Bloodmonkey** |
| `GM_setValue` / `GM_getValue+delete` síncronos (200 ciclos) | 24,9 ms / 35,6 ms | 70,0 ms / 138,5 ms | Tampermonkey |
| `@run-at document-start` (página con recurso de 1,5 s) | 82–94 ms, `readyState=loading` | 29–116 ms, `readyState=loading` | empate (Bloodmonkey arranca antes en caliente) |
| Carga de página con 50 scripts: DCL / 1.er script / último script | 240 / 404 / 441 ms | 26 / 39 / 183 ms | **Bloodmonkey** |
| Carga con 200 scripts: DCL / 1.er script / último script | 434 / 838 / 952 ms | 24 / 53 / 666 ms | **Bloodmonkey** |
| Carga con 500 scripts: DCL / 1.er script / último script | 294 / 676 / 968 ms | 45 / 166 / 2.278 ms | mixto: Bloodmonkey arranca antes y no frena la página; Tampermonkey termina antes |
| Alta de 500 scripts | 709 s instalando uno a uno con su diálogo (1,4 s c/u) | 1,90 s importando en lote (2.36: 85,9 s) | **Bloodmonkey** (vías distintas, ver §4.2) |
| Gestor con ~500 scripts: carga | 1,64 s | 1,30–1,80 s (mediana 1,75 s) | empate |
| Gestor con 500 scripts: buscar / ordenar | no medido (sin campo de texto en el DOM del dashboard nuevo) | 24–72 ms / **0,18–0,30 s** (filas reutilizadas en 2.38.0) | — |
| Editor, abrir script de 300 KB | 607 ms (pestaña nueva) | 487 ms (mediana; en la misma pestaña) | empate |
| Editor, escribir con el script de 300 KB abierto | 22,8 ms | 10–17 ms | **Bloodmonkey** |
| Heap del service worker tras 500 scripts | 37,6 MiB usados / 77,9 MiB totales | 15,2 MiB usados / 19,4 MiB totales | **Bloodmonkey** |
| Exportar 500 scripts a JSON | 78 ms / 1,43 MB | 11 ms / 1,00 MB | **Bloodmonkey** |
| SRI incorrecto en un `@require` | instala y ejecuta el script sin la librería | rechaza la instalación | **Bloodmonkey** |
| `@connect` a un dominio declarado (ajustes por defecto) | permite sin preguntar | bloquea y pide permiso (configurable) | **Bloodmonkey** (más estricto por defecto) |
| `@grant unsafeWindow`: `window` del script | aislado (proxy `unsafeWindow`) | mundo de la página (`MAIN`) | empate (enfoques distintos) |

Lectura rápida: **la compatibilidad es la misma (21/21)**; Bloodmonkey gana claro en tamaño, en `GM_xmlhttpRequest`, en no penalizar la carga de la página, en memoria del service worker y en seguridad por defecto; Tampermonkey gana en escrituras `GM_setValue` síncronas y en el coste por script cuando hay cientos de scripts (su envoltorio único reparte el código de todos a la vez). Con 500 scripts instalados Bloodmonkey acaba de ejecutarlos en ~2,3 s y Tampermonkey en ~1,0 s, pero Tampermonkey retrasa el `DOMContentLoaded` de la página cientos de milisegundos y empieza a ejecutar más tarde.

## 2. Metodología

### 2.1 Entorno

| | |
| :--- | :--- |
| Navegador | Brave **158.1.100.59** (Chromium 158), modo `--headless=new` |
| Sistema | Windows 11 Pro, Intel Core i3-1115G4 (4 hilos), **3,7 GB de RAM** (un portátil pequeño: la máquina se comparte con el navegador del usuario, de ahí el ruido entre pasadas) |
| Tampermonkey® | **5.5.1** unpacked (ID `mmdjmciajknpildgdcpfiifcoodmgggj`), perfil nuevo por prueba |
| Bloodmonkey | **2.36.0** (referencia), **2.37.0**, **2.38.0**, **2.39.0** y **2.40.0** (código de este repositorio), ID `dfjdhjmfjoklbghlkmegfahpmeholgob`, perfil nuevo por prueba |
| Servidor | Node local en `127.0.0.1` con páginas de prueba, `/echo`, `/req.js`, `/res.txt` y los userscripts de prueba |
| Control | Chrome DevTools Protocol por WebSocket: navegación, `Runtime.evaluate`, `Runtime.getHeapUsage`, `Page.captureScreenshot` |

El resto del tráfico de red del navegador se bloquea (`--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`), así que todo lo medido es local y sin red externa.

### 2.2 Qué mide cada prueba

- **Carga de página con N scripts**: se instalan N scripts idénticos (`Bench Load i`, `@match http://127.0.0.1/*`, `@grant none`, `@run-at document-idle`) que al ejecutarse hacen `(window.__benchRuns = window.__benchRuns || []).push([i, performance.now()])`. En cada carga se registran: tiempo del **primer** script (mínimo), del **último** (máximo), `domContentLoadedEventEnd` de la página y fin de carga. Se hacen 4 cargas por cada N en un perfil nuevo: la primera es fría (primer documento del perfil) y las 3 siguientes son en caliente; se publica la **mediana de las 3 en caliente** y los 4 valores en bruto.
- **Registro**: Bloodmonkey importa los N scripts con su importación de respaldo (`importAll`, JSON) y se cronometra hasta que `chrome.userScripts.getScripts()` devuelve los N registros. Tampermonkey los instala por URL con su propio diálogo (abrir el `.user.js` → `ask.html` → pulsar **Instalar**), que es la única vía fiable en sesión en este entorno.
- **APIs GM**: un único userscript con `@grant` de todo; 200 operaciones por prueba; 50 peticiones HTTP secuenciales a `/echo` para `GM_xmlhttpRequest` y `GM.xmlHttpRequest` (promesa).
- **Gestor**: 500 scripts + uno de 300 KB; se mide el tiempo hasta tener las filas pintadas, la búsqueda, el orden por columna, el filtro y el heap JS con `Runtime.getHeapUsage`.
- **Editor**: abrir el script de 300 KB y esperar a que el editor (CodeMirror) contenga los 307.251 caracteres; después se cronometra insertar texto en la primera línea (síncrono y hasta el doble `requestAnimationFrame`).
- **Paquete**: suma de los archivos de la extensión (sin `docs/`, `blood/`, `tools/` ni el README) y su `gzip -9`.

### 2.3 Limitaciones y honestidad

- **Tampermonkey 5.5.1 unpacked en Brave headless no ejecuta userscripts después de reiniciar el navegador** (se probó esperando 3, 8, 15 y 20 s; sus dos envoltorios siguen registrados en `chrome.userScripts.getScripts()` y las metas persisten en `chrome.storage.local`, pero los scripts no se inyectan). Por eso **todo lo medido de Tampermonkey es dentro de una misma sesión**, justo después de instalarlo por su diálogo. Bloodmonkey sí sobrevive al reinicio.
- La importación JSON/ZIP de Tampermonkey desde su pestaña Utilidades no llegó a instalar nada en este entorno (progreso hasta 100 % y ningún error visible), así que su registro se midió por la vía de instalación por URL.
- El dashboard nuevo de Tampermonkey 5.5.1 no expone en el DOM ningún campo de búsqueda de texto (solo casillas y su filtro multiselect), así que **la búsqueda/orden de Tampermonkey no está medida**; en Bloodmonkey sí.
- El editor de Tampermonkey se abre en una **pestaña nueva** (`options.html#nav=<uuid>`) y se lanza con su icono *Editar*; el de Bloodmonkey se abre en la misma pestaña del gestor. Los tiempos incluyen esa diferencia.
- Es una máquina de 4 hilos y 3,7 GB con el navegador del usuario abierto: las operaciones pesadas varían hasta 2× entre pasadas. Por eso se repite y se publican medianas y rangos (y el JSON con todos los valores). Las cifras de `GM_xmlhttpRequest` (27×) y del paquete se mantienen en todas las pasadas.
- Los heaps son `Runtime.getHeapUsage` (JS usado/total), sin forzar recolector; los instantes de medida son parecidos pero no idénticos (p. ej. el service worker de Bloodmonkey se mide tras importar, el de Tampermonkey tras las cargas).
- No se mide: red externa, Firefox/Safari/móvil, interfaz con ventana visible, ni utilidades como WebDAV, MCP o sincronización.

## 3. Tamaño del paquete

| | Bloodmonkey 2.36.0 | Bloodmonkey 2.37.0 | **Bloodmonkey 2.38.0** | Tampermonkey 5.5.1 |
| :--- | ---: | ---: | ---: | ---: |
| Archivos de la extensión | 50 | 50 | **50** | 85 |
| Bytes sin comprimir | 1.880.533 (1,8 MiB) | 2.074.706 (2,0 MiB) | **2.087.593 (2,0 MiB)** | 5.205.612 (5,0 MiB) |
| gzip -9 | 564.076 | 626.494 (0,6 MiB) | **630.993 (0,6 MiB)** | 1.695.972 (1,6 MiB) |

- En Bloodmonkey 2.38.0 el mayor peso es el núcleo (`wasm/core.wasm`, 900.660 B: es donde viven los 4 catálogos i18n), seguido de `manager.js` (176 KB), CodeMirror 5.65.16 vendorizado (170 KB + 83 KB del keymap Vim) y `background.js` (172 KB).
- En Tampermonkey destacan `background.js` (615 KB), `extension.js` (535 KB), `editor.js` (410 KB), `style.css` (435 KB) y `vendor/eslint/eslint.js` (1,5 MB).
- La comparación de tamaño es entre paquetes instalados; ninguno de los dos incluye userscripts (ambos los guardan en el navegador).

## 4. Rendimiento

### 4.1 Carga de página con N scripts

Mediana de las 3 cargas en caliente (ms desde el inicio de la navegación). Entre paréntesis, scripts que realmente se ejecutaron (en Tampermonkey faltan 1–3 instalaciones de las 500 por fallos del diálogo de instalación con 500 peticiones seguidas; en Bloodmonkey entran todos).

| N | Gestor | 1.er script | Último script | `DOMContentLoaded` | Fin de carga (`load`) |
| ---: | :--- | ---: | ---: | ---: | ---: |
| 50 | Bloodmonkey 2.37.0 (50) | **39** | **183** | **26** | 209 |
| 50 | Tampermonkey 5.5.1 (49) | 404 | 441 | 240 | 242 |
| 200 | Bloodmonkey 2.37.0 (200) | **53** | **666** | **24** | 928 |
| 200 | Tampermonkey 5.5.1 (199) | 838 | 952 | 434 | 436 |
| 500 | Bloodmonkey 2.37.0 (500) | **166** | 2.278 | **45** | 4.498 |
| 500 | Tampermonkey 5.5.1 (497) | 676 | **968** | 294 | 295 |

Valores de las 4 cargas (fría + 3 en caliente), por script:

| N | Bloodmonkey 2.37.0: 1.er script / último script | Tampermonkey 5.5.1: 1.er script / último script |
| ---: | :--- | :--- |
| 50 | 135→254 · 33→183 · 41→186 · 39→181 | 222→255 · 404→441 · 651→704 · 246→281 |
| 200 | 109→584 · 59→666 · 53→639 · 53→678 | 604→802 · 821→955 · 838→952 · 929→1.113 |
| 500 | 298→1.578 · 166→2.278 · 181→2.726 · 142→1.977 | 1.099→1.511 · 989→1.402 · 676→968 · 398→642 |

Referencia de Bloodmonkey 2.36.0 (mismas condiciones, mediana en caliente): 50 scripts 43→226 ms; 200 scripts 66→804 ms; 500 scripts 152→2.314 ms.

**Lectura**:

- Bloodmonkey **no carga la página** con trabajo propio (su `DOMContentLoaded` es el de la página sola: 24–45 ms); sus scripts los inyecta el navegador de forma nativa y arrancan antes (39–166 ms). Tampermonkey registra dos envoltorios para `<all_urls>` que arrancan en `document_start` y el `DOMContentLoaded` sube a 240–434 ms según el caso.
- Tampermonkey **reparte el código de todos los scripts desde un único envoltorio**, así que el coste marginal por script es menor (~0,6–1,2 ms frente a ~4–5 ms de Bloodmonkey, que registra cada script por separado en `chrome.userScripts`). Con 50 y 200 scripts Bloodmonkey acaba antes; con 500 Tampermonkey termina antes (0,97 s frente a 2,28 s) pero empieza 0,5 s más tarde.
- En Tampermonkey se observa **deriva entre cargas**: cuanto más se repite la carga en la misma sesión, más tarde arrancan sus scripts (p. ej. N=50: 222 → 246 → 404 → 651 ms). No ocurre en Bloodmonkey.

### 4.2 Registro e instalación

| Prueba | Bloodmonkey 2.36.0 | Bloodmonkey 2.37.0 | Tampermonkey 5.5.1 |
| :--- | ---: | ---: | ---: |
| Registrar 50 scripts | 633 ms (12,7 ms/script) | **107 ms** (2,1 ms/script) | 69,8 s (1.396 ms/script) |
| Registrar 200 scripts | 13.641 ms (68 ms/script) | **385 ms** (1,9 ms/script) | 277 s (1.385 ms/script) |
| Registrar 500 scripts | 85.912 ms (172 ms/script) | **1.902 ms** (3,8 ms/script) | 709 s (1.418 ms/script; mediana 1.381, p95 1.635) |
| Guardar 1 script (incremental) | — | 1 sola llamada de registro | — |
| Exportar todo a JSON (500) | 141 ms / 1,00 MB | **11 ms** / 1,00 MB | 78 ms / 1,43 MB |

- **No es una comparación 1:1**: Bloodmonkey registra los 500 en una importación de respaldo sin diálogo (JSON), mientras que Tampermonkey los instala de uno en uno pasando por su página de confirmación (abrir el `.user.js`, esperar `ask.html`, pulsar Instalar). Los ~1,4 s por script de Tampermonkey son casi todo ida y vuelta de su interfaz; no miden su almacenamiento. Aun así, es la forma real de instalar 500 scripts en Tampermonkey y de importarlos en Bloodmonkey.
- El coste de Bloodmonkey 2.36.0 era **cuadrático** (cada llamada a `chrome.userScripts.register` con un solo script reescribe el registro completo): 12,7 → 68 → 172 ms por script. En 2.37.0 se compilan los códigos y se registran en bloques de 50 con una sola llamada por bloque (si un bloque falla se cae a registro individual), lo que deja el coste en 1,9–3,8 ms por script: **45× más rápido** con 500.
- En estado estable, añadir un script de 300 KB a un registro de 503 tarda 0,84 s (de ellos 0,14 s de sincronización).
- Tras reiniciarse el service worker en 2.37.0, la primera sincronización tenía que reconciliar el registro (las firmas vivían en memoria): con 500 scripts pequeños ya registrados y uno nuevo de 300 KB tardó 25–31 s (bajaba los 500 con `unregister`, los volvía a registrar en lotes y sumaba el grande); desde un registro vacío, 500 scripts con el de 300 KB tardaban 2,6–8,4 s. **Resuelto en 2.38.0** con las firmas persistidas: ver §6.1.

### 4.3 APIs `GM_*` / `GM.*`

Tiempos de 200 operaciones (100 en las de promesa), en milisegundos, dentro de un userscript con todos esos `@grant`:

| Prueba | Bloodmonkey 2.37.0 | Tampermonkey 5.5.1 |
| :--- | ---: | ---: |
| `GM_setValue` ×200 | 70,0 | **24,9** |
| `GM_getValue` ×200 | **0,3** | 1,4 |
| `GM_getValues` ×200 | **0,7** | 2,2 |
| `GM_listValues` ×200 | 17,9 | **0,7** |
| `GM_setValue` + `GM_deleteValue` ×200 | 138,5 | **35,6** |
| `GM.setValue` (promesa) ×100 | **1,3** | 7,8 |
| `GM.getValue` (promesa) ×100 | **0,1** | 0,4 |
| `GM_xmlhttpRequest` ×50 (secuencial, a `/echo`) | **273,7** (5,5 ms c/u) | 7.368,7 (147 ms c/u) |
| `GM.xmlHttpRequest` (promesa) ×50 | **244,1** (4,9 ms c/u) | 7.222,0 (144 ms c/u) |
| `fetch()` ×50 (referencia de la red local) | **134,3** | 203,5 |

- La diferencia de `GM_xmlhttpRequest` es el dato más llamativo: **27×** (y se repite en las dos pasadas: 274–291 ms frente a 6.937–7.369 ms). Bloodmonkey ejecuta la petición en el service worker con `fetch`; Tampermonkey pasa por su capa de permisos y un puente más costoso en cada petición.
- `GM_setValue` síncrono de Bloodmonkey es más lento porque además deja el valor en `localStorage` del origen envía una instantánea al service worker (para el visor de almacenamiento y el respaldo); su lectura síncrona es 5× más rápida. La versión con promesa (`GM.setValue`) es 6× más rápida en Bloodmonkey.
- `GM_info`, `@require`, `@resource`, `GM_addStyle`, `GM_addElement`, `GM_registerMenuCommand`, `GM_notification`, `GM_addValueChangeListener` (local y remoto), `GM_setClipboard`, `GM_log`, `GM_download`, `GM_openInTab`, `unsafeWindow`: comprobados en la suite de compatibilidad (§5).

### 4.4 Gestor con 500 scripts y editor de 300 KB

| Prueba | Bloodmonkey 2.37.0 | Tampermonkey 5.5.1 |
| :--- | :--- | :--- |
| Filas pintadas en el gestor (500 scripts + 300 KB) | 1,30–3,30 s (mediana 1,75 s en 3 pasadas; 1,80 s en el banco) | 1,64 s (508 filas) |
| Heap JS del gestor | 10,4 MiB usados / 23,5 MiB totales | 22,4 MiB / 37,2 MiB |
| Buscar «Bench Load 49» (sincronizar + pintar) | 24–72 ms (mediana 35 ms; 501 → 11 filas) | no medido |
| Filtrar desactivados | 27–138 ms (mediana 45 ms) | no medido |
| Ordenar por tamaño (501 filas), hasta pintar | **0,18–0,30 s** (mediana 0,28 s; 2.38.0), síncrono 70–131 ms; en 2.37.0: 0,40–1,55 s (mediana 0,79 s) | no medido |
| Abrir el script de 300 KB en el editor | **487 ms** (mediana de 3; rango 480–874 ms) | 607 ms (abre en pestaña nueva) |
| Escribir en la línea 1 del editor (síncrono / pintado) | **10–17 ms** / 24–33 ms | 22,8 ms / 24 ms |
| Heap de la página del editor | 12,0–17,2 MiB | 7,5 MiB (pestaña dedicada) |

- Ordenar 500 filas era la operación más lenta del gestor de Bloodmonkey (en 2.37.0 reconstruía las 500 filas `li` en cada cambio; en 2.36.0, 635 ms en una pasada). En 2.38.0 las filas se reutilizan al ordenar, buscar o filtrar: **0,28 s** de mediana hasta pintar (rango 0,18–0,30 s), sin reconstruir el DOM.
- En Tampermonkey no se pudo medir la búsqueda ni el orden de su dashboard nuevo (sin campo de texto en el DOM y con su filtro multiselect). Su carga inicial con 508 filas sí es comparable.

### 4.5 Memoria del service worker y exportación

| | Bloodmonkey 2.37.0 | Tampermonkey 5.5.1 |
| :--- | ---: | ---: |
| Heap del SW con 200 scripts | 6,3 MiB usados / 9,0 MiB totales | — |
| Heap del SW con 500 scripts | **15,2 MiB / 19,4 MiB** | 37,6 MiB / 77,9 MiB |
| Exportar todo a JSON (≈500 scripts) | 11 ms, 1,00 MB | 78 ms, 1,43 MB |

- El heap de Bloodmonkey se midió justo después de importar; el de Tampermonkey tras importar e instalar por URL y después de las cargas de página. Aun así, la diferencia (2,5× usado, 4× total) es consistente con que Tampermonkey mantenga todo el estado y los scripts en su service worker. (MiB = 1.048.576 bytes.)

## 5. Compatibilidad

Suite de 21 pruebas ejecutada con el mismo userscript en los dos gestores (`@require`, `@resource` con `#md5`, `@connect`, 21 `@grant`):

| Prueba | Bloodmonkey | Tampermonkey |
| :--- | :---: | :---: |
| DOM accesible (`documentElement.setAttribute`) | ok | ok |
| `@require` ejecutado antes del script (`window.__SD_REQ_LIB__ === '42'`) | ok | ok |
| `GM_info.script.name` | ok | ok |
| `GM_getResourceText` | ok | ok |
| `GM_getResourceURL` (`data:`/`blob:`) | ok | ok |
| `GM_setValue` / `GM_getValue` / `GM_deleteValue` | ok | ok |
| `GM_setValues` / `GM_getValues` / `GM_deleteValues` / `GM_listValues` | ok | ok |
| `GM_addStyle` | ok | ok |
| `GM_addElement` | ok | ok |
| `GM_registerMenuCommand` / `GM_unregisterMenuCommand` | ok | ok |
| `GM_notification` | ok | ok |
| `GM_log` | ok | ok |
| `GM_setClipboard` | ok | ok |
| `unsafeWindow` (sin `@grant`) presente | presente | presente |
| `GM_download` presente | ok | ok |
| `GM_openInTab` presente | ok | ok |
| `GM_addValueChangeListener` / `GM_removeValueChangeListener` | ok | ok |
| `GM.setValue` / `GM.getValue` (promesas) | ok | ok |
| Disparo de `GM_addValueChangeListener` al cambiar el valor | ok | ok |
| `GM_xmlhttpRequest` GET | ok | ok |
| `GM_xmlhttpRequest` POST JSON con `responseType: 'json'` | ok | ok |
| `GM.xmlHttpRequest` (promesa) | ok | ok |

Otras sondas:

| Sonda | Bloodmonkey 2.37.0 | Tampermonkey 5.5.1 |
| :--- | :--- | :--- |
| `@match http://127.0.0.1/inc/*` en `/inc/page` | ejecuta | ejecuta |
| `@match http://127.0.0.1/inc/*` en `/page` | no ejecuta | no ejecuta |
| `@include /\/regexp\//` en `/regexp/page` | ejecuta | ejecuta |
| `@match http://example.invalid/*` (no casa) | no ejecuta | no ejecuta |
| `@run-at document-start`, página instantánea | 27 ms, `readyState=loading`, sin `<body>` | 107 ms, `readyState=complete`, con `<body>` |
| `@run-at document-start`, página con `<script src>` de 1,5 s | 116 ms (frío) / 29 ms (caliente), `loading`, sin `<body>` | 82 ms / 94 ms, `loading`, sin `<body>` |
| `@grant unsafeWindow`: `unsafeWindow.__benchUnsafe = 1` visible en la página | sí | sí |
| `@grant unsafeWindow`: `window.__benchSandbox = 1` del script | **se filtra a la página** (se ejecuta en `MAIN`) | no se filtra (sandbox) |
| `@connect 127.0.0.1` a `127.0.0.1` (ajustes por defecto) | bloqueado (`connect_not_allowed:127.0.0.1`) + aviso para permitir | permitido directamente |
| Igual, tras conceder permiso («Permitir siempre») | `loaded:200` | `loaded:200` |
| `@require` con `#sha256=000…0` | instalación rechazada; el script no se ejecuta | se instala y ejecuta; la librería no se carga (`window.__SD_REQ_LIB__` indefinido) |

Sobre `document-start`: en una página instantánea el script de Tampermonkey llega cuando la página ya ha terminado de cargar (`readyState=complete`) porque su puesta en marcha tarda ~60–80 ms más que Bloodmonkey; en la página lenta se ve que **ninguno de los dos espera al `load`**: ambos ejecutan con la página a medias (`loading`, sin `<body>`). Es decir, los dos cumplen `document-start`; Bloodmonkey arranca algo antes.

## 6. Qué se ha mejorado a raíz de los datos (2.37.0 y 2.38.0)

| | 2.36.0 | 2.37.0 | Mejora |
| :--- | ---: | ---: | :--- |
| Importar y registrar 49 scripts | 633 ms | 107 ms | 5,9× |
| Importar y registrar 199 scripts | 13.641 ms | 385 ms | 35× |
| Importar y registrar 499 scripts | 85.912 ms | 1.902 ms | **45×** |
| Carga de página con 500 scripts (último script, mediana caliente) | 2.314 ms | 2.278 ms | igual |
| Gestor con 500 scripts: ordenar hasta pintar | 635 ms (1 pasada) | 401–1.553 ms (3 pasadas) | sin mejora concluyente |

El registro en lote (bloques de 50 en una llamada a `chrome.userScripts.register`, con caída a registro individual si un bloque falla) elimina el comportamiento cuadrático. El resto de cambios de 2.37.0 son idiomas (fr/de, Blood 3.11.0) y la lista del gestor en un `DocumentFragment` (sin mejora medible, se mantiene por ser más limpio).

### 6.1 Actualización 2.38.0 (medido después de las tablas anteriores)

| Prueba | Antes (2.37.0) | Ahora (2.38.0) |
| :--- | :--- | :--- |
| Reiniciar el service worker con 500 scripts y no cambiar nada | se re-registraban los 501 (hasta 25–31 s sobre un registro existente) | **0 registros** (~0,4 s: reconciliar con `getScripts()` y comprobar las firmas guardadas) |
| Igual, guardando 1 script pequeño o importando uno de 300 KB | 1 llamada de 1 tras re-registrar todo lo demás | **1 llamada de 1** (0,8–1,0 s en total con la máquina cargada) |
| Igual, desactivando / reactivando / editando / borrando un script | — | solo ese script (1 `unregister` o 1 `register` de 1) |
| Chrome pierde un registro (p. ej. tras reiniciar el navegador) | — | la siguiente sincronización vuelve a registrar solo ese; un `Duplicate script ID` de Chrome se adopta sin error |
| Ordenar 501 filas hasta pintar (3 pasadas, mediana) | 0,79 s (0,40–1,55 s) | **0,28 s** (0,18–0,30 s) |
| Buscar / filtrar (mediana hasta pintar) | 35 / 45 ms | 41 / 34 ms (igual: ya se reconstruía poco) |
| Aviso de «script lento» (overhead) | — | ~440 caracteres más de código inyectado por script (dos `performance.now()` y una comprobación); la carga con 500 scripts sigue en el rango de 2,3–2,6 s (sin cambio apreciable) |
| Paquete | 2,07 MB / 626.494 B gzip | 2,10 MB / 636.567 B gzip (2.39.0; +9,5 KB sobre 2.37.0: i18n, aviso de script lento y seguridad) |

### 6.2 Actualización 2.39.0 (seguridad, sin cambios de rendimiento)

La 2.39.0 es una revisión de seguridad y robustez (ver [AUDITORIA.md](AUDITORIA.md)): autorización de los mensajes del service worker con lista blanca de tipos y token por script, un mundo aislado por script (`worldId: scriptdeck-<id>`) y valores GM cifrados en reposo. No se ha vuelto a pasar el banco completo: el trabajo añadido por ejecución de script es una comprobación de prefijo `sdg1:` y un descifrado SHA-256-CTR + MAC sólo al leer/escribir valores GM (el registro y la carga de página no cambian de diseño); el coste medible es de tamaño.

| Dato | 2.38.0 | 2.39.0 |
| :--- | :--- | :--- |
| Paquete de la extensión (sin comprimir / gzip) | 2.074.706 B / 626.494 B | **2.104.242 B / 636.567 B** (+29,5 KB / +10 KB gzip) |
| `background.js` / `gm-core.js` / `bridge.js` | 168.441 / 44.667 / 2.508 B | 181.098 / 53.651 / 3.817 B |
| Núcleo Blood (`wasm/core.wasm`, 3.12.0) | 900.660 B | 900.660 B (sin cambios) |

Resultados en bruto: `docs/bench/results_bm_persist.json` (firmas en frío), `docs/bench/results_micro_mgr_238.json` (3 pasadas de gestor y editor con reutilización de filas), `docs/bench/results_bm_238.json` (banco completo con 2.38.0) y `docs/bench/results_bm_238_note.txt`.

### 6.3 Actualización 2.40.0 (marca propia y licencia; mismos datos)

La 2.40.0 sustituye la réplica de marca por la identidad **Bloodmonkey** (iconos, cabecera carmesí con patrón de gotas, textos, mascota y página de instalación propios), añade la licencia MIT y renombra el repositorio a `clevervi/Bloodmonkey`. No cambia el motor ni el rendimiento: el paquete crece ~7 KB (sobre todo por los iconos PNG nuevos) y el núcleo Blood se recompila (3.12.1) solo para cambiar textos y la raíz del menú contextual.

| Dato | 2.39.0 | 2.40.0 |
| :--- | :--- | :--- |
| Paquete de la extensión (sin comprimir / gzip) | 2.104.242 B / 636.567 B | **2.111.325 B / 644.389 B** (+7,1 KB / +7,8 KB gzip) |
| `wasm/core.wasm` (Blood 3.12.1) | 900.660 B | 899.923 B |
| Licencia | sin `LICENSE` | **MIT** |

## 7. Capturas lado a lado

Mismos 9 userscripts de demostración en perfiles limpios, misma ventana (1400×900; popup 420×640):

| | Tampermonkey 5.5.1 | Bloodmonkey 2.37.0 |
| :--- | :---: | :---: |
| Gestor | ![TM gestor](capturas/comparativa/tampermonkey-gestor.png) | ![BM gestor](capturas/comparativa/bloodmonkey-gestor.png) |
| Editor | ![TM editor](capturas/comparativa/tampermonkey-editor.png) | ![BM editor](capturas/comparativa/bloodmonkey-editor.png) |
| Popup | ![TM popup](capturas/comparativa/tampermonkey-popup.png) | ![BM popup](capturas/comparativa/bloodmonkey-popup.png) |
| Gestor con 500 scripts (banco) | ![TM 500](capturas/comparativa/500-tampermonkey.png) | ![BM 500](capturas/comparativa/500-bloodmonkey.png) |
| Editor con el script de 300 KB (banco) | ![TM 300 KB](capturas/comparativa/300kb-tampermonkey.png) | ![BM 300 KB](capturas/comparativa/300kb-bloodmonkey.png) |

## 8. Conclusión

- **Compatibilidad**: empate medido (21/21) con una diferencia de enfoque: Bloodmonkey pone `@grant unsafeWindow` en el mundo de la página y Tampermonkey lo deja en su sandbox con proxy; Bloodmonkey rechaza un SRI incorrecto y pregunta por `@connect` por defecto, Tampermonkey no.
- **Rendimiento**: Bloodmonkey es mucho más rápido en `GM_xmlhttpRequest`, en tamaño, en memoria del service worker, en `GM_getValue`/`GM_getValues`, en `document-start` y en no penalizar la carga de la página; Tampermonkey es más rápido en `GM_setValue` síncrono y en el coste marginal por script cuando hay cientos. El registro en lote de la 2.37.0 deja la importación de 500 scripts en menos de 2 s.
- **Optimizaciones aplicadas en 2.38.0** a partir de estos datos: firmas de registro persistidas (sin re-registrar todo tras reiniciar el service worker) y lista del gestor con reutilización de filas (ordenar 500 filas: 0,28 s de mediana).
- **Lo que queda por implementar** para igualar a Tampermonkey 5.5.1: ver [TAMPERMONKEY_PARITY.md](TAMPERMONKEY_PARITY.md) (editor externo VS Code, nubes OAuth, Firefox). El aviso de «script lento» ya está implementado en 2.38.0.