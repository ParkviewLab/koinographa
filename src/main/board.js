// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A board on disk: its drawing (`Name.excalidraw`), a standard Excalidraw
// file, and its side-car (`Name.board.json`) beside it, which holds the
// questions and answers, the agent's notes, and the person's signals (Editing
// and Review). Everything derived from the two (the plain-text rendition the
// agent reads, a copy of each image, the pictures of the areas questions
// point at) is kept in Koinographa's own folder and rebuilt when the board
// opens. The window edits the board; this module saves it atomically, keeps
// the derived files current, and passes on outside edits to the drawing.

import { mkdir, readFile, rm, access } from 'node:fs/promises'
import { watch } from 'node:fs'
import { join, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { pairOf, derivedDir, readDrawing, readSidecar, sidecarText, writeAtomic, movePair, exists } from './files.js'

// The board's ground, the editor's background colour.
export const GROUND = '#0b1226'
// Written as the drawing's `source`, as Excalidraw's own editor writes its URL.
export const SOURCE = 'https://github.com/ParkviewLab/koinographa'

// The paths of a board: its two files and its derived files.
export function boardPaths(drawingPath) {
  const pair = pairOf(drawingPath)
  const derived = derivedDir(pair.drawing)
  return { ...pair, derived, rendition: join(derived, 'board.md'), files: join(derived, 'files') }
}

// Images on the board: kept in the drawing, as the editor needs, and also
// written out one file each, so that the agent can open them.
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg' }
const safeId = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, '_')
export const imageFile = (filesDir, fileId, mimeType) => join(filesDir, `${safeId(fileId)}.${EXTENSIONS[mimeType] ?? 'bin'}`)
// The picture of the area a question points at, by the question's id.
export const pictureFile = (derived, qid) => join(derived, `q-${safeId(qid)}.png`)

// What the side-car holds: Editing and a review asked for, the questions asked
// on the board, and the notes the agent pinned to its shapes. Nothing in it
// belongs to one machine or one session.
export const NO_STATE = { editing: false, review: false, reviewAt: null, questions: [], notes: [] }
const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : null)
// A question the person asked on the board: its text, the exchange it belongs
// to, what its arm points at, and the agent's answer once given.
function cleanQuestion(q) {
  if (!q || typeof q.id !== 'string' || typeof q.exchange !== 'string') return null
  // draft: asked but not yet sent (the person sends with Review); open: sent;
  // answered: the agent has answered it.
  const status = ['draft', 'open', 'answered'].includes(q.status) ? q.status : 'open'
  return {
    id: q.id.slice(0, 40),
    exchange: q.exchange.slice(0, 40),
    text: str(q.text) ?? '',
    about: str(q.about, 400),
    follows: str(q.follows, 40),
    at: str(q.at, 40),
    status,
    answer: status === 'answered' ? str(q.answer) : null,
    answeredAt: status === 'answered' ? str(q.answeredAt, 40) : null,
  }
}
// A note the agent pinned to a shape: the shape's id, its one line, and the
// person's answer (confirmed, corrected with a line, or dismissed).
function cleanNote(n) {
  if (!n || typeof n.id !== 'string' || typeof n.shape !== 'string') return null
  const status = ['open', 'confirmed', 'corrected', 'dismissed'].includes(n.status) ? n.status : 'open'
  return {
    id: n.id.slice(0, 40),
    shape: n.shape.slice(0, 400),
    text: (str(n.text, 300) ?? '').replace(/\s+/g, ' '),
    at: str(n.at, 40),
    status,
    reply: status === 'corrected' ? str(n.reply, 300) : null,
    answeredAt: status === 'open' ? null : str(n.answeredAt, 40),
  }
}
// The agent's way of naming what a note is pinned to: "shape:<id>".
export function noteTarget(on) {
  const s = String(on ?? '')
  return s.startsWith('shape:') && s.length > 6 ? s.slice(6) : null
}
export function cleanState(raw) {
  const review = raw?.review === true
  return {
    editing: raw?.editing === true,
    review,
    reviewAt: review && typeof raw.reviewAt === 'string' ? raw.reviewAt : null,
    questions: (Array.isArray(raw?.questions) ? raw.questions : []).map(cleanQuestion).filter(Boolean).slice(-200),
    notes: (Array.isArray(raw?.notes) ? raw.notes : []).map(cleanNote).filter(Boolean).slice(-100),
  }
}
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')

const SHAPES = new Set(['rectangle', 'ellipse', 'diamond'])
const hash = (s) => createHash('sha1').update(s).digest('hex')
// A piece of a question's exchange (balloon, arm, answer, link), tagged in the
// element's customData; boards carried over from garnet-scoping use its tag.
const exchangePiece = (e) => Boolean(e.customData?.koinographa ?? e.customData?.garnet)

// The board as text: the person's signals, each shape with its id, kind, text
// and position, each connection as "A → B", free text, images, the agent's
// notes and the questions.
export function rendition(elements, { title = null, state = NO_STATE, imagePath = null, picturePath = null } = {}) {
  // The pieces of the questions' exchanges are listed under "## Questions".
  const all = elements.filter((e) => !e.isDeleted)
  const byId = new Map(all.map((e) => [e.id, e]))
  const live = all.filter((e) => !exchangePiece(e))
  const textOf = (e) => {
    const bound = (e.boundElements ?? []).map((b) => byId.get(b.id)).find((x) => x && x.type === 'text')
    // The text as written, not as wrapped to fit the shape.
    return bound ? (bound.originalText ?? bound.text) : ''
  }
  const label = (id) => {
    const e = byId.get(id)
    if (!e) return `[${id}]`
    const t = textOf(e)
    return t ? `[${id}] "${t.replace(/\n/g, ' ')}"` : `[${id}]`
  }
  const pos = (e) => `(${Math.round(e.x)}, ${Math.round(e.y)}) ${Math.round(e.width)}×${Math.round(e.height)}`
  const lines = [`# Board${title ? `: ${title}` : ''}`, '']
  lines.push(
    `Editing: ${state.editing ? 'yes (the person is still changing the board)' : 'no'}`,
    `Review: ${state.review ? `requested${state.reviewAt ? ` at ${state.reviewAt}` : ''} (the person asks you to read the board now)` : 'not requested'}`,
    `Notes you pinned: ${(() => {
      const ns = state.notes ?? []
      const answered = ns.filter((n) => n.status !== 'open').length
      return ns.length ? `${ns.length - answered} awaiting the person, ${answered} answered (listed under "## Notes" below)` : 'none'
    })()}`,
    `Questions: ${(() => {
      const open = (state.questions ?? []).filter((q) => q.status === 'open')
      return open.length ? `${open.length} open (asked on the board; listed under "## Questions" below)` : 'nothing open'
    })()}`,
    '',
    "This file is written by Koinographa from the board's two files whenever the board changes; do not edit it.",
    '',
    '## Shapes',
  )
  const shapes = live.filter((e) => SHAPES.has(e.type)).sort((a, b) => a.y - b.y || a.x - b.x)
  for (const e of shapes) lines.push(`- [${e.id}] ${e.type} "${textOf(e).replace(/\n/g, ' ')}" at ${pos(e)}`)
  if (!shapes.length) lines.push('- (none)')
  lines.push('', '## Connections')
  const links = live.filter((e) => e.type === 'arrow' || e.type === 'line')
  for (const e of links) {
    const from = e.startBinding?.elementId
    const to = e.endBinding?.elementId
    const t = textOf(e)
    const arrow = e.type === 'arrow' ? '→' : '—'
    lines.push(`- [${e.id}] ${from ? label(from) : '(unattached)'} ${arrow} ${to ? label(to) : '(unattached)'}${t ? ` labelled "${t.replace(/\n/g, ' ')}"` : ''}`)
  }
  if (!links.length) lines.push('- (none)')
  const free = live.filter((e) => e.type === 'text' && !e.containerId)
  if (free.length) {
    lines.push('', '## Free text')
    for (const e of free) lines.push(`- [${e.id}] "${(e.originalText ?? e.text).replace(/\n/g, ' ')}" at (${Math.round(e.x)}, ${Math.round(e.y)})`)
  }
  const images = live.filter((e) => e.type === 'image')
  if (images.length) {
    lines.push('', '## Images')
    for (const e of images) {
      const file = imagePath && e.fileId ? imagePath(e.fileId) : null
      lines.push(`- [${e.id}] image at ${pos(e)}${file ? `: ${file}` : ''}`)
    }
  }
  const other = live.filter((e) => !SHAPES.has(e.type) && e.type !== 'text' && e.type !== 'arrow' && e.type !== 'line' && e.type !== 'image')
  if (other.length) lines.push('', `## Other`, `- ${other.length} element(s) of other kinds (${[...new Set(other.map((e) => e.type))].join(', ')}), not described here.`)
  lines.push('', '## Notes')
  for (const n of state.notes ?? []) lines.push(`- [${n.id}] on ${label(n.shape)}: "${n.text}" (${n.status}${n.reply ? `: "${n.reply}"` : ''})`)
  if (!(state.notes ?? []).length) lines.push('- (none)')
  // Questions not yet sent are the person's still.
  const qs = (state.questions ?? []).filter((q) => q.status !== 'draft')
  lines.push('', '## Questions')
  for (const q of qs) {
    lines.push(`- [${q.id}] in exchange [${q.exchange}], ${q.status}${q.at ? ` (asked ${q.at})` : ''}: "${q.text.replace(/\n/g, ' ')}"`)
    if (q.about) lines.push(`  about: ${q.about}`)
    if (q.follows) lines.push(`  follows your answer to [${q.follows}]`)
    if (picturePath) lines.push(`  picture of that area: ${picturePath(q.id)}`)
    if (q.answer) lines.push(`  your answer: "${q.answer.replace(/\n/g, ' ')}"`)
  }
  if (!qs.length) lines.push('- (none)')
  return lines.join('\n') + '\n'
}

// Merges elements from outside into the window's, element by element, the
// higher version winning.
export function mergeElements(current, incoming) {
  const out = new Map(current.map((e) => [e.id, e]))
  for (const e of incoming) {
    const have = out.get(e.id)
    if (!have || (e.version ?? 0) > (have.version ?? 0)) out.set(e.id, e)
  }
  return [...out.values()]
}

// The drawing's text: a standard Excalidraw file, which Excalidraw's own
// editor opens. Only the files of images still on the board are kept.
export function drawingText({ elements = [], files = {}, background = GROUND } = {}) {
  const used = new Set(elements.filter((e) => e.type === 'image' && !e.isDeleted && e.fileId).map((e) => e.fileId))
  const kept = Object.fromEntries(Object.entries(files ?? {}).filter(([fid, f]) => used.has(fid) && typeof f?.dataURL === 'string'))
  return JSON.stringify({ type: 'excalidraw', version: 2, source: SOURCE, elements, appState: { viewBackgroundColor: background }, files: kept }, null, 2) + '\n'
}

// One open board: load, save, the person's signals, and outside edits to the
// drawing. Every write goes through one queue, so that a save, a change of
// state and a move never overlap.
export function openBoard(drawingPath, { onExternal, onState } = {}) {
  let p = boardPaths(drawingPath)
  let state = { ...NO_STATE }
  // A side-car that could not be read is left as it is: never overwritten
  // unseen (the person is told), and the state is kept in memory only.
  let sidecarProblem = null
  let sidecarOnDisk = false
  // The drawing's text as last read or written; null while it has never been.
  let lastText = null
  let lastWritten = null
  let lastElements = []
  // The files of the images on the board, by file id.
  let fileTypes = new Map()
  let ready = false
  let closed = false

  let chain = Promise.resolve()
  const run = (fn) => {
    const result = chain.then(fn)
    chain = result.catch(() => {})
    return result
  }

  const imagePath = (fileId) => (fileTypes.has(fileId) ? imageFile(p.files, fileId, fileTypes.get(fileId)) : null)
  const picturePath = (qid) => pictureFile(p.derived, qid)
  const writeRendition = async () => {
    await mkdir(p.derived, { recursive: true })
    await writeAtomic(p.rendition, rendition(lastElements, { title: p.name, state, imagePath, picturePath }))
  }
  async function writeImages(files) {
    fileTypes = new Map(Object.values(files).map((f) => [f.id, f.mimeType]))
    for (const f of Object.values(files)) {
      const out = imageFile(p.files, f.id, f.mimeType)
      if (await access(out).then(() => true, () => false)) continue
      const m = /^data:[^;]+;base64,(.*)$/s.exec(f.dataURL ?? '')
      if (!m) continue
      await mkdir(p.files, { recursive: true })
      await writeAtomic(out, Buffer.from(m[1], 'base64'))
    }
  }
  // The derived files, made again from the two files. The folder is cleared
  // each time the board opens, so it holds nothing that is not derived (files
  // an agent writes for the board belong elsewhere).
  async function rebuild(files) {
    await rm(p.derived, { recursive: true, force: true })
    await mkdir(p.derived, { recursive: true })
    await writeImages(files ?? {})
    await writeRendition()
  }

  // Reads the board's two files. A missing drawing is a new, empty board; a
  // missing side-car is an empty one. Nothing is written beside the board.
  function load() {
    return run(async () => {
      let scene = null
      if (await exists(p.drawing)) {
        const { text, data } = await readDrawing(p.drawing)
        lastText = text
        lastWritten = hash(text)
        scene = data
      }
      const sc = await readSidecar(p.sidecar)
      sidecarOnDisk = sc.present
      sidecarProblem = sc.problem ? `${basename(p.sidecar)} could not be read (${sc.problem}); it is left as it is, and the questions, notes and Review are not saved until it is repaired or removed.` : null
      state = cleanState(sc.raw)
      lastElements = scene?.elements ?? []
      await rebuild(scene?.files)
      return { scene, state, problem: sidecarProblem }
    })
  }

  const writeSidecar = async () => {
    await writeAtomic(p.sidecar, sidecarText(state))
    sidecarOnDisk = true
  }

  // The window reports the person's signals and questions. They are kept in
  // the side-car and stated at the head of the rendition.
  function setState(next) {
    return run(async () => {
      const before = state
      state = cleanState({ ...state, ...next })
      // Asking for a review means the person has finished editing.
      if (state.review && !before.review) {
        state.reviewAt = now()
        state.editing = false
      }
      if (!sidecarProblem) {
        await mkdir(p.dir, { recursive: true })
        await writeSidecar()
      }
      await writeRendition()
      onState?.(state)
      return state
    })
  }

  function save(scene) {
    return run(async () => {
      const text = drawingText({ elements: scene?.elements ?? [], files: scene?.files ?? {} })
      lastText = text
      lastWritten = hash(text)
      lastElements = scene?.elements ?? []
      await mkdir(p.dir, { recursive: true })
      await writeAtomic(p.drawing, text)
      // The pair is complete from the first save.
      if (!sidecarOnDisk && !sidecarProblem) await writeSidecar()
      await writeImages(JSON.parse(text).files)
      await writeRendition()
    })
  }

  async function relocate(target) {
    const old = p.derived
    p = boardPaths(target)
    if (old !== p.derived) await rm(old, { recursive: true, force: true })
    await rebuild(lastText ? JSON.parse(lastText).files : {})
    startWatching()
  }

  // Writes the board as a new pair at `target`.
  async function writePair(target) {
    const b = pairOf(target)
    const text = lastText ?? drawingText()
    await mkdir(b.dir, { recursive: true })
    await writeAtomic(b.drawing, text)
    await writeAtomic(b.sidecar, sidecarText(state))
    sidecarOnDisk = true
    sidecarProblem = null
    lastText = text
    lastWritten = hash(text)
    return b
  }

  // Save As: the board written as a new pair at `target`, which it then is;
  // the earlier pair is left as it was.
  function saveAs(target) {
    return run(async () => relocate((await writePair(target)).drawing))
  }

  // Rename or move: both files go to `target`. A board never written yet
  // (a new draft) is written there.
  function moveTo(target, { replaceStray = false } = {}) {
    return run(async () => {
      const b = pairOf(target)
      // A side-car that could not be read goes with its drawing, unchanged.
      if (await exists(p.drawing)) {
        await movePair(p.drawing, b.drawing, { replaceStray, emptySidecar: sidecarText(state) })
        sidecarOnDisk = true
      } else await writePair(b.drawing)
      await relocate(b.drawing)
    })
  }

  // The picture of the area a question points at, made by the window.
  function picture(qid, bytes) {
    if (typeof qid !== 'string' || !/^[\w-]{1,40}$/.test(qid) || !(bytes instanceof Uint8Array)) return Promise.resolve(null)
    return run(async () => {
      const file = pictureFile(p.derived, qid)
      await mkdir(p.derived, { recursive: true })
      await writeAtomic(file, Buffer.from(bytes))
      return file
    })
  }

  // An edit to the drawing made outside the app (another editor, or a copy
  // synchronised from elsewhere), passed to the window to merge by element.
  async function checkDrawing() {
    let text
    try {
      text = await readFile(p.drawing, 'utf8')
    } catch {
      return
    }
    if (hash(text) === lastWritten) return
    try {
      const data = JSON.parse(text)
      if (Array.isArray(data.elements)) onExternal?.(data.elements)
    } catch {}
  }

  let timer = null
  let watcher = null
  function startWatching() {
    watcher?.close()
    watcher = null
    if (closed) return
    const name = basename(p.drawing)
    try {
      watcher = watch(p.dir, (_event, file) => {
        if (file !== name) return
        clearTimeout(timer)
        timer = setTimeout(() => ready && checkDrawing(), 150)
      })
      watcher.on('error', () => {})
    } catch {}
  }
  startWatching()

  return {
    get paths() {
      return p
    },
    load,
    save,
    setState,
    saveAs,
    moveTo,
    picture,
    state: () => run(() => state),
    // Settles once every write asked for so far is done.
    settled: () => run(() => {}),
    // The window's editor is mounted: outside edits are passed on from now.
    ready() {
      ready = true
    },
    close() {
      closed = true
      watcher?.close()
      clearTimeout(timer)
    },
  }
}
