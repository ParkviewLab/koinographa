// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Excalidraw's own element functions, loaded without a browser: the package
// is imported with stand-ins for the page it expects (a window, a document, a
// canvas that measures text by its length). Only `restoreElements` and
// `convertToExcalidrawElements` are used; nothing is drawn.
let loaded = null
export async function loadExcalidraw() {
  if (loaded) return loaded
  const ctx = { font: '', measureText: (t) => ({ width: String(t).length * 10, actualBoundingBoxAscent: 15, actualBoundingBoxDescent: 5 }) }
  const el = () => ({ getContext: () => ctx, style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} })
  globalThis.devicePixelRatio = 1
  globalThis.Element = class { replaceChildren() {} }
  globalThis.HTMLElement = globalThis.Element
  globalThis.window = globalThis
  globalThis.location = { origin: 'http://x', href: 'http://x/', hostname: 'x' }
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', platform: 'MacIntel' }, configurable: true })
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} })
  globalThis.addEventListener = () => {}
  globalThis.document = { createElement: el, createElementNS: () => ({ setAttribute() {}, style: {} }), createTextNode: () => ({}), fonts: { add() {}, check: () => true, load: async () => [], addEventListener() {} }, addEventListener() {}, documentElement: { style: {} }, querySelector: () => null }
  globalThis.FontFace = class {
    constructor() {
      this.status = 'loaded'
    }
    load() {
      return Promise.resolve(this)
    }
  }
  const X = await import('@excalidraw/excalidraw')
  loaded = { restoreElements: X.restoreElements, convertToExcalidrawElements: X.convertToExcalidrawElements }
  return loaded
}
