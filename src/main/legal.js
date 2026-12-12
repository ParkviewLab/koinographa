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
import { lockDown } from './links.js'
import { openManualWindow } from './manual.js'
import { openAgentSetup } from './agentSetup.js'
import { ICON } from './icon.js'

// The bundle is in the app's resources when packaged, and at the project's
// root (made by `npm run legal`) when run from source.
function legalDir() {
  return app.isPackaged ? join(process.resourcesPath, 'legal') : join(app.getAppPath(), 'legal')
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
    icon: ICON,
    webPreferences: { contextIsolation: true, sandbox: true },
  })
  lockDown(licWin)
  licWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(licensesPage(legalDir())))
  licWin.on('closed', () => {
    licWin = null
  })
}

// The Help menu: About (on macOS the application menu has it), the manual, the
// licences window, Agent Set-up and the source code.
export function helpMenu(isMac) {
  return {
    role: 'help',
    submenu: [
      ...(isMac ? [] : [{ label: 'About Koinographa', click: () => app.showAboutPanel() }]),
      { label: 'Koinographa Manual', click: () => openManualWindow() },
      { label: 'Open Source Licenses…', click: () => openLicensesWindow() },
      { label: 'Agent Set-up…', click: () => openAgentSetup() },
      { label: 'Source Code on GitHub', click: () => shell.openExternal(SOURCE_URL) },
    ],
  }
}
