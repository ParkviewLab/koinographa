// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Questions and answers as elements: their order, the note that grows and is
// moved, a tip whose target is gone, the colours an agent gives; with
// Excalidraw's own `restoreElements` and `convertToExcalidrawElements`.
import { describe, it, expect, beforeAll } from 'vitest'
import { loadExcalidraw } from './helpers/excalidraw.js'
import { balloonPath, asLine, exchangeChanges, withExchangeLook, orderPieces, orphanedExchanges, moveAnswer, tipPoint, isPiece, inExchangeLook, asRead, balloonBox, NOTE_OUTSET } from '../src/renderer/src/questions.js'
import { markInks } from '../src/renderer/src/colours.js'
import { boxesOf, placeNote, overlapsAny, MARGIN } from '../src/renderer/src/placing.js'
import { EXPLICIT, QC, AC, INK, straighten, QUESTION_FONT, ANSWER_FONT } from '../src/renderer/src/look.js'

let X
beforeAll(async () => {
  X = await loadExcalidraw()
})

const k = (d) => ({ customData: { koinographa: d } })
const base = { version: 1, versionNonce: 1, isDeleted: false, angle: 0, roughness: 0, strokeStyle: 'solid', opacity: 100, groupIds: [], frameId: null, seed: 1, boundElements: [], locked: false, fillStyle: 'solid', strokeWidth: 2 }
const restore = (els) => X.restoreElements(JSON.parse(JSON.stringify(els)), null)
const ids = (els) => els.filter((e) => !e.isDeleted).map((e) => e.id)

// A question as the board made it before this look: the order of askQuestion.
function oldExchange({ target = 's1', withAnswer = true } = {}) {
  const s1 = { ...base, id: 's1', type: 'rectangle', x: 0, y: 400, width: 200, height: 100, strokeColor: INK, backgroundColor: 'transparent' }
  const b = { ...base, id: 'b-q1', type: 'rectangle', x: 60, y: 100, width: 240, height: 70, strokeColor: QC.line, backgroundColor: QC.fill, roundness: { type: 3 }, boundElements: [{ id: 't1', type: 'text' }], ...k({ role: 'question', qid: 'q1', exchange: 'x1', tip: target ? { target, fx: 0.5, fy: 0.5 } : { x: 100, y: 450 } }) }
  const t1 = { ...base, id: 't1', type: 'text', x: 70, y: 120, width: 200, height: 25, text: 'Why?', originalText: 'Why?', fontSize: 20, fontFamily: 2, containerId: 'b-q1', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.25, strokeColor: QC.ink, backgroundColor: 'transparent', ...k({ role: 'question-text', exchange: 'x1' }) }
  const wedge = { ...base, id: 'b-q1-wedge', type: 'line', x: 60, y: 100, width: 1, height: 1, points: [[0, 0], [1, 1]], strokeColor: 'transparent', backgroundColor: QC.fill, locked: true, ...k({ role: 'arm', of: 'b-q1', exchange: 'x1' }) }
  const sides = { ...wedge, id: 'b-q1-sides', strokeColor: QC.line, backgroundColor: 'transparent' }
  const handle = { ...base, id: 'b-q1-tip', type: 'ellipse', x: 94, y: 444, width: 12, height: 12, strokeColor: QC.line, backgroundColor: QC.line, ...k({ role: 'tip', of: 'b-q1', exchange: 'x1' }) }
  const out = [s1, b, t1, wedge, sides, handle]
  if (withAnswer) {
    const a = { ...base, id: 'a-q1', type: 'rectangle', x: 100, y: 210, width: 260, height: 70, strokeColor: AC.line, backgroundColor: AC.fill, boundElements: [{ id: 't2', type: 'text' }, { id: 'l1', type: 'line' }], ...k({ role: 'answer', qid: 'q1', exchange: 'x1' }) }
    const t2 = { ...t1, id: 't2', containerId: 'a-q1', text: 'Agent: because', originalText: 'Agent: because', strokeColor: AC.ink, ...k({ role: 'answer-text', exchange: 'x1' }) }
    const link = { ...base, id: 'l1', type: 'line', x: 180, y: 170, points: [[0, 0], [30, 40]], width: 30, height: 40, strokeColor: AC.line, backgroundColor: 'transparent', startBinding: { elementId: 'b-q1', focus: 0, gap: 4 }, endBinding: { elementId: 'a-q1', focus: 0, gap: 4 }, ...k({ role: 'link', exchange: 'x1', qid: 'q1' }) }
    out.push(a, t2, link)
  }
  return out
}

describe('the order the pieces are drawn in', () => {
  it('draws each text over its outline, never under it, and takes the old link off', () => {
    const after = inExchangeLook(restore(oldExchange()), X.convertToExcalidrawElements)
    const order = ids(after)
    // fill and outline just before the rectangle, the text straight after it;
    // the answer's run just before its question's, so that its pointer runs under the balloon
    expect(order.slice(order.indexOf('a-q1-wedge'), order.indexOf('a-q1-wedge') + 8)).toEqual(['a-q1-wedge', 'a-q1-sides', 'a-q1', 't2', 'b-q1-wedge', 'b-q1-sides', 'b-q1', 't1'])
    expect(order).not.toContain('l1')
    expect(order.indexOf('b-q1-tip')).toBeGreaterThan(order.indexOf('t1'))
  })
  it('gives an old answer its outline and pointer, and the texts their faces', () => {
    const after = inExchangeLook(restore(oldExchange()), X.convertToExcalidrawElements)
    const byId = new Map(after.map((e) => [e.id, e]))
    expect(byId.get('a-q1-wedge')).toMatchObject({ type: 'line', locked: true, backgroundColor: AC.fill, customData: { koinographa: { role: 'arm', of: 'a-q1', exchange: 'x1' } } })
    expect(byId.get('a-q1-sides').points.length).toBeGreaterThan(20)
    expect(byId.get('t1')).toMatchObject({ fontFamily: QUESTION_FONT, containerId: 'b-q1' })
    expect(byId.get('t2')).toMatchObject({ fontFamily: ANSWER_FONT, containerId: 'a-q1' })
    expect(byId.get('a-q1').height).toBeGreaterThanOrEqual(70)
  })
  it('lays out again a text in its face but wider than its note, as one measured in a stand-in face is', () => {
    const once = inExchangeLook(restore(oldExchange()), X.convertToExcalidrawElements)
    const wide = once.map((e) => (e.id === 't2' ? { ...e, width: 400, text: 'Agent: because, said on one long line' } : e))
    const again = inExchangeLook(wide, X.convertToExcalidrawElements)
    const t2 = again.find((e) => e.id === 't2')
    expect(t2.width).toBeLessThanOrEqual(again.find((e) => e.id === 'a-q1').width - 10)
    expect(t2.text).toBe('Agent: because')
  })
  it('measures again a text whose stored width came from a stand-in face, though it fits its note', () => {
    const once = inExchangeLook(restore(oldExchange()), X.convertToExcalidrawElements)
    const right = once.find((e) => e.id === 't2')
    const narrow = once.map((e) => (e.id === 't2' ? { ...e, width: right.width * 0.6 } : e))
    const again = inExchangeLook(narrow, X.convertToExcalidrawElements).find((e) => e.id === 't2')
    expect(again.width).toBeCloseTo(right.width)
    expect(again.x).toBeCloseTo(right.x)
  })
  it('is a fixed point, and survives the editor restoring the scene', () => {
    const once = inExchangeLook(restore(oldExchange()), X.convertToExcalidrawElements)
    expect(inExchangeLook(once, X.convertToExcalidrawElements)).toBe(once)
    expect(orderPieces(once)).toBe(once)
    const again = inExchangeLook(restore(once), X.convertToExcalidrawElements)
    expect(ids(again)).toEqual(ids(once))
    expect(exchangeChanges(again.filter((e) => !e.isDeleted)).size).toBe(0)
    expect([...orphanedExchanges(again)]).toEqual([])
    // the answer can still be removed whole: its outline goes with it
    const noAnswer = again.filter((e) => e.id !== 'a-q1')
    expect([...orphanedExchanges(noAnswer.filter((e) => !e.isDeleted))]).toEqual(['x1'])
  })
  it('keeps an answered exchange in one run, at the answer\'s place, with what was drawn between under it all', () => {
    // a shape drawn whilst the question waited, between it and its answer
    const old = oldExchange()
    const s2 = { ...old.find((e) => e.id === 's1'), id: 's2' }
    const at = old.findIndex((e) => e.id === 'a-q1')
    const order = ids(inExchangeLook(restore([...old.slice(0, at), s2, ...old.slice(at)]), X.convertToExcalidrawElements))
    expect(order.indexOf('s2')).toBeLessThan(order.indexOf('a-q1-wedge'))
    expect(order.indexOf('b-q1-tip')).toBe(order.indexOf('t1') + 1)
    expect(order.slice(order.indexOf('a-q1-wedge'), order.indexOf('a-q1-wedge') + 8)).toEqual(['a-q1-wedge', 'a-q1-sides', 'a-q1', 't2', 'b-q1-wedge', 'b-q1-sides', 'b-q1', 't1'])
  })
  it('read as the board reads it, leaves the editor nothing to repair, so that opening marks nothing changed', () => {
    const read = asRead(restore(oldExchange()), X.convertToExcalidrawElements, X.restoreElements)
    const version = (els) => els.reduce((n, e) => n + e.version, 0)
    const v = version(read)
    // what Excalidraw does as it takes in the initial scene
    expect(version(X.restoreElements(read, null, { repairBindings: true }))).toBe(v)
  })
  it('puts a new question\'s arm under its balloon as askQuestion appends it', () => {
    const [s1, b, t1, wedge, sides, handle] = oldExchange({ withAnswer: false })
    expect(ids(orderPieces([s1, b, t1, wedge, sides, handle]))).toEqual(['s1', 'b-q1-wedge', 'b-q1-sides', 'b-q1', 't1', 'b-q1-tip'])
  })
})

describe('a note that grows and must move', () => {
  it('keeps its id, its tags and its exchange, and orphans nothing', () => {
    const [s1, b, t1, wedge, sides, handle] = oldExchange({ withAnswer: false })
    const made = X.convertToExcalidrawElements([{ type: 'rectangle', id: 'a-q1', x: 100, y: 210, width: 260, height: 70, roughness: 0, label: { text: 'Agent: ' + 'word '.repeat(80), fontFamily: 2 } }], { regenerateIds: false })
    expect(made[0].height).toBeGreaterThan(300)
    const note = { ...made[0], ...k({ role: 'answer', qid: 'q1', exchange: 'x1' }) }
    const text = { ...made[1], ...k({ role: 'answer-text', exchange: 'x1' }) }
    const link = { ...base, id: 'l1', type: 'line', x: 180, y: 170, points: [[0, 0], [30, 40]], width: 30, height: 40, startBinding: { elementId: 'b-q1', focus: 0, gap: 4 }, endBinding: { elementId: 'a-q1', focus: 0, gap: 4 }, ...k({ role: 'link', exchange: 'x1', qid: 'q1' }) }
    const els = X.restoreElements([s1, b, t1, wedge, sides, handle, note, text, link], null, { refreshDimensions: true })
    expect([...orphanedExchanges(els)]).toEqual([])
    const moved = moveAnswer(els, 'a-q1', { x: 400, y: 120 }, els.find((e) => e.id === 'b-q1'))
    expect(ids(moved)).toEqual(ids(els))
    const n = moved.find((e) => e.id === 'a-q1')
    expect(n).toMatchObject({ x: 400, y: 120, isDeleted: false })
    expect(n.customData.koinographa).toMatchObject({ role: 'answer', qid: 'q1', exchange: 'x1' })
    const t = moved.find((e) => e.id === text.id)
    expect(t.x - n.x).toBeCloseTo(els.find((e) => e.id === text.id).x - els.find((e) => e.id === 'a-q1').x, 5)
    expect(moved.find((e) => e.id === 'l1').points.every((p) => p.every(Number.isFinite))).toBe(true)
    expect([...orphanedExchanges(moved)]).toEqual([])
    expect([...orphanedExchanges(restore(moved))]).toEqual([])
  })
})

describe('a tip whose target shape is gone', () => {
  it('keeps pointing where it did, with finite points, and settles', () => {
    const board = oldExchange().filter((e) => e.id !== 's1')
    const live = restore(board).filter((e) => !e.isDeleted)
    const byId = new Map(live.map((e) => [e.id, e]))
    expect(tipPoint(byId.get('b-q1'), byId)).toMatchObject({ x: 100, y: 450, lost: true })
    const first = exchangeChanges(live)
    for (const c of first.values()) if (c.points) expect(c.points.every((p) => p.every(Number.isFinite))).toBe(true)
    expect(first.get('b-q1-wedge').points.length).toBeGreaterThan(10)
    const done = withExchangeLook(live)
    expect(exchangeChanges(done).size).toBe(0)
  })
  it('draws the balloon without an arm when no point is known', () => {
    const path = balloonPath({ x: 0, y: 0, width: 240, height: 70 }, { x: NaN, y: 3 })
    expect(path.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
    expect(Math.max(...path.map((p) => p.x))).toBe(240)
    expect(asLine([{ x: NaN, y: 1 }, { x: 2, y: 3 }]).points).toEqual([[0, 0], [0, 0]])
    const noHandle = oldExchange().filter((e) => e.id !== 's1' && e.id !== 'b-q1-tip')
    const live = restore(noHandle).filter((e) => !e.isDeleted)
    expect(exchangeChanges(live).get('b-q1-wedge').points.every((p) => p.every(Number.isFinite))).toBe(true)
  })
})

describe('colours given to several items', () => {
  const skeleton = (items) => items.map(([id, color], i) => ({ type: 'rectangle', id, x: i * 300, y: 0, width: 200, height: 80, roughness: 0, ...(color ? { strokeColor: color } : {}), label: { text: id, fontFamily: 2, ...(color ? { strokeColor: color } : {}) } }))
  const marked = (items) => {
    const made = X.convertToExcalidrawElements(skeleton(items), { regenerateIds: false })
    return markInks(made, items.map(([, c]) => c ?? null), EXPLICIT)
  }
  const label = (els, id) => els.find((e) => e.containerId === id)
  it('marks each label by its container, whatever order Excalidraw returns them in', () => {
    for (const items of [[['A', null], ['B', '#ff0000']], [['A', '#ff0000'], ['B', null]], [['A', null], ['B', '#000000'], ['C', '#00ff00']], [['A', '#000000'], ['B', null], ['C', '#0000ff']]]) {
      const els = marked(items)
      for (const [id, color] of items) {
        const box = els.find((e) => e.id === id)
        expect(Boolean(box.customData?.explicitInk)).toBe(Boolean(color))
        expect(Boolean(label(els, id).customData?.explicitInk)).toBe(Boolean(color))
        if (color) expect(label(els, id).strokeColor).toBe(color)
      }
    }
  })
  it('keeps a black label that was asked for, and the board ink for one that was not', () => {
    const els = straighten(marked([['A', '#000000'], ['B', null]]))
    expect(label(els, 'A').strokeColor).toBe('#000000')
    expect(label(els, 'B').strokeColor).toBe(INK)
  })
})

describe('where a note goes beside an arm that points left or up', () => {
  const balloon = { x: 400, y: 400, width: 240, height: 70 }
  const size = { width: 260, height: 70 }
  const arm = (tip) => {
    const e = { ...asLine(balloonPath(balloon, tip)), id: 'w', type: 'line' }
    return boxesOf(e)
  }
  const hit = (p, o) => p.x < o.x + o.width && p.x + size.width > o.x && p.y < o.y + o.height && p.y + size.height > o.y
  it('takes the arm\'s boxes from its points, and leaves the corner it encloses free', () => {
    for (const tip of [{ x: 100, y: 435 }, { x: 520, y: 100 }]) {
      const boxes = arm(tip)
      expect(Math.min(...boxes.map((b) => b.x))).toBeLessThanOrEqual(Math.min(balloon.x, tip.x))
      expect(Math.min(...boxes.map((b) => b.y))).toBeLessThanOrEqual(Math.min(balloon.y, tip.y))
      const p = placeNote({ balloon, size, others: boxes.filter((b) => b.width * b.height < 1e9) })
      for (const b of boxes) expect(hit(p, b)).toBe(false)
      // free space to the right of the balloon is not judged taken
      if (tip.x < balloon.x) expect(p).toEqual({ x: 400, y: 484 })
    }
  })
  it('puts the nearest free place first, not a far slide of the first side', () => {
    const others = [{ x: 380, y: 484, width: 280, height: 100 }, { x: 1500, y: 380, width: 10, height: 10 }]
    const p = placeNote({ balloon, size, others })
    // below is taken close in; right is free 14 units out and is chosen over a place two note widths along below
    expect(p.x).toBe(654)
    expect(p.y).toBe(400)
  })
})

describe('the nearest free place with all four sides taken close in', () => {
  it('is one step out to the right, not a far slide below', () => {
    const balloon = { x: 400, y: 400, width: 240, height: 70 }
    const size = { width: 260, height: 70 }
    const others = [{ x: 380, y: 484, width: 280, height: 100 }, { x: 654, y: 380, width: 20, height: 100 }, { x: 0, y: 380, width: 386, height: 100 }, { x: 380, y: 300, width: 280, height: 60 }]
    const p = placeNote({ balloon, size, others })
    expect(p.y).toBe(400)
    expect(p.x).toBeGreaterThan(654)
    expect(Math.hypot(p.x - 400, p.y - 400)).toBeLessThan(400)
  })
})

describe('the pieces of an exchange', () => {
  it('are told by the exchange their tag carries', () => {
    expect(oldExchange().filter(isPiece).map((e) => e.id)).toEqual(['b-q1', 't1', 'b-q1-wedge', 'b-q1-sides', 'b-q1-tip', 'a-q1', 't2', 'l1'])
    expect(isPiece({ id: 'x', customData: { explicitInk: true } })).toBe(false)
  })
})

describe('a note that grows as the board is read', () => {
  const O = NOTE_OUTSET
  const outer = (e) => ({ x: e.x - O.left, y: e.y - O.top, width: e.width + O.left + O.right, height: e.height + O.top + O.bottom })
  const at = (els, id) => els.find((e) => e.id === id)
  const place = (e) => ({ x: e.x, y: e.y })
  // A board read once with a long answer, its arm pointing up and to the left,
  // clear of the note; then its note as a stand-in face had left it, 70 tall,
  // with `extra` shapes added.
  function shrunk(extra = []) {
    const old = oldExchange({ target: null }).filter((e) => e.id !== 's1')
    const long = 'Agent: ' + 'the answer runs on '.repeat(12).trim()
    const els = old.map((e) => {
      if (e.id === 'b-q1') return { ...e, customData: { koinographa: { ...tag(e), tip: { x: -150, y: 40 } } } }
      if (e.id === 'b-q1-tip') return { ...e, x: -156, y: 34 }
      if (e.id === 't2') return { ...e, text: long, originalText: long }
      return e
    })
    const once = inExchangeLook(restore(els), X.convertToExcalidrawElements)
    const t2 = at(once, 't2')
    const stale = once.map((e) => (e.id === 'a-q1' ? { ...e, height: 70 } : e.id === 't2' ? { ...e, text: long, width: t2.width * 0.6, height: 50, y: 220 } : e))
    return restore([...stale, ...extra])
  }
  const shape = (id, x, y, width, height) => ({ ...base, id, type: 'rectangle', x, y, width, height, strokeColor: INK, backgroundColor: 'transparent' })
  // Just below the note as stored: clear of it until it grows.
  const below = () => shape('s2', 100, 312, 200, 60)
  const tag = (e) => e.customData?.koinographa

  it('grows to its text in the fixture, as a stand-in face leaves it, and stays beside its balloon', () => {
    // the first read grew the note, and it stayed where it was though it stands
    // within 8 units of its balloon: it was as near before it grew
    expect(place(at(shrunk(), 'a-q1'))).toEqual({ x: 100, y: 210 })
    const read = inExchangeLook(shrunk(), X.convertToExcalidrawElements)
    expect(at(read, 'a-q1').height).toBeGreaterThan(150)
    expect(at(read, 'a-q1').y + at(read, 'a-q1').height).toBeLessThan(700)
  })
  it('moves clear of what it then covers, beside its question, with its text', () => {
    const els = shrunk([below()])
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    const note = at(read, 'a-q1')
    const b = at(read, 'b-q1')
    // where it was, grown, it would cover the shape below
    expect(overlapsAny(outer({ ...at(els, 'a-q1'), height: note.height }), [at(read, 's2')])).toBe(true)
    expect(place(note)).not.toEqual(place(at(els, 'a-q1')))
    // where placeNote puts a note of its size beside the balloon, clear of everything else
    const others = read.filter((e) => !e.isDeleted && !e.containerId && !['a-q1', 'b-q1', 'a-q1-wedge', 'a-q1-sides'].includes(e.id) && tag(e)?.role !== 'link').flatMap((e) => boxesOf(e))
    const box = outer(note)
    expect(overlapsAny(box, others, MARGIN)).toBe(false)
    expect(overlapsAny(box, [balloonBox(b)], MARGIN)).toBe(false)
    const spot = placeNote({ balloon: balloonBox(b), size: { width: box.width, height: box.height }, others })
    expect(box.x).toBeCloseTo(spot.x)
    expect(box.y).toBeCloseTo(spot.y)
    // its text went with it, and its outline and pointer were drawn at the new place
    const t2 = at(read, 't2')
    expect(t2.x - note.x).toBeCloseTo(at(els, 't2').x - at(els, 'a-q1').x, 0)
    expect(t2.y).toBeGreaterThanOrEqual(note.y)
    expect(t2.y + t2.height).toBeLessThanOrEqual(note.y + note.height)
    expect(at(read, 'a-q1-sides').x).toBeLessThan(note.x)
    expect(exchangeChanges(read.filter((e) => !e.isDeleted)).size).toBe(0)
  })
  it('keeps every id, and moves nothing but the note and its text and outline', () => {
    const els = shrunk([below()])
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    expect(new Set(ids(read))).toEqual(new Set(ids(els).filter((id) => id !== 'l1')))
    for (const id of ['b-q1', 't1', 'b-q1-wedge', 'b-q1-sides', 'b-q1-tip', 's2']) expect(place(at(read, id))).toEqual(place(at(els, id)))
    expect(at(read, 'a-q1').customData.koinographa).toMatchObject({ role: 'answer', qid: 'q1', exchange: 'x1' })
    expect(at(read, 't2')).toMatchObject({ containerId: 'a-q1', customData: { koinographa: { role: 'answer-text', exchange: 'x1' } } })
    expect([...orphanedExchanges(read.filter((e) => !e.isDeleted))]).toEqual([])
  })
  it('stays where it is when, grown, it covers nothing', () => {
    const els = shrunk()
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    expect(at(read, 'a-q1').height).toBeGreaterThan(at(els, 'a-q1').height)
    expect(place(at(read, 'a-q1'))).toEqual(place(at(els, 'a-q1')))
  })
  it('stays when, grown, it meets only a follow-up\'s arm that points at it', () => {
    // a follow-up below, its arm running up to the note's foot as it was before
    // it grew, where its tip handle stands: the grown note reaches over both
    const b2 = { ...shape('b-q2', 100, 800, 240, 70), boundElements: [{ id: 't3', type: 'text' }], customData: { koinographa: { role: 'question', qid: 'q2', exchange: 'x1', follows: 'q1', tip: { target: 'a-q1', edge: true } } } }
    const t3 = { ...at(oldExchange(), 't1'), id: 't3', x: 110, y: 820, containerId: 'b-q2', customData: { koinographa: { role: 'question-text', exchange: 'x1' } } }
    const arm = { ...at(oldExchange(), 'b-q1-wedge'), id: 'b-q2-wedge', x: 220, y: 786, points: [[0, 0], [10, -506]], width: 10, height: 506, customData: { koinographa: { role: 'arm', of: 'b-q2', exchange: 'x1' } } }
    const handle = { ...at(oldExchange(), 'b-q1-tip'), id: 'b-q2-tip', x: 224, y: 274, customData: { koinographa: { role: 'tip', of: 'b-q2', exchange: 'x1' } } }
    const els = shrunk([b2, t3, arm, { ...arm, id: 'b-q2-sides' }, handle])
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    expect(at(read, 'a-q1').height).toBeGreaterThan(at(els, 'a-q1').height)
    expect(place(at(read, 'a-q1'))).toEqual(place(at(els, 'a-q1')))
  })
  it('with no free place within the limit, stays unless another place covers less', () => {
    // two shapes under the whole board and well beyond, the lower one met only
    // once the note grows: every place covers as much as where the note is
    const big = [shape('top', -3000, -3000, 7000, 3304), shape('bottom', -3000, 304, 7000, 3696)]
    const els = shrunk(big)
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    expect(at(read, 'a-q1').height).toBeGreaterThan(at(els, 'a-q1').height)
    expect(place(at(read, 'a-q1'))).toEqual(place(at(els, 'a-q1')))
    // a shape under the part that grew: elsewhere it covers less, and it moves
    const els2 = shrunk([...big, shape('s3', 150, 340, 40, 40)])
    const read2 = inExchangeLook(els2, X.convertToExcalidrawElements)
    const note = at(read2, 'a-q1')
    expect(place(note)).not.toEqual(place(at(els2, 'a-q1')))
    expect(overlapsAny(outer(note), [at(read2, 's3')])).toBe(false)
  })
  it('moves only on reading: read twice, the board is the same, and opening marks nothing changed', () => {
    const once = inExchangeLook(shrunk([below()]), X.convertToExcalidrawElements)
    expect(inExchangeLook(once, X.convertToExcalidrawElements)).toBe(once)
    const again = inExchangeLook(restore(once), X.convertToExcalidrawElements)
    expect(again.map((e) => [e.id, e.x, e.y, e.height])).toEqual(restore(once).map((e) => [e.id, e.x, e.y, e.height]))
    const read = asRead(shrunk([below()]), X.convertToExcalidrawElements, X.restoreElements)
    const version = (els) => els.reduce((n, e) => n + e.version, 0)
    expect(version(X.restoreElements(read, null, { repairBindings: true }))).toBe(version(read))
    expect(place(at(read, 'a-q1'))).toEqual(place(at(once, 'a-q1')))
  })
})
