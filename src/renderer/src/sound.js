// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's own sound for an agent's change to a board, synthesised with
// the Web Audio API when it is played: no sound file is shipped, and the
// system beep is not used. A kalimba turn of five notes, D4, G4, B4, D5, B4
// (a pickup from below, then G4, B4, D5, B4), 95 ms apart; each note is a
// triangle wave at its pitch and a sine at 2.01 times its pitch, both through
// one envelope that rises in 3 ms and dies away over 0.40 s, with the sine
// stopped at 0.55 of the note's length.

export const NOTES = [294, 392, 494, 587, 494]
export const STEP = 0.095
export const LENGTH = 0.4
export const PEAK = 0.22
export const MASTER = 0.8

// Schedules the turn on `ctx` (an AudioContext), starting 30 ms from now.
export function scheduleTurn(ctx) {
  const out = ctx.createGain()
  out.gain.value = MASTER
  out.connect(ctx.destination)
  function env(t, a, dur, peak) {
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(peak, t + a)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    g.connect(out)
    return g
  }
  function osc(type, f, t, dur, dest) {
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(f, t)
    o.connect(dest)
    o.start(t)
    o.stop(t + dur + 0.05)
  }
  function kal(f, t, dur, v) {
    const g = env(t, 0.003, dur, v)
    osc('triangle', f, t, dur, g)
    osc('sine', f * 2.01, t, dur * 0.55, g)
  }
  const t = ctx.currentTime + 0.03
  NOTES.forEach((f, j) => kal(f, t + j * STEP, LENGTH, PEAK))
}

// One context for the page's life, made when first needed. A page may play
// without the person having touched it (the main process sets the page's
// autoplay policy), but a context found suspended is resumed all the same.
let context = null
export async function playAgentSound(AudioContextClass = globalThis.AudioContext) {
  context ??= new AudioContextClass()
  if (context.state === 'suspended') await context.resume()
  scheduleTurn(context)
}
