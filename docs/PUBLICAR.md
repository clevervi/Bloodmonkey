# Publicación del repositorio (estado 2.40.0)

`clevervi/Bloodmonkey` (antes `clevervi/Scriptdesk`) es **público** desde el 1 de enero de 2027. Resumen de lo hecho y de los pasos por si hay que repetir o actualizar algo.

## Decisiones tomadas (2.40.0)

- **Marca**: **Bloodmonkey**. La extensión, el gestor, el popup, la página de instalación, la mascota («Bloo») y los iconos (gota de sangre sobre cuadrado carmesí) son propios. Tampermonkey® se menciona solo como referencia de compatibilidad en la documentación y en el descargo legal; no queda marca, autor, redes ni iconos de Tampermonkey en la interfaz.
- **Licencia**: **MIT** (`LICENSE`, © 2026-2027 clevervi), compatible con CodeMirror 5.65.16 y Acorn (MIT, ver `THIRD-PARTY-NOTICES.md`).
- **Repositorio**: renombrado a `clevervi/Bloodmonkey` (GitHub mantiene redirección desde `Scriptdesk`). Badges, plantillas y documentación usan la URL nueva.

## Metadatos de GitHub

| Ajuste | Estado |
| :--- | :--- |
| Visibilidad | **Pública** (`gh repo edit clevervi/Bloodmonkey --visibility public --accept-visibility-change-consequences`) |
| Descripción | Puesta con `gh repo edit` |
| Temas (`topics`) | Puestos: `userscript-manager`, `userscripts`, `userscript`, `tampermonkey-alternative`, `brave-extension`, `chrome-extension`, `manifest-v3`, `webassembly`, `blood`, `bloodmonkey` |
| Imagen de vista previa social (*Settings → General → Social preview*) | **Subida**: `docs/social-preview.png` (1280×640). Verificado con `usesCustomOpenGraphImage: true` y la URL de `openGraphImageUrl` (PNG de 108.275 B). Nota: GitHub solo muestra *Social preview* cuando el repositorio es público (o ya tenía una imagen), por eso se cambió la visibilidad antes de subirla; la API no permite hacerlo por CLI |
| Página web | Vacía (se puede enlazar el README) |
| Plantillas de issues y PR | En `.github/` |
| `SECURITY.md`, `CONTRIBUTING.md`, `LICENSE`, `THIRD-PARTY-NOTICES.md` | Incluidos |
| CI | `.github/workflows/ci.yml` (validate + Blood check/test) |

## Contenido publicado

- `README.md` (ES) y `README.en.md` (EN) con banner, demo animada, capturas reales, comparativa medida, badges (versión, núcleo Blood, tests, validate, idiomas, Manifest V3, licencia MIT, seguridad, CI) y descargo de afiliación.
- `docs/AUDITORIA.md` + `SECURITY.md`: auditoría 2.39.0 (vulnerabilidades críticas/altas corregidas y probadas) y modelo de seguridad.
- `docs/COMPARATIVA.md` + `docs/bench/`: banco reproducible frente a Tampermonkey 5.5.1 (mismo Brave, misma máquina, perfiles limpios).
- `docs/TAMPERMONKEY_PARITY.md`, `docs/GUIA.md`, `docs/MANAGED_POLICY.md`, `CHANGELOG.md`.
- `docs/capturas/` (gestor claro/oscuro, editor claro/oscuro, configuración, popup, instalación, `demo.gif` y comparativa lado a lado), `docs/banner.png` y `docs/social-preview.png`.

## Checklist de publicación (completada)

1. [x] Decidir marca e iconos propios y licencia MIT.
2. [x] Renombrar el repositorio a `clevervi/Bloodmonkey` y actualizar URL, badges y documentación.
3. [x] Revisar el CI de `main` en verde.
4. [x] Hacer el repositorio público.
5. [x] Subir `docs/social-preview.png` en *Settings → General → Social preview* y comprobar que GitHub la sirve.

## Notas

- Las capturas de Tampermonkey 5.5.1 de `docs/capturas/comparativa/` se incluyen solo como comparación (uso nominativo); si se prefiere, pueden retirarse sin afectar al resto.
- Las pruebas E2E (`chk_v*`, `e2e_v*`) y el arnés CDP viven fuera del repositorio; los resultados están en `docs/bench/` y en `docs/AUDITORIA.md`.
