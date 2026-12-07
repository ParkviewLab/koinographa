// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The size of a shape or image an agent adds, from the width and height it
// gave (each optional), by pure functions. A side that is not taken is said:
// each function answers `notes`, the lines for the request's problems.

// The longest a side may be, in board units.
export const MAX_SIDE = 20000

// One side as given: { value, note }. `value` is null when none is taken.
export function side(name, v) {
  if (v === undefined || v === null) return { value: null, note: null }
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return { value: null, note: `${name} ${JSON.stringify(v)} was not taken: it must be a number above 0` }
  if (v > MAX_SIDE) return { value: MAX_SIDE, note: `${name} ${v} was cut to ${MAX_SIDE}, the longest a side may be` }
  return { value: v, note: null }
}

const notesOf = (...s) => s.map((x) => x.note).filter(Boolean)

// A shape's size: each side as given, else the default for its kind.
export function shapeSize(a, fallback) {
  const w = side('width', a.width)
  const h = side('height', a.height)
  return { width: w.value ?? fallback.width, height: h.value ?? fallback.height, notes: notesOf(w, h) }
}

// An image's size from its natural size (w, h). Both given: exactly those
// (the image may be distorted). One given: the other follows its proportions.
// Neither: scaled down to at most `max` on its longer side, never up.
export function imageSize(w, h, a, max) {
  const gw = side('width', a.width)
  const gh = side('height', a.height)
  const notes = notesOf(gw, gh)
  if (gw.value && gh.value) return { width: Math.round(gw.value), height: Math.round(gh.value), notes }
  const scale = gw.value ? gw.value / w : gh.value ? gh.value / h : Math.min(1, max / Math.max(w, h))
  return { width: Math.min(MAX_SIDE, Math.max(1, Math.round(w * scale))), height: Math.min(MAX_SIDE, Math.max(1, Math.round(h * scale))), notes }
}
