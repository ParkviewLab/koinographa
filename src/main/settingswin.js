// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Settings window: one window, small and fixed in size, whose page is
// built with the app's others. It is opened from the application menu
// (macOS) or the File menu, and focused if it is already open.
import { BrowserWindow } from 'electron'
import { join } from 'node:path'
import { ICON } from './icon.js'
import { lockDown } from './links.js'

let win = null

export function openSettingsWindow() {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    return win.focus()
  }
  win = new BrowserWindow({
    width: 460,
    height: 250,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    backgroundColor: '#17181a',
    title: 'Settings',
    icon: ICON,
    webPreferences: { preload: join(__dirname, '../preload/settings.js'), contextIsolation: true, sandbox: true, autoplayPolicy: 'no-user-gesture-required' },
  })
  lockDown(win)
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(`${process.env.ELECTRON_RENDERER_URL}/settings.html`)
  else win.loadFile(join(__dirname, '../renderer/settings.html'))
  win.on('closed', () => {
    win = null
  })
  return win
}

// Whether a message came from the Settings window's own page.
export const fromSettingsWindow = (sender) => Boolean(win) && !win.isDestroyed() && win.webContents === sender
