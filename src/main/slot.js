// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// One open board and the page that shows it, in its tab: the main process's
// side of the board, whether its tab is in front or not. Each tab has a page
// of its own for its whole life, so a board is never replaced in a page; the
// page's generation moves on only when the page is loaded again. The slot
// saves the page's pending edits, settles held ones with the person, and
// carries out the agents' requests for its board as they arrive, telling
// `onAgentChange` of each that visibly changed the board.
//
// `send(channel, payload)` reaches the tab's page. This module imports
// nothing from Electron.

import { watch } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { openBoard } from './board.js'
import { isDraft } from './files.js'
import { getView } from './views.js'
import { createGate } from './gate.js'
import { settleHeld } from './held.js'
import { requestsDir } from './requests.js'
import { carryOutRequests } from './agentside.js'
import { createWindowAsk } from './windowask.js'

export function createSlot(drawing, { send, flushTimeoutMs = 10000, askTimeoutMs = 10000, onAgentChange = () => {} } = {}) {
  const gate = createGate()
  const board = openBoard(drawing, { onExternal: () => send('board:external'), onState: (s) => send('board:state', s), onSidecar: (n) => send('board:sidecar', n) })
  // The page's editor is mounted for this generation: requests can be
  // carried out.
  let ready = false
  let closed = false
  // While its tab, its window or the app is being closed, the board takes no
  // agent's request; the requests wait in their folder.
  let paused = false
  let flushWaiters = []
  let settling = null
  let watcher = null
  let taking = null
  let takeAgain = false
  const waitingTold = new Set()
  const windowAsk = createWindowAsk({ send: (message) => send('board:request', message), timeoutMs: askTimeoutMs })

  const describe = () => {
    const p = board.paths
    return { path: p.drawing, name: p.name, dir: p.dir, draft: isDraft(p.drawing) }
  }

  // The page's pending edits are saved (held ones settled as `settle` says:
  // 'keep', 'reload', or null; the side-car too when `sidecar` says it is
  // held), then every write asked for is done. Answers whether the page still
  // holds edits it could not write.
  function flush(settle = null, sidecar = false) {
    const settled = async (r) => (await board.settled(), r)
    if (closed) return settled({ drawing: false })
    return new Promise((resolve) => {
      // A page that does not answer (it has stopped) holds nothing that can
      // still be written.
      const timer = setTimeout(() => resolve({ drawing: false }), flushTimeoutMs)
      flushWaiters.push((report) => {
        clearTimeout(timer)
        resolve({ drawing: report?.held === true })
      })
      send('board:flush', { settle, sidecar })
    }).then(settled)
  }

  // What is held back from the board's files after a flush.
  async function pending(settle) {
    // The page settles a held side-car itself, so that the balloons of the
    // questions dropped with it go too.
    const { drawing } = await flush(settle, settle != null ? await board.heldSidecar() : false)
    return { drawing, sidecar: await board.heldSidecar() }
  }

  // Carries out the requests waiting for the board, oldest first, while the
  // page's editor is mounted.
  function takeRequests() {
    if (taking) {
      takeAgain = true
      return taking
    }
    taking = (async () => {
      do {
        takeAgain = false
        if (!ready || closed || paused) break
        const generation = gate.current()
        const current = () => ready && !closed && !paused && gate.current() === generation
        await carryOutRequests({ board, askWindow: windowAsk.ask(board.paths.drawing, generation), current, told: waitingTold, changed: onAgentChange, flush: () => flush() }).catch(() => {})
      } while (takeAgain)
    })().finally(() => {
      taking = null
    })
    return taking
  }

  // The requests for the board are watched where the board is now.
  async function watchRequests() {
    watcher?.close()
    watcher = null
    if (closed) return
    const dir = requestsDir(board.paths.drawing)
    try {
      await mkdir(dir, { recursive: true })
      if (closed) return
      watcher = watch(dir, () => takeRequests())
      watcher.on('error', () => {})
    } catch {}
    takeRequests()
  }
  watchRequests()

  return {
    board,
    describe,
    get drawing() {
      return board.paths.drawing
    },
    get ready() {
      return ready
    },
    // The page asks for its board: a new generation, and the board read.
    async open() {
      const generation = gate.next()
      ready = false
      try {
        // With the view the board was left in, if one is kept.
        return { ...describe(), generation, view: await getView(board.paths.drawing).catch(() => null), ...(await board.load()) }
      } catch (err) {
        return { ...describe(), generation, error: err.message }
      }
    },
    // Whether a write carries the page's present generation.
    admits: (token) => !closed && gate.admits(token),
    // The page's editor is mounted.
    markReady(token) {
      if (!gate.admits(token) || closed) return false
      board.ready()
      ready = true
      takeRequests()
      return true
    },
    // What the page did with an agent's changes to the drawing.
    requestDone(token, seq, result) {
      windowAsk.reply(seq, gate.admits(token) ? (result ?? {}) : { refused: true })
    },
    // The page's answer to a flush.
    flushed(report) {
      for (const done of flushWaiters.splice(0)) done(report)
    },
    flush,
    pending,
    takeRequests,
    // After Rename, Move To or Save As: the requests are watched in the
    // board's new place.
    moved: () => watchRequests(),
    // Before the board is closed, saved elsewhere, renamed or moved: its
    // pending edits are written, and any held back are settled by the
    // person. `ask(held)` answers 'keep', 'discard' or 'cancel';
    // `failed(err)` is told of an error on the way and answers whether to go
    // on anyway; `unwritten()` is told that what was kept could not be
    // written. Answers whether the action may proceed. One settling at a time.
    settle({ ask, failed, unwritten }) {
      settling ??= (async () => {
        try {
          const r = await settleHeld({ pending, ask, settleSidecar: (choice) => board.settleSidecar(choice) })
          if (r.held) await unwritten?.()
          return r.go
        } catch (err) {
          return (await failed?.(err)) === true
        }
      })().finally(() => {
        settling = null
      })
      return settling
    },
    // Closing begins: no request is taken until `resume`, the closing
    // having been cancelled. Answers once a pass under way has stopped.
    pause() {
      paused = true
      return taking ?? Promise.resolve()
    },
    resume() {
      paused = false
      takeRequests()
    },
    get paused() {
      return paused
    },
    // The tab is closed: nothing more is written or carried out for it.
    close() {
      closed = true
      ready = false
      watcher?.close()
      watcher = null
      board.close()
      for (const done of flushWaiters.splice(0)) done({ held: false })
    },
  }
}
