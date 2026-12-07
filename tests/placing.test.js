// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where an answer's note goes, and the view that shows it.
import { describe, it, expect } from 'vitest'
import { placeNote, estimateNote, viewFor } from '../src/renderer/src/placing.js'

const balloon = { x: 0, y: 0, width: 240, height: 70 }
const size = { width: 260, height: 70 }
const box = (x, y, width, height) => ({ x, y, width, height })
const hits = (p, o, pad = 0) => p.x - pad < o.x + o.width && p.x + size.width + pad > o.x && p.y - pad < o.y + o.height && p.y + size.height + pad > o.y

describe('where an answer goes', () => {
  it('goes below its question when that is free', () => {
    const p = placeNote({ balloon, size, others: [box(600, 600, 50, 50)] })
    expect(p.x).toBe(0)
    expect(p.y).toBeGreaterThan(70)
    expect(p.y).toBeLessThan(100)
  })
  it('goes to the right when below is taken, then left, then above', () => {
    const below = box(-50, 100, 400, 200)
    const r = placeNote({ balloon, size, others: [below] })
    expect(r.x).toBeGreaterThan(240)
    expect(r.y).toBe(0)
    const right = box(250, 0, 400, 100)
    const l = placeNote({ balloon, size, others: [below, right] })
    expect(l.x + size.width).toBeLessThan(0)
    const left = box(-400, 0, 380, 100)
    const a = placeNote({ balloon, size, others: [below, right, left] })
    expect(a.y + size.height).toBeLessThan(0)
    expect(a.x).toBe(0)
  })
  it('keeps a margin from what is around it', () => {
    const o = box(0, 100, 100, 100)
    const p = placeNote({ balloon, size, others: [o] })
    expect(hits(p, o, 10)).toBe(false)
  })
  it('goes further out, to the nearest free place, when all four sides are taken', () => {
    const ring = [box(-300, 80, 900, 160), box(250, -300, 300, 600), box(-560, -300, 540, 600), box(-300, -240, 900, 220)]
    const p = placeNote({ balloon, size, others: ring })
    expect(p).toBeTruthy()
    for (const o of ring) expect(hits(p, o)).toBe(false)
    expect(hits(p, balloon)).toBe(false)
    expect(Math.hypot(p.x, p.y)).toBeLessThan(900)
  })
  it('takes the place where it covers least when nothing is free within the limit', () => {
    const sea = box(-2000, -2000, 4000, 4000)
    const small = box(-300, 80, 50, 50)
    const p = placeNote({ balloon, size, others: [sea, small], limit: 100 })
    expect(Number.isFinite(p.x)).toBe(true)
    expect(Number.isFinite(p.y)).toBe(true)
    // it never lies over the balloon
    expect(hits(p, balloon)).toBe(false)
  })
  it('estimates the size of a note from its text', () => {
    expect(estimateNote('Short')).toEqual({ width: 260, height: 70 })
    expect(estimateNote('x'.repeat(600)).height).toBeGreaterThan(200)
    expect(estimateNote('a\nb\nc\nd\ne').height).toBe(5 * 25 + 28)
  })
})

describe('the view that shows a question and its answer', () => {
  const view = { scrollX: 0, scrollY: 0, zoom: 1, width: 1000, height: 700 }
  it('does not move when both are in view', () => {
    expect(viewFor({ view, boxes: [box(10, 10, 240, 70), box(10, 100, 260, 70)] })).toBeNull()
  })
  it('scrolls by the least that brings both in, keeping the zoom', () => {
    const v = viewFor({ view, boxes: [box(10, 600, 240, 70), box(10, 700, 260, 70)], margin: 20 })
    expect(v.zoom).toBe(1)
    expect(v.scrollX).toBe(0)
    // the bottom of the answer (770) plus the margin ends at the view's bottom edge
    expect(v.scrollY).toBe(-(770 + 20 - 700))
    const w = viewFor({ view: { ...view, scrollX: -500 }, boxes: [box(10, 10, 240, 70), box(10, 100, 260, 70)], margin: 20 })
    expect(w.scrollX).toBe(10)
  })
  it('zooms out just enough only when both cannot fit at this zoom', () => {
    const v = viewFor({ view, boxes: [box(0, 0, 240, 70), box(0, 1900, 260, 70)], margin: 20 })
    expect(v.zoom).toBeLessThan(1)
    expect(v.zoom).toBeCloseTo(700 / (1970 + 40), 5)
    // both lie wholly in the new view
    const vis = (b) => (b.x + v.scrollX) * v.zoom >= 0 && (b.x + b.width + v.scrollX) * v.zoom <= 1000 && (b.y + v.scrollY) * v.zoom >= 0 && (b.y + b.height + v.scrollY) * v.zoom <= 700
    expect(vis(box(0, 0, 240, 70))).toBe(true)
    expect(vis(box(0, 1900, 260, 70))).toBe(true)
  })
  it('never zooms in', () => {
    const v = viewFor({ view: { ...view, zoom: 0.25 }, boxes: [box(-10000, 0, 240, 70), box(10000, 0, 260, 70)] })
    expect(v.zoom).toBeLessThan(0.25)
  })
})
