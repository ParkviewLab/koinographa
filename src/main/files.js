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
  // Counted in bytes, as the file system counts, and with no control
  // characters, which would break a list of boards given a line each.
  const control = [...n].some((c) => c.charCodeAt(0) < 32)
  if (!n || Buffer.byteLength(n) > 200 || n.startsWith('.') || /[/\\:]/.test(n) || control) return null
  return n.endsWith(DRAWING) ? cleanName(n.slice(0, -DRAWING.length)) : n
}

export async function exists(path) {
  return stat(path).then(
    () => true,
    () => false,
  )
}

// Two paths name the same file (a change of case on a file system that ignores
// case, or a path through a link).
export async function sameFile(a, b) {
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

// A side-car's text: its type and version, then the board's state. `extra`
// holds the keys this version does not know, read from the side-car and kept.
export const sidecarText = (state = {}, extra = {}) => JSON.stringify({ ...extra, type: SIDECAR_TYPE, version: SIDECAR_VERSION, ...state }, null, 2) + '\n'

// A file is written whole or not at all: to a hidden temporary file beside
// it, then renamed over it. The name carries the process's id, and a count,
// so that two writes of one file in one process never share it.
let writes = 0
const tempName = (path) => join(dirname(path), `.${basename(path)}.${process.pid}${writes++ ? `.${writes}` : ''}.tmp`)
export async function writeAtomic(path, data) {
  const tmp = tempName(path)
  try {
    await writeFile(tmp, data, typeof data === 'string' ? 'utf8' : undefined)
    await rename(tmp, path)
  } catch (err) {
    await unlink(tmp).catch(() => {})
    throw err
  }
}

// A temporary file is left over when the process that wrote it is this one or
// has ended, or when it is older than any write takes. Another process (the
// board tools' server) may be writing the board's files at the
// same moment, and its temporary file is not touched.
export const LEFTOVER_AGE_MS = 10 * 60 * 1000
function running(pid) {
  if (pid === process.pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

// Removes the temporary files that writes of this board's files left behind
// (a crash in the instant between writing and renaming).
export async function removeLeftovers(path, { now = Date.now() } = {}) {
  const { drawing, sidecar, dir } = pairOf(path)
  const mine = new RegExp(`^\\.(?:${[basename(drawing), basename(sidecar)].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\.(\\d+)(?:\\.\\d+)?\\.tmp$`)
  for (const n of await readdir(dir).catch(() => [])) {
    const m = mine.exec(n)
    if (!m) continue
    const file = join(dir, n)
    const age = await stat(file).then((s) => now - s.mtimeMs, () => null)
    if (age == null) continue
    if (!running(Number(m[1])) || age > LEFTOVER_AGE_MS) await unlink(file).catch(() => {})
  }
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
// cannot be read, or that a later version of Koinographa or another tool
// wrote, is reported, so that it is never overwritten unseen. `text` is what
// was read, so that a change on disk can be told.
export async function readSidecar(path) {
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (err) {
    if (err.code === 'ENOENT') return { raw: null, problem: null, present: false, text: null }
    return { raw: null, problem: err.message, present: true, text: null }
  }
  let raw
  try {
    raw = JSON.parse(text)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('it is not a JSON object')
  } catch (err) {
    return { raw: null, problem: err.message, present: true, text }
  }
  if (raw.type !== undefined && raw.type !== SIDECAR_TYPE) return { raw: null, problem: `its type is "${raw.type}", not "${SIDECAR_TYPE}"`, present: true, text }
  if (typeof raw.version === 'number' && raw.version > SIDECAR_VERSION) return { raw: null, problem: `it is version ${raw.version}, written by a later Koinographa than this one (version ${SIDECAR_VERSION})`, present: true, text }
  const wrong = shapeProblem(raw)
  if (wrong) return { raw: null, problem: wrong, present: true, text }
  return { raw, problem: null, present: true, text }
}

// A side-car whose own keys hold values of another kind than this version
// writes is not read, so that what they hold is never written over.
function shapeProblem(raw) {
  for (const k of ['editing', 'review']) if (raw[k] !== undefined && typeof raw[k] !== 'boolean') return `its "${k}" is not true or false`
  if (raw.reviewAt != null && typeof raw.reviewAt !== 'string') return 'its "reviewAt" is not a time'
  for (const k of ['questions', 'notes']) if (raw[k] !== undefined && !Array.isArray(raw[k])) return `its "${k}" is not a list`
  return null
}

// How a board is identified wherever Koinographa keeps something for it by
// path: the drawing's full path with its folder's links resolved, so that a
// board reached through a linked folder is the same board.
export function boardKey(path) {
  const { drawing, dir } = pairOf(path)
  let real = dir
  try {
    real = realpathSync(dir)
  } catch {}
  return join(real, basename(drawing))
}

// The folder of a board's derived files: named for the board, and made unique
// by a hash of the drawing's full path (with its folder's links resolved), so
// that two boards of one name in different folders do not share it.
export function derivedDir(path) {
  const { name } = pairOf(path)
  const key = createHash('sha1').update(boardKey(path)).digest('hex').slice(0, 12)
  return join(home(), 'boards', `${name.replace(/[^A-Za-z0-9 _.-]/g, '_').slice(0, 60)}-${key}`)
}

// A name for a new draft that no draft has: `base`, then `base 2` and on.
export async function nextDraft(base = 'Untitled') {
  const dir = draftsDir()
  const stem = cleanName(base) ?? 'Untitled'
  for (let i = 1; ; i++) {
    const drawing = join(dir, `${i === 1 ? stem : `${stem} ${i}`}${DRAWING}`)
    const { sidecar } = pairOf(drawing)
    if (!(await exists(drawing)) && !(await exists(sidecar))) return drawing
  }
}

export async function listDrafts() {
  const names = await readdir(draftsDir()).catch(() => [])
  return names.filter((n) => n.endsWith(DRAWING)).map((n) => join(draftsDir(), n))
}

const FS = { rename, copyFile, unlink }

// Moves one file. To another volume it is copied, then the original removed;
// if either step fails, the copy is removed and the original stays.
export async function moveFile(from, to, fs = FS) {
  try {
    await fs.rename(from, to)
    return
  } catch (err) {
    if (err.code !== 'EXDEV') throw err
  }
  try {
    await fs.copyFile(from, to)
    await fs.unlink(from)
  } catch (err) {
    await fs.unlink(to).catch(() => {})
    throw err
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
export async function movePair(from, to, { replaceStray = false, emptySidecar = sidecarText(), fs = FS } = {}) {
  const a = pairOf(from)
  const b = pairOf(to)
  if (a.drawing === b.drawing) return
  const there = await occupant(to, { from })
  if (there === 'board') throw refusal('EXISTS', `A board named ${b.name} is already in ${b.dir}.`)
  if (there === 'stray' && !replaceStray) throw refusal('STRAY', `${b.name}${SIDECAR} is in ${b.dir} without a drawing beside it.`)
  await mkdir(b.dir, { recursive: true })
  const hadSidecar = await exists(a.sidecar)
  await moveFile(a.drawing, b.drawing, fs)
  try {
    if (hadSidecar) await moveFile(a.sidecar, b.sidecar, fs)
    else await writeAtomic(b.sidecar, emptySidecar)
  } catch (err) {
    // The drawing goes back, so that the pair is never split; if it cannot,
    // the person is told where each file is.
    try {
      await moveFile(b.drawing, a.drawing, fs)
    } catch (back) {
      throw Object.assign(new Error(`The side-car could not be moved (${err.message}), and the drawing could not be put back (${back.message}): the drawing is now ${b.drawing}, and the side-car is still ${a.sidecar}.`, { cause: err }), { code: 'SPLIT' })
    }
    throw err
  }
}

// Where Save As writes: the chosen path, with the drawing's extension added
// when it lacks one. The save dialog asked about replacing a file only under
// the name chosen, so a board found under the name with the extension added
// must be asked about again.
export function saveAsTarget(chosen) {
  const appended = !String(chosen).endsWith(DRAWING)
  return { target: pairOf(appended ? `${chosen}${DRAWING}` : chosen).drawing, appended }
}

// Removes a board's two files (a draft, once it has been saved elsewhere).
export async function removePair(path) {
  const { drawing, sidecar } = pairOf(path)
  await unlink(drawing).catch(() => {})
  await unlink(sidecar).catch(() => {})
}
