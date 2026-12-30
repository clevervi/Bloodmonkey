// ScriptDeck — catálogo de scripts (generado automáticamente, no editar a mano).
globalThis.SCRIPTDECK_CATALOG = [
  {
    "id": "kirei",
    "name": "Kirei Cosplay Helper — Ultimate OLED, Smart Tags & Direct Download",
    "version": "10.0.0",
    "description": "OLED persistente, etiquetado exacto sin falsos positivos, rescate CJK/fechas, collage en modal, bypass de acortador con auto-copy de contraseña y limpieza de anuncios.",
    "author": null,
    "namespace": "https://kireicosplay.com/",
    "matches": [
      "*://kireicosplay.com/*",
      "*://*.kireicosplay.com/*",
      "*://terabox.app/*",
      "*://*.terabox.app/*",
      "*://terabox.com/*",
      "*://*.terabox.com/*",
      "*://1024terabox.com/*",
      "*://*.1024terabox.com/*",
      "*://4funbox.com/*",
      "*://*.4funbox.com/*",
      "*://mirrobox.com/*",
      "*://*.mirrobox.com/*",
      "*://nephobox.com/*",
      "*://*.nephobox.com/*"
    ],
    "grants": [],
    "runAt": "document_start",
    "file": "scripts/kirei.user.js",
    "meta": "meta/kirei.meta.js",
    "mainMeta": "main/kirei.meta.js",
    "rawHeader": "// ==UserScript==\n// @name         Kirei Cosplay Helper — Ultimate OLED, Smart Tags & Direct Download\n// @namespace    https://kireicosplay.com/\n// @version      10.0.0\n// @description  OLED persistente, etiquetado exacto sin falsos positivos, rescate CJK/fechas, collage en modal, bypass de acortador con auto-copy de contraseña y limpieza de anuncios.\n// @match        *://kireicosplay.com/*\n// @match        *://*.kireicosplay.com/*\n// @match        *://terabox.app/*\n// @match        *://*.terabox.app/*\n// @match        *://terabox.com/*\n// @match        *://*.terabox.com/*\n// @match        *://1024terabox.com/*\n// @match        *://*.1024terabox.com/*\n// @match        *://4funbox.com/*\n// @match        *://*.4funbox.com/*\n// @match        *://mirrobox.com/*\n// @match        *://*.mirrobox.com/*\n// @match        *://nephobox.com/*\n// @match        *://*.nephobox.com/*\n// @run-at       document-start\n// @grant        none\n// ==/UserScript==\n",
    "world": "MAIN"
  },
  {
    "id": "streamline",
    "name": "Streamline",
    "version": "2.4.3",
    "description": "Streamline — panel modular para Twitch: OLED, sidebar, chat, analítica de viewers, auto Channel Points y pausa de chat.",
    "author": "clevervi",
    "namespace": "https://github.com/clevervi",
    "matches": [
      "https://www.twitch.tv/*",
      "https://twitch.tv/*",
      "https://m.twitch.tv/*"
    ],
    "grants": [
      "GM_getValue",
      "GM_setValue",
      "GM_deleteValue",
      "GM_addValueChangeListener",
      "GM_xmlhttpRequest",
      "GM_openInTab",
      "GM_info"
    ],
    "runAt": "document_start",
    "file": "scripts/streamline.user.js",
    "meta": "meta/streamline.meta.js",
    "mainMeta": "main/streamline.meta.js",
    "rawHeader": "// ==UserScript==\n// @name         Streamline\n// @namespace    https://github.com/clevervi\n// @version      2.4.3\n// @description  Streamline — panel modular para Twitch: OLED, sidebar, chat, analítica de viewers, auto Channel Points y pausa de chat.\n// @author       clevervi\n// @license      MIT\n// @homepageURL  https://github.com/clevervi/twitch-plus-plus/blob/main/README.md\n// @supportURL   https://github.com/clevervi/twitch-plus-plus/issues\n// @downloadURL  https://raw.githubusercontent.com/clevervi/twitch-plus-plus/main/dist/twitch-plus-plus.user.js\n// @updateURL    https://raw.githubusercontent.com/clevervi/twitch-plus-plus/main/dist/twitch-plus-plus.user.js\n// @icon         data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%239147ff'/><path d='M8 9l7 7-7 7M16 9l7 7-7 7' fill='none' stroke='%23fff' stroke-width='3.2' stroke-linecap='round' stroke-linejoin='round'/></svg>\n// @match        https://www.twitch.tv/*\n// @match        https://twitch.tv/*\n// @match        https://m.twitch.tv/*\n// @grant        GM_getValue\n// @grant        GM_setValue\n// @grant        GM_deleteValue\n// @grant        GM_addValueChangeListener\n// @grant        GM_xmlhttpRequest\n// @grant        GM_openInTab\n// @grant        GM_info\n// @connect      raw.githubusercontent.com\n// @connect      gql.twitch.tv\n// @run-at       document-start\n// @noframes\n// ==/UserScript==\n",
    "world": "ISOLATED",
    "noframes": true
  },
  {
    "id": "fapello",
    "name": "Fapello Ultimate Suite Pro (Lightbox + Mass Extractor + AdNuke)",
    "version": "2.0.0",
    "description": "Neutraliza popunders a nivel DOM/unsafeWindow, visor Lightbox HD integrado, filtros de galería, descargas directas GM_download y scraper concurrente.",
    "author": "AdaptativeAI",
    "namespace": "http://tampermonkey.net/",
    "matches": [
      "*://*.fapello.com/*"
    ],
    "grants": [
      "unsafeWindow",
      "GM_addStyle",
      "GM_download",
      "GM_setClipboard"
    ],
    "runAt": "document_start",
    "file": "scripts/fapello.user.js",
    "meta": "meta/fapello.meta.js",
    "mainMeta": "main/fapello.meta.js",
    "rawHeader": "// ==UserScript==\n// @name         Fapello Ultimate Suite Pro (Lightbox + Mass Extractor + AdNuke)\n// @namespace    http://tampermonkey.net/\n// @version      2.0.0\n// @description  Neutraliza popunders a nivel DOM/unsafeWindow, visor Lightbox HD integrado, filtros de galería, descargas directas GM_download y scraper concurrente.\n// @author       AdaptativeAI\n// @match        *://*.fapello.com/*\n// @run-at       document-start\n// @grant        unsafeWindow\n// @grant        GM_addStyle\n// @grant        GM_download\n// @grant        GM_setClipboard\n// ==/UserScript==\n",
    "world": "MAIN"
  },
  {
    "id": "tioeroge",
    "name": "TioEroge Plus - Downloader Helper",
    "version": "4.0.0",
    "description": "Bypass CHP Adblock, auto-abrir acordeones, limpieza VIP y salto exacto a descargas",
    "author": "Tú",
    "namespace": "http://tampermonkey.net/",
    "matches": [
      "https://tioeroge.com/*",
      "https://www.tioeroge.com/*"
    ],
    "grants": [],
    "runAt": "document_start",
    "file": "scripts/tioeroge.user.js",
    "meta": "meta/tioeroge.meta.js",
    "mainMeta": "main/tioeroge.meta.js",
    "rawHeader": "// ==UserScript==\n// @name         TioEroge Plus - Downloader Helper\n// @namespace    http://tampermonkey.net/\n// @version      4.0.0\n// @description  Bypass CHP Adblock, auto-abrir acordeones, limpieza VIP y salto exacto a descargas\n// @author       Tú\n// @match        https://tioeroge.com/*\n// @match        https://www.tioeroge.com/*\n// @icon         https://www.google.com/s2/favicons?sz=64&domain=tioeroge.com\n// @run-at       document-start\n// @grant        none\n// ==/UserScript==\n",
    "world": "MAIN"
  },
  {
    "id": "streamerviewerbot",
    "name": "StreamerViewerBot Timer Bypass",
    "version": "1.0",
    "description": "Salta la espera de 240s en las pruebas gratuitas de streamerviewerbot.com",
    "author": null,
    "namespace": "http://tampermonkey.net/",
    "matches": [
      "*://*.streamerviewerbot.com/free-*"
    ],
    "grants": [],
    "runAt": "document_start",
    "file": "scripts/streamerviewerbot.user.js",
    "meta": "meta/streamerviewerbot.meta.js",
    "mainMeta": "main/streamerviewerbot.meta.js",
    "rawHeader": "// ==UserScript==\n// @name         StreamerViewerBot Timer Bypass\n// @namespace    http://tampermonkey.net/\n// @version      1.0\n// @description  Salta la espera de 240s en las pruebas gratuitas de streamerviewerbot.com\n// @match        *://*.streamerviewerbot.com/free-*\n// @run-at       document-start\n// @grant        none\n// ==/UserScript==\n",
    "world": "MAIN"
  }
];
