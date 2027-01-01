# Resultados en bruto del banco comparativo

Datos que acompañan a [`../COMPARATIVA.md`](../COMPARATIVA.md). Los genera el *harness* de medidas (Node + CDP sobre Brave headless; se mantiene fuera del repositorio) y aquí se guardan ya limpios de rutas locales y de textos de la interfaz de Tampermonkey.

| Archivo | Qué contiene |
| :--- | :--- |
| `results_bm_236.json` | Bloodmonkey 2.36.0: sondas de compatibilidad, APIs GM, cargas de página con 50/200/500 scripts, gestor y editor con 500 scripts (referencia previa a las optimizaciones). |
| `results_bm_237.json` | Bloodmonkey 2.37.0: lo mismo, con el registro en lote. |
| `results_tm.json` | Tampermonkey 5.5.1: sondas, APIs GM, instalación por URL de 50/200/500 scripts, cargas de página, gestor (filas, tiempo y heap) y exportación. |
| `results_runat.json` | Sonda `@run-at document-start` en una página con un recurso de 1,5 s, en los dos gestores. |
| `results_tm_editor.json` | Tampermonkey: apertura del script de 300 KB en su editor (pestaña nueva) y escritura. |
| `results_micro_mgr.json` | Bloodmonkey 2.37.0: 3 pasadas de gestor (500 scripts + 300 KB) y editor, para ver la dispersión. |
| `results_tm_sri.json` | Tampermonkey: comportamiento con un `@require` de SRI incorrecto. |
| `results_static.json` | Tamaño de los archivos de extensión de cada gestor (bytes y gzip -9). |
| `summary.json` | Resumen calculado (medianas en caliente, compatibilidad) que alimenta las tablas de `COMPARATIVA.md`. |

Claves de los JSON de cargas: `count` (scripts que se ejecutaron), `first`/`last` (primer y último `performance.now()` de los scripts), `dcl` (`domContentLoadedEventEnd`), `loadEnd`, `waited` (lo que esperó el arnés) y `ready`. En Tampermonkey `ready` es `false` cuando faltaba alguno de los scripts instalados (fallos del diálogo de instalación con 500 peticiones seguidas) y por eso la espera agotó el tiempo; los tiempos de `first`/`last`/`dcl` siguen siendo válidos.
