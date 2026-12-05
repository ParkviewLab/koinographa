// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The bridge between the window and the main process: the board's files, and
// the File menu's requests that need the window.
import { contextBridge, ipcRenderer } from 'electron'

const on = (channel) => (fn) => ipcRenderer.on(channel, (_e, payload) => fn(payload))

contextBridge.exposeInMainWorld('koinographa', {
  board: {
    open: () => ipcRenderer.invoke('board:open'),
    save: (scene) => ipcRenderer.invoke('board:save', scene),
    ready: () => ipcRenderer.invoke('board:ready'),
    picture: (qid, bytes) => ipcRenderer.invoke('board:picture', qid, bytes),
    setState: (next) => ipcRenderer.invoke('board:set-state', next),
    rename: (name) => ipcRenderer.invoke('board:rename', name),
    flushed: () => ipcRenderer.invoke('board:flushed'),
    onExternal: on('board:external'),
    onState: on('board:state'),
    onFlush: on('board:flush'),
    onPlaced: on('board:placed'),
    onStatus: on('board:status'),
    onRenamePrompt: on('board:rename-prompt'),
  },
})
