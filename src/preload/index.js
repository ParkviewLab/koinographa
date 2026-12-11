// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The bridge between the window and the main process: the board's files, and
// the File menu's requests that need the window. Every write carries the
// generation the page was given when it opened the board, so that a write
// from a page since replaced is refused.
import { contextBridge, ipcRenderer } from 'electron'

const on = (channel) => (fn) => ipcRenderer.on(channel, (_e, payload) => fn(payload))
let generation = null
const write = (channel, ...args) => ipcRenderer.invoke(channel, generation, ...args)

contextBridge.exposeInMainWorld('koinographa', {
  board: {
    open: async () => {
      const info = await ipcRenderer.invoke('board:open')
      generation = info?.generation ?? null
      return info
    },
    save: (scene, opts) => write('board:save', scene, opts),
    reload: () => write('board:reload'),
    ready: () => write('board:ready'),
    picture: (qid, bytes) => write('board:picture', qid, bytes),
    setState: (next) => write('board:set-state', next),
    settleSidecar: (choice) => write('board:settle-sidecar', choice),
    rename: (name) => write('board:rename', name),
    // What the window did with an agent's changes to the drawing.
    requestDone: (seq, result) => write('board:request-done', seq, result),
    // After a flush: whether the window still holds edits it could not write.
    // Where the board is looked at: `{ zoom, x, y }`, the centre of the view.
    view: (v) => ipcRenderer.send('board:view', generation, v),
    flushed: (report) => ipcRenderer.invoke('board:flushed', report),
    // The sessions the board is attached to (the header's chip and its menu).
    sessions: () => ipcRenderer.invoke('board:sessions'),
    toggleSession: (id) => ipcRenderer.invoke('board:session-toggle', id),
    onSessions: on('board:sessions'),
    onExternal: on('board:external'),
    onState: on('board:state'),
    onSidecar: on('board:sidecar'),
    onFlush: on('board:flush'),
    onPlaced: on('board:placed'),
    // The sound for an agent's change: the main process decides when it plays.
    onSound: on('board:sound'),
    onStatus: on('board:status'),
    onRenamePrompt: on('board:rename-prompt'),
    // A request for the board of another generation (this page shows
    // another board now) is refused without being shown to the page.
    onRequest: (fn) => ipcRenderer.on('board:request', (_e, p) => (p && p.generation === generation ? fn(p) : ipcRenderer.invoke('board:request-done', generation, p?.seq, { refused: true }))),
  },
})

// Under Wayland a tab is dragged with the system's drag and drop, carrying
// only this data type of the app's own (the tab bar, src/renderer/src/tabbar.js,
// names the same). A tab let go on this page is reported to the main process,
// which moves it into this page's window. The page takes such a drag here, on
// the window in the capture phase, before the board's editor sees it, and
// stops it there; every other drag and drop reaches the editor as before.
// The listeners are installed only under Wayland, which the main process
// signals with an argument (src/main/index.js names the same).
const TAB_TYPE = 'application/x-koinographa-tab'
const carriesTab = (e) => [...(e.dataTransfer?.types ?? [])].includes(TAB_TYPE)
const takeTab = (e) => {
  if (!carriesTab(e)) return false
  e.stopImmediatePropagation()
  if (e.type !== 'dragleave') {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }
  return true
}
if (process.argv.includes('--koinographa-system-drag')) {
  for (const type of ['dragenter', 'dragover', 'dragleave']) window.addEventListener(type, takeTab, true)
  window.addEventListener(
    'drop',
    (e) => {
      if (!takeTab(e) || !e.isTrusted) return
      const id = Number(e.dataTransfer.getData(TAB_TYPE))
      if (Number.isInteger(id)) ipcRenderer.send('tabs:drop-on-page', id)
    },
    true,
  )
}
