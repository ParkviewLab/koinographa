// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where an answer's note goes, and how the view moves to show a question with
// its answer. Pure: boxes are { x, y, width, height } in scene coordinates.

const MARGIN = 14 // kept between the note and what is around it
const STEP = 24 // how far further out each try goes
const LIMIT = 600 // the farthest the note is put from its question
const SLIDES = [0, 1, -1, 2, -2, 3, -3, 4, -4] // tries along a side, in steps of half the note's length

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const meets = (a, b, pad) => a.x - pad < b.x + b.width && a.x + a.width + pad > b.x && a.y - pad < b.y + b.height && a.y + a.height + pad > b.y

// Whether `box` lies over (or, with `pad`, too near) any of `others`.
export const overlapsAny = (box, others, pad = 0) => others.some((o) => meets(box, o, pad))

// The note's position beside `balloon`: below first, then right, then left,
// then above, touching no box of `others` (a margin between); if the four
// places beside it are taken, the nearest free place further out within the
// limit; if none is free, the place where the note covers least. `size` is
// the note's width and height.
export function placeNote({ balloon, size, others, margin = MARGIN, limit = LIMIT }) {
  const { width: w, height: h } = size
  // A try: the note pushed `out` away from the balloon's side, slid along it.
  const at = (dir, out, slide) => {
    const s = slide * (dir === 'below' || dir === 'above' ? w : h) * 0.5
    if (dir === 'below') return { x: balloon.x + s, y: balloon.y + balloon.height + margin + out }
    if (dir === 'above') return { x: balloon.x + s, y: balloon.y - margin - out - h }
    if (dir === 'right') return { x: balloon.x + balloon.width + margin + out, y: balloon.y + s }
    return { x: balloon.x - margin - out - w, y: balloon.y + s }
  }
  let best = null
  for (let out = 0; out <= limit; out += STEP) {
    for (const dir of ['below', 'right', 'left', 'above']) {
      for (const slide of out === 0 ? [0] : SLIDES) {
        const p = at(dir, out, slide)
        const box = { ...p, width: w, height: h }
        // The balloon itself is always kept clear.
        if (meets(box, balloon, margin)) continue
        if (!others.some((o) => meets(box, o, margin))) return p
        const covered = others.reduce((sum, o) => sum + overlap(box, o), 0)
        if (!best || covered < best.covered) best = { ...p, covered }
      }
    }
  }
  // Nothing free within the limit: where it covers least, else just below.
  return best ? { x: best.x, y: best.y } : at('below', 0, 0)
}

// The size an answer's note will have for its text, before it is laid out:
// 260 wide, as tall as its lines need (about 7.5 px for a character at the
// board's text size, 25 px a line, a margin round it), at least 70.
export function estimateNote(text, width = 260) {
  const perLine = Math.max(8, Math.floor((width - 24) / 11))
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
