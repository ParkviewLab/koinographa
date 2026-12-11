// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A board's view: the zoom and centre point kept and restored on a canvas of
// any size, and the check that a restored view shows something of the drawing.
import { describe, it, expect } from 'vitest'
import { viewOf, scrollFor, restoreFor, showsAnything, sameView, newTracker, nextView, settleFit, MIN_ZOOM, MAX_ZOOM } from '../src/renderer/src/viewing.js'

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

  it('turns every piece of a stroke or a many-pointed line about the element’s centre', () => {
    // A horizontal stroke of 400 units, turned a quarter turn about its centre, stands upright at x of about 200.
    const stroke = { id: 's', type: 'freedraw', x: 0, y: 0, width: 400, height: 1, points: [[0, 0], [100, 0], [200, 0], [300, 0], [400, 0]], angle: Math.PI / 2, isDeleted: false }
    const around = { width: 20, height: 20 }
    expect(showsAnything([stroke], at(190, 150), around)).toBe(true)
    expect(showsAnything([stroke], at(190, -190), around)).toBe(true)
    expect(showsAnything([stroke], at(350, 0), around)).toBe(false)
    // Unturned, it lies along y of about 0 instead.
    expect(showsAnything([{ ...stroke, angle: 0 }], at(190, 150), around)).toBe(false)
    expect(showsAnything([{ ...stroke, angle: 0 }], at(350, -10), around)).toBe(true)
  })

  it('turns a stroke drawn leftwards about the centre of its points, as Excalidraw does', () => {
    // Drawn from x 0 to x -400, turned a quarter turn about x -200, it stands upright there.
    const stroke = { id: 'l', type: 'freedraw', x: 0, y: 0, width: 400, height: 1, points: [[0, 0], [-100, 0], [-200, 0], [-300, 0], [-400, 0]], angle: Math.PI / 2, isDeleted: false }
    const around = { width: 20, height: 20 }
    expect(showsAnything([stroke], at(-210, 150), around)).toBe(true)
    expect(showsAnything([stroke], at(-210, -190), around)).toBe(true)
    // Turned about x + width / 2 it would stand at x 200 instead, where nothing is.
    expect(showsAnything([stroke], at(190, -410), around)).toBe(false)
    expect(showsAnything([stroke], at(190, 150), around)).toBe(false)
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

describe('what is done at each state of the canvas', () => {
  const els = [box('a', 0, 0, 100, 100)]
  const saved = { zoom: 1, x: 50, y: 50 }
  const state = (scrollX, scrollY, zoom, width, height) => ({ scrollX, scrollY, zoom, width, height })

  it('puts a saved view in place once the canvas has a size, and reports nothing', () => {
    const r = nextView(newTracker(saved), state(0, 0, 1, 800, 600), els)
    expect(r.move).toEqual({ scrollX: 350, scrollY: 250, zoom: 1 })
    expect(r.fit).toBe(false)
    expect(r.report).toBeNull()
    expect(r.track.pending).toBeNull()
    // Seen again as put in place: nothing to do, nothing to tell.
    const again = nextView(r.track, state(350, 250, 1, 800, 600), els)
    expect(again).toMatchObject({ move: null, fit: false, report: null })
  })

  it('does not move a view already in place from the first frame', () => {
    const r = nextView(newTracker(saved), state(350, 250, 1, 800, 600), els)
    expect(r).toMatchObject({ move: null, fit: false, report: null })
  })

  it('waits while the canvas has no size, and is not fitted for want of one', () => {
    const t = newTracker(saved)
    const r = nextView(t, state(0, 0, 1, 0, 0), els)
    expect(r).toMatchObject({ move: null, fit: false, report: null })
    expect(r.track).toBe(t)
    const later = nextView(r.track, state(0, 0, 1, 800, 600), els)
    expect(later.move).toEqual({ scrollX: 350, scrollY: 250, zoom: 1 })
  })

  it('fits when the saved view shows nothing of the drawing, at the size the canvas has', () => {
    const r = nextView(newTracker({ zoom: 1, x: 9000, y: 9000 }), state(0, 0, 1, 800, 600), els)
    expect(r).toMatchObject({ fit: true, move: null, report: null })
    // Frames before the fit is drawn are not reported.
    expect(nextView(r.track, state(0, 0, 1, 800, 600), els)).toMatchObject({ fit: false, move: null, report: null })
    // The fit, once drawn, sets what later views are compared with, and is not reported.
    const fitted = settleFit(r.track, state(-20, -10, 4, 800, 600), r.track.fitting.token)
    expect(nextView(fitted, state(-20, -10, 4, 800, 600), els)).toMatchObject({ fit: false, move: null, report: null })
    expect(nextView(fitted, state(-30, -10, 4, 800, 600), els).report).not.toBeNull()
  })

  it('with no view saved, fits at the first frame with a size, then reports the first pan', () => {
    const t = newTracker()
    // No size yet (a tab opened behind another): nothing is done.
    expect(nextView(t, state(0, 0, 1, 0, 0), els)).toMatchObject({ fit: false, move: null, report: null })
    const first = nextView(t, state(-20, -10, 2, 800, 600), els)
    expect(first).toMatchObject({ fit: true, move: null, report: null })
    const fitted = settleFit(first.track, state(-20, -10, 2, 800, 600), first.track.fitting.token)
    const panned = nextView(fitted, state(-120, -10, 2, 800, 600), els)
    expect(panned.report).toEqual(viewOf({ scrollX: -120, scrollY: -10, zoom: 2, width: 800, height: 600 }))
    expect(panned.track.fitting).toBeNull()
    // A change that does not move the view is not one.
    expect(nextView(panned.track, state(-120, -10, 2, 800, 600), els).report).toBeNull()
  })

  it('fits a fitted board again when its canvas grows before the first pan, and reports none of it', () => {
    const first = nextView(newTracker(), state(-20, -10, 2, 800, 600), els)
    let t = settleFit(first.track, state(-20, -10, 2, 800, 600), first.track.fitting.token)
    // The window becomes full screen: the canvas grows with the scroll unchanged.
    let r = nextView(t, state(-20, -10, 2, 1600, 1000), els)
    expect(r).toMatchObject({ fit: true, move: null, report: null })
    // Another frame of the same size while the fit is drawn: nothing more.
    expect(nextView(r.track, state(-20, -10, 2, 1600, 1000), els)).toMatchObject({ fit: false, report: null })
    // A further size before the fit is drawn: fitted again for that size.
    r = nextView(r.track, state(-20, -10, 2, 1700, 1100), els)
    expect(r).toMatchObject({ fit: true, report: null })
    t = settleFit(r.track, state(-200, -150, 3, 1700, 1100), r.track.fitting.token)
    expect(nextView(t, state(-200, -150, 3, 1700, 1100), els)).toMatchObject({ fit: false, move: null, report: null })
    // After the person's first pan, a resize is no longer met with a fit.
    const panned = nextView(t, state(-250, -150, 3, 1700, 1100), els)
    expect(panned.report).not.toBeNull()
    expect(nextView(panned.track, state(-250, -150, 3, 800, 600), els).fit).toBe(false)
  })

  it('settles only the latest fit asked for, and only while one is awaited', () => {
    const t = newTracker()
    expect(settleFit(t, state(-20, -10, 2, 800, 600), t.fitting.token)).toBe(t)
    const a = nextView(t, state(-20, -10, 2, 800, 600), els).track
    // The canvas grows before the first fit is settled: a second fit is asked for.
    const b = nextView(a, state(-20, -10, 2, 1600, 1000), els)
    expect(b.fit).toBe(true)
    // The first fit's settle comes late and is ignored; the second's is taken.
    expect(settleFit(b.track, state(-20, -10, 2, 1600, 1000), a.fitting.token)).toBe(b.track)
    const settled = settleFit(b.track, state(-420, -210, 2, 1600, 1000), b.track.fitting.token)
    expect(settled.fitting).toMatchObject({ awaiting: false, expected: { scrollX: -420, scrollY: -210, zoom: 2, width: 1600, height: 1000 } })
    // And the second fit, seen drawn, is not taken for the person's move.
    expect(nextView(settled, state(-420, -210, 2, 1600, 1000), els)).toMatchObject({ fit: false, move: null, report: null })
    expect(newTracker({ zoom: 1, x: 0, y: 0 }).fitting).toBeNull()
  })

  it('fits again at the next frame with a size when a fit is settled on a canvas with none', () => {
    const a = nextView(newTracker(), state(-20, -10, 2, 800, 600), els).track
    const lost = settleFit(a, state(0, 0, 1, 0, 0), a.fitting.token)
    expect(lost.fitting.awaiting).toBe(false)
    // Back at the same size: fitted again, not left waiting for a settle that will not come.
    const again = nextView(lost, state(-20, -10, 2, 800, 600), els)
    expect(again.fit).toBe(true)
    const done = settleFit(again.track, state(-20, -10, 2, 800, 600), again.track.fitting.token)
    expect(nextView(done, state(-120, -10, 2, 800, 600), els).report).not.toBeNull()
  })

  it('keeps the saved centre at the middle through resizes until the person pans, without reporting them', () => {
    let r = nextView(newTracker(saved), state(0, 0, 1, 800, 600), els)
    let track = r.track
    // The window grows (full screen, maximised): the scroll is kept by the editor, so the centre drifts; it is put back.
    r = nextView(track, state(350, 250, 1, 1600, 1000), els)
    expect(r.report).toBeNull()
    expect(r.move).toEqual({ scrollX: 750, scrollY: 450, zoom: 1 })
    track = r.track
    // The editor's report of what was put in place changes nothing.
    r = nextView(track, state(750, 450, 1, 1600, 1000), els)
    expect(r).toMatchObject({ move: null, report: null })
    // Another resize before that report arrived: put back for the size it has now.
    r = nextView(track, state(350, 250, 1, 1200, 800), els)
    expect(r.move).toEqual({ scrollX: 550, scrollY: 350, zoom: 1 })
    expect(r.report).toBeNull()
    track = r.track
    // The person pans: that is reported, and the centre is kept no longer.
    r = nextView(track, state(500, 350, 1, 1200, 800), els)
    expect(r.report).toEqual({ zoom: 1, x: 100, y: 50 })
    expect(r.track.anchor).toBeNull()
    r = nextView(r.track, state(500, 350, 1, 1600, 1000), els)
    expect(r).toMatchObject({ move: null })
    // A zoom is a change of view too.
    const z = nextView(nextView(newTracker(saved), state(350, 250, 1, 800, 600), els).track, state(350, 250, 2, 800, 600), els)
    expect(z.report).not.toBeNull()
  })
})
