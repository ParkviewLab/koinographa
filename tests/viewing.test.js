// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A board's view: the zoom and centre point kept and restored on a canvas of
// any size, and the check that a restored view shows something of the drawing.
import { describe, it, expect } from 'vitest'
import { viewOf, scrollFor, restoreFor, showsAnything, sameView, MIN_ZOOM, MAX_ZOOM } from '../src/renderer/src/viewing.js'

const box = (id, x, y, width, height, extra = {}) => ({ id, type: 'rectangle', x, y, width, height, isDeleted: false, ...extra })

describe('the centre and zoom of a view', () => {
  it('is the scene point at the middle of the canvas', () => {
    // At zoom 2 on an 800 x 600 canvas, scrolled so that scene point (0, 0) is at the canvas's top left.
    expect(viewOf({ scrollX: 0, scrollY: 0, zoom: 2, width: 800, height: 600 })).toEqual({ zoom: 2, x: 200, y: 150 })
    // Scrolled by (-100, 50): the scene's origin is at (-200, 100) on the canvas.
    expect(viewOf({ scrollX: -100, scrollY: 50, zoom: 2, width: 800, height: 600 })).toEqual({ zoom: 2, x: 300, y: 100 })
    // No size, no centre.
    expect(viewOf({ scrollX: 0, scrollY: 0, zoom: 1, width: 0, height: 600 })).toBeNull()
  })

  it('is restored with the same point in the middle of a canvas of another size, at the same zoom', () => {
    const view = { zoom: 1.5, x: 1234.5, y: -987.25 }
    for (const size of [{ width: 1200, height: 800 }, { width: 640, height: 480 }, { width: 3000, height: 1300 }]) {
      const s = scrollFor(view, size)
      expect(s.zoom).toBe(1.5)
      // The point is at the canvas's centre.
      expect((view.x + s.scrollX) * s.zoom).toBeCloseTo(size.width / 2, 9)
      expect((view.y + s.scrollY) * s.zoom).toBeCloseTo(size.height / 2, 9)
      // And recording what was restored gives the view back.
      const back = viewOf({ ...s, ...size })
      expect(back.x).toBeCloseTo(view.x, 9)
      expect(back.y).toBeCloseTo(view.y, 9)
      expect(back.zoom).toBe(1.5)
    }
  })

  it('keeps the zoom within the editor’s limits and tells a change of view from none', () => {
    expect(scrollFor({ zoom: 500, x: 0, y: 0 }, { width: 100, height: 100 }).zoom).toBe(MAX_ZOOM)
    expect(scrollFor({ zoom: 0.001, x: 0, y: 0 }, { width: 100, height: 100 }).zoom).toBe(MIN_ZOOM)
    const v = { zoom: 1, x: 10, y: 20 }
    expect(sameView(v, { zoom: 1, x: 10.001, y: 20 })).toBe(true)
    expect(sameView(v, { zoom: 1, x: 11, y: 20 })).toBe(false)
    expect(sameView(v, { zoom: 1.01, x: 10, y: 20 })).toBe(false)
  })
})

describe('whether a view shows anything of the drawing', () => {
  const size = { width: 800, height: 600 }
  const at = (x, y, zoom = 1) => ({ scrollX: -x, scrollY: -y, zoom })

  it('finds a shape wholly or partly in view, and none that is out of it or deleted', () => {
    const els = [box('a', 1000, 1000, 100, 100)]
    expect(showsAnything(els, at(0, 0), size)).toBe(false)
    expect(showsAnything(els, at(900, 900), size)).toBe(true)
    // Only its corner.
    expect(showsAnything(els, at(1090, 1090, 1), size)).toBe(true)
    // Zoomed out far enough to take it in.
    expect(showsAnything(els, at(0, 0, 0.5), size)).toBe(true)
    expect(showsAnything([box('a', 1000, 1000, 100, 100, { isDeleted: true })], at(900, 900), size)).toBe(false)
    expect(showsAnything([], at(0, 0), size)).toBe(false)
  })

  it('measures a line by its points and a turned shape by its turned box', () => {
    const line = { id: 'l', type: 'line', x: 0, y: 0, width: 1500, height: 1500, points: [[0, 0], [1500, 1500]], isDeleted: false }
    expect(showsAnything([line], at(700, 700), { width: 100, height: 100 })).toBe(true)
    expect(showsAnything([line], at(700, 1100), { width: 100, height: 100 })).toBe(false)
    // A long thin bar, turned upright, reaches into a view that its unturned box does not.
    const bar = box('b', 0, 0, 400, 10, { angle: Math.PI / 2 })
    expect(showsAnything([bar], at(190, 150), { width: 20, height: 20 })).toBe(true)
    expect(showsAnything([{ ...bar, angle: 0 }], at(190, 150), { width: 20, height: 20 })).toBe(false)
  })

  it('restores a view with even one shape in it, and otherwise says to fit', () => {
    const els = [box('a', 0, 0, 100, 100), box('far', 5000, 5000, 100, 100)]
    const view = { zoom: 1, x: 50, y: 50 }
    const place = restoreFor(view, size, els)
    expect(place).toEqual({ zoom: 1, scrollX: 350, scrollY: 250 })
    // The drawing changed while the board was closed: the shape in view is gone.
    expect(restoreFor(view, size, [box('a', 0, 0, 100, 100, { isDeleted: true }), box('far', 5000, 5000, 100, 100)])).toBeNull()
    // Nothing saved, or no canvas size to work from.
    expect(restoreFor(null, size, els)).toBeNull()
    expect(restoreFor(view, { width: 0, height: 0 }, els)).toBeNull()
  })

  it('is judged at the canvas size the view is restored at, not the size it was left at', () => {
    const els = [box('a', 1000, 0, 10, 10)]
    // Centre at (0, 0): a small canvas does not reach the shape, a large one does.
    const view = { zoom: 1, x: 0, y: 0 }
    expect(restoreFor(view, { width: 800, height: 600 }, els)).toBeNull()
    expect(restoreFor(view, { width: 2400, height: 600 }, els)).not.toBeNull()
  })
})
