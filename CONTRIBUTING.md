# Contribuir a Bloodmonkey

Gracias por el interés. Este documento resume cómo montar el entorno, qué se espera de un cambio y cómo comprobarlo.

## Entorno

- **Navegador**: Brave o Chrome/Chromium 133+ (el proyecto se prueba en Brave 158 en modo headless).
- **Node.js** 20+ (probado con Node 26) para `tools/validate.mjs`, `tools/sdcli.mjs` y el servidor MCP.
- **Blood 0.0.28** (`https://github.com/anomalyco/blood`) y **LLVM/Clang 16+ con `wasm-ld`** para recompilar el núcleo (`wasm/core.wasm`). Solo son necesarios si tocas `blood/*.blood`; el WASM compilado se versiona.
- PowerShell en Windows o bash en Linux/macOS.

## Puesta en marcha

```powershell
# 1) Comprobar el repositorio y el núcleo WASM (no necesita clang)
node tools\validate.mjs

# 2) Paquete Blood (si tienes blood en el PATH)
cd blood
blood check .
blood test --engine vm

# 3) Recompilar el núcleo tras cambiar blood/*.blood
.\tools\build_wasm.ps1 -Clang "C:\ruta\clang.exe" -WasmLd "C:\ruta\wasm-ld.exe"
```

Para probar la extensión a mano: `brave://extensions` → *Modo de desarrollador* → *Cargar descomprimida* → esta carpeta → *Detalles* → activar **Permitir secuencias de comandos del usuario** → *Recargar*.

## Dónde va cada cosa

| Si cambias… | Actualiza también… |
| :--- | :--- |
| Lógica de cabeceras, matching, plan, filtros, seguridad, i18n | `blood/*.blood`, recompila `wasm/core.wasm` y sube `CORE_VERSION` (`blood/core.blood`) |
| Service worker, registro de userScripts, mensajes `SD_*` | `background.js`; si añades un mensaje nuevo que envíe un userscript, añádelo a `USERSCRIPT_MESSAGE_TYPES` (y a `SCRIPT_ROUTES` de `bridge.js` si también se usa desde `MAIN`) |
| APIs `GM_*` / `GM.*` | `gm-core.js` (compartido por los dos transportes) y, si aplica, `transport-user.js`, `transport-main.js`, `bridge.js` |
| Gestor / popup / página de instalación | `manager.js/.html/.css`, `popup.js/.html/.css`, `install.js/.html/.css` y las cadenas i18n |
| Textos visibles | `blood/i18n.blood` vía el generador (es → en/pt-BR/fr/de) y `tools/validate.mjs` |
| Versión | `manifest.json` y, si cambia el núcleo, `blood/core.blood`; más los literales de `tools/validate.mjs` |

## Reglas del proyecto

- **Nada de código, CSS, iconos, marca ni textos de Tampermonkey**: se reconstruye midiendo su comportamiento. Los textos, iconos y la marca (Bloodmonkey) son propios; Tampermonkey® se menciona solo como referencia de compatibilidad.
- **La lógica va en Blood** siempre que sea posible; el JS es la glue que Chrome exige (API de usuario, DOM, service worker).
- **No se empaquetan userscripts ni catálogos**: `tools/validate.mjs` falla si aparecen `scripts/`, `meta/`, `main/`, `catalog.js` o similares.
- **Privacidad**: nada de telemetría ni peticiones fuera de las que pide el usuario o sus scripts.
- **Compatibilidad**: no se rompe ninguna API `GM_*`/`GM.*` ni directiva existente; los cambios de comportamiento se documentan en `CHANGELOG.md` y en `docs/TAMPERMONKEY_PARITY.md`.
- **Mensajes `SD_*`**: los de gestión solo se aceptan desde páginas internas; los de userscripts deben ir en `USERSCRIPT_MESSAGE_TYPES` y en `SCRIPT_ROUTES` de `bridge.js`.
- **Estilo JS**: 2 espacios, comillas simples, punto y coma, `function`/`const`/`let` clásicos; sin dependencias nuevas en tiempo de ejecución (lo vendorizado va en `vendor/` con su licencia, y se anota en `THIRD-PARTY-NOTICES.md`).
- **Licencia**: el proyecto es MIT (`LICENSE`). Al enviar un pull request aceptas que tu aporte se publique bajo la misma licencia.

## Pruebas antes de abrir un pull request

```powershell
node tools\validate.mjs           # comprobaciones del repositorio y del WASM
node tools\e2e-smoke.mjs          # smoke test E2E real sobre Brave/Chromium headless
node tools\package.mjs            # verifica el empaquetado ZIP limpio en dist/
cd blood; blood check .; blood test --engine vm; cd ..
```

- Si tocas la interfaz o el service worker, prueba a mano el flujo afectado en un perfil limpio (cargar extensión, activar el interruptor de user scripts, instalar un script de `examples/` o desde URL).
- Para publicar una versión nueva, sube la versión en `manifest.json`, crea el tag `vX.Y.Z` y empújalo: [`.github/workflows/release.yml`](.github/workflows/release.yml) validará todo y adjuntará el ZIP limpio y `SHA256SUMS.txt` a la Release de GitHub.

## Commits y pull requests

- Trabaja siempre en una rama propia (`feat/tema-corto` o `fix/tema-corto`) creada desde `main`; valida los cambios antes de abrir el pull request o fusionar a `main`.
- Commits en español, con el estilo del historial actual: `Bloodmonkey 2.XX.Y: resumen corto` y viñetas con lo cambiado y lo probado.
- Un PR por tema; describe el problema, la solución, cómo lo has probado y si afecta a la paridad con Tampermonkey o a la seguridad.
- Si el cambio altera la seguridad (mensajes, permisos, CSP, SRI, `@connect`), indícalo en el PR.

## Seguridad

Para vulnerabilidades, sigue [SECURITY.md](SECURITY.md) (no abras un issue público).