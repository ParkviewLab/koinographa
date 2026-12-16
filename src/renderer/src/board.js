// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board: an Excalidraw editor over the board's drawing, with the
// questions asked on it, the agent's notes, and the person's signals (Editing
// and Review). The person edits it here, and every change is saved as it is
// made. A drawing changed outside the app is shown in place of the scene when
// the scene has no unsaved edits; otherwise the person chooses (until edits
// are merged by element, an idea under consideration).

import React from 'react'
import { createRoot } from 'react-dom/client'
import { Excalidraw, Footer, CaptureUpdateAction, convertToExcalidrawElements, restoreElements, getSceneVersion, exportToBlob } from '@excalidraw/excalidraw'
import { armGeometry, tipOf, tipPoint, edgePoint, centre, moveAnswer, orderPieces, isPiece, PIECE_REFUSAL, orphanedExchanges, draftNoticeHolds, shapeName, exchangeChanges, qidOfPiece, lostQuestions, lostDraftAnswers, unsentAnswers, answerRemoval, reviveNote, removedUnseen, subjectGone, syncDraftAnswers, sendDrafts, hasAnswer, waitingQuestions, removalFrom, applyRemoval, putBackPieces, keepRecords, syncKept, withExchangeLook, withOutlines, asRead, balloonBox, NOTE_OUTSET, HANDLE } from './questions.js'
import { itemColours, markInks, strangeKeys, ADD_KEYS, STYLE_KEYS } from './colours.js'
import { NORMAL_FONT, GROUND, PLAIN, PLAIN_APP_STATE, EXPLICIT, bump, offStyle, straighten, tag, tagged, sceneSignature, authorOf, coloursOf, faceOf } from './look.js'
import { placeNote, estimateNote, overlapsAny, boxesOf, viewFor } from './placing.js'
import { loadFaces } from './faces.js'
import { createSessionChip } from './sessionchip.js'
import { connectionType, connectionHeads, kindOf } from './connections.js'
import { agentNotice, nounOf, removalNotice } from './notices.js'
import { oneAtATime } from './queue.js'
import { shapeSize, imageSize } from './sizing.js'
import { restoreFor, newTracker, nextView, settleFit } from './viewing.js'
import { withRelabel, withFreeText, withNewLabel } from './relabel.js'
import { listPatch } from './patch.js'
import { saveTrack, readIn, appChanged, reported } from './saving.js'
import { playAgentSound } from './sound.js'
import '@excalidraw/excalidraw/index.css'

const SHAPES = new Set(['rectangle', 'ellipse', 'diamond'])
const SIZE = { width: 180, height: 80 }
const DIAMOND = { width: 220, height: 130 }
const GRID = { columns: 3, dx: 300, dy: 200 }
const SAVE_MS = 400

const kg = window.koinographa.board

let elements = []
// The images' data, by file id, as loaded; the editor keeps it from then on.
let initialFiles = {}
let api = null
// The signature of the scene as last written or read: the scene has unsaved
// edits while its own differs.
let savedSig = null
// The hash of the drawing on disk the scene was made from, sent with each
// save: a save from another than the drawing on disk is refused.
let base = null
// Set when a scene is loaded or reloaded: the editor's first report of it,
// unchanged by the person or the app, is taken as saved, so that the editor's
// own normalising of the elements is not written as an edit (saving.js).
let rebase = saveTrack()

// Where the board is looked at, kept per machine by the main process and
// restored when the board next opens (viewing.js, which also holds the rules
// for what is done at each state of the canvas). The saved view waits until
// the canvas has a size (a tab opened behind another may have none at first).
let viewTrack = newTracker()

// Applies one step of the view's rules to the canvas as it now is.
function viewStep(st) {
  if (viewTrack.pending && !api) return
  const r = nextView(viewTrack, { scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom.value, width: st.width, height: st.height }, elements)
  viewTrack = r.track
  if (r.fit) {
    const token = viewTrack.fitting?.token
    queueMicrotask(() => {
      // As when a board opens with no view: the drawing centred, at its zoom.
      api.scrollToContent()
      // Once the fit has been drawn, what it shows is what later views are
      // compared with (two frames, so that the editor's state has caught up);
      // only the latest fit asked for is settled.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const s = api.getAppState()
          viewTrack = settleFit(viewTrack, { scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom.value, width: s.width, height: s.height }, token)
        }),
      )
    })
  }
  if (r.move) queueMicrotask(() => api.updateScene({ appState: { scrollX: r.move.scrollX, scrollY: r.move.scrollY, zoom: { value: r.move.zoom } } }))
  if (r.report) kg.view(r.report)
}
let saveTimer = null
let statusEl = null
// The notice shown is the one about a question added and waiting for Review.
let draftNotice = false

const live = () => elements.filter((e) => !e.isDeleted)

function setStatus(text, isError = false) {
  if (!statusEl) return
  draftNotice = false
  statusEl.textContent = text
  statusEl.title = text
  statusEl.classList.toggle('error', isError)
}

const currentFiles = () => api?.getFiles() ?? initialFiles
const unsaved = () => conflict || sceneSignature(elements, currentFiles()) !== savedSig

// Saves the drawing now, if it differs from what was last written or read.
// While the drawing on disk has changed under unsaved edits, nothing is saved
// until the person chooses (`force`: keep theirs, saving over the copy on disk).
// One save at a time: each is decided, and carries its base, only once the one
// before it has answered, so that two never go out from the same base.
const saves = oneAtATime()
function saveNow({ force = false } = {}) {
  clearTimeout(saveTimer)
  return saves(() => saveOnce(force))
}
function saveOnce(force) {
  if (conflict && !force) return
  const files = currentFiles()
  const sig = sceneSignature(elements, files)
  if (sig === savedSig && !force) return
  return kg.save({ elements, files, base }, { force }).then(
    (r) => {
      if (r?.conflict) return showConflict()
      savedSig = sig
      base = r?.base ?? base
    },
    (err) => setStatus(`The board could not be saved: ${err.message}`, true),
  )
}

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => saveNow(), SAVE_MS)
}

// ---- the drawing changed on disk ----
// Until edits are merged by element: with no unsaved edits, the drawing on disk
// replaces the scene, elements and images; with unsaved edits, both are left
// as they are, and the person chooses.
let conflict = false
let conflictEl = null

// Shows the drawing read from disk in place of the scene, writing nothing;
// `from` is the hash of what was read.
function showFromDisk(scene, from) {
  base = from ?? null
  if (!scene) return
  if (scene.files && api) api.addFiles(Object.values(scene.files))
  let els = restoreElements(scene.elements ?? [], null)
  if (els.some(offStyle)) els = restoreElements(straighten(els), null, { refreshDimensions: true })
  els = asRead(els, convertToExcalidrawElements, restoreElements)
  elements = els
  knownVersion = getSceneVersion(els)
  api?.updateScene({ elements: els, captureUpdate: CaptureUpdateAction.NEVER })
  savedSig = sceneSignature(els, currentFiles())
  rebase = readIn(rebase)
  queueArms()
  queueMicrotask(() => {
    placeAnswers(boardState)
    placeAgentQuestions(boardState)
  })
}

async function onChangedOnDisk() {
  // A save of the window's own still in flight answers first.
  await saves.idle()
  if (conflict) return
  if (unsaved()) return showConflict()
  try {
    const { scene, base: from } = await kg.reload()
    // An edit made while the copy on disk was read is not overwritten.
    if (unsaved()) return showConflict()
    showFromDisk(scene, from)
    setStatus('The board was changed on disk, and has been reloaded.')
  } catch (err) {
    setStatus(`The board changed on disk, but could not be read again: ${err.message}`, true)
  }
}

function showConflict() {
  conflict = true
  clearTimeout(saveTimer)
  const reload = el('button', null, 'Reload from disk')
  const keep = el('button', null, 'Keep mine')
  for (const b of [reload, keep]) b.type = 'button'
  reload.title = 'Show the drawing as it is on disk; your unsaved changes are discarded'
  keep.title = 'Save your drawing over the copy on disk'
  reload.addEventListener('click', reloadFromDisk)
  keep.addEventListener('click', keepMine)
  conflictEl.replaceChildren(el('span', null, `${place?.name ?? 'The board'}.excalidraw was changed on disk while you had changes not yet saved. Both are kept as they are until you choose.`), reload, keep)
  conflictEl.hidden = false
}

// Reload from disk: the scene's unsaved edits are dropped.
async function reloadFromDisk() {
  clearTimeout(saveTimer)
  await saves.idle()
  try {
    const { scene, base: from } = await kg.reload()
    conflict = false
    conflictEl.hidden = true
    showFromDisk(scene, from)
  } catch (err) {
    setStatus(`The drawing on disk could not be read: ${err.message}`, true)
  }
}

// Keep mine: the scene is written over the drawing on disk.
function keepMine() {
  conflict = false
  conflictEl.hidden = true
  return saveNow({ force: true })
}

// ---- the side-car changed on disk, or cannot be read ----
let sidecarEl = null
// A change to the side-car on disk is held, for the person to settle.
let sidecarHeld = false
function showSidecar({ conflict: held, problem } = {}) {
  sidecarHeld = held === true
  if (!sidecarEl) return
  if (problem) {
    sidecarEl.replaceChildren(el('span', null, problem))
    sidecarEl.hidden = false
    return
  }
  if (!held) {
    sidecarEl.hidden = true
    return
  }
  const reload = el('button', null, 'Reload from disk')
  const keep = el('button', null, 'Keep mine')
  for (const b of [reload, keep]) b.type = 'button'
  reload.title = 'Take the questions, notes and Review as they are on disk; your unsaved changes to them are discarded'
  keep.title = 'Save your questions, notes and Review over the copy on disk'
  reload.addEventListener('click', () => settleSidecar('reload'))
  keep.addEventListener('click', () => settleSidecar('keep'))
  sidecarEl.replaceChildren(el('span', null, `${place?.name ?? 'The board'}.board.json was changed on disk while you had changes to its questions, notes or Review not yet saved. Both are kept as they are until you choose.`), reload, keep)
  sidecarEl.hidden = false
}

// The person settles the side-car: a question the copy on disk does not hold
// (one asked while the change was held) is taken off the drawing with it. One
// it holds in a form this version cannot read (`unread`) is still there, and
// keeps its balloon.
async function settleSidecar(choice) {
  const before = (boardState.questions ?? []).map((q) => q.id)
  try {
    const { unread = [], ...s } = await kg.settleSidecar(choice)
    showState(s)
    const now = new Set([...(s.questions ?? []).map((q) => q.id), ...unread])
    dropQuestions(new Set(before.filter((id) => !now.has(id))))
  } catch (err) {
    setStatus(err.message, true)
  }
}

// The scene version the person has not changed: set after every change made
// by the app (an answer placed, an outside edit), so that onChange can tell
// the person's own edits from the app's.
let knownVersion = -1
// The records of the questions that left the side-car, by id, each with the
// order the questions were in: kept for as long as the page lives, which is as
// long as Excalidraw's undo history, whatever took them out (a removal of the
// person's, an agent's, a reload). A question whose balloon is live again gets
// its record back from it, and one whose balloon is gone has its record kept
// (syncKept, on every change of the scene).
let keptQuestions = new Map()
// The questions whose balloon has been live on this page: only these are
// taken out of the side-car when their balloon is gone.
const seenQuestions = new Set()
// What the removal of a question swept off the scene when the person had
// deleted only some of its pieces (a Delete key's step in the history holds
// no more than those), so that it can be put back with them: { lost, before }.
let swept = []

// The app's own changes (an agent's, an answer placed) are not steps of the
// person's undo history (`NEVER`), so that Cmd-Z undoes the person's own work
// and not the agent's; only a change made for the person, a removal of theirs,
// is (`undoable`), and is one step of its own.
function replaceScene(next, { undoable = false, defer = false } = {}) {
  elements = next
  // Deferred: the scene is only prepared here, for a later replaceScene to give
  // the editor in one update (Excalidraw takes each update into its history at
  // once, so two updates would be two steps, or a step and a snapshot).
  if (defer) return
  knownVersion = getSceneVersion(elements)
  // A change made before the editor's first report of a scene read is not
  // taken as saved with that report: it is written.
  rebase = appChanged(rebase)
  if (api) api.updateScene({ elements, captureUpdate: undoable ? CaptureUpdateAction.IMMEDIATELY : CaptureUpdateAction.NEVER })
  scheduleSave()
}

// ---- the person's signals ----
let boardState = { editing: false, review: false, questions: [], notes: [] }
let editingBox = null
let reviewButton = null

// Fit: zooms and scrolls so that the whole drawing is in view.
const FIT_TITLE = 'Zoom to fit the whole board (Shift+1)'
const fitBoard = () => api?.scrollToContent(undefined, { fitToContent: true, animate: true })
// The editor draws its footer, with the zoom controls, only in its full layout;
// in its compact layout (the editor's own box under 730 px wide, or under 500
// px high and under 1000 px wide) its top bar's right-hand slot,
// `renderTopRightUI`, is where Fit stands; in the full layout that slot is left empty.
const fitButton = (compact) =>
  React.createElement('button', { type: 'button', className: 'koino-fit', title: FIT_TITLE, 'data-ui': compact ? 'board-fit-compact' : 'board-fit', onClick: fitBoard }, 'Fit')

function showState(s) {
  boardState = s
  // The notice about a draft question goes with the draft: when Review sends
  // it, or it is discarded or removed.
  if (draftNotice && !draftNoticeHolds(s.questions)) setStatus('')
  queueMicrotask(() => {
    placeAnswers(s)
    placeAgentQuestions(s)
  })
  if (editingBox) editingBox.checked = s.editing
  if (reviewButton) {
    reviewButton.classList.toggle('active', s.review)
    reviewButton.setAttribute('aria-pressed', String(s.review))
    reviewButton.title = s.review ? 'Waiting for the agent to read the board; click to withdraw the request' : 'Ask the agent to read the board now'
  }
  renderNotes()
  renderWaiting()
}

// The questions and notes go to the main process as the entries changed, not
// as whole lists, so that what an agent added or changed there meanwhile is
// not written over (patch.js).
function setState(next) {
  const was = boardState
  showState({ ...boardState, ...next })
  const send = { ...next }
  for (const k of ['questions', 'notes']) {
    if (!Array.isArray(next[k])) continue
    send[`${k}Patch`] = listPatch(was[k] ?? [], next[k])
    delete send[k]
  }
  kg.setState(send).then(showState, (err) => setStatus(`The board's state could not be saved: ${err.message}`, true))
}

// Applies a change to the board in the form of the agent's requests (shapes
// to add, relabel or remove, exchanges to remove); returns what it did. The
// app places questions and answers through it.
export function applyRequest(req, { fit = true, plainLines = false, font = NORMAL_FONT, ink = null, defer = false } = {}) {
  const keepFace = new Set()
  // `added` counts what the person sees: a shape with its label is one shape.
  const done = { added: 0, relabelled: 0, removed: 0, restyled: 0, problems: [], seen: { added: {}, removedItems: {}, removedExchanges: 0, removedQuestions: 0, removedAnswers: 0 } }
  const sawAdded = (kind, n = 1) => (done.seen.added[nounOf(kind)] = (done.seen.added[nounOf(kind)] ?? 0) + n)
  for (const x of Array.isArray(req.removeExchange) ? req.removeExchange : []) {
    // What the exchange held, counted before it goes: a follow-up joins its
    // parent's exchange, so one may hold several questions.
    const asked = (boardState.questions ?? []).filter((q) => q.exchange === String(x))
    if (removeExchange(String(x), { byAgent: true })) {
      done.removed += 1
      done.seen.removedExchanges += 1
      done.seen.removedQuestions += asked.length
      done.seen.removedAnswers += asked.filter(hasAnswer).length
    }
  }
  let els = [...elements]
  const find = (id) => els.find((e) => e.id === id && !e.isDeleted)

  // Where shapes without a position go: a grid to the right of the board.
  const box = live().reduce((b, e) => ({ maxX: Math.max(b.maxX, e.x + e.width), minY: Math.min(b.minY, e.y) }), { maxX: 0, minY: Infinity })
  const originX = live().length ? box.maxX + 160 : 0
  const originY = Number.isFinite(box.minY) ? box.minY : 0
  let slot = 0
  const nextSlot = () => {
    const at = { x: originX + (slot % GRID.columns) * GRID.dx, y: originY + Math.floor(slot / GRID.columns) * GRID.dy }
    slot += 1
    return at
  }

  const adds = Array.isArray(req.add) ? req.add : []
  const shapes = adds.filter((a) => a && (SHAPES.has(a.kind) || a.kind === 'text' || a.kind === 'image'))
  const skeleton = []
  const inks = [] // the explicit colour of each skeleton item, or null
  // The colours an item asks for; what is not taken is said in the problems.
  const colourOf = (a, opts) => {
    const c = itemColours(a, opts)
    for (const n of c.notes) done.problems.push(`${a.kind}${a.id ? ` ${a.id}` : ''}: ${n}`)
    return c
  }
  for (const a of adds) {
    const odd = strangeKeys(a, ADD_KEYS)
    if (odd) done.problems.push(`${a.kind ?? 'item'}${a.id ? ` ${a.id}` : ''}: ${odd}`)
  }
  for (const a of shapes) {
    if (a.id && find(a.id)) {
      done.problems.push(`id "${a.id}" is already on the board`)
      continue
    }
    const placed = Number.isFinite(a.x) && Number.isFinite(a.y) ? { x: a.x, y: a.y } : nextSlot()
    const { x, y } = placed
    const size = a.kind === 'diamond' ? DIAMOND : SIZE
    if (a.kind === 'image') {
      if (a.error || !a.dataURL) {
        done.problems.push(`image ${a.id ?? a.path ?? ''}: ${a.error ?? 'no image data'}`)
        continue
      }
      const fileId = `img${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`
      for (const n of a.sizeNotes ?? []) done.problems.push(`image ${a.id ?? a.path ?? ''}: ${n}`.replace('image : ', 'image: '))
      api?.addFiles([{ id: fileId, dataURL: a.dataURL, mimeType: a.mimeType, created: Date.now() }])
      skeleton.push({ type: 'image', ...(a.id ? { id: String(a.id) } : {}), x, y, width: a.width, height: a.height, fileId })
      inks.push(null)
    } else if (a.kind === 'text') {
      const c = colourOf(a, { fillable: false })
      skeleton.push({ type: 'text', ...(a.id ? { id: String(a.id) } : {}), x, y, text: String(a.text ?? ''), fontFamily: NORMAL_FONT, ...(c.color ? { strokeColor: c.color } : {}) })
      inks.push(c.color)
    }
    else {
      const dims = shapeSize(a, size)
      for (const n of dims.notes) done.problems.push(`${a.kind}${a.id ? ` ${a.id}` : ''}: ${n}`)
      const c = colourOf(a, { fillable: true })
      skeleton.push({ type: a.kind, ...PLAIN, ...(a.id ? { id: String(a.id) } : {}), x, y, width: dims.width, height: dims.height, ...(c.color ? { strokeColor: c.color } : {}), ...(c.fill ? { backgroundColor: c.fill, fillStyle: 'solid' } : {}), ...(a.text ? { label: { text: String(a.text), fontFamily: font, ...(c.color ? { strokeColor: c.color } : ink ? { strokeColor: ink } : {}) } } : {}) })
      inks.push(c.color)
    }
  }
  if (skeleton.length) {
    const made = markInks(convertToExcalidrawElements(skeleton, { regenerateIds: false }), inks, EXPLICIT)
    // A label made in a face of its own (a question's or an answer's) keeps it.
    if (font !== NORMAL_FONT) for (const e of made) if (e.type === 'text' && e.containerId) keepFace.add(e.id)
    els = els.concat(made)
    done.added += skeleton.length
    for (const k of skeleton.map((x) => x.type)) sawAdded(k)
  }

  // Connections, bound to the shapes they join.
  for (const a of adds.filter((x) => x && (x.kind === 'arrow' || x.kind === 'line'))) {
    const from = find(String(a.from))
    const to = find(String(a.to))
    if (!from || !to) {
      done.problems.push(`connection ${a.from} → ${a.to}: ${!from ? a.from : a.to} is not on the board`)
      continue
    }
    const p = edgePoint(from, centre(to))
    const q = edgePoint(to, centre(from))
    const c = colourOf(a, { fillable: false })
    const [arrow, ...label] = markInks(
      convertToExcalidrawElements(
      [{ type: connectionType(a.kind, plainLines), ...PLAIN, ...(c.color ? { strokeColor: c.color } : {}), x: p.x, y: p.y, width: q.x - p.x, height: q.y - p.y, points: [[0, 0], [q.x - p.x, q.y - p.y]], ...(a.text ? { label: { text: String(a.text), fontFamily: NORMAL_FONT, ...(c.color ? { strokeColor: c.color } : {}) } } : {}), ...connectionHeads(a.kind, plainLines) }],
      { regenerateIds: true },
      ),
      [c.color],
      EXPLICIT,
    )
    const bound = { ...arrow, startBinding: { elementId: from.id, focus: 0, gap: 4 }, endBinding: { elementId: to.id, focus: 0, gap: 4 } }
    els = els.map((e) => (e.id === from.id || e.id === to.id ? bump(e, { boundElements: [...(e.boundElements ?? []), { id: arrow.id, type: 'arrow' }] }) : e))
    els.push(bound, ...label)
    done.added += 1
    sawAdded(a.kind)
  }

  for (const r of Array.isArray(req.relabel) ? req.relabel : []) {
    const shape = find(String(r.id))
    if (shape && isPiece(shape)) {
      done.problems.push(`relabel ${r.id}: ${PIECE_REFUSAL}`)
      continue
    }
    // Free text (a text with no shape round it) is reworded in place.
    if (shape && shape.type === 'text' && !shape.containerId) {
      const next = withFreeText(els, shape, String(r.text ?? ''), convertToExcalidrawElements)
      if (!next) {
        done.problems.push(`relabel ${r.id}: empty text; remove it instead`)
        continue
      }
      els = next
      done.relabelled += 1
      continue
    }
    const textId = shape?.boundElements?.find((b) => b.type === 'text')?.id
    if (!shape || !textId) {
      done.problems.push(`relabel ${r.id}: no labelled shape or free text with that id`)
      continue
    }
    els = withRelabel(els, shape, textId, String(r.text ?? ''), convertToExcalidrawElements)
    done.relabelled += 1
  }

  // Recolouring shapes already on the board.
  for (const r of Array.isArray(req.style) ? req.style : []) {
    const odd = strangeKeys(r, STYLE_KEYS)
    if (odd) done.problems.push(`style ${r.id}: ${odd}`)
    const shape = find(String(r?.id))
    if (!shape) {
      done.problems.push(`style ${r?.id}: not on the board`)
      continue
    }
    if (isPiece(shape)) {
      done.problems.push(`style ${r.id}: ${PIECE_REFUSAL}`)
      continue
    }
    const c = itemColours(r ?? {}, { fillable: ['rectangle', 'ellipse', 'diamond'].includes(shape.type) })
    for (const n of c.notes) done.problems.push(`style ${r.id}: ${n}`)
    if (!c.color && !c.fill) continue
    const textIds = new Set((shape.boundElements ?? []).filter((b) => b.type === 'text').map((b) => b.id))
    els = els.map((e) => {
      if (e.id === shape.id) return bump(e, { ...(c.color ? { strokeColor: c.color, customData: { ...e.customData, ...EXPLICIT } } : {}), ...(c.fill ? { backgroundColor: c.fill, fillStyle: 'solid' } : {}) })
      if (c.color && textIds.has(e.id)) return bump(e, { strokeColor: c.color, customData: { ...e.customData, ...EXPLICIT } })
      return e
    })
    done.restyled += 1
  }

  for (const id of Array.isArray(req.remove) ? req.remove.map(String) : []) {
    const target = find(id)
    if (!target) {
      done.problems.push(`remove ${id}: not on the board`)
      continue
    }
    if (isPiece(target)) {
      done.problems.push(`remove ${id}: ${PIECE_REFUSAL}`)
      continue
    }
    // The element, its label, and any connection bound to it.
    const gone = new Set([id, ...(target.boundElements ?? []).map((b) => b.id)])
    for (const e of els) if (e.startBinding?.elementId === id || e.endBinding?.elementId === id) gone.add(e.id)
    for (const e of els) if (e.containerId && gone.has(e.containerId)) gone.add(e.id)
    els = els.map((e) => (gone.has(e.id) && !e.isDeleted ? bump(e, { isDeleted: true }) : e))
    done.removed += 1
    const noun = nounOf(kindOf(target))
    done.seen.removedItems[noun] = (done.seen.removedItems[noun] ?? 0) + 1
  }

  replaceScene(restoreElements(straighten(els, keepFace), null, { refreshDimensions: true }), { defer })
  if (api && done.added && fit && !defer) api.scrollToContent(undefined, { fitToContent: true, animate: true })
  return done
}

// An image an agent places keeps its own proportions, scaled down to at most
// IMAGE_MAX on its longer side unless a width or a height is given (garnet-scoping's).
const IMAGE_MAX = 480
async function sizeImages(req) {
  for (const a of Array.isArray(req?.add) ? req.add : []) {
    if (a?.kind !== 'image' || !a.dataURL) continue
    try {
      const img = new Image()
      img.src = a.dataURL
      await img.decode()
      const w = img.naturalWidth || IMAGE_MAX
      const h = img.naturalHeight || IMAGE_MAX
      const { notes, ...size } = imageSize(w, h, a, IMAGE_MAX)
      Object.assign(a, size, { sizeNotes: notes })
    } catch {
      a.error = 'the image could not be read'
    }
  }
}

// An agent's changes to the drawing, sent by the main process from the board
// tools' request files: made here, and what was done answered. A request
// sent again (its answer was late) is answered with what was done the first
// time, not done twice. While the drawing on disk has changed under the
// person's unsaved edits, the change waits, so that a Reload from disk cannot
// drop it after the agent was told it was made.
const takenRequests = new Map()
async function takeRequest({ seq, id, request }) {
  if (takenRequests.has(id)) return kg.requestDone(seq, takenRequests.get(id)).catch(() => {})
  const waiting = { wait: "the person has unsaved changes to the board's drawing, which changed on disk under them; the change waits until they choose which to keep" }
  // Looked at before the images are decoded, and again after.
  if (conflict) return kg.requestDone(seq, waiting).catch(() => {})
  let d
  try {
    await sizeImages(request)
    if (conflict) return kg.requestDone(seq, waiting).catch(() => {})
    d = applyRequest(request ?? {})
    setStatus(agentNotice({ added: d.seen.added, relabelled: d.relabelled, restyled: d.restyled, removedItems: d.seen.removedItems, removedExchanges: d.seen.removedExchanges, removedQuestions: d.seen.removedQuestions, removedAnswers: d.seen.removedAnswers, problems: d.problems }), d.problems.length > 0)
  } catch (err) {
    d = { added: 0, relabelled: 0, removed: 0, problems: [err.message] }
  }
  takenRequests.set(id, d)
  kg.requestDone(seq, d).catch(() => {})
}

// ---- questions on the board ----
const uid = (p) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`
let holderEl = null
let overlayEl = null // the board's panel, which holds the menu and the typing balloon above the editor
let menuEl = null

// Restyles elements by id, as the app's own change.
function patch(ids, fn) {
  replaceScene(elements.map((e) => (ids.has(e.id) ? bump(e, fn(e)) : e)))
}

function toScene(cx, cy) {
  const s = api.getAppState()
  const r = holderEl.getBoundingClientRect()
  return { x: (cx - r.left) / s.zoom.value - s.scrollX, y: (cy - r.top) / s.zoom.value - s.scrollY }
}

function toClient(p) {
  const s = api.getAppState()
  const r = holderEl.getBoundingClientRect()
  return { x: (p.x + s.scrollX) * s.zoom.value + r.left, y: (p.y + s.scrollY) * s.zoom.value + r.top }
}

// The smallest shape under a point, not counting arms.
function hit(p) {
  let best = null
  for (const e of live()) {
    if (tag(e)?.role === 'arm' || tag(e)?.role === 'tip' || e.containerId) continue
    if (p.x >= e.x && p.x <= e.x + e.width && p.y >= e.y && p.y <= e.y + e.height && (!best || e.width * e.height < best.width * best.height)) best = e
  }
  return best
}

// Keeps every balloon's arm on what it points at.
let armsQueued = false
function queueArms() {
  if (armsQueued) return
  armsQueued = true
  requestAnimationFrame(() => {
    armsQueued = false
    updateArms()
  })
}
const placed = new Map() // handle id -> where the app last put it
function updateArms() {
  const byId = new Map(live().map((e) => [e.id, e]))
  // A draft answer of the person's that they deleted goes alone: its outline
  // follows it, and the agent's question waits for an answer again.
  const unsent = unsentAnswers(boardState.questions)
  const lostDrafts = lostDraftAnswers(live(), unsent)
  if (lostDrafts.size) {
    sweepDraftAnswers(lostDrafts)
    return
  }
  // A question or answer the person deleted is removed from its question, with
  // the answer and the follow-ups, as the menu's item does.
  const lost = lostQuestions(live(), unsent)
  if (lost.size) {
    sweepLost(lost)
    return
  }
  const orphans = orphanedExchanges(live())
  if (orphans.size) {
    for (const x of orphans) removeExchange(x)
    return
  }
  const changes = new Map()
  const retarget = new Map()
  for (const b of live()) {
    const g = tag(b)
    if (g?.role !== 'question') continue
    const handle = byId.get(`${b.id}-tip`)
    let tip = g.tip
    // The person dragged the tip's handle: the arm points where they left it,
    // at the shape under it, if any.
    const last = handle && placed.get(handle.id)
    if (handle && last && (Math.abs(handle.x - last.x) > 0.5 || Math.abs(handle.y - last.y) > 0.5)) {
      const p = { x: handle.x + HANDLE / 2, y: handle.y + HANDLE / 2 }
      let under = null
      for (const e of live()) {
        if ((tag(e)?.exchange === g.exchange && !tag(e)?.follows) || e.containerId || e.id === handle.id) continue
        if (p.x >= e.x && p.x <= e.x + e.width && p.y >= e.y && p.y <= e.y + e.height && (!under || e.width * e.height < under.width * under.height)) under = e
      }
      tip = under ? { target: under.id, fx: (p.x - under.x) / (under.width || 1), fy: (p.y - under.y) / (under.height || 1) } : { x: p.x, y: p.y }
      retarget.set(b.id, tip)
      placed.set(handle.id, { x: handle.x, y: handle.y })
    }
    let at
    if (tip.target && !byId.get(tip.target)) {
      // The shape the arm pointed at is gone: the arm keeps pointing where it did.
      at = tipPoint(b, byId)
      if (at) retarget.set(b.id, { x: at.x, y: at.y })
    } else at = tipOf(tip, tip.target ? byId.get(tip.target) : null, b)
    if (at && handle && !retarget.has(b.id)) {
      const want = { x: at.x - HANDLE / 2, y: at.y - HANDLE / 2 }
      if (Math.abs(handle.x - want.x) > 0.5 || Math.abs(handle.y - want.y) > 0.5) changes.set(handle.id, want)
      placed.set(handle.id, want)
    }
  }
  // The balloons, arms, answers and links as they are to look.
  for (const [id, props] of exchangeChanges(live())) changes.set(id, { ...props, ...changes.get(id) })
  for (const [bid, tip] of retarget) {
    const b = byId.get(bid)
    changes.set(bid, { ...changes.get(bid), ...tagged({ ...tag(b), tip }) })
  }
  if (changes.size) patch(new Set(changes.keys()), (e) => changes.get(e.id))
  if (retarget.size) queueArms()
}

function hideMenu() {
  if (menuEl) menuEl.hidden = true
}
function showMenu(ev, items) {
  menuEl.replaceChildren(
    ...items.map(([label, fn]) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      b.dataset.ui = `board-menu-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`
      b.addEventListener('click', () => {
        hideMenu()
        fn()
      })
      return b
    }),
  )
  const r = overlayEl.getBoundingClientRect()
  menuEl.style.left = `${ev.clientX - r.left}px`
  menuEl.style.top = `${ev.clientY - r.top}px`
  menuEl.hidden = false
}

// The right-click menu: Add question, and Remove from this question on any
// piece of one; Answer on an agent's question waiting for one, and Remove this
// answer on the person's draft answer; "More…" opens the editor's own menu.
function onContextMenu(ev) {
  if (ev.koinographaPass || !api) return
  ev.preventDefault()
  ev.stopPropagation()
  const p = toScene(ev.clientX, ev.clientY)
  const target = hit(p)
  const g = tag(target)
  const items = []
  const q = g?.qid ? (boardState.questions ?? []).find((x) => x.id === g.qid) : null
  const agents = g?.role === 'question' && authorOf(g) === 'agent'
  // An agent's question is answered in a note; while the answer is a draft,
  // the person may remove it alone.
  if (agents && q?.status === 'asked' && !live().some((e) => e.id === `a-${q.id}`)) items.push(['Answer', () => typeAnswer(target, q)])
  // On an answer, or on an agent's question, Add question asks a follow-up in
  // its chain.
  if (g?.role === 'answer' || agents) items.push(['Add question', () => typeQuestion(p, target, true)])
  else items.push(['Add question', () => typeQuestion(p, target, false)])
  if (g?.role === 'answer' && authorOf(g) === 'person' && q?.by === 'agent' && q.status !== 'answer-sent') items.push(['Remove this answer', () => removeAnswer(g.qid)])
  if (g?.exchange) {
    const qid = qidOfPiece(target, elements) ?? (boardState.questions ?? []).find((q) => q.exchange === g.exchange && !q.follows)?.id
    if (qid) items.push(['Remove from this question', () => removeFromQuestion(qid)])
  }
  items.push([
    'More…',
    () => {
      const again = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ev.clientX, clientY: ev.clientY, button: 2 })
      again.koinographaPass = true
      ev.target.dispatchEvent(again)
    },
  ])
  showMenu(ev, items)
}

// A balloon to type into, over the board, until Enter (send) or Escape.
function typeQuestion(p, target, follow) {
  const anchor = follow ? { x: target.x - 40, y: target.y + target.height + 50 } : { x: p.x + 60, y: p.y - 150 }
  const at = toClient(anchor)
  const r = overlayEl.getBoundingClientRect()
  const box = document.createElement('textarea')
  box.className = 'question-typing'
  box.dataset.ui = 'question-typing'
  box.placeholder = follow ? 'Your follow-up, then Enter' : 'Your question, then Enter'
  box.style.left = `${at.x - r.left}px`
  box.style.top = `${at.y - r.top}px`
  overlayEl.append(box)
  // While the question is typed, its arm is drawn already, to what it points at.
  const svgNS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(svgNS, 'svg')
  svg.setAttribute('class', 'question-typing-arm')
  const path = document.createElementNS(svgNS, 'path')
  svg.append(path)
  overlayEl.append(svg)
  const pointAt = follow ? toClient(tipOf({ edge: true }, target, { ...anchor, width: 240, height: 70 })) : toClient(p)
  const drawArm = () => {
    const b = box.getBoundingClientRect()
    const rect = { x: b.left - r.left, y: b.top - r.top, width: b.width, height: b.height }
    const geo = armGeometry(rect, { x: pointAt.x - r.left, y: pointAt.y - r.top })
    path.setAttribute('d', geo ? `M${geo.wedge.map((q) => `${q.x} ${q.y}`).join(' L')} Z` : '')
  }
  drawArm()
  box.addEventListener('input', drawArm)
  box.focus()
  const close = () => {
    box.remove()
    svg.remove()
  }
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return close()
    if (e.key !== 'Enter' || e.shiftKey) return
    e.preventDefault()
    const text = box.value.trim()
    if (!text) return setStatus('Type a question first, or Escape to discard it.', true)
    close()
    askQuestion(text, anchor, p, target, follow)
  })
  box.addEventListener('blur', () => setTimeout(close, 150))
}

const stamp = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')

// The elements with a question's balloon drawn at `anchor` (its rectangle's
// top left, `size` its first size), its arm pointing where `tip` says (`at`
// the point it reaches now), in the colours and face of `by`, the person or
// the agent who asked it. Prepared only (deferred): the caller gives it to the
// editor in one update. Null, with nothing of it left, when the balloon did
// not come out under its id.
function withBalloon({ qid, exchange, text, anchor, size = { width: 240, height: 70 }, tip, at, by }) {
  const bid = `b-${qid}`
  const c = coloursOf(by)
  const before = elements
  applyRequest({ add: [{ id: bid, kind: 'rectangle', text, x: anchor.x, y: anchor.y, width: size.width, height: size.height }] }, { fit: false, font: faceOf(by), ink: c.ink, defer: true })
  const made = new Map(live().map((e) => [e.id, e]))
  if (!made.has(bid)) {
    elements = before
    return null
  }
  const textId = (made.get(bid)?.boundElements ?? []).find((b) => b.type === 'text')?.id
  const arms = convertToExcalidrawElements(
    [
      { type: 'line', id: `${bid}-wedge`, x: anchor.x, y: anchor.y, points: [[0, 0], [1, 1], [0, 0]], strokeColor: 'transparent', backgroundColor: c.fill, fillStyle: 'solid', ...PLAIN },
      { type: 'line', id: `${bid}-sides`, x: anchor.x, y: anchor.y, points: [[0, 0], [1, 1]], strokeColor: c.line, strokeWidth: 2, ...PLAIN },
    ],
    { regenerateIds: false },
  ).map((e) => ({ ...e, locked: true, ...tagged({ role: 'arm', of: bid, exchange }) }))
  // The tip's handle: the one piece of the arm the person moves.
  const [handle] = convertToExcalidrawElements([{ type: 'ellipse', id: `${bid}-tip`, x: at.x - HANDLE / 2, y: at.y - HANDLE / 2, width: HANDLE, height: HANDLE, strokeColor: c.line, backgroundColor: c.line, fillStyle: 'solid', ...PLAIN }], { regenerateIds: false })
  arms.push({ ...handle, ...tagged({ role: 'tip', of: bid, exchange }) })
  const look = (e) =>
    e.id === bid
      ? { strokeColor: c.line, backgroundColor: c.fill, fillStyle: 'solid', strokeWidth: 2, roundness: { type: 3 }, ...tagged({ role: 'question', qid, exchange, tip, by }) }
      : { strokeColor: c.ink, ...tagged({ role: 'question-text', exchange, by }) }
  // The balloon is tagged first, since only a tagged balloon has its arm's
  // pieces put just under it, so that its text is drawn over them.
  return orderPieces(elements.map((e) => (e.id === bid || e.id === textId ? bump(e, look(e)) : e)).concat(arms))
}

async function askQuestion(text, anchor, p, target, follow) {
  const g = tag(target)
  const exchange = follow ? g.exchange : uid('x')
  const qid = uid('q')
  const tip = follow ? { target: target.id, edge: true } : target ? { target: target.id, fx: (p.x - target.x) / (target.width || 1), fy: (p.y - target.y) / (target.height || 1) } : { x: p.x, y: p.y }
  const next = withBalloon({ qid, exchange, text, anchor, tip, at: p, by: 'person' })
  if (!next) return setStatus('The question could not be placed on the board.', true)
  // Adding a question is the person's own change: one step of the undo history.
  // The balloon made in withBalloon was only prepared (deferred), so that it reaches
  // the editor in this one update with its look and arm: Excalidraw captures each
  // updateScene at once, and a balloon given to it separately would be left
  // behind, bare, by Cmd/Ctrl-Z. Cmd/Ctrl-Shift-Z puts the whole question back.
  replaceScene(next, { undoable: true })
  updateArms()
  // A follow-up names what it follows: the agent's answer to the person's
  // question, the agent's own question, or the person's answer to it.
  const followed = follow ? (boardState.questions ?? []).find((q) => q.id === g.qid) : null
  const about = follow
    ? followed?.by === 'agent'
      ? g.role === 'answer'
        ? `the person's answer to your question ${g.qid}`
        : `your question ${g.qid}`
      : `your answer to ${g.qid}`
    : target
      ? describeShape(target)
      : `a spot on the board at (${Math.round(p.x)}, ${Math.round(p.y)})`
  await pictureOf(areaOf(tip, target), qid)
  // A question waits, with the board marked as being edited, until the
  // person presses Review, which sends it.
  const q = { id: qid, exchange, by: 'person', text, about, follows: follow ? g.qid : null, at: stamp(), status: 'draft' }
  setState({ questions: [...(boardState.questions ?? []), q], editing: true })
  setStatus('Question added. Press Review when you are done, to send it to the agent.')
  draftNotice = true
}

// The agent's questions are drawn from the board's state, as answers are:
// when one is asked on the open board, and when a board with questions asked
// while it was closed is opened. Each balloon goes in the nearest free space
// beside what it asks about (a shape, a place, or the question it follows,
// whose answer it points at if it has one), its arm pointing there. Questions
// that could not be drawn are not tried again whilst the board is open.
const failedQuestions = new Set()
const QUESTION_GAP = 40 // between an agent's balloon and what it asks about, so that its arm shows
function placeAgentQuestions(state) {
  if (!api) return
  // The agent's questions whose balloon the person deleted where the record
  // stayed (in 0.5.1 or before, which keeps the record of a question it cannot
  // read): taken out of the side-car, as the person's removal does here.
  const gone = removedUnseen(state.questions, elements, seenQuestions)
  if (gone.size) {
    setState({ questions: (boardState.questions ?? []).filter((q) => !gone.has(q.id)) })
    return
  }
  // Questions whose subject is gone (the shape asked about, or the chain a
  // follow-up was asked in, taken off by the person) cannot be drawn: they are
  // taken out as removed by the person, so that neither the count nor the
  // agent waits on them. Judged in order, so that a follow-up of a question
  // drawn just before it finds that question's balloon.
  const subjectless = new Set()
  for (const q of state.questions ?? []) {
    if (q.by !== 'agent' || failedQuestions.has(q.id)) continue
    // Drawn already (a balloon taken off here takes its record with it).
    if (seenQuestions.has(q.id) || elements.some((e) => e.id === `b-${q.id}`)) continue
    if (subjectGone(q, new Set(live().map((e) => e.id)))) {
      subjectless.add(q.id)
      continue
    }
    let target = null
    let box = null
    let tip = null
    if (q.follows) {
      const note = live().find((e) => e.id === `a-${q.follows}`)
      const fb = live().find((e) => e.id === `b-${q.follows}`)
      target = note ?? fb ?? null
      box = note ? { x: note.x - NOTE_OUTSET.left, y: note.y - NOTE_OUTSET.top, width: note.width + NOTE_OUTSET.left + NOTE_OUTSET.right, height: note.height + NOTE_OUTSET.top + NOTE_OUTSET.bottom } : fb ? balloonBox(fb) : null
      if (target) tip = { target: target.id, edge: true }
    } else if (q.shape) {
      target = live().find((e) => e.id === q.shape) ?? null
      box = target
      if (target) tip = { target: target.id, edge: true }
    } else if (q.point) {
      box = { x: q.point.x - 1, y: q.point.y - 1, width: 2, height: 2 }
      tip = { x: q.point.x, y: q.point.y }
    }
    if (!tip) continue
    const O = { x: 16, y: 14 } // the balloon is drawn round its rectangle with this margin (balloonBox)
    const size = estimateNote(q.text)
    const outer = { width: size.width + 2 * O.x, height: size.height + 2 * O.y }
    const others = live().filter((e) => !e.containerId && e.id !== target?.id).flatMap((e) => boxesOf(e))
    const spot = placeNote({ balloon: box, size: outer, others, margin: QUESTION_GAP })
    const anchor = { x: spot.x + O.x, y: spot.y + O.y }
    const at = target ? tipOf(tip, target, { ...anchor, ...size }) : { x: tip.x, y: tip.y }
    let next = withBalloon({ qid: q.id, exchange: q.exchange, text: q.text, anchor, size, tip, at, by: 'agent' })
    if (!next) {
      failedQuestions.add(q.id)
      setStatus('A question of the agent\'s could not be placed on the board.', true)
      continue
    }
    // The balloon grows to its text: where it then covers something, it is
    // moved (its own id and tags kept) to the place its real size fits.
    const b = next.find((e) => e.id === `b-${q.id}` && !e.isDeleted)
    if (b && (b.height > size.height + 1 || b.width > size.width + 1)) {
      const real = { width: b.width + 2 * O.x, height: b.height + 2 * O.y }
      if (overlapsAny({ x: b.x - O.x, y: b.y - O.y, ...real }, others, 8)) {
        const again = placeNote({ balloon: box, size: real, others, margin: QUESTION_GAP })
        next = moveAnswer(next, b.id, { x: again.x + O.x, y: again.y + O.y })
      }
    }
    // The agent's change: not a step of the person's undo history.
    replaceScene(next)
    seenQuestions.add(q.id)
    updateArms()
    const shown = live().find((e) => e.id === `b-${q.id}`)
    if (shown) showTogether([shown, box])
    setStatus('The agent asked you a question on the board: right-click its balloon and choose Answer.')
  }
  if (subjectless.size) {
    setState({ questions: (boardState.questions ?? []).filter((q) => !subjectless.has(q.id)) })
    setStatus(`The agent asked ${subjectless.size === 1 ? 'a question' : `${subjectless.size} questions`} about what is no longer on the board; ${subjectless.size === 1 ? 'it is' : 'they are'} taken off, as removed.`)
  }
  renderWaiting()
}

// The view moved by the least that shows every box wholly (zooming out only
// when they cannot all fit).
function showTogether(boxes) {
  if (!api) return
  const st = api.getAppState()
  const v = viewFor({ view: { scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom.value, width: st.width, height: st.height }, boxes })
  if (v) api.updateScene({ appState: { scrollX: v.scrollX, scrollY: v.scrollY, zoom: { value: v.zoom } } })
}

// A note to type the person's answer into, beside the agent's balloon `b`,
// until Return (the answer is added) or Escape, or a click elsewhere (it is
// discarded). Shift-Return starts a new line.
function typeAnswer(b, q) {
  const at = toClient({ x: b.x, y: b.y + b.height + 40 })
  const r = overlayEl.getBoundingClientRect()
  const box = document.createElement('textarea')
  box.className = 'answer-typing'
  box.dataset.ui = 'answer-typing'
  box.placeholder = 'Your answer, then Enter'
  box.style.left = `${at.x - r.left}px`
  box.style.top = `${at.y - r.top}px`
  overlayEl.append(box)
  box.focus()
  const close = () => box.remove()
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return close()
    if (e.key !== 'Enter' || e.shiftKey) return
    e.preventDefault()
    const text = box.value.trim()
    if (!text) return setStatus('Type an answer first, or Escape to discard it.', true)
    close()
    answerQuestion(q, text)
  })
  box.addEventListener('blur', () => setTimeout(close, 150))
}

// The person's answer to the agent's question `q`: a note in the person's
// colours, with a pointer to the balloon, placed in free space as the agent's
// answers are. It is a draft until the next Review sends it; until then the
// person can edit its text in place, or remove it. Adding it is one step of the
// person's undo history.
function answerQuestion(q, text) {
  const b = live().find((e) => e.id === `b-${q.id}`)
  if (!b) return setStatus('That question is no longer on the board.', true)
  const next = withAnswerNote(b, { qid: q.id, exchange: q.exchange, text, by: 'person' })
  if (!next) return setStatus('The answer could not be placed on the board.', true)
  // A note brought back is not to be put back again by an earlier sweep's undo.
  swept = swept.filter((x) => !x.lost.includes(`a-${q.id}`))
  replaceScene(next, { undoable: true })
  updateArms()
  setState({ questions: (boardState.questions ?? []).map((x) => (x.id === q.id ? { ...x, status: 'answer-draft', answer: text, answeredAt: stamp() } : x)), editing: true })
  setStatus('Answer added. Press Review when you are done, to send it to the agent.')
  draftNotice = true
  const shown = live().find((e) => e.id === `a-${q.id}`)
  if (shown) showTogether([b, shown])
}

// The person removes their draft answer to the agent's question `qid`: the
// note alone goes, and the question waits for an answer again. One step of
// the undo history.
function removeAnswer(qid) {
  const plan = answerRemoval(elements, qid)
  if (!plan.ids.size) return
  replaceScene(applyRemoval(elements, plan).elements, { undoable: true })
  setState({ questions: syncDraftAnswers(boardState.questions, live()) })
  setStatus('Answer removed. Cmd/Ctrl-Z brings it back.')
}

// The words a shape is named by for the person, never its id.
function shapeLabel(e) {
  const textEl = e.type === 'text' ? e : (e.boundElements ?? []).map((b) => elements.find((x) => x.id === b.id)).find((x) => x?.type === 'text')
  return shapeName(kindOf(e), textEl ? (textEl.originalText ?? textEl.text) : '')
}

// The shape as the agent is told of it, with its id.
function describeShape(e) {
  const textEl = (e.boundElements ?? []).map((b) => elements.find((x) => x.id === b.id)).find((x) => x?.type === 'text')
  const words = textEl ? ` "${(textEl.originalText ?? textEl.text).replace(/\n/g, ' ').slice(0, 80)}"` : ''
  return `[${e.id}] ${kindOf(e)}${words}`
}

// The area a question points at: the shape (or the answer it follows), or
// the part of the board round the point.
function areaOf(tip, target) {
  if (target) return target
  if (Number.isFinite(tip?.x) && Number.isFinite(tip?.y)) return { x: tip.x - 200, y: tip.y - 150, width: 400, height: 300 }
  return null
}

// A picture of the area round what the question points at, kept with the
// board's derived files for the agent.
async function pictureOf(area, qid) {
  if (!area || !api) return null
  try {
    const pad = 60
    const box = { x: area.x - pad, y: area.y - pad, w: area.width + 2 * pad, h: area.height + 2 * pad }
    const near = live().filter((e) => e.x < box.x + box.w && e.x + e.width > box.x && e.y < box.y + box.h && e.y + e.height > box.y)
    const blob = await exportToBlob({ elements: near, files: api.getFiles(), appState: { exportBackground: true, viewBackgroundColor: GROUND, exportWithDarkMode: false }, mimeType: 'image/png' })
    return await kg.picture(qid, new Uint8Array(await blob.arrayBuffer()))
  } catch {
    return null
  }
}

// The derived files are rebuilt when a board opens: the pictures of the
// questions' areas are made again from the drawing.
async function refreshPictures() {
  const byId = new Map(live().map((e) => [e.id, e]))
  for (const b of live()) {
    const g = tag(b)
    if (g?.role !== 'question' || !g.qid) continue
    await pictureOf(areaOf(g.tip, g.tip?.target ? byId.get(g.tip.target) : null), g.qid)
  }
}

// Answers that could not be placed, not tried again whilst the board is open.
const failedAnswers = new Set()
// Places the agent's answers as notes joined to their questions.
function placeAnswers(state) {
  if (!api) return
  for (const q of state.questions ?? []) {
    if (q.by === 'agent' || q.status !== 'answered' || !q.answer) continue
    if (failedAnswers.has(q.id) || live().some((e) => tag(e)?.role === 'answer' && tag(e).qid === q.id)) continue
    const b = live().find((e) => tag(e)?.role === 'question' && tag(e).qid === q.id)
    if (!b) continue
    const next = withAnswerNote(b, { qid: q.id, exchange: q.exchange, text: `Agent: ${q.answer}`, by: 'agent' })
    if (!next) {
      // The note did not come out under its id: nothing of it is left half-made,
      // and the question stays as it is.
      failedAnswers.add(q.id)
      setStatus(`The answer to a question could not be placed on the board; the question is kept.`, true)
      continue
    }
    replaceScene(next)
    // The question and its answer are brought wholly into view, by the least
    // movement of the view (zooming out only when both cannot fit).
    const shown = live().find((e) => e.id === `a-${q.id}`)
    if (shown) showTogether([b, shown])
  }
  renderWaiting()
}

// The elements with a note for an answer, `text`, to the question whose
// balloon is `b`, in the colours and face of `by` (the agent answering the
// person, or the person answering the agent), with its outline and its pointer
// to the balloon. The note goes in the nearest free space beside its question.
// Its size is known only once the text is laid out, so it is placed with an
// estimate, and, if its real size makes it cover something, moved once to the
// place its real size fits; it is never taken off and made again. Prepared
// only (deferred): the caller gives it to the editor in one update. Null, with
// nothing of it left, when the note did not come out under its id.
function withAnswerNote(b, { qid, exchange, text, by }) {
  const nid = `a-${qid}`
  const c = coloursOf(by)
  const others = live().filter((e) => !e.containerId && e.id !== b.id).flatMap((e) => boxesOf(e))
  const before = elements
  // It is placed by the box round its outline, and kept clear of the
  // balloon as drawn.
  const O = NOTE_OUTSET
  const outer = (sz) => ({ width: sz.width + O.left + O.right, height: sz.height + O.top + O.bottom })
  const placeFor = (sz) => {
    const p = placeNote({ balloon: balloonBox(b), size: outer(sz), others })
    return { x: p.x + O.left, y: p.y + O.top }
  }
  const size = estimateNote(text)
  // A note of this id removed before (a draft answer taken away, or undone)
  // is brought back under its id, with the new text, since Excalidraw would
  // rename a new one.
  const dead = elements.find((e) => e.id === nid && e.isDeleted)
  const deadText = dead && (dead.boundElements ?? []).find((x) => x.type === 'text')?.id
  if (dead) {
    const back = reviveNote(elements, nid)
    const note = back.find((e) => e.id === nid)
    // A note whose text was emptied has none left: it is given a new one.
    elements = deadText && back.some((e) => e.id === deadText) ? withRelabel(back, note, deadText, text, convertToExcalidrawElements) : withNewLabel(back, note, text, { fontFamily: faceOf(by), fontSize: 20, strokeColor: c.ink }, convertToExcalidrawElements)
    elements = moveAnswer(elements, nid, placeFor(size))
  } else applyRequest({ add: [{ id: nid, kind: 'rectangle', text, ...placeFor(size), width: size.width, height: size.height }] }, { fit: false, font: faceOf(by), ink: c.ink, defer: true })
  const made = live().find((e) => e.id === nid)
  if (!made) {
    elements = before
    return null
  }
  let els = elements
  // The note grows to its text: its real size may now cover something, and
  // then the note itself (with its text, and its own id and tags) is moved.
  if (made.height > size.height + 1 || made.width > size.width + 1) {
    const real = { width: made.width, height: made.height }
    if (overlapsAny({ x: made.x - O.left, y: made.y - O.top, ...outer(real) }, others, 8)) els = moveAnswer(els, nid, placeFor(real))
  }
  const textId = (made.boundElements ?? []).find((x) => x.type === 'text')?.id
  els = els.map((e) =>
    e.id === nid
      ? bump(e, { strokeColor: c.line, backgroundColor: c.fill, fillStyle: 'solid', strokeWidth: 2, ...tagged({ role: 'answer', qid, exchange, by }) })
      : e.id === textId
        ? bump(e, { strokeColor: c.ink, ...tagged({ role: 'answer-text', exchange, by }) })
        : e,
  )
  // The note's outline and its pointer to the question, laid just under the
  // note, so that its text lies over them.
  return withExchangeLook(withOutlines(els, convertToExcalidrawElements))
}

// A person's removal: the question `qid`, its answer and every follow-up after
// it in its chain, with their answers and links; earlier questions of the
// chain stay, and so does any drawing of the person's (an arrow bound to a
// balloon is left where it is, unbound). No confirmation: it is one step of
// the undo history, and Cmd/Ctrl-Z brings it all back, the side-car's records
// of those questions included.
function removeFromQuestion(qid) {
  const plan = removalFrom(elements, boardState.questions, qid)
  if (!plan.ids.size) return 0
  keptQuestions = keepRecords(keptQuestions, plan.records, boardState.questions)
  replaceScene(applyRemoval(elements, plan).elements, { undoable: true })
  setState({ questions: (boardState.questions ?? []).filter((q) => !plan.qids.has(q.id)) })
  setStatus(removalNotice(plan.records.length || plan.qids.size, plan.records.filter(hasAnswer).length))
  return plan.ids.size
}

// The person deleted a balloon or an answer (the Delete key makes its own step
// of the history, of that piece alone): the rest of its question, its answer
// and its follow-ups go with it, and are put back with it when Cmd/Ctrl-Z
// brings the piece back (restoreSwept).
function sweepLost(lost) {
  let els = elements
  let questions = boardState.questions ?? []
  const records = []
  for (const qid of lost) {
    const plan = removalFrom(els, questions, qid)
    if (!plan.ids.size) continue
    const gone = [`b-${qid}`, `a-${qid}`].filter((id) => els.some((e) => e.id === id && e.isDeleted))
    const res = applyRemoval(els, plan)
    els = res.elements
    swept.push({ lost: gone.length ? gone : [`b-${qid}`], before: res.before })
    records.push(...plan.records)
    keptQuestions = keepRecords(keptQuestions, plan.records, questions)
    questions = questions.filter((q) => !plan.qids.has(q.id))
  }
  if (els === elements) return
  replaceScene(els)
  setState({ questions })
  // A record the sync had already taken out is counted from what is kept.
  const all = new Map(records.map((r) => [r.id, r]))
  for (const qid of lost) if (!all.has(qid) && keptQuestions.get(qid)) all.set(qid, keptQuestions.get(qid).record)
  if (all.size) setStatus(removalNotice(all.size, [...all.values()].filter(hasAnswer).length))
}

// The person deleted the note of a draft answer (the Delete key's step holds
// the note alone): its outline is swept off with it, and put back with it by
// Cmd/Ctrl-Z (restoreSwept). The question stays.
function sweepDraftAnswers(qids) {
  let els = elements
  for (const qid of qids) {
    const res = applyRemoval(els, answerRemoval(els, qid))
    els = res.elements
    swept.push({ lost: [`a-${qid}`], before: res.before })
  }
  if (els !== elements) replaceScene(els)
}

// What a sweep took, put back when the piece the person deleted is live again
// (Cmd/Ctrl-Z): the pieces are given back as they were, newer than their
// deleted copies.
function restoreSwept(els) {
  const back = swept.filter((s) => s.lost.every((id) => els.some((e) => e.id === id && !e.isDeleted)))
  if (!back.length) return
  swept = swept.filter((s) => !back.includes(s))
  replaceScene(back.reduce((now, { before }) => putBackPieces(now, before), els))
}

// Removes every balloon, answer and link of an exchange at once (an agent's
// removal, or an exchange that lost a piece), not undoable.
function removeExchange(exchange, { byAgent = false } = {}) {
  const gone = new Set(live().filter((e) => tag(e)?.exchange === exchange).map((e) => e.id))
  for (const e of live()) if (e.containerId && gone.has(e.containerId)) gone.add(e.id)
  if (!gone.size) return 0
  replaceScene(elements.map((e) => (gone.has(e.id) ? bump(e, { isDeleted: true }) : e)))
  keptQuestions = keepRecords(keptQuestions, (boardState.questions ?? []).filter((q) => q.exchange === exchange), boardState.questions)
  setState({ questions: (boardState.questions ?? []).filter((q) => q.exchange !== exchange) })
  if (!byAgent) setStatus('Exchange removed.')
  return gone.size
}

// Takes the questions `qids` off the drawing: each one's balloon, arm and
// answer, and the whole exchange when no question of it is left on the
// drawing (one the side-car holds unread among them).
function dropQuestions(qids) {
  if (!qids.size) return
  const left = new Set(live().filter((e) => tag(e)?.role === 'question' && !qids.has(tag(e).qid)).map((e) => tag(e).exchange))
  const exchanges = new Set(live().filter((e) => qids.has(tag(e)?.qid)).map((e) => tag(e).exchange))
  const heads = new Set(live().filter((e) => qids.has(tag(e)?.qid)).map((e) => e.id))
  const gone = new Set(heads)
  for (const e of live()) {
    const g = tag(e)
    const bound = [g?.of, e.containerId, e.startBinding?.elementId, e.endBinding?.elementId]
    // A link read from disk has lost its bindings, and is known by its question's id.
    if ((g?.exchange && exchanges.has(g.exchange) && !left.has(g.exchange)) || bound.some((id) => id && heads.has(id)) || (g?.role === 'link' && qids.has(g.qid))) gone.add(e.id)
  }
  for (const e of live()) if (e.containerId && gone.has(e.containerId)) gone.add(e.id)
  if (gone.size) replaceScene(elements.map((e) => (gone.has(e.id) ? bump(e, { isDeleted: true }) : e)))
}

// ---- the agent's notes, pinned to shapes ----
let notesButton = null
let notesPanel = null
const el = (tagName, cls, text) => {
  const e = document.createElement(tagName)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}
function answerNote(n, status, reply = null) {
  setState({ notes: (boardState.notes ?? []).map((x) => (x.id === n.id ? { ...x, status, reply, answeredAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z') } : x)) })
}
// Shows and selects the shape a note is pinned to.
function showShape(id) {
  const e = live().find((x) => x.id === id)
  if (!e || !api) return setStatus('That shape is no longer on the board.', true)
  api.scrollToContent([e], { animate: true })
  api.updateScene({ appState: { selectedElementIds: { [id]: true } } })
}
function noteItem(n) {
  const item = el('div', `note-item ${n.status}`)
  item.dataset.ui = 'note'
  const shape = live().find((e) => e.id === n.shape)
  item.append(el('div', 'note-from', 'From the agent'), el('div', 'note-text', n.text), el('div', 'note-meta', shape ? shapeLabel(shape) : 'A shape that is no longer on the board'))
  if (n.status === 'open') {
    const row = el('div', 'note-actions')
    const confirm = el('button', null, 'Confirm')
    const correct = el('button', null, 'Correct…')
    const dismiss = el('button', null, 'Dismiss')
    for (const b of [confirm, correct, dismiss]) b.type = 'button'
    confirm.addEventListener('click', (e) => (e.stopPropagation(), answerNote(n, 'confirmed')))
    dismiss.addEventListener('click', (e) => (e.stopPropagation(), answerNote(n, 'dismissed')))
    correct.addEventListener('click', (e) => {
      e.stopPropagation()
      const input = el('input', 'note-correction')
      input.placeholder = 'Your correction, then Enter'
      input.addEventListener('click', (ev) => ev.stopPropagation())
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' && input.value.trim()) answerNote(n, 'corrected', input.value.trim())
        if (ev.key === 'Escape') input.replaceWith(row)
      })
      row.replaceWith(input)
      input.focus()
    })
    row.append(confirm, correct, dismiss)
    item.append(row)
  } else item.append(el('div', 'note-answer', n.status === 'corrected' ? `You corrected: ${n.reply}` : `You ${n.status} it.`))
  item.title = 'Show the shape'
  item.addEventListener('click', () => showShape(n.shape))
  return item
}
function renderNotes() {
  if (!notesButton) return
  const notes = boardState.notes ?? []
  const open = notes.filter((n) => n.status === 'open').length
  notesButton.hidden = !notes.length
  notesButton.textContent = open ? `Notes (${open})` : 'Notes'
  notesButton.setAttribute('aria-pressed', String(!notesPanel.hidden))
  if (!notes.length) notesPanel.hidden = true
  if (notesPanel.hidden) return
  notesPanel.replaceChildren(el('h2', null, 'Notes from the agent'), ...[...notes].reverse().map(noteItem))
}

// ---- the agent's questions waiting for the person's answer ----
// Counted on a button beside Notes, which appears while there are any; each
// click shows and selects the next of their balloons.
let waitingButton = null
let waitingNext = 0
function renderWaiting() {
  if (!waitingButton) return
  const n = waitingQuestions(boardState.questions, elements).length
  waitingButton.hidden = !n
  waitingButton.textContent = `Questions (${n})`
  waitingButton.title = n === 1 ? 'A question from the agent waits for your answer: click to show it' : `${n} questions from the agent wait for your answer: click to show the next`
}
function showNextWaiting() {
  const balloons = waitingQuestions(boardState.questions, elements)
    .map((q) => live().find((e) => e.id === `b-${q.id}`))
    .filter(Boolean)
  if (!balloons.length || !api) return setStatus('No question from the agent waiting for your answer is on the board.', true)
  const b = balloons[waitingNext++ % balloons.length]
  api.scrollToContent([b], { animate: true })
  api.updateScene({ appState: { selectedElementIds: { [b.id]: true } } })
}

// ---- the board's name and place ----
let place = null
let nameEl = null
let whereEl = null
function showPlace(d) {
  place = d
  // The drawing in its new place is the base of the next save.
  if ('base' in d) base = d.base ?? null
  nameEl.textContent = d.name
  nameEl.title = d.draft ? 'Rename… in the File menu' : d.path
  whereEl.textContent = d.draft ? 'Not saved to a folder yet: Save in the File menu puts it in one.' : d.dir
  whereEl.title = d.draft ? '' : d.path
}
// Rename, from the File menu: the name is typed in place.
function promptRename() {
  if (!place || !nameEl.isConnected) return
  const input = el('input', 'board-rename')
  input.value = place.name
  input.dataset.ui = 'board-rename'
  nameEl.replaceWith(input)
  input.select()
  let finished = false
  const finish = (name) => {
    if (finished) return
    finished = true
    input.replaceWith(nameEl)
    if (name && name !== place.name) kg.rename(name).then((r) => r?.error && setStatus(r.error, true), (err) => setStatus(err.message, true))
  }
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(input.value.trim())
    if (e.key === 'Escape') finish(null)
  })
  input.addEventListener('blur', () => finish(null))
}

export async function mountBoard(container) {
  const [info] = await Promise.all([kg.open(), loadFaces()])
  if (!info || info.error) {
    container.replaceChildren(el('p', 'board-error', info?.error ? `This board could not be opened: ${info.error}` : 'No board is open.'))
    return
  }
  const head = el('div', 'board-head')
  nameEl = el('span', 'board-name')
  whereEl = el('span', 'board-where mono')
  const placeBox = el('span', 'board-place')
  placeBox.append(nameEl, whereEl)
  showPlace(info)
  statusEl = el('span', 'board-status')
  // Editing: checked by any change the person makes, unchecked by them when
  // done. Review: the person asks the agent to read the board.
  const editing = el('label', 'board-editing')
  editing.dataset.ui = 'board-editing'
  editingBox = document.createElement('input')
  editingBox.type = 'checkbox'
  editingBox.addEventListener('change', () => setState({ editing: editingBox.checked }))
  editing.append(editingBox, document.createTextNode(' Editing'))
  reviewButton = el('button', 'board-review', 'Review')
  reviewButton.type = 'button'
  reviewButton.dataset.ui = 'board-review'
  // Asking for a review ends editing, and sends the questions added since the
  // last one, and the answers to the agent's questions, as their notes read now.
  reviewButton.addEventListener('click', () =>
    setState(boardState.review ? { review: false } : { review: true, editing: false, questions: sendDrafts(syncDraftAnswers(boardState.questions, live())) }),
  )
  notesButton = el('button', 'board-notes-button', 'Notes')
  notesButton.type = 'button'
  notesButton.dataset.ui = 'board-notes'
  notesButton.hidden = true
  notesButton.addEventListener('click', () => {
    notesPanel.hidden = !notesPanel.hidden
    renderNotes()
    requestAnimationFrame(() => api?.refresh())
  })
  waitingButton = el('button', 'board-waiting-button', 'Questions')
  waitingButton.type = 'button'
  waitingButton.dataset.ui = 'board-waiting'
  waitingButton.hidden = true
  waitingButton.addEventListener('click', showNextWaiting)
  const signals = el('span', 'board-signals')
  signals.append(editing, reviewButton, notesButton, waitingButton)
  const sessionChip = createSessionChip(kg, container)
  head.append(signals, placeBox, statusEl, sessionChip.chip)
  const holder = el('div', 'board-canvas')
  holder.dataset.ui = 'board-canvas'
  holderEl = holder
  notesPanel = el('aside', 'board-notes')
  notesPanel.hidden = true
  const body = el('div', 'board-body')
  body.append(holder, notesPanel)
  overlayEl = container
  menuEl = el('div', 'board-menu')
  menuEl.hidden = true
  holder.addEventListener('contextmenu', onContextMenu, true)
  container.addEventListener('pointerdown', (e) => !menuEl.contains(e.target) && hideMenu(), true)
  conflictEl = el('div', 'board-problem board-conflict')
  conflictEl.hidden = true
  sidecarEl = el('div', 'board-problem')
  container.replaceChildren(head, conflictEl, sidecarEl, body, menuEl, sessionChip.menu)
  showSidecar({ problem: info.problem })
  showState(info.state ?? boardState)
  kg.onState(showState)
  kg.onPlaced(showPlace)
  kg.onSessions(sessionChip.update)
  kg.sessions().then((d) => sessionChip.update(d), () => {})
  kg.onStatus((s) => (typeof s === 'string' ? setStatus(s) : setStatus(s?.text ?? '', s?.error === true)))
  kg.onSidecar(showSidecar)
  kg.onRenamePrompt(promptRename)
  kg.onRequest(takeRequest)
  kg.onSound(() => playAgentSound().catch(() => {}))
  // Before the board is moved, replaced or closed, its pending edits are
  // saved, and held ones settled as the person chose ('keep' or 'reload');
  // the main process is told whether any are still not written.
  kg.onFlush(async (msg) => {
    const how = msg?.settle
    try {
      // A save in flight answers before anything is decided.
      await saves.idle()
      if (how === 'keep' && unsaved()) await keepMine()
      else if (how === 'reload' && unsaved()) await reloadFromDisk()
      if (how && (msg?.sidecar || sidecarHeld)) await settleSidecar(how)
      await saveNow()
    } finally {
      kg.flushed({ held: unsaved() })
    }
  })

  elements = info.scene?.elements ? restoreElements(info.scene.elements, null) : []
  initialFiles = info.scene?.files ?? {}
  base = info.base ?? null
  // A drawing made elsewhere is shown in the board's look; it is written in
  // that look only when the person changes the board, so that opening a board
  // writes nothing.
  if (elements.some(offStyle)) elements = restoreElements(straighten(elements), null, { refreshDimensions: true })
  // The questions and answers take the see-through look as the board is read, so
  // that opening a board does not write it (nor mark it changed).
  elements = asRead(elements, convertToExcalidrawElements, restoreElements)
  for (const e of elements) if (!e.isDeleted && tag(e)?.role === 'question') seenQuestions.add(tag(e).qid)
  // The scene as read is the scene saved, so that opening writes nothing.
  savedSig = sceneSignature(elements, initialFiles)
  rebase = readIn(rebase)
  knownVersion = getSceneVersion(elements)

  // The view the board was left in, put in place from the first frame when the
  // canvas has a size already; the drawing is fitted only when there is none
  // saved, or when none of it lies in the view.
  let startView = {}
  let fitAtStart = true
  viewTrack = newTracker(info.view)
  if (viewTrack.pending) {
    const r = holder.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) {
      const place = restoreFor(viewTrack.pending, { width: r.width, height: r.height }, elements)
      if (place) {
        startView = { scrollX: place.scrollX, scrollY: place.scrollY, zoom: { value: place.zoom } }
        fitAtStart = false
      } else viewTrack = newTracker()
    } else fitAtStart = false
  }

  kg.onExternal(() => onChangedOnDisk())

  createRoot(holder).render(
    React.createElement(
      Excalidraw,
      {
      excalidrawAPI: (a) => {
        const first = !api
        api = a
        if (first) {
          kg.ready()
          queueMicrotask(() => {
            placeAnswers(boardState)
            placeAgentQuestions(boardState)
          })
          // Arms left by an exchange deleted elsewhere are cleared.
          queueArms()
          requestAnimationFrame(() => refreshPictures())
        }
      },
      initialData: { elements, files: initialFiles, appState: { theme: 'dark', viewBackgroundColor: GROUND, ...PLAIN_APP_STATE, ...startView }, scrollToContent: fitAtStart },
      theme: 'dark',
      renderTopRightUI: (isMobile) => (isMobile ? fitButton(true) : null),
      onChange: (els, st) => {
        elements = els
        viewStep(st)
        // A change the app did not make is the person's: they are editing.
        const v = getSceneVersion(els)
        const first = reported(rebase, { version: v, knownVersion })
        rebase = first.track
        if (first.saved) savedSig = sceneSignature(els, currentFiles())
        if (v !== knownVersion) {
          knownVersion = v
          if (!boardState.editing) setState({ editing: true })
        }
        // Pasted elements may come in another style; they are given the board's.
        if (els.some((e) => !e.isDeleted && offStyle(e))) queueMicrotask(() => replaceScene(restoreElements(straighten(elements), null, { refreshDimensions: true })))
        // What a removal swept off comes back with the piece the person deleted.
        if (swept.length) restoreSwept(els)
        // Every question whose balloon is live has its record in the side-car,
        // the kept one if it was out; one whose balloon is gone has it kept.
        const liveQids = new Set(elements.filter((e) => !e.isDeleted && tag(e)?.role === 'question').map((e) => tag(e).qid))
        const r = syncKept(boardState.questions, keptQuestions, liveQids, seenQuestions)
        for (const qid of liveQids) seenQuestions.add(qid)
        // The person's draft answers to the agent's questions are their notes' text.
        const synced = syncDraftAnswers(r.questions, elements)
        if (r.kept !== keptQuestions || synced !== (boardState.questions ?? synced)) {
          keptQuestions = r.kept
          setState({ questions: synced })
        }
        queueArms()
        scheduleSave()
      },
      // The board's own controls: no style choices beyond colour, stroke and
      // edges, and no loading or saving of files, which the File menu does.
      UIOptions: { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, toggleTheme: false }, tools: { image: true } },
      },
      // Fit stands beside the editor's zoom and undo controls, at the bottom left.
      React.createElement(Footer, null, fitButton(false)),
    ),
  )
}
