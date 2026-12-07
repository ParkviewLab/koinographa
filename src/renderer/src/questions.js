// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Questions on the board: the geometry of a speech balloon whose arm is
// part of its outline, drawn as the balloon (a rounded rectangle) and two
// locked line elements over its edge: a filled wedge that covers the
// rectangle's border where the arm leaves it, and the arm's two sides.

import { tag } from './look.js'

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const HALF = 12 // half the width of the arm where it leaves the balloon
const INSET = 2 // the wedge reaches this far inside, over the border

// The side of the rectangle the arm leaves from, or null where the tip is
// inside the rectangle.
export function armSide(r, tip) {
  if (tip.x > r.x && tip.x < r.x + r.width && tip.y > r.y && tip.y < r.y + r.height) return null
  const dx = tip.x - (r.x + r.width / 2)
  const dy = tip.y - (r.y + r.height / 2)
  return Math.abs(dx) / r.width > Math.abs(dy) / r.height ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top'
}

// The arm's points in scene coordinates: `sides` (base, tip, base) and
// `wedge` (a closed polygon with its base just inside the rectangle).
export function armGeometry(r, tip, radius = 16) {
  const side = armSide(r, tip)
  if (!side) return null
  const horiz = side === 'top' || side === 'bottom'
  const lo = (horiz ? r.x : r.y) + radius + HALF
  const hi = (horiz ? r.x + r.width : r.y + r.height) - radius - HALF
  const c = lo <= hi ? clamp(horiz ? tip.x : tip.y, lo, hi) : horiz ? r.x + r.width / 2 : r.y + r.height / 2
  const edge = { top: r.y, bottom: r.y + r.height, left: r.x, right: r.x + r.width }[side]
  const inward = side === 'top' || side === 'left' ? INSET : -INSET
  const at = (along, off) => (horiz ? { x: along, y: edge + off } : { x: edge + off, y: along })
  const a = at(c - HALF, 0)
  const b = at(c + HALF, 0)
  return { side, sides: [a, tip, b], wedge: [at(c - HALF, inward), tip, at(c + HALF, inward), at(c - HALF, inward)] }
}

// A line element's position and points for scene coordinates.
export function asLine(pts) {
  const x = pts[0].x
  const y = pts[0].y
  const points = pts.map((p) => [p.x - x, p.y - y])
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return { x, y, points, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

// The point a balloon's arm reaches: a fixed place on the shape it was
// pointed at (moving with it), the nearest point of the answer it follows,
// or a fixed point of the board.
export function tipOf(tip, target, balloon) {
  if (target && tip.edge) {
    const cx = target.x + target.width / 2
    const cy = target.y + target.height / 2
    const bx = balloon.x + balloon.width / 2
    const by = balloon.y + balloon.height / 2
    const dx = bx - cx
    const dy = by - cy
    if (!dx && !dy) return { x: cx, y: cy }
    const s = Math.min(Math.abs(target.width / 2 / (dx || 1e-9)), Math.abs(target.height / 2 / (dy || 1e-9)))
    return { x: cx + dx * s, y: cy + dy * s }
  }
  if (target) return { x: target.x + tip.fx * target.width, y: target.y + tip.fy * target.height }
  return { x: tip.x, y: tip.y }
}

// The exchanges that have lost a piece and are to be removed whole, among the
// live elements `els`: one with an arm whose balloon is gone, or with a link
// whose question or answer is gone. A link's ends are known by its question's
// id (the balloon is `b-<id>`, the answer `a-<id>`), never by its bindings:
// Excalidraw drops the bindings of a line whenever a drawing is loaded, so a
// link read from disk has none, and an exchange judged by them was removed
// from every board at its next opening. A link made before it carried the id
// is judged by whether its exchange still has a question and an answer.
export function orphanedExchanges(els) {
  const ids = new Set(els.map((e) => e.id))
  const has = (exchange, role) => els.some((e) => tag(e)?.exchange === exchange && tag(e)?.role === role)
  const out = new Set()
  for (const e of els) {
    const g = tag(e)
    if (g?.role === 'arm' && !ids.has(g.of)) out.add(g.exchange)
    if (g?.role !== 'link') continue
    const whole = g.qid ? ids.has(`b-${g.qid}`) && ids.has(`a-${g.qid}`) : has(g.exchange, 'question') && has(g.exchange, 'answer')
    if (!whole) out.add(g.exchange)
  }
  return out
}

// The notice that a question was added speaks of a draft: it lasts only
// whilst some question of the board is still a draft.
export const draftNoticeHolds = (questions) => (Array.isArray(questions) ? questions : []).some((q) => q?.status === 'draft')

// What the person sees of a shape in place of its id: its label, trimmed
// ("Plan"), else its kind ("a rectangle"). `label` is the text bound to it.
const KINDS = { rectangle: 'a rectangle', ellipse: 'an ellipse', diamond: 'a diamond', arrow: 'an arrow', line: 'a line', text: 'a text', image: 'an image', freedraw: 'a freehand drawing', frame: 'a frame', embeddable: 'an embedded page' }
export function shapeName(type, label, max = 40) {
  const words = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() : ''
  if (words) return `"${words.length > max ? words.slice(0, max - 1).trimEnd() + '…' : words}"`
  return KINDS[type] ?? 'a shape'
}
