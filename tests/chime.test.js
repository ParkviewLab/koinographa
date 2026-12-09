// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { createChime, QUIET_MS } from '../src/main/chime.js'
import { scheduleTurn, playAgentSound } from '../src/renderer/src/sound.js'

// A chime with a clock the test sets, and a count of the sounds played.
function setup() {
  let t = 10000
  const chime = createChime({ now: () => t })
  let played = 0
  const change = (enabled = true) => chime.change(enabled, () => played++)
  return { change, at: (ms) => (t = ms), advance: (ms) => (t += ms), played: () => played }
}

describe("the app's quiet period", () => {
  it('plays at the first agent change, and for no change within 1.5 s after it', () => {
    const s = setup()
    s.change()
    s.advance(500)
    s.change()
    s.advance(1000)
    s.change()
    expect(s.played()).toBe(1)
  })

  it('plays again for a change after 1.5 s of quiet', () => {
    const s = setup()
    s.change()
    s.advance(QUIET_MS)
    s.change()
    expect(s.played()).toBe(2)
  })

  it('restarts the period at each change, silent or not', () => {
    const s = setup()
    s.change()
    for (let i = 0; i < 5; i++) {
      s.advance(1400)
      s.change()
    }
    expect(s.played()).toBe(1)
    s.advance(1499)
    s.change()
    expect(s.played()).toBe(1)
    s.advance(1500)
    s.change()
    expect(s.played()).toBe(2)
  })

  it('gives one sound for two boards changed within it', () => {
    const s = setup()
    s.change() // one board
    s.advance(300)
    s.change() // another
    expect(s.played()).toBe(1)
  })

  it('plays nothing while the setting is off, and begins no period', () => {
    const s = setup()
    s.change(false)
    s.advance(10)
    s.change(true)
    expect(s.played()).toBe(1)
    s.advance(QUIET_MS)
    s.change(false)
    expect(s.played()).toBe(1)
  })
})

// A stub AudioContext recording what is made and scheduled.
function stubContext({ state = 'running' } = {}) {
  const log = { gains: [], oscillators: [] }
  const param = () => {
    const calls = []
    return { calls, value: undefined, setValueAtTime: (v, t) => calls.push(['set', v, t]), exponentialRampToValueAtTime: (v, t) => calls.push(['ramp', v, t]) }
  }
  const ctx = {
    currentTime: 2,
    state,
    destination: { name: 'destination' },
    resumed: 0,
    resume() {
      this.resumed++
      this.state = 'running'
      return Promise.resolve()
    },
    createGain() {
      const g = { gain: param(), to: null, connect: (d) => (g.to = d) }
      log.gains.push(g)
      return g
    },
    createOscillator() {
      const o = { type: null, frequency: param(), to: null, started: null, stopped: null, connect: (d) => (o.to = d), start: (t) => (o.started = t), stop: (t) => (o.stopped = t) }
      log.oscillators.push(o)
      return o
    },
  }
  return { ctx, log }
}
const near = (a, b) => expect(a).toBeCloseTo(b, 9)

describe("Koinographa's sound", () => {
  it('is five kalimba notes D4, G4, B4, D5, B4, 95 ms apart, a triangle and a sine at 2.01 times the pitch in each', () => {
    const { ctx, log } = stubContext()
    scheduleTurn(ctx)
    expect(log.oscillators).toHaveLength(10)
    const pitches = [294, 392, 494, 587, 494]
    pitches.forEach((f, j) => {
      const [tri, sine] = log.oscillators.slice(j * 2, j * 2 + 2)
      const start = 2 + 0.03 + j * 0.095
      expect(tri.type).toBe('triangle')
      expect(sine.type).toBe('sine')
      expect(tri.frequency.calls).toEqual([['set', f, start]])
      expect(sine.frequency.calls).toEqual([['set', f * 2.01, start]])
      near(tri.started, start)
      near(sine.started, start)
      // The code approved stops each oscillator 0.05 s after its note's length.
      near(tri.stopped, start + 0.4 + 0.05)
      near(sine.stopped, start + 0.4 * 0.55 + 0.05)
    })
  })

  it('shapes each note with one envelope, 0.0001 to 0.22 in 3 ms and back by 0.40 s, through a master gain of 0.8 to the destination', () => {
    const { ctx, log } = stubContext()
    scheduleTurn(ctx)
    const [master, ...envs] = log.gains
    expect(master.gain.value).toBe(0.8)
    expect(master.to).toBe(ctx.destination)
    expect(envs).toHaveLength(5)
    envs.forEach((g, j) => {
      const start = 2 + 0.03 + j * 0.095
      const [set, up, down] = g.gain.calls
      expect(set).toEqual(['set', 0.0001, start])
      expect(up[0]).toBe('ramp')
      expect(up[1]).toBe(0.22)
      near(up[2], start + 0.003)
      expect(down[1]).toBe(0.0001)
      near(down[2], start + 0.4)
      expect(g.to).toBe(master)
      // Both oscillators of the note go through its envelope.
      expect(log.oscillators[j * 2].to).toBe(g)
      expect(log.oscillators[j * 2 + 1].to).toBe(g)
    })
  })

  it('is played on one context, resumed when it is found suspended', async () => {
    const made = []
    class Stub {
      constructor() {
        const { ctx, log } = stubContext({ state: 'suspended' })
        Object.assign(this, ctx)
        this.log = log
        made.push(this)
      }
    }
    await playAgentSound(Stub)
    await playAgentSound(Stub)
    expect(made).toHaveLength(1)
    expect(made[0].resumed).toBe(1)
    expect(made[0].log.oscillators).toHaveLength(20)
  })
})
