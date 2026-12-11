// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Holds each open board's last reported view, and writes it: a delay after the
// last report (a pan or zoom), and on `flush`, when the board closes, since
// the page may be gone by then. The view is kept by tab, not by drawing, and
// the drawing is asked for at the moment of writing, so that a view follows
// its board when the board is renamed, moved or saved elsewhere.
//
// `drawingOf(tabId)` answers the tab's drawing; undefined when the tab is
// gone (its view is dropped), and null when it cannot be written just now
// (a board being renamed), when the write is tried again. `save(entries)`
// writes `[[drawing, view], …]` in one go.
//
// This module imports nothing from Electron.

import { cleanView } from './views.js'

export const VIEW_DELAY_MS = 500

export function createViewKeeper({ drawingOf, save, delay = VIEW_DELAY_MS }) {
  const held = new Map() // tab id → { view, dirty, timer, writing }

  const entry = (id) => {
    let e = held.get(id)
    if (!e) held.set(id, (e = { view: null, dirty: false, timer: null, writing: null }))
    return e
  }

  // The entries to write for `ids`, their dirty marks cleared.
  function take(ids) {
    const out = []
    for (const id of ids) {
      const e = held.get(id)
      if (!e?.dirty) continue
      const drawing = drawingOf(id)
      if (drawing === undefined) {
        forget(id)
        continue
      }
      if (drawing === null) continue
      e.dirty = false
      out.push({ id, entry: [drawing, e.view] })
    }
    return out
  }

  async function write(ids) {
    const batch = take(ids)
    if (!batch.length) return
    const done = (async () => {
      try {
        await save(batch.map((b) => b.entry))
      } catch {
        // Not written: still to be, at the next report or flush.
        for (const b of batch) {
          const e = held.get(b.id)
          if (e) e.dirty = true
        }
      }
    })()
    for (const b of batch) {
      const e = held.get(b.id)
      if (e) e.writing = done
    }
    await done
    for (const b of batch) {
      const e = held.get(b.id)
      if (e?.writing === done) e.writing = null
    }
  }

  function arm(id) {
    const e = entry(id)
    clearTimeout(e.timer)
    e.timer = setTimeout(async () => {
      e.timer = null
      await write([id])
      if (held.get(id)?.dirty) arm(id)
    }, delay)
  }

  function forget(id) {
    const e = held.get(id)
    if (!e) return
    clearTimeout(e.timer)
    held.delete(id)
  }

  return {
    // The page reported the tab's view.
    report(id, view) {
      const v = cleanView(view)
      if (!v) return
      const e = entry(id)
      e.view = v
      e.dirty = true
      arm(id)
    },
    // The tab's views not yet written are written now (before its board
    // closes), and a write under way for them is waited for.
    async flush(ids) {
      const list = [...ids]
      await Promise.all(list.map((id) => held.get(id)?.writing))
      await write(list)
    },
    // The last view reported for a tab, written or not.
    latest: (id) => held.get(id)?.view ?? null,
    // The tab's view `view` (as `latest` answered) has been carried to another
    // drawing, and is not to be written again as it is; a view reported since
    // is still to be written.
    carried(id, view) {
      const e = held.get(id)
      if (e && e.view === view) e.dirty = false
    },
    forget,
  }
}
