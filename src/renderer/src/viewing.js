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

// The point an element is turned about, as Excalidraw turns it: the centre of
// its box, or for a line, an arrow or a stroke, the centre of its points'
// bounds, which reach left of or above `x`, `y` when it was drawn leftwards or
// upwards.
function centreOf(e) {
  if (!Array.isArray(e.points) || !e.points.length) return { x: e.x + e.width / 2, y: e.y + e.height / 2 }
  const xs = e.points.map((p) => p[0])
  const ys = e.points.map((p) => p[1])
  return { x: e.x + (Math.min(...xs) + Math.max(...xs)) / 2, y: e.y + (Math.min(...ys) + Math.max(...ys)) / 2 }
}

// The boxes an element occupies, each turned about the element's centre by
// its angle (a bounding box of the turned corners).
function turned(e, boxes) {
  if (!e.angle) return boxes
  const { x: cx, y: cy } = centreOf(e)
  const c = Math.cos(e.angle)
  const s = Math.sin(e.angle)
  return boxes.map((b) => {
    const xs = []
    const ys = []
    for (const [px, py] of [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]) {
      xs.push(cx + (px - cx) * c - (py - cy) * s)
      ys.push(cy + (px - cx) * s + (py - cy) * c)
    }
    const x = Math.min(...xs)
    const y = Math.min(...ys)
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
  })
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

// ---- what the page does with each state of the canvas ----

const near = (st, p) => Math.abs(st.zoom - p.zoom) < 1e-6 && Math.abs(st.scrollX - p.scrollX) < 0.01 / p.zoom && Math.abs(st.scrollY - p.scrollY) < 0.01 / p.zoom
const placeOf = (p) => ({ scrollX: p.scrollX, scrollY: p.scrollY, zoom: p.zoom })

// A new tracker for a board opened with `saved` (a view or null). `pending`
// is the saved view still to be put in place; `anchor` the view put in place,
// whose centre is kept at the centre of the canvas through resizes until the
// person first pans or zooms (a window made full screen or maximised after
// the view was restored grows the canvas, and Excalidraw keeps the scroll, so
// the centre would drift); `expected` is what the canvas then shows; `last`
// the view last seen, which later ones are compared with. `fitting` is set
// while a board opened fitted (no view saved, or none of the drawing in it)
// has not yet been panned or zoomed: it is fitted again at each change of the
// canvas's size, for the same reason, and never reported. A fit here is what
// the editor does when a board opens with no view: the drawing centred, at
// the zoom it has. It holds `awaiting` (a fit asked for and not yet drawn),
// `size` (the size it was asked for), `token` (which fit, so that only the
// latest is settled) and `expected` (what the canvas showed once drawn).
const fittingNew = (size = null, token = 0) => ({ awaiting: Boolean(size), size, token, expected: null })
const refit = (t, size) => ({ ...t, fitting: fittingNew(size, (t.fitting?.token ?? 0) + 1) })
export const newTracker = (saved = null) => ({ pending: saved ?? null, anchor: null, expected: null, last: null, fitting: saved ? null : fittingNew() })

// What the canvas shows once fit `token` has been drawn (`st` as for
// nextView): the fitted view becomes the one later views are compared with.
// A fit asked for since is left to settle in its turn; a canvas with no size
// by then is fitted again at its next frame with one.
export function settleFit(t, st, token) {
  const f = t.fitting
  if (!f?.awaiting || f.token !== token) return t
  if (!(st.width > 0 && st.height > 0)) return { ...t, fitting: fittingNew(null, f.token) }
  return { ...t, fitting: { awaiting: false, size: { width: st.width, height: st.height }, token: f.token, expected: { ...placeOf(st), width: st.width, height: st.height } }, last: viewOf(st) }
}

// One step, for the canvas state `st` (`scrollX`, `scrollY`, `zoom` as a
// number, `width`, `height`) and the drawing's `elements`. Answers the tracker
// afterwards and what is to be done: `move` (a `{ scrollX, scrollY, zoom }` to
// put in place), `fit` (zoom to the whole drawing), `report` (a view to tell
// the main process, because the person or the app changed it). A view put in
// place, or kept at the centre through a resize, is never reported, nor is the
// first view seen, so that opening a board writes nothing.
export function nextView(t, st, elements) {
  const real = st.width > 0 && st.height > 0
  const size = { width: st.width, height: st.height }
  const none = { move: null, fit: false, report: null }
  if (t.pending) {
    if (!real) return { track: t, ...none }
    const place = restoreFor(t.pending, size, elements)
    if (!place) return { track: refit({ pending: null, anchor: null, expected: null, last: null, fitting: null }, size), ...none, fit: true }
    const track = { pending: null, anchor: t.pending, expected: { ...placeOf(place), ...size }, last: viewOf({ ...place, ...size }), fitting: null }
    return { track, ...none, move: near(st, place) ? null : placeOf(place) }
  }
  if (t.fitting && real) {
    const f = t.fitting
    const sized = (o) => Boolean(o) && o.width === st.width && o.height === st.height
    // A fit asked for and not yet drawn: what comes meanwhile is not reported,
    // and a fit is asked for again only for a canvas of another size.
    if (f.awaiting) return sized(f.size) ? { track: t, ...none } : { track: refit(t, size), ...none, fit: true }
    // The first frame with a size, or a canvas of another size: fitted again.
    if (!f.expected || !sized(f.expected)) return { track: refit(t, size), ...none, fit: true }
    if (near(st, f.expected)) return { track: t, ...none }
    // The view moved with the canvas as it was: the person's (or the app's).
    t = { ...t, fitting: null }
  }
  if (t.anchor && real) {
    const e = t.expected
    const resized = st.width !== e.width || st.height !== e.height
    const unmoved = near(st, e)
    if (unmoved && !resized) return { track: t, ...none }
    if (resized) {
      // The canvas changed size (and, if the scroll is not what was put in
      // place, a state in between): the saved centre goes back to the middle.
      const place = scrollFor(t.anchor, size)
      return { track: { ...t, expected: { ...placeOf(place), ...size } }, ...none, move: placeOf(place) }
    }
    // The view moved with the canvas as it was: the person's (or the app's).
    t = { ...t, anchor: null, expected: null }
  }
  const v = real ? viewOf({ scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom, ...size }) : null
  if (!v) return { track: t, ...none }
  const changed = t.last !== null && !sameView(v, t.last)
  return { track: { ...t, last: v }, ...none, report: changed ? v : null }
}
