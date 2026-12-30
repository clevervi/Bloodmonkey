# -*- coding: utf-8 -*-
"""Genera catalog.js, meta/*.meta.js, main/*.meta.js y copia scripts/*.user.js
a partir de los userscripts originales.

Uso:
    python tools/build_catalog.py --src RUTA_A_USUARIOS_ORIGINALES [--out RAIZ_EXTENSION]

`--out` apunta por defecto a la raíz del repositorio (la carpeta padre de tools/).
No incluye rutas locales en el repositorio: la carpeta de origen se pasa por parámetro.
"""
import argparse
import json
import os
import shutil

CATALOG = [
    {
        'id': 'kirei',
        'world': 'MAIN',
        'name': 'Kirei Cosplay Helper \u2014 Ultimate OLED, Smart Tags & Direct Download',
        'version': '10.0.0',
        'description': 'OLED persistente, etiquetado exacto sin falsos positivos, rescate CJK/fechas, collage en modal, bypass de acortador con auto-copy de contrase\u00f1a y limpieza de anuncios.',
        'author': None,
        'namespace': 'https://kireicosplay.com/',
        'matches': [
            '*://kireicosplay.com/*', '*://*.kireicosplay.com/*',
            '*://terabox.app/*', '*://*.terabox.app/*',
            '*://terabox.com/*', '*://*.terabox.com/*',
            '*://1024terabox.com/*', '*://*.1024terabox.com/*',
            '*://4funbox.com/*', '*://*.4funbox.com/*',
            '*://mirrobox.com/*', '*://*.mirrobox.com/*',
            '*://nephobox.com/*', '*://*.nephobox.com/*',
        ],
        'grants': [],
        'runAt': 'document-start',
        'source_file': 'kirei-cosplay-helper-ultimate-oled-smart-tags-direct-download-10.0.0.user.js',
        'file': 'scripts/kirei.user.js',
        'meta': 'meta/kirei.meta.js',
        'mainMeta': 'main/kirei.meta.js',
    },
    {
        'id': 'streamline',
        'world': 'ISOLATED',
        'name': 'Streamline',
        'version': '2.4.3',
        'description': 'Streamline \u2014 panel modular para Twitch: OLED, sidebar, chat, anal\u00edtica de viewers, auto Channel Points y pausa de chat.',
        'author': 'clevervi',
        'namespace': 'https://github.com/clevervi',
        'matches': ['https://www.twitch.tv/*', 'https://twitch.tv/*', 'https://m.twitch.tv/*'],
        'grants': ['GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_addValueChangeListener', 'GM_xmlhttpRequest', 'GM_openInTab', 'GM_info'],
        'runAt': 'document-start',
        'noframes': True,
        'source_file': 'streamline-2.4.3.user.js',
        'file': 'scripts/streamline.user.js',
        'meta': 'meta/streamline.meta.js',
        'mainMeta': 'main/streamline.meta.js',
    },
    {
        'id': 'fapello',
        'world': 'MAIN',
        'name': 'Fapello Ultimate Suite Pro (Lightbox + Mass Extractor + AdNuke)',
        'version': '2.0.0',
        'description': 'Neutraliza popunders a nivel DOM/unsafeWindow, visor Lightbox HD integrado, filtros de galer\u00eda, descargas directas GM_download y scraper concurrente.',
        'author': 'AdaptativeAI',
        'namespace': 'http://tampermonkey.net/',
        'matches': ['*://*.fapello.com/*'],
        'grants': ['unsafeWindow', 'GM_addStyle', 'GM_download', 'GM_setClipboard'],
        'runAt': 'document-start',
        'source_file': 'fapello-ultimate-suite-pro-lightbox-mass-extractor-adnuke-2.0.0.user.js',
        'file': 'scripts/fapello.user.js',
        'meta': 'meta/fapello.meta.js',
        'mainMeta': 'main/fapello.meta.js',
    },
    {
        'id': 'tioeroge',
        'world': 'MAIN',
        'name': 'TioEroge Plus - Downloader Helper',
        'version': '4.0.0',
        'description': 'Bypass CHP Adblock, auto-abrir acordeones, limpieza VIP y salto exacto a descargas',
        'author': 'T\u00fa',
        'namespace': 'http://tampermonkey.net/',
        'matches': ['https://tioeroge.com/*', 'https://www.tioeroge.com/*'],
        'grants': [],
        'runAt': 'document-start',
        'source_file': 'tioeroge-plus-downloader-helper-4.0.0.user.js',
        'file': 'scripts/tioeroge.user.js',
        'meta': 'meta/tioeroge.meta.js',
        'mainMeta': 'main/tioeroge.meta.js',
    },
    {
        'id': 'streamerviewerbot',
        'world': 'MAIN',
        'name': 'StreamerViewerBot Timer Bypass',
        'version': '1.0',
        'description': 'Salta la espera de 240s en las pruebas gratuitas de streamerviewerbot.com',
        'author': None,
        'namespace': 'http://tampermonkey.net/',
        'matches': ['*://*.streamerviewerbot.com/free-*'],
        'grants': [],
        'runAt': 'document-start',
        'source_file': 'streamerviewerbot-timer-bypass-1.0.user.js',
        'file': 'scripts/streamerviewerbot.user.js',
        'meta': 'meta/streamerviewerbot.meta.js',
        'mainMeta': 'main/streamerviewerbot.meta.js',
    },
]


def js_json(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--src', required=True, help='Carpeta con los .user.js originales')
    ap.add_argument('--out', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                    help='Raíz de la extensión (por defecto, la del repositorio)')
    args = ap.parse_args()
    src_dir = os.path.abspath(args.src)
    out_dir = os.path.abspath(args.out)

    for d in ['scripts', 'meta', 'main']:
        os.makedirs(os.path.join(out_dir, d), exist_ok=True)

    for s in CATALOG:
        src = os.path.join(src_dir, s['source_file'])
        dst = os.path.join(out_dir, s['file'])
        shutil.copyfile(src, dst)
        raw = open(src, 'r', encoding='utf-8').read()
        header_lines = []
        for ln in raw.splitlines():
            header_lines.append(ln)
            if ln.strip() == '// ==/UserScript==':
                break
        s['rawHeader'] = '\n'.join(header_lines) + '\n'

    cat_out = []
    for s in CATALOG:
        e = {k: s[k] for k in ['id', 'name', 'version', 'description', 'author', 'namespace',
                               'matches', 'grants', 'runAt', 'file', 'meta', 'mainMeta', 'rawHeader']}
        e['runAt'] = (e.get('runAt') or 'document_start').replace('-', '_')
        e['world'] = s.get('world', 'ISOLATED')
        if s.get('noframes'):
            e['noframes'] = True
        cat_out.append(e)

    catalog_js = (
        '// ScriptDeck \u2014 cat\u00e1logo de scripts (generado autom\u00e1ticamente, no editar a mano).\n'
        'globalThis.SCRIPTDECK_CATALOG = ' + js_json(cat_out) + ';\n'
    )
    with open(os.path.join(out_dir, 'catalog.js'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(catalog_js)

    try:
        handler_version = json.load(open(os.path.join(out_dir, 'manifest.json'), encoding='utf-8')).get('version', '2.0.0')
    except Exception:
        handler_version = '2.0.0'

    for s in CATALOG:
        meta_obj = {k: s[k] for k in ['id', 'name', 'version', 'description', 'namespace', 'matches',
                                      'grants', 'runAt', 'rawHeader']}
        meta_obj['handlerVersion'] = handler_version
        if s.get('noframes'):
            meta_obj['noframes'] = True
        content = (
            '// ScriptDeck \u2014 metadatos del script "' + s['id'] + '" (generado autom\u00e1ticamente).\n'
            'globalThis.__SCRIPTDECK_META__ = ' + json.dumps(meta_obj, ensure_ascii=False) + ';\n'
        )
        for rel in (s['meta'], s['mainMeta']):
            with open(os.path.join(out_dir, rel), 'w', encoding='utf-8', newline='\n') as fh:
                fh.write(content)

    print('OK: catalog.js, meta/, main/ y scripts/ generados en', out_dir)
    print('Scripts:', [s['id'] for s in CATALOG])


if __name__ == '__main__':
    main()
