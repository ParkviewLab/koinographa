// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where a dragged tab lands in a bar, and how the other tabs make room.
import { describe, it, expect } from 'vitest'
import { landingIndex, averageWidth, dragLayout } from '../src/renderer/src/tabdrag.js'

const rects = [
  { left: 0, width: 100 },
  { left: 100, width: 100 },
  { left: 200, width: 100 },
]

describe('tab drag layout', () => {
  it('finds the place after each tab whose middle is left of the pointer', () => {
    expect(landingIndex(10, rects)).toBe(0)
    expect(landingIndex(60, rects)).toBe(1)
    expect(landingIndex(250, rects)).toBe(2)
    expect(landingIndex(299, rects)).toBe(3)
    expect(landingIndex(500, [])).toBe(0)
  })
  it('averages the widths', () => {
    expect(averageWidth(rects)).toBe(100)
    expect(averageWidth([])).toBe(0)
  })
  it('opens a gap for a foreign tab at the place it would land', () => {
    const { index, shifts } = dragLayout(160, rects, null, 80)
    expect(index).toBe(2)
    expect(shifts).toEqual([0, 0, 80])
  })
  it('moves a tab of the bar to the gap and closes its old place', () => {
    // tab 0 dragged to after tab 1: lands in slot 2, so final position 1
    const { index, shifts } = dragLayout(160, rects, 0, 100)
    expect(index).toBe(2)
    expect(shifts).toEqual([100, -100, 0])
  })
  it('leaves a tab where it is when dragged over its own place', () => {
    const { shifts } = dragLayout(150, rects, 1, 100)
    expect(shifts).toEqual([0, 0, 0])
  })
  it('lands a tab dragged from the end at the start', () => {
    const { index, shifts } = dragLayout(5, rects, 2, 100)
    expect(index).toBe(0)
    expect(shifts).toEqual([100, 100, -200])
  })
})
