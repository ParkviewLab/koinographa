// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Requests from agents to the board open in Koinographa. The board tools'
// server writes each request to a file of its own in the board's request
// folder, `~/.koinographa/requests/<name>-<hash>/<id>.request.json` (the same
// name as the board's derived folder, which is emptied whenever the board
// opens, so requests are kept apart from it), so that several sessions can
// send to one board at once. The app, while it shows the board, carries each
// out in order and writes `<id>.outcome.json` beside it; the server reads the
// outcome and removes it. A request for a board the app is not showing waits
// in the folder until the board is opened.
//
// The app records which board it shows in `~/.koinographa/app.json`, with its
// process id, so that the server can tell whether a request will be carried
// out now.
//
// This module imports nothing from Electron.

import { readFile, readdir, mkdir, unlink, rename, stat, rmdir } from 'node:fs/promises'
import { readFileSync, unlinkSync, readdirSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import { home, derivedDir, writeAtomic } from './files.js'
import { alive } from './lock.js'

export const requestsDir = (drawing) => join(home(), 'requests', basename(derivedDir(drawing)))
export const appFile = () => join(home(), 'app.json')
const REQUEST = '.request.json'
const OUTCOME = '.outcome.json'
// Outcomes no server read (its wait ended first) are removed after an hour.
const OUTCOME_KEEP_MS = 3600 * 1000

let counter = 0
// Ids sort in the order the requests were made.
export const newRequestId = () => `r${Date.now().toString(36).padStart(9, '0')}-${process.pid.toString(36)}-${(counter++).toString(36)}`
// Any file's name in the folder, never a path out of it.
const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 200 && !id.startsWith('.') && !/[/\\\0]/.test(id)

// Writes a request for the board; answers its id.
export async function writeRequest(drawing, request) {
  const id = newRequestId()
  const dir = requestsDir(drawing)
  await mkdir(dir, { recursive: true })
  await writeAtomic(join(dir, `${id}${REQUEST}`), JSON.stringify({ ...request, requestId: id, board: resolve(drawing), at: new Date().toISOString() }) + '\n')
  return id
}

// The requests waiting for the board, oldest first: `{ id, request }`, or
// `{ id, error }` for one that is not JSON.
export async function pendingRequests(drawing) {
  const dir = requestsDir(drawing)
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith(REQUEST) && !n.startsWith('.')).sort()
  const out = []
  for (const n of names) {
    const id = n.slice(0, -REQUEST.length)
    let text
    try {
      text = await readFile(join(dir, n), 'utf8')
    } catch {
      continue
    }
    try {
      const request = JSON.parse(text)
      if (!request || typeof request !== 'object' || Array.isArray(request)) throw new Error('it is not a JSON object')
      out.push({ id, request })
    } catch (err) {
      out.push({ id, error: `The request is not valid JSON: ${err.message}` })
    }
  }
  return out
}

// Records what became of a request, and removes it.
export async function finishRequest(drawing, id, outcome) {
  if (!validId(id)) return
  const dir = requestsDir(drawing)
  await mkdir(dir, { recursive: true })
  await writeAtomic(join(dir, `${id}${OUTCOME}`), JSON.stringify({ ...outcome, requestId: id, at: new Date().toISOString() }) + '\n')
  await unlink(join(dir, `${id}${REQUEST}`)).catch(() => {})
  // Outcomes left unread.
  const now = Date.now()
  for (const n of await readdir(dir).catch(() => [])) {
    if (!n.endsWith(OUTCOME)) continue
    const age = await stat(join(dir, n)).then((s) => now - s.mtimeMs, () => 0)
    if (age > OUTCOME_KEEP_MS) await unlink(join(dir, n)).catch(() => {})
  }
}

// A request left to be carried out later, with only what is still to do.
export async function requeueRequest(drawing, id, request) {
  if (!validId(id)) return
  await writeAtomic(join(requestsDir(drawing), `${id}${REQUEST}`), JSON.stringify(request) + '\n')
}

// An outcome written while the request still waits (`{ queued, note }`), so
// that the agent is told why; the request stays.
export async function reportWaiting(drawing, id, outcome) {
  if (!validId(id)) return
  await writeAtomic(join(requestsDir(drawing), `${id}${OUTCOME}`), JSON.stringify({ ...outcome, requestId: id, at: new Date().toISOString() }) + '\n')
}

// The outcome of a request, once written; read once and removed.
export async function takeOutcome(drawing, id) {
  if (!validId(id)) return null
  const file = join(requestsDir(drawing), `${id}${OUTCOME}`)
  try {
    const o = JSON.parse(await readFile(file, 'utf8'))
    await unlink(file).catch(() => {})
    return o
  } catch {
    return null
  }
}

// Waits up to `ms` for a request's outcome.
export async function waitOutcome(drawing, id, ms, step = 100) {
  for (let waited = 0; ; waited += step) {
    const o = await takeOutcome(drawing, id)
    if (o || waited >= ms) return o
    await new Promise((r) => setTimeout(r, step))
  }
}

// Withdraws a request not yet carried out; answers whether it was waiting.
export async function withdrawRequest(drawing, id) {
  if (!validId(id)) return false
  return unlink(join(requestsDir(drawing), `${id}${REQUEST}`)).then(
    () => true,
    () => false,
  )
}

// A board moved, renamed, or saved out of the drafts: the requests waiting
// for it follow it.
export async function moveRequests(from, to) {
  const a = requestsDir(from)
  const b = requestsDir(to)
  if (a === b) return
  // A request written while the folder is moved is swept on the next pass;
  // the folder is removed only once it is empty, never with what is in it.
  for (let pass = 0; pass < 5; pass++) {
    const names = await readdir(a).catch(() => null)
    if (!names) return
    if (names.length) await mkdir(b, { recursive: true })
    for (const n of names) await rename(join(a, n), join(b, n)).catch(() => {})
    try {
      await rmdir(a)
      return
    } catch (err) {
      if (err.code !== 'ENOTEMPTY' && err.code !== 'EEXIST') return
    }
  }
}

// A board that an agent changes or makes at the person's asking is shown at
// once: the board tools' server leaves a file naming it in
// `~/.koinographa/show/`, and the app, running or next started, takes each
// such file once and shows the newest board named. A change of the agent's
// own choosing asks for nothing, so the window moves on its own only for
// what the person asked for.
export const showDir = () => join(home(), 'show')
export async function askToShow(drawing) {
  await mkdir(showDir(), { recursive: true })
  await writeAtomic(join(showDir(), `${newRequestId()}.json`), JSON.stringify({ board: resolve(drawing) }) + '\n')
}
// The boards asked for, oldest first; each file is removed as it is read.
export async function takeShowAsks() {
  const dir = showDir()
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.endsWith('.json') && !n.startsWith('.')).sort()
  const out = []
  for (const n of names) {
    const file = join(dir, n)
    try {
      const { board } = JSON.parse(await readFile(file, 'utf8'))
      if (typeof board === 'string' && board) out.push(board)
    } catch {}
    await unlink(file).catch(() => {})
  }
  return out
}

// The app records the board it shows (or none); the server asks whether the
// app is running and showing a given board.
export async function writeAppMarker(board) {
  await mkdir(home(), { recursive: true })
  await writeAtomic(appFile(), JSON.stringify({ pid: process.pid, board: board ? resolve(board) : null }) + '\n')
}

export async function clearAppMarker() {
  try {
    const m = JSON.parse(await readFile(appFile(), 'utf8'))
    if (m?.pid === process.pid) await unlink(appFile())
  } catch {}
}

// The same, at the app's quitting, when nothing asynchronous is waited for;
// a temporary file of a write of the marker cut short by the quitting goes too.
export function clearAppMarkerSync() {
  try {
    const m = JSON.parse(readFileSync(appFile(), 'utf8'))
    if (m?.pid === process.pid) unlinkSync(appFile())
  } catch {}
  try {
    for (const n of readdirSync(home())) if (n.startsWith(`.app.json.${process.pid}`) && n.endsWith('.tmp')) unlinkSync(join(home(), n))
  } catch {}
}

// `{ running, board }`: whether Koinographa is running, and the board it shows.
export async function appState() {
  try {
    const m = JSON.parse(await readFile(appFile(), 'utf8'))
    return alive(m?.pid) ? { running: true, board: typeof m.board === 'string' ? m.board : null } : { running: false, board: null }
  } catch {
    return { running: false, board: null }
  }
}

// An image an agent places on the board, read from its path.
const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' }
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024
export async function readImage(path) {
  const ext = String(path).split('.').pop().toLowerCase()
  const mimeType = IMAGE_TYPES[ext]
  if (!mimeType) throw new Error(`not an image this board takes (png, jpg, gif, webp or svg): ${path}`)
  const info = await stat(path)
  if (info.size > MAX_IMAGE_BYTES) throw new Error(`image larger than 20 MB: ${path}`)
  const data = await readFile(path)
  return { mimeType, dataURL: `data:${mimeType};base64,${data.toString('base64')}` }
}
