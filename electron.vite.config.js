// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { relative, resolve, sep } from 'node:path'
import { cpSync } from 'node:fs'
import { defineConfig } from 'electron-vite'
import { FONTS_DIR, LEFT_OUT } from './scripts/fonts.mjs'

// Every process is bundled with its dependencies (only Electron and Node's
// built-ins stay external), so the package needs no node_modules at run time.
// Excalidraw's fonts are copied beside the page, so the board loads them from
// the app and not from a network; the families LEFT_OUT (Liberation Sans, whose
// licence is not compatible with the GPL) are not copied, for the reason given
// in scripts/fonts.mjs, which also records each shipped family's licence.
//
// The three plugins below are garnet-scoping's (at 44879d2), from which the
// board was taken.
const excalidrawFonts = {
  name: 'excalidraw-fonts',
  writeBundle(options) {
    const from = resolve(FONTS_DIR)
    const shipped = (src) => !relative(from, src).split(sep).some((part) => LEFT_OUT.includes(part))
    cpSync(from, resolve(options.dir, 'fonts'), { recursive: true, filter: shipped })
  },
}

// The board keeps its full layout (tools, style panel and zoom in place) at
// any size. Excalidraw switches to a compact phone layout when its area is
// narrower than about 730 px. Its breakpoint test is replaced by one that
// never reports a phone; the build fails if the test is not found, so that an
// Excalidraw update cannot silently bring the compact layout back.
const boardFullLayout = {
  name: 'board-full-layout',
  transform(code, id) {
    if (!id.includes('@excalidraw/excalidraw/dist/') || !code.includes('isMobileBreakpoint')) return null
    const marker = /(["']isMobileBreakpoint["'],\s*)/g
    const count = (code.match(marker) ?? []).length
    if (count !== 1) this.error(`board-full-layout: expected one isMobileBreakpoint definition in ${id}, found ${count}`)
    // The helper that defines the field takes three arguments; the original
    // function becomes an ignored fourth.
    return { code: code.replace(marker, '$1() => false, '), map: null }
  },
}

// Images keep their own colours. In its dark theme Excalidraw draws images
// through an inverting filter, to cancel the inversion of its whole canvas;
// the board turns that canvas inversion off (its own colours, in style.css),
// so the image filter is turned off too. The build fails if the filter is not
// found, so that an Excalidraw update cannot silently invert images again.
const IMAGE_INVERT = 'invert(100%) hue-rotate(180deg) saturate(1.25)'
let imageFilterFound = false
const boardImageColours = {
  name: 'board-image-colours',
  transform(code, id) {
    if (!id.includes('@excalidraw/excalidraw/dist/') || !code.includes(IMAGE_INVERT)) return null
    imageFilterFound = true
    return { code: code.split(IMAGE_INVERT).join('none'), map: null }
  },
  buildEnd() {
    if (!imageFilterFound) this.error(`board-image-colours: Excalidraw's image filter (${IMAGE_INVERT}) was not found`)
  },
}

export default defineConfig({
  main: { build: { externalizeDeps: false } },
  // Two pages: a board's, one per tab, and a window's tab bar, each with its
  // own preload.
  preload: { build: { externalizeDeps: false, rollupOptions: { input: { index: resolve('src/preload/index.js'), tabbar: resolve('src/preload/tabbar.js') } } } },
  renderer: {
    plugins: [excalidrawFonts, boardFullLayout, boardImageColours],
    build: {
      rollupOptions: {
        input: { index: resolve('src/renderer/index.html'), tabbar: resolve('src/renderer/tabbar.html') },
      },
    },
  },
})
