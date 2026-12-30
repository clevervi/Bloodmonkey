<div align="center">
  <img src="docs/banner.png" alt="ScriptDeck: userscripts nativos para navegadores Chromium" width="100%">
</div>

# ScriptDeck

**ScriptDeck** es una extensión ligera para navegadores basados en Chromium que ejecuta userscripts como content scripts nativos. Su propuesta es sencilla: menos capas, inyección directa y control explícito de lo que se ejecuta en cada pestaña.

## Comparativa de gestores de userscripts

| Criterio | ScriptDeck | Tampermonkey | Violentmonkey | Greasemonkey |
| :--- | :--- | :--- | :--- | :--- |
| **Enfoque** | Ejecutor ligero de catálogo local | Gestor completo de userscripts | Gestor completo open source | Gestor clásico para Firefox |
| **Navegadores** | Basados en Chromium: Chrome, Edge, Brave, Opera… | Chrome, Edge, Firefox, Safari y Opera | Chrome, Edge, Firefox, Opera y otros WebExtensions | Firefox (escritorio y Android) |
| **Motor de inyección** | Content scripts nativos con `chrome.scripting` | API `userScripts` e inyección gestionada por la extensión | API `userScripts` e inyección gestionada por la extensión | API de WebExtensions |
| **Permiso `userScripts` en Chromium MV3** | No necesario | Sí: interruptor **Allow User Scripts** (Chrome 138+) o modo desarrollador | Sí: interruptor **Allow User Scripts** (Chrome 138+) o modo desarrollador | No aplica |
| **Inicio de ejecución** | `document_start`, en mundos `ISOLATED` o `MAIN` | Según metadatos del script | Según metadatos del script | Según metadatos del script |
| **Instalar scripts desde URL o archivo** | No: catálogo local del proyecto | Sí | Sí | Sí |
| **Editor integrado** | No | Sí | Sí | Sí (básico) |
| **Actualización automática de scripts** | No: se actualiza con la extensión | Sí | Sí | Sí |
| **Sincronización en la nube** | No | Sí | Sí (Dropbox, OneDrive, Google Drive, WebDAV y otros) | No (copia manual) |
| **Cobertura de APIs `GM_*`** | Parcial: almacenamiento, estilos, portapapeles, pestañas, descargas, XHR, info y `unsafeWindow` | Amplia | Amplia | API moderna `GM.*` basada en promesas |
| **Control por script** | Popup con estado, scripts aplicables a la pestaña, interruptor y recarga | Panel de control | Panel de control | Menú del mono |
| **Interfaz** | Popup compacto | Panel completo | Panel completo | Menú compacto |
| **Código fuente** | Repositorio del proyecto | Propietario | Abierto (MIT) | Abierto (MIT) |

> Nota: las funciones de Tampermonkey, Violentmonkey y Greasemonkey se contrastaron con su documentación pública; pueden variar según el navegador y la versión.

## Diferencias clave

- **Inyección nativa sin `userScripts`.** ScriptDeck registra cada userscript con `chrome.scripting.registerContentScripts` en `document_start`. No necesita el permiso `userScripts` ni el interruptor **Allow User Scripts** que exigen los gestores tradicionales en Chromium MV3.
- **Registro persistente.** Los scripts se registran con `persistAcrossSessions: true`, por lo que siguen activos entre sesiones sin depender del service worker para inyectarse. El service worker solo interviene en operaciones como `GM_xmlhttpRequest` o `GM_download`.
- **Control explícito.** En una instalación nueva, ningún script se ejecuta hasta que se activa manualmente en el popup. El popup muestra los scripts aplicables a la pestaña actual, permite activarlos o desactivarlos y ofrece un botón para recargar la página.
- **Badge informativo.** El icono de la extensión muestra cuántos scripts activos coinciden con la URL actual.
- **Dos contextos de ejecución.** Cada script puede ejecutarse en mundo aislado (`ISOLATED`, con shim de APIs `GM_*`) o en el mundo de la página (`MAIN`, con puente hacia el service worker) según necesite acceder a los objetos globales del sitio.
- **Ligero por diseño.** No incluye panel de administración, editor, sincronización ni actualizaciones automáticas de scripts. Esa simplicidad es deliberada: ScriptDeck está pensado para conjuntos de scripts controlados desde el propio proyecto.

## ¿Cuál elegir?

| Si necesitas… | Opción recomendada |
| :--- | :--- |
| Ejecutar un conjunto fijo de userscripts en Chromium con mínima sobrecarga y control por pestaña | **ScriptDeck** |
| Instalar scripts desde la web, editarlos y mantenerlos actualizados sin tocar código | Tampermonkey o Violentmonkey |
| Un gestor open source en Chrome, Edge o Firefox con sincronización | Violentmonkey |
| Un gestor clásico y sencillo en Firefox | Greasemonkey |

<p align="center"><sub>ScriptDeck · Extensión Manifest V3 para navegadores basados en Chromium</sub></p>
