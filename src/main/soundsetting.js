// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the Settings window asks of the main process about the sound for an
// agent's change: the stored setting, and a change to it. A change is written
// through `update` (updateSettings) and told to `applied` at once, so that the
// next agent change is judged by it. A change that cannot be written answers
// the stored value with the reason, so that the window can show the value
// that holds. This module imports nothing from Electron.

export function createSoundSetting({ load, update, applied }) {
  const stored = async () => (await load()).sound
  return {
    // Opening the window refreshes what the main process holds from the
    // settings, so that a hand edit of the file is seen without a restart.
    async get() {
      const sound = await stored()
      applied(sound)
      return { sound }
    },
    async set(value) {
      if (typeof value !== 'boolean') return { sound: await stored(), error: 'The sound is set on or off.' }
      try {
        const next = await update((s) => ({ ...s, sound: value }))
        applied(next.sound)
        return { sound: next.sound }
      } catch (err) {
        return { sound: await stored(), error: `The setting could not be written: ${err.message}` }
      }
    },
  }
}
