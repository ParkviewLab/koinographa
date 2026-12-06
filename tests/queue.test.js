// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { oneAtATime } from '../src/renderer/src/queue.js'

const later = (ms) => new Promise((r) => setTimeout(r, ms))

describe('one save at a time', () => {
  it('starts each task only when the one before it has answered, failed or not', async () => {
    const run = oneAtATime()
    const log = []
    // The second is decided only after the first has answered: it sees what the first left.
    let base = 'b0'
    const first = run(async () => {
      log.push(`send from ${base}`)
      await later(20)
      base = 'b1'
    })
    const failing = run(async () => {
      log.push(`send from ${base}`)
      throw new Error('disk full')
    })
    const third = run(async () => log.push(`send from ${base}`))
    await first
    await expect(failing).rejects.toThrow('disk full')
    await third
    expect(log).toEqual(['send from b0', 'send from b1', 'send from b1'])
  })
  it('is idle once every task given so far has settled', async () => {
    const run = oneAtATime()
    let done = false
    run(async () => {
      await later(10)
      done = true
    })
    await run.idle()
    expect(done).toBe(true)
  })
})
