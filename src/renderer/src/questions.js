// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Questions and answers on the board, asked both ways: the person asks the
// agent and the agent answers, and the agent asks the person and the person
// answers. A question is a speech balloon whose arm is part of its outline;
// an answer is a note with a pointer to its question. Each piece is drawn in
// the colours and face of whoever wrote it (its tag's `by`). Each is a nearly invisible rectangle that holds its text, and two
// locked line elements that draw it: `-wedge`, the filled outline, and
// `-sides`, the stroked outline, both following one closed path.

import { tag, tagged, bump, AC, SEE_THROUGH, PLAIN, authorOf, coloursOf, faceOf } from './look.js'
import { placeNote, boxesOf, overlapsAny, coverage, MARGIN } from './placing.js'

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

// The box a question's balloon is drawn round: its rectangle with a margin,
// 16 px each side and 14 above and below, so that the rounded corners stand
// clear of the text's lines (which run to within 5 px of the rectangle).
export const balloonBox = (r) => ({ x: r.x - 16, y: r.y - 14, width: r.width + 32, height: r.height + 28 })

// The outline of a balloon with its arm, as one closed path (the first point
// repeated at the end): the rectangle's rounded border, going clockwise, with
// the arm's base, tip and base put in where the arm leaves it. Drawn as one
// filled element and one stroked element of the same path, so that a see-through
// balloon has no seam where the arm meets it. Without an arm, the rectangle.
const ARC = 6 // segments in a rounded corner
// The radius of a balloon's rounded corners.
export const balloonRadius = (r) => Math.min(48, 0.4 * Math.min(r.width, r.height))
export function balloonPath(r, tip) {
  const rad = balloonRadius(r)
  const geo = tip && Number.isFinite(tip.x) && Number.isFinite(tip.y) ? armGeometry(r, tip, rad) : null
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

// The outline of an answer's note with its pointer, as one closed path: a
// four-sided shape a little out of square round the rectangle `r` (its top
// rising to the right, its sides leaning in towards the foot), clear of the
// rectangle by 8 px or more along each side (the text has 5 px more inside
// it), with rounded corners, and a pointer from the side facing `tip` to `tip`, POINTER_BASE wide
// where it leaves the note and POINTER_TIP wide at its end. Without a tip (or
// with the tip inside the note), the shape alone.
export const POINTER_BASE = 45
export const POINTER_TIP = 20
// How far the note's outline (the pointer apart) stands out from its rectangle
// at most, on each side: the corners below, the top right one raised by the
// lift, at most 12. An answer is placed by this box, so that its outline is
// kept clear of what is round it.
export const NOTE_OUTSET = { left: 14, top: 22, right: 16, bottom: 12 }
const outsetBox = (r) => ({ x: r.x - NOTE_OUTSET.left, y: r.y - NOTE_OUTSET.top, width: r.width + NOTE_OUTSET.left + NOTE_OUTSET.right, height: r.height + NOTE_OUTSET.top + NOTE_OUTSET.bottom })
const NOTE_CORNER = 8
export function notePath(r, tip) {
  const L = r.x
  const R = r.x + r.width
  const T = r.y
  const B = r.y + r.height
  const lift = Math.min(12, 0.1 * r.height)
  // The corners, clockwise from the top left.
  const C = [
    { x: L - 14, y: T - 10 },
    { x: R + 16, y: T - 10 - lift },
    { x: R + 10, y: B + 12 },
    { x: L - 8, y: B + 12 },
  ]
  // The pointer's side is judged against the outline's box, and a tip inside it gives none.
  const side = tip && Number.isFinite(tip.x) && Number.isFinite(tip.y) ? armSide(outsetBox(r), tip) : null
  const len = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)
  const toward = (a, b, d) => {
    const n = len(a, b) || 1
    return { x: a.x + ((b.x - a.x) * d) / n, y: a.y + ((b.y - a.y) * d) / n }
  }
  // The note's outline with the pointer on the side numbered `which` (none for -1).
  const build = (which) => {
    const pts = []
    for (let i = 0; i < 4; i++) {
      const p = C[i]
      const prev = C[(i + 3) % 4]
      const next = C[(i + 1) % 4]
      const rad = Math.min(NOTE_CORNER, len(p, prev) / 3, len(p, next) / 3)
      // The rounded corner, as a curve from the edge before it to the edge after.
      const a = toward(p, prev, rad)
      const b = toward(p, next, rad)
      for (let k = 0; k <= ARC; k++) {
        const t = k / ARC
        const u = 1 - t
        pts.push({ x: u * u * a.x + 2 * u * t * p.x + t * t * b.x, y: u * u * a.y + 2 * u * t * p.y + t * t * b.y })
      }
      if (i !== which) continue
      // The pointer, on the edge from this corner to the next: its base centred
      // where the tip is nearest along the edge, kept clear of the corners.
      const n = len(p, next) || 1
      const dir = { x: (next.x - p.x) / n, y: (next.y - p.y) / n }
      const half = POINTER_BASE / 2
      const lo = rad + half + 4
      const hi = n - Math.min(NOTE_CORNER, n / 3) - half - 4
      const along = (tip.x - p.x) * dir.x + (tip.y - p.y) * dir.y
      const c = lo <= hi ? clamp(along, lo, hi) : n / 2
      const at = (d) => ({ x: p.x + dir.x * d, y: p.y + dir.y * d })
      // The end: along the balloon's outline where the tip gives one (else
      // POINTER_TIP across, along the note's side), in the order of travel along
      // this edge.
      const end = POINTER_TIP / 2
      let ends = tip.end ?? [{ x: tip.x - dir.x * end, y: tip.y - dir.y * end }, { x: tip.x + dir.x * end, y: tip.y + dir.y * end }]
      const proj = (q) => (q.x - p.x) * dir.x + (q.y - p.y) * dir.y
      if (proj(ends[0]) > proj(ends[ends.length - 1])) ends = [...ends].reverse()
      pts.push(at(c - half), ...ends, at(c + half))
    }
    return [...pts, pts[0]]
  }
  if (!side) return build(-1)
  // Off a corner of the note, the pointer leaves by the side armSide gives or
  // by the side next to it nearer the tip, whichever does not cross the
  // note's outline; where neither can, the note is drawn without it.
  const SIDES = { top: 0, right: 1, bottom: 2, left: 3 }
  const o = outsetBox(r)
  const beside = side === 'top' || side === 'bottom' ? (tip.x > o.x + o.width / 2 ? 'right' : 'left') : tip.y > o.y + o.height / 2 ? 'bottom' : 'top'
  for (const sd of [side, beside]) {
    const path = build(SIDES[sd])
    if (isSimple(path)) return path
  }
  return build(-1)
}

// Where an answer's pointer meets its question's balloon, `b` being the box
// the balloon is drawn round (`balloonBox`) and `arm` the point its own arm
// reaches, if it has one: the point of the balloon's drawn outline nearest the
// note's outline, moved along the edge clear of the opening the arm leaves by,
// with the pointer's end (`end`), POINTER_TIP long, laid along the outline
// there, its rounded corners included. The end is set in by POINTER_INSET, so
// that it lies under the balloon's outline: the pointer meets the balloon with
// no gap and does not run under its see-through fill. Null when the note's
// outline reaches the balloon, where no pointer is drawn.
export const POINTER_INSET = 1
export function pointerTip(b, note, arm = null) {
  if (!b || !note) return null
  const rad = balloonRadius(b)
  // The balloon is its inner rectangle grown by its corners' radius, so the
  // nearest points between it and the note's outline are found from the inner one.
  const inner = { x: b.x + rad, y: b.y + rad, w: Math.max(0, b.width - 2 * rad), h: Math.max(0, b.height - 2 * rad) }
  const near = (lo1, hi1, lo2, hi2) => (hi1 < lo2 ? [hi1, lo2] : hi2 < lo1 ? [lo1, hi2] : [(Math.max(lo1, lo2) + Math.min(hi1, hi2)) / 2, (Math.max(lo1, lo2) + Math.min(hi1, hi2)) / 2])
  const o = outsetBox(note)
  const [ix, nx] = near(inner.x, inner.x + inner.w, o.x, o.x + o.width)
  const [iy, ny] = near(inner.y, inner.y + inner.h, o.y, o.y + o.height)
  const d = Math.hypot(nx - ix, ny - iy)
  if (d <= rad + 1) return null
  const outline = balloonPath(b, null)
  let at = { x: ix + ((nx - ix) * rad) / d, y: iy + ((ny - iy) * rad) / d }
  const geo = arm && Number.isFinite(arm.x) && Number.isFinite(arm.y) ? armGeometry(b, arm, rad) : null
  if (geo) {
    // Clear of the arm's opening, with room for the end, on the side nearer the note.
    const horiz = geo.side === 'top' || geo.side === 'bottom'
    const edge = { top: b.y, bottom: b.y + b.height, left: b.x, right: b.x + b.width }[geo.side]
    const [a1, a2] = [geo.sides[0], geo.sides[2]].map((p) => (horiz ? p.x : p.y)).sort((p, q) => p - q)
    const along = horiz ? at.x : at.y
    const room = POINTER_TIP / 2 + 2
    if (Math.abs((horiz ? at.y : at.x) - edge) < 1 && along > a1 - room && along < a2 + room) {
      const want = horiz ? note.x + note.width / 2 : note.y + note.height / 2
      const moved = Math.abs(want - (a1 - room)) <= Math.abs(want - (a2 + room)) ? a1 - room : a2 + room
      at = horiz ? { x: moved, y: edge } : { x: edge, y: moved }
    }
  }
  const spot = nearestOn(outline, at)
  // The end: the outline walked POINTER_TIP / 2 each way from the spot.
  const end = [...walk(outline, spot, -POINTER_TIP / 2).reverse(), spot.point, ...walk(outline, spot, POINTER_TIP / 2)]
  // Each point set in towards the inner rectangle, the outline's inward normal.
  const setIn = (p) => {
    const q = { x: clamp(p.x, inner.x, inner.x + inner.w), y: clamp(p.y, inner.y, inner.y + inner.h) }
    const n = Math.hypot(q.x - p.x, q.y - p.y) || 1
    return { x: p.x + ((q.x - p.x) * POINTER_INSET) / n, y: p.y + ((q.y - p.y) * POINTER_INSET) / n }
  }
  const tip = setIn(spot.point)
  return { x: tip.x, y: tip.y, end: end.map(setIn) }
}

// The point of the closed path `pts` nearest `p`: its segment, the fraction
// along it, and the point.
function nearestOn(pts, p) {
  let best = null
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, c] = [pts[i], pts[i + 1]]
    const L = (c.x - a.x) ** 2 + (c.y - a.y) ** 2
    const k = L ? clamp(((p.x - a.x) * (c.x - a.x) + (p.y - a.y) * (c.y - a.y)) / L, 0, 1) : 0
    const q = { x: a.x + k * (c.x - a.x), y: a.y + k * (c.y - a.y) }
    const dist = Math.hypot(q.x - p.x, q.y - p.y)
    if (!best || dist < best.dist) best = { i, k, point: q, dist }
  }
  return best
}

// The points met walking `dist` along the closed path `pts` from `spot`
// (forwards when `dist` is positive), the last one where the walk ends.
function walk(pts, spot, dist) {
  const n = pts.length - 1
  const out = []
  let left = Math.abs(dist)
  let i = spot.i
  let from = spot.point
  for (let guard = 0; guard <= n && left > 0; guard++) {
    const to = dist > 0 ? pts[i + 1] : pts[i]
    const L = Math.hypot(to.x - from.x, to.y - from.y)
    if (L >= left) {
      out.push({ x: from.x + ((to.x - from.x) * left) / L, y: from.y + ((to.y - from.y) * left) / L })
      return out
    }
    left -= L
    out.push(to)
    from = to
    i = dist > 0 ? (i + 1) % n : (i - 1 + n) % n
  }
  return out
}

// Whether the closed path `pts` (its first point repeated at the end) never
// crosses itself.
function isSimple(pts) {
  const o = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
  const cross = (p1, p2, p3, p4) => o(p1, p2, p3) * o(p1, p2, p4) < 0 && o(p3, p4, p1) * o(p3, p4, p2) < 0
  const n = pts.length - 1
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && cross(pts[i], pts[i + 1], pts[j], pts[j + 1])) return false
  return true
}

// A line element's position and points for scene coordinates.
export function asLine(pts) {
  // A point that is not a number never reaches an element.
  if (!pts.length || !pts.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))) return { x: 0, y: 0, points: [[0, 0], [0, 0]], width: 0, height: 0 }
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

// The question whose pieces include the element `e`, by its tag: the id of
// a balloon, an answer or a link, else that of the balloon or answer an arm
// belongs to (`of`). Null for an element that is none of these.
export function qidOfPiece(e, els) {
  const g = tag(e)
  if (g?.qid) return g.qid
  if (!g?.of) return null
  const owner = els.find((x) => x.id === g.of)
  return tag(owner)?.qid ?? null
}

// The question `qid` and every follow-up after it in its chain (a question
// that follows it, and those that follow those), as a set of ids. Earlier
// questions of the chain are not in it.
export function chainFrom(questions, qid) {
  const out = new Set([qid])
  const list = Array.isArray(questions) ? questions : []
  for (let grew = true; grew; ) {
    grew = false
    for (const q of list) if (q?.follows && out.has(q.follows) && !out.has(q.id)) (out.add(q.id), (grew = true))
  }
  return out
}

// The questions that have lost a piece, among the live elements `els`: one
// with an arm or a tip whose balloon or answer is gone (`of` is `b-<qid>` or
// `a-<qid>`), or a link whose balloon or answer is gone. What the person
// deleted of a question (a balloon, an answer) is known by it.
//
// The answer of a question in `unsent` (an agent's question whose answer has
// not been sent: unsentAnswers) is not counted: the person may remove a draft
// answer alone, and the question stays (lostDraftAnswers).
export function lostQuestions(els, unsent = new Set()) {
  const ids = new Set(els.map((e) => e.id))
  const out = new Set()
  for (const e of els) {
    const g = tag(e)
    if ((g?.role === 'arm' || g?.role === 'tip') && typeof g.of === 'string' && /^[ba]-./.test(g.of) && !ids.has(g.of) && !(g.of.startsWith('a-') && unsent.has(g.of.slice(2)))) out.add(g.of.slice(2))
    if (g?.role === 'link' && g.qid && !(ids.has(`b-${g.qid}`) && ids.has(`a-${g.qid}`))) out.add(g.qid)
  }
  return out
}

// The agent's questions, among `questions`, whose answer is not yet sent
// (asked, or with a draft answer), by id.
export const unsentAnswers = (questions) => new Set((Array.isArray(questions) ? questions : []).filter((q) => q?.by === 'agent' && (q.status === 'asked' || q.status === 'answer-draft')).map((q) => q.id))

// The questions of `unsent` whose draft answer's note is gone (the person
// deleted it) while a piece of it (its outline) is still live, among the live
// elements `els`: those pieces are to be taken off, and the question stays.
export function lostDraftAnswers(els, unsent) {
  const ids = new Set(els.map((e) => e.id))
  const out = new Set()
  for (const e of els) {
    const of = tag(e)?.of
    if (typeof of === 'string' && of.startsWith('a-') && unsent.has(of.slice(2)) && !ids.has(of)) out.add(of.slice(2))
  }
  return out
}

// What removing the answer of the question `qid` alone takes: the ids of its
// live note, the note's text and its outline. The question stays.
export function answerRemoval(els, qid) {
  const live = els.filter((e) => !e.isDeleted)
  const nid = `a-${qid}`
  const gone = new Set(live.filter((e) => e.id === nid || tag(e)?.of === nid).map((e) => e.id))
  for (const e of live) if (e.containerId && gone.has(e.containerId)) gone.add(e.id)
  return { ids: gone }
}

// The elements with the deleted note `nid` brought back under its own id, with
// its text and its outline. Excalidraw renames an element added under an id
// that a deleted element still bears, so a note answered again after its
// draft was removed (or undone) is brought back, never made again.
// Its text is brought back only where the note still names it: a text the
// person emptied is taken out of its note by Excalidraw, and the note is then
// given a new one (withNewLabel).
export function reviveNote(els, nid) {
  const note = els.find((e) => e.id === nid)
  const named = new Set((note?.boundElements ?? []).filter((b) => b.type === 'text').map((b) => b.id))
  const ids = new Set([nid])
  for (const e of els) if ((e.containerId === nid && named.has(e.id)) || tag(e)?.of === nid) ids.add(e.id)
  return els.map((e) => (ids.has(e.id) && e.isDeleted ? bump(e, { isDeleted: false }) : e))
}

// The agent's questions, among `questions`, whose balloon is on the drawing
// only as deleted and was never live on this page (`seen`): the person took
// it off in a version that kept the record (0.5.1 and before keep a record
// they cannot read), so the question is removed, by id.
export function removedUnseen(questions, els, seen) {
  const dead = new Set(els.filter((e) => e.isDeleted).map((e) => e.id))
  const live = new Set(els.filter((e) => !e.isDeleted).map((e) => e.id))
  return new Set((Array.isArray(questions) ? questions : []).filter((q) => q?.by === 'agent' && !seen.has(q.id) && dead.has(`b-${q.id}`) && !live.has(`b-${q.id}`)).map((q) => q.id))
}

// The agent's questions, in `questions`, kept in step with the person's
// answers on the board (`els`, the live elements): a question not yet answered
// and sent has a draft answer exactly when its note (`a-<qid>`) is live, and
// that answer is the note's text, as the person typed it or edited it since. A
// question whose note is gone (removed, or undone) is waiting again. Answers
// the same list when nothing changes.
export function syncDraftAnswers(questions, els, at = new Date().toISOString().replace(/\.\d+Z$/, 'Z')) {
  const list = Array.isArray(questions) ? questions : []
  const byId = new Map(els.filter((e) => !e.isDeleted).map((e) => [e.id, e]))
  let changed = false
  const out = list.map((q) => {
    if (q?.by !== 'agent' || (q.status !== 'asked' && q.status !== 'answer-draft')) return q
    const note = byId.get(`a-${q.id}`)
    const t = note ? (note.boundElements ?? []).map((b) => byId.get(b.id)).find((x) => x?.type === 'text') : null
    const text = t ? String(t.originalText ?? t.text ?? '').trim() : ''
    const want = text ? { status: 'answer-draft', answer: text } : { status: 'asked', answer: null }
    if (q.status === want.status && (q.answer ?? null) === want.answer) return q
    changed = true
    return { ...q, ...want, answeredAt: text ? at : null }
  })
  return changed ? out : list
}

// The questions as a Review sends them: the person's drafts become open, and
// the person's draft answers to the agent's questions are sent.
export const sendDrafts = (questions) =>
  (Array.isArray(questions) ? questions : []).map((q) => (q?.status === 'draft' ? { ...q, status: 'open' } : q?.by === 'agent' && q.status === 'answer-draft' ? { ...q, status: 'answer-sent' } : q))

// Whether a question has an answer on the board: the agent's to the person's
// question, or the person's to the agent's, sent or a draft.
export const hasAnswer = (q) => Boolean(q?.answer) && ['answered', 'answer-draft', 'answer-sent'].includes(q.status)

// The agent's questions still waiting for the person's answer; with the
// elements `els`, only those whose balloon is on the board, so that a
// question that is not drawn is never counted.
export function waitingQuestions(questions, els = null) {
  const live = els ? new Set(els.filter((e) => !e.isDeleted).map((e) => e.id)) : null
  return (Array.isArray(questions) ? questions : []).filter((q) => q?.by === 'agent' && q.status === 'asked' && (!live || live.has(`b-${q.id}`)))
}

// Whether what an agent's question `q` asks about is gone from the board,
// among the ids of its live elements `liveIds`: the shape it asks about, or
// both the answer and the balloon of the question it follows (the person took
// that chain off). A question about a place always has its subject.
export function subjectGone(q, liveIds) {
  if (q?.follows) return !liveIds.has(`a-${q.follows}`) && !liveIds.has(`b-${q.follows}`)
  if (q?.shape) return !liveIds.has(q.shape)
  return !q?.point
}

// What a person's removal from the question `qid` takes: the ids of the live
// pieces tagged as belonging to the question and every follow-up after it
// (balloons, answers, their texts, outlines, tip handles and links), and the
// side-car records of those questions. Never a drawing of the person's own,
// such as an arrow bound to a balloon.
export function removalFrom(els, questions, qid) {
  const live = els.filter((e) => !e.isDeleted)
  const qids = chainFrom(questions, qid)
  const heads = new Set()
  for (const q of qids) (heads.add(`b-${q}`), heads.add(`a-${q}`))
  const gone = new Set()
  for (const e of live) {
    const g = tag(e)
    if ((g?.qid && qids.has(g.qid)) || (g?.of && heads.has(g.of))) gone.add(e.id)
    // A link made before it carried the question's id is known by its ends.
    else if (g?.role === 'link' && [e.startBinding?.elementId, e.endBinding?.elementId].some((id) => id && heads.has(id))) gone.add(e.id)
  }
  for (const e of live) if (e.containerId && gone.has(e.containerId)) gone.add(e.id)
  const list = Array.isArray(questions) ? questions : []
  return { ids: gone, qids, records: list.filter((q) => qids.has(q?.id)) }
}

// The elements after a removal `plan` (from removalFrom): its pieces marked
// deleted, and any arrow of the person's bound to one of them left where it
// is, unbound. `before` holds the elements as they were, those changed, so
// that they can be put back.
export function applyRemoval(els, plan) {
  const before = []
  const elements = els.map((e) => {
    if (plan.ids.has(e.id)) {
      before.push(e)
      return bump(e, { isDeleted: true })
    }
    const s = e.startBinding && plan.ids.has(e.startBinding.elementId)
    const t = e.endBinding && plan.ids.has(e.endBinding.elementId)
    if (e.isDeleted || (!s && !t)) return e
    before.push(e)
    return bump(e, { ...(s ? { startBinding: null } : {}), ...(t ? { endBinding: null } : {}) })
  })
  return { elements, before }
}

// The elements `els` with the pieces `before` (as applyRemoval kept them)
// given back as they were, newer than the deleted copies they replace.
export function putBackPieces(els, before) {
  const byId = new Map(els.map((e) => [e.id, e]))
  for (const c of before) byId.set(c.id, bump({ ...c, version: byId.get(c.id)?.version ?? c.version }, {}))
  return [...els.map((e) => byId.get(e.id)), ...[...byId.values()].filter((e) => !els.some((x) => x.id === e.id))]
}

// The records of questions that left the side-car are kept by id, each with
// the order of the questions as it was, for as long as the page lives
// (Excalidraw's history lives as long): { record, order }. `kept` is a Map,
// `records` those leaving, `list` the questions before they leave.
export function keepRecords(kept, records, list) {
  if (!records.length) return kept
  const order = (Array.isArray(list) ? list : []).map((q) => q.id)
  const next = new Map(kept)
  for (const record of records) next.set(record.id, { record, order })
  return next
}

// A record put back in a list at its relative place: after the nearest
// question before it, in the order it was kept with, that is still in the
// list; at the start when none is.
function putBack(list, { record, order }) {
  const at = order.indexOf(record.id)
  if (at < 0) return [...list, record]
  for (let i = at - 1; i >= 0; i--) {
    const j = list.findIndex((q) => q.id === order[i])
    if (j >= 0) return [...list.slice(0, j + 1), record, ...list.slice(j + 1)]
  }
  return [record, ...list]
}

// Keeps the side-car's questions in step with the scene through undo, redo
// and every removal. `kept` is as keepRecords makes it, `liveQids` the
// questions whose balloon is live in the scene, `seen` those whose balloon was
// ever live on this page. A question whose balloon is live and which has no
// record in the side-car gets its kept record back, at its relative place; a
// record whose balloon is gone is taken out and kept as it is. Answers
// { questions, kept } (the same objects when nothing changes).
export function syncKept(questions, kept, liveQids, seen) {
  const list = Array.isArray(questions) ? questions : []
  const gone = list.filter((q) => seen.has(q?.id) && !liveQids.has(q.id))
  let out = gone.length ? list.filter((q) => !gone.includes(q)) : list
  const next = gone.length ? keepRecords(kept, gone, list) : kept
  const back = [...next].filter(([qid]) => liveQids.has(qid) && !out.some((q) => q.id === qid)).map(([, entry]) => entry)
  for (const entry of back) out = putBack(out, entry)
  if (!gone.length && !back.length) return { questions: list, kept }
  return { questions: out, kept: next }
}

// The notice that a question or an answer was added speaks of a draft: it
// lasts only whilst some question or answer of the board is still a draft.
export const draftNoticeHolds = (questions) => (Array.isArray(questions) ? questions : []).some((q) => q?.status === 'draft' || (q?.by === 'agent' && q.status === 'answer-draft'))

// What the person sees of a shape in place of its id: its label, trimmed
// ("Plan"), else its kind ("a rectangle"). `label` is the text bound to it.
const KINDS = { rectangle: 'a rectangle', ellipse: 'an ellipse', diamond: 'a diamond', arrow: 'an arrow', line: 'a line', text: 'a text', image: 'an image', freedraw: 'a freehand drawing', frame: 'a frame', embeddable: 'an embedded page' }
export function shapeName(type, label, max = 40) {
  const words = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() : ''
  if (words) return `"${words.length > max ? words.slice(0, max - 1).trimEnd() + '…' : words}"`
  return KINDS[type] ?? 'a shape'
}

// The size of a question's tip handle, a small dot the person drags, centred
// on the point its arm reaches.
export const HANDLE = 12

// The point a question's arm reaches, among the elements `byId`: where its
// `tip` says. A tip whose target shape is gone (deleted by the person or an
// agent) keeps the point it last had, which is where its handle stands; the
// answer is `{ x, y, lost: true }` then, so that the tip can be made a fixed
// point. Null when no finite point is known (the balloon is then drawn
// without an arm).
export function tipPoint(b, byId) {
  const tip = tag(b)?.tip
  if (!tip) return null
  const target = tip.target ? byId.get(tip.target) : null
  if (tip.target && !target) {
    const h = byId.get(`${b.id}-tip`)
    return h && Number.isFinite(h.x) && Number.isFinite(h.y) ? { x: h.x + h.width / 2, y: h.y + h.height / 2, lost: true } : null
  }
  const at = tipOf(tip, target, b)
  return Number.isFinite(at?.x) && Number.isFinite(at?.y) ? at : null
}

// The point on a shape's box edge on the line from its centre towards `to`.
export function edgePoint(e, to) {
  const cx = e.x + e.width / 2
  const cy = e.y + e.height / 2
  const dx = to.x - cx
  const dy = to.y - cy
  if (!dx && !dy) return { x: cx, y: cy }
  const s = Math.min(Math.abs(e.width / 2 / (dx || 1e-9)), Math.abs(e.height / 2 / (dy || 1e-9)))
  return { x: cx + dx * s, y: cy + dy * s }
}
export const centre = (e) => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 })

// The answer's note `nid` and its text moved to `spot` (its own id and tags
// kept, so that its exchange stays whole); its outline follows when the
// exchange's look is next applied.
export function moveAnswer(els, nid, spot) {
  const note = els.find((e) => e.id === nid && !e.isDeleted)
  if (!note) return els
  const dx = spot.x - note.x
  const dy = spot.y - note.y
  const ids = new Set([nid, ...(note.boundElements ?? []).filter((x) => x.type === 'text').map((x) => x.id)])
  return els.map((e) => (!e.isDeleted && ids.has(e.id) ? bump(e, { x: e.x + dx, y: e.y + dy }) : e))
}

// The pieces of each question and answer laid in the order they are drawn:
// a piece's outline's fill and its outline come just before its rectangle, so
// that its text (which is drawn straight after the rectangle) lies over them.
// An answered question's exchange is one run, at the answer's place: the
// answer's outline, rectangle and text, then the question's, with the handle
// of its arm's tip last (over the balloon, where it is grabbed), so that the
// answer's pointer ends under the question's outline and nothing drawn between
// the two lies over one part of the note and under another. The elements are
// the same, the array a new one only when something moved.
export function orderPieces(els) {
  let out = els
  // `run` put in one piece where `at` is, unless it is so already.
  const put = (run, at) => {
    const i = out.indexOf(run[0])
    if (run.every((w, k) => out[i + k] === w)) return
    const j = out.slice(0, out.indexOf(at)).filter((e) => !run.includes(e)).length
    const rest = out.filter((e) => !run.includes(e))
    out = [...rest.slice(0, j), ...run, ...rest.slice(j)]
  }
  const own = (x) => [out.find((e) => e.id === `${x.id}-wedge`), out.find((e) => e.id === `${x.id}-sides`)].filter(Boolean)
  const texts = (x) => out.filter((e) => e.type === 'text' && e.containerId === x.id)
  const handle = (x) => out.filter((e) => e.id === `${x.id}-tip`)
  const liveRole = (role, qid) => out.find((e) => !e.isDeleted && tag(e)?.role === role && tag(e).qid === qid)
  for (const x of els) {
    const g = tag(x)
    if (x.isDeleted || (g?.role !== 'question' && g?.role !== 'answer')) continue
    const a = g.role === 'answer' ? x : liveRole('answer', g.qid)
    const b = g.role === 'question' ? x : liveRole('question', g.qid)
    if (a && b) put([...own(a), a, ...texts(a), ...own(b), b, ...texts(b), ...handle(b)], a)
    else if (own(x).length) put([...own(x), x], x)
  }
  return out
}

// What the pieces of the questions and answers are to look like, among the
// live elements `els`: a Map of id to the properties that differ from what
// each has now. A question's or answer's rectangle holds the text and is nearly
// invisible (its fill has an alpha of 1/255, so that it can still be picked up
// from inside); it is drawn by its `-wedge` element (the fill) and its `-sides`
// element (the outline), both following one path: the balloon of
// `balloonPath`, with the arm's tip where the question's `tip` says, or the
// note of `notePath`, its pointer reaching the question's balloon. Everything
// but the text is SEE_THROUGH opaque. The link that once joined an answer to
// its question is taken off: the answer's pointer stands in its place. A text's
// face is not set here: a new face needs the text laid out again, which the
// board does as it is read.
export function exchangeChanges(els) {
  const byId = new Map(els.map((e) => [e.id, e]))
  const want = new Map()
  const set = (e, props) => {
    if (e) want.set(e.id, { ...want.get(e.id), ...props })
  }
  const outline = (e, path, c) => {
    const line = asLine(path)
    set(byId.get(`${e.id}-wedge`), { ...line, strokeColor: 'transparent', backgroundColor: c.fill, fillStyle: 'solid', strokeWidth: 2, opacity: SEE_THROUGH })
    set(byId.get(`${e.id}-sides`), { ...line, strokeColor: c.line, backgroundColor: 'transparent', strokeWidth: 2, opacity: SEE_THROUGH })
  }
  for (const e of els) {
    const g = tag(e)
    // In the colours of whoever wrote it: the person's tan, the agent's grey-green.
    const c = coloursOf(authorOf(g))
    if (g?.role === 'question') {
      set(e, { strokeColor: 'transparent', backgroundColor: `${c.fill}01`, fillStyle: 'solid', opacity: 100 })
      set(byId.get(`${e.id}-tip`), { strokeColor: c.line, backgroundColor: c.line, opacity: SEE_THROUGH })
      if (g.tip) outline(e, balloonPath(balloonBox(e), tipPoint(e, byId)), c)
    } else if (g?.role === 'answer') {
      set(e, { strokeColor: 'transparent', backgroundColor: `${c.fill}01`, fillStyle: 'solid', opacity: 100 })
      // The pointer meets the balloon as drawn, round its rectangle, clear of its arm.
      const qb = byId.get(`b-${g.qid}`)
      outline(e, notePath(e, pointerTip(qb ? balloonBox(qb) : null, e, qb && tag(qb)?.tip ? tipPoint(qb, byId) : null)), c)
    } else if (g?.role === 'question-text' || g?.role === 'answer-text') set(e, { strokeColor: c.ink, opacity: 100 })
    else if (g?.role === 'link') set(e, { isDeleted: true })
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
  return orderPieces(changes.size ? els.map((e) => (changes.has(e.id) ? bump(e, changes.get(e.id)) : e)) : els)
}

// The two locked line elements that draw a question's or answer's outline
// (`-wedge`, its fill, and `-sides`, its outline), for each answer that has
// none: one placed before answers had a pointer had a link instead. Their
// path is set by the exchange's look.
export function withOutlines(els, convert) {
  const ids = new Set(els.filter((e) => !e.isDeleted).map((e) => e.id))
  const add = []
  for (const e of els) {
    const g = tag(e)
    if (e.isDeleted || g?.role !== 'answer' || (ids.has(`${e.id}-wedge`) && ids.has(`${e.id}-sides`))) continue
    const made = convert(
      [
        { type: 'line', id: `${e.id}-wedge`, x: e.x, y: e.y, points: [[0, 0], [1, 1], [0, 0]], strokeColor: 'transparent', backgroundColor: AC.fill, fillStyle: 'solid', ...PLAIN },
        { type: 'line', id: `${e.id}-sides`, x: e.x, y: e.y, points: [[0, 0], [1, 1]], strokeColor: AC.line, strokeWidth: 2, ...PLAIN },
      ].filter((x) => !ids.has(x.id)),
      { regenerateIds: false },
    )
    add.push(...made.map((x) => ({ ...x, locked: true, ...tagged({ role: 'arm', of: e.id, exchange: g.exchange }) })))
  }
  return add.length ? els.concat(add) : els
}

// What the person writes in Nunito and what the agent writes in Cascadia
// (a question's text or an answer's, by its tag's `by`): every such text is
// measured again in its face, within its note's width, as the board is read,
// and taken as measured wherever it differs (a text made before the faces
// were set, or measured whilst its face was not loaded, in a stand-in face
// whose width the stored one records), the note made taller if the text needs
// it.
// Excalidraw neither does this when a drawing is read nor when a face loads.
export function withExchangeFaces(els, convert) {
  const byId = new Map(els.map((e) => [e.id, e]))
  const changed = new Map()
  for (const t of els) {
    const g = tag(t)
    const face = g?.role === 'question-text' || g?.role === 'answer-text' ? faceOf(authorOf(g)) : null
    const box = t.containerId ? byId.get(t.containerId) : null
    if (t.isDeleted || t.type !== 'text' || !face || !box) continue
    const made = convert([{ type: 'rectangle', x: box.x, y: box.y, width: box.width, height: box.height, label: { text: t.originalText ?? t.text, fontFamily: face, fontSize: t.fontSize, strokeColor: t.strokeColor } }])
    const r = made.find((e) => e.type === 'rectangle')
    const n = made.find((e) => e.type === 'text')
    if (!r || !n) continue
    // As measured already: left as it is.
    if (t.fontFamily === face && t.text === n.text && Math.abs(t.width - n.width) < 0.5 && Math.abs(t.height - n.height) < 0.5 && r.height <= box.height) continue
    const height = Math.max(box.height, r.height)
    changed.set(box.id, { height })
    changed.set(t.id, { fontFamily: face, text: n.text, width: n.width, height: n.height, lineHeight: n.lineHeight, x: n.x, y: box.y + (height - n.height) / 2 })
  }
  return changed.size ? els.map((e) => (changed.has(e.id) ? bump(e, changed.get(e.id)) : e)) : els
}

// An answer's note that grew as the board was read (`before` the elements as
// read, `after` them with their faces), and by growing came to cover an
// element it did not cover before (by the box round its outline, within 8
// units, as placeAnswers judges a note that grew; an element none of whose
// boxes the note met before it grew), moved with its text to the nearest free
// place beside its question, by the rule that places a new answer whose real
// size is larger than its estimate (`placeNote`, the note sized by its
// outline). What it covered before it grew does not move it. Where no place
// within the limit is free, it moves to the place that covers least only if
// that covers less than where it is; otherwise it stays. Only a note that grew
// moves, each in turn, the others counting where they then are (a grown note
// by the box round its outline at its size and place now, since its outline is
// drawn only after, its pointer not counted); the bound ends of an arrow bound
// to it follow it, and its outline and pointer, and the arm of a question
// pointing at it, follow when the exchange's look is applied.
export function withGrownNotesClear(before, after) {
  if (before === after) return after
  const was = new Map(before.map((e) => [e.id, e]))
  const O = NOTE_OUTSET
  const outer = (e) => ({ x: e.x - O.left, y: e.y - O.top, width: e.width + O.left + O.right, height: e.height + O.top + O.bottom })
  const grew = (n) => !n.isDeleted && tag(n)?.role === 'answer' && n.height > (was.get(n.id)?.height ?? Infinity) + 0.5
  const grown = new Set(after.filter(grew).map((n) => n.id))
  let out = after
  for (const n of after) {
    const g = tag(n)
    if (!grown.has(n.id)) continue
    const b = out.find((e) => !e.isDeleted && tag(e)?.role === 'question' && tag(e).qid === g.qid)
    if (!b) continue
    const live = out.filter((e) => !e.isDeleted)
    const byId = new Map(live.map((e) => [e.id, e]))
    // The questions whose arm points at the note, as a follow-up's points at
    // the answer it follows: their balloons count, their arms and tips do not.
    const pointing = new Set(live.filter((e) => tag(e)?.role === 'question' && tag(e).tip?.target === n.id).map((e) => e.id))
    const boxes = (e) => {
      const of = tag(e)?.of
      if (pointing.has(e.id)) return [balloonBox(e)]
      if (pointing.has(of)) return []
      if (grown.has(e.id)) return [outer(e)]
      if (grown.has(of)) return []
      return boxesOf(e)
    }
    // What is round it, element by element: every live element but the note's
    // own pieces, its balloon (kept clear by placeNote itself), an arrow bound
    // to the note, and the old links, which the look takes off.
    const bound = (e) => e.startBinding?.elementId === n.id || e.endBinding?.elementId === n.id
    const groups = live.filter((e) => !e.containerId && e.id !== n.id && e.id !== b.id && tag(e)?.of !== n.id && tag(e)?.role !== 'link' && !bound(e)).map(boxes)
    const others = groups.flat()
    const note = byId.get(n.id)
    const here = outer(note)
    const round = [...groups, [balloonBox(b)]]
    const prev = outer({ ...note, height: was.get(n.id).height })
    if (!round.some((boxes) => overlapsAny(here, boxes, 8) && !overlapsAny(prev, boxes, 8))) continue
    const p = placeNote({ balloon: balloonBox(b), size: { width: here.width, height: here.height }, others })
    const there = { ...here, x: p.x, y: p.y }
    // Covering less means by a square unit or more, not by a rounding error.
    if (overlapsAny(there, others, MARGIN) && coverage(there, others) > coverage(here, [...others, balloonBox(b)]) - 1) continue
    const spot = { x: p.x + O.left, y: p.y + O.top }
    out = withBoundEnds(moveAnswer(out, n.id, spot), n.id, spot.x - note.x, spot.y - note.y)
  }
  return out
}

// The elements with the ends of each line or arrow bound to `id` moved by
// `dx`, `dy` (both ends where both are bound), the rest of its points where
// they were: its first point stays at [0, 0], at its `x` and `y`.
function withBoundEnds(els, id, dx, dy) {
  return els.map((e) => {
    const s = e.startBinding?.elementId === id
    const t = e.endBinding?.elementId === id
    if (e.isDeleted || (!s && !t) || !Array.isArray(e.points) || e.points.length < 2) return e
    const last = e.points.length - 1
    const shift = (i) => (i === 0 && s) || (i === last && t)
    const pts = e.points.map((q, i) => ({ x: e.x + q[0] + (shift(i) ? dx : 0), y: e.y + q[1] + (shift(i) ? dy : 0) }))
    const line = asLine(pts)
    return bump(e, { x: line.x, y: line.y, points: line.points, width: line.width, height: line.height })
  })
}

// The tip handle of each question whose balloon, or the shape its arm points
// at, changed place or size as the board was read (`before` the elements as
// read, `after` them as changed), put where its arm now reaches, as the board
// puts it when it draws the arms (`updateArms`), so that opening a board leaves
// it nothing to change. A tip whose shape is gone is left to the board.
export function withTipHandles(before, after) {
  if (before === after) return after
  const was = new Map(before.map((e) => [e.id, e]))
  const shifted = (e) => {
    const w = was.get(e.id)
    return !w || ['x', 'y', 'width', 'height'].some((k) => Math.abs((w[k] ?? 0) - (e[k] ?? 0)) >= 0.5)
  }
  const live = after.filter((e) => !e.isDeleted)
  const byId = new Map(live.map((e) => [e.id, e]))
  const changed = new Map()
  for (const b of live) {
    const tip = tag(b)?.role === 'question' ? tag(b).tip : null
    const h = byId.get(`${b.id}-tip`)
    const target = tip?.target ? byId.get(tip.target) : null
    if (!h || !target || !(shifted(target) || shifted(b))) continue
    const at = tipPoint(b, byId)
    if (!at || at.lost) continue
    const want = { x: at.x - HANDLE / 2, y: at.y - HANDLE / 2 }
    if (Math.abs(h.x - want.x) > 0.5 || Math.abs(h.y - want.y) > 0.5) changed.set(h.id, want)
  }
  return changed.size ? after.map((e) => (changed.has(e.id) ? bump(e, changed.get(e.id)) : e)) : after
}

// The questions and answers of a drawing as it is read, in their look: their
// faces, an answer's note that grew and then covers something moved clear,
// the tip handles that point at what grew or moved put where their arms reach,
// their outlines (made where an answer has none), and the link that once
// joined an answer to its question taken off. `convert` is Excalidraw's
// convertToExcalidrawElements, passed in so that this module loads without the
// editor.
export function inExchangeLook(els, convert) {
  const read = withGrownNotesClear(els, withExchangeFaces(els, convert))
  return withExchangeLook(withOutlines(withTipHandles(els, read), convert))
}

// A drawing as the board reads it: in the exchanges' look, and then through
// Excalidraw's `restoreElements` (passed in as `restore`), which gives the
// elements that were added or moved (an answer's outline, a run put in order)
// the drawing-order indices their places call for. The editor makes the same
// repair as it takes the scene in, raising the version of each element it
// repairs; made here first, it leaves the editor nothing to repair, so the
// scene's version as read is the version the editor shows, and opening a board
// neither marks it changed nor writes it.
export const asRead = (els, convert, restore) => restore(inExchangeLook(els, convert), null)

// A piece of a question's exchange (balloon, arm, tip, answer, link, their
// texts) is changed through board_answer and removeExchange, never by id.
export const isPiece = (e) => Boolean(tag(e)?.exchange)
export const PIECE_REFUSAL = 'it is a part of a question or an answer; questions and answers are changed through board_answer, and an exchange is removed with removeExchange'
