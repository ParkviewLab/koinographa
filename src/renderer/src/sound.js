// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's own sound for an agent's change to a board, synthesised with
// the Web Audio API when it is played: no sound file is shipped, and the
// system beep is not used. A short phrase on French horns: a low chord (D, F#
// and A, in two octaves, D1 to A2) held through the phrase, and over it the
// single notes G3, B3, D4 and then B3, 105 ms apart. Each horn is two
// slightly detuned sawtooth oscillators through a low-pass filter that opens
// as the note begins, a body resonance and a slow envelope, with a short
// breath of filtered noise at its start. The horns go through a bus with a
// little reverb, a master gain and a compressor.

// The opening chord, held until the last note ends, and the notes after it.
export const CHORD = [36.71, 46.25, 55, 73.42, 92.5, 110]
export const BEAT = 0.105
export const MELODY = [
  { f: 196, beat: 1, dur: BEAT + 0.01 },
  { f: 246.94, beat: 2, dur: BEAT + 0.01 },
  { f: 293.66, beat: 3, dur: BEAT + 0.01 },
  { f: 246.94, beat: 4, dur: 0.16 },
]
export const CHORD_LENGTH = 4 * BEAT + 0.16
export const CHORD_LEVEL = (0.07 * 4) / 6
export const NOTE_LEVEL = 0.12
export const START = 0.05
export const MASTER = 0.8
export const WET = 0.08
export const IMPULSE_SECONDS = 1.4
export const IMPULSE_SILENCE = 0.015
export const NOISE_SECONDS = 2
const SEED = 0x6b6f696e

// A small seeded generator (mulberry32), so that every launch makes the same
// reverb and the same breath.
export function seeded(seed = SEED) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The reverb's impulse, in two channels: silent for its first 15 ms, then
// white noise that dies away as (1 - x) to the power 3.5 over the rest.
export function fillImpulse(channels, sampleRate, rng) {
  const silent = Math.floor(IMPULSE_SILENCE * sampleRate)
  for (const data of channels) {
    const rest = data.length - silent
    for (let i = 0; i < data.length; i++) data[i] = i < silent ? 0 : (rng() * 2 - 1) * Math.pow(1 - (i - silent) / rest, 3.5)
  }
}

export const fillNoise = (data, rng) => {
  for (let i = 0; i < data.length; i++) data[i] = rng() * 2 - 1
}

// What one context needs once: the compressor, the master gain, the bus with
// its reverb, and the breath's noise.
export function buildRig(ctx) {
  const rng = seeded()
  const rate = ctx.sampleRate
  const compressor = ctx.createDynamicsCompressor()
  compressor.threshold.value = -12
  compressor.ratio.value = 3
  compressor.connect(ctx.destination)
  const master = ctx.createGain()
  master.gain.value = MASTER
  master.connect(compressor)
  const bus = ctx.createGain()
  bus.connect(master)
  const impulse = ctx.createBuffer(2, Math.floor(IMPULSE_SECONDS * rate), rate)
  fillImpulse([impulse.getChannelData(0), impulse.getChannelData(1)], rate, rng)
  const convolver = ctx.createConvolver()
  convolver.buffer = impulse
  const wet = ctx.createGain()
  wet.gain.value = WET
  bus.connect(convolver)
  convolver.connect(wet)
  wet.connect(master)
  const noise = ctx.createBuffer(1, Math.floor(NOISE_SECONDS * rate), rate)
  fillNoise(noise.getChannelData(0), rng)
  return { bus, noise }
}

// One horn note of frequency `f`, from `t` for `dur`, at level `v`, into `dest`.
function horn(ctx, rig, f, t, dur, dest, v) {
  const end = t + dur
  const stop = end + 0.3
  const top = Math.min(f * 3.2, 1600)
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.Q.value = 0.6
  lp.frequency.setValueAtTime(f * 1.2, t)
  lp.frequency.linearRampToValueAtTime(top, t + 0.08)
  lp.frequency.setValueAtTime(top, end)
  lp.frequency.setTargetAtTime(f * 1.1, end, 0.04)
  const body = ctx.createBiquadFilter()
  body.type = 'peaking'
  body.frequency.value = 450
  body.Q.value = 0.9
  body.gain.value = 4
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(v, t + 0.06)
  g.gain.setValueAtTime(v, end)
  g.gain.setTargetAtTime(0, end, 0.035)
  lp.connect(body)
  body.connect(g)
  g.connect(dest)
  for (const cents of [-4, 4]) {
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.frequency.value = f
    o.detune.value = cents
    const half = ctx.createGain()
    half.gain.value = 0.5
    o.connect(half)
    half.connect(lp)
    o.start(t)
    o.stop(stop)
  }
  const breath = ctx.createBufferSource()
  breath.buffer = rig.noise
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = f * 2
  band.Q.value = 2
  const puff = ctx.createGain()
  puff.gain.setValueAtTime(v * 0.25, t)
  puff.gain.exponentialRampToValueAtTime(0.0001, t + 0.08)
  breath.connect(band)
  band.connect(puff)
  puff.connect(dest)
  breath.start(t)
  breath.stop(t + 0.1)
}

// Schedules the phrase on `ctx` (an AudioContext), starting 50 ms from now,
// through `rig` (made by buildRig, once for the context).
export function scheduleTurn(ctx, rig = buildRig(ctx)) {
  const t = ctx.currentTime + START
  for (const f of CHORD) horn(ctx, rig, f, t, CHORD_LENGTH, rig.bus, CHORD_LEVEL)
  for (const n of MELODY) horn(ctx, rig, n.f, t + n.beat * BEAT, n.dur, rig.bus, NOTE_LEVEL)
}

// One context, with its rig, for the page's life, made when first needed. A
// page may play without the person having touched it (the main process sets
// the page's autoplay policy), but a context found suspended is resumed all
// the same.
let context = null
let rig = null
export async function playAgentSound(AudioContextClass = globalThis.AudioContext) {
  if (!context) {
    context = new AudioContextClass()
    rig = buildRig(context)
  }
  if (context.state === 'suspended') await context.resume()
  scheduleTurn(context, rig)
}
