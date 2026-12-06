// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir, symlink, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pairOf, drawingFor, isStraySidecar, movePair, moveFile, occupant, derivedDir, nextDraft, listDrafts, isDraft, cleanName, readSidecar, removePair, draftsDir, saveAsTarget, writeAtomic, removeLeftovers, sidecarText, exists } from '../src/main/files.js'
import { rename as realRename, copyFile as realCopy, unlink as realUnlink } from 'node:fs/promises'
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
    expect(await readSidecar(join(folder, 'None.board.json'))).toEqual({ raw: null, problem: null, present: false, text: null })
    await writeFile(join(folder, 'Bad.board.json'), '[1, 2]')
    expect((await readSidecar(join(folder, 'Bad.board.json'))).problem).toMatch(/not a JSON object/)
  })

  it('a side-car of a later version, or of another type, is reported and never taken', async () => {
    await writeFile(join(folder, 'Later.board.json'), JSON.stringify({ type: 'koinographa-board', version: 2, questions: [] }))
    expect((await readSidecar(join(folder, 'Later.board.json'))).problem).toMatch(/version 2, written by a later Koinographa/)
    await writeFile(join(folder, 'Other.board.json'), JSON.stringify({ type: 'something-else', version: 1 }))
    expect((await readSidecar(join(folder, 'Other.board.json'))).problem).toMatch(/its type is "something-else"/)
    // One written by hand, with neither, is taken.
    await writeFile(join(folder, 'Hand.board.json'), JSON.stringify({ questions: [] }))
    expect((await readSidecar(join(folder, 'Hand.board.json'))).problem).toBeNull()
  })

  it('are written through a hidden temporary file, and one left behind is removed when the board opens', async () => {
    await writeAtomic(join(folder, 'Plan.excalidraw'), '{}')
    expect(await ls(folder)).toEqual(['Plan.excalidraw'])
    const dead = 2147483646
    // Left by this process, by a process that has ended, and long ago by one still running: removed.
    await writeFile(join(folder, `.Plan.excalidraw.${process.pid}.tmp`), 'half')
    await writeFile(join(folder, `.Plan.board.json.${dead}.tmp`), 'half')
    await writeFile(join(folder, `.Plan.board.json.${process.ppid}.tmp`), 'old')
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000)
    await utimes(join(folder, `.Plan.board.json.${process.ppid}.tmp`), hourAgo, hourAgo)
    // Being written now by another process that is running (the board tools' server, in phase 3): kept.
    await writeFile(join(folder, `.Plan.excalidraw.${process.ppid}.tmp`), 'in the making')
    await writeFile(join(folder, '.Other.excalidraw.1.tmp'), 'not this board’s')
    await removeLeftovers(join(folder, 'Plan.excalidraw'))
    expect(await ls(folder)).toEqual(['.Other.excalidraw.1.tmp', `.Plan.excalidraw.${process.ppid}.tmp`, 'Plan.excalidraw'].sort())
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

describe('save as, by name', () => {
  it('adds the drawing’s extension, and says so, since the dialog asked only under the name chosen', () => {
    expect(saveAsTarget(join(folder, 'Plan'))).toEqual({ target: join(folder, 'Plan.excalidraw'), appended: true })
    expect(saveAsTarget(join(folder, 'Plan.excalidraw'))).toEqual({ target: join(folder, 'Plan.excalidraw'), appended: false })
  })

  it('carries a draft’s side-car that cannot be read, never replacing it', async () => {
    const draft = await nextDraft()
    await mkdir(draftsDir(), { recursive: true })
    await writeFile(draft, drawingText({ elements: rect('a', 'Draft') }))
    await writeFile(pairOf(draft).sidecar, '{ broken')
    const b = openBoard(draft)
    expect((await b.load()).problem).toMatch(/could not be read/)
    await b.saveAs(join(folder, 'Kept.excalidraw'))
    expect(await readFile(join(folder, 'Kept.board.json'), 'utf8')).toBe('{ broken')
    // The draft's own is untouched until the draft is removed, and is still not written over.
    expect(await readFile(pairOf(draft).sidecar, 'utf8')).toBe('{ broken')
    await b.setState({ review: true })
    expect(await readFile(join(folder, 'Kept.board.json'), 'utf8')).toBe('{ broken')
    b.close()
  })

  it('gives the window the base of a new board’s first drawing, so that its first edit saves', async () => {
    const draft = await nextDraft()
    const b = openBoard(draft)
    expect((await b.load()).base).toBeNull()
    const { base } = await b.saveAs(join(folder, 'First.excalidraw'))
    expect(base).toEqual(expect.any(String))
    expect(await b.save({ elements: rect('a', 'Drawn'), base })).toMatchObject({ saved: true })
    expect(await readFile(join(folder, 'First.excalidraw'), 'utf8')).toContain('Drawn')
    b.close()
  })

  it('takes a save sent from no drawing at all while a new draft is being saved elsewhere', async () => {
    const b = openBoard(await nextDraft())
    await b.load()
    await b.saveAs(join(folder, 'Racing.excalidraw'))
    // The window's save went out before it heard of the new place: its base is still no drawing.
    expect(await b.save({ elements: rect('a', 'Drawn'), base: null })).toMatchObject({ saved: true })
    // Once that drawing is changed on disk, a save from no drawing is refused.
    const c = openBoard(await nextDraft())
    await c.load()
    await c.saveAs(join(folder, 'Changed.excalidraw'))
    await writeFile(join(folder, 'Changed.excalidraw'), drawingText({ elements: rect('b', 'Theirs') }))
    expect(await c.save({ elements: rect('a', 'Mine'), base: null })).toEqual({ conflict: true })
    b.close()
    c.close()
  })

  it('never writes a board over its own files reached by another path', async () => {
    const b = await makeBoard('Own')
    const before = await readFile(join(folder, 'Own.excalidraw'), 'utf8')
    await symlink(folder, join(dir, 'link'))
    await expect(b.saveAs(join(dir, 'link', 'Own.excalidraw'))).rejects.toThrow(/own file/)
    expect(await readFile(join(folder, 'Own.excalidraw'), 'utf8')).toBe(before)
    expect(await exists(join(folder, 'Own.board.json'))).toBe(true)
    b.close()
  })

  it('puts back a board it was replacing when the side-car cannot be written', async () => {
    const old = await makeBoard('Old')
    old.close()
    const oldDrawing = await readFile(join(folder, 'Old.excalidraw'), 'utf8')
    const oldSidecar = await readFile(join(folder, 'Old.board.json'), 'utf8')
    // A board whose side-car cannot be read (a folder in its place) is carried as it is; reading it fails.
    const draft = join(dir, 'other', 'New.excalidraw')
    await mkdir(join(dir, 'other', 'New.board.json'), { recursive: true })
    await writeFile(draft, drawingText({ elements: rect('a', 'New') }))
    const b = openBoard(draft)
    expect((await b.load()).problem).toMatch(/could not be read/)
    await expect(b.saveAs(join(folder, 'Old.excalidraw'))).rejects.toThrow()
    expect(await readFile(join(folder, 'Old.excalidraw'), 'utf8')).toBe(oldDrawing)
    expect(await readFile(join(folder, 'Old.board.json'), 'utf8')).toBe(oldSidecar)
    b.close()
  })

  it('leaves no drawing alone when Save As cannot write the side-car', async () => {
    const drawing = join(folder, 'Whole.excalidraw')
    await writeFile(drawing, drawingText({ elements: rect('a', 'Whole') }))
    const b = openBoard(drawing)
    await b.load()
    // A folder where the side-car would go makes its write fail.
    await mkdir(join(folder, 'Half.board.json'))
    await expect(b.saveAs(join(folder, 'Half.excalidraw'))).rejects.toThrow()
    expect(await exists(join(folder, 'Half.excalidraw'))).toBe(false)
    expect(b.paths.drawing).toBe(drawing)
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
    expect(await readFile(join(folder, 'Target.board.json'), 'utf8')).toBe(sidecarText())
  })

  it('puts the drawing back when its side-car cannot follow', async () => {
    const b = await makeBoard('Plan')
    b.close()
    const fs = { rename: (from, to) => (from.endsWith('.board.json') ? Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' })) : realRename(from, to)), copyFile: realCopy, unlink: realUnlink }
    await expect(movePair(join(folder, 'Plan.excalidraw'), join(folder, 'Moved.excalidraw'), { fs })).rejects.toThrow('busy')
    expect(await ls(folder)).toEqual(['Plan.board.json', 'Plan.excalidraw'])
  })

  it('reports where each file is when the drawing cannot be put back', async () => {
    const b = await makeBoard('Plan')
    b.close()
    let moves = 0
    const fs = { rename: (from, to) => (++moves === 1 ? realRename(from, to) : Promise.reject(Object.assign(new Error('denied'), { code: 'EACCES' }))), copyFile: realCopy, unlink: realUnlink }
    const err = await movePair(join(folder, 'Plan.excalidraw'), join(folder, 'Moved.excalidraw'), { fs }).catch((e) => e)
    expect(err.code).toBe('SPLIT')
    expect(err.message).toContain(join(folder, 'Moved.excalidraw'))
    expect(err.message).toContain(join(folder, 'Plan.board.json'))
  })

  it('moves to another volume by copying, and leaves no partial copy when that fails', async () => {
    const b = await makeBoard('Plan')
    b.close()
    const exdev = () => Promise.reject(Object.assign(new Error('cross-device'), { code: 'EXDEV' }))
    const other = join(dir, 'volume')
    await movePair(join(folder, 'Plan.excalidraw'), join(other, 'Plan.excalidraw'), { fs: { rename: exdev, copyFile: realCopy, unlink: realUnlink } })
    expect(await readdir(folder)).toEqual([])
    expect(await ls(other)).toEqual(['Plan.board.json', 'Plan.excalidraw'])
    // The original cannot be removed after the copy: the copy goes, the original stays.
    const stuck = { rename: exdev, copyFile: realCopy, unlink: (p) => (p.startsWith(other) ? Promise.reject(new Error('read-only')) : realUnlink(p)) }
    await expect(moveFile(join(other, 'Plan.excalidraw'), join(folder, 'Plan.excalidraw'), stuck)).rejects.toThrow('read-only')
    expect(await readdir(folder)).toEqual([])
    expect(await ls(other)).toEqual(['Plan.board.json', 'Plan.excalidraw'])
  })

  it('reports a move that succeeded but whose derived files could not be made', async () => {
    const b = await makeBoard('Plan')
    // Koinographa's folder cannot be written: a file stands where it should be.
    process.env.KOINOGRAPHA_HOME = join(dir, 'not-a-folder')
    await writeFile(join(dir, 'not-a-folder'), '')
    const r = await b.moveTo(join(folder, 'Moved.excalidraw'))
    expect(r.warning).toMatch(/in its new place, but its derived files could not be made/)
    expect(await ls(folder)).toEqual(['Moved.board.json', 'Moved.excalidraw'])
    b.close()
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
