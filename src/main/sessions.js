// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The Claude Code sessions on this machine, as Koinographa's plugin records
// them: at each session's start, resume, clear and compaction, and at the end
// of each turn, its hooks leave a record that the app reads (incoming.js) and
// keeps as `~/.koinographa/sessions/<id>.json`, with the session's folder and
// the process id of the Claude Code that runs it. The app lists the sessions
// running, to attach a board to one; the board tools' server finds the
// session of a call by the process at the other end of its connection, which
// is that same Claude Code.
//
// This module imports nothing from Electron.

import { readFile, readdir, mkdir, unlink, open } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { home, writeAtomic } from './files.js'
import { cleanId } from './settings.js'
import { alive } from './lock.js'
import { startOf } from './mcp/peer.js'

export const sessionsDir = () => join(home(), 'sessions')
export const sessionFile = (id) => join(sessionsDir(), `${id}.json`)
// Records of sessions whose Claude Code has ended are removed after a week.
const KEEP_MS = 7 * 24 * 3600 * 1000

// Records a session, keeping the time it was first recorded; `seenAt` is the
// last time it was recorded, which tells the session a Claude Code runs now
// (one resumed in place is recorded again under its earlier id). `pid` is the
// process id of the Claude Code running it. The session's folder is set at
// its start (`start`), from the folder Claude Code was started in, and
// otherwise only when the session has none yet: an agent that moves to
// another folder during the session does not change it.
export async function registerSession({ id, cwd, pid, start = false, transcript = null }) {
  const sid = cleanId(id)
  if (!sid) return null
  const before = await readSession(sid)
  const fresh = start || !before?.cwd
  const where = fresh && typeof cwd === 'string' && cwd ? cwd : (before?.cwd ?? null)
  // The title the Claude app shows, read from the transcript Claude Code names
  // to the hook. Only what was appended since the last search is searched; the
  // title found before is kept when there is no newer one (or the file cannot
  // be read).
  let title = before?.title ?? null
  let searched = before?.titleSearched ?? 0
  if (typeof transcript === 'string' && transcript) {
    const r = await searchTitle(transcript, { from: searched }).catch(() => null)
    if (r) {
      title = r.title ?? title
      searched = r.size
    }
  }
  const record = { id: sid, cwd: where, pid: Number.isInteger(pid) ? pid : (before?.pid ?? null), ...(title ? { title } : {}), ...(searched ? { titleSearched: searched } : {}), at: before?.at ?? new Date().toISOString(), seenAt: new Date().toISOString() }
  await mkdir(sessionsDir(), { recursive: true })
  await writeAtomic(sessionFile(sid), JSON.stringify(record, null, 2) + '\n')
  return record
}

const TITLE = /\{"type":"custom-title"[^\n]*\}/
// The latest `custom-title` record of a session's transcript: the title the
// Claude app shows. Read backwards from the end in chunks, stopping at the
// first one found, and no further back than `maxBytes` (a transcript runs to
// many megabytes) nor than `from`, the size the file had when it was last
// searched (what lay before it holds nothing newer). Lines are split on the
// newline byte and decoded whole, so a character cut by a chunk's edge is not
// spoilt. Answers `{ title, size }`: the title, or null when there is none in
// that span, and the file's size at the search. Only the file Claude Code
// names to the hook is read, and nothing is written to it.
const NEWLINE = 0x0a
export async function searchTitle(file, { from = 0, maxBytes = 8 * 1024 * 1024, chunk = 64 * 1024 } = {}) {
  const fh = await open(file, 'r')
  try {
    const { size } = await fh.stat()
    const start0 = from > 0 && from <= size ? from : 0
    const lo = Math.max(start0, size - maxBytes)
    // Where `lo` falls on a line's start (the file's start, or where the last search ended).
    const whole = lo === start0
    let end = size
    let tail = Buffer.alloc(0) // the beginning of the text after the chunk read last: a line that may be cut
    while (end > lo) {
      const start = Math.max(lo, end - chunk)
      const buf = Buffer.alloc(end - start)
      await fh.read(buf, 0, buf.length, start)
      const bytes = Buffer.concat([buf, tail])
      end = start
      const first = start === lo && whole
      const nl = bytes.indexOf(NEWLINE)
      if (!first && nl < 0) {
        tail = bytes
        continue
      }
      // Without the first line, which the next chunk (or nothing, at the bound) completes.
      const body = first ? bytes : bytes.subarray(nl + 1)
      tail = first ? Buffer.alloc(0) : bytes.subarray(0, nl)
      let from_ = body.length
      for (let i = body.length - 1; i >= -1; i--) {
        if (i >= 0 && body[i] !== NEWLINE) continue
        const line = body.subarray(i + 1, from_).toString('utf8')
        from_ = i
        if (!TITLE.test(line)) continue
        try {
          const r = JSON.parse(line)
          if (r?.type === 'custom-title' && typeof r.customTitle === 'string' && r.customTitle.trim()) return { title: r.customTitle.trim(), size }
        } catch {}
      }
    }
    return { title: null, size }
  } finally {
    await fh.close()
  }
}
export const latestTitle = async (file, opts) => (await searchTitle(file, opts)).title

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
// first. A record last made before its process started belongs to an
// earlier process that had the same id, and is not running: each process's
// start time is read once per listing (`start`, replaceable for tests).
export async function runningSessions({ start = startOf } = {}) {
  const byPid = new Map()
  const started = new Map()
  for (const r of await allSessions()) {
    if (!alive(r.pid)) continue
    if (!started.has(r.pid)) started.set(r.pid, await Promise.resolve(start(r.pid)).catch(() => null))
    const since = started.get(r.pid)
    if (Number.isFinite(since) && !(Date.parse(r.seenAt ?? r.at ?? '') >= since - 2000)) continue
    const have = byPid.get(r.pid)
    if (!have || later(r, have)) byPid.set(r.pid, r)
  }
  return [...byPid.values()].sort((a, b) => (later(a, b) ? -1 : 1))
}

// The session run by the Claude Code whose process id is `pid`: the one
// recorded last for it. With `since`, the time that process started, a
// record last made before it is passed over: it belongs to an earlier
// process that had the same id. The start time is known to the second, so a
// record made up to two seconds before it is still taken.
export async function sessionOfProcess(pid, { since = null } = {}) {
  const checked = Number.isFinite(since)
  let best = null
  for (const r of await allSessions()) {
    if (r.pid !== pid) continue
    if (checked && !(Date.parse(r.seenAt ?? r.at ?? '') >= since - 2000)) continue
    if (!best || later(r, best)) best = r
  }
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
  if (typeof r?.title === 'string' && r.title.trim()) {
    const { name, folder } = sessionName(r)
    return folder ? `${name} · ${folder}` : name
  }
  const t = r.at ? new Date(r.at) : null
  const when = t && !Number.isNaN(t.getTime()) ? `${t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${t.toTimeString().slice(0, 5)}` : '?'
  const h = homedir()
  const folder = typeof r.cwd === 'string' && r.cwd ? (r.cwd === h || r.cwd.startsWith(`${h}/`) ? `~${r.cwd.slice(h.length)}` : r.cwd) : '?'
  return `${folder} · started ${when} · ${r.id.slice(0, 8)}`
}

const folderName = (cwd) => (typeof cwd === 'string' && cwd ? basename(cwd) || cwd : '')

// A session as the person is shown it: `name` is its title, or without one
// its folder's name and start time; `folder` is its folder's name, muted
// beside a title (empty when there is no title, the name holding it).
export function sessionName(r) {
  const title = typeof r?.title === 'string' ? r.title.trim() : ''
  const folder = folderName(r?.cwd)
  if (title) return { name: title, folder }
  const t = r?.at ? new Date(r.at) : null
  const when = t && !Number.isNaN(t.getTime()) ? `${t.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} ${t.toTimeString().slice(0, 5)}` : ''
  return { name: [folder || (r?.id ?? '?').slice(0, 8), when && `started ${when}`].filter(Boolean).join(' · '), folder: '' }
}
