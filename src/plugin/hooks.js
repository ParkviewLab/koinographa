// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The plugin's hooks, run by Claude Code with the hook's input on stdin.
//
// `session-start` (at startup, on resume, after /clear and after a
// compaction) records the session (sessions.js) and prints Koinographa's
// rules for the agent, with the session's boards, into the session's context.
//
// `rewake` is the watcher, run as an asyncRewake hook at the end of every
// turn and when a session is resumed: it waits for a new signal on the
// session's boards, then exits with code 2, which wakes the session, idle or
// not, with what it wrote to stderr. One watcher runs per session; a hook that
// finds one running exits at once. Never at a new session's start: there
// Claude Code waits for a SessionStart hook to finish before the session
// answers, asyncRewake or not, so a watcher would hold the session (as
// garnet-scoping found). A new session is watched from the end of its first
// turn. The watcher ends without a signal when its Claude Code has ended.

import { readFile } from 'node:fs/promises'
import { registerSession, pruneSessions, ownerPid, sessionOfProcess } from '../main/sessions.js'
import { boardsOf } from '../main/attachments.js'
import { pairOf } from '../main/files.js'
import { cleanId } from '../main/settings.js'
import { sessionContext } from './context.js'
import { watch, claimWatcher } from './watch.js'

export async function readInput(stream = process.stdin) {
  if (stream.isTTY) return {}
  let text = ''
  for await (const chunk of stream) text += chunk
  try {
    return JSON.parse(text) ?? {}
  } catch {
    return {}
  }
}

const sessionIdOf = (input, env) => cleanId(input?.session_id) ?? cleanId(env.CLAUDE_CODE_SESSION_ID)
// The session's folder: the one Claude Code was started in
// (CLAUDE_PROJECT_DIR, which a hook is given), not the folder the agent has
// moved to since.
const folderOf = (input, env) => env.CLAUDE_PROJECT_DIR || input?.cwd || null

// The text put into the session's context: the rules, then the boards
// attached to the session.
export async function startText({ input, rules, env = process.env, owner = ownerPid() }) {
  const id = sessionIdOf(input, env)
  const record = id ? await registerSession({ id, cwd: folderOf(input, env), pid: owner, start: true, transcript: input?.transcript_path }) : null
  await pruneSessions().catch(() => {})
  const boards = record ? await boardsOf({ session: record.id }) : []
  const list = boards.length
    ? `The Koinographa boards attached to this session:\n${boards.map((b) => `- ${pairOf(b.board).name}: ${b.board}`).join('\n')}`
    : 'No Koinographa board is attached to this session.'
  return `${rules.trim()}\n\n${list}\n`
}

// Answers the exit code and the text for stderr.
export async function rewake({ input, env = process.env, owner = ownerPid(), intervalMs = 1000 }) {
  if (input?.hook_event_name === 'SessionStart' && input?.source === 'startup') return { code: 0 }
  const id = sessionIdOf(input, env)
  if (!id) return { code: 0 }
  await registerSession({ id, cwd: folderOf(input, env), pid: owner, transcript: input?.transcript_path }).catch(() => {})
  const release = await claimWatcher(id)
  if (!release) return { code: 0 }
  try {
    const context = async () => {
      const c = await sessionContext({ env: { KOINOGRAPHA_SESSION: id }, cwd: folderOf(input, env) ?? process.cwd() })
      return { session: c.session }
    }
    // A Claude Code that has moved on to another session (cleared, or another
    // resumed in place) ends this one's watcher, so that the session it runs
    // now is not woken twice by one signal.
    const current = async () => (await sessionOfProcess(owner))?.id === id
    const fresh = await watch({ id, context, owner, current, intervalMs })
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

export async function main(argv = process.argv.slice(2)) {
  const input = await readInput()
  if (argv[0] === 'session-start') {
    const rules = await readFile(argv[1], 'utf8')
    process.stdout.write(await startText({ input, rules }))
    return 0
  }
  if (argv[0] === 'rewake') {
    const { code, text } = await rewake({ input })
    if (text) process.stderr.write(text + '\n')
    return code
  }
  process.stderr.write(`koinographa hooks: unknown command ${argv[0] ?? '(none)'}\n`)
  return 1
}
