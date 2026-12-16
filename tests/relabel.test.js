// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A relabelled shape's label is measured and placed as Excalidraw does it. The
// measuring is Excalidraw's own convertToExcalidrawElements, with the stand-in
// canvas of tests/helpers/excalidraw.js (a character is 10 wide), so the
// figures are those of the stand-in, not of a real face.
import { describe, it, expect, beforeAll } from 'vitest'
import { loadExcalidraw } from './helpers/excalidraw.js'
import { withRelabel, withFreeText } from '../src/renderer/src/relabel.js'

let X
beforeAll(async () => {
  X = await loadExcalidraw()
})

const made = (skeleton) => X.convertToExcalidrawElements([skeleton], { regenerateIds: false })
const label = (text, extra = {}) => ({ text, fontFamily: 2, fontSize: 20, strokeColor: '#1e1e1e', ...extra })
// The height of one line, as measured.
const oneLine = () => made({ type: 'rectangle', x: 0, y: 0, width: 200, height: 100, label: label('x') }).find((e) => e.type === 'text').height
const byId = (els, id) => els.find((e) => e.id === id)

describe('relabelling a label', () => {
  it('re-measures an arrow label that gets shorter and puts it on the arrow midpoint', () => {
    const els = made({ type: 'arrow', id: 'a1', x: 100, y: 50, width: 400, height: 120, points: [[0, 0], [400, 120]], label: label('MCP · stdio\nboard_read\nboard_change\nboard_answer') })
    const arrow = els.find((e) => e.type === 'arrow')
    const old = els.find((e) => e.type === 'text')
    expect(old.height).toBeGreaterThan(75)
    const out = withRelabel(els, arrow, old.id, 'MCP · HTTP', X.convertToExcalidrawElements)
    const t = byId(out, old.id)
    expect(t).toMatchObject({ text: 'MCP · HTTP', originalText: 'MCP · HTTP', containerId: arrow.id, fontFamily: 2, fontSize: 20 })
    expect(t.height).toBeCloseTo(oneLine(), 5)
    expect(t.height).toBeLessThan(old.height / 3)
    expect(t.width).toBeCloseTo(100, 5)
    // centred on the midpoint of the arrow
    expect(t.x + t.width / 2).toBeCloseTo(100 + 200, 5)
    expect(t.y + t.height / 2).toBeCloseTo(50 + 60, 5)
    expect(t.version).toBeGreaterThan(old.version)
    expect(byId(out, arrow.id)).toBe(arrow)
  })

  it('centres a relabel on the middle of a multi-point arrow as Excalidraw does', () => {
    const els = made({ type: 'arrow', id: 'a2', x: 0, y: 0, width: 200, height: 100, points: [[0, 0], [200, 0], [200, 100]], label: label('one\ntwo\nthree') })
    const arrow = els.find((e) => e.type === 'arrow')
    const old = els.find((e) => e.type === 'text')
    const again = made({ type: 'arrow', id: 'a2', x: 0, y: 0, width: 200, height: 100, points: [[0, 0], [200, 0], [200, 100]], label: label('x') }).find((e) => e.type === 'text')
    const t = byId(withRelabel(els, arrow, old.id, 'x', X.convertToExcalidrawElements), old.id)
    expect({ x: t.x, y: t.y, width: t.width, height: t.height }).toEqual({ x: again.x, y: again.y, width: again.width, height: again.height })
  })

  it('keeps the text as Excalidraw normalises it, and places a curved arrow label as Excalidraw does', () => {
    const els = made({ type: 'arrow', id: 'a3', x: 0, y: 0, width: 400, height: 400, points: [[0, 0], [50, 400], [350, 400], [400, 0]], roundness: { type: 2 }, label: label('one\ntwo') })
    const arrow = els.find((e) => e.type === 'arrow')
    const old = els.find((e) => e.type === 'text')
    const again = made({ type: 'arrow', id: 'a3', x: 0, y: 0, width: 400, height: 400, points: [[0, 0], [50, 400], [350, 400], [400, 0]], roundness: { type: 2 }, label: label('a\r\nb\tc') }).find((e) => e.type === 'text')
    const t = byId(withRelabel(els, arrow, old.id, 'a\r\nb\tc', X.convertToExcalidrawElements), old.id)
    expect(t.originalText).toBe(again.originalText)
    expect(t.originalText).not.toMatch(/[\r\t]/)
    // On the curve's midpoint, where the old label was centred. On this deep
    // curve Excalidraw's own placement varies by up to about two units between
    // conversions, whereas a skeleton without the arrow's roundness puts the
    // label some fifty units off.
    expect(Math.hypot(t.x + t.width / 2 - (old.x + old.width / 2), t.y + t.height / 2 - (old.y + old.height / 2))).toBeLessThan(5)
  })

  it('wraps a long relabel in a small rectangle and makes the rectangle taller', () => {
    const els = made({ type: 'rectangle', id: 'r1', x: 10, y: 20, width: 120, height: 60, label: label('hi') })
    const box = els.find((e) => e.type === 'rectangle')
    const old = els.find((e) => e.type === 'text')
    const text = 'a long label that must wrap in the box'
    const out = withRelabel(els, box, old.id, text, X.convertToExcalidrawElements)
    const b = byId(out, box.id)
    const t = byId(out, old.id)
    expect(t.text).toContain('\n')
    expect(t.text.replace(/\n/g, ' ')).toBe(text)
    expect(t.originalText).toBe(text)
    expect(t.width).toBeLessThanOrEqual(box.width)
    expect(b.height).toBeGreaterThan(box.height)
    expect(b).toMatchObject({ x: 10, y: 20, width: 120 })
    expect(t.height).toBeGreaterThan(old.height)
    expect(t.y + t.height / 2).toBeCloseTo(b.y + b.height / 2, 5)
    expect(t.x + t.width / 2).toBeCloseTo(b.x + b.width / 2, 5)
  })

  it('never makes a shape shorter, and keeps a shorter label centred in it', () => {
    const els = made({ type: 'ellipse', id: 'e1', x: 0, y: 0, width: 200, height: 160, label: label('one\ntwo\nthree\nfour') })
    const shape = els.find((e) => e.type === 'ellipse')
    const old = els.find((e) => e.type === 'text')
    const out = withRelabel(els, shape, old.id, 'ok', X.convertToExcalidrawElements)
    const t = byId(out, old.id)
    expect(byId(out, shape.id).height).toBe(160)
    expect(t.height).toBeCloseTo(oneLine(), 5)
    // Excalidraw's own placing in an ellipse is off the exact centre by a fraction.
    expect(t.y + t.height / 2).toBeCloseTo(80, 0)
    expect(t.x + t.width / 2).toBeCloseTo(100, 0)
  })

  it('keeps the text own colour and face, and replaces only the text where the new one is empty', () => {
    const els = made({ type: 'diamond', id: 'd1', x: 0, y: 0, width: 200, height: 160, label: label('a', { strokeColor: '#e03131', fontFamily: 3 }) })
    const shape = els.find((e) => e.type === 'diamond')
    const old = els.find((e) => e.type === 'text')
    const t = byId(withRelabel(els, shape, old.id, 'bb', X.convertToExcalidrawElements), old.id)
    expect(t).toMatchObject({ strokeColor: '#e03131', fontFamily: 3, text: 'bb' })
    const blank = byId(withRelabel(els, shape, old.id, '', X.convertToExcalidrawElements), old.id)
    expect(blank).toMatchObject({ text: '', originalText: '', width: old.width, height: old.height, x: old.x, y: old.y })
  })
})

describe('rewording free text', () => {
  it('measures the new text in its own face and size, and keeps its id and place', () => {
    const [t] = X.convertToExcalidrawElements([{ type: 'text', id: 'q1', x: 40, y: 60, text: 'Which layout?', fontFamily: 2, fontSize: 20, strokeColor: '#f7f0d2' }], { regenerateIds: false })
    const other = { id: 'r', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, version: 1 }
    const out = withFreeText([t, other], t, 'Decided: the grid\nwith two columns', X.convertToExcalidrawElements)
    const n = byId(out, 'q1')
    expect(n).toMatchObject({ id: 'q1', x: 40, y: 60, text: 'Decided: the grid\nwith two columns', originalText: 'Decided: the grid\nwith two columns', fontFamily: 2, fontSize: 20, strokeColor: '#f7f0d2', containerId: null })
    expect(n.width).toBeCloseTo(170, 5)
    expect(n.height).toBeCloseTo(2 * t.height, 5)
    expect(n.version).toBeGreaterThan(t.version)
    expect(byId(out, 'r')).toBe(other)
  })
})

describe('rewording free text, refused and wrapped', () => {
  it('refuses an empty text, which is removed rather than emptied', () => {
    const [t] = X.convertToExcalidrawElements([{ type: 'text', id: 'f', x: 0, y: 0, text: 'x', fontFamily: 2, fontSize: 20 }], { regenerateIds: false })
    expect(withFreeText([t], t, '  ', X.convertToExcalidrawElements)).toBeNull()
  })
  it('keeps the width of a text of a fixed width, wrapping the new text within it', () => {
    const [made] = X.convertToExcalidrawElements([{ type: 'text', id: 'w', x: 10, y: 20, text: 'short', fontFamily: 2, fontSize: 20 }], { regenerateIds: false })
    const t = { ...made, width: 100, autoResize: false }
    const n = byId(withFreeText([t], t, 'one two three four', X.convertToExcalidrawElements), 'w')
    expect(n).toMatchObject({ x: 10, y: 20, width: 100, originalText: 'one two three four', autoResize: false })
    expect(n.text.split('\n').length).toBeGreaterThan(1)
    expect(Math.max(...n.text.split('\n').map((l) => l.length * 10))).toBeLessThanOrEqual(100)
    expect(n.height).toBeGreaterThan(t.height)
  })
})
