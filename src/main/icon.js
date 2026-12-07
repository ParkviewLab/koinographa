// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The app's icon, for the windows and, run from source, the Dock. Its source
// is build/icon.svg; `npm run icon` renders build/icon.png from it. The
// installers carry the icon electron-builder derives from that PNG: macOS
// takes the Dock's icon from the bundle, and Linux the launcher's from the
// desktop entry. A window's own icon is used on Linux (macOS ignores it).
import { app } from 'electron'
import ICON from '../../build/icon.png?asset'

export { ICON }

// Run from source, macOS shows Electron's icon in the Dock; the app's is set
// in its place. A packaged app has its own already.
export function setDockIcon() {
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(ICON)
}
