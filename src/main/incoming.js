// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The sessions the plugin's hooks report. The hooks are bash scripts with no
// JSON reader, so each leaves a record of its own in
// `~/.koinographa/sessions/incoming/`, made under a hidden name and renamed
// into place: a few header lines, `key value` each, then an empty line, then
// the hook's input as Claude Code gave it on stdin:
//
//   koinographa-hook 1
//   kind start            (the session-start hook; `turn` for the watcher)
//   owner 4242            (the Claude Code running the session)
//   project /a/folder     (CLAUDE_PROJECT_DIR, the folder it was started in)
//   session <id>          (CLAUDE_CODE_SESSION_ID, when it is set)
//
//   {"session_id": …, "cwd": …, "transcript_path": …, …}
//
// The app records each session from them (sessions.js) as they appear and at
// its start, oldest first, so that a session started while the app was
// closed is known when it opens, and removes each record once read. The
// watcher's request to the app carries the same record.
//
// This module imports nothing from Electron.

import { readFile, readdir, unlink, stat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { sessionsDir, registerSession, pruneSessions } from './sessions.js'
import { cleanId } from './settings.js'

export const incomingDir = () => join(sessionsDir(), 'incoming')

// A record's parts: `{ kind, owner, id, cwd, transcript, input }`, where
// `input` is the hook's input (an empty object when it is not JSON), `id` the
// session's id (from the input, else the environment's), `cwd` the session's
// folder (the folder Claude Code was started in, else the input's), and
// `owner` the Claude Code's process id or null.
export function parseRecord(text) {
  const s = String(text ?? '')
  const cut = s.indexOf('\n\n')
  const head = cut < 0 ? s : s.slice(0, cut)
  const body = cut < 0 ? '' : s.slice(cut + 2)
  const h = {}
  for (const line of head.split('\n')) {
    const at = line.indexOf(' ')
    if (at > 0) h[line.slice(0, at)] = line.slice(at + 1)
  }
  let input = {}
  try {
    const v = JSON.parse(body)
    if (v && typeof v === 'object' && !Array.isArray(v)) input = v
  } catch {}
  const owner = Number(h.owner)
  return {
    kind: h.kind === 'start' ? 'start' : 'turn',
    owner: Number.isInteger(owner) && owner > 1 ? owner : null,
    id: cleanId(input.session_id) ?? cleanId(h.session),
    cwd: h.project || (typeof input.cwd === 'string' && input.cwd) || null,
    transcript: typeof input.transcript_path === 'string' ? input.transcript_path : null,
    input,
  }
}

// Records the session a record names; answers the session's record, or null.
export async function registerRecord(r) {
  if (!r.id) return null
  return registerSession({ id: r.id, cwd: r.cwd, pid: r.owner, start: r.kind === 'start', transcript: r.transcript })
}

// Reads the records waiting, oldest first, one at a time: each is recorded
// and then removed. Calls are taken in turn, never two at once.
let running = Promise.resolve()
export function ingestIncoming() {
  const next = running.then(ingestOnce, ingestOnce)
  running = next.catch(() => {})
  return next
}

async function ingestOnce() {
  const dir = incomingDir()
  const names = (await readdir(dir).catch(() => [])).filter((n) => !n.startsWith('.'))
  const files = []
  for (const n of names) {
    const s = await stat(join(dir, n)).catch(() => null)
    if (s?.isFile()) files.push({ file: join(dir, n), n, t: s.mtimeMs })
  }
  files.sort((a, b) => a.t - b.t || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0))
  let started = false
  for (const { file } of files) {
    const text = await readFile(file, 'utf8').catch(() => null)
    if (text !== null) {
      const r = parseRecord(text)
      await registerRecord(r).catch(() => {})
      if (r.kind === 'start') started = true
    }
    await unlink(file).catch(() => {})
  }
  if (started) await pruneSessions().catch(() => {})
  return files.length
}

export const ensureIncomingDir = () => mkdir(incomingDir(), { recursive: true })
