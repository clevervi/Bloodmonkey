# Política gestionada de Bloodmonkey (`chrome.storage.managed`)

Bloodmonkey puede desplegarse de forma gestionada (equipos de empresa, aulas, cibercafés…) mediante la
API `chrome.storage.managed` de Chromium. El esquema está en `managed_schema.json` (declarado en
`manifest.json` → `storage.managed_schema`).

Con una política activa, el Studio muestra un banner **«Política gestionada activa»** en *Ajustes* y
bloquea los controles forzados.

## Opciones del esquema

| Política | Tipo | Efecto |
| --- | --- | --- |
| `settings.autoReload` | boolean | Fuerza la recarga automática de pestañas al activar/desactivar scripts. |
| `settings.urlDetection` | boolean | Fuerza la detección de URLs de userscript y la página de instalación. |
| `settings.checkUpdatesOnStart` | boolean | Fuerza la búsqueda de actualizaciones al iniciar. |
| `settings.updateIntervalHours` | integer (1–168) | Fuerza el intervalo de comprobación de actualizaciones. |
| `settings.trashMode` | `"trash"` \| `"permanent"` | Fuerza el modo de borrado. |
| `forceScripts` | array de `{ source, enabled? }` | Userscripts forzados: se instalan/actualizan solos, se marcan como **gestionado** y no se pueden editar, desactivar ni eliminar. Si un script deja de estar en `forceScripts`, se retira. |
| `blockedHosts` | array de strings | Lista negra de dominios (y subdominios): ningún userscript se registra en ellos. Los scripts mixtos solo se registran en sus dominios permitidos. |
| `disableScriptEditing` | boolean | Impide editar/sobrescribir scripts ya instalados (crear nuevos sí se permite). |
| `disableScriptDelete` | boolean | Impide eliminar scripts, vaciar la papelera o borrar elementos de ella. |

Los ajustes forzados se aplican por encima de los del usuario y `SD_SAVE_SETTINGS` ignora cualquier
intento de cambiarlos. Al quitar un ajuste de la política, vuelve a mandar el valor del usuario.

## Ejemplo de política

```json
{
  "settings": {
    "autoReload": false,
    "updateIntervalHours": 24
  },
  "forceScripts": [
    {
      "source": "// ==UserScript==\n// @name         Aviso corporativo\n// @namespace    empresa\n// @version      1.0.0\n// @match        https://intranet.empresa.example/*\n// @grant        none\n// ==/UserScript==\nconsole.log('política corporativa');\n",
      "enabled": true
    }
  ],
  "blockedHosts": ["banco.empresa.example", "*.banca-privada.example"],
  "disableScriptDelete": true
}
```

También en `docs/managed-policy.example.json`.

## Dónde se configura

El ID de la extensión es el que aparece en `brave://extensions` / `chrome://extensions` (en Brave,
`brave://extensions`). En las instalaciones de desarrollo de este repo suele ser
`dfjdhjmfjoklbghlkmegfahpmeholgob`.

### Windows (GPO o Registro)

Chromium lee las políticas de extensión en
`HKLM\SOFTWARE\Policies\<Fabricante>\<Navegador>\3rdparty\extensions\<ID>\policy`.
Para Brave: `HKLM\SOFTWARE\Policies\BraveSoftware\Brave\3rdparty\extensions\<ID>\policy\<Nombre>`.
Para Chrome: `HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\<ID>\policy\<Nombre>`.

Ejemplo `.reg` (los objetos grandes, como `forceScripts`, es más cómodo definirlos con GPO/ADMX o
como cadena JSON en un valor `REG_SZ`):

```reg
Windows Registry Editor Version 5.00

[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\BraveSoftware\Brave\3rdparty\extensions\<ID>\policy]
"blockedHosts"="[\"banco.empresa.example\",\"*.banca-privada.example\"]"
"disableScriptDelete"=dword:00000001
```

### macOS

`/Library/Managed Preferences/<usuario>.plist` dentro de la clave `com.brave.Browser` (o
`com.google.Chrome`), en `3rdparty.extensions.<ID>.policy` (ver la documentación oficial de
políticas de extensiones de Chromium).

### Linux

`/etc/opt/brave.com/brave/policies/managed/bloodmonkey.json` (Chrome:
`/etc/opt/chrome/policies/managed/bloodmonkey.json`):

```json
{
  "3rdparty": {
    "extensions": {
      "<ID>": {
        "blockedHosts": ["banco.empresa.example"],
        "settings": { "autoReload": false }
      }
    }
  }
}
```

## Comprobación

- `brave://policy` muestra las políticas aplicadas (`3rdparty` → extensión → `Bloodmonkey`).
- En Bloodmonkey, *Ajustes* muestra el banner con los ajustes forzados, el número de scripts
  forzados, los dominios bloqueados y los bloqueos activos.
- Los scripts forzados llevan el chip **gestionado** en la lista y no muestran el botón de eliminar.

## Notas de seguridad

- `forceScripts` solo admite usuarioscripts con cabecera `==UserScript==` válida; los errores de una
  entrada se muestran en el banner (`Avisos: …`) sin bloquear al resto.
- La política no puede inyectar credenciales: `webdavUser`, `webdavPass` y `mcpCode` no forman parte
  del esquema y nunca se exportan en respaldos.
- Los scripts gestionados se eliminan del almacenamiento cuando desaparecen de `forceScripts`.
