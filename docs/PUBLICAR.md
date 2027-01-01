# Checklist para publicar el repositorio

Documento interno para el día en que `clevervi/Scriptdesk` deje de ser privado. Lo que ya está hecho y lo que hay que decidir antes de hacerlo público.

## 1. Decisiones que tomar antes

### Marca y nombre (importante)

- El manifiesto y la interfaz usan **Tampermonkey®** (nombre, icono y textos de la cabecera) como réplica de compatibilidad. Tampermonkey es una marca registrada de su autor; un repositorio **público** que se distribuya con ese nombre y esa marca en el manifiesto tiene riesgo real de reclamación de marca.
- Opciones, de menos a más trabajo:
  1. **Publicar manteniendo el nombre de proyecto Bloodmonkey** y dejar claro en el README y en la descripción que es una reimplementación independiente no afiliada a Tampermonkey (el proyecto ya declara que no se ha copiado código, CSS ni textos). La interfaz actual replica la de TM 5.5.1; para un repo público conviene sustituir la marca visible por la propia (logotipo y nombre Bloodmonkey) y dejar Tampermonkey solo en la documentación de compatibilidad.
  2. Añadir un modo/ajuste de «marca propia» que no use el nombre ni el icono de Tampermonkey (no implementado).
- En cualquier caso: no publicar capturas que muestren la marca de Tampermonkey como si fuera propia, y mantener el descargo legal del README visible.

### Licencia

- El repositorio no tiene `LICENSE` todavía. Hay que elegir una (MIT, Apache-2.0, GPL-3.0…) antes de hacerlo público; el código vendorizado tiene sus propias licencias:
  - `vendor/codemirror/` — CodeMirror 5.65.16, MIT.
  - `vendor/acorn.js` — Acorn, MIT.
- El núcleo Blood (`blood/`, `wasm/core.wasm`) es código propio del repositorio.

### Temas legales a revisar

- El icono de la extensión (`icons/*.png`) y la cabecera de la interfaz son una réplica del icono y la estética de Tampermonkey: para un repo público conviene reemplazarlos por iconos propios.
- Los textos de `blood/i18n.blood` son propios (se han reescrito para cada idioma).

## 2. Metadatos de GitHub (hecho en parte)

| Ajuste | Estado |
| :--- | :--- |
| Descripción del repositorio | Puesta con `gh repo edit` (castellano, con la propuesta de valor) |
| Temas (`topics`) | Puestos: `userscript-manager`, `userscripts`, `userscript`, `tampermonkey-alternative`, `brave-extension`, `chrome-extension`, `manifest-v3`, `webassembly`, `blood` |
| Imagen de vista previa social (*Settings → General → Social preview*) | Subir `docs/social-preview.png` (1280×640) a mano; la API de GitHub no permite cambiarla |
| Página web | Vacía (se puede enlazar el README) |
| Discusiones / Wiki | Opcional; las discusiones pueden servir de foro de usuarios |
| Plantillas de issues y PR | Ya incluidas en `.github/` |
| `SECURITY.md`, `CONTRIBUTING.md` | Ya incluidos |
| CI | `.github/workflows/ci.yml` (validate + Blood check/test) en verde |

## 3. Contenido ya listo para lucir

- `README.md` (español, landing) y `README.en.md` (inglés), con demo animada, capturas reales, tabla de comparativa medida y badges.
- `docs/COMPARATIVA.md` + `docs/bench/`: banco reproducible contra Tampermonkey 5.5.1 real (mismo Brave, misma máquina, perfiles limpios), con limitaciones documentadas.
- `docs/TAMPERMONKEY_PARITY.md`: matriz de paridad y brechas.
- `docs/GUIA.md`: guía de uso y referencia.
- `docs/AUDITORIA.md` + `SECURITY.md`: auditoría de seguridad 2.39.0 (3 vulnerabilidades altas/críticas corregidas y probadas).
- `CHANGELOG.md` con el historial desde 2.5.
- `docs/capturas/`: gestor (claro y oscuro), editor, popup, instalación, configuración, comparativa lado a lado con TM y demo animada.

## 4. Pasos sugeridos para publicar

1. Decidir marca/iconos y licencia (arriba).
2. Sustituir iconos/logo si se aplica y revisar que el README no prometa nada que no se pueda sostener.
3. Subir `docs/social-preview.png` en *Settings → Social preview*.
4. Revisar el historial de commits por si hubiera datos locales (no los hay: `validate.mjs` lo comprueba).
5. Cambiar la visibilidad del repositorio y anunciarlo con: comparativa, explicación del núcleo Blood (WASM) y capturas.