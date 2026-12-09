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
    t.start(5)
    expect(t.ended(5)).toBe(false)
  })
  it('answers that a drag was taken, and forgets it at the end', () => {
    const t = createDropTracker()
    t.start(5)
    t.took(5)
    expect(t.ended(5)).toBe(true)
    expect(t.ended(5)).toBe(false)
  })
  it('forgets, at a new drag of the tab, a mark left by a drag that reported no end', () => {
    const t = createDropTracker()
    t.start(5)
    t.took(5) // its window emptied and closed: no end is reported
    t.start(5)
    expect(t.ended(5)).toBe(false)
  })
  it('keeps the tabs apart', () => {
    const t = createDropTracker()
    t.start(5)
    t.start(6)
    t.took(6)
    expect(t.ended(5)).toBe(false)
    expect(t.ended(6)).toBe(true)
  })
})
