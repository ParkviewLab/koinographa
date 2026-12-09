// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where a tab dragged by the system's drag and drop goes under Wayland,
// decided by the surface that took the drop, and which drags were taken.
import { describe, it, expect } from 'vitest'
import { dropOutcome, createDropTracker } from '../src/main/tabdrop.js'

describe("the system's drag: the outcome", () => {
  it('moves a tab let go on another window’s tab bar to the place under the drop', () => {
    expect(dropOutcome({ from: 1, drop: { surface: 'bar', win: 2, index: 1 }, alone: false })).toEqual({ move: { win: 2, index: 1 } })
  })
  it('reorders a tab let go on its own tab bar', () => {
    expect(dropOutcome({ from: 1, drop: { surface: 'bar', win: 1, index: 3 }, alone: false })).toEqual({ move: { win: 1, index: 3 } })
  })
  it('moves a window’s only tab let go on another window’s tab bar', () => {
    expect(dropOutcome({ from: 1, drop: { surface: 'bar', win: 2, index: 0 }, alone: true })).toEqual({ move: { win: 2, index: 0 } })
  })
  it('puts a tab at the end of a bar when the place is not a whole number', () => {
    expect(dropOutcome({ from: 1, drop: { surface: 'bar', win: 2, index: null }, alone: false })).toEqual({ move: { win: 2, index: Infinity } })
    expect(dropOutcome({ from: 1, drop: { surface: 'bar', win: 2, index: 1.5 }, alone: false })).toEqual({ move: { win: 2, index: Infinity } })
  })
  it('moves nothing for a tab let go on its own window’s page', () => {
    expect(dropOutcome({ from: 1, drop: { surface: 'page', win: 1 }, alone: false })).toEqual({ stay: true })
    expect(dropOutcome({ from: 1, drop: { surface: 'page', win: 1 }, alone: true })).toEqual({ stay: true })
  })
  it('moves a tab let go on another window’s page to the end of that window', () => {
    expect(dropOutcome({ from: 1, drop: { surface: 'page', win: 2 }, alone: false })).toEqual({ move: { win: 2, index: Infinity } })
  })
  it('tears out a tab that no surface took', () => {
    expect(dropOutcome({ from: 1, drop: null, alone: false })).toEqual({ tearOut: true })
  })
  it('leaves a window’s only tab where it is when no surface took it', () => {
    expect(dropOutcome({ from: 1, drop: null, alone: true })).toEqual({ stay: true })
  })
})

describe("the system's drag: which drags were taken", () => {
  it('answers that a drag no surface took was not taken', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    expect(t.ended(5, a)).toBe('untaken')
  })
  it('answers that a drag taken before its end was taken', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    expect(t.took(5)).toBe(true)
    expect(t.ended(5, a)).toBe('taken')
  })
  it('takes a drop reported after the end, whilst the end is waited on', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    const end = t.current(5)
    expect(end).toEqual({ token: a, win: 1 })
    expect(t.took(5)).toBe(true)
    expect(t.ended(5, end.token)).toBe('taken')
  })
  it('accepts one drop for a drag, and none once it is settled or for a tab not dragged', () => {
    const t = createDropTracker()
    expect(t.took(5)).toBe(false)
    const a = t.start(5, 1)
    expect(t.took(5)).toBe(true)
    expect(t.took(5)).toBe(false)
    t.ended(5, a)
    expect(t.took(5)).toBe(false)
    expect(t.current(5)).toBe(null)
  })
  it('replaces, at a new drag of the tab, a drag that reported no end', () => {
    const t = createDropTracker()
    t.start(5, 1)
    t.took(5) // its window emptied and closed: no end is reported
    const b = t.start(5, 2)
    expect(t.current(5)).toEqual({ token: b, win: 2 })
    expect(t.ended(5, b)).toBe('untaken')
  })
  it('leaves a new drag of the tab alone when the wait on an earlier one ends during it', () => {
    const t = createDropTracker()
    const a = t.start(5, 1) // the first drag ends; its end is waited on
    const b = t.start(5, 1) // the tab is dragged again within the wait
    expect(t.ended(5, a)).toBe('stale') // the first wait ends: no tear-out
    expect(t.took(5)).toBe(true) // the second drag's drop
    expect(t.ended(5, b)).toBe('taken')
  })
  it('leaves a new drag alone when its drop comes before the wait on an earlier one ends', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    const b = t.start(5, 1)
    expect(t.took(5)).toBe(true)
    expect(t.ended(5, a)).toBe('stale')
    expect(t.ended(5, b)).toBe('taken')
  })
  it('keeps the tabs apart', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    const b = t.start(6, 1)
    t.took(6)
    expect(t.ended(5, a)).toBe('untaken')
    expect(t.ended(6, b)).toBe('taken')
  })
  it('answers that a drag given up with Escape before its end was cancelled', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    t.cancelled()
    expect(t.ended(5, a)).toBe('cancelled')
  })
  it('answers that a drag given up with Escape during the wait after its end was cancelled, and a drop taken then is not', () => {
    const t = createDropTracker()
    t.start(5, 1)
    const end = t.current(5) // the drag's end is reported; the wait begins
    t.cancelled() // the Escape key's release arrives within the wait
    expect(t.ended(5, end.token)).toBe('cancelled')
    const b = t.start(6, 1)
    const end2 = t.current(6)
    t.took(6) // a drop reported just after the end
    t.cancelled()
    expect(t.ended(6, end2.token)).toBe('taken')
    expect(b).toBe(end2.token)
  })
  it('leaves a drop that was taken taken, whatever Escape follows', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    expect(t.took(5)).toBe(true)
    t.cancelled()
    expect(t.ended(5, a)).toBe('taken')
  })
  it('does nothing for an Escape with no drag open, nor for the next drag', () => {
    const t = createDropTracker()
    t.cancelled()
    const a = t.start(5, 1)
    expect(t.ended(5, a)).toBe('untaken')
    const b = t.start(5, 1)
    t.cancelled()
    t.ended(5, b)
    t.cancelled() // after the drag is settled
    const c = t.start(5, 1)
    expect(t.ended(5, c)).toBe('untaken')
  })
  it('does not carry an earlier Escape to a later drag of the same tab begun within the wait', () => {
    const t = createDropTracker()
    const a = t.start(5, 1)
    t.cancelled()
    const b = t.start(5, 1) // dragged again before the first wait ends
    expect(t.ended(5, a)).toBe('stale')
    expect(t.ended(5, b)).toBe('untaken')
  })
  it('gives up only the most recently begun drag that no surface has taken', () => {
    const t = createDropTracker()
    const a = t.start(5, 1) // its end is waited on
    const b = t.start(6, 1) // the Escape belongs to this drag
    const c = t.start(7, 1)
    t.took(7)
    t.cancelled()
    expect(t.ended(5, a)).toBe('untaken')
    expect(t.ended(6, b)).toBe('cancelled')
    expect(t.ended(7, c)).toBe('taken')
  })
})
