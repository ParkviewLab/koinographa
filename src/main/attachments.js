// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Which boards a session works on. A board is attached to a session or to a
// project, in this machine's settings, never in the board's files: a
// session's id means something only on its own machine, and a board kept in
// a synchronised folder is the same board on every workstation. A session
// may have several boards.
//
// A project's board is found by name: the board attached to the project on
// this machine, or else the board named as the project (the repository's
// name), looked for in the folders where this machine keeps boards and in the
// folders of the boards opened recently. Folder paths differ between
// machines; a name is the same on every workstation.
//
// This module imports nothing from Electron.

import { readdir, mkdir, open } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { pairOf, exists, DRAWING, isDraft, nextDraft, writeAtomic, sidecarText, draftsDir } from './files.js'
import { loadSettings, updateSettings, checkSettings, cleanId, cleanProject } from './settings.js'
import { drawingText } from './board.js'

const same = (a, b) => (a.session ? b.session === a.session : b.project === a.project) && b.board === a.board

export async function attach({ board, session = null, project = null }) {
  const a = session ? { board: resolve(board), session: cleanId(session) } : { board: resolve(board), project: cleanProject(project) }
  if (!a.session && !a.project) throw new Error('A board is attached to a session or to a project.')
  await updateSettings((s) => (s.attachments.some((x) => same(a, x)) ? s : { ...s, attachments: [...s.attachments, a] }))
  return a
}

export async function detach({ board, session = null, project = null }) {
  const a = session ? { board: resolve(board), session } : { board: resolve(board), project }
  await updateSettings((s) => ({ ...s, attachments: s.attachments.filter((x) => !same(a, x)) }))
}

// The attachments of one board.
export async function attachmentsOf(board) {
  const p = resolve(board)
  return (await loadSettings()).attachments.filter((a) => a.board === p)
}

// A board moved, renamed, or saved out of the drafts: its attachments follow.
export async function moveAttachments(from, to) {
  const a = resolve(from)
  const b = resolve(to)
  if (a === b) return
  await updateSettings((s) => ({ ...s, attachments: s.attachments.map((x) => (x.board === a ? { ...x, board: b } : x)) }))
}

export async function addFolder(folder) {
  const f = resolve(folder)
  await updateSettings((s) => ({ ...s, folders: [...s.folders.filter((x) => x !== f), f] }))
}

export async function removeFolder(folder) {
  const f = resolve(folder)
  await updateSettings((s) => ({ ...s, folders: s.folders.filter((x) => x !== f) }))
}

// The folders searched for a project's board, in order: those the person
// named, then those of the boards opened recently.
export async function searchFolders(settings = null) {
  const s = settings ?? (await loadSettings())
  const recent = s.recent.filter((p) => !isDraft(p)).map((p) => dirname(p))
  return [...new Set([...s.folders, ...recent])]
}

// Looks for the board named `name` in `folders` and the folders below them,
// to a few levels, leaving out hidden folders and node_modules. Answers the
// first found, or null.
const DEPTH = 4
const MAX_DIRS = 4000
// A search walks many folders, and the board tools' server and the watcher
// ask often, so an answer is kept for a minute (one found, while it is still
// there).
const FOUND_MS = 60 * 1000
const found = new Map()
export async function findBoardByName(name, folders) {
  const key = JSON.stringify([String(name).toLowerCase(), folders])
  const hit = found.get(key)
  if (hit && Date.now() - hit.at < FOUND_MS && (hit.board === null || (await exists(hit.board)))) return hit.board
  const board = await searchByName(name, folders)
  found.set(key, { board, at: Date.now() })
  return board
}
export const forgetFound = () => found.clear()
async function searchByName(name, folders) {
  const want = `${name}${DRAWING}`.toLowerCase()
  let budget = MAX_DIRS
  const queue = folders.map((f) => [resolve(f), 0])
  const seen = new Set()
  while (queue.length && budget-- > 0) {
    const [dir, depth] = queue.shift()
    if (seen.has(dir)) continue
    seen.add(dir)
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    const hit = entries.find((e) => e.isFile() && e.name.toLowerCase() === want)
    if (hit) return join(dir, hit.name)
    if (depth >= DEPTH) continue
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') queue.push([join(dir, e.name), depth + 1])
  }
  return null
}

// A project's boards on this machine: those attached to it, or else the board
// found by its name. Each as `{ board, how, project }`.
export async function projectBoards(project, settings = null) {
  const name = cleanProject(project)
  if (!name) return []
  const s = settings ?? (await loadSettings())
  const attached = s.attachments.filter((a) => a.project === name).map((a) => ({ board: a.board, how: 'project', project: name }))
  if (attached.length) return attached
  const found = await findBoardByName(name, await searchFolders(s))
  return found ? [{ board: found, how: 'project', project: name, byName: true }] : []
}

// The boards of a session: those attached to it, then those of its project.
// Boards whose drawing is no longer there are left out.
export async function boardsOf({ session = null, project = null } = {}) {
  const s = await loadSettings()
  const own = session ? s.attachments.filter((a) => a.session === session).map((a) => ({ board: a.board, how: 'session' })) : []
  const all = [...own, ...(project ? await projectBoards(project, s) : [])]
  const out = []
  for (const b of all) if (!out.some((x) => x.board === b.board) && (await exists(b.board))) out.push(b)
  return out
}

// Makes a new board for a session, as a draft in Koinographa's folder until
// the person saves it elsewhere, and attaches it to the session. Its name is
// the one given, or the session's project's with "session" after it.
export async function newSessionBoard({ session, project = null, name = null }) {
  // The board is made only when its attachment can be recorded.
  await checkSettings()
  await mkdir(draftsDir(), { recursive: true })
  // The name is claimed by making the file, so that two boards made at once
  // never take the same one.
  let drawing
  for (;;) {
    drawing = await nextDraft(name ?? `${project ?? 'Agent'} session`)
    try {
      await (await open(drawing, 'wx')).close()
      break
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
    }
  }
  const { sidecar } = pairOf(drawing)
  await writeAtomic(drawing, drawingText())
  await writeAtomic(sidecar, sidecarText())
  await attach({ board: drawing, session })
  return drawing
}
