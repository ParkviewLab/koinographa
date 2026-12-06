// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Claude Code sessions on this machine, as Koinographa's plugin records
// them: at each session's start, resume, clear and compaction, and at the end
// of each turn, its hooks write `~/.koinographa/sessions/<id>.json` with the
// session's folder and the process id of the Claude Code that runs it. The app lists the sessions running, to attach a board to one;
// the board tools' server, started by that same Claude Code, finds its
// session by its parent's process id.
//
// This module imports nothing from Electron.

import { readFile, readdir, mkdir, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { execFileSync } from 'node:child_process'
import { home, writeAtomic } from './files.js'
import { cleanId } from './settings.js'
import { alive } from './lock.js'

export const sessionsDir = () => join(home(), 'sessions')
export const sessionFile = (id) => join(sessionsDir(), `${id}.json`)
// Records of sessions whose Claude Code has ended are removed after a week.
const KEEP_MS = 7 * 24 * 3600 * 1000

// A process's parent and command name, from `ps`; null when it cannot be read.
function psLookup(pid) {
  try {
    const out = execFileSync('ps', ['-o', 'ppid=', '-o', 'comm=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 }).trim()
    const m = /^(\d+)\s+(.*)$/.exec(out)
    return m ? { ppid: Number(m[1]), comm: m[2] } : null
  } catch {
    return null
  }
}

// The Claude Code a hook or the board tools' server runs under: the parent
// process, or, when Claude Code started it through a shell that did not hand
// its process over (`sh -c …`), the first parent that is not a shell, at most
// three levels up.
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh'])
export function ownerPid(start = process.ppid, lookup = psLookup) {
  let pid = start
  for (let i = 0; i < 3; i++) {
    const p = lookup(pid)
    if (!p || !SHELLS.has(basename(p.comm).replace(/^-/, '')) || !(p.ppid > 1)) break
    pid = p.ppid
  }
  return pid
}

// Records a session, keeping the time it was first recorded; `seenAt` is the
// last time it was recorded, which tells the session a Claude Code runs now
// (one resumed in place is recorded again under its earlier id). `pid` is the
// process id of the Claude Code running it. The session's folder is set at
// its start (`start`), from the folder Claude Code was started in, and
// otherwise only when the session has none yet: an agent that moves to
// another folder during the session does not change it.
export async function registerSession({ id, cwd, pid, start = false }) {
  const sid = cleanId(id)
  if (!sid) return null
  const before = await readSession(sid)
  const fresh = start || !before?.cwd
  const where = fresh && typeof cwd === 'string' && cwd ? cwd : (before?.cwd ?? null)
  const record = { id: sid, cwd: where, pid: Number.isInteger(pid) ? pid : (before?.pid ?? null), at: before?.at ?? new Date().toISOString(), seenAt: new Date().toISOString() }
  await mkdir(sessionsDir(), { recursive: true })
  await writeAtomic(sessionFile(sid), JSON.stringify(record, null, 2) + '\n')
  return record
}

export async function readSession(id) {
  const sid = cleanId(id)
  if (!sid) return null
  try {
    const r = JSON.parse(await readFile(sessionFile(sid), 'utf8'))
    return r && r.id === sid ? r : null
  } catch {
    return null
  }
}

export async function allSessions() {
  const names = await readdir(sessionsDir()).catch(() => [])
  const out = []
  for (const n of names) {
    if (!n.endsWith('.json')) continue
    const r = await readSession(n.slice(0, -5))
    if (r) out.push(r)
  }
  return out
}

// Of two records, whether `a` was recorded more lately than `b`.
const later = (a, b) => (a.seenAt ?? a.at ?? '') > (b.seenAt ?? b.at ?? '')

// The sessions running now: those whose Claude Code is running, the one
// recorded last for each Claude Code (a cleared session continues in the same
// process under a new id; a resumed one, under its earlier id). Most recent
// first.
export async function runningSessions() {
  const byPid = new Map()
  for (const r of await allSessions()) {
    if (!alive(r.pid)) continue
    const have = byPid.get(r.pid)
    if (!have || later(r, have)) byPid.set(r.pid, r)
  }
  return [...byPid.values()].sort((a, b) => (later(a, b) ? -1 : 1))
}

// The session run by the Claude Code whose process id is `pid`: the one
// recorded last for it.
export async function sessionOfProcess(pid) {
  let best = null
  for (const r of await allSessions()) if (r.pid === pid && (!best || later(r, best))) best = r
  return best
}

// Removes the records of sessions whose Claude Code ended over a week ago.
export async function pruneSessions(now = Date.now()) {
  for (const r of await allSessions()) {
    if (alive(r.pid)) continue
    if (now - Date.parse(r.seenAt ?? r.at ?? 0) > KEEP_MS) await unlink(sessionFile(r.id)).catch(() => {})
  }
}

// How a session is named to the person: its folder (the home folder written
// ~), when it started, and the start of its id.
export function sessionLabel(r) {
  const t = r.at ? new Date(r.at) : null
  const when = t && !Number.isNaN(t.getTime()) ? `${t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${t.toTimeString().slice(0, 5)}` : '?'
  const h = homedir()
  const folder = typeof r.cwd === 'string' && r.cwd ? (r.cwd === h || r.cwd.startsWith(`${h}/`) ? `~${r.cwd.slice(h.length)}` : r.cwd) : '?'
  return `${folder} · started ${when} · ${r.id.slice(0, 8)}`
}
