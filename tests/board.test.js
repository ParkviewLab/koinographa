// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rendition, mergeElements, openBoard, cleanState, noteTarget, drawingText, boardPaths, GROUND } from '../src/main/board.js'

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
    expect(s.notes).toEqual([{ id: 'n1', shape: 'a', text: 'Assumed: by date', at: null, status: 'corrected', reply: 'by name', answeredAt: 'T' }])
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

  it('passes on an edit made to the drawing outside the app, but not its own saves', async () => {
    const drawing = join(folder, 'Shared.excalidraw')
    const got = []
    const b = openBoard(drawing, { onExternal: (els) => got.push(els) })
    await b.load()
    b.ready()
    await b.save({ elements: shape('a', 'rectangle', 'Mine') })
    await new Promise((r) => setTimeout(r, 400))
    expect(got).toEqual([])
    await writeFile(drawing, drawingText({ elements: [...shape('a', 'rectangle', 'Mine'), ...shape('b', 'ellipse', 'Theirs')] }))
    await until(() => got.length > 0)
    expect(got.at(-1).map((e) => e.id)).toContain('b')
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
