// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The watcher of a session's boards (those attached to it, and no others):
// it waits until the person gives a new
// signal on one of them (Review, which brings the questions asked since the
// last; or an answer to a note the agent pinned), and then answers what it
// saw. A signal already reported is not reported again; one no longer
// standing is forgotten, so that a signal given again is new. Run by the app
// for the plugin's watcher hook (mcp/hooks.js), which wakes the session with
// what it answers.

import { readFile, mkdir, open, unlink, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { pairOf, readSidecar, writeAtomic } from './files.js'
import { cleanState } from './board.js'
import { boardsOf } from './attachments.js'
import { sessionsDir } from './sessions.js'
import { alive } from './lock.js'

const one = (t) => String(t ?? '').replace(/\s+/g, ' ').slice(0, 300)
export const seenFile = (id) => join(sessionsDir(), `${id}.watched`)
export const pidFile = (id) => join(sessionsDir(), `${id}.watcher.pid`)

// The signals standing on the boards, each `{ key, board, text }`: the key
// names the signal, its board and when it was given, tab-separated. Answers
// them with the boards that could be read.
export async function standingSignals(boards) {
  const out = []
  const read = new Set()
  for (const { board } of boards) {
    const sc = await readSidecar(pairOf(board).sidecar)
    if (sc.problem || !sc.raw) continue
    read.add(board)
    const s = cleanState(sc.raw)
    const name = pairOf(board).name
    if (s.review) {
      const asked = s.questions.filter((q) => q.status === 'open').length
      out.push({
        key: ['review', board, s.reviewAt ?? ''].join('\t'),
        board,
        text: `Review on the board ${name} (${board}): read it now with board_read.${asked ? ` It holds ${asked} question${asked === 1 ? '' : 's'} for you, under "## Questions": answer each with board_answer (answers).` : ''} Then send board_answer with reviewed: true.`,
      })
    }
    for (const n of s.notes) {
      if (n.status === 'open' || !n.answeredAt) continue
      const how = n.status === 'corrected' ? `corrected: "${one(n.reply)}"` : n.status
      out.push({ key: ['note', board, n.id, n.answeredAt].join('\t'), board, text: `The person answered your note on the board ${name} (id ${n.id}, "${one(n.text)}"): ${how}.` })
    }
  }
  return { signals: out, read }
}

async function readSeen(id) {
  return new Set((await readFile(seenFile(id), 'utf8').catch(() => '')).split('\n').filter((k) => k.includes('\t')))
}
async function writeSeen(id, keys) {
  await mkdir(sessionsDir(), { recursive: true })
  await writeAtomic(seenFile(id), [...keys].join('\n') + '\n')
}

// Looks once: answers the descriptions of the new signals (none: an empty
// list), and records what stands as seen. A signal no longer standing is
// forgotten only on a board that was read, so that a board missing for a
// moment (being synchronised, say) does not send its standing Review again.
export async function look(id, boards) {
  const { signals, read } = await standingSignals(boards)
  const seen = await readSeen(id)
  const fresh = signals.filter((s) => !seen.has(s.key))
  const keys = new Set([...signals.map((s) => s.key), ...[...seen].filter((k) => !read.has(k.split('\t')[1]))])
  // Written only when what stands has changed, not at every look.
  if (keys.size !== seen.size || [...keys].some((k) => !seen.has(k))) await writeSeen(id, keys)
  return fresh.map((s) => s.text)
}

// Watches until a new signal stands on one of the session's boards (answers
// their descriptions), or until `owner`, the Claude Code running the
// session, has ended, or `current()` says it runs another session now
// (answers null), or until `signal` (an AbortSignal) is aborted, which ends
// it before it looks again (answers null). The session's boards are looked up
// again every `refreshMs`, since they may be attached while it watches.
export async function watch({ id, context, owner = null, current = null, signal = null, intervalMs = 1000, refreshMs = 15000 }) {
  let boards = []
  let found = 0
  let checked = Date.now()
  const pause = () =>
    new Promise((r) => {
      const done = () => (clearTimeout(t), signal?.removeEventListener('abort', done), r())
      const t = setTimeout(done, intervalMs)
      signal?.addEventListener('abort', done, { once: true })
    })
  for (;;) {
    if (signal?.aborted) return null
    if (owner && !alive(owner)) return null
    if (current && Date.now() - checked >= Math.min(refreshMs, 5000)) {
      checked = Date.now()
      if (!(await current())) return null
    }
    if (Date.now() - found >= refreshMs) {
      boards = await boardsOf(await context()).catch(() => boards)
      found = Date.now()
    }
    if (signal?.aborted) return null
    const fresh = await look(id, boards)
    if (fresh.length) return fresh
    await pause()
  }
}

// One watcher per session: answers a release function, or null when another
// watcher of the session is running. The claim holds the process id of its
// holder: the app, for every watcher it runs (and an earlier version's
// watcher process, for its own), so that a claim left by an app that has
// ended is taken over.
export async function claimWatcher(id) {
  const file = pidFile(id)
  await mkdir(sessionsDir(), { recursive: true })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const h = await open(file, 'wx')
      await h.writeFile(String(process.pid))
      await h.close()
      return async () => {
        const pid = Number((await readFile(file, 'utf8').catch(() => '')).trim())
        if (pid === process.pid) await unlink(file).catch(() => {})
      }
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      const pid = Number((await readFile(file, 'utf8').catch(() => '')).trim())
      if (alive(pid)) return null
      // A file just made, whose maker has not yet written its id in it.
      const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity)
      if (!(pid > 0) && age < 2000) return null
      await unlink(file).catch(() => {})
    }
  }
  return null
}
