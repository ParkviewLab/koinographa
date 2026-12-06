// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Help menu and the Open Source Licenses window, which lists the bundled
// packages and the board's fonts from the generated legal/ bundle (see the
// handbook's electron-tooling.md, "License notices + in-app viewer"). The
// window reaches no network: it is one page with its data in it, and a link
// opens in the system's browser.
import { app, BrowserWindow, shell } from 'electron'
import { join } from 'node:path'
import { SOURCE_URL, licensesPage } from './licenses-page.js'
import { fileURLToPath } from 'node:url'

// The bundle is in the app's resources when packaged, and at the project's
// root (made by `npm run legal`) when run from source.
function legalDir() {
  return app.isPackaged ? join(process.resourcesPath, 'legal') : join(app.getAppPath(), 'legal')
}

// Links open in the system's browser or application, never inside the app.
function lockDown(win) {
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

let licWin = null
export function openLicensesWindow() {
  if (licWin && !licWin.isDestroyed()) return licWin.focus()
  licWin = new BrowserWindow({
    width: 760,
    height: 660,
    minWidth: 460,
    minHeight: 360,
    backgroundColor: '#17181a',
    title: 'Open Source Licenses',
    webPreferences: { contextIsolation: true, sandbox: true },
  })
  lockDown(licWin)
  // The menu's commands act on the board in front, not on this window: off
  // macOS the window has no menu bar, and the key that closes a tab or a
  // window closes this window and goes no further.
  if (process.platform !== 'darwin') licWin.setMenu(null)
  licWin.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !(input.meta || input.control) || input.alt || input.key.toLowerCase() !== 'w') return
    e.preventDefault()
    licWin?.close()
  })
  licWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(licensesPage(legalDir())))
  licWin.on('closed', () => {
    licWin = null
  })
}

// The Help menu: About (on macOS the application menu has it), the licences
// window and the source code.
export function helpMenu(isMac) {
  return {
    role: 'help',
    submenu: [
      ...(isMac ? [] : [{ label: 'About Koinographa', click: () => app.showAboutPanel() }]),
      { label: 'Open Source Licenses…', click: () => openLicensesWindow() },
      { label: 'Source Code on GitHub', click: () => shell.openExternal(SOURCE_URL) },
    ],
  }
}
