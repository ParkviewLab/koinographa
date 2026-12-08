// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where an answer's note goes, and how the view moves to show a question with
// its answer. Pure: boxes are { x, y, width, height } in scene coordinates.

export const MARGIN = 14 // kept between the note and what is around it
const STEP = 24 // how far further out each try goes
const LIMIT = 600 // the farthest the note is put from its question
const SLIDES = [0, 1, -1, 2, -2, 3, -3, 4, -4] // tries along a side, in steps of half the note's length

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const meets = (a, b, pad) => a.x - pad < b.x + b.width && a.x + a.width + pad > b.x && a.y - pad < b.y + b.height && a.y + a.height + pad > b.y

// Whether `box` lies over (or, with `pad`, too near) any of `others`.
export const overlapsAny = (box, others, pad = 0) => others.some((o) => meets(box, o, pad))

// How much of `others` `box` covers: the sum of the areas where it lies over each.
export const coverage = (box, others) => others.reduce((sum, o) => sum + overlap(box, o), 0)

// The boxes an element occupies, in scene coordinates. A line, an arrow or a
// balloon's outline is a set of points about its `x` and `y` (which may run
// negative), so its box is taken from the points, and a long diagonal is cut
// into small boxes along itself, so that the empty corner it encloses is free.
export function boxesOf(e, piece = 30) {
  if (!Array.isArray(e.points) || e.points.length < 1) return [{ x: e.x, y: e.y, width: e.width, height: e.height }]
  const pts = e.points.map((p) => ({ x: e.x + p[0], y: e.y + p[1] }))
  const out = []
  const add = (a, b) => out.push({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) })
  if (pts.length === 1) add(pts[0], pts[0])
  for (let i = 1; i < pts.length; i++) {
    const n = Math.max(1, Math.ceil(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) / piece))
    for (let k = 0; k < n; k++) {
      const f = (t) => ({ x: pts[i - 1].x + ((pts[i].x - pts[i - 1].x) * t) / n, y: pts[i - 1].y + ((pts[i].y - pts[i - 1].y) * t) / n })
      add(f(k), f(k + 1))
    }
  }
  return out
}

// The gap between two boxes: 0 when they touch or meet.
const gapBetween = (a, b) => Math.hypot(Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width)), Math.max(0, a.y - (b.y + b.height), b.y - (a.y + a.height)))

// The note's position beside `balloon`, touching no box of `others` (a margin
// between): the nearest free place. Places are tried by their distance from
// the balloon (the gap between the two boxes, in steps of a few units); the
// preference, below, then right, then left, then above, then the least
// sideways slide, decides only between places at about the same distance. If
// none is free within the limit, the place where the note covers least. `size`
// is the note's width and height.
export function placeNote({ balloon, size, others, margin = MARGIN, limit = LIMIT }) {
  const { width: w, height: h } = size
  const DIRS = ['below', 'right', 'left', 'above']
  const at = (dir, out, slide) => {
    const s = slide * (dir === 'below' || dir === 'above' ? w : h) * 0.5
    if (dir === 'below') return { x: balloon.x + s, y: balloon.y + balloon.height + margin + out }
    if (dir === 'above') return { x: balloon.x + s, y: balloon.y - margin - out - h }
    if (dir === 'right') return { x: balloon.x + balloon.width + margin + out, y: balloon.y + s }
    return { x: balloon.x - margin - out - w, y: balloon.y + s }
  }
  const tries = []
  for (let out = 0; out <= limit; out += STEP) {
    for (const [d, dir] of DIRS.entries()) {
      for (const slide of out === 0 ? [0] : SLIDES) {
        const p = at(dir, out, slide)
        const box = { ...p, width: w, height: h }
        tries.push({ p, box, band: Math.floor(gapBetween(box, balloon) / STEP), d, slide: Math.abs(slide), out })
      }
    }
  }
  tries.sort((a, b) => a.band - b.band || a.d - b.d || a.slide - b.slide || a.out - b.out)
  let best = null
  for (const t of tries) {
    // The balloon itself is always kept clear.
    if (meets(t.box, balloon, margin)) continue
    if (!others.some((o) => meets(t.box, o, margin))) return t.p
    const covered = coverage(t.box, others)
    if (!best || covered < best.covered) best = { ...t.p, covered }
  }
  // Nothing free within the limit: where it covers least, else just below.
  return best ? { x: best.x, y: best.y } : at('below', 0, 0)
}

// The size an answer's note will have for its text, before it is laid out:
// 300 wide, as tall as its lines need (12 px for a character of Cascadia, a
// fixed-width face, at the board's text size, 25 px a line, a margin round
// it), at least 70.
export function estimateNote(text, width = 300) {
  const perLine = Math.max(8, Math.floor((width - 24) / 12))
  const lines = String(text ?? '')
    .split('\n')
    .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0)
  return { width, height: Math.max(70, lines * 25 + 28) }
}

// The view that shows every box in `boxes` wholly, moving as little as it can.
// `view` is { scrollX, scrollY, zoom, width, height } (the editor's own: a
// scene point x is on the screen at (x + scrollX) * zoom; width and height are
// the screen's). Answers null when they are all in view already; otherwise the
// new { scrollX, scrollY, zoom }: the same zoom with the least scroll, or, only
// when they cannot all fit at this zoom, the zoom that just fits them (with a
// margin), centred on them.
export function viewFor({ view, boxes, margin = 24 }) {
  const { zoom, width, height } = view
  const left = -view.scrollX
  const top = -view.scrollY
  const vw = width / zoom
  const vh = height / zoom
  const x1 = Math.min(...boxes.map((b) => b.x))
  const y1 = Math.min(...boxes.map((b) => b.y))
  const x2 = Math.max(...boxes.map((b) => b.x + b.width))
  const y2 = Math.max(...boxes.map((b) => b.y + b.height))
  if (x1 >= left && x2 <= left + vw && y1 >= top && y2 <= top + vh) return null
  if (x2 - x1 + 2 * margin <= vw && y2 - y1 + 2 * margin <= vh) {
    // The least scroll that brings the box in, with the margin.
    // An axis on which they are in view already is left as it is.
    const shift = (lo, hi, from, span) => (lo >= from && hi <= from + span ? from : lo - margin < from ? lo - margin : hi + margin > from + span ? hi + margin - span : from)
    return { scrollX: -shift(x1, x2, left, vw), scrollY: -shift(y1, y2, top, vh), zoom }
  }
  const z = Math.min(zoom, width / (x2 - x1 + 2 * margin), height / (y2 - y1 + 2 * margin))
  const cx = (x1 + x2) / 2
  const cy = (y1 + y2) / 2
  return { scrollX: width / z / 2 - cx, scrollY: height / z / 2 - cy, zoom: z }
}
