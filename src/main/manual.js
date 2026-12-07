// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Koinographa Manual window: docs/manual.md, the manual shipped with the
// app, made into a page (manual-page.js) and shown in a window of its own, as
// the licences are. Nothing is fetched: the manual of the installed version is
// the one read.
import { app, BrowserWindow } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lockDown } from './links.js'
import { manualPage } from './manual-page.js'
import { ICON } from './icon.js'

// Among the app's resources when packaged (electron-builder.yml, extraResources),
// else in the project's docs/.
const manualPath = () => (app.isPackaged ? join(process.resourcesPath, 'manual.md') : join(app.getAppPath(), 'docs', 'manual.md'))

let win = null
export function openManualWindow() {
  if (win && !win.isDestroyed()) return win.focus()
  let md
  try {
    md = readFileSync(manualPath(), 'utf8')
  } catch (err) {
    md = `# Koinographa manual\n\nThe manual could not be read: ${err.message}`
  }
  win = new BrowserWindow({ width: 820, height: 760, minWidth: 460, minHeight: 360, backgroundColor: '#17181a', title: 'Koinographa Manual', icon: ICON, webPreferences: { contextIsolation: true, sandbox: true } })
  lockDown(win)
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(manualPage(md)))
  win.on('closed', () => {
    win = null
  })
}
