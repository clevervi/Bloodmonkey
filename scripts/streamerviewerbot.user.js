// ==UserScript==
// @name         StreamerViewerBot Timer Bypass
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Salta la espera de 240s en las pruebas gratuitas de streamerviewerbot.com
// @match        *://*.streamerviewerbot.com/free-*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    // 1. Interceptar getAttribute para que trial.js lea 1 segundo en lugar de 240
    const origGetAttribute = Element.prototype.getAttribute;
    Element.prototype.getAttribute = function(name) {
        if (name === 'data-wait') {
            return '1';
        }
        return origGetAttribute.call(this, name);
    };

    // 2. Interceptar lecturas mediante element.dataset.wait
    const origDataset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'dataset');
    if (origDataset && origDataset.get) {
        Object.defineProperty(HTMLElement.prototype, 'dataset', {
            get: function() {
                const ds = origDataset.get.call(this);
                if (this.classList && this.classList.contains('svt-card') && ds.wait && Number(ds.wait) > 1) {
                    ds.wait = '1';
                }
                return ds;
            }
        });
    }

    // 3. Modificar el DOM apenas aparezca la tarjeta .svt-card y limpiar popups
    const observer = new MutationObserver(() => {
        const card = document.querySelector('.svt-card[data-wait]');
        if (card && card.getAttribute('data-wait') !== '1') {
            card.setAttribute('data-wait', '1');
        }

        // Eliminar el popup de ofertas y las notificaciones falsas
        const promoPopup = document.getElementById('duyurualert');
        if (promoPopup) promoPopup.remove();

        const fakeNotif = document.getElementById('bildirim');
        if (fakeNotif) fakeNotif.remove();
    });

    observer.observe(document.documentElement, {
        childList: true,
        subtree: true
    });
})();