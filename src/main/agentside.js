// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// What an agent does to a board, as data: its answers to the person's
// signals applied to the board's state (in the app, or straight to the
// side-car when the app does not have the board open), and the board read as
// text from its two files, with or without the app.
//
// This module imports nothing from Electron.

import { mkdir, access } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { readDrawing, readSidecar, sidecarText, writeAtomic, home, derivedDir } from './files.js'
import { boardPaths, cleanState, extraKeys, unreadEntries, noteTarget, rendition, imageFile, pictureFile, NO_STATE } from './board.js'
import { withLock } from './lock.js'
import { pendingRequests, finishRequest, requeueRequest, reportWaiting, readImage } from './requests.js'

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')
const MAX_TEXT = 4000
const noteId = (i) => `n${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}${i}`

// Applies the agent's answers to the board's state: `answers` to questions
// sent to it, `reviewed` (the board has been read; the Review request is
// cleared), and `notes` pinned to shapes by id ("shape:<id>"). `elements`, when
// given, is the drawing's, so that a note is pinned only to a shape on it.
// Answers the new state and what became of each part.
export function applyAnswer(state, req, { elements = null, at = now() } = {}) {
  const outcome = { answered: 0, reviewed: false, pinned: 0, notesRefused: 0, problems: [] }
  const next = { ...state, questions: [...(state.questions ?? [])], notes: [...(state.notes ?? [])] }
  for (const a of Array.isArray(req?.answers) ? req.answers : []) {
    const text = typeof a?.text === 'string' ? a.text.trim().slice(0, MAX_TEXT) : ''
    const i = next.questions.findIndex((q) => q.id === a?.id)
    if (!text) outcome.problems.push(`answer to ${a?.id ?? '(no id)'}: it has no text`)
    else if (i < 0 || next.questions[i].status === 'draft') outcome.problems.push(`answer to ${a?.id ?? '(no id)'}: no question with that id has been sent to you`)
    else {
      next.questions[i] = { ...next.questions[i], status: 'answered', answer: text, answeredAt: at }
      outcome.answered += 1
    }
  }
  if (req?.reviewed === true) {
    next.review = false
    next.reviewAt = null
    outcome.reviewed = true
  }
  const live = elements ? new Set(elements.filter((e) => !e.isDeleted).map((e) => e.id)) : null
  ;(Array.isArray(req?.notes) ? req.notes : []).forEach((n, i) => {
    const shape = noteTarget(n?.on)
    const text = typeof n?.text === 'string' ? n.text.trim().slice(0, MAX_TEXT) : ''
    let problem = null
    if (!shape) problem = `"on" must be "shape:<id>"`
    else if (!text) problem = 'it has no text'
    else if (live && !live.has(shape)) problem = `shape ${shape} is not on the board`
    if (problem) {
      outcome.notesRefused += 1
      outcome.problems.push(`note ${i + 1}: ${problem}`)
      return
    }
    next.notes.push({ id: noteId(i), shape, text, at, status: 'open', reply: null, answeredAt: null })
    outcome.pinned += 1
  })
  return { state: cleanState(next), outcome }
}

// Applies the agent's answers straight to the board's side-car, for when the
// app does not have the board open. A side-car that cannot be read is never
// written over; what it holds that this version does not read is kept.
export async function answerOnDisk(drawingPath, req) {
  const p = boardPaths(drawingPath)
  let elements
  try {
    elements = (await readDrawing(p.drawing)).data.elements
  } catch (err) {
    return { error: err.code === 'ENOENT' ? `there is no board at ${p.drawing}` : err.message }
  }
  // One writer at a time among the board tools' servers. The lock is kept in
  // Koinographa's folder: nothing but the board's two files is put beside it.
  return withLock(join(home(), 'locks', basename(derivedDir(p.drawing))), async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const sc = await readSidecar(p.sidecar)
      if (sc.problem) return { error: `${basename(p.sidecar)} cannot be read (${sc.problem}); it is left as it is. Answer in the conversation instead.` }
      const { state, outcome } = applyAnswer(cleanState(sc.raw), req, { elements })
      const unread = unreadEntries(sc.raw)
      const text = sidecarText({ ...state, questions: [...state.questions, ...unread.questions], notes: [...state.notes, ...unread.notes] }, extraKeys(sc.raw))
      // Written only over the side-car as read.
      if ((await readSidecar(p.sidecar)).text !== sc.text) continue
      await writeAtomic(p.sidecar, text)
      return outcome
    }
    return { error: `${basename(p.sidecar)} kept changing while the answer was being written; try again.` }
  })
}

// The board as text, read from its two files: its signals, shapes,
// connections, images, notes and questions. Each image is written out to the
// board's derived folder, so that the agent can open it.
export async function readBoard(drawingPath) {
  const p = boardPaths(drawingPath)
  const { data } = await readDrawing(p.drawing)
  const sc = await readSidecar(p.sidecar)
  const state = sc.problem ? NO_STATE : cleanState(sc.raw)
  const files = data.files && typeof data.files === 'object' ? data.files : {}
  const types = new Map()
  for (const f of Object.values(files)) {
    if (!f?.id || !f.mimeType) continue
    types.set(f.id, f.mimeType)
    const out = imageFile(p.files, f.id, f.mimeType)
    if (await access(out).then(() => true, () => false)) continue
    const m = /^data:[^;]+;base64,(.*)$/s.exec(f.dataURL ?? '')
    if (!m) continue
    await mkdir(p.files, { recursive: true })
    await writeAtomic(out, Buffer.from(m[1], 'base64'))
  }
  const pictures = new Map()
  for (const q of state.questions) {
    const f = pictureFile(p.derived, q.id)
    if (await access(f).then(() => true, () => false)) pictures.set(q.id, f)
  }
  const text = rendition(data.elements, { title: p.name, state, imagePath: (fid) => (types.has(fid) ? imageFile(p.files, fid, types.get(fid)) : null), picturePath: (qid) => pictures.get(qid) ?? null })
  const warning = sc.problem ? `${basename(p.sidecar)} cannot be read (${sc.problem}): its questions, notes and Review are not shown.\n\n` : ''
  // The rendition's own line about the derived file does not apply here.
  return warning + text.replace(/^This file is written by Koinographa.*\n\n/m, '')
}


const STATE_PARTS = ['answers', 'reviewed', 'notes']
const DRAWING_PARTS = ['add', 'relabel', 'style', 'remove', 'removeExchange']
const has = (req, keys) => keys.some((k) => (k === 'reviewed' ? req[k] === true : Array.isArray(req[k]) && req[k].length))

// The app's side of the request files: carries out the requests waiting for
// the open board `board` (board.js's openBoard), oldest first, and writes
// each one's outcome. Answers go to the board's state; changes to the
// drawing go to the window, `askWindow(changes, id)`, with images read here
// from their paths and passed on as data. The window answers what it did, or
// `{ refused }` (it shows another board now), `{ timeout }` (it did not
// answer), or `{ wait }` (the change must wait, the reason given). In those
// cases, or when `current()` says the board is no longer shown, the request
// is left in its folder, without the part already carried out, to be carried
// out later; and the requests after it wait behind it. `told` holds the ids of
// requests whose waiting has been reported, so that it is reported once.
// `changed()` is called for each part of a request that altered what the open
// board shows, as the part is carried out: an answer placed, a note pinned, a
// Review request cleared, and each kind of change made to the drawing (shapes
// added, relabelled, recoloured, removed). A part refused in full, left to
// wait or that changed nothing calls nothing, and a `changed` that throws is
// ignored.
export async function carryOutRequests({ board, askWindow, current = () => true, told = new Set(), changed = () => {} }) {
  const drawing = board.paths.drawing
  // Telling of a change never affects carrying the request out.
  const tell = () => {
    try {
      changed()
    } catch {}
  }
  for (const { id, request, error } of await pendingRequests(drawing)) {
    if (!current() || board.paths.drawing !== drawing) return
    if (error) {
      await finishRequest(drawing, id, { error })
      continue
    }
    const before = request.partial && typeof request.partial === 'object' ? request.partial : {}
    const outcome = { added: 0, relabelled: 0, restyled: 0, removed: 0, answered: 0, reviewed: false, pinned: 0, notesRefused: 0, ...before, problems: Array.isArray(before.problems) ? [...before.problems] : [] }
    let rest = request
    // The request left to be carried out later, with what was done so far.
    const leave = async () => {
      if (rest !== request) await requeueRequest(drawing, id, { ...rest, partial: outcome })
    }
    try {
      if (has(request, STATE_PARTS)) {
        // The board's own state, through the board's own object: its files
        // whatever happens to the board's page meanwhile.
        let reviewWas = false
        const o = await board.update((state, elements) => ((reviewWas = state.review === true), applyAnswer(state, request, { elements })))
        Object.assign(outcome, o, { problems: [...outcome.problems, ...(o.problems ?? [])] })
        rest = Object.fromEntries(Object.entries(request).filter(([k]) => !STATE_PARTS.includes(k)))
        // Each part that changed what the board shows is told: an answer
        // placed, a note pinned, a Review request cleared (the button
        // returns to rest; a Review that was not asked changes nothing).
        if (Number(o.answered) > 0) tell()
        if (Number(o.pinned) > 0) tell()
        if (o.reviewed === true && reviewWas) tell()
      }
      if (has(rest, DRAWING_PARTS)) {
        if (!current()) return await leave()
        const changes = Object.fromEntries(DRAWING_PARTS.filter((k) => Array.isArray(rest[k])).map((k) => [k, k === 'add' ? rest[k].map((a) => (a && typeof a === 'object' ? { ...a } : a)) : rest[k]]))
        for (const a of Array.isArray(changes.add) ? changes.add : []) {
          if (a?.kind !== 'image') continue
          try {
            Object.assign(a, await readImage(String(a.path ?? '')))
          } catch (err) {
            a.error = err.message
          }
        }
        // Checked again after every wait: the board may have been closed.
        if (!current()) return await leave()
        const d = await askWindow(changes, id)
        if (d?.refused || d?.timeout || d?.wait) {
          await leave()
          if (d.wait && !told.has(id)) {
            told.add(id)
            await reportWaiting(drawing, id, { queued: true, note: `${d.wait}.` })
          }
          return
        }
        for (const k of ['added', 'relabelled', 'restyled', 'removed']) outcome[k] += Number(d?.[k]) || 0
        // One for each kind of change the window made: shapes added, shapes
        // relabelled, shapes recoloured, shapes or exchanges removed.
        for (const k of ['added', 'relabelled', 'restyled', 'removed']) if (Number(d?.[k]) > 0) tell()
        outcome.problems.push(...(Array.isArray(d?.problems) ? d.problems.map(String) : []))
      }
    } catch (err) {
      outcome.problems.push(err.message)
    }
    told.delete(id)
    await finishRequest(drawing, id, outcome)
  }
}
