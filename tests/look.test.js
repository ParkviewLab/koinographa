// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { offStyle, straighten, bump, tag, tagged, INK, NORMAL_FONT } from '../src/renderer/src/look.js'
import { armSide, armGeometry, asLine, tipOf } from '../src/renderer/src/questions.js'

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
