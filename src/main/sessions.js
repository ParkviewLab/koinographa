// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Claude Code sessions on this machine, as Koinographa's plugin records
// them: at each session's start, resume, clear and compaction, and at the end
// of each turn, its hooks write `~/.koinographa/sessions/<id>.json` with the
// session's folder, its project's name, and the process id of the Claude Code
// that runs it. The app lists the sessions running, to attach a board to one;
// the board tools' server, started by that same Claude Code, finds its
// session by its parent's process id.
//
// This module imports nothing from Electron.

import { readFile, readdir, mkdir, unlink } from 'node:fs/promises'
import { join, basename, dirname } from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { home, writeAtomic } from './files.js'
import { cleanId } from './settings.js'
import { alive } from './lock.js'

export const sessionsDir = () => join(home(), 'sessions')
export const sessionFile = (id) => join(sessionsDir(), `${id}.json`)
// Records of sessions whose Claude Code has ended are removed after a week.
const KEEP_MS = 7 * 24 * 3600 * 1000

const git = (cwd, args) =>
  new Promise((done) => execFile('git', ['-C', cwd, ...args], { timeout: 3000 }, (err, out) => done(err ? null : String(out).trim() || null)))

// A repository's name from its remote's address (`…/name.git`, `…:org/name`).
export function nameFromRemote(url) {
  const m = /([^/:]+?)(?:\.git)?\/?$/.exec(String(url ?? '').trim())
  return m ? m[1] : null
}

// The name of the project a folder belongs to: the repository's name, from
// its `origin` remote; without one, the folder holding the repository's
// common git directory (so that every worktree of a repository gives the same
// name); outside a repository, the folder's own name.
export async function projectName(cwd) {
  const remote = await git(cwd, ['config', '--get', 'remote.origin.url'])
  if (remote && nameFromRemote(remote)) return nameFromRemote(remote)
  const common = await git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  if (common) {
    // A repository's own `.git`, or a bare repository's folder.
    const dir = basename(common) === '.git' ? dirname(common) : common
    return basename(dir).replace(/\.git$/, '')
  }
  return basename(cwd) || null
}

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

// Records a session, keeping the time it was first recorded. `pid` is the
// process id of the Claude Code running it.
export async function registerSession({ id, cwd, pid, project = undefined }) {
  const sid = cleanId(id)
  if (!sid) return null
  const before = await readSession(sid)
  const where = typeof cwd === 'string' && cwd ? cwd : (before?.cwd ?? null)
  const name = project !== undefined ? project : where && (where !== before?.cwd || !before?.project) ? await projectName(where) : (before?.project ?? null)
  const record = { id: sid, cwd: where, project: name, pid: Number.isInteger(pid) ? pid : (before?.pid ?? null), at: before?.at ?? new Date().toISOString(), seenAt: new Date().toISOString() }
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

// The sessions running now: those whose Claude Code is running, the one
// recorded last for each Claude Code (a cleared session continues in the same
// process under a new id). Most recent first.
export async function runningSessions() {
  const byPid = new Map()
  for (const r of await allSessions()) {
    if (!alive(r.pid)) continue
    const have = byPid.get(r.pid)
    if (!have || r.at > have.at) byPid.set(r.pid, r)
  }
  return [...byPid.values()].sort((a, b) => (a.at < b.at ? 1 : -1))
}

// The session run by the Claude Code whose process id is `pid`: the one
// recorded last for it.
export async function sessionOfProcess(pid) {
  let best = null
  for (const r of await allSessions()) if (r.pid === pid && (!best || r.at > best.at)) best = r
  return best
}

// Removes the records of sessions whose Claude Code ended over a week ago.
export async function pruneSessions(now = Date.now()) {
  for (const r of await allSessions()) {
    if (alive(r.pid)) continue
    if (now - Date.parse(r.seenAt ?? r.at ?? 0) > KEEP_MS) await unlink(sessionFile(r.id)).catch(() => {})
  }
}

// How a session is named to the person: its project, its folder, when it
// started, and the start of its id.
export function sessionLabel(r) {
  const t = r.at ? new Date(r.at) : null
  const when = t && !Number.isNaN(t.getTime()) ? `${t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${t.toTimeString().slice(0, 5)}` : '?'
  return `${r.project ?? '(no project)'} · ${r.cwd ? basename(r.cwd) : '?'} · started ${when} · ${r.id.slice(0, 8)}`
}
