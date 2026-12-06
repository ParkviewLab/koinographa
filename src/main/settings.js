// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's settings on this machine, in its own folder: what belongs to
// one machine is kept here and never in a board's files. The boards opened
// most recently, most recent first; the attachments of boards to sessions and
// projects; and the folders where this machine keeps boards, searched for a
// project's board by name. Keys this version does not know are kept.
//
// The app, the board tools' server of each session and the plugin's hooks
// all write this file, so every change is made under a lock, from the file as
// it is at that moment.

import { readFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { home, writeAtomic, DRAWING } from './files.js'
import { withLock } from './lock.js'

const RECENT = 12
export const settingsFile = () => join(home(), 'settings.json')

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isBoard = (p) => typeof p === 'string' && p.endsWith(DRAWING)
// A session's id as Claude Code gives it, or a project's name.
export const cleanId = (s) => (typeof s === 'string' && /^[\w.-]{1,120}$/.test(s) ? s : null)
export const cleanProject = (s) => (typeof s === 'string' && s.trim() && s.length <= 200 && !/[/\\\0]/.test(s) ? s.trim() : null)

// An attachment joins a board to one session or to one project.
function cleanAttachment(a) {
  if (!isObject(a) || !isBoard(a.board)) return null
  const session = cleanId(a.session)
  const project = session ? null : cleanProject(a.project)
  if (!session && !project) return null
  return session ? { board: a.board, session } : { board: a.board, project }
}
const attachmentKey = (a) => `${a.board}\0${a.session ? `s:${a.session}` : `p:${a.project}`}`

export function cleanSettings(raw) {
  const rest = isObject(raw) ? raw : {}
  const recent = (Array.isArray(rest.recent) ? rest.recent : []).filter(isBoard)
  const seen = new Set()
  const attachments = []
  for (const a of (Array.isArray(rest.attachments) ? rest.attachments : []).map(cleanAttachment)) {
    if (!a || seen.has(attachmentKey(a))) continue
    seen.add(attachmentKey(a))
    attachments.push(a)
  }
  const folders = [...new Set((Array.isArray(rest.folders) ? rest.folders : []).filter((f) => typeof f === 'string' && f))]
  return { ...rest, recent: [...new Set(recent)].slice(0, RECENT), attachments, folders }
}

export async function loadSettings() {
  try {
    return cleanSettings(JSON.parse(await readFile(settingsFile(), 'utf8')))
  } catch {
    return cleanSettings(null)
  }
}

// Changes the settings: `fn` is given them as they are on disk now and
// answers them changed. Answers what was written.
export async function updateSettings(fn) {
  await mkdir(home(), { recursive: true })
  return withLock(settingsFile(), async () => {
    const next = cleanSettings(await fn(await loadSettings()))
    await writeAtomic(settingsFile(), JSON.stringify(next, null, 2) + '\n')
    return next
  })
}

// Puts a board at the head of the recent list, or takes it off.
export async function noteRecent(path, { remove = false } = {}) {
  const p = resolve(path)
  await updateSettings((s) => {
    const rest = s.recent.filter((x) => x !== p)
    return { ...s, recent: remove ? rest : [p, ...rest] }
  })
}
