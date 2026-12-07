// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { offStyle, straighten, bump, tag, tagged, INK, NORMAL_FONT } from '../src/renderer/src/look.js'
import { armSide, armGeometry, asLine, tipOf, orphanedExchanges, draftNoticeHolds, shapeName } from '../src/renderer/src/questions.js'

describe('the board’s look', () => {
  it('brings rough lines, black ink and other faces to the board’s one look, as a new version', () => {
    const rough = { id: 'r', type: 'rectangle', roughness: 1, strokeColor: '#1e1e1e', version: 3 }
    const text = { id: 't', type: 'text', fontFamily: 1, strokeColor: '#e03131', version: 1 }
    const plain = { id: 'p', type: 'ellipse', roughness: 0, strokeColor: INK, version: 2 }
    expect([rough, text, plain].map(offStyle)).toEqual([true, true, false])
    const [r, t, p] = straighten([rough, text, plain])
    expect(r).toMatchObject({ roughness: 0, strokeColor: INK, version: 4 })
    // A colour the person chose is kept.
    expect(t).toMatchObject({ fontFamily: NORMAL_FONT, strokeColor: '#e03131', version: 2 })
    expect(p).toBe(plain)
  })
  it('bumps an element’s version when the app changes it', () => {
    const e = bump({ id: 'a', version: 1, x: 0 }, { x: 5 })
    expect(e).toMatchObject({ id: 'a', version: 2, x: 5 })
    expect(Number.isInteger(e.versionNonce)).toBe(true)
  })
  it('tags the pieces of an exchange under Koinographa’s name, and reads garnet-scoping’s', () => {
    expect(tagged({ role: 'question' })).toEqual({ customData: { koinographa: { role: 'question' } } })
    expect(tag({ customData: { koinographa: { role: 'arm' } } })).toEqual({ role: 'arm' })
    expect(tag({ customData: { garnet: { role: 'answer' } } })).toEqual({ role: 'answer' })
    expect(tag({ id: 'plain' })).toBeNull()
    expect(tag(null)).toBeNull()
  })
})

describe('a question’s balloon', () => {
  const r = { x: 0, y: 0, width: 200, height: 80 }
  it('leaves by the side facing its tip, and has none when the tip is inside', () => {
    expect(armSide(r, { x: 100, y: 300 })).toBe('bottom')
    expect(armSide(r, { x: 500, y: 40 })).toBe('right')
    expect(armSide(r, { x: -300, y: 40 })).toBe('left')
    expect(armSide(r, { x: 100, y: -200 })).toBe('top')
    expect(armSide(r, { x: 100, y: 40 })).toBeNull()
    expect(armGeometry(r, { x: 100, y: 40 })).toBeNull()
  })
  it('draws the arm from the balloon’s edge to its tip', () => {
    const tip = { x: 100, y: 300 }
    const geo = armGeometry(r, tip)
    expect(geo.side).toBe('bottom')
    expect(geo.sides[1]).toEqual(tip)
    expect(geo.sides[0].y).toBe(80)
    expect(geo.wedge).toHaveLength(4)
    expect(geo.wedge[0]).toEqual(geo.wedge[3])
    expect(asLine(geo.sides)).toMatchObject({ x: geo.sides[0].x, y: 80, points: [[0, 0], [tip.x - geo.sides[0].x, 220], [24, 0]] })
  })
  it('points at a place on its shape, at the edge of the answer it follows, or at a point', () => {
    const shape = { x: 100, y: 100, width: 100, height: 50 }
    expect(tipOf({ fx: 0.5, fy: 0.5 }, shape, r)).toEqual({ x: 150, y: 125 })
    const edge = tipOf({ edge: true }, shape, { x: 100, y: 300, width: 100, height: 50 })
    expect(edge).toEqual({ x: 150, y: 150 })
    expect(tipOf({ x: 7, y: 9 }, null, r)).toEqual({ x: 7, y: 9 })
  })
})

describe('an exchange that has lost a piece', () => {
  const k = (id, data, more = {}) => ({ id, customData: { koinographa: data }, ...more })
  // A question, its arm and tip, its answer and the link between them, as a
  // drawing read from disk holds them: the link, a line, has no bindings.
  const exchange = (link = { role: 'link', exchange: 'x1', qid: 'q1' }) => [
    k('b-q1', { role: 'question', qid: 'q1', exchange: 'x1' }),
    k('b-q1-sides', { role: 'arm', of: 'b-q1', exchange: 'x1' }),
    k('b-q1-tip', { role: 'tip', of: 'b-q1', exchange: 'x1' }),
    k('a-q1', { role: 'answer', qid: 'q1', exchange: 'x1' }),
    k('l1', link, { type: 'line', startBinding: null, endBinding: null }),
  ]

  it('keeps an answered exchange whose link has lost its bindings, as every link read from disk has', () => {
    expect([...orphanedExchanges(exchange())]).toEqual([])
    expect([...orphanedExchanges(exchange({ role: 'link', exchange: 'x1' }))]).toEqual([])
  })

  it('removes the exchange when the answer, or the question, is gone', () => {
    expect([...orphanedExchanges(exchange().filter((e) => e.id !== 'a-q1'))]).toEqual(['x1'])
    expect([...orphanedExchanges(exchange().filter((e) => e.id !== 'b-q1'))]).toEqual(['x1'])
    expect([...orphanedExchanges(exchange({ role: 'link', exchange: 'x1' }).filter((e) => e.id !== 'a-q1'))]).toEqual(['x1'])
  })

  it('leaves alone what belongs to no exchange', () => {
    expect([...orphanedExchanges([{ id: 'r1' }, { id: 'l2', type: 'line', startBinding: null, endBinding: null }])]).toEqual([])
  })
})

describe('the notice about a draft question', () => {
  it('holds only whilst a question is a draft', () => {
    expect(draftNoticeHolds([{ status: 'draft' }, { status: 'open' }])).toBe(true)
    expect(draftNoticeHolds([{ status: 'open' }, { status: 'answered' }])).toBe(false)
    expect(draftNoticeHolds(undefined)).toBe(false)
  })
})

describe('naming a shape for the person', () => {
  it('uses the label, trimmed, else the kind, never an id', () => {
    expect(shapeName('rectangle', ' Plan\nA ')).toBe('"Plan A"')
    expect(shapeName('ellipse', 'x'.repeat(100))).toBe('"' + 'x'.repeat(39) + '…"')
    expect(shapeName('ellipse', '')).toBe('an ellipse')
    expect(shapeName('arrow')).toBe('an arrow')
    expect(shapeName('mystery')).toBe('a shape')
  })
})
