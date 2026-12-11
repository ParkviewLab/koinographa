// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where a window opens at start: its recorded size and place brought onto a
// screen attached now, and the size alone under Wayland.
import { describe, it, expect } from 'vitest'
import { recordBounds, windowOptions, onAScreen, DEFAULT_SIZE } from '../src/main/windowplace.js'

const primary = { x: 0, y: 25, width: 1440, height: 875 }
const second = { x: 1440, y: 0, width: 1920, height: 1080 }

describe('the bounds a window is recorded with', () => {
  it('are its normal bounds, rounded, with the size alone under Wayland', () => {
    const normal = { x: 10.4, y: 20.6, width: 900.2, height: 700.7 }
    expect(recordBounds(normal)).toEqual({ x: 10, y: 21, width: 900, height: 701 })
    // Under Wayland the position reported is 0,0 or invented, and is never kept.
    expect(recordBounds({ x: 0, y: 0, width: 900, height: 700 }, { wayland: true })).toEqual({ width: 900, height: 700 })
    expect(recordBounds(null)).toBeNull()
    expect(recordBounds({ width: NaN, height: 5 })).toBeNull()
  })
})

describe('where a window opens', () => {
  const ctx = { workAreas: [primary, second], primary }

  it('is where it was left when that lies on a screen attached now', () => {
    expect(windowOptions({ x: 100, y: 100, width: 800, height: 600 }, ctx)).toEqual({ x: 100, y: 100, width: 800, height: 600 })
    // On the second screen.
    expect(windowOptions({ x: 1700, y: 50, width: 800, height: 600 }, ctx)).toEqual({ x: 1700, y: 50, width: 800, height: 600 })
    // Partly off the screen, but with enough of it on to be reached.
    expect(windowOptions({ x: -300, y: 100, width: 800, height: 600 }, ctx)).toEqual({ x: -300, y: 100, width: 800, height: 600 })
  })

  it('is the primary screen, at its size, when the screen it was on is gone', () => {
    const left = { workAreas: [primary], primary }
    expect(windowOptions({ x: 1700, y: 50, width: 800, height: 600 }, left)).toEqual({ x: 320, y: 163, width: 800, height: 600 })
    // Only a sliver on screen is as good as none.
    expect(windowOptions({ x: 1420, y: 100, width: 800, height: 600 }, left)).toEqual({ x: 320, y: 163, width: 800, height: 600 })
    expect(onAScreen({ x: 1420, y: 100, width: 800, height: 600 }, [primary])).toBe(false)
  })

  it('is the whole work area of the primary screen when its size does not fit there', () => {
    const left = { workAreas: [primary], primary }
    expect(windowOptions({ x: 1700, y: 50, width: 1900, height: 1000 }, left)).toEqual(primary)
    expect(windowOptions({ x: 1700, y: 50, width: 800, height: 1000 }, left)).toEqual(primary)
  })

  it('is the size alone under Wayland, whatever position is recorded', () => {
    expect(windowOptions({ x: 100, y: 100, width: 800, height: 600 }, { ...ctx, wayland: true })).toEqual({ width: 800, height: 600 })
    expect(windowOptions({ width: 800, height: 600 }, ctx)).toEqual({ width: 800, height: 600 })
  })

  it('is the default size, placed by the system, when nothing is recorded', () => {
    expect(windowOptions(null, ctx)).toEqual(DEFAULT_SIZE)
    expect(windowOptions({ x: 'a', y: 1 }, ctx)).toEqual(DEFAULT_SIZE)
  })
})
