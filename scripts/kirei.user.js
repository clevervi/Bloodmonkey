// ==UserScript==
// @name         Kirei Cosplay Helper — Ultimate OLED, Smart Tags & Direct Download
// @namespace    https://kireicosplay.com/
// @version      10.0.0
// @description  OLED persistente, etiquetado exacto sin falsos positivos, rescate CJK/fechas, collage en modal, bypass de acortador con auto-copy de contraseña y limpieza de anuncios.
// @match        *://kireicosplay.com/*
// @match        *://*.kireicosplay.com/*
// @match        *://terabox.app/*
// @match        *://*.terabox.app/*
// @match        *://terabox.com/*
// @match        *://*.terabox.com/*
// @match        *://1024terabox.com/*
// @match        *://*.1024terabox.com/*
// @match        *://4funbox.com/*
// @match        *://*.4funbox.com/*
// @match        *://mirrobox.com/*
// @match        *://*.mirrobox.com/*
// @match        *://nephobox.com/*
// @match        *://*.nephobox.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const HOST = location.hostname.toLowerCase();
    const IS_KIREI = /(^|\.)kireicosplay\.com$/i.test(HOST);
    const IS_TERABOX = /(^|\.)(terabox\.app|terabox\.com|1024terabox\.com|4funbox\.com|mirrobox\.com|nephobox\.com)$/i.test(HOST);

    /* ============================================================
       A) TERABOX
    ============================================================ */
    function initTeraBox() {
        let stopped = false;

        const ping = () => {
            if (stopped || document.visibilityState !== 'visible') return;
            fetch(location.origin + '/', {
                method: 'GET',
                credentials: 'same-origin',
                cache: 'no-store'
            }).catch(() => {});
        };

        const timer = setInterval(ping, 10 * 60 * 1000);

        const onVisibility = () => {
            if (document.visibilityState === 'visible') ping();
        };

        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', () => {
            stopped = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
        }, { once: true });

        console.info('[TeraBox Helper] Ping opcional activo.');
    }

    /* ============================================================
       B) KIREI COSPLAY
    ============================================================ */
    function initKirei() {
        const CFG = Object.freeze({
            version: '10.0.0',
            cachePrefix: 'kr_cache_v100_',
            oledPrefKey: 'kr_oled_enabled_v100',
            cacheTTL: 30 * 60 * 1000,
            hoverPrefetchMs: 380,
            maxLinks: 200,
            toastMs: 3000,

            blockPopups: true,
            keepLightbox: true,
            cleanAdSlots: true,

            cardSelector: '.e-loop-item',
            linkSelector: 'a[href*="/photoset/"], a[href*="/vip-content/"]',
            titleSelector: '.elementor-heading-title',
            downloadSelector: '.free-download-btn, [data-url]'
        });

        window.__kirei = CFG;

        let darkEnabled = true;
        try {
            const saved = localStorage.getItem(CFG.oledPrefKey);
            if (saved !== null) darkEnabled = saved !== 'false';
        } catch (_) {}

        /* ========================================================
           1. DOMINIOS Y SELECTORES PUBLICITARIOS
        ======================================================== */
        const AD_HOSTS = [
            'doubleclick.net', 'googlesyndication.com', 'googleadservices.com',
            'adnxs.com', 'adform.net', 'taboola.com', 'outbrain.com', 'criteo.com',
            'adsterra.com', 'exoclick.com', 'popads.net', 'propellerads.com',
            'hilltopads.com', 'juicyads.com', 'trafficjunky.net', 'admaven.com',
            'adcash.com', 'onclickads.net', 'onclkds.com', 'smartadserver.com',
            'zedo.com', 'adroll.com', 'rubiconproject.com', 'openx.net',
            'pubmatic.com', 'casalemedia.com', 'biomanos.org', 'nresystems.com'
        ];

        const AD_RESOURCE_SELECTOR = [
            'iframe[src*="doubleclick.net"]',
            'iframe[src*="googlesyndication.com"]',
            'iframe[src*="googleadservices.com"]',
            'iframe[src*="adnxs.com"]',
            'iframe[src*="adsterra.com"]',
            'iframe[src*="exoclick.com"]',
            'iframe[src*="popads.net"]',
            'iframe[src*="propellerads.com"]',
            'script[src*="biomanos.org"]',
            'script[src*="nresystems.com"]',
            'script[class^="atScript"]',
            'ins.adsbygoogle', '.adsbygoogle',
            '[data-ad-client]', '[data-ad-slot]', '[data-ad-unit]', '[data-ad-placeholder]',
            '[id^="google_ads_iframe"]', '[id*="div-gpt-ad"]',
            '.ad-slot', '.ad_slot', '.ads-slot', '.ads_slot', '.ad-placeholder',
            '.ad-container', '.ads-container', '.advertisement', '.advertising',
            '.ad-banner', '.banner-ad', '.ad-wrapper', '.adunit', '.ad-unit',
            '.widget_ads', '.widget_ad', '.sponsored-ad', '.sponsored-content',
            '.elementor-element-7694c0d',
            '.elementor-element-1a1c9d0',
            '.elementor-element-7453ec5'
        ].join(',');

        // Protege el popup del buscador nativo (ID 22234 / .e-search-input)
        const POPUP_SELECTOR = [
            '.elementor-popup-modal:not(#elementor-popup-modal-22234):not(:has(.e-search-input, input[type="search"]))',
            '.elementor-location-popup:not(:has(.e-search-input, input[type="search"]))',
            '[id^="elementor-popup-modal-"]:not(#elementor-popup-modal-22234):not(:has(.e-search-input, input[type="search"]))',
            '[data-elementor-type="popup"]:not([data-elementor-id="22234"]):not(:has(.e-search-input, input[type="search"]))',
            ...(CFG.keepLightbox ? [] : ['.elementor-lightbox', '.mfp-bg', '.mfp-wrap'])
        ].join(',');

        const SERVICE_LIST = [
            { key: 'terabox', hosts: ['terabox.app', 'terabox.com', '1024terabox.com', '4funbox.com', 'mirrobox.com', 'nephobox.com'], icon: '📦', name: 'TeraBox' },
            { key: 'drive', hosts: ['drive.google.com'], icon: '📁', name: 'Google Drive' },
            { key: 'mega', hosts: ['mega.nz'], icon: '🔒', name: 'MEGA' },
            { key: 'dropbox', hosts: ['dropbox.com'], icon: '☁️', name: 'Dropbox' },
            { key: 'mediafire', hosts: ['mediafire.com'], icon: '🔥', name: 'MediaFire' },
            { key: 'pixeldrain', hosts: ['pixeldrain.com'], icon: '🟣', name: 'Pixeldrain' },
            { key: 'gofile', hosts: ['gofile.io'], icon: '🟢', name: 'GoFile' },
            { key: '1fichier', hosts: ['1fichier.com'], icon: '🟠', name: '1Fichier' }
        ];

        function isKnownAdHost(raw) {
            if (!raw) return false;
            try {
                const host = new URL(raw, location.href).hostname.toLowerCase();
                return AD_HOSTS.some(domain => host === domain || host.endsWith('.' + domain));
            } catch (_) {
                return false;
            }
        }

        /* ========================================================
           2. ESTILOS: OLED, LIMPIEZA Y UI
        ======================================================== */
        const THEME_CSS = `
        html.kr-oled-enabled,
        html.kr-oled-enabled body {
            background: #000 !important;
            background-image: none !important;
            color: #e8e8e8 !important;
            filter: none !important;
            --wpdm-body-filter: none !important;
        }
        html.kr-oled-enabled #page,
        html.kr-oled-enabled #content,
        html.kr-oled-enabled #main,
        html.kr-oled-enabled main,
        html.kr-oled-enabled article,
        html.kr-oled-enabled .site,
        html.kr-oled-enabled .site-content,
        html.kr-oled-enabled .site-main,
        html.kr-oled-enabled .content-area,
        html.kr-oled-enabled .content-wrapper,
        html.kr-oled-enabled .elementor,
        html.kr-oled-enabled .elementor-page,
        html.kr-oled-enabled .elementor-section,
        html.kr-oled-enabled .elementor-section-wrap,
        html.kr-oled-enabled .elementor-container,
        html.kr-oled-enabled .e-con,
        html.kr-oled-enabled .e-con-inner {
            background-color: transparent !important;
            background-image: none !important;
        }
        html.kr-oled-enabled header,
        html.kr-oled-enabled footer,
        html.kr-oled-enabled nav,
        html.kr-oled-enabled .site-header,
        html.kr-oled-enabled .site-footer,
        html.kr-oled-enabled .elementor-location-header,
        html.kr-oled-enabled .elementor-location-footer {
            background-color: #000 !important;
            background-image: none !important;
        }
        html.kr-oled-enabled h1, html.kr-oled-enabled h2, html.kr-oled-enabled h3,
        html.kr-oled-enabled h4, html.kr-oled-enabled h5, html.kr-oled-enabled h6 {
            color: #fff !important;
        }
        html.kr-oled-enabled p, html.kr-oled-enabled li, html.kr-oled-enabled label,
        html.kr-oled-enabled small, html.kr-oled-enabled figcaption {
            color: #dedede;
        }
        html.kr-oled-enabled a { color: #ff4b8e; }
        html.kr-oled-enabled a:hover { color: #ff86b0; }
        html.kr-oled-enabled input, html.kr-oled-enabled textarea, html.kr-oled-enabled select {
            color: #fff !important;
            background-color: #0a0a0a !important;
            color-scheme: dark;
            border-color: #ffffff2b !important;
        }
        html.kr-oled-enabled input::placeholder,
        html.kr-oled-enabled textarea::placeholder {
            color: #ffffff66 !important;
        }
        html.kr-oled-enabled hr { border-color: #ffffff1c !important; }
        html.kr-oled-enabled * { scrollbar-color: #ff4b8e80 #080808; }
        html.kr-oled-enabled ::-webkit-scrollbar { width: 10px; height: 10px; }
        html.kr-oled-enabled ::-webkit-scrollbar-track { background: #080808; }
        html.kr-oled-enabled ::-webkit-scrollbar-thumb {
            background: #ff4b8e80;
            border: 2px solid #080808;
            border-radius: 8px;
        }
        html.kr-oled-enabled ::selection { background: #ff4b8e88; color: #fff; }
        `;

        const CLEAN_CSS = `
        #adblock-overlay {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
        }
        body.adblock-active {
            overflow: auto !important;
            padding-right: 0 !important;
        }
        .elementor-widget-shortcode:has(iframe[width="728"][height="90"]),
        .elementor-widget-shortcode:has(iframe[width="160"][height="600"]),
        .elementor-widget-shortcode:has(script[class^="atScript"]),
        .elementor-widget-shortcode:has(iframe[src*="doubleclick.net"]),
        .elementor-widget-shortcode:has(iframe[src*="googlesyndication.com"]),
        .elementor-widget-shortcode:has(iframe[src*="googleadservices.com"]),
        .elementor-hidden-mobile.e-con:has(iframe[width="160"][height="600"]),
        .elementor-hidden-mobile.e-con:has(script[class^="atScript"]) {
            display: none !important;
            width: 0 !important;
            height: 0 !important;
            min-height: 0 !important;
            max-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            overflow: hidden !important;
        }
        ${AD_RESOURCE_SELECTOR} {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
            width: 0 !important;
            height: 0 !important;
            min-width: 0 !important;
            min-height: 0 !important;
            max-width: 0 !important;
            max-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            border: 0 !important;
            overflow: hidden !important;
        }
        ${CFG.blockPopups ? POPUP_SELECTOR + ' { display:none !important; visibility:hidden !important; opacity:0 !important; pointer-events:none !important; }' : ''}
        .elementor-widget-spacer.kr-ad-neighbor-spacer,
        .elementor-spacer.kr-ad-neighbor-spacer {
            display: none !important;
            height: 0 !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
        }
        `;

        const UI_CSS = `
        :root {
            --kr-primary: #ff4b8e;
            --kr-primary-dark: #b41c4c;
            --kr-border: #ffffff19;
            --kr-border-hi: #ff4b8e88;
            --kr-font: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
        }
        .kr-panel, .kr-panel *, .kr-modal-overlay, .kr-modal-overlay *, .kr-toast-container, .kr-toast-container * {
            box-sizing: border-box;
        }
        .kr-badges {
            position: absolute !important;
            top: 10px;
            left: 10px;
            z-index: 15;
            display: flex;
            flex-direction: column;
            align-items: flex-start;
            gap: 5px;
            pointer-events: none;
            max-width: calc(100% - 52px);
        }
        /* Evita tapar el número del ranking (1..10) en las tarjetas del Weekly Top (elementor-403) */
        .elementor-403 .kr-badges {
            top: 44px !important;
        }
        .kr-single-badges {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: center;
            gap: 7px;
            margin: 8px 0 14px;
        }
        .kr-badge {
            padding: 4px 8px;
            border: 1px solid #ffffff33;
            border-radius: 999px;
            color: #fff !important;
            font: 800 9.5px/1.1 var(--kr-font);
            letter-spacing: .3px;
            text-transform: uppercase;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            max-width: 100%;
            box-shadow: 0 2px 9px #0009;
        }
        .kr-badge.nudity-uncensored { background: linear-gradient(135deg,#dc2626,#f43f5e) !important; }
        .kr-badge.nudity-censored { background: linear-gradient(135deg,#ea580c,#fb923c) !important; }
        .kr-badge.nudity-no-nudity { background: linear-gradient(135deg,#16a34a,#22c55e) !important; }
        .kr-badge.type-vip { background: linear-gradient(135deg,#7c3aed,#a855f7) !important; }
        .kr-badge.type-cosplay { background: linear-gradient(135deg,#0891b2,#06b6d4) !important; }
        .kr-badge.country { background: linear-gradient(135deg,#374151,#111827) !important; }
        .kr-badge.studio { background: linear-gradient(135deg,#be185d,#ec4899) !important; }
        .kr-badge.parody { background: linear-gradient(135deg,#1d4ed8,#3b82f6) !important; }
        .kr-badge.ai-tag { background: linear-gradient(135deg,#059669,#10b981) !important; }
        .kr-badge.meta-stats {
            background: rgba(8, 8, 8, 0.88) !important;
            border-color: #ff4b8e77 !important;
            backdrop-filter: blur(4px);
        }

        .kr-card {
            position: relative !important;
            transition: transform .2s ease, box-shadow .2s ease;
        }
        .kr-card:hover {
            transform: translateY(-2px);
            box-shadow: 0 10px 30px #ff4b8e33;
        }
        .kr-info-btn {
            position: absolute;
            top: 10px;
            right: 10px;
            z-index: 16;
            width: 32px;
            height: 32px;
            border: 2px solid #ffffff55;
            border-radius: 50%;
            color: #fff !important;
            background: linear-gradient(135deg,#b41c4c,#ff4b8e) !important;
            font: bold italic 16px Georgia,serif;
            cursor: pointer;
            box-shadow: 0 3px 14px #b41c4cb3;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0;
        }
        .kr-info-btn:hover { transform: scale(1.1); }

        .kr-pass-chip {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            margin-left: 6px;
            padding: 3px 9px;
            border-radius: 6px;
            border: 1px solid var(--kr-border-hi);
            background: #141414 !important;
            color: #ff73a6 !important;
            font: 700 12px var(--kr-font);
            cursor: pointer;
            user-select: all;
        }
        .kr-pass-chip:hover {
            background: #ff4b8e22 !important;
            color: #fff !important;
        }

        /* MODAL */
        .kr-modal-overlay {
            position: fixed;
            inset: 0;
            z-index: 999999;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 16px;
            background: #000e !important;
            backdrop-filter: blur(8px);
        }
        .kr-modal {
            display: flex;
            flex-direction: column;
            width: min(510px,100%);
            max-height: 90vh;
            overflow: hidden;
            color: #eee !important;
            background: #050505 !important;
            border: 1px solid var(--kr-border-hi);
            border-radius: 16px;
            box-shadow: 0 18px 55px #000e;
            font-family: var(--kr-font);
        }
        .kr-modal-head {
            display: flex;
            align-items: flex-start;
            gap: 12px;
            padding: 16px 20px 13px;
            background: #050505 !important;
            border-bottom: 1px solid var(--kr-border);
        }
        .kr-modal-head h3 {
            flex: 1;
            min-width: 0;
            margin: 0;
            color: #ff73a6 !important;
            font-size: 15.5px;
            line-height: 1.35;
            overflow-wrap: anywhere;
        }
        .kr-modal-close, .kr-panel-close {
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            width: 30px;
            height: 30px;
            padding: 0;
            border: 1px solid var(--kr-border);
            border-radius: 50%;
            color: #fff !important;
            background: #191919 !important;
            cursor: pointer;
        }
        .kr-modal-body {
            display: flex;
            flex-direction: column;
            overflow: auto;
            padding: 8px 20px 16px;
            background: #050505 !important;
        }
        .kr-modal-tags {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            padding: 8px 0 10px;
        }
        .kr-modal-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 9px 3px;
            border-bottom: 1px solid var(--kr-border);
            font-size: 13px;
        }
        .kr-row-label { color: #aaa !important; flex-shrink: 0; }
        .kr-row-val {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 7px;
            min-width: 0;
            color: #fff !important;
            text-align: right;
            font-weight: 700;
        }
        .kr-row-val > span,
        .kr-row-val > a {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .kr-row-link {
            color: #ff73a6 !important;
            text-decoration: none;
            border-bottom: 1px dashed #ff73a666;
        }
        .kr-row-link:hover {
            color: #fff !important;
            border-bottom-color: #fff;
        }
        .kr-copy-mini {
            display: none;
            width: 24px;
            height: 24px;
            padding: 0;
            border: 1px solid var(--kr-border);
            border-radius: 6px;
            background: #171717 !important;
            color: #fff !important;
            cursor: pointer;
            flex-shrink: 0;
        }
        .kr-row-val.has-value .kr-copy-mini,
        .kr-modal-row:hover .kr-copy-mini {
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        .kr-collage-box {
            margin-top: 12px;
            border: 1px solid var(--kr-border);
            border-radius: 10px;
            overflow: hidden;
            background: #0b0b0b;
        }
        .kr-collage-toggle {
            width: 100%;
            padding: 8px 12px;
            border: 0;
            background: #121212 !important;
            color: #eee !important;
            font: 700 12px var(--kr-font);
            text-align: left;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: space-between;
        }
        .kr-collage-toggle:hover { background: #1a1a1a !important; }
        .kr-collage-img-wrap {
            display: none;
            padding: 8px;
            text-align: center;
        }
        .kr-collage-box.open .kr-collage-img-wrap { display: block; }
        .kr-collage-img-wrap img {
            max-width: 100%;
            height: auto;
            border-radius: 6px;
            cursor: zoom-in;
        }
        .kr-modal-foot {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            padding: 12px 20px;
            border-top: 1px solid var(--kr-border);
            background: #080808 !important;
        }
        .kr-modal-btn {
            flex: 1;
            min-width: 130px;
            padding: 9px 12px;
            border-radius: 9px;
            border: 1px solid var(--kr-border);
            background: #161616 !important;
            color: #fff !important;
            font: 700 12px var(--kr-font);
            cursor: pointer;
            text-align: center;
            text-decoration: none;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
        }
        .kr-modal-btn:hover {
            border-color: var(--kr-border-hi);
            background: #222 !important;
        }
        .kr-modal-btn.primary {
            background: linear-gradient(135deg,#b41c4c,#ff4b8e) !important;
            border-color: transparent !important;
        }

        /* PANEL DE ENLACES */
        .kr-panel {
            position: fixed;
            right: 20px;
            bottom: 20px;
            z-index: 999990;
            color: #fff !important;
            font-family: var(--kr-font);
        }
        .kr-panel-toggle {
            position: relative;
            display: flex;
            align-items: center;
            justify-content: center;
            width: 56px;
            height: 56px;
            padding: 0;
            border: 2px solid #ffffff44;
            border-radius: 50%;
            color: #fff !important;
            background: linear-gradient(135deg,#b41c4c,#ff4b8e) !important;
            box-shadow: 0 8px 25px #ff4b8e55;
            font-size: 23px;
            cursor: pointer;
        }
        .kr-badge-count {
            position: absolute;
            top: -4px;
            right: -4px;
            min-width: 20px;
            height: 20px;
            padding: 0 5px;
            display: flex;
            align-items: center;
            justify-content: center;
            border: 2px solid #000;
            border-radius: 999px;
            color: #fff !important;
            background: #16a34a !important;
            font-size: 10px;
            font-weight: 800;
        }
        .kr-panel-menu {
            position: absolute;
            right: 0;
            bottom: 68px;
            display: none;
            flex-direction: column;
            width: min(340px,calc(100vw - 28px));
            max-height: 75vh;
            overflow: hidden;
            border: 1px solid var(--kr-border-hi);
            border-radius: 16px;
            color: #fff !important;
            background: #050505 !important;
            box-shadow: 0 18px 55px #000e;
        }
        .kr-panel.open .kr-panel-menu { display: flex; }
        .kr-panel-head {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 13px 15px;
            border-bottom: 1px solid var(--kr-border);
            background: #050505 !important;
        }
        .kr-panel-head h4 { flex: 1; margin: 0; color: #fff !important; font-size: 13px; }
        .kr-panel-count {
            display: inline-block;
            margin-left: 5px;
            padding: 3px 7px;
            border: 1px solid var(--kr-border-hi);
            border-radius: 999px;
            color: #fff !important;
            background: #ff4b8e33 !important;
            font-size: 10px;
        }
        .kr-panel-tools {
            display: flex;
            flex-direction: column;
            gap: 8px;
            padding: 10px 12px;
            border-bottom: 1px solid var(--kr-border);
        }
        .kr-panel-tools input {
            box-sizing: border-box;
            width: 100%;
            padding: 9px 10px;
            border: 1px solid var(--kr-border) !important;
            border-radius: 9px;
            color: #fff !important;
            background: #101010 !important;
        }
        .kr-panel-filters { display: flex; flex-wrap: wrap; gap: 5px; }
        .kr-panel-filters button, .kr-panel-foot button {
            padding: 7px 9px;
            border: 1px solid var(--kr-border) !important;
            border-radius: 8px;
            color: #eee !important;
            background: #141414 !important;
            font: 600 11px var(--kr-font);
            cursor: pointer;
        }
        .kr-panel-filters button.active, .kr-panel-foot button.kr-primary {
            color: #fff !important;
            background: linear-gradient(135deg,#b41c4c,#ff4b8e) !important;
            border-color: transparent !important;
        }
        .kr-panel-list {
            display: flex;
            flex-direction: column;
            gap: 5px;
            min-height: 60px;
            overflow: auto;
            padding: 8px;
        }
        .kr-panel-empty {
            padding: 18px 10px;
            color: #aaa !important;
            text-align: center;
            font-size: 12px;
        }
        .kr-link-row {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px;
            border: 1px solid var(--kr-border);
            border-radius: 9px;
            background: #111 !important;
            cursor: pointer;
        }
        .kr-link-row:hover {
            border-color: var(--kr-border-hi);
            background: #ff4b8e18 !important;
        }
        .kr-link-icon { width: 18px; flex-shrink: 0; }
        .kr-link-main { flex: 1; min-width: 0; }
        .kr-link-name {
            overflow: hidden;
            color: #fff !important;
            font-size: 12px;
            font-weight: 700;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .kr-link-host {
            overflow: hidden;
            margin-top: 2px;
            color: #999 !important;
            font-size: 10px;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        .kr-link-actions { display: flex; gap: 4px; }
        .kr-link-actions button {
            width: 25px;
            height: 25px;
            padding: 0;
            border: 1px solid var(--kr-border) !important;
            border-radius: 6px;
            color: #fff !important;
            background: #151515 !important;
            cursor: pointer;
        }
        .kr-panel-foot {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
            padding: 9px;
            border-top: 1px solid var(--kr-border);
            background: #050505 !important;
        }
        .kr-panel-foot .kr-primary { grid-column: 1/-1; }
        .kr-toast-container {
            position: fixed;
            z-index: 1000000;
            bottom: 92px;
            left: 50%;
            display: flex;
            flex-direction: column;
            gap: 7px;
            transform: translateX(-50%);
            pointer-events: none;
        }
        .kr-toast {
            display: flex;
            gap: 8px;
            max-width: 90vw;
            padding: 10px 14px;
            border: 1px solid var(--kr-border-hi);
            border-radius: 9px;
            color: #fff !important;
            background: #050505 !important;
            box-shadow: 0 8px 25px #000b;
            font: 600 12px var(--kr-font);
        }
        .kr-toast-success { border-color: #22c55e99; }
        .kr-toast-error { border-color: #ef4444bb; }
        .kr-toast-warn { border-color: #eab308aa; }
        @media (max-width:600px) {
            .kr-panel { right: 12px; bottom: 12px; }
            .kr-modal-overlay { padding: 8px; }
        }
        `;

        function installStyle(id, css, disabled = false) {
            if (!document.documentElement) return;
            let style = document.getElementById(id);
            if (!style) {
                style = document.createElement('style');
                style.id = id;
                style.textContent = css;
                document.documentElement.appendChild(style);
            } else if (style.textContent !== css) {
                style.textContent = css;
            }
            style.disabled = disabled;
        }

        function installStyles() {
            // Limpia estilos de versiones antiguas si quedaron guardados en el DOM
            ['kr-page-style', 'kr-clean-style', 'kr-component-style', 'kr-page-style-v94', 'kr-clean-style-v94', 'kr-ui-style-v94'].forEach(oldId => {
                const old = document.getElementById(oldId);
                if (old) old.remove();
            });
            installStyle('kr-page-style-v100', THEME_CSS, !darkEnabled);
            installStyle('kr-clean-style-v100', CLEAN_CSS, false);
            installStyle('kr-ui-style-v100', UI_CSS, false);
        }

        /* ========================================================
           3. TOASTS Y CONTROL OLED
        ======================================================== */
        const Toast = (() => {
            let host = null;
            function show(message, type = 'info', duration = CFG.toastMs) {
                if (!document.body) return;
                if (!host || !document.body.contains(host)) {
                    host = document.createElement('div');
                    host.className = 'kr-toast-container wp-dark-mode-ignore';
                    document.body.appendChild(host);
                }
                const el = document.createElement('div');
                el.className = 'kr-toast kr-toast-' + type;
                const icon = document.createElement('span');
                icon.textContent = ({ success: '✅', error: '❌', warn: '⚠️', info: 'ℹ️' })[type] || 'ℹ️';
                const text = document.createElement('span');
                text.textContent = String(message);
                el.append(icon, text);
                host.appendChild(el);
                setTimeout(() => el.remove(), duration);
            }
            return { show };
        })();

        function enableOLED(on) {
            darkEnabled = Boolean(on);
            try { localStorage.setItem(CFG.oledPrefKey, String(darkEnabled)); } catch (_) {}
            document.documentElement.classList.toggle('kr-oled-enabled', darkEnabled);
            const style = document.getElementById('kr-page-style-v100');
            if (style) style.disabled = !darkEnabled;
            Toast.show(darkEnabled ? 'Tema OLED activado' : 'Tema OLED desactivado', 'success', 1700);
        }

        /* ========================================================
           4. OVERLAY ANTI-ADBLOCK, POPUPS Y ANUNCIOS
        ======================================================== */
        function removeAntiAdblockOverlay() {
            const overlay = document.getElementById('adblock-overlay');
            if (overlay) overlay.remove();
            if (document.body) {
                document.body.classList.remove('adblock-active');
                if (document.body.style.overflow === 'hidden') {
                    document.body.style.removeProperty('overflow');
                }
            }
        }

        function cleanPopups(root = document) {
            if (!CFG.blockPopups) return;
            const scope = root && root.querySelectorAll ? root : document;
            if (scope.querySelectorAll) {
                scope.querySelectorAll(POPUP_SELECTOR).forEach(el => {
                    if (!el.querySelector('.e-search-input, input[type="search"]')) {
                        el.remove();
                    }
                });
            }
        }

        function cleanAds(root = document) {
            if (!CFG.cleanAdSlots) return;
            const scope = root && root.querySelectorAll ? root : document;
            if (!scope.querySelectorAll) return;

            scope.querySelectorAll('#adblock-overlay').forEach(el => el.remove());

            scope.querySelectorAll('iframe').forEach(frame => {
                const src = frame.getAttribute('src') || frame.getAttribute('data-src') || '';
                const w = Number(frame.getAttribute('width') || 0);
                const h = Number(frame.getAttribute('height') || 0);
                if (isKnownAdHost(src) || (w === 160 && h === 600) || (w === 728 && h === 90)) {
                    const widget = frame.closest('.elementor-widget-shortcode');
                    frame.remove();
                    if (widget && !widget.querySelector('.free-download-btn, [data-url], img, video')) {
                        widget.remove();
                    }
                }
            });

            scope.querySelectorAll(AD_RESOURCE_SELECTOR).forEach(el => {
                if (el.closest('.kr-panel, .kr-modal-overlay, .kr-toast-container')) return;
                const widget = el.closest('.elementor-widget-shortcode');
                el.remove();
                if (widget && !widget.querySelector('.free-download-btn, [data-url], img, video')) {
                    widget.remove();
                }
            });
        }

        /* ========================================================
           5. HELPERS DE URL, PORTAPAPELES Y DESCARGA EN FICHA
        ======================================================== */
        const REDIRECT_PARAMS = ['url', 'u', 'target', 'to', 'link', 'dest', 'redirect', 'r', 'go', 'out'];

        function cleanUrl(raw) {
            return String(raw || '')
                .replace(/&amp;/g, '&')
                .replace(/&#0?38;/g, '&')
                .replace(/&quot;/g, '"')
                .trim();
        }

        function parseHttpUrl(raw, base = location.href) {
            try {
                const url = new URL(raw, base);
                return (url.protocol === 'http:' || url.protocol === 'https:') ? url : null;
            } catch (_) {
                return null;
            }
        }

        function extractRealUrl(raw) {
            const parsed = parseHttpUrl(cleanUrl(raw));
            if (!parsed) return null;

            for (const param of REDIRECT_PARAMS) {
                let value = parsed.searchParams.get(param);
                if (!value) continue;
                for (let i = 0; i < 2; i++) {
                    const candidate = parseHttpUrl(value);
                    if (candidate) return candidate.href;
                    try {
                        const decoded = decodeURIComponent(value);
                        if (decoded === value) break;
                        value = decoded;
                    } catch (_) { break; }
                }
            }

            if (/(^|\.)kireicosplay\.com$/i.test(parsed.hostname)) return null;
            return parsed.href;
        }

        async function copyToClipboard(value) {
            const text = String(value ?? '').trim();
            if (!text) return false;
            try {
                await navigator.clipboard.writeText(text);
                return true;
            } catch (_) {
                let textarea;
                try {
                    textarea = document.createElement('textarea');
                    textarea.value = text;
                    textarea.style.position = 'fixed';
                    textarea.style.left = '-9999px';
                    document.body.appendChild(textarea);
                    textarea.select();
                    return document.execCommand('copy');
                } catch (_) {
                    return false;
                } finally {
                    if (textarea) textarea.remove();
                }
            }
        }

        /* ========================================================
           6. ETIQUETADO INTELIGENTE Y EXTRACCIÓN DESDE HTML/IMAGEN
        ======================================================== */
        const NUDITY_LABEL = {
            'uncensored': '🔞 Uncensored',
            'censored': '🔒 Censored',
            'no-nudity': '👕 No Nudity'
        };

        function formatSlug(slug) {
            return String(slug || '')
                .replace(/-+$/, '')
                .replace(/-/g, ' ')
                .replace(/\b\w/g, c => c.toUpperCase())
                .trim();
        }

        // Extrae fecha de subida (YYYY-MM-DD) y número de set desde el nombre del archivo .webp
        function parseImageFilenameMeta(imgSrc) {
            const meta = { uploadDate: null, setNumber: null };
            if (!imgSrc) return meta;
            try {
                const decoded = decodeURIComponent(imgSrc);
                const dateMatch = decoded.match(/-(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-(\d{6})/);
                if (dateMatch) {
                    meta.uploadDate = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
                }
                const volMatch = decoded.match(/(?:Vol\.?|No\.?)(\d+)/i);
                if (volMatch) {
                    meta.setNumber = 'Vol.' + volMatch[1];
                } else {
                    const numMatch = decoded.split('/').pop().match(/-(\d{3})-/);
                    if (numMatch) meta.setNumber = '#' + numMatch[1];
                }
            } catch (_) {}
            return meta;
        }

        function getCardInfo(card) {
            const info = {};
            const classes = String(card.className || '').split(/\s+/);

            for (const cls of classes) {
                if (cls.startsWith('nude-')) {
                    info.nudity = cls.slice(5);
                } else if (cls.startsWith('nudes-')) {
                    info.nudity = cls.slice(6);
                } else if (cls.startsWith('model-')) {
                    const rawSlug = cls.slice(6);
                    info.modelSlug = rawSlug;
                    const cleanModel = rawSlug.replace(/-+$/, '').replace(/-/g, ' ');
                    if (!/^\d+$/.test(cleanModel)) {
                        info.model = formatSlug(cleanModel);
                    }
                } else if (cls.startsWith('collection-')) {
                    const colSlug = cls.slice(11);
                    info.collectionSlug = colSlug;
                    info.collection = formatSlug(colSlug);
                    if (!info.nudity && /(^|-)uncensored($|-)/i.test(colSlug)) {
                        info.nudity = 'uncensored';
                    }
                } else if (cls.startsWith('country-')) {
                    info.country = cls.slice(8);
                } else if (cls.startsWith('coser-')) {
                    info.coserSlug = cls.slice(6);
                    info.coser = formatSlug(info.coserSlug);
                } else if (cls.startsWith('character-')) {
                    info.characterSlug = cls.slice(10);
                    info.character = formatSlug(info.characterSlug);
                } else if (cls.startsWith('parody-')) {
                    info.parodySlug = cls.slice(7);
                    info.parody = formatSlug(info.parodySlug);
                } else if (cls === 'vip-content' || cls === 'type-vip-content') {
                    info.type = 'VIP';
                } else if (cls === 'photoset' || cls === 'type-photoset') {
                    info.type = 'Cosplay';
                }
            }

            const link = card.querySelector(CFG.linkSelector);
            info.url = link ? link.href : location.href;

            const titleEl = card.querySelector(CFG.titleSelector);
            info.title = titleEl ? titleEl.textContent.trim() : '';

            const imgEl = card.querySelector('img');
            const imgMeta = parseImageFilenameMeta(imgEl ? imgEl.getAttribute('src') : '');
            info.uploadDate = imgMeta.uploadDate;
            info.setNumber = imgMeta.setNumber;

            // Rescate de estudios, etiquetas [AI Enhanced] y nombres completos con caracteres CJK desde el título
            if (info.title) {
                if (/\[\s*AI\s+Enhanced\s*\]/i.test(info.title)) {
                    info.aiEnhanced = true;
                }

                const bracketMatch = info.title.match(/^\[([^\]]+)\]\s*(.*)$/);
                if (bracketMatch) {
                    const bracketTag = bracketMatch[1].trim();
                    const restTitle = bracketMatch[2].replace(/\[\s*AI\s+Enhanced\s*\]/ig, '').trim();

                    if (!info.nudity && /\buncensored\b/i.test(bracketTag)) {
                        info.nudity = 'uncensored';
                    }

                    const cleanStudio = bracketTag.replace(/\buncensored\b/ig, '').trim();
                    if (cleanStudio) {
                        info.studio = cleanStudio;
                    }

                    const withoutVol = restTitle.replace(/^(?:Vol\.?|No\.?)\s*\d+\s*[-–—]?\s*/i, '').trim();
                    if (withoutVol) {
                        const modelPart = withoutVol.split(/\s*[-–—]\s*/)[0].trim();
                        if (modelPart) info.model = modelPart;
                    }
                } else if (info.title.includes('–') || info.title.includes('-')) {
                    const parts = info.title.split(/\s*[–—]\s*|\s+-\s+/);
                    if (parts[0]) {
                        const leftName = parts[0].trim();
                        if (info.type === 'VIP') info.model = leftName;
                        else if (!info.coser || /[^\u0000-\u007f]/.test(leftName)) info.coser = leftName;
                    }
                }
            }

            // Solo muestra etiqueta de censura si existe confirmación explícita
            info.nudityLabel = NUDITY_LABEL[info.nudity] || null;

            return info;
        }

        function makeBadge(cls, text) {
            const el = document.createElement('span');
            el.className = 'kr-badge wp-dark-mode-ignore ' + cls;
            el.textContent = text;
            return el;
        }

        function getCachedMeta(url) {
            if (!url) return null;
            try {
                const raw = sessionStorage.getItem(CFG.cachePrefix + url);
                if (!raw) return null;
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed.ts === 'number' && Date.now() - parsed.ts < CFG.cacheTTL) {
                    return parsed.data;
                }
            } catch (_) {}
            return null;
        }

        function renderCardBadges(card, info, cachedMeta = null) {
            let badges = card.querySelector(':scope > .kr-badges');
            if (!badges) {
                badges = document.createElement('div');
                badges.className = 'kr-badges wp-dark-mode-ignore';
                card.appendChild(badges);
            }
            badges.textContent = '';

            if (info.nudityLabel) {
                badges.appendChild(makeBadge('nudity-' + info.nudity, info.nudityLabel));
            }

            if (info.type) {
                badges.appendChild(makeBadge(
                    info.type === 'VIP' ? 'type-vip' : 'type-cosplay',
                    info.type === 'VIP' ? '⭐ VIP' : '🎭 Cosplay'
                ));
            }

            if (info.country) {
                badges.appendChild(makeBadge('country', '🌍 ' + info.country.toUpperCase()));
            }

            if (info.aiEnhanced) {
                badges.appendChild(makeBadge('ai-tag', '✨ AI Enhanced'));
            }

            const studioOrCol = info.studio || (info.collectionSlug && info.collectionSlug !== 'asian-model' ? info.collection : null);
            if (studioOrCol) {
                const shortStudio = studioOrCol.length > 16 ? studioOrCol.slice(0, 15) + '…' : studioOrCol;
                badges.appendChild(makeBadge('studio', '💎 ' + shortStudio));
            } else if (info.parody && !info.nudityLabel) {
                const shortParody = info.parody.length > 18 ? info.parody.slice(0, 17) + '…' : info.parody;
                badges.appendChild(makeBadge('parody', '🎮 ' + shortParody));
            }

            if (cachedMeta) {
                const stats = [];
                if (cachedMeta.images) stats.push('🖼️ ' + cachedMeta.images);
                if (cachedMeta.videos && cachedMeta.videos > 0) stats.push('🎬 ' + cachedMeta.videos);
                if (cachedMeta.size) stats.push(cachedMeta.size + (cachedMeta.sizeUnit || 'MB'));
                if (stats.length) {
                    badges.appendChild(makeBadge('meta-stats', stats.join(' • ')));
                }
            }
        }

        const processedCards = new WeakSet();

        function setupCard(card) {
            // Ignora los clones invisibles de Elementor Sticky
            if (!card || card.closest('.elementor-sticky__spacer') || processedCards.has(card)) {
                return;
            }

            const info = getCardInfo(card);
            if (!info.url) return;

            processedCards.add(card);
            card.classList.add('kr-card');

            // Limpia cualquier residuo o duplicado previo en la tarjeta
            card.querySelectorAll(':scope > .kr-badges, :scope > .kr-info-btn').forEach(el => el.remove());

            renderCardBadges(card, info, getCachedMeta(info.url));

            const btn = document.createElement('button');
            btn.className = 'kr-info-btn wp-dark-mode-ignore';
            btn.type = 'button';
            btn.textContent = 'i';
            btn.title = 'Ver información completa y vista previa';
            btn.setAttribute('aria-label', 'Ver información del set');

            btn.addEventListener('click', ev => {
                ev.preventDefault();
                ev.stopPropagation();
                openModal(info, card);
            });

            card.appendChild(btn);

            let hoverTimer = null;
            card.addEventListener('mouseenter', () => {
                if (getCachedMeta(info.url)) return;
                hoverTimer = setTimeout(() => {
                    fetchFullInfo(info.url).then(data => {
                        if (data && card.isConnected) {
                            renderCardBadges(card, info, data);
                        }
                    });
                }, CFG.hoverPrefetchMs);
            });

            card.addEventListener('mouseleave', () => {
                if (hoverTimer) {
                    clearTimeout(hoverTimer);
                    hoverTimer = null;
                }
            });
        }

        /* ========================================================
           7. MEJORAS DENTRO DE LA FICHA INDIVIDUAL (SINGLE POST)
        ======================================================== */
        function enhanceSinglePostPage() {
            const singleRoot = document.querySelector('[data-elementor-type="single-post"]');
            if (!singleRoot) return;

            const info = getCardInfo(singleRoot);
            const pageData = parseSetInfo(document);

            // 1. Inyectar barra de badges bajo el título del post (muestra Censored/Uncensored oculto en clases)
            if (singleRoot.dataset.krSingleDecorated !== '1') {
                singleRoot.dataset.krSingleDecorated = '1';
                const headingWidget = singleRoot.querySelector('.elementor-widget-heading h1, .elementor-widget-heading h2');
                if (headingWidget) {
                    const bar = document.createElement('div');
                    bar.className = 'kr-single-badges wp-dark-mode-ignore';

                    if (info.nudityLabel) bar.appendChild(makeBadge('nudity-' + info.nudity, info.nudityLabel));
                    if (info.type) bar.appendChild(makeBadge(info.type === 'VIP' ? 'type-vip' : 'type-cosplay', info.type === 'VIP' ? '⭐ VIP' : '🎭 Cosplay'));
                    if (info.country) bar.appendChild(makeBadge('country', '🌍 ' + info.country.toUpperCase()));
                    if (info.uploadDate) bar.appendChild(makeBadge('meta-stats', '📅 ' + info.uploadDate));

                    if (bar.children.length) {
                        headingWidget.parentElement.insertAdjacentElement('afterend', bar);
                    }
                }
            }

            // 2. Hacer clicable la contraseña para copiarla en 1 clic
            document.querySelectorAll('.elementor-widget-text-editor').forEach(el => {
                if (el.dataset.krPassEnhanced === '1') return;
                const text = (el.textContent || '').trim();
                const m = text.match(/^Password\s*:\s*(\S+)$/i);
                if (m) {
                    el.dataset.krPassEnhanced = '1';
                    const pass = m[1].replace(/\u00a0/g, '').trim();
                    const p = el.querySelector('p') || el;
                    p.textContent = 'Password: ';
                    const chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'kr-pass-chip wp-dark-mode-ignore';
                    chip.textContent = pass + ' 📋';
                    chip.title = 'Clic para copiar contraseña';
                    chip.addEventListener('click', async () => {
                        const ok = await copyToClipboard(pass);
                        Toast.show(ok ? `🔑 Contraseña "${pass}" copiada` : 'No se pudo copiar', ok ? 'success' : 'error');
                    });
                    p.appendChild(chip);
                }
            });

            // 3. Limpiar el acortador del botón FREE DOWNLOAD y copiar la contraseña automáticamente al hacer clic
            document.querySelectorAll('.free-download-btn[data-url]').forEach(btn => {
                const raw = btn.getAttribute('data-url');
                const clean = extractRealUrl(raw);
                if (clean && clean !== raw) {
                    btn.setAttribute('data-url', clean);
                }
                if (btn.dataset.krClickBound !== '1') {
                    btn.dataset.krClickBound = '1';
                    btn.addEventListener('click', async () => {
                        if (pageData.password) {
                            await copyToClipboard(pageData.password);
                            Toast.show(`🔑 Contraseña "${pageData.password}" copiada al portapapeles`, 'success', 3200);
                        }
                    }, true);
                }
            });
        }

        /* ========================================================
           8. PARSER COMPLETO DE LA FICHA Y MODAL INTERACTIVO
        ======================================================== */
        function parseSetInfo(doc) {
            const out = {
                images: null,
                videos: null,
                size: null,
                sizeUnit: null,
                password: null,
                coser: null,
                coserUrl: null,
                character: null,
                characterUrl: null,
                parody: null,
                parodyUrl: null,
                collageUrl: null,
                downloadUrl: null,
                nudity: null,
                uploadDate: null
            };

            const singleRoot = doc.querySelector('[data-elementor-type="single-post"]');
            if (singleRoot) {
                const rootInfo = getCardInfo(singleRoot);
                out.nudity = rootInfo.nudity || null;
                out.uploadDate = rootInfo.uploadDate || null;
            }

            // Enlaces reales de taxonomía dentro de .mb-tech
            const coserLink = doc.querySelector('.mb-tech a[href*="/coser/"], .mb-tech a[href*="/model/"]');
            if (coserLink) {
                out.coser = coserLink.textContent.trim();
                out.coserUrl = coserLink.href;
            }

            const charLink = doc.querySelector('.mb-tech a[href*="/character/"]');
            if (charLink) {
                out.character = charLink.textContent.trim();
                out.characterUrl = charLink.href;
            }

            const parodyLink = doc.querySelector('.mb-tech a[href*="/parody/"], .mb-tech a[href*="/collection/"]');
            if (parodyLink) {
                out.parody = parodyLink.textContent.trim();
                out.parodyUrl = parodyLink.href;
            }

            // Imagen del collage de vista previa (_collage.webp)
            const collageImg = doc.querySelector('img[src*="_collage."], .elementor-element-d9d0422 img');
            if (collageImg) {
                out.collageUrl = collageImg.getAttribute('src') || null;
            }

            // Enlace directo del botón FREE DOWNLOAD
            const dlBtn = doc.querySelector('.free-download-btn[data-url]');
            if (dlBtn) {
                out.downloadUrl = extractRealUrl(dlBtn.getAttribute('data-url'));
            }

            const fields = Array.from(doc.querySelectorAll('.elementor-widget-text-editor,p,li,dd,dt,span,div'))
                .map(el => (el.textContent || '').replace(/\s+/g, ' ').trim())
                .filter(text => text && text.length <= 220);

            const text = fields.join(' | ');

            let m = text.match(/\bImages?\s*:\s*(\d+)/i);
            if (m) out.images = Number(m[1]);

            m = text.match(/\bMovie\s*:\s*No\s+Video(?:s|\(s\))?\s*:/i);
            if (m) {
                out.videos = 0;
            } else {
                m = text.match(/\b(?:Movie|Videos?)\s*:\s*(\d+)/i);
                if (m) out.videos = Number(m[1]);
            }

            m = text.match(/\bFile\s*Size\s*:\s*([\d.,]+)\s*(?:\|\s*)?(KB|MB|GB|TB)?/i);
            if (m) {
                out.size = Number.parseFloat(m[1].replace(',', '.'));
                out.sizeUnit = (m[2] || '').toUpperCase() || 'MB';
            }

            m = text.match(/\bPassword\s*:\s*([^|\s]+)/i);
            if (m) out.password = m[1].replace(/\u00a0/g, '').trim();

            if (!out.coser) {
                m = text.match(/\bCoser\s*:\s*([^|]+)/i);
                if (m) out.coser = m[1].trim();
            }
            if (!out.character) {
                m = text.match(/\bCharacter\s*\/\s*Costume\s*:\s*([^|]+)/i);
                if (m) out.character = m[1].trim();
            }
            if (!out.parody) {
                m = text.match(/\bParody\s*:\s*([^|]+)/i);
                if (m) out.parody = m[1].trim();
            }

            return out;
        }

        function createDataRow(label, value, linkUrl = null) {
            const row = document.createElement('div');
            row.className = 'kr-modal-row';

            const lbl = document.createElement('span');
            lbl.className = 'kr-row-label';
            lbl.textContent = label;

            const val = document.createElement('span');
            val.className = 'kr-row-val';

            let contentNode = document.createElement('span');

            const copy = document.createElement('button');
            copy.className = 'kr-copy-mini';
            copy.type = 'button';
            copy.title = 'Copiar';
            copy.textContent = '📋';

            const setValue = (v, href = null) => {
                const empty = v === null || v === undefined || v === '';
                const textStr = empty ? '—' : String(v);

                const nextNode = (!empty && href) ? document.createElement('a') : document.createElement('span');
                if (!empty && href) {
                    nextNode.href = href;
                    nextNode.className = 'kr-row-link';
                    nextNode.title = 'Ver todos los sets de ' + textStr;
                }
                nextNode.textContent = textStr;

                contentNode.replaceWith(nextNode);
                contentNode = nextNode;

                if (empty) {
                    val.classList.remove('has-value');
                    delete copy.dataset.copy;
                } else {
                    val.classList.add('has-value');
                    copy.dataset.copy = textStr;
                }
            };

            copy.addEventListener('click', async ev => {
                ev.stopPropagation();
                const ok = await copyToClipboard(copy.dataset.copy || '');
                Toast.show(ok ? 'Copiado' : 'No se pudo copiar', ok ? 'success' : 'error', 1600);
            });

            val.append(contentNode, copy);
            row.append(lbl, val);
            setValue(value, linkUrl);
            row.setValue = setValue;

            return row;
        }

        function openModal(info, sourceCard = null) {
            if (document.querySelector('.kr-modal-overlay')) return;

            const overlay = document.createElement('div');
            overlay.className = 'kr-modal-overlay wp-dark-mode-ignore';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');

            const modal = document.createElement('div');
            modal.className = 'kr-modal';

            const head = document.createElement('div');
            head.className = 'kr-modal-head';

            const title = document.createElement('h3');
            title.textContent = info.title || 'Información del set';

            const closeBtn = document.createElement('button');
            closeBtn.className = 'kr-modal-close';
            closeBtn.type = 'button';
            closeBtn.textContent = '×';
            closeBtn.setAttribute('aria-label', 'Cerrar');

            head.append(title, closeBtn);

            const body = document.createElement('div');
            body.className = 'kr-modal-body';

            const tags = document.createElement('div');
            tags.className = 'kr-modal-tags';

            if (info.nudityLabel) tags.appendChild(makeBadge('nudity-' + info.nudity, info.nudityLabel));
            if (info.type) {
                tags.appendChild(makeBadge(
                    info.type === 'VIP' ? 'type-vip' : 'type-cosplay',
                    info.type === 'VIP' ? '⭐ VIP' : '🎭 Cosplay'
                ));
            }
            if (info.country) tags.appendChild(makeBadge('country', '🌍 ' + info.country.toUpperCase()));
            if (info.studio) tags.appendChild(makeBadge('studio', '💎 ' + info.studio));
            if (info.setNumber) tags.appendChild(makeBadge('meta-stats', '🗂️ ' + info.setNumber));
            if (info.uploadDate) tags.appendChild(makeBadge('meta-stats', '📅 ' + info.uploadDate));

            if (tags.children.length) body.appendChild(tags);

            const defaultCoserUrl = info.coserSlug ? `${location.origin}/coser/${info.coserSlug}/` : null;
            const defaultCharUrl = info.characterSlug ? `${location.origin}/character/${info.characterSlug}/` : null;
            const defaultParodyUrl = info.parodySlug ? `${location.origin}/parody/${info.parodySlug}/` : null;
            const defaultCountryUrl = info.country ? `${location.origin}/country/${info.country}/` : null;

            const rowMovie = createDataRow('🎬 Videos', 'Cargando…');
            const rowImages = createDataRow('🖼️ Imágenes', 'Cargando…');
            const rowSize = createDataRow('💾 Tamaño', 'Cargando…');
            const rowModel = createDataRow('👤 Modelo', info.model || null);
            const rowCoser = createDataRow('🎭 Coser', info.coser || null, defaultCoserUrl);
            const rowCharacter = createDataRow('🧩 Personaje', info.character || null, defaultCharUrl);
            const rowParody = createDataRow('📚 Parodia / Estudio', info.parody || info.studio || info.collection || null, defaultParodyUrl);
            const rowCountry = createDataRow('🌍 País', info.country ? info.country.toUpperCase() : null, defaultCountryUrl);
            const rowDate = createDataRow('📅 Fecha subida', info.uploadDate || null);
            const rowPassword = createDataRow('🔑 Contraseña', 'Cargando…');

            body.append(
                rowMovie, rowImages, rowSize, rowModel,
                rowCoser, rowCharacter, rowParody, rowCountry, rowDate, rowPassword
            );

            const collageContainer = document.createElement('div');
            body.appendChild(collageContainer);

            const foot = document.createElement('div');
            foot.className = 'kr-modal-foot';

            const openPostBtn = document.createElement('a');
            openPostBtn.className = 'kr-modal-btn';
            openPostBtn.href = info.url;
            openPostBtn.textContent = '↗ Abrir ficha';
            foot.appendChild(openPostBtn);

            modal.append(head, body, foot);
            overlay.appendChild(modal);
            document.body.appendChild(overlay);

            const controller = new AbortController();
            const previouslyFocused = document.activeElement;

            function close() {
                controller.abort();
                overlay.remove();
                document.removeEventListener('keydown', onKey);
                if (previouslyFocused && previouslyFocused.focus) {
                    try { previouslyFocused.focus(); } catch (_) {}
                }
            }

            function onKey(ev) {
                if (ev.key === 'Escape') {
                    ev.preventDefault();
                    close();
                }
            }

            closeBtn.addEventListener('click', close);
            overlay.addEventListener('click', ev => { if (ev.target === overlay) close(); });
            document.addEventListener('keydown', onKey);
            closeBtn.focus();

            fetchFullInfo(info.url, controller.signal).then(data => {
                if (!overlay.isConnected) return;

                if (data && sourceCard && sourceCard.isConnected) {
                    renderCardBadges(sourceCard, info, data);
                }

                rowMovie.setValue(data && data.videos !== null ? data.videos + ' vídeo(s)' : 'No disponible');
                rowImages.setValue(data && data.images !== null ? data.images + ' fotos' : 'No disponible');
                rowSize.setValue(data && data.size !== null ? data.size + ' ' + (data.sizeUnit || 'MB') : 'No disponible');

                if (data) {
                    if (data.coser) rowCoser.setValue(data.coser, data.coserUrl || defaultCoserUrl);
                    if (data.character) rowCharacter.setValue(data.character, data.characterUrl || defaultCharUrl);
                    if (data.parody) rowParody.setValue(data.parody, data.parodyUrl || defaultParodyUrl);
                    if (!info.uploadDate && data.uploadDate) rowDate.setValue(data.uploadDate);
                    rowPassword.setValue(data.password || null);

                    // Vista previa interactiva del Collage si existe en la ficha
                    if (data.collageUrl) {
                        const box = document.createElement('div');
                        box.className = 'kr-collage-box open';

                        const toggleBtn = document.createElement('button');
                        toggleBtn.type = 'button';
                        toggleBtn.className = 'kr-collage-toggle';
                        toggleBtn.innerHTML = '<span>🖼️ Vista previa del Collage (Gallery Preview)</span><span>▾</span>';
                        toggleBtn.addEventListener('click', () => box.classList.toggle('open'));

                        const wrap = document.createElement('div');
                        wrap.className = 'kr-collage-img-wrap';
                        const img = document.createElement('img');
                        img.src = data.collageUrl;
                        img.alt = 'Gallery Preview';
                        img.loading = 'lazy';
                        img.addEventListener('click', () => window.open(data.collageUrl, '_blank', 'noopener,noreferrer'));

                        wrap.appendChild(img);
                        box.append(toggleBtn, wrap);
                        collageContainer.appendChild(box);
                    }

                    // Botón de Descarga Directa (salta el acortador y copia la contraseña sola)
                    if (data.downloadUrl) {
                        const svc = detectService(data.downloadUrl);
                        const dlBtn = document.createElement('button');
                        dlBtn.type = 'button';
                        dlBtn.className = 'kr-modal-btn primary';
                        dlBtn.textContent = `${svc.icon} Descargar (${svc.name})`;
                        dlBtn.title = 'Abre el servidor directo sin acortador y copia la contraseña';
                        dlBtn.addEventListener('click', async () => {
                            if (data.password) {
                                await copyToClipboard(data.password);
                                Toast.show(`🔑 Clave "${data.password}" copiada. Abriendo ${svc.name}…`, 'success', 3200);
                            }
                            window.open(data.downloadUrl, '_blank', 'noopener,noreferrer');
                        });
                        foot.prepend(dlBtn);
                    }
                } else {
                    rowPassword.setValue(null);
                }
            });
        }

        async function fetchFullInfo(rawUrl, signal) {
            const parsed = parseHttpUrl(rawUrl);
            if (!parsed || parsed.origin !== location.origin) return null;

            const url = parsed.href;
            const cached = getCachedMeta(url);
            if (cached) return cached;

            try {
                const res = await fetch(url, {
                    credentials: 'same-origin',
                    cache: 'no-store',
                    signal
                });
                if (!res.ok) return null;

                const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
                const data = parseSetInfo(doc);

                if (![data.images, data.videos, data.size, data.password, data.downloadUrl].some(v => v !== null)) {
                    return null;
                }

                try {
                    sessionStorage.setItem(CFG.cachePrefix + url, JSON.stringify({ ts: Date.now(), data }));
                } catch (_) {}

                return data;
            } catch (_) {
                return null;
            }
        }

        /* ========================================================
           9. EXTRACTOR Y PANEL DE ENLACES
        ======================================================== */
        function detectService(raw) {
            const url = parseHttpUrl(raw);
            if (!url) return { key: 'other', icon: '🔗', name: 'Enlace' };
            const hostname = url.hostname.toLowerCase();
            for (const svc of SERVICE_LIST) {
                if (svc.hosts.some(host => hostname === host || hostname.endsWith('.' + host))) {
                    return { key: svc.key, icon: svc.icon, name: svc.name };
                }
            }
            return { key: 'other', icon: '🔗', name: 'Enlace' };
        }

        function extractLinks() {
            const list = [];
            const seen = new Set();

            const add = raw => {
                const url = extractRealUrl(raw);
                if (!url || seen.has(url)) return;
                const service = detectService(url);
                if (service.key === 'other') return;
                seen.add(url);
                list.push({ url, service });
            };

            document.querySelectorAll(CFG.downloadSelector).forEach(el => {
                const nested = el.querySelector('a[href]');
                add(el.getAttribute('data-url') || el.getAttribute('href') || (nested && nested.getAttribute('href')));
            });

            document.querySelectorAll('a[href]').forEach(a => add(a.getAttribute('href')));
            return list.slice(0, CFG.maxLinks);
        }

        function openExternal(raw) {
            const url = parseHttpUrl(raw);
            if (!url) return false;
            window.open(url.href, '_blank', 'noopener,noreferrer');
            return true;
        }

        let panel = null;
        let refreshPanel = null;

        function createDownloadPanel() {
            if (!document.body) return;
            document.querySelectorAll('.kr-panel:not([data-kr-live="1"])').forEach(el => el.remove());

            if (panel && panel.isConnected) {
                if (refreshPanel) refreshPanel();
                return;
            }

            const links = [];
            const state = { service: 'all', query: '' };

            const root = document.createElement('div');
            root.className = 'kr-panel wp-dark-mode-ignore';
            root.dataset.krLive = '1';

            const menu = document.createElement('div');
            menu.className = 'kr-panel-menu';

            const head = document.createElement('div');
            head.className = 'kr-panel-head';

            const title = document.createElement('h4');
            title.textContent = '📥 Enlaces';

            const count = document.createElement('span');
            count.className = 'kr-panel-count';
            count.textContent = '0';
            title.appendChild(count);

            const closeBtn = document.createElement('button');
            closeBtn.className = 'kr-panel-close';
            closeBtn.type = 'button';
            closeBtn.textContent = '×';

            head.append(title, closeBtn);

            const tools = document.createElement('div');
            tools.className = 'kr-panel-tools';

            const input = document.createElement('input');
            input.type = 'search';
            input.placeholder = 'Buscar enlace o servicio…';

            const filters = document.createElement('div');
            filters.className = 'kr-panel-filters';
            tools.append(input, filters);

            const list = document.createElement('div');
            list.className = 'kr-panel-list';

            const foot = document.createElement('div');
            foot.className = 'kr-panel-foot';

            const copyAll = document.createElement('button');
            copyAll.type = 'button';
            copyAll.className = 'kr-primary';
            copyAll.textContent = '📋 Copiar todos';

            const openAll = document.createElement('button');
            openAll.type = 'button';
            openAll.textContent = '↗ Abrir enlaces';

            const refreshBtn = document.createElement('button');
            refreshBtn.type = 'button';
            refreshBtn.textContent = '⟳ Actualizar';

            foot.append(copyAll, openAll, refreshBtn);
            menu.append(head, tools, list, foot);

            const toggle = document.createElement('button');
            toggle.className = 'kr-panel-toggle';
            toggle.type = 'button';
            toggle.textContent = '⬇️';
            toggle.title = 'Panel de enlaces (Alt+E)';

            const badge = document.createElement('span');
            badge.className = 'kr-badge-count';
            badge.textContent = '0';
            toggle.appendChild(badge);

            root.append(menu, toggle);
            document.body.appendChild(root);
            panel = root;

            function renderFilters() {
                filters.textContent = '';
                const services = new Map();
                links.forEach(link => {
                    if (!services.has(link.service.key)) {
                        services.set(link.service.key, { name: link.service.name, icon: link.service.icon, count: 0 });
                    }
                    services.get(link.service.key).count++;
                });

                if (state.service !== 'all' && !services.has(state.service)) state.service = 'all';

                const add = (key, label) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = label;
                    if (state.service === key) button.classList.add('active');
                    button.addEventListener('click', () => {
                        state.service = key;
                        renderFilters();
                        renderList();
                    });
                    filters.appendChild(button);
                };

                add('all', '✨ Todos (' + links.length + ')');
                services.forEach((svc, key) => add(key, `${svc.icon} ${svc.name} (${svc.count})`));
            }

            function renderList() {
                list.textContent = '';
                const q = state.query.toLowerCase().trim();
                const filtered = links.filter(item =>
                    (state.service === 'all' || item.service.key === state.service) &&
                    (!q || (item.url + ' ' + item.service.name).toLowerCase().includes(q))
                );

                if (!filtered.length) {
                    const empty = document.createElement('div');
                    empty.className = 'kr-panel-empty';
                    empty.textContent = links.length
                        ? 'No hay resultados para este filtro.'
                        : 'No se detectan enlaces en esta vista. Abre una ficha o usa el botón «i» en cualquier tarjeta.';
                    list.appendChild(empty);
                    return;
                }

                filtered.forEach((item, i) => {
                    const row = document.createElement('div');
                    row.className = 'kr-link-row';
                    row.title = item.url;

                    const icon = document.createElement('span');
                    icon.className = 'kr-link-icon';
                    icon.textContent = item.service.icon;

                    const main = document.createElement('div');
                    main.className = 'kr-link-main';

                    const name = document.createElement('div');
                    name.className = 'kr-link-name';
                    name.textContent = item.service.name + ' #' + (i + 1);

                    const host = document.createElement('div');
                    host.className = 'kr-link-host';
                    host.textContent = new URL(item.url).hostname.replace(/^www\./, '');

                    main.append(name, host);

                    const actions = document.createElement('div');
                    actions.className = 'kr-link-actions';

                    const copy = document.createElement('button');
                    copy.type = 'button';
                    copy.textContent = '📋';
                    copy.addEventListener('click', async ev => {
                        ev.stopPropagation();
                        const ok = await copyToClipboard(item.url);
                        Toast.show(ok ? 'Enlace copiado' : 'No se pudo copiar', ok ? 'success' : 'error', 1600);
                    });

                    const open = document.createElement('button');
                    open.type = 'button';
                    open.textContent = '↗';
                    open.addEventListener('click', ev => {
                        ev.stopPropagation();
                        openExternal(item.url);
                    });

                    actions.append(copy, open);
                    row.append(icon, main, actions);
                    row.addEventListener('click', ev => {
                        if (!ev.target.closest('button')) openExternal(item.url);
                    });
                    list.appendChild(row);
                });
            }

            function update() {
                const fresh = extractLinks();
                const before = links.map(x => x.url).join('\n');
                const after = fresh.map(x => x.url).join('\n');
                if (before === after && links.length) return;

                links.splice(0, links.length, ...fresh);
                count.textContent = String(links.length);
                badge.textContent = String(links.length);
                renderFilters();
                renderList();
            }

            refreshPanel = update;
            input.addEventListener('input', () => { state.query = input.value; renderList(); });
            copyAll.addEventListener('click', async () => {
                const ok = await copyToClipboard(links.map(x => x.url).join('\n'));
                Toast.show(ok ? links.length + ' enlace(s) copiados' : 'No se pudo copiar', ok ? 'success' : 'error');
            });
            openAll.addEventListener('click', () => links.forEach(item => openExternal(item.url)));
            refreshBtn.addEventListener('click', () => { update(); Toast.show('Panel actualizado', 'info', 1400); });
            closeBtn.addEventListener('click', () => root.classList.remove('open'));
            toggle.addEventListener('click', ev => {
                ev.stopPropagation();
                root.classList.toggle('open');
            });

            update();
        }

        /* ========================================================
           10. DIAGNÓSTICO, ESCANEO Y MANTENIMIENTO
        ======================================================== */
        const DIAG = {
            report() {
                const cards = Array.from(document.querySelectorAll(CFG.cardSelector))
                    .filter(c => !c.closest('.elementor-sticky__spacer'));
                const links = extractLinks();
                console.group('[Kirei Helper DIAG v' + CFG.version + ']');
                console.log('URL:', location.href);
                console.log('OLED activo:', darkEnabled);
                console.log('Tarjetas reales procesadas:', cards.length);
                console.table(cards.slice(0, 10).map(c => getCardInfo(c)));
                console.log('Enlaces directos extraídos:', links);
                console.groupEnd();
            }
        };

        function scanCards(root = document) {
            const scope = root && root.querySelectorAll ? root : document;
            if (scope.nodeType === 1 && scope.matches && scope.matches(CFG.cardSelector)) {
                setupCard(scope);
            }
            if (scope.querySelectorAll) {
                scope.querySelectorAll(CFG.cardSelector).forEach(setupCard);
            }
        }

        let maintenanceQueued = false;
        let observer = null;

        function scheduleMaintenance() {
            if (maintenanceQueued) return;
            maintenanceQueued = true;
            requestAnimationFrame(() => {
                maintenanceQueued = false;
                installStyles();
                if (document.documentElement) {
                    document.documentElement.classList.toggle('kr-oled-enabled', darkEnabled);
                }
                removeAntiAdblockOverlay();
                cleanPopups(document);
                cleanAds(document);
                enhanceSinglePostPage();
                scanCards(document);
                if (refreshPanel) refreshPanel();
                else createDownloadPanel();
            });
        }

        function attachObserver() {
            if (observer || !document.documentElement) return;
            observer = new MutationObserver(() => scheduleMaintenance());
            observer.observe(document.documentElement, {
                childList: true,
                subtree: true
            });
        }

        function onKeydown(ev) {
            const target = ev.target;
            if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) {
                return;
            }
            if (ev.altKey && ev.shiftKey && ev.key.toLowerCase() === 'd') {
                ev.preventDefault();
                DIAG.report();
                return;
            }
            if (!ev.altKey) return;
            const key = ev.key.toLowerCase();
            if (key === 'e') {
                const el = document.querySelector('.kr-panel');
                if (el) {
                    ev.preventDefault();
                    el.classList.toggle('open');
                }
            } else if (key === 'd') {
                ev.preventDefault();
                enableOLED(!darkEnabled);
            }
        }

        function start() {
            scheduleMaintenance();
            attachObserver();
            document.addEventListener('keydown', onKeydown);
            console.info(`[Kirei Helper] v${CFG.version} activo. Alt+E: panel | Alt+D: OLED | Alt+Shift+D: diagnóstico.`);
        }

        installStyles();
        if (document.documentElement) {
            document.documentElement.classList.toggle('kr-oled-enabled', darkEnabled);
        }
        attachObserver();
        document.addEventListener('DOMContentLoaded', start, { once: true });
        if (document.readyState !== 'loading') start();
    }

    if (IS_TERABOX) initTeraBox();
    else if (IS_KIREI) initKirei();
})();