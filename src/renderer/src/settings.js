// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Settings window's page: the sound's switch, which shows the stored
// value and returns to it when a change cannot be written (the main process
// shows the error), and a Play button that plays the sound once, whether
// the switch is on or off.
import { playAgentSound } from './sound.js'

const box = document.getElementById('sound')
const settings = window.settings

settings.get().then(
  (r) => {
    box.checked = r.sound
    box.disabled = false
  },
  () => {},
)
box.addEventListener('change', async () => {
  const want = box.checked
  box.disabled = true
  try {
    box.checked = (await settings.setSound(want)).sound
  } catch {
    box.checked = !want
  } finally {
    box.disabled = false
  }
})
document.getElementById('play').addEventListener('click', () => playAgentSound().catch(() => {}))
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.close()
})
