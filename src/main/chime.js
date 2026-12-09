// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// When Koinographa plays its sound for an agent's change to an open board.
// The first change plays at once; further changes stay silent until QUIET_MS
// have passed with no agent change, each change restarting the period. The
// period is kept for the whole app, so that two boards changed within it give
// one sound. The person's own changes are never reported here.
//
// This module imports nothing from Electron.

export const QUIET_MS = 1500

// `now()` is a monotonic clock in milliseconds (the default is `performance.now`,
// which a change of the wall clock does not move). `change(enabled, play)` is told of an
// agent's change: `enabled` is whether the setting allows a sound, and `play`
// plays it. A change made while the sound is off plays nothing and does not
// begin a quiet period.
export function createChime({ quietMs = QUIET_MS, now = () => performance.now() } = {}) {
  let quietUntil = -Infinity
  return {
    change(enabled, play) {
      if (!enabled) return false
      const t = now()
      const sounds = t >= quietUntil
      quietUntil = t + quietMs
      if (sounds) play()
      return sounds
    },
  }
}
