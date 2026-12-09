// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The parts of the menu that open the Settings window: on macOS the
// application menu (About, Settings…, the standard roles), elsewhere the end
// of the File menu. This module imports nothing from Electron.

const settingsItem = (open) => ({ label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: open })

// The application menu on macOS, named for the application.
export function appMenu(name, open) {
  return {
    label: name,
    submenu: [{ role: 'about' }, { type: 'separator' }, settingsItem(open), { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }],
  }
}

// What ends the File menu: nothing on macOS, where Settings… is in the
// application menu; elsewhere Settings… and Quit.
export function fileMenuEnd(isMac, open) {
  return isMac ? [] : [{ type: 'separator' }, settingsItem(open), { type: 'separator' }, { role: 'quit' }]
}
