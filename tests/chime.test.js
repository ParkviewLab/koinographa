// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { createChime, QUIET_MS } from '../src/main/chime.js'
import { scheduleTurn, buildRig, playAgentSound } from '../src/renderer/src/sound.js'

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
function stubContext({ state = 'running', sampleRate = 8000 } = {}) {
  const log = { gains: [], oscillators: [], filters: [], compressors: [], convolvers: [], sources: [], buffers: [] }
  const param = (value) => {
    const calls = []
    return {
      calls,
      value,
      setValueAtTime: (v, t) => calls.push(['set', v, t]),
      linearRampToValueAtTime: (v, t) => calls.push(['linear', v, t]),
      exponentialRampToValueAtTime: (v, t) => calls.push(['ramp', v, t]),
      setTargetAtTime: (v, t, k) => calls.push(['target', v, t, k]),
    }
  }
  const node = (extra) => {
    const n = { to: [], connect: (d) => n.to.push(d), ...extra }
    return n
  }
  const ctx = {
    currentTime: 2,
    sampleRate,
    state,
    destination: { name: 'destination' },
    resumed: 0,
    resume() {
      this.resumed++
      this.state = 'running'
      return Promise.resolve()
    },
    createGain() {
      const g = node({ gain: param(1) })
      log.gains.push(g)
      return g
    },
    createOscillator() {
      const o = node({ type: null, frequency: param(440), detune: param(0), started: null, stopped: null, start: (t) => (o.started = t), stop: (t) => (o.stopped = t) })
      log.oscillators.push(o)
      return o
    },
    createBiquadFilter() {
      const f = node({ type: null, frequency: param(350), Q: param(1), gain: param(0) })
      log.filters.push(f)
      return f
    },
    createDynamicsCompressor() {
      const c = node({ threshold: param(-24), ratio: param(12) })
      log.compressors.push(c)
      return c
    },
    createConvolver() {
      const c = node({ buffer: null })
      log.convolvers.push(c)
      return c
    },
    createBufferSource() {
      const b = node({ buffer: null, started: null, stopped: null, start: (t) => (b.started = t), stop: (t) => (b.stopped = t) })
      log.sources.push(b)
      return b
    },
    createBuffer(channels, length, rate) {
      const data = Array.from({ length: channels }, () => new Float32Array(length))
      const b = { numberOfChannels: channels, length, sampleRate: rate, getChannelData: (i) => data[i] }
      log.buffers.push(b)
      return b
    },
  }
  return { ctx, log }
}
const near = (a, b) => expect(a).toBeCloseTo(b, 9)

describe("Koinographa's sound", () => {
  const BEAT = 0.105
  // The notes as played: the chord from 0, then the single notes.
  const chord = [36.71, 46.25, 55, 73.42, 92.5, 110].map((f) => ({ f, at: 0, dur: 4 * BEAT + 0.16, v: (0.07 * 4) / 6 }))
  const singles = [
    { f: 196, at: 1 * BEAT, dur: BEAT + 0.01 },
    { f: 246.94, at: 2 * BEAT, dur: BEAT + 0.01 },
    { f: 293.66, at: 3 * BEAT, dur: BEAT + 0.01 },
    { f: 246.94, at: 4 * BEAT, dur: 0.16 },
  ].map((n) => ({ ...n, v: 0.12 }))
  const notes = [...chord, ...singles]
  const T0 = 2 + 0.05

  it('is a chord of six horns D1 to A2 and then G3, B3, D4 and B3, each of two sawtooth oscillators detuned by -4 and +4 cents, from 50 ms on', () => {
    const { ctx, log } = stubContext()
    scheduleTurn(ctx)
    expect(log.oscillators).toHaveLength(notes.length * 2)
    notes.forEach((n, k) => {
      const [a, b] = log.oscillators.slice(k * 2, k * 2 + 2)
      for (const [o, cents] of [[a, -4], [b, 4]]) {
        expect(o.type).toBe('sawtooth')
        expect(o.frequency.value).toBe(n.f)
        expect(o.detune.value).toBe(cents)
        near(o.started, T0 + n.at)
        near(o.stopped, T0 + n.at + n.dur + 0.3)
        // Each through a gain of 0.5 into the horn's low-pass filter.
        expect(o.to[0].gain.value).toBe(0.5)
        expect(o.to[0].to[0]).toBe(log.filters[k * 3])
      }
    })
  })

  it('holds the chord for 0.58 s, to the end of the last note, at 0.07 x 4/6 each, and the single notes at 0.12', () => {
    const { ctx, log } = stubContext()
    scheduleTurn(ctx)
    expect(4 * BEAT + 0.16).toBeCloseTo(0.58, 9)
    notes.forEach((n, k) => {
      // The rig's three gains come first; each horn then makes its envelope, two halves and its breath.
      const env = log.gains[3 + k * 4]
      const [set, up, hold, off] = env.gain.calls
      const t = T0 + n.at
      expect(set).toEqual(['set', 0, t])
      expect(up[0]).toBe('linear')
      near(up[1], n.v)
      near(up[2], t + 0.06)
      near(hold[1], n.v)
      near(hold[2], t + n.dur)
      expect(off[0]).toBe('target')
      expect(off[1]).toBe(0)
      near(off[2], t + n.dur)
      expect(off[3]).toBe(0.035)
    })
    // The chord ends where the last note does.
    near(T0 + 0.58, T0 + 4 * BEAT + 0.16)
  })

  it('opens each horn\'s low-pass filter from 1.2 f to 3.2 f (at most 1600 Hz) in 80 ms, and gives it a body at 450 Hz', () => {
    const { ctx, log } = stubContext()
    scheduleTurn(ctx)
    notes.forEach((n, k) => {
      const [lp, body, band] = log.filters.slice(k * 3, k * 3 + 3)
      const t = T0 + n.at
      const top = Math.min(n.f * 3.2, 1600)
      expect(lp.type).toBe('lowpass')
      expect(lp.Q.value).toBe(0.6)
      expect(lp.frequency.calls[0]).toEqual(['set', n.f * 1.2, t])
      expect(lp.frequency.calls[1]).toEqual(['linear', top, t + 0.08])
      expect(lp.frequency.calls[2]).toEqual(['set', top, t + n.dur])
      expect(lp.frequency.calls[3]).toEqual(['target', n.f * 1.1, t + n.dur, 0.04])
      expect(body).toMatchObject({ type: 'peaking' })
      expect([body.frequency.value, body.Q.value, body.gain.value]).toEqual([450, 0.9, 4])
      expect(lp.to[0]).toBe(body)
      // A breath of noise, a band at twice the pitch, dying in 80 ms.
      expect(band).toMatchObject({ type: 'bandpass' })
      expect([band.frequency.value, band.Q.value]).toEqual([n.f * 2, 2])
      const src = log.sources[k]
      near(src.started, t)
      near(src.stopped, t + 0.1)
      const puff = log.gains[3 + k * 4 + 3]
      expect(puff.gain.calls[0]).toEqual(['set', n.v * 0.25, t])
      expect(puff.gain.calls[1]).toEqual(['ramp', 0.0001, t + 0.08])
    })
  })

  it('goes through a bus with a reverb at a wet gain of 0.08, a master gain of 0.8 and a compressor (-12, 3) to the destination', () => {
    const { ctx, log } = stubContext()
    const rig = buildRig(ctx)
    const [master, bus, wet] = log.gains
    const [comp] = log.compressors
    expect(master.gain.value).toBe(0.8)
    expect(comp.threshold.value).toBe(-12)
    expect(comp.ratio.value).toBe(3)
    expect(master.to).toEqual([comp])
    expect(comp.to).toEqual([ctx.destination])
    expect(rig.bus).toBe(bus)
    expect(bus.to).toEqual([master, log.convolvers[0]])
    expect(wet.gain.value).toBe(0.08)
    expect(log.convolvers[0].to).toEqual([wet])
    expect(wet.to).toEqual([master])
    // Every horn and breath goes to the bus.
    scheduleTurn(ctx, rig)
    for (let k = 0; k < notes.length; k++) {
      expect(log.gains[3 + k * 4].to).toEqual([bus])
      expect(log.gains[3 + k * 4 + 3].to).toEqual([bus])
    }
  })

  it('makes the same reverb impulse and breath noise on every build: stereo, 1.4 s, silent for 15 ms, then noise dying away', () => {
    const a = stubContext({ sampleRate: 8000 })
    const b = stubContext({ sampleRate: 8000 })
    buildRig(a.ctx)
    buildRig(b.ctx)
    const [impulse, noise] = a.log.buffers
    expect(impulse.numberOfChannels).toBe(2)
    expect(impulse.length).toBe(1.4 * 8000)
    expect(noise.numberOfChannels).toBe(1)
    expect(noise.length).toBe(2 * 8000)
    expect(a.log.convolvers[0].buffer).toBe(impulse)
    for (let c = 0; c < 2; c++) {
      expect(Array.from(impulse.getChannelData(c))).toEqual(Array.from(b.log.buffers[0].getChannelData(c)))
      const silent = 0.015 * 8000
      expect(Array.from(impulse.getChannelData(c).slice(0, silent)).every((x) => x === 0)).toBe(true)
      expect(impulse.getChannelData(c).slice(silent, silent + 200).some((x) => x !== 0)).toBe(true)
      // The tail has died away.
      const last = impulse.getChannelData(c).slice(-50)
      expect(Math.max(...last.map(Math.abs))).toBeLessThan(0.01)
    }
    expect(Array.from(impulse.getChannelData(0))).not.toEqual(Array.from(impulse.getChannelData(1)))
    expect(Array.from(noise.getChannelData(0))).toEqual(Array.from(b.log.buffers[1].getChannelData(0)))
    expect(Math.max(...noise.getChannelData(0))).toBeGreaterThan(0.5)
  })

  it('is played on one context with one rig, resumed when it is found suspended', async () => {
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
    expect(made[0].log.oscillators).toHaveLength(notes.length * 4)
    // The compressor, the convolver and the buffers are made once.
    expect(made[0].log.compressors).toHaveLength(1)
    expect(made[0].log.convolvers).toHaveLength(1)
    expect(made[0].log.buffers).toHaveLength(2)
  })
})
