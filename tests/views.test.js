// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Each board's view, kept per machine in `views.json` in Koinographa's own
// folder: its form, its key, its carrying with a board that moves, its pruning
// and the holding and writing of the views of several boards at once.
// KOINOGRAPHA_HOME is a temporary folder.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, symlink, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pairOf, boardKey, derivedDir, sidecarText } from '../src/main/files.js'
import { drawingText } from '../src/main/board.js'
import { getView, saveViews, moveView, pruneViews, viewsFile, cleanView } from '../src/main/views.js'
import { createViewKeeper } from '../src/main/viewkeeper.js'
import { createSlot } from '../src/main/slot.js'

let dir
let folder
const saved = process.env.KOINOGRAPHA_HOME
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'koinographa-views-'))
  process.env.KOINOGRAPHA_HOME = join(dir, 'home')
  await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
  folder = join(dir, 'notes')
  await mkdir(folder)
})
afterEach(async () => {
  process.env.KOINOGRAPHA_HOME = saved
  await rm(dir, { recursive: true, force: true })
})

const board = async (name, where = folder) => {
  const { drawing, sidecar } = pairOf(join(where, `${name}.excalidraw`))
  await mkdir(where, { recursive: true })
  await writeFile(drawing, drawingText({ elements: [] }))
  await writeFile(sidecar, sidecarText())
  return drawing
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const v = (n) => ({ zoom: 1 + n / 10, x: n * 100, y: 5 - n * 10 })

describe('the views file', () => {
  it('is views.json in Koinographa’s folder, apart from the board’s own files', async () => {
    const a = await board('A')
    expect(await getView(a)).toBeNull()
    await saveViews([[a, v(1)]])
    expect(viewsFile()).toBe(join(process.env.KOINOGRAPHA_HOME, 'views.json'))
    expect(await getView(a)).toEqual(v(1))
    const written = JSON.parse(await readFile(viewsFile(), 'utf8'))
    expect(written.views[boardKey(a)]).toEqual(v(1))
    // Nothing is written beside the board.
    expect((await readdir(folder)).sort()).toEqual(['A.board.json', 'A.excalidraw'])
    expect(JSON.parse(await readFile(pairOf(a).sidecar, 'utf8'))).not.toHaveProperty('view')
    expect(await readFile(a, 'utf8')).not.toContain('"zoom":1.1')
  })

  it('keys a board by its drawing’s path with its folder’s links resolved, as its derived folder is', async () => {
    const a = await board('A')
    const link = join(dir, 'link')
    await symlink(folder, link)
    const viaLink = join(link, 'A.excalidraw')
    expect(boardKey(viaLink)).toBe(boardKey(a))
    expect(derivedDir(viaLink)).toBe(derivedDir(a))
    await saveViews([[a, v(2)]])
    expect(await getView(viaLink)).toEqual(v(2))
  })

  it('takes only views that are numbers with a zoom above nothing, and reads a damaged file as empty', async () => {
    expect(cleanView({ zoom: 1, x: 0, y: 0 })).toEqual({ zoom: 1, x: 0, y: 0 })
    for (const bad of [null, [], { zoom: 0, x: 0, y: 0 }, { zoom: 1, x: Infinity, y: 0 }, { zoom: '1', x: 0, y: 0 }, { zoom: 1, x: 0 }]) expect(cleanView(bad)).toBeNull()
    const a = await board('A')
    await writeFile(viewsFile(), '{ not json')
    expect(await getView(a)).toBeNull()
    await saveViews([[a, v(3)]])
    expect(await getView(a)).toEqual(v(3))
    await saveViews([[a, { zoom: -1, x: 0, y: 0 }]])
    expect(await getView(a)).toEqual(v(3))
  })

  it('loses no entry when many boards save at once', async () => {
    const boards = []
    for (let i = 0; i < 24; i++) boards.push(await board(`B${i}`))
    await Promise.all(boards.map((b, i) => saveViews([[b, v(i)]])))
    for (const [i, b] of boards.entries()) expect(await getView(b)).toEqual(v(i))
    // Also several writes for the same board and others in between: the last of each stands.
    await Promise.all([...boards.map((b, i) => saveViews([[b, v(i + 100)]])), ...boards.map((b, i) => saveViews([[b, v(i + 200)]]))])
    for (const [i, b] of boards.entries()) expect([v(i + 100), v(i + 200)]).toContainEqual(await getView(b))
  })
})

describe('a view moves with its board', () => {
  it('goes to the new place on Rename, Move To and Save As of a draft, and stays with a board that is copied', async () => {
    const a = await board('A')
    const b = join(folder, 'B.excalidraw')
    await saveViews([[a, v(1)]])
    await moveView(a, b)
    expect(await getView(a)).toBeNull()
    expect(await getView(b)).toEqual(v(1))
    // A view newer than the file's goes instead.
    const elsewhere = join(dir, 'elsewhere', 'B.excalidraw')
    await moveView(b, elsewhere, { latest: v(7) })
    expect(await getView(b)).toBeNull()
    expect(await getView(elsewhere)).toEqual(v(7))
    // Save As of a board that stays: the other is given a copy.
    const copy = join(folder, 'Copy.excalidraw')
    await moveView(elsewhere, copy, { keep: true })
    expect(await getView(elsewhere)).toEqual(v(7))
    expect(await getView(copy)).toEqual(v(7))
    // A board with no view: nothing is made up, and the target keeps nothing stale.
    await moveView(join(folder, 'None.excalidraw'), copy)
    expect(await getView(copy)).toBeNull()
  })
})

describe('views of drawings that are gone', () => {
  it('are pruned, and those of boards merely not open are not', async () => {
    const [a, b, c] = [await board('A'), await board('B'), await board('C')]
    await saveViews([[a, v(1)], [b, v(2)], [c, v(3)], [join(folder, 'Never.excalidraw'), v(4)]])
    await rm(b)
    await rm(pairOf(b).sidecar)
    await pruneViews()
    expect(await getView(a)).toEqual(v(1))
    expect(await getView(b)).toBeNull()
    expect(await getView(c)).toEqual(v(3))
    expect(await getView(join(folder, 'Never.excalidraw'))).toBeNull()
    // Nothing to prune writes nothing.
    await pruneViews()
    expect(await getView(a)).toEqual(v(1))
  })
})

describe('the views held for the open boards', () => {
  const rig = (drawings, delay = 25) => {
    const saves = []
    const keeper = createViewKeeper({ drawingOf: (id) => drawings[id], save: async (e) => void saves.push(e), delay })
    return { keeper, saves }
  }

  it('are written a delay after the last report, once, with the last view', async () => {
    const { keeper, saves } = rig({ 1: '/b/A.excalidraw' })
    keeper.report(1, v(1))
    await wait(10)
    keeper.report(1, v(2))
    await wait(15)
    keeper.report(1, v(3))
    await wait(15)
    expect(saves).toEqual([])
    await wait(40)
    expect(saves).toEqual([[['/b/A.excalidraw', v(3)]]])
    // Nothing more is written for a view that has been.
    await keeper.flush([1])
    expect(saves).toHaveLength(1)
  })

  it('are written at once on flush, whilst the delay is still running, and not written twice', async () => {
    const { keeper, saves } = rig({ 1: '/b/A.excalidraw', 2: '/b/B.excalidraw', 3: '/b/C.excalidraw' }, 10000)
    keeper.report(1, v(1))
    keeper.report(2, v(2))
    keeper.report(3, v(3))
    await keeper.flush([1, 2])
    expect(saves).toEqual([[['/b/A.excalidraw', v(1)], ['/b/B.excalidraw', v(2)]]])
    await keeper.flush([1, 2, 3])
    expect(saves).toHaveLength(2)
    expect(saves[1]).toEqual([['/b/C.excalidraw', v(3)]])
    keeper.forget(1)
    keeper.forget(2)
    keeper.forget(3)
  })

  it('follow the board: written for the drawing it has at the moment of writing, and waited on while it is being renamed', async () => {
    const drawings = { 1: '/b/A.excalidraw' }
    const { keeper, saves } = rig(drawings)
    keeper.report(1, v(1))
    drawings[1] = '/b/Renamed.excalidraw'
    await wait(60)
    expect(saves).toEqual([[['/b/Renamed.excalidraw', v(1)]]])
    keeper.report(1, v(2))
    drawings[1] = null
    await wait(80)
    expect(saves).toHaveLength(1)
    drawings[1] = '/b/Moved.excalidraw'
    await wait(60)
    expect(saves[1]).toEqual([['/b/Moved.excalidraw', v(2)]])
    // A view carried to a new place by the move is not written again at the old one.
    keeper.report(1, v(3))
    expect(keeper.latest(1)).toEqual(v(3))
    keeper.carried(1, keeper.latest(1))
    await wait(60)
    expect(saves).toHaveLength(2)
    // A tab that is gone is forgotten.
    keeper.report(1, v(4))
    drawings[1] = undefined
    await wait(60)
    expect(saves).toHaveLength(2)
    expect(keeper.latest(1)).toBeNull()
  })

  it('wait, on flush, for a write already under way', async () => {
    const order = []
    let release
    const gate = new Promise((r) => (release = r))
    const keeper = createViewKeeper({
      drawingOf: () => '/b/A.excalidraw',
      save: async () => {
        order.push('start')
        await gate
        order.push('end')
      },
      delay: 5,
    })
    keeper.report(1, v(1))
    await wait(30)
    expect(order).toEqual(['start'])
    const flushed = keeper.flush([1]).then(() => order.push('flushed'))
    await wait(20)
    expect(order).toEqual(['start'])
    release()
    await flushed
    expect(order).toEqual(['start', 'end', 'flushed'])
    keeper.forget(1)
  })

  it('keep a view reported while it was being carried to another drawing', async () => {
    const saves = []
    const keeper = createViewKeeper({ drawingOf: () => '/b/B.excalidraw', save: async (e) => void saves.push(e), delay: 10000 })
    keeper.report(1, v(1))
    const carried = keeper.latest(1)
    keeper.report(1, v(2))
    keeper.carried(1, carried)
    await keeper.flush([1])
    expect(saves).toEqual([[['/b/B.excalidraw', v(2)]]])
    // The view carried and unchanged is not written again.
    const now = keeper.latest(1)
    keeper.carried(1, now)
    await keeper.flush([1])
    expect(saves).toHaveLength(1)
    keeper.forget(1)
  })

  it('are tried again when a write fails, and ignore a view that is not one', async () => {
    let fail = true
    const saves = []
    const keeper = createViewKeeper({
      drawingOf: () => '/b/A.excalidraw',
      save: async (e) => {
        if (fail) throw new Error('disk')
        saves.push(e)
      },
      delay: 15,
    })
    keeper.report(1, { zoom: 'x' })
    expect(keeper.latest(1)).toBeNull()
    keeper.report(1, v(1))
    await wait(40)
    expect(saves).toEqual([])
    fail = false
    await wait(50)
    expect(saves).toEqual([[['/b/A.excalidraw', v(1)]]])
    keeper.forget(1)
  })

  it('reach the file for many boards reporting together, with none lost', async () => {
    const drawings = {}
    for (let i = 0; i < 12; i++) drawings[i] = await board(`T${i}`)
    const keeper = createViewKeeper({ drawingOf: (id) => drawings[id], save: saveViews, delay: 15 })
    for (let i = 0; i < 12; i++) keeper.report(i, v(i))
    // Each takes its turn at the lock; all are in within a moment.
    const all = async () => (await Promise.all(Object.values(drawings).map(getView))).every(Boolean)
    for (let t = 0; t < 100 && !(await all()); t++) await wait(50)
    for (let i = 0; i < 12; i++) expect(await getView(drawings[i])).toEqual(v(i))
    for (let i = 0; i < 12; i++) keeper.forget(i)
  })
})

describe('a board opened', () => {
  it('is given the view saved for it, or none, and its files are not changed by opening', async () => {
    const a = await board('A')
    const before = [await readFile(a, 'utf8'), await readFile(pairOf(a).sidecar, 'utf8')]
    const none = createSlot(a, { send: () => {} })
    expect((await none.open()).view).toBeNull()
    none.close()
    await saveViews([[a, v(5)]])
    const slot = createSlot(a, { send: () => {} })
    const info = await slot.open()
    expect(info.error).toBeUndefined()
    expect(info.view).toEqual(v(5))
    slot.close()
    expect([await readFile(a, 'utf8'), await readFile(pairOf(a).sidecar, 'utf8')]).toEqual(before)
  })
})
