// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The size of a shape or image an agent adds, from the width and height it
// gave (each optional), by pure functions.

const given = (n) => (Number.isFinite(n) && n > 0 ? n : null)

// A shape's size: each side as given, else the default for its kind.
export function shapeSize(a, fallback) {
  return { width: given(a.width) ?? fallback.width, height: given(a.height) ?? fallback.height }
}

// An image's size from its natural size (w, h). Both given: exactly those
// (the image may be distorted). One given: the other follows its proportions.
// Neither: scaled down to at most `max` on its longer side, never up.
export function imageSize(w, h, a, max) {
  const gw = given(a.width)
  const gh = given(a.height)
  if (gw && gh) return { width: Math.round(gw), height: Math.round(gh) }
  const scale = gw ? gw / w : gh ? gh / h : Math.min(1, max / Math.max(w, h))
  return { width: Math.round(w * scale), height: Math.round(h * scale) }
}
