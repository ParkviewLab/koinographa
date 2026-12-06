// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Which boards a session works on, and the boards this machine knows. A board
// is attached to a session in this machine's settings, never in the board's
// files: a session's id means something only on its own machine, and a board
// kept in a synchronised folder is the same board on every workstation. A
// session may have several boards, and a board several sessions.
//
// Any session, and any other MCP client, may name any board this machine
// knows by its name: the boards attached to any session, the boards opened
// recently, the boards in the folders where this machine keeps boards and in
// the folders of the boards opened recently, and the drafts. Folder paths
// differ between machines; a name is the same on every workstation. Where
// Koinographa names a board, it gives a name no other known board has.
//
// This module imports nothing from Electron.

import { readdir, mkdir, open, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { pairOf, exists, DRAWING, isDraft, writeAtomic, sidecarText, draftsDir, listDrafts, cleanName } from './files.js'
import { loadSettings, updateSettings, checkSettings, cleanId } from './settings.js'
import { drawingText } from './board.js'

const same = (a, b) => b.session === a.session && b.board === a.board

export async function attach({ board, session }) {
  const a = { board: resolve(board), session: cleanId(session) }
  if (!a.session) throw new Error('A board is attached to a session.')
  await updateSettings((s) => (s.attachments.some((x) => same(a, x)) ? s : { ...s, attachments: [...s.attachments, a] }))
  return a
}

export async function detach({ board, session }) {
  const a = { board: resolve(board), session }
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

// The folders of the boards opened recently, the drafts' left out.
const recentFolders = (s) => [...new Set(s.recent.filter((p) => !isDraft(p)).map((p) => dirname(p)))]

// The boards' drawings in `folders` and the folders below them, `depth`
// levels down, leaving out hidden folders, node_modules and the home
// folder's Library, and stopping after a set number of folders. The folders
// the person named are searched to a few levels; the folder of a board
// opened recently is searched itself and no deeper, so that a board kept in
// the home folder does not have the whole of it walked at every call.
const DEPTH = 4
const MAX_DIRS = 4000
export async function boardsIn(folders, { depth: max = DEPTH } = {}) {
  const out = []
  const library = join(homedir(), 'Library')
  const queue = folders.map((f) => [resolve(f), 0])
  const seen = new Set()
  for (let n = 0; n < queue.length && seen.size < MAX_DIRS; n++) {
    const [dir, depth] = queue[n]
    if (seen.has(dir) || dir === library) continue
    seen.add(dir)
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const e of entries) if (e.isFile() && !e.name.startsWith('.') && e.name.endsWith(DRAWING)) out.push(join(dir, e.name))
    if (depth >= max || seen.size + (queue.length - n - 1) >= MAX_DIRS) continue
    for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') queue.push([join(dir, e.name), depth + 1])
  }
  return out
}

// The boards this machine knows, each once (a board reached by two paths, by
// a link or a change of case, is one board), and only those whose drawing is
// there: the boards opened recently, in that order, then the others, the
// most recently changed first. Looked for afresh at each call, so that a
// board just made or moved is never missed.
export async function knownBoards(settings = null) {
  const s = settings ?? (await loadSettings())
  const candidates = [...s.recent, ...s.attachments.map((a) => a.board), ...(await listDrafts()), ...(await boardsIn(s.folders)), ...(await boardsIn(recentFolders(s), { depth: 0 }))]
  const ids = new Set()
  const found = []
  for (const p of candidates) {
    const st = await stat(p).catch(() => null)
    if (!st?.isFile()) continue
    const id = `${st.dev}:${st.ino}`
    if (ids.has(id)) continue
    ids.add(id)
    found.push({ board: resolve(p), recent: s.recent.indexOf(p), mtime: st.mtimeMs })
  }
  const rank = (b) => (b.recent >= 0 ? b.recent : Infinity)
  found.sort((a, b) => rank(a) - rank(b) || b.mtime - a.mtime)
  return found.map((b) => b.board)
}

const nameKey = (name) => String(name).toLowerCase()

// The known boards whose name (the drawing's file name without its extension)
// is `name`, in any case.
export async function boardsNamed(name, known = null) {
  const want = nameKey(name)
  return (known ?? (await knownBoards())).filter((b) => nameKey(pairOf(b).name) === want)
}

// The boards of a session, each as `{ board }`: those attached to it whose
// drawing is still there.
export async function boardsOf({ session = null } = {}) {
  if (!session) return []
  const s = await loadSettings()
  const out = []
  for (const a of s.attachments) if (a.session === session && !out.some((x) => x.board === a.board) && (await exists(a.board))) out.push({ board: a.board })
  return out
}

// The drafts that `base` numbered gives, in order ("Plan", "Plan 2", …),
// passing over the names of the boards this machine knows and the names in
// `taken` (those of the boards open in Koinographa, a new draft among them
// before its first change is written), so that a board Koinographa names has
// a name of its own.
async function* draftNames(base, taken = []) {
  const stem = cleanName(base) ?? 'Untitled'
  const takenNames = new Set([...(await knownBoards()).map((b) => nameKey(pairOf(b).name)), ...taken.map(nameKey)])
  for (let i = 1; ; i++) {
    const name = i === 1 ? stem : `${stem} ${i}`
    if (takenNames.has(nameKey(name))) continue
    const drawing = join(draftsDir(), `${name}${DRAWING}`)
    if (!(await exists(drawing)) && !(await exists(pairOf(drawing).sidecar))) yield drawing
  }
}

// A place for a new draft, named `base` or numbered after it, that no known
// board's name, nor any name in `taken`, takes. Nothing is written there.
export async function newDraftPath(base = 'Untitled', { taken = [] } = {}) {
  for await (const drawing of draftNames(base, taken)) return drawing
}

// Makes a new board for a session, as a draft in Koinographa's folder until
// the person saves it elsewhere, and attaches it to the session. Its name is
// the one given, or "Untitled", numbered when another known board has it.
export async function newSessionBoard({ session, name = null, taken = [] }) {
  // The board is made only when its attachment can be recorded.
  await checkSettings()
  await mkdir(draftsDir(), { recursive: true })
  // The name is claimed by making the file, so that two boards made at once
  // never take the same one.
  let drawing
  for await (const d of draftNames(name ?? 'Untitled', taken)) {
    try {
      await (await open(d, 'wx')).close()
      drawing = d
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
