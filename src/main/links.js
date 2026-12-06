// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The app's own informational windows (the licences, the manual): their links,
// and the board's commands kept away from them.
import { shell } from 'electron'
import { fileURLToPath } from 'node:url'

// Links open in the system's browser or application, never inside the app.
// The menu's commands act on the board in front, not on such a window: off
// macOS the window has no menu bar, and the key that closes a tab or a window
// closes this window and goes no further.
export function lockDown(win) {
  if (process.platform !== 'darwin') win.setMenu(null)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !(input.meta || input.control) || input.alt || input.key.toLowerCase() !== 'w') return
    e.preventDefault()
    if (!win.isDestroyed()) win.close()
  })
  const open = (url) => (url.startsWith('file:') ? shell.openPath(fileURLToPath(url)) : shell.openExternal(url))
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|file):/i.test(url)) open(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault()
    if (/^(https?|file):/i.test(url)) open(url)
  })
}
