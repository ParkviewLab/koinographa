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
import { INK, DEFAULT_INKS } from '../renderer/src/look.js'
import { applyListPatch } from '../renderer/src/patch.js'
import { pairOf, derivedDir, readDrawing, readSidecar, sidecarText, writeAtomic, movePair, exists, sameFile, removeLeftovers } from './files.js'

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
const STATE_KEYS = new Set(['type', 'version', ...Object.keys(NO_STATE)])
// The side-car's keys this version does not know, kept when it is written.
export const extraKeys = (raw) => Object.fromEntries(Object.entries(raw ?? {}).filter(([k]) => !STATE_KEYS.has(k)))
// Nothing read is shortened or dropped, since the side-car is written back
// whole. An entry is read only when every field this version knows holds what
// it writes there; the fields it does not know are kept as they are. An entry
// it cannot read is left out of the board's state and kept aside
// (unreadEntries), to be written back unchanged.
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const optText = (v) => v == null || typeof v === 'string'
const readable = (x, ids, texts, statuses) => isObject(x) && ids.every((k) => typeof x[k] === 'string') && texts.every((k) => optText(x[k])) && (x.status === undefined || statuses.includes(x.status))
// The person's questions: draft, asked but not yet sent (the person sends with
// Review); open, sent; answered, the agent has answered it.
const QUESTION_STATUS = ['draft', 'open', 'answered']
// An agent's questions (`by: "agent"`): asked, waiting for the person's
// answer; answer-draft, the person has written an answer, not yet sent;
// answer-sent, the answer went with a Review. None of them is a status of the
// person's questions, so that a version that does not know an agent's
// questions (0.5.1 and before) leaves such an entry out and writes it back
// unchanged, rather than reading it as a question of the person's.
export const AGENT_STATUS = ['asked', 'answer-draft', 'answer-sent']
const NOTE_STATUS = ['open', 'confirmed', 'corrected', 'dismissed']
// Who asked a question: the agent when `by` says so, else the person (a
// question written before questions were asked both ways has no `by`).
export const askedBy = (q) => (q?.by === 'agent' ? 'agent' : 'person')
// A place on the board an agent's question asks about: { x, y }, in numbers.
const isPoint = (v) => isObject(v) && Number.isFinite(v.x) && Number.isFinite(v.y)
// A question asked on the board: its text, the exchange it belongs to, who
// asked it, what its arm points at, and the answer once given (the agent's to
// the person's question, the person's to the agent's). An agent's question
// also records what it asks about: a shape's id (`shape`) or a place
// (`point`), and, once the person's answer is sent, the time of the Review
// that sent it (`sentAt`, the Review's `reviewAt`). A picture's path (garnet-scoping's `picture`) belongs to one
// machine and is not kept.
function cleanQuestion(q) {
  const agent = askedBy(q) === 'agent'
  if (!readable(q, ['id', 'exchange'], ['text', 'about', 'follows', 'at', 'answer', 'answeredAt', ...(agent ? ['shape', 'sentAt'] : [])], agent ? AGENT_STATUS : QUESTION_STATUS)) return null
  if (agent && q.point != null && !isPoint(q.point)) return null
  const rest = { ...q }
  delete rest.picture
  const own = agent ? { shape: q.shape ?? null, point: q.point ?? null } : {}
  return { ...rest, text: q.text ?? '', about: q.about ?? null, follows: q.follows ?? null, at: q.at ?? null, ...own, status: q.status ?? (agent ? 'asked' : 'open'), answer: q.answer ?? null, answeredAt: q.answeredAt ?? null }
}
// A note the agent pinned to a shape: the shape's id, its one line, and the
// person's answer (confirmed, corrected with a line, or dismissed).
function cleanNote(n) {
  if (!readable(n, ['id', 'shape'], ['text', 'at', 'reply', 'answeredAt'], NOTE_STATUS)) return null
  return { ...n, text: n.text ?? '', at: n.at ?? null, status: n.status ?? 'open', reply: n.reply ?? null, answeredAt: n.answeredAt ?? null }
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
    questions: (Array.isArray(raw?.questions) ? raw.questions : []).map(cleanQuestion).filter(Boolean),
    notes: (Array.isArray(raw?.notes) ? raw.notes : []).map(cleanNote).filter(Boolean),
  }
}
// The questions and notes in a side-car that cleanState leaves out, as read.
export function unreadEntries(raw) {
  const left = (list, clean) => (Array.isArray(list) ? list.filter((x) => !clean(x)) : [])
  return { questions: left(raw?.questions, cleanQuestion), notes: left(raw?.notes, cleanNote) }
}
const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z')

const SHAPES = new Set(['rectangle', 'ellipse', 'diamond'])
const hash = (s) => createHash('sha1').update(s).digest('hex')
// A piece of a question's exchange (balloon, arm, answer, link), tagged in the
// element's customData; boards carried over from garnet-scoping use its tag.
export const exchangePiece = (e) => Boolean(e.customData?.koinographa ?? e.customData?.garnet)

// A shape as an agent's question names it in `about`, as the board names the
// shape of a person's question: its id, its kind and its text.
export function describeElement(elements, id) {
  const e = elements.find((x) => x.id === id && !x.isDeleted)
  if (!e) return `[${id}]`
  const bound = (e.boundElements ?? []).map((b) => elements.find((x) => x.id === b.id)).find((x) => x?.type === 'text')
  const t = e.type === 'text' ? e : bound
  const words = t ? ` "${String(t.originalText ?? t.text ?? '').replace(/\n/g, ' ').slice(0, 80)}"` : ''
  const kind = e.type === 'arrow' && e.startArrowhead === null && e.endArrowhead === null ? 'line' : e.type
  return `[${e.id}] ${kind}${words}`
}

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
  // A colour is told only when it is not the board's own: a stroke other than its ink (or one an
  // agent gave explicitly, black included) and a fill that is not transparent.
  const hue = (e) => {
    const stroke = typeof e.strokeColor === 'string' && e.strokeColor !== 'transparent' && (e.customData?.explicitInk || (e.strokeColor.toLowerCase() !== INK && !DEFAULT_INKS.has(e.strokeColor.toLowerCase()))) ? ` color ${e.strokeColor}` : ''
    const bg = typeof e.backgroundColor === 'string' && e.backgroundColor !== 'transparent' && !/^#(?:[0-9a-f]{3}0|[0-9a-f]{6}00)$/i.test(e.backgroundColor) && e.type !== 'text' ? ` fill ${e.backgroundColor}` : ''
    return stroke + bg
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
      const open = (state.questions ?? []).filter((q) => askedBy(q) === 'person' && q.status === 'open')
      return open.length ? `${open.length} open (asked on the board; listed under "## Questions" below)` : 'nothing open'
    })()}`,
    `Your questions: ${(() => {
      const mine = (state.questions ?? []).filter((q) => askedBy(q) === 'agent')
      const answered = mine.filter((q) => q.status === 'answer-sent').length
      return mine.length ? `${mine.length - answered} waiting for the person, ${answered} answered (listed under "## Your questions" below)` : 'none'
    })()}`,
    '',
    "This file is written by Koinographa from the board's two files whenever the board changes; do not edit it.",
    '',
    '## Shapes',
  )
  const shapes = live.filter((e) => SHAPES.has(e.type)).sort((a, b) => a.y - b.y || a.x - b.x)
  for (const e of shapes) lines.push(`- [${e.id}] ${e.type} "${textOf(e).replace(/\n/g, ' ')}" at ${pos(e)}${hue(e)}`)
  if (!shapes.length) lines.push('- (none)')
  lines.push('', '## Connections')
  const links = live.filter((e) => e.type === 'arrow' || e.type === 'line')
  for (const e of links) {
    const from = e.startBinding?.elementId
    const to = e.endBinding?.elementId
    const t = textOf(e)
    // An arrow without arrowheads is a line: a line an agent draws between shapes is stored so.
    const arrow = e.type === 'arrow' && !(e.startArrowhead === null && e.endArrowhead === null) ? '→' : '—'
    lines.push(`- [${e.id}] ${from ? label(from) : '(unattached)'} ${arrow} ${to ? label(to) : '(unattached)'}${t ? ` labelled "${t.replace(/\n/g, ' ')}"` : ''}${hue(e)}`)
  }
  if (!links.length) lines.push('- (none)')
  const free = live.filter((e) => e.type === 'text' && !e.containerId)
  if (free.length) {
    lines.push('', '## Free text')
    for (const e of free) lines.push(`- [${e.id}] "${(e.originalText ?? e.text).replace(/\n/g, ' ')}" at (${Math.round(e.x)}, ${Math.round(e.y)})${hue(e)}`)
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
  for (const n of state.notes ?? []) lines.push(`- [${n.id}] on ${label(n.shape)}: "${n.text.replace(/\s+/g, ' ')}" (${n.status}${n.reply ? `: "${n.reply.replace(/\s+/g, ' ')}"` : ''})`)
  if (!(state.notes ?? []).length) lines.push('- (none)')
  // The person's questions not yet sent are the person's still.
  const asked = state.questions ?? []
  const byQid = new Map(asked.map((q) => [q.id, q]))
  const one = (t) => String(t ?? '').replace(/\n/g, ' ')
  const qs = asked.filter((q) => askedBy(q) === 'person' && q.status !== 'draft')
  lines.push('', '## Questions')
  for (const q of qs) {
    lines.push(`- [${q.id}] in exchange [${q.exchange}], ${q.status}${q.at ? ` (asked ${q.at})` : ''}: "${one(q.text)}"`)
    if (q.about) lines.push(`  about: ${q.about}`)
    if (q.follows) lines.push(askedBy(byQid.get(q.follows)) === 'agent' ? `  follows your question [${q.follows}]` : `  follows your answer to [${q.follows}]`)
    const picture = picturePath?.(q.id)
    if (picture) lines.push(`  picture of that area: ${picture}`)
    if (q.answer) lines.push(`  your answer: "${one(q.answer)}"`)
  }
  if (!qs.length) lines.push('- (none)')
  // The agent's own questions, apart: open or answered, with the person's
  // answer once a Review has sent it. An answer still a draft is the
  // person's, and is not shown.
  const mine = asked.filter((q) => askedBy(q) === 'agent')
  lines.push('', '## Your questions')
  for (const q of mine) {
    const sent = q.status === 'answer-sent'
    lines.push(`- [${q.id}] in exchange [${q.exchange}], ${sent ? 'answered' : 'waiting for the person'}${q.at ? ` (asked ${q.at})` : ''}: "${one(q.text)}"`)
    if (q.about) lines.push(`  about: ${q.about}`)
    if (q.follows) {
      const f = byQid.get(q.follows)
      lines.push(askedBy(f) === 'agent' ? `  follows your question [${q.follows}]` : `  follows the person's question [${q.follows}]`)
    }
    // An answer sent with the Review now asked is marked new.
    if (sent && q.answer) lines.push(`  the person's answer${state.review && q.sentAt && q.sentAt === state.reviewAt ? ', new with this Review' : ''}: "${one(q.answer)}"`)
  }
  if (!mine.length) lines.push('- (none)')
  return lines.join('\n') + '\n'
}

// Merges elements from outside into the window's, element by element, the
// higher version winning. Not used by the app: merging copies of a board by
// element is an idea under consideration (docs/in-flight_ideas.md),
// and until it is built a board changed on disk is reloaded, or the person is
// asked (see openBoard).
export function mergeElements(current, incoming) {
  const out = new Map(current.map((e) => [e.id, e]))
  for (const e of incoming) {
    const have = out.get(e.id)
    if (!have || (e.version ?? 0) > (have.version ?? 0)) out.set(e.id, e)
  }
  return [...out.values()]
}

// The drawing's text: a standard Excalidraw file, in the format Excalidraw's
// own editor reads. Only the files of images still on the board are kept;
// `files` should hold every image's data that is available (the window's and
// the drawing's last read or written), so that no image is written without it.
export function drawingText({ elements = [], files = {}, background = GROUND } = {}) {
  const used = new Set(elements.filter((e) => e.type === 'image' && !e.isDeleted && e.fileId).map((e) => e.fileId))
  const kept = Object.fromEntries(Object.entries(files ?? {}).filter(([fid, f]) => used.has(fid) && typeof f?.dataURL === 'string'))
  return JSON.stringify({ type: 'excalidraw', version: 2, source: SOURCE, elements, appState: { viewBackgroundColor: background }, files: kept }, null, 2) + '\n'
}


const readText = (path) => readFile(path, 'utf8').catch((err) => (err.code === 'ENOENT' ? null : Promise.reject(err)))
const hashOf = (text) => (text == null ? null : hash(text))

// One open board: load, save, the person's signals, and changes made to its
// files on disk while it is open. Every write goes through one queue, so that
// a save, a change of state and a move never overlap.
//
// Until copies of a board are merged by element (an idea under consideration,
// docs/in-flight_ideas.md), a file changed on disk is never merged and never
// overwritten unseen. The window is told (`onExternal`); with no unsaved edits
// it reloads the drawing, and otherwise the person chooses between the copy on
// disk and their own. A save that
// finds the drawing changed since it was last read is refused, with
// `{ conflict: true }`, unless the person chose to save over it (`force`).
// The side-car is read again before each write: changed on disk, it is
// reloaded when nothing of the person's is unsaved, and otherwise held as a
// conflict for the person to settle (`onSidecar`).
export function openBoard(drawingPath, { onExternal, onState, onSidecar } = {}) {
  let p = boardPaths(drawingPath)
  let state = { ...NO_STATE }
  // A side-car that cannot be read, or was written by a later version, is
  // left as it is: the person is told, and the state is kept in memory only.
  let sidecarProblem = null
  // The side-car's text as last read or written (null while there is none),
  // its keys this version does not know, and a change on disk not yet settled.
  let sidecarSeen = null
  let sidecarExtra = {}
  let sidecarUnread = { questions: [], notes: [] }
  let sidecarConflict = false
  // The board's state changed while its side-car could not be read: the
  // change lives in memory only.
  let sidecarUnwritten = false
  // The drawing's text as last read or written and held by the window, its
  // hash (null while there is no drawing), and its images' data.
  let lastText = null
  let diskHash = null
  let lastFiles = {}
  let lastElements = []
  // The hash of the drawing last reported as changed on disk.
  let reported = null
  // The hash of the empty drawing written for a board never written before
  // (Save As or Move of a new draft): a save from the window's base of no
  // drawing at all is taken while the drawing on disk is still that one.
  let blank = null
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
  async function rebuild() {
    await rm(p.derived, { recursive: true, force: true })
    await mkdir(p.derived, { recursive: true })
    await writeImages(lastFiles)
    await writeRendition()
  }

  // The drawing as read from disk becomes the board's.
  function takeDrawing(text, data) {
    lastText = text
    diskHash = hashOf(text)
    reported = null
    lastFiles = data?.files && typeof data.files === 'object' ? data.files : {}
    lastElements = data?.elements ?? []
  }
  const problemText = (problem) => `${basename(p.sidecar)} could not be read (${problem}); it is left as it is, and the questions, notes and Review are not saved until it is repaired or removed.`
  // The side-car as read from disk becomes the board's.
  function takeSidecar(sc) {
    sidecarSeen = sc.text
    sidecarConflict = false
    sidecarUnwritten = false
    sidecarProblem = sc.problem ? problemText(sc.problem) : null
    state = cleanState(sc.raw)
    sidecarExtra = extraKeys(sc.raw)
    sidecarUnread = unreadEntries(sc.raw)
  }
  // The side-car's text: the board's state, with what was read and not
  // understood (unknown keys, entries without ids) kept.
  const sidecarOut = () => sidecarText({ ...state, questions: [...state.questions, ...sidecarUnread.questions], notes: [...state.notes, ...sidecarUnread.notes] }, sidecarExtra)
  const sidecarNotice = () => onSidecar?.({ conflict: sidecarConflict, problem: sidecarProblem })

  // Reads the board's two files. A missing drawing is a new, empty board; a
  // missing side-car is an empty one. Nothing is written beside the board.
  function load() {
    return run(async () => {
      await removeLeftovers(p.drawing)
      let scene = null
      const text = await readText(p.drawing)
      if (text != null) {
        scene = (await readDrawing(p.drawing)).data
        takeDrawing(text, scene)
      } else takeDrawing(null, null)
      takeSidecar(await readSidecar(p.sidecar))
      await rebuild()
      return { scene, state, problem: sidecarProblem, base: diskHash }
    })
  }

  // The drawing read again from disk, for the window to show in place of its
  // own: after a change on disk, or when the person chooses the copy on disk.
  // `base` is the hash of what was read: the window sends it back with each
  // save once it shows this drawing, and keeps its own until then.
  function reload() {
    return run(async () => {
      const text = await readText(p.drawing)
      if (text == null) return { scene: null, base: null }
      const { data } = await readDrawing(p.drawing)
      takeDrawing(text, data)
      blank = null
      await writeImages(lastFiles)
      await writeRendition()
      return { scene: { elements: lastElements, files: lastFiles }, base: diskHash }
    })
  }

  // Writes the side-car, unless it cannot be read, a change on disk is not yet
  // settled, or it has changed on disk since it was last read: then the change
  // is held, and the person told. Returns whether it was written.
  async function writeSidecar({ force = false } = {}) {
    if (sidecarProblem) return false
    if (!force) {
      if (sidecarConflict) return false
      const sc = await readSidecar(p.sidecar)
      if (sc.text !== sidecarSeen) {
        sidecarConflict = true
        sidecarNotice()
        return false
      }
    }
    const text = sidecarOut()
    await mkdir(p.dir, { recursive: true })
    await writeAtomic(p.sidecar, text)
    sidecarSeen = text
    sidecarConflict = false
    sidecarUnwritten = false
    return true
  }

  // The window reports the person's signals and questions. They are kept in
  // the side-car and stated at the head of the rendition.
  // The window sends a change to the questions or notes as a patch of the
  // entries it changed (`questionsPatch`, `notesPatch`, from listPatch), so
  // that what an agent added or changed meanwhile here is kept; a whole list
  // (`questions`, `notes`) replaces the board's.
  function setState(next) {
    return run(async () => {
      const before = state
      const { questionsPatch, notesPatch, ...rest } = next ?? {}
      const merged = { ...state, ...rest }
      if (questionsPatch) merged.questions = applyListPatch(state.questions, questionsPatch)
      if (notesPatch) merged.notes = applyListPatch(state.notes, notesPatch)
      state = cleanState(merged)
      // Asking for a review means the person has finished editing. The
      // person's answers it sends are marked with its time; a Review withdrawn
      // takes its mark off them, so that the next Review marks them again.
      if (!state.review && before.review) state.questions = state.questions.map((q) => (askedBy(q) === 'agent' && q.sentAt && q.sentAt === before.reviewAt ? { ...q, sentAt: null } : q))
      if (state.review && !before.review) {
        state.reviewAt = now()
        state.editing = false
        state.questions = state.questions.map((q) => (askedBy(q) === 'agent' && q.status === 'answer-sent' && !q.sentAt ? { ...q, sentAt: state.reviewAt } : q))
      }
      if (!(await writeSidecar()) && sidecarProblem) sidecarUnwritten = true
      await writeRendition()
      onState?.(state)
      return state
    })
  }

  // An agent's answers to the person's signals: `fn(state, elements)` answers
  // `{ state, outcome }` (agentside.js's applyAnswer). Kept in the side-car
  // as the person's own changes are; while the side-car is held (changed on
  // disk under unsaved changes, or unreadable), the answer is held with them
  // and the outcome says so.
  function update(fn) {
    return run(async () => {
      const { state: next, outcome } = fn(state, lastElements)
      state = cleanState(next)
      const written = await writeSidecar()
      if (!written && sidecarProblem) sidecarUnwritten = true
      await writeRendition()
      onState?.(state)
      return written ? outcome : { ...outcome, problems: [...(outcome.problems ?? []), "the board's side-car changed on disk, or cannot be read, so the answer is held in Koinographa until the person settles it"] }
    })
  }

  // The person settles a side-car changed on disk: 'reload' takes the copy on
  // disk, 'keep' writes the board's state over it. What the copy on disk holds
  // that this version does not read (unknown keys, entries it cannot read) is
  // the newer, and is kept; a copy on disk that cannot be read is not written
  // over. Answers the board's state, with `unread`: the ids of the questions
  // the side-car holds in a form this version cannot read, which are still
  // the board's and keep their balloons on the drawing.
  function settleSidecar(choice) {
    return run(async () => {
      const sc = await readSidecar(p.sidecar)
      if (choice !== 'keep') takeSidecar(sc)
      else if (sc.problem) {
        // Kept in memory, as for a side-car that could not be read at open,
        // and still held: the person is asked again before it is let go.
        sidecarConflict = false
        sidecarUnwritten = true
        sidecarProblem = problemText(sc.problem)
      } else {
        sidecarExtra = extraKeys(sc.raw)
        sidecarUnread = unreadEntries(sc.raw)
        sidecarConflict = false
        // Readable now (repaired since it was last read, perhaps unseen).
        sidecarProblem = null
        await writeSidecar({ force: true })
      }
      await writeRendition()
      onState?.(state)
      sidecarNotice()
      return { ...state, unread: sidecarUnread.questions.map((q) => q?.id).filter((id) => typeof id === 'string') }
    })
  }

  // `scene.base` is the hash of the drawing the window's scene was made from
  // (null for a drawing never written); a save from another base than the
  // drawing on disk is refused. A drawing removed from disk is written again.
  function save(scene, { force = false } = {}) {
    return run(async () => {
      const disk = await readText(p.drawing)
      const base = scene && 'base' in scene ? (scene.base ?? null) : diskHash
      const fromBlank = base === null && blank != null && hashOf(disk) === blank
      if (!force && disk != null && hashOf(disk) !== base && !fromBlank) {
        if (hashOf(disk) !== diskHash && hashOf(disk) !== reported) {
          reported = hashOf(disk)
          onExternal?.()
        }
        return { conflict: true }
      }
      const elements = scene?.elements ?? []
      // Any image's data the window lacks is taken from the drawing as last
      // read or written.
      const text = drawingText({ elements, files: { ...lastFiles, ...(scene?.files ?? {}) } })
      const data = JSON.parse(text)
      await mkdir(p.dir, { recursive: true })
      diskHash = hashOf(text)
      await writeAtomic(p.drawing, text)
      takeDrawing(text, data)
      blank = null
      // The pair is complete from the first save.
      if (sidecarSeen == null) await writeSidecar()
      await writeImages(lastFiles)
      await writeRendition()
      return { saved: true, base: diskHash }
    })
  }

  // The board's new place. A failure to rebuild its derived files there is
  // reported, not taken for a failure of the move. `base` is the hash of the
  // drawing there, for the window's next save (a draft never written has
  // one only from now).
  async function relocate(target) {
    const old = p.derived
    p = boardPaths(target)
    startWatching()
    try {
      if (old !== p.derived) await rm(old, { recursive: true, force: true })
      await rebuild()
    } catch (err) {
      return { warning: `The board is in its new place, but its derived files could not be made there: ${err.message}`, base: diskHash }
    }
    return { base: diskHash }
  }

  // Writes the board as a new pair at `target`. A side-car that cannot be read
  // is carried as it is, never replaced. If the side-car cannot be written,
  // the drawing written is taken back (the board replaced there, if any, is
  // put back as it was), so that no drawing is left without its side-car.
  async function writePair(target) {
    const b = pairOf(target)
    if ((await sameFile(b.drawing, p.drawing)) || (await sameFile(b.sidecar, p.sidecar))) throw new Error(`${b.drawing} is this board's own file.`)
    const fresh = lastText == null
    const text = lastText ?? drawingText()
    await mkdir(b.dir, { recursive: true })
    const replaced = await readFile(b.drawing).catch(() => null)
    await writeAtomic(b.drawing, text)
    let side = null
    try {
      if (sidecarProblem && (await exists(p.sidecar))) await writeAtomic(b.sidecar, await readFile(p.sidecar))
      else await writeAtomic(b.sidecar, (side = sidecarOut()))
    } catch (err) {
      try {
        await (replaced ? writeAtomic(b.drawing, replaced) : rm(b.drawing, { force: true }))
      } catch (back) {
        const undone = replaced ? 'the board it replaced could not be put back' : 'the drawing written there could not be removed'
        throw Object.assign(new Error(`The side-car could not be written to ${b.sidecar} (${err.message}), and ${undone} (${back.message}): ${b.drawing} is now this board's drawing, without its side-car.`, { cause: err }), { code: 'SPLIT' })
      }
      throw err
    }
    if (side != null) {
      sidecarSeen = side
      sidecarProblem = null
      sidecarUnwritten = false
      if (sidecarConflict) {
        sidecarConflict = false
        sidecarNotice()
      }
    }
    takeDrawing(text, JSON.parse(text))
    blank = fresh ? diskHash : null
    return b
  }

  // Save As: the board written as a new pair at `target`, which it then is;
  // the earlier pair is left as it was.
  function saveAs(target) {
    return run(async () => relocate((await writePair(target)).drawing))
  }

  // Rename or move: both files go to `target`, the side-car as it is on disk.
  // A board never written yet (a new draft) is written there.
  function moveTo(target, { replaceStray = false } = {}) {
    return run(async () => {
      const b = pairOf(target)
      if (await exists(p.drawing)) {
        const empty = sidecarOut()
        const had = await exists(p.sidecar)
        await movePair(p.drawing, b.drawing, { replaceStray, emptySidecar: empty })
        if (!had) sidecarSeen = empty
      } else await writePair(b.drawing)
      return relocate(b.drawing)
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

  // The drawing changed on disk (another editor, or a copy synchronised from
  // elsewhere): the window is told once for each new content.
  async function checkDrawing() {
    const text = await readText(p.drawing).catch(() => null)
    if (text == null) return
    const h = hashOf(text)
    if (h === diskHash || h === reported) return
    reported = h
    onExternal?.()
  }

  // The side-car changed on disk: taken up at once while nothing of the
  // person's is unsaved; while a change is held, the person settles it.
  function checkSidecar() {
    return run(async () => {
      if (sidecarConflict) return
      const sc = await readSidecar(p.sidecar)
      if (sc.text === sidecarSeen) return
      // State held in memory, while the side-car could not be read, is not
      // replaced by the copy on disk unasked: once it can be read, the person
      // chooses, as for any change on disk.
      if (sidecarUnwritten) {
        sidecarSeen = sc.text
        if (sc.problem) sidecarProblem = problemText(sc.problem)
        else {
          sidecarProblem = null
          sidecarConflict = true
        }
        sidecarNotice()
        return
      }
      takeSidecar(sc)
      await writeRendition()
      onState?.(state)
      sidecarNotice()
    })
  }

  let timers = {}
  let watcher = null
  function startWatching() {
    watcher?.close()
    watcher = null
    if (closed) return
    const names = { [basename(p.drawing)]: () => checkDrawing(), [basename(p.sidecar)]: () => checkSidecar() }
    try {
      watcher = watch(p.dir, (_event, file) => {
        const check = names[file]
        if (!check) return
        clearTimeout(timers[file])
        timers[file] = setTimeout(() => ready && check().catch(() => {}), 150)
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
    reload,
    save,
    setState,
    update,
    settleSidecar,
    saveAs,
    moveTo,
    picture,
    state: () => run(() => state),
    // A change to the questions, notes or Review not written: the side-car
    // changed on disk and the person has not yet settled it, or it cannot be
    // read.
    heldSidecar: () => run(() => sidecarConflict || (sidecarProblem != null && sidecarUnwritten)),
    // Settles once every write asked for so far is done.
    settled: () => run(() => {}),
    // Looks for changes on disk now, as the watcher does when a file changes.
    check: () => Promise.all([checkDrawing(), checkSidecar()]),
    // The window's editor is mounted: changes on disk are reported from now,
    // and any made since the board was read are reported at once.
    ready() {
      ready = true
      checkDrawing().catch(() => {})
      checkSidecar().catch(() => {})
    },
    close() {
      closed = true
      watcher?.close()
      for (const t of Object.values(timers)) clearTimeout(t)
    },
  }
}
