// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The watcher of a session's boards (those attached to it, and no others):
// it waits until the person gives a new
// signal on one of them (Review, which brings the questions asked since the
// last and the answers to the agent's questions; or an answer to a note the
// agent pinned), and then answers what it
// saw. A signal already reported is not reported again; one no longer
// standing is forgotten, so that a signal given again is new. Run by the app
// for the plugin's watcher hook (mcp/hooks.js), which wakes the session with
// what it answers.

import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { pairOf, readSidecar, writeAtomic } from './files.js'
import { cleanState, askedBy } from './board.js'
import { boardsOf } from './attachments.js'
import { sessionsDir } from './sessions.js'
import { alive } from './lock.js'

const one = (t) => String(t ?? '').replace(/\s+/g, ' ').slice(0, 300)
export const seenFile = (id) => join(sessionsDir(), `${id}.watched`)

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
      const asked = s.questions.filter((q) => askedBy(q) === 'person' && q.status === 'open').length
      // The answers sent with this Review, not those sent before.
      const answered = s.questions.filter((q) => askedBy(q) === 'agent' && q.status === 'answer-sent' && q.sentAt && q.sentAt === s.reviewAt).length
      out.push({
        key: ['review', board, s.reviewAt ?? ''].join('\t'),
        board,
        text: `Review on the board ${name} (${board}): read it now with board_read.${asked ? ` It holds ${asked} question${asked === 1 ? '' : 's'} for you, under "## Questions": answer each with board_answer (answers).` : ''}${answered ? ` It brings the person's answer${answered === 1 ? '' : 's'} to ${answered} of your questions, under "## Your questions", marked new.` : ''} Then send board_answer with reviewed: true.`,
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
