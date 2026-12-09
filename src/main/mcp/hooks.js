// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What the app answers to the plugin's hooks (plugin/koinographa/hooks/),
// which are bash scripts and send it the record they leave for the session
// (incoming.js).
//
// The session-start hook (at startup, on resume, after /clear and after a
// compaction) prints Koinographa's rules and then asks for `boardsText`: the
// boards attached to the session.
//
// The watcher is run by Claude Code as an asyncRewake hook at the end of every
// turn and when a session is resumed. It asks for `rewake`, which waits for a
// new signal on the session's boards and answers exit code 2 with the text
// that wakes the session, idle or not. One watcher runs per session; a request
// that finds one running is answered at once with code 0; the claims are kept
// in the app's memory, since every watch runs here. Never at a new
// session's start: there Claude Code waits for a SessionStart hook to finish
// before the session answers, asyncRewake or not, so a watcher would hold the
// session (as garnet-scoping found). A new session is watched from the end of
// its first turn. The watch ends without a signal when its Claude Code has
// ended, when that Claude Code runs another session, or when the request's
// connection closes (`signal`).
//
// This module imports nothing from Electron.

import { readdir, readFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { boardsOf } from '../attachments.js'
import { pairOf } from '../files.js'
import { sessionOfProcess, sessionsDir } from '../sessions.js'
import { watch } from '../watch.js'
import { ingestIncoming } from '../incoming.js'
import { alive } from '../lock.js'

// The sessions watched now. A claim answers a release function, or null when
// the session is watched already.
const claims = new Set()
export function claimWatch(id) {
  if (claims.has(id)) return null
  claims.add(id)
  let held = true
  return () => {
    if (held) claims.delete(id)
    held = false
  }
}
export const watching = (id) => claims.has(id)

// The claim files of earlier versions (sessions/<id>.watcher.pid), which this
// one does not read: those whose holder has ended are removed. A live holder
// is a watcher of the earlier plugin, still running in a session started with
// it, whose file keeps its own copies from running twice.
export async function removeStaleClaimFiles() {
  const dir = sessionsDir()
  for (const n of await readdir(dir).catch(() => [])) {
    if (!n.endsWith('.watcher.pid')) continue
    const pid = Number((await readFile(join(dir, n), 'utf8').catch(() => '')).trim())
    if (!alive(pid)) await unlink(join(dir, n)).catch(() => {})
  }
}

// The line or lines that follow the rules in the session's context.
export async function boardsText(record) {
  const boards = record.id ? await boardsOf({ session: record.id }) : []
  return boards.length ? `The Koinographa boards attached to this session:\n${boards.map((b) => `- ${pairOf(b.board).name}: ${b.board}`).join('\n')}` : 'No Koinographa board is attached to this session.'
}

// Answers `{ code, text }`: the watcher's exit code and the text for stderr.
export async function rewake(record, { signal = null, intervalMs = 1000 } = {}) {
  if (record.input?.hook_event_name === 'SessionStart' && record.input?.source === 'startup') return { code: 0 }
  const id = record.id
  if (!id) return { code: 0 }
  // The record the hook left is read first, so that the session is known by
  // its Claude Code before it is watched.
  await ingestIncoming().catch(() => {})
  if (signal?.aborted) return { code: 0 }
  const release = claimWatch(id)
  if (!release) return { code: 0 }
  try {
    const owner = record.owner
    const context = async () => ({ session: id })
    // A Claude Code that has moved on to another session (cleared, or another
    // resumed in place) ends this one's watcher, so that the session it runs
    // now is not woken twice by one signal.
    const current = owner ? async () => (await sessionOfProcess(owner))?.id === id : null
    const fresh = await watch({ id, context, owner, current, signal, intervalMs })
    if (!fresh) return { code: 0 }
    const text = [
      'Koinographa: the person signalled on a board of this session.',
      ...fresh.map((t) => `- ${t}`),
      'If the board tools are missing because Koinographa was closed when this session started, and it is open now, connect to them with a ToolSearch whose query is exactly `plugin:koinographa:koinographa`.',
      'Handle it as the Koinographa rules given at the start of this session say. The watcher restarts by itself at the end of your turn; do not start one.',
    ].join('\n')
    return { code: 2, text }
  } finally {
    release()
  }
}
