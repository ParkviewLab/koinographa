// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The bridge between a window's tab bar and the main process: the tabs to
// draw, and what the person does with them (select, close, drag).
import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('tabbar', {
  onState: (fn) => ipcRenderer.on('tabs:state', (_e, s) => fn(s)),
  // A dragged tab is over this bar (the bar is outlined).
  onHover: (fn) => ipcRenderer.on('tabs:hover', (_e, on) => fn(on)),
  select: (id) => ipcRenderer.send('tabs:select', id),
  close: (id) => ipcRenderer.send('tabs:close', id),
  // A drag begins; it ends with `index`, the place among this bar's tabs
  // where the pointer was let go, or null when it was let go off the bar.
  dragStart: (id) => ipcRenderer.send('tabs:drag-start', id),
  dragEnd: (id, index) => ipcRenderer.send('tabs:drag-end', { id, index }),
  // A drag given up (Escape, or the pointer taken away): nothing moves.
  dragCancel: (id) => ipcRenderer.send('tabs:drag-cancel', id),
})
