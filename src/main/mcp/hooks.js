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
// that finds one running is answered at once with code 0. Never at a new
// session's start: there Claude Code waits for a SessionStart hook to finish
// before the session answers, asyncRewake or not, so a watcher would hold the
// session (as garnet-scoping found). A new session is watched from the end of
// its first turn. The watch ends without a signal when its Claude Code has
// ended, when that Claude Code runs another session, or when the request's
// connection closes (`signal`).
//
// This module imports nothing from Electron.

import { boardsOf } from '../attachments.js'
import { pairOf } from '../files.js'
import { sessionOfProcess } from '../sessions.js'
import { watch, claimWatcher } from '../watch.js'
import { ingestIncoming } from '../incoming.js'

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
  const release = await claimWatcher(id)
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
      'Handle it as the Koinographa rules given at the start of this session say. The watcher restarts by itself at the end of your turn; do not start one.',
    ].join('\n')
    return { code: 2, text }
  } finally {
    await release()
  }
}
