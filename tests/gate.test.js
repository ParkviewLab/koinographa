// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { createGate } from '../src/main/gate.js'

describe('the window’s generation', () => {
  it('admits writes of the present generation only', () => {
    const gate = createGate()
    expect(gate.admits(0)).toBe(false)
    const first = gate.next()
    expect(gate.admits(first)).toBe(true)
    // Another board shown, or the page opened again: the earlier page's late writes are refused.
    const second = gate.next()
    expect(gate.admits(first)).toBe(false)
    expect(gate.admits(second)).toBe(true)
    for (const bad of [null, undefined, '2', 2.5]) expect(gate.admits(bad)).toBe(false)
  })
})
