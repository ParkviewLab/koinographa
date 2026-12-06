// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rendition, mergeElements, openBoard, cleanState, noteTarget, drawingText, boardPaths, extraKeys, unreadEntries, GROUND } from '../src/main/board.js'
import { sceneSignature } from '../src/renderer/src/look.js'

const shape = (id, type, text, extra = {}) => [
  { id, type, x: 10, y: 20, width: 180, height: 80, version: 1, boundElements: [{ id: `${id}-t`, type: 'text' }], ...extra },
  { id: `${id}-t`, type: 'text', text: text.replace(' ', '\n'), originalText: text, containerId: id, x: 0, y: 0, width: 1, height: 1, version: 1 },
]
// Waits until cond() holds, or fails after ms.
async function until(cond, ms = 5000) {
  const end = Date.now() + ms
  while (!(await cond())) {
    if (Date.now() > end) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 25))
  }
}
const arrow = (id, from, to) => ({ id, type: 'arrow', x: 0, y: 0, width: 1, height: 1, version: 1, startBinding: { elementId: from }, endBinding: { elementId: to } })
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

describe('the rendition', () => {
  it('lists shapes with their written text and connections by id', () => {
    const els = [...shape('a', 'rectangle', 'Smalt API'), ...shape('b', 'ellipse', 'Flax Binding'), arrow('x', 'a', 'b')]
    const text = rendition(els, { title: 'Demo' })
    expect(text).toContain('# Board: Demo')
    expect(text).toContain('- [a] rectangle "Smalt API" at (10, 20) 180×80')
    expect(text).toContain('- [x] [a] "Smalt API" → [b] "Flax Binding"')
  })
  it('leaves out deleted elements', () => {
    const text = rendition([...shape('a', 'rectangle', 'Gone', { isDeleted: true })])
    expect(text).toContain('## Shapes\n- (none)')
  })
  it('lists the pieces of questions under the questions, not as shapes', () => {
    const balloon = { id: 'b-q1', type: 'rectangle', x: 0, y: 0, width: 240, height: 70, version: 1, customData: { koinographa: { role: 'question', qid: 'q1', exchange: 'x1' } } }
    const old = { id: 'b-q0', type: 'rectangle', x: 0, y: 0, width: 240, height: 70, version: 1, customData: { garnet: { role: 'question', qid: 'q0', exchange: 'x0' } } }
    const state = cleanState({ questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', about: '[a] rectangle', status: 'open' }, { id: 'q2', exchange: 'x2', text: 'Not sent', status: 'draft' }] })
    const text = rendition([...shape('a', 'rectangle', 'One'), balloon, old], { state, picturePath: (qid) => `/derived/q-${qid}.png` })
    expect(text).not.toContain('b-q1')
    expect(text).not.toContain('b-q0')
    expect(text).toMatch(/^Questions: 1 open/m)
    expect(text).toContain('- [q1] in exchange [x1], open: "Why?"')
    expect(text).toContain('  picture of that area: /derived/q-q1.png')
    expect(text).not.toContain('Not sent')
  })
  it('states the signals, and the notes by the shape they are pinned to', () => {
    const state = cleanState({ editing: true, notes: [{ id: 'n1', shape: 'a', text: 'Assumed: one per user', status: 'open' }] })
    const text = rendition(shape('a', 'rectangle', 'Accounts'), { state })
    expect(text).toMatch(/^Editing: yes/m)
    expect(text).toMatch(/^Review: not requested$/m)
    expect(text).toMatch(/^Notes you pinned: 1 awaiting the person, 0 answered/m)
    expect(text).toContain('- [n1] on [a] "Accounts": "Assumed: one per user" (open)')
  })
})

describe('merging', () => {
  it('keeps the higher version of each element and adds new ones', () => {
    const mine = [{ id: 'a', version: 3, x: 1 }, { id: 'b', version: 1, x: 1 }]
    const theirs = [{ id: 'a', version: 2, x: 9 }, { id: 'b', version: 2, x: 9 }, { id: 'c', version: 1, x: 9 }]
    expect(mergeElements(mine, theirs).map((e) => [e.id, e.x])).toEqual([['a', 1], ['b', 9], ['c', 9]])
  })
})

describe('the side-car’s state', () => {
  it('reads where a note is pinned', () => {
    expect(noteTarget('shape:abc')).toBe('abc')
    expect(noteTarget('shape:')).toBeNull()
    expect(noteTarget('plan:Write tests')).toBeNull()
    expect(noteTarget(undefined)).toBeNull()
  })
  it('keeps a pinned note and the person’s answer', () => {
    const s = cleanState({ notes: [{ id: 'n1', shape: 'a', text: 'Assumed:  by date', status: 'corrected', reply: 'by name', answeredAt: 'T' }, { id: 'n2', on: { panel: 'plan' } }] })
    // The text is kept as written; the rendition shows it on one line.
    expect(s.notes).toEqual([{ id: 'n1', shape: 'a', text: 'Assumed:  by date', at: null, status: 'corrected', reply: 'by name', answeredAt: 'T' }])
  })
  it('shortens and drops nothing it can read, however much there is', () => {
    const long = 'x'.repeat(10000)
    const s = cleanState({ questions: Array.from({ length: 500 }, (_, i) => ({ id: `q${i}`, exchange: 'x', text: long, status: 'open' })), notes: Array.from({ length: 300 }, (_, i) => ({ id: `n${i}`, shape: 'a', text: long })) })
    expect(s.questions).toHaveLength(500)
    expect(s.notes).toHaveLength(300)
    expect(s.questions[0].text).toBe(long)
    expect(s.notes[0].text).toBe(long)
  })
  it('holds only the questions, the notes, Editing and Review', () => {
    const empty = { editing: false, review: false, reviewAt: null, questions: [], notes: [] }
    expect(cleanState(null)).toEqual(empty)
    // Anything else (the Desk's signals of garnet-scoping, a machine's sessions) is dropped.
    expect(cleanState({ editing: 'yes', review: true, reviewAt: 5, hold: 'requested', discuss: [{}], sessions: ['s1'], x: 1 })).toEqual({ ...empty, review: true })
    const q = cleanState({ questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', picture: '/Users/someone/q.png', status: 'answered', answer: 'Because', answeredAt: 'T' }, { id: 'bad' }] }).questions
    // A picture's path belongs to one machine, so the side-car does not keep it.
    expect(q).toEqual([{ id: 'q1', exchange: 'x1', text: 'Why?', about: null, follows: null, at: null, status: 'answered', answer: 'Because', answeredAt: 'T' }])
  })
})

describe('the drawing', () => {
  it('is a standard Excalidraw file, keeping only the images still on the board', () => {
    const img = { id: 'pic', type: 'image', fileId: 'f1', x: 5, y: 6, width: 100, height: 50, version: 1 }
    const data = JSON.parse(drawingText({ elements: [img], files: { f1: { id: 'f1', mimeType: 'image/png', dataURL: `data:image/png;base64,${PNG}` }, stale: { id: 'stale', mimeType: 'image/png', dataURL: 'data:image/png;base64,AA==' } } }))
    expect(Object.keys(data).sort()).toEqual(['appState', 'elements', 'files', 'source', 'type', 'version'])
    expect(data.type).toBe('excalidraw')
    expect(data.version).toBe(2)
    expect(data.appState).toEqual({ viewBackgroundColor: GROUND })
    expect(Object.keys(data.files)).toEqual(['f1'])
  })
})

describe('telling a saved scene from an unsaved one', () => {
  it('sees a deletion that leaves the sum of versions as it was', () => {
    const a = { id: 'a', type: 'rectangle', version: 2 }
    const b = { id: 'b', type: 'rectangle', version: 1 }
    // b deleted elsewhere, a edited once: the versions sum to three either way.
    const before = sceneSignature([a, b])
    const after = sceneSignature([{ ...a, version: 1, x: 5 }, { ...b, version: 2, isDeleted: true }])
    expect(after).not.toBe(before)
    expect(sceneSignature([a, b])).toBe(before)
  })
  it('sees an image’s data arrive', () => {
    const img = { id: 'i', type: 'image', fileId: 'f', version: 1 }
    expect(sceneSignature([img], {})).not.toBe(sceneSignature([img], { f: { dataURL: 'data:image/png;base64,AA==' } }))
  })
})

describe('a board on disk', () => {
  let dir
  let folder
  const saved = process.env.KOINOGRAPHA_HOME
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'koinographa-board-'))
    process.env.KOINOGRAPHA_HOME = join(dir, 'home')
    folder = join(dir, 'notes')
    await mkdir(folder)
  })
  afterEach(async () => {
    process.env.KOINOGRAPHA_HOME = saved
    await rm(dir, { recursive: true, force: true })
  })

  it('writes the drawing and its side-car beside it, and the derived files only in its own folder', async () => {
    const drawing = join(folder, 'Plan.excalidraw')
    const b = openBoard(drawing)
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'One') })
    expect((await readdir(folder)).sort()).toEqual(['Plan.board.json', 'Plan.excalidraw'])
    expect(JSON.parse(await readFile(drawing, 'utf8')).elements).toHaveLength(2)
    expect(JSON.parse(await readFile(join(folder, 'Plan.board.json'), 'utf8'))).toMatchObject({ type: 'koinographa-board', version: 1, editing: false, questions: [] })
    expect(b.paths.derived.startsWith(join(dir, 'home', 'boards'))).toBe(true)
    expect(await readFile(b.paths.rendition, 'utf8')).toContain('"One"')
    b.close()
  })

  it('opens a drawing with no side-car as a board with an empty one, and writes nothing on opening', async () => {
    const drawing = join(folder, 'Elsewhere.excalidraw')
    await writeFile(drawing, JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements: shape('a', 'rectangle', 'Drawn elsewhere'), appState: {}, files: {} }))
    const b = openBoard(drawing)
    const { scene, state, problem } = await b.load()
    expect(scene.elements).toHaveLength(2)
    expect(state).toEqual(cleanState(null))
    expect(problem).toBeNull()
    expect(await readdir(folder)).toEqual(['Elsewhere.excalidraw'])
    expect(await readFile(b.paths.rendition, 'utf8')).toContain('"Drawn elsewhere"')
    // The first change of state completes the pair.
    await b.setState({ editing: true })
    expect((await readdir(folder)).sort()).toEqual(['Elsewhere.board.json', 'Elsewhere.excalidraw'])
    b.close()
  })

  it('keeps the person’s signals in the side-car and states them at the head of the rendition', async () => {
    const drawing = join(folder, 'Signals.excalidraw')
    const states = []
    const b = openBoard(drawing, { onState: (st) => states.push(st) })
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'One') })
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Editing: no$/m)
    await b.setState({ editing: true })
    expect(await readFile(b.paths.rendition, 'utf8')).toMatch(/^Editing: yes/m)
    await b.setState({ review: true })
    const sidecar = JSON.parse(await readFile(b.paths.sidecar, 'utf8'))
    // Asking for a review ends editing.
    expect(sidecar.editing).toBe(false)
    expect(sidecar.review).toBe(true)
    expect(sidecar.reviewAt).toMatch(/^\d{4}-\d\d-\d\dT/)
    const text = await readFile(b.paths.rendition, 'utf8')
    expect(text).toMatch(/^Editing: no$/m)
    expect(text).toMatch(/^Review: requested at /m)
    expect(states.at(-1).review).toBe(true)
    b.close()
    // A board opened again keeps its state.
    const again = openBoard(drawing)
    expect((await again.load()).state.review).toBe(true)
    again.close()
  })

  it('never overwrites a side-car it cannot read, and says so', async () => {
    const drawing = join(folder, 'Broken.excalidraw')
    await writeFile(drawing, drawingText({ elements: shape('a', 'rectangle', 'One') }))
    await writeFile(join(folder, 'Broken.board.json'), '{ not json')
    const b = openBoard(drawing)
    const { problem, state } = await b.load()
    expect(problem).toMatch(/Broken\.board\.json could not be read/)
    expect(state).toEqual(cleanState(null))
    await b.setState({ review: true })
    await b.save({ elements: shape('a', 'rectangle', 'Two') })
    expect(await readFile(join(folder, 'Broken.board.json'), 'utf8')).toBe('{ not json')
    expect(await readFile(drawing, 'utf8')).toContain('Two')
    b.close()
  })

  it('keeps images: in the drawing, and as files the agent can open, listed in the rendition', async () => {
    const b = openBoard(join(folder, 'Pictures.excalidraw'))
    await b.load()
    const img = { id: 'pic', type: 'image', fileId: 'f1', x: 5, y: 6, width: 100, height: 50, version: 1 }
    await b.save({ elements: [img], files: { f1: { id: 'f1', mimeType: 'image/png', dataURL: `data:image/png;base64,${PNG}` } } })
    const out = join(b.paths.files, 'f1.png')
    expect((await readFile(out)).toString('base64')).toBe(PNG)
    expect(await readFile(b.paths.rendition, 'utf8')).toContain(`- [pic] image at (5, 6) 100×50: ${out}`)
    b.close()
  })

  it('rebuilds the derived files when the board opens', async () => {
    const drawing = join(folder, 'Rebuilt.excalidraw')
    const img = { id: 'pic', type: 'image', fileId: 'f1', x: 0, y: 0, width: 10, height: 10, version: 1 }
    await writeFile(drawing, drawingText({ elements: [img], files: { f1: { id: 'f1', mimeType: 'image/png', dataURL: `data:image/png;base64,${PNG}` } } }))
    const { derived, files } = boardPaths(drawing)
    await mkdir(derived, { recursive: true })
    await writeFile(join(derived, 'left-over.txt'), 'stale')
    const b = openBoard(drawing)
    await b.load()
    expect((await readdir(derived)).sort()).toEqual(['board.md', 'files'])
    expect(await readdir(files)).toEqual(['f1.png'])
    // The picture of a question's area is made by the window, and kept there too.
    const file = await b.picture('q1', new Uint8Array(Buffer.from(PNG, 'base64')))
    expect(file).toBe(join(derived, 'q-q1.png'))
    expect(await b.picture('../escape', new Uint8Array([1]))).toBeNull()
    b.close()
  })

  it('reports a change to the drawing on disk once, and not its own saves', async () => {
    const drawing = join(folder, 'Shared.excalidraw')
    let told = 0
    const b = openBoard(drawing, { onExternal: () => told++ })
    await b.load()
    b.ready()
    await b.save({ elements: shape('a', 'rectangle', 'Mine') })
    await b.check()
    expect(told).toBe(0)
    await writeFile(drawing, drawingText({ elements: [...shape('a', 'rectangle', 'Mine'), ...shape('b', 'ellipse', 'Theirs')] }))
    // check() is what the folder's watcher calls; called here, the test does
    // not depend on when the system delivers the watcher's event.
    await b.check()
    await b.check()
    expect(told).toBe(1)
    b.close()
  })

  it('reloads the drawing from disk, elements and images, for the window to show in place of its own', async () => {
    const drawing = join(folder, 'Reloaded.excalidraw')
    const b = openBoard(drawing)
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'Mine') })
    const img = { id: 'pic', type: 'image', fileId: 'f1', x: 0, y: 0, width: 10, height: 10, version: 1 }
    await writeFile(drawing, drawingText({ elements: [...shape('a', 'rectangle', 'Mine'), img], files: { f1: { id: 'f1', mimeType: 'image/png', dataURL: `data:image/png;base64,${PNG}` } } }))
    const { scene } = await b.reload()
    expect(scene.elements.map((e) => e.id)).toContain('pic')
    expect(Object.keys(scene.files)).toEqual(['f1'])
    expect(await readFile(b.paths.rendition, 'utf8')).toContain(join(b.paths.files, 'f1.png'))
    // Saved again without the image's data in the window's files, the data is kept.
    await b.save({ elements: scene.elements, files: {} })
    expect(Object.keys(JSON.parse(await readFile(drawing, 'utf8')).files)).toEqual(['f1'])
    b.close()
  })

  it('refuses to save over a drawing changed on disk, until the person chooses to', async () => {
    const drawing = join(folder, 'Conflict.excalidraw')
    let told = 0
    const b = openBoard(drawing, { onExternal: () => told++ })
    const { base: none } = await b.load()
    expect(none).toBeNull()
    const first = await b.save({ elements: shape('a', 'rectangle', 'Mine'), base: none })
    expect(first).toMatchObject({ saved: true, base: expect.any(String) })
    const theirs = drawingText({ elements: shape('b', 'ellipse', 'Theirs') })
    await writeFile(drawing, theirs)
    expect(await b.save({ elements: shape('a', 'rectangle', 'Mine, edited'), base: first.base })).toEqual({ conflict: true })
    expect(told).toBe(1)
    expect(await readFile(drawing, 'utf8')).toBe(theirs)
    // Keep mine: saved over the copy on disk.
    expect(await b.save({ elements: shape('a', 'rectangle', 'Mine, edited'), base: first.base }, { force: true })).toMatchObject({ saved: true })
    expect(await readFile(drawing, 'utf8')).toContain('Mine, edited')
    // Reload from disk instead, after another change: the copy on disk is taken, and saving goes on from it.
    await writeFile(drawing, theirs)
    const { base } = await b.reload()
    expect(await b.save({ elements: shape('b', 'ellipse', 'Theirs, edited'), base })).toMatchObject({ saved: true })
    b.close()
  })

  it('refuses a save made from the drawing the window held, while a reload was being read', async () => {
    const drawing = join(folder, 'InFlight.excalidraw')
    const b = openBoard(drawing)
    await b.load()
    const { base: mine } = await b.save({ elements: shape('a', 'rectangle', 'Mine'), base: null })
    const theirs = drawingText({ elements: shape('b', 'ellipse', 'Theirs') })
    await writeFile(drawing, theirs)
    // The main process reads the copy on disk for the window, which has not yet shown it.
    await b.reload()
    // An edit the window saves meanwhile still comes from its own base: refused, and the copy on disk kept.
    expect(await b.save({ elements: shape('a', 'rectangle', 'Mine, edited'), base: mine })).toEqual({ conflict: true })
    expect(await readFile(drawing, 'utf8')).toBe(theirs)
    b.close()
  })

  it('takes up a side-car changed on disk while nothing of the person’s is unsaved', async () => {
    const drawing = join(folder, 'Side.excalidraw')
    const states = []
    const b = openBoard(drawing, { onState: (st) => states.push(st) })
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'One') })
    b.ready()
    await writeFile(b.paths.sidecar, JSON.stringify({ type: 'koinographa-board', version: 1, review: true, notes: [{ id: 'n1', shape: 'a', text: 'From elsewhere' }] }))
    await until(() => states.some((st) => st.notes.length === 1))
    expect((await b.state()).review).toBe(true)
    expect(await readFile(b.paths.rendition, 'utf8')).toContain('From elsewhere')
    b.close()
  })

  it('holds the person’s change when the side-car changed on disk since it was read, until they choose', async () => {
    const drawing = join(folder, 'Held.excalidraw')
    const notices = []
    const b = openBoard(drawing, { onSidecar: (n) => notices.push(n) })
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'One') })
    const theirs = JSON.stringify({ type: 'koinographa-board', version: 1, notes: [{ id: 'n1', shape: 'a', text: 'Theirs' }] })
    await writeFile(b.paths.sidecar, theirs)
    await b.setState({ review: true })
    expect(notices.at(-1)).toEqual({ conflict: true, problem: null })
    expect(await readFile(b.paths.sidecar, 'utf8')).toBe(theirs)
    // Further changes are held too.
    await b.setState({ editing: true })
    expect(await readFile(b.paths.sidecar, 'utf8')).toBe(theirs)
    // Keep mine: written over the copy on disk.
    await b.settleSidecar('keep')
    expect(JSON.parse(await readFile(b.paths.sidecar, 'utf8'))).toMatchObject({ review: true, notes: [] })
    expect(notices.at(-1)).toEqual({ conflict: false, problem: null })
    // Or reload from disk: the copy on disk is taken.
    await writeFile(b.paths.sidecar, theirs)
    await b.setState({ review: false })
    const st = await b.settleSidecar('reload')
    expect(st.notes.map((n) => n.text)).toEqual(['Theirs'])
    expect(await readFile(b.paths.sidecar, 'utf8')).toBe(theirs)
    b.close()
  })

  it('keeps the side-car’s keys it does not know, and never writes over a later version’s', async () => {
    const drawing = join(folder, 'Keys.excalidraw')
    await writeFile(drawing, drawingText({ elements: shape('a', 'rectangle', 'One') }))
    await writeFile(join(folder, 'Keys.board.json'), JSON.stringify({ type: 'koinographa-board', version: 1, threads: [{ id: 't1' }], review: false }))
    const b = openBoard(drawing)
    await b.load()
    await b.setState({ review: true })
    expect(JSON.parse(await readFile(join(folder, 'Keys.board.json'), 'utf8'))).toMatchObject({ threads: [{ id: 't1' }], review: true, type: 'koinographa-board', version: 1 })
    expect(extraKeys({ type: 'x', version: 1, review: true, threads: 1 })).toEqual({ threads: 1 })
    b.close()
    const later = JSON.stringify({ type: 'koinographa-board', version: 2, review: false })
    await writeFile(join(folder, 'Keys.board.json'), later)
    const again = openBoard(drawing)
    expect((await again.load()).problem).toMatch(/later Koinographa/)
    await again.setState({ review: true })
    expect(await readFile(join(folder, 'Keys.board.json'), 'utf8')).toBe(later)
    again.close()
  })

  it('writes back the questions and notes it cannot read, unchanged', async () => {
    const drawing = join(folder, 'Entries.excalidraw')
    await writeFile(drawing, drawingText({ elements: shape('a', 'rectangle', 'One') }))
    const odd = { questions: [{ text: 'No id' }], notes: [{ id: 'n9', on: { panel: 'plan' }, text: 'Pinned elsewhere' }] }
    await writeFile(join(folder, 'Entries.board.json'), JSON.stringify({ type: 'koinographa-board', version: 1, questions: [{ id: 'q1', exchange: 'x1', text: 'Why?' }, ...odd.questions], notes: odd.notes }))
    const b = openBoard(drawing)
    const { state } = await b.load()
    expect(state.questions.map((q) => q.id)).toEqual(['q1'])
    expect(state.notes).toEqual([])
    expect(unreadEntries({ questions: [{ id: 'q1', exchange: 'x1' }, 'x'], notes: 3 })).toEqual({ questions: ['x'], notes: [] })
    await b.setState({ review: true })
    const written = JSON.parse(await readFile(join(folder, 'Entries.board.json'), 'utf8'))
    expect(written.questions).toEqual([expect.objectContaining({ id: 'q1' }), ...odd.questions])
    expect(written.notes).toEqual(odd.notes)
    b.close()
  })

  it('reports a change held back from the side-car until the person settles it', async () => {
    const drawing = join(folder, 'Report.excalidraw')
    const b = openBoard(drawing)
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'One') })
    expect(await b.heldSidecar()).toBe(false)
    await writeFile(b.paths.sidecar, JSON.stringify({ type: 'koinographa-board', version: 1, review: false }))
    await b.setState({ questions: [{ id: 'q1', exchange: 'x1', text: 'Asked while held', status: 'draft' }] })
    expect(await b.heldSidecar()).toBe(true)
    // Discarded: the copy on disk is taken, and nothing is held.
    expect((await b.settleSidecar('reload')).questions).toEqual([])
    expect(await b.heldSidecar()).toBe(false)
    b.close()
  })

  it('holds the state changed while the side-car cannot be read, until the person settles it', async () => {
    const drawing = join(folder, 'Unread.excalidraw')
    await writeFile(drawing, drawingText({ elements: shape('a', 'rectangle', 'One') }))
    await writeFile(join(folder, 'Unread.board.json'), '{ broken')
    const notices = []
    const b = openBoard(drawing, { onSidecar: (n) => notices.push(n) })
    await b.load()
    // Nothing changed yet: nothing held.
    expect(await b.heldSidecar()).toBe(false)
    await b.setState({ review: true })
    expect(await b.heldSidecar()).toBe(true)
    // Keep mine cannot write over a file that cannot be read: still held.
    expect((await b.settleSidecar('keep')).review).toBe(true)
    expect(await b.heldSidecar()).toBe(true)
    expect(await readFile(join(folder, 'Unread.board.json'), 'utf8')).toBe('{ broken')
    // Repaired on disk: not taken up unasked, but held as a change on disk for the person to settle.
    await writeFile(join(folder, 'Unread.board.json'), JSON.stringify({ type: 'koinographa-board', version: 1, editing: true }))
    await b.check()
    expect(notices.at(-1)).toEqual({ conflict: true, problem: null })
    expect((await b.state()).review).toBe(true)
    await b.settleSidecar('keep')
    expect(await b.heldSidecar()).toBe(false)
    expect(JSON.parse(await readFile(join(folder, 'Unread.board.json'), 'utf8'))).toMatchObject({ review: true })
    b.close()
  })

  it('names the questions the copy on disk holds unread, so that their balloons stay', async () => {
    const drawing = join(folder, 'Later.excalidraw')
    const b = openBoard(drawing)
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'One') })
    await b.setState({ questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }] })
    // A later version moves the question to a status this one does not know.
    await writeFile(b.paths.sidecar, JSON.stringify({ type: 'koinographa-board', version: 1, questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'parked' }] }))
    await b.setState({ review: true })
    const settled = await b.settleSidecar('reload')
    expect(settled.questions).toEqual([])
    expect(settled.unread).toEqual(['q1'])
    b.close()
  })

  it('writes the held state over a side-car repaired on disk unseen, when the person keeps it', async () => {
    const drawing = join(folder, 'Repaired.excalidraw')
    await writeFile(drawing, drawingText({ elements: shape('a', 'rectangle', 'One') }))
    await writeFile(join(folder, 'Repaired.board.json'), '{ broken')
    const b = openBoard(drawing)
    await b.load()
    await b.setState({ review: true })
    await writeFile(join(folder, 'Repaired.board.json'), JSON.stringify({ type: 'koinographa-board', version: 1, threads: 'theirs' }))
    // No check: the watcher has not yet reported the repair.
    await b.settleSidecar('keep')
    expect(await b.heldSidecar()).toBe(false)
    expect(JSON.parse(await readFile(join(folder, 'Repaired.board.json'), 'utf8'))).toMatchObject({ review: true, threads: 'theirs' })
    b.close()
  })

  it('becomes held when Keep mine finds the side-car on disk no longer readable', async () => {
    const drawing = join(folder, 'Broke.excalidraw')
    const b = openBoard(drawing)
    await b.load()
    await b.save({ elements: shape('a', 'rectangle', 'One') })
    await writeFile(b.paths.sidecar, JSON.stringify({ type: 'koinographa-board', version: 1 }))
    await b.setState({ review: true })
    await writeFile(b.paths.sidecar, '{ broken')
    await b.settleSidecar('keep')
    expect(await b.heldSidecar()).toBe(true)
    // Discard: the copy on disk stands, and nothing is held.
    await b.settleSidecar('reload')
    expect(await b.heldSidecar()).toBe(false)
    b.close()
  })

  it('keeps the fields and entries it does not know, and reports lists that are not lists', async () => {
    const drawing = join(folder, 'Round.excalidraw')
    await writeFile(drawing, drawingText({ elements: shape('a', 'rectangle', 'One') }))
    const odd = { id: 'q2', exchange: 'x2', text: 'Parked', status: 'parked' }
    const known = { id: 'q1', exchange: 'x1', text: 'Why?', status: 'open', weight: 3, by: { agent: 'a1' } }
    const note = { id: 'n1', shape: 'a', text: 'Assumed', status: 'open', colour: 'red' }
    await writeFile(join(folder, 'Round.board.json'), JSON.stringify({ type: 'koinographa-board', version: 1, questions: [known, odd], notes: [note] }))
    const b = openBoard(drawing)
    const { state } = await b.load()
    // An unknown status makes the entry unreadable: left out, and never rewritten as open.
    expect(state.questions.map((q) => q.id)).toEqual(['q1'])
    expect(state.questions[0]).toMatchObject({ weight: 3, by: { agent: 'a1' } })
    await b.setState({ review: true })
    const written = JSON.parse(await readFile(join(folder, 'Round.board.json'), 'utf8'))
    expect(written.questions).toEqual([expect.objectContaining(known), odd])
    expect(written.notes).toEqual([expect.objectContaining(note)])
    b.close()
    // A "questions" that is not a list is reported, and the side-car never written over.
    const bad = JSON.stringify({ type: 'koinographa-board', version: 1, questions: { q1: 'Why?' } })
    await writeFile(join(folder, 'Round.board.json'), bad)
    const again = openBoard(drawing)
    expect((await again.load()).problem).toMatch(/"questions" is not a list/)
    await again.setState({ review: true })
    expect(await readFile(join(folder, 'Round.board.json'), 'utf8')).toBe(bad)
    again.close()
  })

  it('keeps the newer copy’s unknown keys and unread entries when the person keeps their own', async () => {
    const drawing = join(folder, 'Newer.excalidraw')
    await writeFile(drawing, drawingText({ elements: shape('a', 'rectangle', 'One') }))
    await writeFile(join(folder, 'Newer.board.json'), JSON.stringify({ type: 'koinographa-board', version: 1, threads: 'old', questions: [{ text: 'old, no id' }] }))
    const b = openBoard(drawing)
    await b.load()
    const newer = { type: 'koinographa-board', version: 1, threads: 'new', questions: [{ text: 'new, no id' }] }
    await writeFile(join(folder, 'Newer.board.json'), JSON.stringify(newer))
    await b.setState({ review: true })
    expect(await b.heldSidecar()).toBe(true)
    await b.settleSidecar('keep')
    const written = JSON.parse(await readFile(join(folder, 'Newer.board.json'), 'utf8'))
    expect(written).toMatchObject({ review: true, threads: 'new', questions: [{ text: 'new, no id' }] })
    b.close()
  })

  it('refuses a file that is not an Excalidraw drawing', async () => {
    const drawing = join(folder, 'Text.excalidraw')
    await writeFile(drawing, '{"hello": 1}')
    const b = openBoard(drawing)
    await expect(b.load()).rejects.toThrow(/not an Excalidraw drawing/)
    b.close()
  })
})
