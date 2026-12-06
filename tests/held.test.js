// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { settleHeld } from '../src/main/held.js'

// A board whose window and side-car hold what `held` says until settled.
function fake(held, { keepFails = false } = {}) {
  const calls = []
  let now = { ...held }
  return {
    calls,
    pending: async (settle) => {
      calls.push(['pending', settle])
      if (settle && !(settle === 'keep' && keepFails)) now = { ...now, drawing: false }
      return { ...now }
    },
    settleSidecar: async (choice) => {
      calls.push(['sidecar', choice])
      if (!(choice === 'keep' && keepFails)) now = { ...now, sidecar: false }
    },
  }
}

describe('changes held back from a board’s files', () => {
  it('lets the action go on, unasked, when nothing is held', async () => {
    const f = fake({ drawing: false, sidecar: false })
    let asked = 0
    expect(await settleHeld({ ...f, ask: async () => (asked++, 'cancel') })).toEqual({ go: true })
    expect(asked).toBe(0)
  })
  it('stops the action when the person cancels, settling nothing', async () => {
    const f = fake({ drawing: true, sidecar: true })
    expect(await settleHeld({ ...f, ask: async () => 'cancel' })).toEqual({ go: false })
    expect(f.calls).toEqual([['pending', null]])
  })
  it('keeps the person’s changes, or discards them, and then lets the action go on', async () => {
    const keep = fake({ drawing: true, sidecar: true })
    expect(await settleHeld({ ...keep, ask: async () => 'keep' })).toEqual({ go: true })
    expect(keep.calls).toEqual([['pending', null], ['pending', 'keep'], ['sidecar', 'keep'], ['pending', null]])
    const discard = fake({ drawing: true, sidecar: false })
    expect(await settleHeld({ ...discard, ask: async () => 'discard' })).toEqual({ go: true })
    expect(discard.calls).toEqual([['pending', null], ['pending', 'reload']])
  })
  it('stops the action, and says what is held, when what was kept could not be written', async () => {
    const f = fake({ drawing: true, sidecar: true }, { keepFails: true })
    expect(await settleHeld({ ...f, ask: async () => 'keep' })).toEqual({ go: false, held: { drawing: true, sidecar: true } })
  })
})
