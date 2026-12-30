// ==UserScript==
// @name         Fapello Ultimate Suite Pro (Lightbox + Mass Extractor + AdNuke)
// @namespace    http://tampermonkey.net/
// @version      2.0.0
// @description  Neutraliza popunders a nivel DOM/unsafeWindow, visor Lightbox HD integrado, filtros de galería, descargas directas GM_download y scraper concurrente.
// @author       AdaptativeAI
// @match        *://*.fapello.com/*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_addStyle
// @grant        GM_download
// @grant        GM_setClipboard
// ==/UserScript==

(function () {
    'use strict';

    const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    // =========================================================================
    // 1. INTERCEPCIÓN AGRESIVA DE POPUNDERS Y SCRIPTS DE TRACKING (document-start)
    // =========================================================================
    try {
        localStorage.setItem('wbar_disable', '1');
        localStorage.setItem('wbar_disable_date', String(Math.floor(Date.now() / 1000) + 9999999));
    } catch (_) {}

    const dummyChain = () => ({ bindTo: () => {}, config: () => {}, add: () => dummyChain() });

    const lockProperty = (obj, prop, val) => {
        try {
            Object.defineProperty(obj, prop, {
                get: () => val,
                set: () => {},
                configurable: false
            });
        } catch (_) {}
    };

    lockProperty(pageWindow, 'startKstInt', dummyChain);
    lockProperty(pageWindow, 'KstJsPp', { add: dummyChain, config: dummyChain, bindTo: dummyChain });
    lockProperty(pageWindow, 'kstSettings', {});
    lockProperty(pageWindow, 'trk', () => {});

    // Bloquear la ejecución de los scripts maliciosos en cuanto entren al DOM
    const blockedScripts = ['KstJsPp', 'kstst.js', 'license.11.js', 'gpsecureads', 'rmzsglng'];
    const scriptObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
            for (const node of m.addedNodes) {
                if (node.tagName === 'SCRIPT') {
                    const src = node.src || '';
                    const text = node.textContent || '';
                    if (
                        blockedScripts.some(s => src.includes(s)) ||
                        text.includes('startKstInt') ||
                        text.includes('KstJsPp.add')
                    ) {
                        node.type = 'javascript/blocked';
                        node.remove();
                    }
                }
            }
        }
    });
    scriptObserver.observe(document.documentElement, { childList: true, subtree: true });

    // =========================================================================
    // 2. ESTILOS CSS (LIMPIEZA + INTERFAZ TÁCTICA + LIGHTBOX)
    // =========================================================================
    const customCSS = `
        /* Eliminación total de publicidad y banners */
        .wbar,
        iframe#a175fd35, iframe#a238dccd, iframe#aefbc8e2, iframe#abc2619f,
        .barbie_desktop, .barbie_mobile,
        iframe[src*="Universal"], iframe[src*="MobileSlider"], iframe[src*="gpsecureads"],
        a[href*="/a/menu-"], a[href*="undress.cc"], a[href*="undress.app"],
        a[href*="hashcounts.com"], a[href*="sloppy67.com"], a[href*="camsoda.com"],
        a[href*="playbox.com"], a[href*="theporndude.com"] {
            display: none !important;
        }
        #wrapper, header { margin-top: 0px !important; }

        /* Barra de filtros sobre la galería */
        #tm-filter-bar {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            align-items: center;
            justify-content: space-between;
            background: #111827;
            border: 1px solid #374151;
            padding: 10px 14px;
            border-radius: 8px;
            margin-bottom: 14px;
            color: #f3f4f6;
            font-size: 13px;
        }
        .tm-filter-group { display: flex; gap: 6px; align-items: center; }
        .tm-filter-btn {
            background: #1f2937;
            color: #d1d5db;
            border: 1px solid #4b5563;
            padding: 5px 12px;
            border-radius: 6px;
            font-weight: 600;
            cursor: pointer;
            transition: all 0.15s;
        }
        .tm-filter-btn.active, .tm-filter-btn:hover {
            background: #be185d;
            color: #fff;
            border-color: #ec4899;
        }

        /* Tarjetas de galería mejoradas */
        #content > div.tm-hidden-card { display: none !important; }
        .tm-card-overlay-bar {
            position: absolute;
            top: 6px;
            right: 6px;
            z-index: 35;
            display: flex;
            gap: 5px;
        }
        .tm-action-chip {
            background: rgba(17, 24, 39, 0.88);
            color: #fff !important;
            font-size: 11px;
            font-weight: 700;
            padding: 4px 8px;
            border-radius: 5px;
            border: 1px solid rgba(255,255,255,0.2);
            cursor: pointer;
            text-decoration: none !important;
            transition: transform 0.12s, background 0.15s;
            backdrop-filter: blur(4px);
        }
        .tm-action-chip:hover {
            background: #be185d;
            transform: translateY(-1px);
        }
        .tm-badge-pill {
            position: absolute;
            bottom: 6px;
            left: 6px;
            z-index: 35;
            padding: 2px 7px;
            border-radius: 4px;
            font-size: 10px;
            font-weight: 800;
            color: #fff;
            letter-spacing: 0.4px;
            pointer-events: none;
        }
        .tm-pill-video { background: #dc2626; box-shadow: 0 2px 6px rgba(220,38,38,0.5); }
        .tm-pill-image { background: #2563eb; }
        .tm-pill-index {
            position: absolute;
            top: 6px;
            left: 6px;
            z-index: 35;
            background: rgba(0,0,0,0.65);
            color: #e5e7eb;
            padding: 2px 6px;
            border-radius: 4px;
            font-size: 10px;
            font-weight: 600;
            pointer-events: none;
        }

        /* Panel HUD flotante colapsable */
        #tm-hud {
            position: fixed;
            bottom: 18px;
            right: 18px;
            z-index: 99990;
            background: rgba(17, 24, 39, 0.96);
            color: #f9fafb;
            border: 1px solid #374151;
            border-radius: 10px;
            box-shadow: 0 12px 30px rgba(0,0,0,0.6);
            width: 250px;
            font-family: system-ui, -apple-system, sans-serif;
            overflow: hidden;
            backdrop-filter: blur(8px);
        }
        #tm-hud-header {
            background: #1f2937;
            padding: 9px 12px;
            font-size: 12px;
            font-weight: 700;
            color: #f472b6;
            display: flex;
            justify-content: space-between;
            align-items: center;
            cursor: pointer;
            user-select: none;
            border-bottom: 1px solid #374151;
        }
        #tm-hud-body {
            padding: 10px 12px;
            display: flex;
            flex-direction: column;
            gap: 7px;
        }
        #tm-hud.collapsed #tm-hud-body { display: none; }
        .tm-hud-btn {
            background: #1f2937;
            color: #f3f4f6;
            border: 1px solid #4b5563;
            padding: 6px 10px;
            border-radius: 6px;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            text-align: left;
            display: flex;
            justify-content: space-between;
            align-items: center;
            transition: all 0.15s;
        }
        .tm-hud-btn:hover:not(:disabled) {
            background: #be185d;
            border-color: #ec4899;
        }
        .tm-hud-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .tm-progress-wrap {
            width: 100%;
            height: 6px;
            background: #374151;
            border-radius: 999px;
            overflow: hidden;
            display: none;
        }
        .tm-progress-bar {
            height: 100%;
            width: 0%;
            background: linear-gradient(90deg, #ec4899, #8b5cf6);
            transition: width 0.2s;
        }

        /* Lightbox Modal Integrado */
        #tm-lightbox {
            position: fixed;
            inset: 0;
            z-index: 100000;
            background: rgba(5, 7, 15, 0.94);
            display: none;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            backdrop-filter: blur(6px);
        }
        #tm-lightbox.open { display: flex; }
        #tm-lb-topbar {
            position: absolute;
            top: 14px;
            left: 20px;
            right: 20px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            color: #fff;
            z-index: 10;
        }
        #tm-lb-media-wrap {
            max-width: 92vw;
            max-height: 82vh;
            display: flex;
            align-items: center;
            justify-content: center;
        }
        #tm-lb-media-wrap img, #tm-lb-media-wrap video {
            max-width: 92vw;
            max-height: 82vh;
            border-radius: 6px;
            box-shadow: 0 10px 40px rgba(0,0,0,0.8);
            object-fit: contain;
        }
        .tm-lb-nav {
            position: absolute;
            top: 50%;
            transform: translateY(-50%);
            background: rgba(31, 41, 55, 0.8);
            color: #fff;
            border: 1px solid #4b5563;
            width: 44px;
            height: 44px;
            border-radius: 50%;
            font-size: 18px;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            transition: background 0.15s;
        }
        .tm-lb-nav:hover { background: #be185d; }
        #tm-lb-prev { left: 20px; }
        #tm-lb-next { right: 20px; }
    `;

    const injectStyles = () => {
        if (typeof GM_addStyle !== 'undefined') {
            GM_addStyle(customCSS);
        } else {
            const st = document.createElement('style');
            st.textContent = customCSS;
            (document.head || document.documentElement).appendChild(st);
        }
    };
    injectStyles();

    // =========================================================================
    // 3. ESTADO GLOBAL Y RESOLUCIÓN DE ARCHIVOS
    // =========================================================================
    const state = {
        items: [],          // [{ index, idNum, isVideo, directUrl, thumbUrl, postUrl, filename, element }]
        seenUrls: new Set(),
        currentFilter: 'all',
        lightboxIndex: -1,
        isScraping: false,
        abortScrape: false,
        InterceptLightsWithClick: true
    };

    function parseMediaInfo(thumbSrc, isVideo, postHref) {
        if (!thumbSrc) return null;
        try {
            const urlObj = new URL(thumbSrc, window.location.origin);
            let cleanPath = urlObj.pathname.replace('_300px.jpg', '.jpg');

            // Reconstruir ruta CDN incluso desde un archivo HTML guardado localmente
            const fileMatch = cleanPath.match(/([a-z0-9-_]+)_(\d+)\.jpg$/i);
            let model = 'model';
            let idNum = '0';

            if (fileMatch) {
                model = fileMatch[1];
                idNum = fileMatch[2];
                if (!cleanPath.includes('/content/')) {
                    const bucket = Math.ceil((parseInt(idNum, 10) + 1) / 1000) * 1000;
                    cleanPath = `/content/${model[0]}/${model[1]}/${model}/${bucket}/${model}_${idNum}.jpg`;
                }
            }

            const ext = isVideo ? 'mp4' : 'jpg';
            const filename = `${model}_${idNum}.${ext}`;
            const directUrl = isVideo
                ? `https://cdn.fapello.com${cleanPath.replace(/\.jpg$/i, '.mp4')}`
                : `https://fapello.com${cleanPath}`;

            return { idNum, isVideo, directUrl, filename, postUrl: postHref };
        } catch (_) {
            return null;
        }
    }

    function triggerDownload(url, filename, chipEl) {
        const originalText = chipEl ? chipEl.textContent : '';
        if (chipEl) chipEl.textContent = '⏳';

        if (typeof GM_download !== 'undefined') {
            GM_download({
                url: url,
                name: filename || url.split('/').pop(),
                saveAs: false,
                onload: () => { if (chipEl) chipEl.textContent = '✅'; setTimeout(() => { if (chipEl) chipEl.textContent = originalText; }, 1500); },
                onerror: () => {
                    window.open(url, '_blank');
                    if (chipEl) chipEl.textContent = originalText;
                }
            });
        } else {
            window.open(url, '_blank');
            if (chipEl) chipEl.textContent = originalText;
        }
    }

    // =========================================================================
    // 4. PROCESAMIENTO DE LA GALERÍA Y FILTROS
    // =========================================================================
    function processGalleryCards() {
        const cards = document.querySelectorAll('#content > div');
        if (!cards.length) return;

        cards.forEach((card) => {
            if (card.dataset.tmReady) return;
            card.dataset.tmReady = '1';

            const linkEl = card.querySelector('a');
            const imgEl = card.querySelector('img');
            const innerBox = card.querySelector('.uk-transition-toggle') || card;
            if (!linkEl || !imgEl) return;

            const isVideo = !!card.querySelector('img[src*="icon-play.svg"]');
            const info = parseMediaInfo(imgEl.getAttribute('src'), isVideo, linkEl.href);
            if (!info) return;

            const itemIndex = state.items.length;
            const itemObj = {
                index: itemIndex,
                ...info,
                thumbUrl: imgEl.src,
                element: card
            };

            state.items.push(itemObj);
            state.seenUrls.add(info.directUrl);

            card.dataset.mediaType = isVideo ? 'video' : 'image';
            card.dataset.itemIndex = String(itemIndex);

            // Aplicar filtro activo si corresponde
            if (
                (state.currentFilter === 'video' && !isVideo) ||
                (state.currentFilter === 'image' && isVideo)
            ) {
                card.classList.add('tm-hidden-card');
            }

            // Pill de número de post (#1067)
            if (info.idNum !== '0') {
                const idxPill = document.createElement('span');
                idxPill.className = 'tm-pill-index';
                idxPill.textContent = `#${info.idNum}`;
                innerBox.appendChild(idxPill);
            }

            // Pill de tipo (MP4 / JPG)
            const typePill = document.createElement('span');
            typePill.className = `tm-badge-pill ${isVideo ? 'tm-pill-video' : 'tm-pill-image'}`;
            typePill.textContent = isVideo ? '▶ MP4' : 'JPG';
            innerBox.appendChild(typePill);

            // Barra de acciones rápidas en la esquina superior derecha
            const actionBar = document.createElement('div');
            actionBar.className = 'tm-card-overlay-bar';

            // Botón de vista rápida en Lightbox
            const viewBtn = document.createElement('button');
            viewBtn.className = 'tm-action-chip';
            viewBtn.textContent = '👁️';
            viewBtn.title = 'Abrir en visor rápido (Sin recargar)';
            viewBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                openLightbox(itemIndex);
            });

            // Botón de descarga directa
            const dlBtn = document.createElement('button');
            dlBtn.className = 'tm-action-chip';
            dlBtn.textContent = '⬇ HD';
            dlBtn.title = `Descargar ${info.filename}`;
            dlBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                triggerDownload(info.directUrl, info.filename, dlBtn);
            });

            actionBar.appendChild(viewBtn);
            actionBar.appendChild(dlBtn);
            innerBox.appendChild(actionBar);

            // Interceptar clic normal en la tarjeta para abrir el Lightbox directamente
            linkEl.addEventListener('click', (e) => {
                if (state.InterceptLightsWithClick && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault();
                    openLightbox(itemIndex);
                }
            });
        });

        updateStatsUI();
    }

    function injectFilterBar() {
        const gallery = document.getElementById('content');
        if (!gallery || document.getElementById('tm-filter-bar')) return;

        const bar = document.createElement('div');
        bar.id = 'tm-filter-bar';
        bar.innerHTML = `
            <div class="tm-filter-group">
                <span style="font-weight:700; color:#f472b6; margin-right:4px;">Filtro:</span>
                <button class="tm-filter-btn active" data-filter="all">Todos (<span id="tm-cnt-all">0</span>)</button>
                <button class="tm-filter-btn" data-filter="video">🎬 Videos MP4 (<span id="tm-cnt-vid">0</span>)</button>
                <button class="tm-filter-btn" data-filter="image">🖼️ Fotos HD (<span id="tm-cnt-img">0</span>)</button>
            </div>
            <div class="tm-filter-group">
                <label style="cursor:pointer; display:flex; align-items:center; gap:5px; font-size:12px;">
                    <input type="checkbox" id="tm-toggle-lightbox" checked>
                    Abrir clics en visor Lightbox
                </label>
            </div>
        `;

        gallery.parentElement.insertBefore(bar, gallery);

        bar.querySelectorAll('.tm-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                bar.querySelectorAll('.tm-filter-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                applyGalleryFilter(btn.dataset.filter);
            });
        });

        bar.querySelector('#tm-toggle-lightbox').addEventListener('change', (e) => {
            state.InterceptLightsWithClick = e.target.checked;
        });
    }

    function applyGalleryFilter(filter) {
        state.currentFilter = filter;
        state.items.forEach(item => {
            const show =
                filter === 'all' ||
                (filter === 'video' && item.isVideo) ||
                (filter === 'image' && !item.isVideo);
            item.element.classList.toggle('tm-hidden-card', !show);
        });
    }

    function updateStatsUI() {
        const total = state.items.length;
        const vids = state.items.filter(i => i.isVideo).length;
        const imgs = total - vids;

        const setTxt = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = String(val);
        };
        setTxt('tm-cnt-all', total);
        setTxt('tm-cnt-vid', vids);
        setTxt('tm-cnt-img', imgs);
        setTxt('tm-hud-counter', `${total} (${vids} MP4)`);
    }

    // =========================================================================
    // 5. VISOR LIGHTBOX MODAL INTEGRADO (SOPORTE DE TECLADO Y DESCARGA)
    // =========================================================================
    function buildLightbox() {
        if (document.getElementById('tm-lightbox')) return;

        const lb = document.createElement('div');
        lb.id = 'tm-lightbox';
        lb.innerHTML = `
            <div id="tm-lb-topbar">
                <div style="display:flex; gap:12px; align-items:center;">
                    <span id="tm-lb-title" style="font-weight:700; font-size:15px;"></span>
                    <a id="tm-lb-postlink" href="#" target="_blank" class="tm-action-chip">🔗 Ir al Post</a>
                    <button id="tm-lb-dl" class="tm-action-chip" style="background:#10b981;">⬇ Descargar Archivo</button>
                </div>
                <button id="tm-lb-close" class="tm-action-chip" style="font-size:14px; padding:6px 12px;">✕ Cerrar (ESC)</button>
            </div>
            <button id="tm-lb-prev" class="tm-lb-nav" title="Anterior (Flecha Izq / A)">❮</button>
            <div id="tm-lb-media-wrap"></div>
            <button id="tm-lb-next" class="tm-lb-nav" title="Siguiente (Flecha Der / D)">❯</button>
        `;

        document.body.appendChild(lb);

        lb.querySelector('#tm-lb-close').addEventListener('click', closeLightbox);
        lb.querySelector('#tm-lb-prev').addEventListener('click', () => stepLightbox(-1));
        lb.querySelector('#tm-lb-next').addEventListener('click', () => stepLightbox(1));
        lb.addEventListener('click', (e) => {
            if (e.target === lb || e.target.id === 'tm-lb-media-wrap') closeLightbox();
        });

        document.addEventListener('keydown', (e) => {
            if (!lb.classList.contains('open')) return;
            if (e.key === 'Escape') closeLightbox();
            if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') stepLightbox(-1);
            if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') stepLightbox(1);
        });
    }

    function openLightbox(index) {
        buildLightbox();
        const item = state.items[index];
        if (!item) return;

        state.lightboxIndex = index;
        const lb = document.getElementById('tm-lightbox');
        const wrap = document.getElementById('tm-lb-media-wrap');
        const title = document.getElementById('tm-lb-title');
        const postLink = document.getElementById('tm-lb-postlink');
        const dlBtn = document.getElementById('tm-lb-dl');

        wrap.innerHTML = '';
        title.textContent = `${item.filename} (${index + 1} / ${state.items.length})`;
        postLink.href = item.postUrl;
        dlBtn.onclick = () => triggerDownload(item.directUrl, item.filename, dlBtn);

        if (item.isVideo) {
            const video = document.createElement('video');
            video.src = item.directUrl;
            video.poster = item.directUrl.replace('cdn.fapello.com', 'fapello.com').replace(/\.mp4$/i, '.jpg');
            video.controls = true;
            video.autoplay = true;
            video.loop = true;
            wrap.appendChild(video);
        } else {
            const img = document.createElement('img');
            img.src = item.directUrl;
            wrap.appendChild(img);
        }

        lb.classList.add('open');
    }

    function closeLightbox() {
        const lb = document.getElementById('tm-lightbox');
        if (!lb) return;
        const wrap = document.getElementById('tm-lb-media-wrap');
        if (wrap) wrap.innerHTML = ''; // Detener reproducción de video
        lb.classList.remove('open');
    }

    function stepLightbox(direction) {
        // Respetar el filtro activo al navegar con las flechas
        const visibleItems = state.items.filter(i => !i.element.classList.contains('tm-hidden-card'));
        if (!visibleItems.length) return;

        const currentPos = visibleItems.findIndex(i => i.index === state.lightboxIndex);
        const nextPos = (currentPos + direction + visibleItems.length) % visibleItems.length;
        openLightbox(visibleItems[nextPos].index);
    }

    // =========================================================================
    // 6. MEJORAS EN PÁGINA INDIVIDUAL (BOTONES HD + TECLAS A/D + DESCARGA D)
    // =========================================================================
    function enhanceSinglePost() {
        const videoSource = document.querySelector('video source[src*=".mp4"]');
        const videoEl = document.querySelector('video');
        const postImg = document.querySelector('.main_content .bg-white img[src*="/content/"]');
        const mediaUrl = videoSource ? videoSource.src : (postImg ? postImg.src : null);

        if (!mediaUrl) return;

        if (videoEl) {
            videoEl.loop = true;
            videoEl.volume = 0.7;
        }

        const filename = mediaUrl.split('/').pop();
        const navLinks = Array.from(document.querySelectorAll('a')).filter(
            a => a.textContent.trim() === 'Previous' || a.textContent.trim() === 'Next'
        );

        const navContainer = navLinks.length > 0 ? navLinks[0].parentElement : videoEl?.parentElement;
        if (navContainer && !document.getElementById('tm-single-dl')) {
            const dlBtn = document.createElement('button');
            dlBtn.id = 'tm-single-dl';
            dlBtn.className = 'bg-green-400 flex font-bold hover:bg-green-500 inline-block items-center lg:block max-h-10 mr-4 px-4 py-2 rounded shado text-white uk-width-1-2';
            dlBtn.style.cssText = 'text-align:center; display:block; background:#10b981 !important; cursor:pointer;';
            dlBtn.textContent = `⬇ Descargar (${filename})`;
            dlBtn.addEventListener('click', () => triggerDownload(mediaUrl, filename, dlBtn));
            navContainer.appendChild(dlBtn);
        }
    }

    // =========================================================================
    // 7. SCRAPER CONCURRENTE DE PÁGINAS AJAX Y EXPORTADOR (.TXT / ARIA2C)
    // =========================================================================
    async function scrapeAllPagesConcurrent(btn, progressWrap, progressBar) {
        if (state.isScraping) {
            state.abortScrape = true;
            return;
        }

        const showmore = document.getElementById('showmore');
        if (!showmore) {
            btn.innerHTML = '<span>✅ Galería completa</span>';
            return;
        }

        const pathParts = window.location.pathname.split('/').filter(Boolean);
        const modelSlug = pathParts[0];
        if (!modelSlug) return;

        const startPage = parseInt(showmore.getAttribute('data-page') || '1', 10) + 1;
        const maxPage = parseInt(showmore.getAttribute('data-max') || '1', 10);

        if (startPage > maxPage) {
            btn.innerHTML = '<span>✅ 100% Cargado</span>';
            return;
        }

        state.isScraping = true;
        state.abortScrape = false;
        progressWrap.style.display = 'block';

        const pagesToFetch = [];
        for (let p = startPage; p <= maxPage; p++) pagesToFetch.push(p);

        const totalToFetch = pagesToFetch.length;
        let completed = 0;
        const concurrency = 3; // 3 peticiones simultáneas para velocidad sin bloqueo
        const contentDiv = document.getElementById('content');

        for (let i = 0; i < pagesToFetch.length; i += concurrency) {
            if (state.abortScrape) break;

            const batch = pagesToFetch.slice(i, i + concurrency);
            btn.innerHTML = `<span>🛑 Detener (${completed}/${totalToFetch})</span>`;

            const results = await Promise.all(
                batch.map(page =>
                    fetch(`/ajax/model/${modelSlug}/page-${page}/`)
                        .then(r => (r.ok ? r.text() : ''))
                        .catch(() => '')
                )
            );

            results.forEach((html, idx) => {
                if (html && contentDiv) {
                    contentDiv.insertAdjacentHTML('beforeend', html);
                    showmore.setAttribute('data-page', String(batch[idx]));
                }
            });

            completed += batch.length;
            progressBar.style.width = `${Math.round((completed / totalToFetch) * 100)}%`;
            processGalleryCards();

            await new Promise(r => setTimeout(r, 200));
        }

        state.isScraping = false;
        if (!state.abortScrape) {
            showmore.remove();
            document.getElementById('next_page')?.remove();
            btn.innerHTML = '<span>✅ ¡Todas las páginas listas!</span>';
        } else {
            btn.innerHTML = '<span>▶️ Reanudar carga masiva</span>';
        }
    }

    function exportLinks(mode, btn) {
        const list = mode === 'video'
            ? state.items.filter(i => i.isVideo)
            : state.items;

        if (!list.length) return;

        let output = '';
        if (mode === 'aria2') {
            output = list.map(i => `${i.directUrl}\n  out=${i.filename}`).join('\n');
        } else {
            output = list.map(i => i.directUrl).join('\n');
        }

        if (mode === 'txt' || mode === 'aria2') {
            const blob = new Blob([output], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            const slug = window.location.pathname.split('/').filter(Boolean)[0] || 'fapello';
            a.href = url;
            a.download = `${slug}_${mode}_${list.length}_links.txt`;
            a.click();
            URL.revokeObjectURL(url);
        } else {
            if (typeof GM_setClipboard !== 'undefined') {
                GM_setClipboard(output);
            } else {
                navigator.clipboard.writeText(output);
            }
        }

        const prev = btn.innerHTML;
        btn.innerHTML = `<span>✅ ¡${list.length} exportados!</span>`;
        setTimeout(() => { btn.innerHTML = prev; }, 1800);
    }

    // =========================================================================
    // 8. PANEL DE CONTROL FLOTANTE (HUD)
    // =========================================================================
    function createHUD() {
        const gallery = document.getElementById('content');
        const singleVideo = document.querySelector('video source[src*=".mp4"]');
        if (!gallery && !singleVideo) return;

        const hud = document.createElement('div');
        hud.id = 'tm-hud';
        hud.innerHTML = `
            <div id="tm-hud-header" title="Clic para minimizar/expandir">
                <span>⚡ Fapello Suite v2</span>
                <span id="tm-hud-counter" style="color:#9ca3af; font-size:11px;"></span>
            </div>
            <div id="tm-hud-body"></div>
        `;

        const header = hud.querySelector('#tm-hud-header');
        const body = hud.querySelector('#tm-hud-body');
        header.addEventListener('click', () => hud.classList.toggle('collapsed'));

        if (gallery) {
            const progWrap = document.createElement('div');
            progWrap.className = 'tm-progress-wrap';
            const progBar = document.createElement('div');
            progBar.className = 'tm-progress-bar';
            progWrap.appendChild(progBar);

            const scrapeBtn = document.createElement('button');
            scrapeBtn.className = 'tm-hud-btn';
            scrapeBtn.innerHTML = '<span>🚀 Cargar todas las págs</span><span>⚡</span>';
            scrapeBtn.addEventListener('click', () => scrapeAllPagesConcurrent(scrapeBtn, progWrap, progBar));

            const copyAllBtn = document.createElement('button');
            copyAllBtn.className = 'tm-hud-btn';
            copyAllBtn.innerHTML = '<span>📋 Copiar todos (HD)</span><span>🔗</span>';
            copyAllBtn.addEventListener('click', () => exportLinks('all', copyAllBtn));

            const copyVidBtn = document.createElement('button');
            copyVidBtn.className = 'tm-hud-btn';
            copyVidBtn.innerHTML = '<span>🎬 Copiar solo MP4</span><span>🎥</span>';
            copyVidBtn.addEventListener('click', () => exportLinks('video', copyVidBtn));

            const dlTxtBtn = document.createElement('button');
            dlTxtBtn.className = 'tm-hud-btn';
            dlTxtBtn.innerHTML = '<span>💾 Exportar lista .TXT</span><span>📄</span>';
            dlTxtBtn.addEventListener('click', () => exportLinks('txt', dlTxtBtn));

            const dlAriaBtn = document.createElement('button');
            dlAriaBtn.className = 'tm-hud-btn';
            dlAriaBtn.innerHTML = '<span>⚙️ Exportar para Aria2c</span><span>🚀</span>';
            dlAriaBtn.title = 'Genera archivo de entrada compatible con aria2c -i';
            dlAriaBtn.addEventListener('click', () => exportLinks('aria2', dlAriaBtn));

            body.append(scrapeBtn, progWrap, copyAllBtn, copyVidBtn, dlTxtBtn, dlAriaBtn);
        }

        if (singleVideo) {
            const copySingleBtn = document.createElement('button');
            copySingleBtn.className = 'tm-hud-btn';
            copySingleBtn.innerHTML = '<span>📋 Copiar URL MP4</span><span>🎥</span>';
            copySingleBtn.addEventListener('click', () => {
                navigator.clipboard.writeText(singleVideo.src);
                copySingleBtn.innerHTML = '<span>✅ ¡Copiado!</span>';
                setTimeout(() => { copySingleBtn.innerHTML = '<span>📋 Copiar URL MP4</span><span>🎥</span>'; }, 1500);
            });
            body.appendChild(copySingleBtn);
        }

        document.body.appendChild(hud);
        updateStatsUI();
    }

    // =========================================================================
    // 9. INICIALIZACIÓN
    // =========================================================================
    function init() {
        injectFilterBar();
        processGalleryCards();
        enhanceSinglePost();
        createHUD();

        const gallery = document.getElementById('content');
        if (gallery) {
            const obs = new MutationObserver(() => processGalleryCards());
            obs.observe(gallery, { childList: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();