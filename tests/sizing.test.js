// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The size of what an agent adds.
import { describe, it, expect } from 'vitest'
import { shapeSize, imageSize } from '../src/renderer/src/sizing.js'
import { TOOLS } from '../src/main/mcp/tools.js'

const DEF = { width: 180, height: 80 }

describe('sizes of added items', () => {
  it('keeps the defaults when neither side is given', () => {
    expect(shapeSize({}, DEF)).toEqual({ ...DEF, notes: [] })
  })
  it('takes either side or both, ignoring nonsense', () => {
    expect(shapeSize({ width: 100 }, DEF)).toMatchObject({ width: 100, height: 80 })
    expect(shapeSize({ height: 100 }, DEF)).toMatchObject({ width: 180, height: 100 })
    expect(shapeSize({ width: 100, height: 100 }, DEF)).toMatchObject({ width: 100, height: 100 })
    expect(shapeSize({ width: -5, height: 'x' }, DEF)).toMatchObject(DEF)
  })
  it('scales an image by one side, or draws it as given when both are', () => {
    expect(imageSize(1000, 500, {}, 480)).toMatchObject({ width: 480, height: 240 })
    expect(imageSize(100, 50, {}, 480)).toMatchObject({ width: 100, height: 50 })
    expect(imageSize(1000, 500, { width: 200 }, 480)).toMatchObject({ width: 200, height: 100 })
    expect(imageSize(1000, 500, { height: 100 }, 480)).toMatchObject({ width: 200, height: 100 })
    expect(imageSize(1000, 500, { width: 300, height: 300 }, 480)).toMatchObject({ width: 300, height: 300 })
  })
  it('cuts a side to 20000 and says so, and says a value it does not take', () => {
    const big = shapeSize({ width: 1e12, height: 5 }, DEF)
    expect(big).toMatchObject({ width: 20000, height: 5 })
    expect(big.notes).toEqual(['width 1000000000000 was cut to 20000, the longest a side may be'])
    const bad = shapeSize({ width: 0, height: '9' }, DEF)
    expect(bad).toMatchObject(DEF)
    expect(bad.notes).toEqual(['width 0 was not taken: it must be a number above 0', 'height "9" was not taken: it must be a number above 0'])
    const img = imageSize(1000, 500, { width: 1e9 }, 480)
    expect(img.width).toBe(20000)
    expect(img.height).toBe(10000)
    expect(img.notes).toHaveLength(1)
    expect(imageSize(1000, 500, {}, 480).notes).toEqual([])
  })
  it('says in the tool that height is accepted', () => {
    const add = TOOLS.find((t) => t.name === 'board_change').inputSchema.properties.add.description
    expect(add).toContain('height?')
    expect(add).toContain('circle or a square')
    expect(add).toContain('20000')
  })
})
