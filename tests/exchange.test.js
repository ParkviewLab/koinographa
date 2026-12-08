// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Questions and answers as elements: their order, the note that grows and is
// moved, a tip whose target is gone, the colours an agent gives; with
// Excalidraw's own `restoreElements` and `convertToExcalidrawElements`.
import { describe, it, expect, beforeAll } from 'vitest'
import { loadExcalidraw } from './helpers/excalidraw.js'
import { balloonPath, asLine, exchangeChanges, withExchangeLook, orderPieces, orphanedExchanges, moveAnswer, tipPoint, isPiece, inExchangeLook, asRead, balloonBox, NOTE_OUTSET, HANDLE, withGrownNotesClear } from '../src/renderer/src/questions.js'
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
  const long = 'Agent: ' + 'the answer runs on '.repeat(12).trim()
  // An exchange as a board made before the faces kept it, `oy` lower than the
  // first, with a long answer, its arm pointing up and to the left, clear of
  // the note. The first keeps the ids of oldExchange; another is named by `qid`.
  function exchangeAt(qid, oy) {
    const ren = (id) => (qid === 'q1' ? id : ({ 'b-q1': `b-${qid}`, t1: `${qid}t1`, t2: `${qid}t2`, 'a-q1': `a-${qid}`, l1: `${qid}l1`, 'b-q1-wedge': `b-${qid}-wedge`, 'b-q1-sides': `b-${qid}-sides`, 'b-q1-tip': `b-${qid}-tip` })[id] ?? id)
    const bind = (b) => (b ? { ...b, elementId: ren(b.elementId) } : b)
    return oldExchange({ target: null })
      .filter((e) => e.id !== 's1')
      .map((e) => {
        const g = tag(e)
        const out = { ...e, id: ren(e.id), y: e.y + oy, containerId: e.containerId ? ren(e.containerId) : e.containerId, boundElements: (e.boundElements ?? []).map((x) => ({ ...x, id: ren(x.id) })), startBinding: bind(e.startBinding), endBinding: bind(e.endBinding) }
        out.customData = { koinographa: { ...g, exchange: qid === 'q1' ? 'x1' : `x-${qid}`, ...(g.qid ? { qid } : {}), ...(g.of ? { of: ren(g.of) } : {}), ...(g.role === 'question' ? { tip: { x: -150, y: 40 + oy } } : {}) } }
        if (e.id === 'b-q1-tip') Object.assign(out, { x: -156, y: 34 + oy })
        if (e.id === 't2') Object.assign(out, { text: long, originalText: long })
        return out
      })
  }
  // A board read once with those exchanges; then each note as a stand-in face
  // had left it, 70 tall, with `extra` shapes added.
  function shrunk(extra = [], exchanges = [['q1', 0]]) {
    const once = inExchangeLook(restore(exchanges.flatMap(([qid, oy]) => exchangeAt(qid, oy))), X.convertToExcalidrawElements)
    const notes = new Map(once.filter((e) => tag(e)?.role === 'answer').map((e) => [e.id, e]))
    const stale = once.map((e) => (notes.has(e.id) ? { ...e, height: 70 } : notes.has(e.containerId) ? { ...e, text: long, width: e.width * 0.6, height: 50, y: notes.get(e.containerId).y + 10 } : e))
    return restore([...stale, ...extra])
  }
  // What the board's updateArms would change on opening: a tip handle that is
  // not where its arm reaches, or a piece not in its look.
  const armsSettled = (els) => {
    const live = els.filter((e) => !e.isDeleted)
    const byId = new Map(live.map((e) => [e.id, e]))
    for (const b of live.filter((e) => tag(e)?.role === 'question')) {
      const h = byId.get(`${b.id}-tip`)
      const p = tipPoint(b, byId)
      if (h && p && (Math.abs(h.x + HANDLE / 2 - p.x) > 0.5 || Math.abs(h.y + HANDLE / 2 - p.y) > 0.5)) return false
    }
    return exchangeChanges(live).size === 0
  }
  // A follow-up of q1 at (x, y), its arm and handle pointing at the note's
  // edge where they stood before the note grew (they are put right as read).
  function followUp(x, y, tipAt) {
    const b2 = { ...shape('b-q2', x, y, 240, 70), boundElements: [{ id: 't3', type: 'text' }], customData: { koinographa: { role: 'question', qid: 'q2', exchange: 'x1', follows: 'q1', tip: { target: 'a-q1', edge: true } } } }
    const t3 = { ...at(oldExchange(), 't1'), id: 't3', x: x + 10, y: y + 20, containerId: 'b-q2', customData: { koinographa: { role: 'question-text', exchange: 'x1' } } }
    const arm = { ...at(oldExchange(), 'b-q1-wedge'), id: 'b-q2-wedge', x: x + 120, y: y - 14, points: [[0, 0], [tipAt.x - x - 120, tipAt.y - y + 14]], width: Math.abs(tipAt.x - x - 120), height: Math.abs(tipAt.y - y + 14), customData: { koinographa: { role: 'arm', of: 'b-q2', exchange: 'x1' } } }
    const handle = { ...at(oldExchange(), 'b-q1-tip'), id: 'b-q2-tip', x: tipAt.x - HANDLE / 2, y: tipAt.y - HANDLE / 2, customData: { koinographa: { role: 'tip', of: 'b-q2', exchange: 'x1' } } }
    return [b2, t3, arm, { ...arm, id: 'b-q2-sides' }, handle]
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
    const els = shrunk(followUp(100, 800, { x: 230, y: 280 }))
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    expect(at(read, 'a-q1').height).toBeGreaterThan(at(els, 'a-q1').height)
    expect(place(at(read, 'a-q1'))).toEqual(place(at(els, 'a-q1')))
    // the handle is put at the grown note's foot, where the arm now reaches
    const h = at(read, 'b-q2-tip')
    expect(h.y + HANDLE / 2).toBeCloseTo(at(read, 'a-q1').y + at(read, 'a-q1').height)
    expect(armsSettled(read)).toBe(true)
  })
  it('takes a follow-up\'s tip handle with it when it moves, leaving the board nothing to change', () => {
    const els = shrunk([below(), ...followUp(900, 250, { x: 360, y: 250 })])
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    const note = at(read, 'a-q1')
    expect(place(note)).not.toEqual(place(at(els, 'a-q1')))
    const byId = new Map(read.filter((e) => !e.isDeleted).map((e) => [e.id, e]))
    const p = tipPoint(at(read, 'b-q2'), byId)
    // the follow-up's arm, which follows the note, does not keep it from the
    // nearest place, to the right of its balloon, across where that arm ran
    const bb = balloonBox(at(read, 'b-q1'))
    expect(note.x - O.left).toBeCloseTo(bb.x + bb.width + MARGIN)
    // the tip is on the moved note's edge, and the handle on the tip
    expect(p.x).toBeCloseTo(note.x + note.width)
    expect(at(read, 'b-q2-tip').x + HANDLE / 2).toBeCloseTo(p.x)
    expect(at(read, 'b-q2-tip').y + HANDLE / 2).toBeCloseTo(p.y)
    expect(armsSettled(read)).toBe(true)
    expect(inExchangeLook(read, X.convertToExcalidrawElements)).toBe(read)
  })
  it('stays when, grown, it meets more of a long line it already stood beside', () => {
    // a vertical line 5 units right of the note's outline, from y 150 to 650
    const right = at(shrunk(), 'a-q1').x + at(shrunk(), 'a-q1').width + O.right + 5
    const line = { ...base, id: 'v1', type: 'line', x: right, y: 150, points: [[0, 0], [0, 500]], width: 0, height: 500, strokeColor: INK, backgroundColor: 'transparent' }
    const els = shrunk([line])
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    expect(at(read, 'a-q1').height).toBeGreaterThan(at(els, 'a-q1').height)
    expect(place(at(read, 'a-q1'))).toEqual(place(at(els, 'a-q1')))
  })
  it('takes the bound end of a person\'s arrow with it', () => {
    // an arrow from a shape lower left to the note's foot, bound at both ends
    const from = { ...shape('s4', -400, 600, 100, 60), boundElements: [{ id: 'ar', type: 'arrow' }] }
    const arrow = { ...base, id: 'ar', type: 'arrow', x: -300, y: 620, points: [[0, 0], [200, -100], [430, -330]], width: 430, height: 330, strokeColor: INK, backgroundColor: 'transparent', startBinding: { elementId: 's4', focus: 0, gap: 4 }, endBinding: { elementId: 'a-q1', focus: 0, gap: 4 }, startArrowhead: null, endArrowhead: 'arrow' }
    const els = shrunk([below(), from, arrow])
    const before = at(els, 'ar')
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    const dx = at(read, 'a-q1').x - at(els, 'a-q1').x
    const dy = at(read, 'a-q1').y - at(els, 'a-q1').y
    expect(Math.hypot(dx, dy)).toBeGreaterThan(10)
    const a = at(read, 'ar')
    const scene = (e) => e.points.map((q) => [e.x + q[0], e.y + q[1]])
    const [s0, s1, s2] = scene(before)
    const [r0, r1, r2] = scene(a)
    // the start and the middle stay, the end moves with the note
    expect(r0[0]).toBeCloseTo(s0[0])
    expect(r0[1]).toBeCloseTo(s0[1])
    expect(r1[0]).toBeCloseTo(s1[0])
    expect(r1[1]).toBeCloseTo(s1[1])
    expect(r2[0]).toBeCloseTo(s2[0] + dx)
    expect(r2[1]).toBeCloseTo(s2[1] + dy)
    expect(a.points[0]).toEqual([0, 0])
    expect(a.width).toBeCloseTo(Math.max(...a.points.map((q) => q[0])) - Math.min(...a.points.map((q) => q[0])))
    expect(a.height).toBeCloseTo(Math.max(...a.points.map((q) => q[1])) - Math.min(...a.points.map((q) => q[1])))
    expect(a.endBinding.elementId).toBe('a-q1')
    expect(place(at(read, 's4'))).toEqual(place(at(els, 's4')))
  })
  it('moves several grown notes at once, each clear of the others', () => {
    const els = shrunk([below(), shape('s5', 100, 912, 200, 60)], [['q1', 0], ['q2', 600]])
    const read = inExchangeLook(els, X.convertToExcalidrawElements)
    const n1 = at(read, 'a-q1')
    const n2 = at(read, 'a-q2')
    expect(place(n1)).not.toEqual(place(at(els, 'a-q1')))
    expect(place(n2)).not.toEqual(place(at(els, 'a-q2')))
    expect(overlapsAny(outer(n1), [outer(n2)], MARGIN)).toBe(false)
    expect(overlapsAny(outer(n1), [at(read, 's2'), at(read, 's5')])).toBe(false)
    expect(overlapsAny(outer(n2), [at(read, 's2'), at(read, 's5')])).toBe(false)
    expect(armsSettled(read)).toBe(true)
    expect(inExchangeLook(read, X.convertToExcalidrawElements)).toBe(read)
  })
  it('counts another grown note that has no outline yet by the box round its outline', () => {
    const k2 = (d) => ({ customData: { koinographa: d } })
    const el = (id, x, y, width, height, d) => ({ ...base, id, type: 'rectangle', x, y, width, height, strokeColor: INK, backgroundColor: 'transparent', ...(d ? k2(d) : {}) })
    const before = [
      el('b-q1', 60, 100, 240, 70, { role: 'question', qid: 'q1', exchange: 'x1' }),
      el('a-q1', 100, 210, 260, 70, { role: 'answer', qid: 'q1', exchange: 'x1' }),
      el('s2', 100, 400, 200, 60),
      el('b-q2', 2000, 100, 240, 70, { role: 'question', qid: 'q2', exchange: 'x2' }),
      // the second note's rectangle stands 24 below the place right of q1's
      // balloon, its outline 2 below it
      el('a-q2', 400, 444, 260, 70, { role: 'answer', qid: 'q2', exchange: 'x2' }),
    ]
    const after = before.map((e) => (e.id.startsWith('a-') ? { ...e, height: 300 } : e))
    const out = withGrownNotesClear(before, after)
    const n1 = at(out, 'a-q1')
    expect(place(n1)).not.toEqual({ x: 100, y: 210 })
    expect(place(at(out, 'a-q2'))).toEqual({ x: 400, y: 444 })
    expect(overlapsAny(outer(n1), [outer(at(out, 'a-q2'))], MARGIN)).toBe(false)
    expect(overlapsAny(outer(n1), [at(out, 's2')])).toBe(false)
  })
  it('on an old board with no outline, moves the note and draws its outline at the new place', () => {
    const old = restore([...exchangeAt('q1', 0), below()])
    expect(old.some((e) => e.id === 'a-q1-wedge')).toBe(false)
    const read = inExchangeLook(old, X.convertToExcalidrawElements)
    const note = at(read, 'a-q1')
    expect(note.height).toBeGreaterThan(150)
    expect(place(note)).not.toEqual(place(at(old, 'a-q1')))
    expect(overlapsAny(outer(note), [at(read, 's2')])).toBe(false)
    expect(at(read, 'l1').isDeleted).toBe(true)
    expect(at(read, 'a-q1-sides').x).toBeLessThan(note.x)
    expect(armsSettled(read)).toBe(true)
    expect(inExchangeLook(read, X.convertToExcalidrawElements)).toBe(read)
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
