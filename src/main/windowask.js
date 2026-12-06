// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The main process's side of asking the window to carry out an agent's
// changes to the drawing. Each message carries the window's generation for
// the board shown; a window that does not answer within `timeoutMs` is
// reported as `{ timeout }`, and the request is sent again later. What the
// window did with each request is recorded here, by board and request id, so
// that a request sent again (its answer was late, or the page was reloaded on
// the same board) is answered with what was done, not done twice. A late
// answer is recorded too.
//
// This module imports nothing from Electron.

const KEEP = 500

export function createWindowAsk({ send, timeoutMs = 10000 }) {
  const waiters = new Map() // message number → its resolve
  const sent = new Map() // message number → board and request id
  const handled = new Map() // board and request id → what the window did
  let seq = 0
  const keep = (map, key, value) => {
    map.set(key, value)
    if (map.size > KEEP) map.delete(map.keys().next().value)
  }
  const isResult = (d) => Boolean(d) && !d.refused && !d.timeout && !d.wait
  return {
    // The askWindow of carryOutRequests, for `board` shown at `generation`.
    ask(board, generation) {
      return (request, id) => {
        const key = `${board}\0${id}`
        if (handled.has(key)) return Promise.resolve(handled.get(key))
        const n = ++seq
        keep(sent, n, key)
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            waiters.delete(n)
            resolve({ timeout: true })
          }, timeoutMs)
          waiters.set(n, (d) => {
            clearTimeout(timer)
            resolve(d)
          })
          send({ seq: n, id, request, generation })
        })
      }
    },
    // The window's answer to message `n`.
    reply(n, result) {
      const key = sent.get(n)
      sent.delete(n)
      if (key && isResult(result)) keep(handled, key, result)
      const w = waiters.get(n)
      waiters.delete(n)
      w?.(result)
    },
  }
}
