// ==UserScript==
// @name         Hola TypeScript
// @namespace    https://example.com/scriptdeck
// @version      1.0.0
// @description  Ejemplo de userscript escrito en TypeScript (se compila con el núcleo Blood).
// @match        https://example.com/*
// @grant        GM_addStyle
// @run-at       document-start
// ==/UserScript==

interface Saludo {
  texto: string
  veces?: number
}

enum Tema {
  Claro,
  Oscuro = 5,
  Auto,
}

const saludo: Saludo = { texto: 'Hola desde TypeScript', veces: 2 }

function mostrar<T extends Saludo>(datos: T): void {
  const repeticiones: number = datos.veces ?? 1
  for (let i = 0; i < repeticiones; i++) {
    console.log(datos.texto as string)
  }
}

const etiqueta = (nombre: string): string => `${saludo.texto}, ${nombre}!`

GM_addStyle(`
  #sd-hola-ts {
    position: fixed;
    right: 16px;
    bottom: 16px;
    padding: 8px 12px;
    border-radius: 8px;
    background: #111;
    color: #fff;
    font: 13px/1.2 system-ui, sans-serif;
    z-index: 2147483647;
  }
`)

document.addEventListener('DOMContentLoaded', () => {
  mostrar(saludo)
  const caja = document.createElement('div')
  caja.id = 'sd-hola-ts'
  caja.textContent = etiqueta('mundo') + ' · tema ' + Tema[Tema.Auto]
  document.body.appendChild(caja)
})
