// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The size of what an agent adds.
import { describe, it, expect } from 'vitest'
import { shapeSize, imageSize } from '../src/renderer/src/sizing.js'
import { TOOLS } from '../src/plugin/tools.js'

const DEF = { width: 180, height: 80 }

describe('sizes of added items', () => {
  it('keeps the defaults when neither side is given', () => {
    expect(shapeSize({}, DEF)).toEqual(DEF)
  })
  it('takes either side or both, ignoring nonsense', () => {
    expect(shapeSize({ width: 100 }, DEF)).toEqual({ width: 100, height: 80 })
    expect(shapeSize({ height: 100 }, DEF)).toEqual({ width: 180, height: 100 })
    expect(shapeSize({ width: 100, height: 100 }, DEF)).toEqual({ width: 100, height: 100 })
    expect(shapeSize({ width: -5, height: 'x' }, DEF)).toEqual(DEF)
  })
  it('scales an image by one side, or draws it as given when both are', () => {
    expect(imageSize(1000, 500, {}, 480)).toEqual({ width: 480, height: 240 })
    expect(imageSize(100, 50, {}, 480)).toEqual({ width: 100, height: 50 })
    expect(imageSize(1000, 500, { width: 200 }, 480)).toEqual({ width: 200, height: 100 })
    expect(imageSize(1000, 500, { height: 100 }, 480)).toEqual({ width: 200, height: 100 })
    expect(imageSize(1000, 500, { width: 300, height: 300 }, 480)).toEqual({ width: 300, height: 300 })
  })
  it('says in the tool that height is accepted', () => {
    const add = TOOLS.find((t) => t.name === 'board_change').inputSchema.properties.add.description
    expect(add).toContain('height?')
    expect(add).toContain('circle or a square')
  })
})
