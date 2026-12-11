// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where a board is looked at, and how it is put back. A view is the zoom and
// the scene point at the centre of the canvas, so that it can be restored on a
// canvas of another size with what was being looked at still in the middle.
// Excalidraw holds a view as the zoom and the scroll (`scrollX`, `scrollY`),
// the scene's offset from the canvas's top left corner, in scene units: a
// scene point (x, y) is at ((x + scrollX) * zoom, (y + scrollY) * zoom) on the
// canvas. Pure functions.

import { boxesOf } from './placing.js'

// Excalidraw's own limits on zoom.
export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 30

const real = (s) => Boolean(s) && s.width > 0 && s.height > 0

// The view an app state shows: `{ zoom, x, y }`, or null while the canvas has
// no size (there is no centre to speak of).
export function viewOf(s) {
  if (!real(s) || !(s.zoom > 0)) return null
  return { zoom: s.zoom, x: s.width / (2 * s.zoom) - s.scrollX, y: s.height / (2 * s.zoom) - s.scrollY }
}

// The scroll and zoom that put the view's centre at the centre of a canvas of
// `size` (`{ width, height }`), at the view's zoom.
export function scrollFor(view, size) {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom))
  return { zoom, scrollX: size.width / (2 * zoom) - view.x, scrollY: size.height / (2 * zoom) - view.y }
}

// Whether two views are the same to the eye: within a hundredth of a pixel.
export function sameView(a, b) {
  if (!a || !b) return a === b
  return Math.abs(a.zoom - b.zoom) < 1e-6 && Math.abs(a.x - b.x) * a.zoom < 0.01 && Math.abs(a.y - b.y) * a.zoom < 0.01
}

// The box an element occupies, turned about its centre by its angle.
function turned(e, box) {
  if (!e.angle || box.length !== 1) return box
  const [b] = box
  const cx = b.x + b.width / 2
  const cy = b.y + b.height / 2
  const c = Math.cos(e.angle)
  const s = Math.sin(e.angle)
  const xs = []
  const ys = []
  for (const [px, py] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
    xs.push(cx + (px - cx) * c - (py - cy) * s)
    ys.push(cy + (px - cx) * s + (py - cy) * c)
  }
  return [{ x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }]
}

// Whether any shape not deleted lies, wholly or in part, in the scene
// rectangle that scroll, zoom and canvas size show.
export function showsAnything(elements, { scrollX, scrollY, zoom }, size) {
  const left = -scrollX
  const top = -scrollY
  const right = left + size.width / zoom
  const bottom = top + size.height / zoom
  for (const e of elements) {
    if (e.isDeleted) continue
    for (const b of turned(e, boxesOf(e))) if (b.x <= right && b.x + b.width >= left && b.y <= bottom && b.y + b.height >= top) return true
  }
  return false
}

// How a board is opened on a canvas of `size`: `{ scrollX, scrollY, zoom }`
// to restore the view as it was left, or null to fit the drawing (no view
// saved, no size to work from, or nothing of the drawing in the view).
export function restoreFor(view, size, elements) {
  if (!view || !real(size)) return null
  const scroll = scrollFor(view, size)
  return showsAnything(elements, scroll, size) ? scroll : null
}
