// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A board's files. A board is a pair, side by side in a folder the person
// chooses: the drawing, `Name.excalidraw`, a standard Excalidraw file, and its
// side-car, `Name.board.json`, which holds what a drawing cannot (the
// questions and answers, the agent's notes, Editing and Review). Everything
// derived from the pair is kept in Koinographa's own folder, never beside it.
//
// This module imports nothing from Electron, so that any process (the app, or
// a server for the agents' tools) finds the same files from a board's path.

import { readFile, writeFile, rename, unlink, mkdir, copyFile, stat, readdir } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { join, dirname, basename, resolve } from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'

export const DRAWING = '.excalidraw'
export const SIDECAR = '.board.json'
// The side-car's own type and version, as Excalidraw's file names its own.
export const SIDECAR_TYPE = 'koinographa-board'
export const SIDECAR_VERSION = 1

// Koinographa's own folder. KOINOGRAPHA_HOME points it elsewhere, so that a
// test run never touches the person's; it is read on each call for that reason.
export const home = () => process.env.KOINOGRAPHA_HOME || join(homedir(), '.koinographa')
// Boards made in the app and not yet saved to a folder of the person's.
export const draftsDir = () => join(home(), 'drafts')

// The two files of the board whose drawing is at `path`.
export function pairOf(path) {
  const drawing = resolve(String(path))
  if (!drawing.endsWith(DRAWING)) throw new Error(`not a board's drawing (${DRAWING}): ${drawing}`)
  return { drawing, sidecar: drawing.slice(0, -DRAWING.length) + SIDECAR, name: basename(drawing, DRAWING), dir: dirname(drawing) }
}

export const isDraft = (path) => pairOf(path).dir === resolve(draftsDir())

// A board's name as the person types it: a file name without its extension.
export function cleanName(name) {
  const n = String(name ?? '').trim()
  if (!n || n.length > 200 || n.startsWith('.') || /[/\\:\0]/.test(n)) return null
  return n.endsWith(DRAWING) ? cleanName(n.slice(0, -DRAWING.length)) : n
}

export async function exists(path) {
  return stat(path).then(
    () => true,
    () => false,
  )
}

// Two paths name the same file (a change of case only, on a file system that
// ignores case).
async function sameFile(a, b) {
  try {
    const [x, y] = await Promise.all([stat(a), stat(b)])
    return x.dev === y.dev && x.ino === y.ino
  } catch {
    return false
  }
}

// The drawing a path opens: a drawing itself, or the drawing beside a
// side-car. A side-car with no drawing beside it is not a board and is
// ignored: the answer is null, not an error.
export async function drawingFor(path) {
  const p = resolve(String(path ?? ''))
  if (p.endsWith(DRAWING)) return p
  if (!p.endsWith(SIDECAR)) return null
  const drawing = p.slice(0, -SIDECAR.length) + DRAWING
  return (await exists(drawing)) ? drawing : null
}

// A side-car at `path` whose drawing is not beside it.
export async function isStraySidecar(path) {
  const { drawing, sidecar } = pairOf(path)
  return (await exists(sidecar)) && !(await exists(drawing))
}

// A side-car's text: its type and version, then the board's state.
export const sidecarText = (state = {}) => JSON.stringify({ type: SIDECAR_TYPE, version: SIDECAR_VERSION, ...state }, null, 2) + '\n'

export async function writeAtomic(path, data) {
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, data, typeof data === 'string' ? 'utf8' : undefined)
  await rename(tmp, path)
}

// Reads a drawing; throws, with the reason, if it is not an Excalidraw file.
export async function readDrawing(path) {
  const text = await readFile(path, 'utf8')
  let data
  try {
    data = JSON.parse(text)
  } catch (err) {
    throw new Error(`${basename(path)} is not valid JSON: ${err.message}`, { cause: err })
  }
  if (!data || !Array.isArray(data.elements)) throw new Error(`${basename(path)} is not an Excalidraw drawing: it has no list of elements`)
  return { text, data }
}

// Reads a side-car. A missing one is an empty one (raw is null); one that
// cannot be read is reported, so that it is never overwritten unseen.
export async function readSidecar(path) {
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return { raw: null, problem: null, present: false }
    return { raw: null, problem: err.message, present: true }
  }
  try {
    const raw = JSON.parse(text)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('it is not a JSON object')
    return { raw, problem: null, present: true }
  } catch (err) {
    return { raw: null, problem: err.message, present: true }
  }
}

// The folder of a board's derived files: named for the board, and made unique
// by a hash of the drawing's full path (with its folder's links resolved), so
// that two boards of one name in different folders do not share it.
export function derivedDir(path) {
  const { drawing, name, dir } = pairOf(path)
  let real = dir
  try {
    real = realpathSync(dir)
  } catch {}
  const key = createHash('sha1').update(join(real, basename(drawing))).digest('hex').slice(0, 12)
  return join(home(), 'boards', `${name.replace(/[^A-Za-z0-9 _.-]/g, '_').slice(0, 60)}-${key}`)
}

// A name for a new draft that no draft has.
export async function nextDraft() {
  const dir = draftsDir()
  for (let i = 1; ; i++) {
    const drawing = join(dir, `${i === 1 ? 'Untitled' : `Untitled ${i}`}${DRAWING}`)
    const { sidecar } = pairOf(drawing)
    if (!(await exists(drawing)) && !(await exists(sidecar))) return drawing
  }
}

export async function listDrafts() {
  const names = await readdir(draftsDir()).catch(() => [])
  return names.filter((n) => n.endsWith(DRAWING)).map((n) => join(draftsDir(), n))
}

async function moveFile(from, to) {
  try {
    await rename(from, to)
  } catch (err) {
    // Another volume: copied, then the original removed.
    if (err.code !== 'EXDEV') throw err
    await copyFile(from, to)
    await unlink(from)
  }
}

const refusal = (code, message) => Object.assign(new Error(message), { code })

// What stands at the place a board is to be written: 'board' (a drawing is
// there already), 'stray' (a side-car is there with no drawing), or null.
export async function occupant(target, { from = null } = {}) {
  const b = pairOf(target)
  if ((await exists(b.drawing)) && !(from && (await sameFile(pairOf(from).drawing, b.drawing)))) return 'board'
  if ((await exists(b.sidecar)) && !(from && (await sameFile(pairOf(from).sidecar, b.sidecar)))) return 'stray'
  return null
}

// Moves (or renames) a board: both files, or neither. A drawing at the target
// is refused; a stray side-car there is replaced only when `replaceStray` says
// the person agreed. A board with no side-car is given `emptySidecar` (an
// empty one unless named) at the target, so that it never takes up a side-car
// that is not its own.
export async function movePair(from, to, { replaceStray = false, emptySidecar = sidecarText() } = {}) {
  const a = pairOf(from)
  const b = pairOf(to)
  if (a.drawing === b.drawing) return
  const there = await occupant(to, { from })
  if (there === 'board') throw refusal('EXISTS', `A board named ${b.name} is already in ${b.dir}.`)
  if (there === 'stray' && !replaceStray) throw refusal('STRAY', `${b.name}${SIDECAR} is in ${b.dir} without a drawing beside it.`)
  await mkdir(b.dir, { recursive: true })
  const hadSidecar = await exists(a.sidecar)
  await moveFile(a.drawing, b.drawing)
  try {
    if (hadSidecar) await moveFile(a.sidecar, b.sidecar)
    else await writeAtomic(b.sidecar, emptySidecar)
  } catch (err) {
    // The drawing goes back, so that the pair is never split.
    await moveFile(b.drawing, a.drawing).catch(() => {})
    throw err
  }
}

// Removes a board's two files (a draft, once it has been saved elsewhere).
export async function removePair(path) {
  const { drawing, sidecar } = pairOf(path)
  await unlink(drawing).catch(() => {})
  await unlink(sidecar).catch(() => {})
}
