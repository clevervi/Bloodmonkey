// ==UserScript==
// @name         TioEroge Plus - Downloader Helper
// @namespace    http://tampermonkey.net/
// @version      4.0.0
// @description  Bypass CHP Adblock, auto-abrir acordeones, limpieza VIP y salto exacto a descargas
// @author       Tú
// @match        https://tioeroge.com/*
// @match        https://www.tioeroge.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=tioeroge.com
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const PREFIX = '[TioEroge Plus v4]';

    // =====================================================
    // 1. INYECCIÓN CSS TEMPRANA (ANTI-ADBLOCK Y LIMPIEZA)
    // =====================================================
    // Oculta el modal de CHP Adblock y anuncios antes de que se rendericen
    const injectCSS = () => {
        if (document.getElementById('teplus-custom-css')) return;
        const style = document.createElement('style');
        style.id = 'teplus-custom-css';
        style.textContent = `
            /* Bloqueo directo al plugin CHP Adblock Detector */
            #chp_ads_blocker-modal,
            div[class*="_"]:has(img[src*="chp-ads-block-detector"]),
            div[class*="_"]:has(a[href*="chpadblock.com"]),
            a[href*="chpadblock.com"] {
                display: none !important;
                visibility: hidden !important;
                opacity: 0 !important;
                pointer-events: none !important;
                z-index: -9999 !important;
            }

            /* Asegurar que el scroll nunca se bloquee */
            html, body {
                overflow-y: auto !important;
            }

            /* Ocultar contenedores de anuncios falsos/vacíos y barras VIP molestas */
            .vip-banner-container,
            .vip-banner,
            div[ad-id="googlead"],
            .ad-wrapper {
                display: none !important;
            }
        `;
        (document.head || document.documentElement).appendChild(style);
    };

    injectCSS();

    // =====================================================
    // 2. DESTRUCTOR ACTIVO DE CHP ADBLOCK Y SCRIPTS BASURA
    // =====================================================
    // Nota: Incluye "concidere" con C porque así está escrito en el HTML de la web
    const TITLE_PATTERN = /bloqueador\s+de\s+anuncios/i;
    const MESSAGE_PATTERN = /con[cs]idere\s+apoyarnos|quitar\s+su\s+bloqueador/i;

    function nukeAntiAdblock() {
        // 1. Detectar por la imagen o el link de "Powered By CHP Adblock"
        const chpElements = document.querySelectorAll(
            'img[src*="chp-ads-block-detector"], img[alt*="Code Help Pro"], a[href*="chpadblock.com"]'
        );

        chpElements.forEach(el => {
            let current = el;
            while (current && current.parentElement !== document.body && current.parentElement !== null) {
                current = current.parentElement;
            }
            if (current && current !== document.body && current !== document.documentElement) {
                current.remove();
                console.log(`${PREFIX} Modal CHP Adblock eliminado por firma de plugin.`);
            }
        });

        // 2. Respaldo por texto ("Bloqueador de Anuncios" / "Concidere apoyarnos")
        document.querySelectorAll('h4').forEach(title => {
            if (!TITLE_PATTERN.test(title.textContent || '')) return;

            let current = title;
            while (current && current.parentElement !== document.body && current.parentElement !== null) {
                current = current.parentElement;
            }

            if (current && current !== document.body) {
                const text = (current.innerText || '').replace(/\s+/g, ' ');
                if (TITLE_PATTERN.test(text) || MESSAGE_PATTERN.test(text)) {
                    current.remove();
                    console.log(`${PREFIX} Modal Anti-Adblock eliminado por texto.`);
                }
            }
        });

        // 3. Limpiar clases ofuscadas que el plugin le mete al <body>
        if (document.body) {
            [...document.body.classList].forEach(cls => {
                // El plugin inyecta clases tipo "rkwdjvufdrtztshuspyxu_vtfactrzsnzwuxcueuzncz"
                if (/^[a-z]{15,}_[a-z]{15,}$/i.test(cls)) {
                    document.body.classList.remove(cls);
                }
            });
        }
    }

    // =====================================================
    // 3. MEJORAS DE CALIDAD DE VIDA (QoL) EN LOS POSTS
    // =====================================================
    function enhancePageUX() {
        if (!document.body) return;

        // A. Eliminar las 2 barras superiores de spam "WEB PRIVADA / Unirse VIP"
        const topBars = document.querySelectorAll('body > div[style*="background-color: #111111"], body > div[style*="background-color: green"]');
        topBars.forEach(bar => {
            if (/WEB PRIVADA|navega sin anuncios con VIP/i.test(bar.textContent)) {
                bar.remove();
            }
        });

        // B. Abrir automáticamente todos los acordeones (<details class="ac">)
        // Así ves contraseñas, notas y links sin tener que hacer clic uno por uno
        document.querySelectorAll('details.ac:not([open])').forEach(acc => {
            acc.setAttribute('open', '');
        });

        // C. Forzar apertura en nueva pestaña para servidores de descarga
        const DOWNLOAD_HOSTS = [
            'mega.nz', 'mega.co.nz', 'mediafire.com', 'pixeldrain.com',
            'drive.google.com', 'workupload.com', 'gofile.io', '1fichier.com', 'terabox.com'
        ];

        document.querySelectorAll('a[href]:not([data-teplus-link])').forEach(link => {
            link.setAttribute('data-teplus-link', '1');
            try {
                const url = new URL(link.href, window.location.origin);
                const isDownloadBtn = link.matches('.download-buttons .btn, .dlBox .button, .btn-android, .btn-pc');
                const isHost = DOWNLOAD_HOSTS.some(h => url.hostname === h || url.hostname.endsWith('.' + h));

                if (isDownloadBtn || isHost) {
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                }
            } catch (e) {}
        });
    }

    // =====================================================
    // 4. BOTÓN FLOTANTE CON SELECTORES EXACTOS DEL SITIO
    // =====================================================
    function createDownloadButton() {
        if (!document.body) return;

        const existingBtn = document.getElementById('teplus-download-button');
        const isHomeOrArchive = document.body.classList.contains('home') ||
                                document.body.classList.contains('archive') ||
                                window.location.pathname.replace(/\/+$/, '') === '';

        // No mostrar en la portada ni en listados de categorías
        if (isHomeOrArchive) {
            if (existingBtn) existingBtn.remove();
            return;
        }

        if (existingBtn) return;

        const button = document.createElement('button');
        button.id = 'teplus-download-button';
        button.type = 'button';
        button.textContent = '⬇️ Ir a descargas';

        button.style.cssText = `
            position: fixed;
            right: 20px;
            bottom: 70px;
            z-index: 2147483640;
            padding: 12px 18px;
            border: 0;
            border-radius: 30px;
            background: #01cc01;
            color: #fff;
            font: bold 14px 'Roboto', sans-serif;
            cursor: pointer;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
            transition: transform 0.2s, background 0.2s;
        `;

        button.addEventListener('mouseenter', () => {
            button.style.background = '#01a001';
            button.style.transform = 'scale(1.06)';
        });

        button.addEventListener('mouseleave', () => {
            button.style.background = '#01cc01';
            button.style.transform = 'scale(1)';
        });

        button.addEventListener('click', () => {
            // Selectores reales extraídos del CSS de TioEroge
            const exactSelectors = [
                '.download-buttons',
                '.dlBox',
                '.android-button',
                '.pc-button',
                '.btn-android',
                '.btn-pc',
                '.hurrytimer-container'
            ];

            let target = null;
            for (const sel of exactSelectors) {
                target = document.querySelector(sel);
                if (target) break;
            }

            // Respaldo por títulos si el post usa un formato viejo
            if (!target) {
                const headings = [...document.querySelectorAll('.entry-content h1, .entry-content h2, .entry-content h3, .entry-content h4')];
                target = headings.find(el => /descargas?|download|enlaces|links/i.test(el.textContent));
            }

            if (target) {
                target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                target.style.transition = 'outline 0.2s';
                target.style.outline = '3px solid #01cc01';
                target.style.outlineOffset = '8px';
                setTimeout(() => { target.style.outline = 'none'; }, 2500);
            } else {
                window.scrollBy({ top: Math.round(window.innerHeight * 0.8), behavior: 'smooth' });
            }
        });

        document.body.appendChild(button);
    }

    // =====================================================
    // 5. ORQUESTADOR Y OBSERVADOR
    // =====================================================
    function runAll() {
        injectCSS();
        nukeAntiAdblock();
        enhancePageUX();
        createDownloadButton();
    }

    let scheduled = false;
    const observer = new MutationObserver(() => {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            runAll();
        });
    });

    observer.observe(document.documentElement, {
        childList: true,
        subtree: true
    });

    window.addEventListener('DOMContentLoaded', runAll);
    window.addEventListener('load', runAll);
})();