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

const note = document.getElementById('note')
// Shows the stored value, or says it could not be read, the box enabled
// either way so that a change can still be tried.
async function show() {
  try {
    box.checked = (await settings.get()).sound
    note.textContent = ''
  } catch {
    note.textContent = 'The setting could not be read.'
  }
  box.disabled = false
}
show()
box.addEventListener('change', async () => {
  const want = box.checked
  box.disabled = true
  try {
    box.checked = (await settings.setSound(want)).sound
    note.textContent = ''
    box.disabled = false
  } catch {
    // The value that holds is the stored one.
    await show()
  }
})
document.getElementById('play').addEventListener('click', () => playAgentSound().catch(() => {}))
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.close()
})
