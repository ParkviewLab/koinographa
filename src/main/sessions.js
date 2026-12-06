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
import { realpathSync } from 'node:fs'
import { join, basename, dirname, resolve } from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { home, writeAtomic, exists } from './files.js'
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

// The name of the repository a folder is in: its `origin` remote's; without
// one, the folder holding the repository's common git directory, so that
// every worktree of a repository gives the same name.
async function repositoryName(dir) {
  const remote = await git(dir, ['config', '--get', 'remote.origin.url'])
  if (remote && nameFromRemote(remote)) return nameFromRemote(remote)
  const common = await git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  if (!common) return null
  // A repository's own `.git`, or a bare repository's folder.
  const d = basename(common) === '.git' ? dirname(common) : common
  return basename(d).replace(/\.git$/, '')
}

const real = (p) => {
  try {
    return realpathSync(p)
  } catch {
    return resolve(p)
  }
}

// The worktrees a container folder holds, as the lab lays repositories out
// (`koinographa/` holding `koinographa-develop/`, `koinographa-feature-x/`):
// its folders named for it with a suffix, each with a `.git` of its own.
async function worktreesIn(dir) {
  const base = basename(dir)
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const out = []
  for (const e of entries) if (e.isDirectory() && e.name.startsWith(`${base}-`) && (await exists(join(dir, e.name, '.git')))) out.push(join(dir, e.name))
  return out.sort()
}

// The name of the project a folder belongs to:
//   1. a folder at the top of a repository's worktree, or holding files the
//      repository tracks: the repository's name (repositoryName);
//   2. a container folder of worktrees, or a folder within one, met on the
//      way up from the folder: the repository's name, read from its
//      worktrees, else the container's own name;
//   3. a folder the repository does not track, below its top with no other
//      repository's `.git` on the way up: the repository's name;
//   4. otherwise the folder's own name.
// So a container of clones inside a repository of notes (as ~/dev holds
// github/ParkviewLab/koinographa/) takes the clones' name, not the notes'.
export async function projectName(cwd) {
  const dir = real(cwd)
  const top = await git(dir, ['rev-parse', '--show-toplevel'])
  if (top && (real(top) === dir || (await git(dir, ['ls-tree', '--name-only', 'HEAD', '.'])))) return (await repositoryName(dir)) ?? basename(dir)
  // Outside any repository, three levels up at most.
  for (let d = dir, i = 0; d !== dirname(d) && (top || i < 3); d = dirname(d), i++) {
    // Up to the repository's top, with no repository of its own on the way:
    // a folder the repository does not track (a build's output, say) is the
    // repository's project.
    if (top && real(top) === d) return (await repositoryName(d)) ?? basename(d)
    if (top && d !== dir && (await exists(join(d, '.git')))) break
    const trees = await worktreesIn(d)
    if (trees.length) {
      for (const t of trees) {
        const name = await repositoryName(t)
        if (name) return name
      }
      return basename(d)
    }
  }
  return basename(dir) || null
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

// Records a session, keeping the time it was first recorded; `seenAt` is the
// last time it was recorded, which tells the session a Claude Code runs now
// (one resumed in place is recorded again under its earlier id). `pid` is the
// process id of the Claude Code running it. The session's folder and project
// are set at its start (`start`), from the folder Claude Code was started in,
// and otherwise only when the session has none yet: an agent that moves to
// another folder during the session stays in its project.
export async function registerSession({ id, cwd, pid, project = undefined, start = false }) {
  const sid = cleanId(id)
  if (!sid) return null
  const before = await readSession(sid)
  const fresh = start || !before?.cwd
  const where = fresh && typeof cwd === 'string' && cwd ? cwd : (before?.cwd ?? null)
  const name = project !== undefined ? project : fresh && where ? await projectName(where) : (before?.project ?? null)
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

// How a session is named to the person: its project, its folder, when it
// started, and the start of its id.
export function sessionLabel(r) {
  const t = r.at ? new Date(r.at) : null
  const when = t && !Number.isNaN(t.getTime()) ? `${t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${t.toTimeString().slice(0, 5)}` : '?'
  return `${r.project ?? '(no project)'} · ${r.cwd ? basename(r.cwd) : '?'} · started ${when} · ${r.id.slice(0, 8)}`
}
