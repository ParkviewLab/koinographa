// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Agent Set-up window's preload: the two calls its page makes.
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('agentSetup', {
  state: () => ipcRenderer.invoke('agent:state'),
  run: () => ipcRenderer.invoke('agent:run'),
})
