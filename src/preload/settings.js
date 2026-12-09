// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The bridge between the Settings window and the main process: the stored
// setting, and a change to it. Each answers `{ sound, error? }`.
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('settings', {
  get: () => ipcRenderer.invoke('settings:get'),
  setSound: (on) => ipcRenderer.invoke('settings:set-sound', on),
})
