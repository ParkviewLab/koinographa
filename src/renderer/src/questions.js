// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Questions on the board: the geometry of a speech balloon whose arm is
// part of its outline, drawn as the balloon (a rounded rectangle) and two
// locked line elements over its edge: a filled wedge that covers the
// rectangle's border where the arm leaves it, and the arm's two sides.

import { tag, bump, QC, AC, SEE_THROUGH, LINK_WIDTH } from './look.js'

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

// The outline of a balloon with its arm, as one closed path (the first point
// repeated at the end): the rectangle's rounded border, going clockwise, with
// the arm's base, tip and base put in where the arm leaves it. Drawn as one
// filled element and one stroked element of the same path, so that a see-through
// balloon has no seam where the arm meets it. Without an arm, the rectangle.
const ARC = 6 // segments in a rounded corner
export function balloonPath(r, tip) {
  const rad = Math.min(32, 0.25 * Math.min(r.width, r.height))
  const geo = tip ? armGeometry(r, tip, rad) : null
  const L = r.x
  const R = r.x + r.width
  const T = r.y
  const B = r.y + r.height
  const arc = (cx, cy, from) => Array.from({ length: ARC + 1 }, (_, i) => {
    const a = ((from + (90 * i) / ARC) * Math.PI) / 180
    return { x: cx + rad * Math.cos(a), y: cy + rad * Math.sin(a) }
  })
  // The arm's three points in the order of travel along their side.
  const arm = (side, forward) => (geo?.side === side ? (forward ? geo.sides : [...geo.sides].reverse()) : [])
  const pts = [
    { x: L + rad, y: T },
    ...arm('top', true),
    { x: R - rad, y: T },
    ...arc(R - rad, T + rad, 270),
    { x: R, y: T + rad },
    ...arm('right', true),
    { x: R, y: B - rad },
    ...arc(R - rad, B - rad, 0),
    { x: R - rad, y: B },
    ...arm('bottom', false),
    { x: L + rad, y: B },
    ...arc(L + rad, B - rad, 90),
    { x: L, y: B - rad },
    ...arm('left', false),
    { x: L, y: T + rad },
    ...arc(L + rad, T + rad, 180),
  ]
  return [...pts, pts[0]]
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

// What the pieces of the questions and answers are to look like, among the
// live elements `els`: a Map of id to the properties that differ from what
// each has now. The question's rectangle holds the text and is nearly
// invisible (its fill has an alpha of 1/255, so that it can still be picked up
// from inside); the balloon is drawn by its `-wedge` element (the fill) and
// its `-sides` element (the outline), both following the one path of
// `balloonPath`, with the arm's tip where the question's `tip` says. Everything
// but the text is SEE_THROUGH opaque; the link is LINK_WIDTH thick.
export function exchangeChanges(els) {
  const byId = new Map(els.map((e) => [e.id, e]))
  const want = new Map()
  const set = (e, props) => {
    if (e) want.set(e.id, { ...want.get(e.id), ...props })
  }
  for (const e of els) {
    const g = tag(e)
    if (g?.role === 'question') {
      set(e, { strokeColor: 'transparent', backgroundColor: `${QC.fill}01`, fillStyle: 'solid', opacity: 100 })
      set(byId.get(`${e.id}-tip`), { opacity: SEE_THROUGH })
      if (g.tip) {
        const at = tipOf(g.tip, g.tip.target ? byId.get(g.tip.target) : null, e)
        const line = asLine(balloonPath(e, at))
        set(byId.get(`${e.id}-wedge`), { ...line, strokeColor: 'transparent', backgroundColor: QC.fill, fillStyle: 'solid', strokeWidth: 2, opacity: SEE_THROUGH })
        set(byId.get(`${e.id}-sides`), { ...line, strokeColor: QC.line, backgroundColor: 'transparent', strokeWidth: 2, opacity: SEE_THROUGH })
      }
    } else if (g?.role === 'question-text' || g?.role === 'answer-text') set(e, { opacity: 100 })
    else if (g?.role === 'answer') set(e, { strokeColor: AC.line, backgroundColor: AC.fill, opacity: SEE_THROUGH })
    else if (g?.role === 'link') set(e, { strokeWidth: LINK_WIDTH, opacity: SEE_THROUGH })
  }
  const same = (k, a, b) => (k === 'points' ? JSON.stringify(a.map((q) => q.map(Math.round))) === JSON.stringify(b.map((q) => q.map(Math.round))) : typeof a === 'number' && typeof b === 'number' && ['x', 'y', 'width', 'height'].includes(k) ? Math.abs(a - b) < 0.5 : a === b)
  const out = new Map()
  for (const [id, props] of want) {
    const e = byId.get(id)
    const diff = Object.fromEntries(Object.entries(props).filter(([k, v]) => !same(k, e[k] ?? null, v)))
    // A line moves and changes its points together.
    if (Object.keys(diff).some((k) => ['x', 'y', 'points', 'width', 'height'].includes(k))) Object.assign(diff, Object.fromEntries(['x', 'y', 'points', 'width', 'height'].filter((k) => k in props).map((k) => [k, props[k]])))
    if (Object.keys(diff).length) out.set(id, diff)
  }
  return out
}

// The elements with those changes made, each as a new version.
export const withExchangeLook = (els) => {
  const changes = exchangeChanges(els.filter((e) => !e.isDeleted))
  return changes.size ? els.map((e) => (changes.has(e.id) ? bump(e, changes.get(e.id)) : e)) : els
}
