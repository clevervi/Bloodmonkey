## Qué cambia

<!-- Resumen corto y enlaza el issue si existe (Closes #NN). -->

## Por qué

<!-- El problema o la mejora. Si es paridad con Tampermonkey 5.5.1, indica cómo se ha comprobado su comportamiento. -->

## Cómo se ha probado

- [ ] `node tools/validate.mjs`
- [ ] `blood check .` y `blood test --engine vm` (si se toca `blood/`)
- [ ] Prueba manual en perfil limpio (Brave/Chrome) — describe el flujo
- [ ] E2E (si aplica) — describe o enlaza la suite

## Checklist

- [ ] Sin código, CSS, iconos ni textos copiados de Tampermonkey
- [ ] La lógica nueva va en Blood (WASM) o se justifica por qué es glue JS
- [ ] Mensajes `SD_*` nuevos: userscript → `USERSCRIPT_MESSAGE_TYPES` (+ `SCRIPT_ROUTES` en `bridge.js`); gestión → solo páginas internas
- [ ] Textos nuevos en i18n (es/en/pt-BR/fr/de) y `validate.mjs` en verde
- [ ] `CHANGELOG.md` actualizado (y paridad si cambia el comportamiento)
- [ ] Sin credenciales, rutas locales ni datos personales