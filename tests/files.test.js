// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pairOf, drawingFor, isStraySidecar, movePair, occupant, derivedDir, nextDraft, listDrafts, isDraft, cleanName, readSidecar, removePair, draftsDir } from '../src/main/files.js'
import { openBoard, drawingText, cleanState } from '../src/main/board.js'
import { loadSettings, noteRecent } from '../src/main/settings.js'

const rect = (id, text) => [
  { id, type: 'rectangle', x: 0, y: 0, width: 100, height: 50, version: 1, boundElements: [{ id: `${id}-t`, type: 'text' }] },
  { id: `${id}-t`, type: 'text', text, originalText: text, containerId: id, x: 0, y: 0, width: 1, height: 1, version: 1 },
]
const ls = async (d) => (await readdir(d)).sort()

let dir
let folder
const saved = process.env.KOINOGRAPHA_HOME
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'koinographa-files-'))
  process.env.KOINOGRAPHA_HOME = join(dir, 'home')
  folder = join(dir, 'notes')
  await mkdir(folder)
})
afterEach(async () => {
  process.env.KOINOGRAPHA_HOME = saved
  await rm(dir, { recursive: true, force: true })
})

// A board in `folder`, saved once, with a question in its side-car.
async function makeBoard(name, where = folder) {
  const b = openBoard(join(where, `${name}.excalidraw`))
  await b.load()
  await b.save({ elements: rect('a', name) })
  await b.setState({ questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }] })
  return b
}

describe('a board’s two files', () => {
  it('are the drawing and the side-car beside it', () => {
    const p = pairOf(join(folder, 'Plan.excalidraw'))
    expect(p).toEqual({ drawing: join(folder, 'Plan.excalidraw'), sidecar: join(folder, 'Plan.board.json'), name: 'Plan', dir: folder })
    expect(() => pairOf(join(folder, 'Plan.board.json'))).toThrow(/not a board's drawing/)
  })

  it('open from the drawing, or from the side-car when its drawing is beside it', async () => {
    const b = await makeBoard('Plan')
    b.close()
    expect(await drawingFor(join(folder, 'Plan.excalidraw'))).toBe(join(folder, 'Plan.excalidraw'))
    expect(await drawingFor(join(folder, 'Plan.board.json'))).toBe(join(folder, 'Plan.excalidraw'))
    expect(await drawingFor(join(folder, 'notes.md'))).toBeNull()
  })

  it('a stray side-car, with no drawing beside it, is ignored and never an error', async () => {
    await writeFile(join(folder, 'Left.board.json'), JSON.stringify({ questions: [{ id: 'q9', exchange: 'x9', text: 'Old' }] }))
    expect(await drawingFor(join(folder, 'Left.board.json'))).toBeNull()
    expect(await isStraySidecar(join(folder, 'Left.excalidraw'))).toBe(true)
    expect(await occupant(join(folder, 'Left.excalidraw'))).toBe('stray')
    // A new board of that name does not take up the stray side-car's questions
    // unless it is written over by the person's leave.
    const b = await makeBoard('Fresh')
    await expect(b.moveTo(join(folder, 'Left.excalidraw'))).rejects.toMatchObject({ code: 'STRAY' })
    expect(await ls(folder)).toEqual(['Fresh.board.json', 'Fresh.excalidraw', 'Left.board.json'])
    await b.moveTo(join(folder, 'Left.excalidraw'), { replaceStray: true })
    expect(JSON.parse(await readFile(join(folder, 'Left.board.json'), 'utf8')).questions.map((q) => q.id)).toEqual(['q1'])
    b.close()
  })

  it('a missing side-car is an empty one, and an unreadable one is reported', async () => {
    expect(await readSidecar(join(folder, 'None.board.json'))).toEqual({ raw: null, problem: null, present: false })
    await writeFile(join(folder, 'Bad.board.json'), '[1, 2]')
    expect((await readSidecar(join(folder, 'Bad.board.json'))).problem).toMatch(/not a JSON object/)
  })
})

describe('save as', () => {
  it('writes the board as a new pair, which it then is, and leaves the earlier pair as it was', async () => {
    const b = await makeBoard('Plan')
    const other = join(dir, 'elsewhere')
    await b.saveAs(join(other, 'Plan v2.excalidraw'))
    expect(await ls(other)).toEqual(['Plan v2.board.json', 'Plan v2.excalidraw'])
    expect(JSON.parse(await readFile(join(other, 'Plan v2.board.json'), 'utf8')).questions[0].id).toBe('q1')
    // Later edits go to the new pair only.
    await b.save({ elements: rect('a', 'Changed') })
    expect(await readFile(join(other, 'Plan v2.excalidraw'), 'utf8')).toContain('Changed')
    expect(await readFile(join(folder, 'Plan.excalidraw'), 'utf8')).not.toContain('Changed')
    expect(await ls(folder)).toEqual(['Plan.board.json', 'Plan.excalidraw'])
    expect(b.paths.drawing).toBe(join(other, 'Plan v2.excalidraw'))
    b.close()
  })

  it('saves a new board from Koinographa’s drafts to the person’s folder', async () => {
    const draft = await nextDraft()
    expect(isDraft(draft)).toBe(true)
    expect(draft).toBe(join(draftsDir(), 'Untitled.excalidraw'))
    const b = openBoard(draft)
    await b.load()
    await b.save({ elements: rect('a', 'Sketch') })
    expect(await listDrafts()).toEqual([draft])
    expect(await nextDraft()).toBe(join(draftsDir(), 'Untitled 2.excalidraw'))
    await b.saveAs(join(folder, 'Sketch.excalidraw'))
    await removePair(draft)
    expect(await listDrafts()).toEqual([])
    expect(await ls(folder)).toEqual(['Sketch.board.json', 'Sketch.excalidraw'])
    b.close()
  })

  it('writes an empty board that was never saved', async () => {
    const b = openBoard(await nextDraft())
    await b.load()
    await b.saveAs(join(folder, 'Empty.excalidraw'))
    expect(JSON.parse(await readFile(join(folder, 'Empty.excalidraw'), 'utf8'))).toMatchObject({ type: 'excalidraw', elements: [] })
    expect(cleanState(JSON.parse(await readFile(join(folder, 'Empty.board.json'), 'utf8')))).toEqual(cleanState(null))
    b.close()
  })
})

describe('rename and move', () => {
  it('rename moves both files', async () => {
    const b = await makeBoard('Plan')
    await b.moveTo(join(folder, 'Roadmap.excalidraw'))
    expect(await ls(folder)).toEqual(['Roadmap.board.json', 'Roadmap.excalidraw'])
    expect(JSON.parse(await readFile(join(folder, 'Roadmap.board.json'), 'utf8')).questions[0].id).toBe('q1')
    // The board's edits follow it.
    await b.save({ elements: rect('a', 'After') })
    expect(await ls(folder)).toEqual(['Roadmap.board.json', 'Roadmap.excalidraw'])
    b.close()
  })

  it('move takes both files to another folder, and its derived files with it', async () => {
    const b = await makeBoard('Plan')
    const before = b.paths.derived
    const other = join(dir, 'archive', '2026')
    await b.moveTo(join(other, 'Plan.excalidraw'))
    expect(await readdir(folder)).toEqual([])
    expect(await ls(other)).toEqual(['Plan.board.json', 'Plan.excalidraw'])
    expect(b.paths.derived).not.toBe(before)
    expect(await readdir(join(dir, 'home', 'boards'))).toEqual([b.paths.derived.split('/').pop()])
    expect(await readFile(b.paths.rendition, 'utf8')).toContain('# Board: Plan')
    b.close()
  })

  it('refuses to move onto another board, and leaves both whole', async () => {
    const one = await makeBoard('One')
    const two = await makeBoard('Two')
    await expect(movePair(one.paths.drawing, two.paths.drawing)).rejects.toMatchObject({ code: 'EXISTS' })
    expect(await ls(folder)).toEqual(['One.board.json', 'One.excalidraw', 'Two.board.json', 'Two.excalidraw'])
    one.close()
    two.close()
  })

  it('gives a board with no side-car an empty one where it goes, so that it takes up no other', async () => {
    await writeFile(join(folder, 'Bare.excalidraw'), drawingText({ elements: rect('a', 'Bare') }))
    await writeFile(join(folder, 'Target.board.json'), JSON.stringify({ questions: [{ id: 'q9', exchange: 'x9', text: 'Not yours' }] }))
    await movePair(join(folder, 'Bare.excalidraw'), join(folder, 'Target.excalidraw'), { replaceStray: true })
    expect(await ls(folder)).toEqual(['Target.board.json', 'Target.excalidraw'])
    expect(cleanState(JSON.parse(await readFile(join(folder, 'Target.board.json'), 'utf8')))).toEqual(cleanState(null))
  })

  it('moves a new board that was never written by writing it there', async () => {
    const b = openBoard(await nextDraft())
    await b.load()
    await b.moveTo(join(folder, 'Named.excalidraw'))
    expect(await ls(folder)).toEqual(['Named.board.json', 'Named.excalidraw'])
    b.close()
  })
})

describe('names and Koinographa’s folder', () => {
  it('takes a board’s name as typed, without its extension, and refuses a path', () => {
    expect(cleanName('  Plan  ')).toBe('Plan')
    expect(cleanName('Plan.excalidraw')).toBe('Plan')
    for (const bad of ['', '   ', '.hidden', 'a/b', 'a\\b', 'a:b', null]) expect(cleanName(bad)).toBeNull()
  })

  it('names a board’s derived folder by its path, the same through a link to its folder', async () => {
    const a = derivedDir(join(folder, 'Plan.excalidraw'))
    expect(a.startsWith(join(dir, 'home', 'boards', 'Plan-'))).toBe(true)
    expect(derivedDir(join(dir, 'other', 'Plan.excalidraw'))).not.toBe(a)
    await symlink(folder, join(dir, 'link'))
    expect(derivedDir(join(dir, 'link', 'Plan.excalidraw'))).toBe(a)
  })

  it('keeps the boards opened most recently in its settings, not in a board', async () => {
    await noteRecent(join(folder, 'One.excalidraw'))
    await noteRecent(join(folder, 'Two.excalidraw'))
    await noteRecent(join(folder, 'One.excalidraw'))
    expect((await loadSettings()).recent).toEqual([join(folder, 'One.excalidraw'), join(folder, 'Two.excalidraw')])
    await noteRecent(join(folder, 'Two.excalidraw'), { remove: true })
    expect((await loadSettings()).recent).toEqual([join(folder, 'One.excalidraw')])
    expect(await readdir(folder)).toEqual([])
  })
})
