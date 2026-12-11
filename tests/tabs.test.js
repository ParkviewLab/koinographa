// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Tabs without a window: the registry of windows and tabs, the one-name rule,
// what an agent's ask opens in front or behind, the record the board tools
// read with several boards open, the tools' answers for open, behind and
// closed boards, requests carried out for a board not in front, and what is
// opened at start. KOINOGRAPHA_HOME is a temporary folder.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pairOf, exists, sameFile, sidecarText, draftsDir } from '../src/main/files.js'
import { drawingText } from '../src/main/board.js'
import { addFolder, newDraftPath, attach, removeFolder } from '../src/main/attachments.js'
import { loadSettings, updateSettings, noteRecent } from '../src/main/settings.js'
import { writeAppMarker, clearAppMarker, appState, takeShowAsks, askToShow, pendingRequests, finishRequest, writeRequest, waitOutcome } from '../src/main/requests.js'
import { createRegistry, openCheck, openIfFree, openPlanned, settleEvery, createRecorder, clashMessage, renameRefusal, takeAsks, startPlan, saveOpenRecord, readOpenRecord, cleanOpenRecord, snapshotOf } from '../src/main/tabs.js'
import { createSlot } from '../src/main/slot.js'
import { createTools } from '../src/main/mcp/tools.js'

let dir
let folder
const saved = process.env.KOINOGRAPHA_HOME
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'koinographa-tabs-'))
  process.env.KOINOGRAPHA_HOME = join(dir, 'home')
  await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
  folder = join(dir, 'notes')
  await mkdir(folder)
})
afterEach(async () => {
  await clearAppMarker()
  process.env.KOINOGRAPHA_HOME = saved
  await rm(dir, { recursive: true, force: true })
})

const rect = (id, text) => [
  { id, type: 'rectangle', x: 0, y: 0, width: 100, height: 50, version: 1, boundElements: [{ id: `${id}-t`, type: 'text' }] },
  { id: `${id}-t`, type: 'text', text, originalText: text, containerId: id, x: 0, y: 0, width: 1, height: 1, version: 1 },
]
async function makeBoard(name, { where = folder, state = {} } = {}) {
  const { drawing, sidecar } = pairOf(join(where, `${name}.excalidraw`))
  await mkdir(where, { recursive: true })
  await writeFile(drawing, drawingText({ elements: rect('a', name) }))
  await writeFile(sidecar, sidecarText({ editing: false, review: false, reviewAt: null, questions: [], notes: [], ...state }))
  return drawing
}
const fsOps = { same: sameFile, exists }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

describe('the registry of windows and tabs', () => {
  it('keeps each window its tabs in order and one in front, and moves, reorders, tears out and closes them', () => {
    const reg = createRegistry()
    const w1 = reg.addWindow()
    const a = reg.addTab(w1, '/b/A.excalidraw')
    const b = reg.addTab(w1, '/b/B.excalidraw')
    const c = reg.addTab(w1, '/b/C.excalidraw', { front: false })
    expect(reg.tabsOf(w1)).toEqual([a, b, c])
    expect(reg.frontOf(w1)).toBe(b)
    expect(reg.front()).toBe(b)
    // Reorder within the bar: the tab dragged is in front.
    reg.moveTab(a, w1, 3)
    expect(reg.tabsOf(w1)).toEqual([b, c, a])
    expect(reg.frontOf(w1)).toBe(a)
    // Torn out into a window of its own; the tab beside it comes to the front.
    const w2 = reg.addWindow()
    expect(reg.moveTab(c, w2, 0)).toEqual({ from: w1, emptied: false })
    expect(reg.tabsOf(w1)).toEqual([b, a])
    expect(reg.tabsOf(w2)).toEqual([c])
    reg.focus(w2)
    expect(reg.front()).toBe(c)
    // Put back into the first window's bar, at a place: its window is empty.
    expect(reg.moveTab(c, w1, 1)).toEqual({ from: w2, emptied: true })
    expect(reg.tabsOf(w1)).toEqual([b, c, a])
    reg.removeWindow(w2)
    expect(reg.focused()).toBe(w1)
    // Closing the tab in front brings the one after it to the front, else the one before.
    expect(reg.closeTab(c)).toEqual({ win: w1, emptied: false })
    expect(reg.frontOf(w1)).toBe(a)
    reg.closeTab(a)
    expect(reg.frontOf(w1)).toBe(b)
    expect(reg.closeTab(b)).toEqual({ win: w1, emptied: true })
    expect(reg.frontOf(w1)).toBe(null)
  })

  it('records every open board with its window and whether it is in front there, and the board in front of the window in use', () => {
    const reg = createRegistry()
    const w1 = reg.addWindow()
    const w2 = reg.addWindow()
    reg.addTab(w1, '/b/A.excalidraw')
    reg.addTab(w1, '/b/B.excalidraw', { front: false })
    const c = reg.addTab(w2, '/b/C.excalidraw')
    expect(reg.record()).toEqual({
      boards: [
        { board: '/b/A.excalidraw', window: w1, front: true },
        { board: '/b/B.excalidraw', window: w1, front: false },
        { board: '/b/C.excalidraw', window: w2, front: true },
      ],
      front: '/b/A.excalidraw',
    })
    reg.focus(w2)
    expect(reg.record().front).toBe('/b/C.excalidraw')
    reg.setDrawing(c, '/b/D.excalidraw')
    expect(reg.record().front).toBe('/b/D.excalidraw')
  })
})

describe('the one-name rule', () => {
  it('finds a board open by another path, refuses a second board of its name in any case, and nothing else', async () => {
    const one = await makeBoard('Plan', { where: join(folder, 'a') })
    const two = await makeBoard('PLAN', { where: join(folder, 'b') })
    const other = await makeBoard('Other')
    await symlink(join(folder, 'a'), join(folder, 'link'))
    const reg = createRegistry()
    const w = reg.addWindow()
    const t = reg.addTab(w, one)
    expect((await openCheck(reg, join(folder, 'link', 'Plan.excalidraw'), sameFile)).open.id).toBe(t)
    const c = await openCheck(reg, two, sameFile)
    expect(c.clash.id).toBe(t)
    const m = clashMessage(two, c.clash)
    expect(m.message).toBe('A board named Plan is already open.')
    expect(m.detail).toContain(one)
    expect(m.detail).toMatch(/Rename the one being opened, and it opens under its new name, or cancel\./)
    expect(await openCheck(reg, other, sameFile)).toEqual({})
  })

  it('refuses to rename an open board to the name of another open board, saying why, and allows its own name in another case', () => {
    const reg = createRegistry()
    const w = reg.addWindow()
    const a = reg.addTab(w, '/b/Alpha.excalidraw')
    reg.addTab(w, '/c/Beta.excalidraw')
    expect(renameRefusal(reg, a, 'beta')).toMatch(/^A board named Beta is already open \(\/c\/Beta\.excalidraw\), and only one board of a name is open at a time\./)
    expect(renameRefusal(reg, a, 'ALPHA')).toBe(null)
    expect(renameRefusal(reg, a, 'Gamma')).toBe(null)
  })
})

describe('new drafts', () => {
  it('are numbered against the boards open, a draft not yet written among them, as well as those on disk', async () => {
    const reg = createRegistry()
    const w = reg.addWindow()
    // An empty draft just opened: no file yet.
    reg.addTab(w, await newDraftPath('Untitled', { taken: reg.all().map((t) => pairOf(t.drawing).name) }))
    const next = await newDraftPath('Untitled', { taken: reg.all().map((t) => pairOf(t.drawing).name) })
    expect(pairOf(next).name).toBe('Untitled 2')
    // An agent's new board is numbered against the boards Koinographa has open.
    reg.addTab(w, join(draftsDir(), 'Sketch.excalidraw'))
    await writeAppMarker(reg.record())
    const out = await createTools({ context: async () => ({ session: 's1', cwd: folder }), waitMs: 200 }).call('board_change', { newBoard: 'Sketch', unasked: true })
    expect(out).toMatch(/Made a new board for this session, Sketch 2: /)
  }, 10000)
})

describe("what an agent's ask opens", () => {
  it('opens a board asked for in front or behind, brings an open board forward only when asked, and passes over a clash and a board gone', async () => {
    const [a, b, c, d] = [await makeBoard('A'), await makeBoard('B'), await makeBoard('C'), await makeBoard('D')]
    const clash = await makeBoard('a', { where: join(folder, 'x') })
    const reg = createRegistry()
    const w = reg.addWindow()
    const ta = reg.addTab(w, a)
    const tb = reg.addTab(w, b, { front: false })
    const open = async (drawing, { front }) => reg.addTab(reg.focused(), drawing, { front })
    // Unasked, not open: a tab behind the one in use.
    expect(await takeAsks(reg, [{ board: c, front: false }], { ...fsOps, open })).toEqual([{ board: c, did: 'opened behind' }])
    expect(reg.front()).toBe(ta)
    expect(reg.byDrawing(c)).not.toBe(null)
    // Unasked, open behind: left where it is.
    expect(await takeAsks(reg, [{ board: b, front: false }], { ...fsOps, open })).toEqual([{ board: b, did: 'none' }])
    expect(reg.front()).toBe(ta)
    // Asked, open behind: brought to the front.
    await takeAsks(reg, [{ board: b, front: true }], { ...fsOps, open })
    expect(reg.front()).toBe(tb)
    // Asked, not open: a new tab in front. Of several, the newest ends in front.
    await takeAsks(reg, [{ board: d, front: true }, { board: c, front: true }], { ...fsOps, open })
    expect(reg.front()).toBe(reg.byDrawing(c).id)
    // A board of an open board's name is not opened; one gone is passed over.
    const done = await takeAsks(reg, [{ board: clash, front: true }, { board: join(folder, 'Gone.excalidraw'), front: true }], { ...fsOps, open })
    expect(done).toEqual([{ board: clash, did: 'clash', clash: a }])
    expect(reg.all()).toHaveLength(4)
  })
})

const win = (boards, front = null, extra = {}) => ({ boards, front, bounds: null, maximized: false, fullScreen: false, ...extra })

describe('the windows open at the last quit', () => {
  it('are kept in the settings, beside what else is there, and survive the settings' + "'" + ' other writes', async () => {
    const bounds = { x: 40, y: 50, width: 900, height: 700 }
    await saveOpenRecord({
      boards: [],
      windows: [
        { boards: [{ board: '/b/A.excalidraw' }, '/b/B.excalidraw'], front: '/b/B.excalidraw', bounds, maximized: true, fullScreen: false },
        { boards: ['/b/C.excalidraw'], front: '/b/C.excalidraw', bounds: { width: 800, height: 600 }, fullScreen: true },
      ],
      front: '/b/C.excalidraw',
    })
    const expected = {
      windows: [win(['/b/A.excalidraw', '/b/B.excalidraw'], '/b/B.excalidraw', { bounds, maximized: true }), win(['/b/C.excalidraw'], '/b/C.excalidraw', { bounds: { width: 800, height: 600 }, fullScreen: true })],
      front: '/b/C.excalidraw',
    }
    expect(await readOpenRecord()).toEqual(expected)
    expect((await loadSettings()).recent).toEqual([])
    // Other writes to the settings (an attachment, a recent board, the Settings window) leave them as they are.
    await attach({ board: '/b/A.excalidraw', session: 's1' })
    await noteRecent('/b/A.excalidraw')
    await updateSettings((s) => ({ ...s, sound: false }))
    await removeFolder('/nowhere')
    expect(await readOpenRecord()).toEqual(expected)
    expect((await loadSettings()).attachments).toHaveLength(1)
    // And the record's own write leaves them.
    await saveOpenRecord({ windows: [win(['/b/A.excalidraw'])], front: null })
    expect((await loadSettings()).attachments).toHaveLength(1)
    expect((await loadSettings()).sound).toBe(false)
  })

  it('are read from the earlier form as one window with no bounds, and from nonsense as none', () => {
    expect(cleanOpenRecord({ boards: ['/x', 3, '/x', '/z'], front: '/z' })).toEqual({ windows: [win(['/x', '/z'], '/z')], front: '/z' })
    expect(cleanOpenRecord({ boards: ['/x', 3, '/x'], front: '/y' })).toEqual({ windows: [win(['/x'])], front: null })
    expect(cleanOpenRecord(undefined)).toEqual({ windows: [], front: null })
    expect(cleanOpenRecord({ windows: 'no' })).toEqual({ windows: [], front: null })
    // A board is in one window only, a window with none is dropped, bad bounds are dropped, and a front not listed is none.
    const r = cleanOpenRecord({
      windows: [
        { boards: ['/a', '/b'], front: '/q', bounds: { x: 1, y: 2, width: 10, height: 10 }, maximized: 'yes' },
        { boards: ['/a'], front: '/a' },
        { boards: ['/c'], bounds: { x: 'left', y: 2, width: 640.4, height: 480.6 } },
      ],
      front: '/c',
    })
    expect(r).toEqual({ windows: [win(['/a', '/b']), win(['/c'], null, { bounds: { width: 640, height: 481 } })], front: '/c' })
  })

  it('are opened again at start, window by window, then the boards asked for, the newest in front', async () => {
    const [a, b, c, d, e] = [await makeBoard('A'), await makeBoard('B'), await makeBoard('C'), await makeBoard('D'), await makeBoard('E')]
    const gone = join(folder, 'Gone.excalidraw')
    const bounds = { x: 10, y: 20, width: 700, height: 500 }
    const record = { windows: [win([a, b, gone], b, { bounds, maximized: true }), win([gone]), win([c], c, { fullScreen: true })], front: c }
    expect(await startPlan({ record, ...fsOps })).toEqual({ windows: [win([a, b], b, { bounds, maximized: true }), win([c], c, { fullScreen: true })], front: c })
    // Asks to open behind are dropped at start; an ask for a board open already brings it forward, in its window.
    const plan = await startPlan({ record, asks: [{ board: d, front: false }, { board: a, front: true }], ...fsOps })
    expect(plan.front).toBe(a)
    expect(plan.windows.map((w) => w.front)).toEqual([a, c])
    // A board asked for is added to the window that was in use, and is in front there.
    const asked = await startPlan({ record, asks: [{ board: e, front: true }], ...fsOps })
    expect(asked.windows[1].boards).toEqual([c, e])
    expect(asked.windows[1].front).toBe(e)
    expect(asked.windows[0].front).toBe(b)
    expect(asked.front).toBe(e)
    // The front board is gone: the window that held it is still the one in use, in front by its next board.
    const fallback = await startPlan({ record: { windows: [win([a, b], b), win([gone, c], gone)], front: gone }, ...fsOps })
    expect(fallback).toEqual({ windows: [win([a, b], b), win([c], c)], front: c })
    const asked2 = await startPlan({ record: { windows: [win([a], a), win([gone, c], gone)], front: gone }, asks: [{ board: e, front: true }], ...fsOps })
    expect(asked2.windows[1].boards).toEqual([c, e])
    // A board of a name already listed is passed over, and a window left with none is not opened.
    const twin = await makeBoard('c', { where: join(folder, 'x') })
    expect(await startPlan({ record: { windows: [win([c], c)], front: c }, asks: [{ board: twin, front: true }], ...fsOps })).toEqual({ windows: [win([c], c)], front: c })
    // A board in two windows (by two paths) is opened once.
    const link = join(dir, 'link')
    await symlink(folder, link)
    const viaLink = join(link, 'A.excalidraw')
    expect((await startPlan({ record: { windows: [win([a], a), win([viaLink], viaLink)], front: viaLink }, ...fsOps })).windows).toHaveLength(1)
    // With only asks and no windows, they open in a window of their own; none at all: the app begins a new draft.
    expect(await startPlan({ record: { windows: [], front: null }, asks: [{ board: d, front: true }], ...fsOps })).toEqual({ windows: [win([d], d)], front: d })
    expect(await startPlan({ record: { windows: [], front: null }, ...fsOps })).toEqual({ windows: [], front: null })
    // The earlier form is taken as one window.
    expect(await startPlan({ record: { boards: [a, b, gone], front: b }, ...fsOps })).toEqual({ windows: [win([a, b], b)], front: b })
  })

  it('are written for the registry with each window geometry', () => {
    const reg = createRegistry()
    const w1 = reg.addWindow()
    const w2 = reg.addWindow()
    reg.addTab(w1, '/b/A.excalidraw')
    reg.addTab(w1, '/b/B.excalidraw', { front: false })
    reg.addTab(w2, '/b/C.excalidraw')
    const states = { [w1]: { bounds: { x: 1, y: 2, width: 800, height: 600 }, maximized: false, fullScreen: false }, [w2]: { bounds: { width: 500, height: 400 }, maximized: true, fullScreen: false } }
    const snap = snapshotOf(reg, (id) => states[id])
    expect(snap.windows).toEqual([{ boards: ['/b/A.excalidraw', '/b/B.excalidraw'], front: '/b/A.excalidraw', ...states[w1] }, { boards: ['/b/C.excalidraw'], front: '/b/C.excalidraw', ...states[w2] }])
    // What the board tools read is unchanged.
    expect(snap.boards).toHaveLength(3)
    expect(cleanOpenRecord(snap).windows.map((w) => w.boards)).toEqual([['/b/A.excalidraw', '/b/B.excalidraw'], ['/b/C.excalidraw']])
  })
})

// Stands in for the app: takes the asks to show on a registry as the app
// does, records the boards open, and carries out every request for a board
// open (in front or not).
function standIn(reg) {
  let stop = false
  const done = (async () => {
    while (!stop) {
      const asks = await takeShowAsks()
      if (asks.length) {
        await takeAsks(reg, asks, { ...fsOps, open: async (drawing, { front }) => reg.addTab(reg.focused(), drawing, { front }) })
        await writeAppMarker(reg.record())
      }
      for (const t of reg.all()) for (const { id, request } of await pendingRequests(t.drawing)) await finishRequest(t.drawing, id, request.add ? { added: request.add.length } : { reviewed: request.reviewed === true })
      await wait(20)
    }
  })()
  return async () => {
    stop = true
    await done
  }
}

describe('the board tools, with several boards open', () => {
  const tools = () => createTools({ context: async () => ({ session: 's1', cwd: folder }), waitMs: 2000 })

  it('take a name to mean the open board of that name, behind or in front, even when another known board bears it', async () => {
    const plan = await makeBoard('Plan', { where: join(folder, 'a') })
    await makeBoard('plan', { where: join(folder, 'b') })
    const front = await makeBoard('Front')
    await addFolder(folder)
    const reg = createRegistry()
    const w = reg.addWindow()
    reg.addTab(w, front)
    reg.addTab(w, plan, { front: false })
    await writeAppMarker(reg.record())
    expect(await appState()).toEqual({ running: true, board: front, boards: [{ board: front, window: w, front: true }, { board: plan, window: w, front: false }] })
    const out = await tools().call('board_read', { board: 'PLAN' })
    expect(out).toMatch(/^Koinographa board: Plan \(/)
    expect(out).toContain(plan)
    expect(await takeShowAsks()).toEqual([])
  })

  it('carry out a change and an answer at once on a board open behind, bringing it forward only for a change the person asked for', async () => {
    const front = await makeBoard('Front')
    const behind = await makeBoard('Behind')
    const reg = createRegistry()
    const w = reg.addWindow()
    reg.addTab(w, front)
    reg.addTab(w, behind, { front: false })
    await writeAppMarker(reg.record())
    const end = standIn(reg)
    try {
      const t = tools()
      // An answer goes to the app, which has the board open, and opens nothing.
      expect(await t.call('board_answer', { board: 'Behind', reviewed: true })).toMatch(/\nDone: marked the review done\.$/)
      expect(reg.front()).toBe(reg.byDrawing(front).id)
      // Unasked: made where the board is.
      const own = await t.call('board_change', { board: 'Behind', unasked: true, add: [{ kind: 'text', text: 'x' }] })
      expect(own).toMatch(/^Koinographa board: Behind \(.*\)\nThe board was not brought to the front: it is open in a tab behind the one in use, so tell the person that it is there\.\nDone: added 1\.$/)
      expect(reg.front()).toBe(reg.byDrawing(front).id)
      // Asked: made, and its tab brought to the front.
      const asked = await t.call('board_change', { board: 'Behind', add: [{ kind: 'text', text: 'y' }] })
      expect(asked).toMatch(/\nKoinographa has it open, in front\.\nDone: added 1\.$/)
      expect(reg.front()).toBe(reg.byDrawing(behind).id)
      // Reading opens and brings forward nothing.
      await t.call('board_read', { board: 'Front' })
      await wait(100)
      expect(reg.front()).toBe(reg.byDrawing(behind).id)
    } finally {
      await end()
    }
  })

  it('say an unasked change did not bring forward a board in front only in a window that is not the one in use', async () => {
    const a = await makeBoard('Here')
    const b = await makeBoard('There')
    const reg = createRegistry()
    const w1 = reg.addWindow()
    const w2 = reg.addWindow()
    reg.addTab(w1, a)
    reg.addTab(w2, b)
    reg.focus(w1)
    await writeAppMarker(reg.record())
    const end = standIn(reg)
    try {
      const t = tools()
      const own = await t.call('board_change', { board: 'There', unasked: true, add: [{ kind: 'text', text: 'x' }] })
      expect(own).toMatch(/\nThe board was not brought to the front: it is in front in a window that is not the one in use, so tell the person that it is there\.\nDone: added 1\.$/)
      const here = await t.call('board_change', { board: 'Here', unasked: true, add: [{ kind: 'text', text: 'y' }] })
      expect(here).not.toContain('not brought')
    } finally {
      await end()
    }
  })

  it('open a closed board in a tab in front for a change asked for, and behind for one unasked, and a new board likewise', async () => {
    const front = await makeBoard('Front')
    const closedA = await makeBoard('Asked')
    const closedB = await makeBoard('Unasked')
    const reg = createRegistry()
    const w = reg.addWindow()
    reg.addTab(w, front)
    await writeAppMarker(reg.record())
    const end = standIn(reg)
    try {
      const t = tools()
      const own = await t.call('board_change', { board: closedB, unasked: true, add: [{ kind: 'text', text: 'x' }] })
      expect(own).toMatch(/\nKoinographa opened it in a tab behind the one in use; the board was not brought to the front, so tell the person that it is there\.\nDone: added 1\.$/)
      expect(reg.front()).toBe(reg.byDrawing(front).id)
      const asked = await t.call('board_change', { board: closedA, add: [{ kind: 'text', text: 'y' }] })
      expect(asked).toMatch(/\nKoinographa has it open, in front\.\nDone: added 1\.$/)
      expect(reg.front()).toBe(reg.byDrawing(closedA).id)
      const madeBehind = await t.call('board_change', { newBoard: 'Quiet', unasked: true })
      expect(madeBehind).toMatch(/Made a new board for this session, Quiet: .* Koinographa opened it in a tab behind the one in use; the board was not brought to the front, so tell the person that it is there\.\nNothing to change\.$/)
      expect(reg.front()).toBe(reg.byDrawing(closedA).id)
      const madeFront = await t.call('board_change', { newBoard: 'Loud', add: [{ kind: 'ellipse' }] })
      expect(madeFront).toMatch(/Made a new board for this session, Loud: .* Koinographa has it open, in front\.\nDone: added 1\.$/)
      expect(pairOf(reg.tab(reg.front()).drawing).name).toBe('Loud')
      expect(reg.all()).toHaveLength(5)
    } finally {
      await end()
    }
  })

  it('leave a change waiting, saying why, when a board of its name is open, and ask nothing', async () => {
    const open = await makeBoard('Plan', { where: join(folder, 'a') })
    const other = await makeBoard('plan', { where: join(folder, 'b') })
    const reg = createRegistry()
    reg.addTab(reg.addWindow(), open)
    await writeAppMarker(reg.record())
    const out = await tools().call('board_change', { board: other, add: [{ kind: 'text', text: 'x' }] })
    expect(out).toMatch(/\nQueued: another board named Plan is open in Koinographa \(.*a\/Plan\.excalidraw\), and only one board of a name is open at a time; .*the change waits and is made when this board is next opened/)
    expect(await takeShowAsks()).toEqual([])
    expect(await pendingRequests(other)).toHaveLength(1)
  })

  it('ask the app to open a board not open, in front for a change asked for and behind for one unasked, and say that it waits until then', async () => {
    const b = await makeBoard('Later')
    const t = createTools({ context: async () => ({ session: 's1', cwd: folder }), waitMs: 100, openMs: 100 })
    expect(await t.call('board_change', { board: b, unasked: true, add: [{ kind: 'text', text: 'x' }] })).toMatch(/\nKoinographa was asked to open it, and has not yet\.\nQueued: Koinographa was asked to open the board, and has not yet/)
    expect(await takeShowAsks()).toEqual([{ board: b, front: false }])
    expect(await t.call('board_change', { board: b, add: [{ kind: 'text', text: 'y' }] })).toMatch(/\nKoinographa was asked to open it, and has not yet\.\nQueued: Koinographa was asked to open the board, and has not yet/)
    expect(await takeShowAsks()).toEqual([{ board: b, front: true }])
    await askToShow(b, { front: false })
    expect(await takeShowAsks()).toEqual([{ board: b, front: false }])
  })
})

// A page standing in for a tab's page: it answers the main process's
// messages as the board's page does.
function fakePage() {
  const page = { slot: null, generation: null, sent: [] }
  page.send = (channel, payload) => {
    page.sent.push(channel)
    setTimeout(() => {
      if (channel === 'board:request') page.slot.requestDone(payload.generation, payload.seq, { added: payload.request.add?.length ?? 0, relabelled: 0, removed: 0, problems: [] })
      if (channel === 'board:flush') page.slot.flushed({ held: false })
    }, 5)
  }
  return page
}

describe('the board in each tab', () => {
  it('carries out requests for every open board, in front or not, and refuses a write of another generation', async () => {
    const a = await makeBoard('A', { state: { review: true, reviewAt: '2026-12-06T00:00:00Z' } })
    const b = await makeBoard('B')
    const pages = [fakePage(), fakePage()]
    const slots = [a, b].map((d, i) => (pages[i].slot = createSlot(d, { send: pages[i].send, askTimeoutMs: 2000 })))
    try {
      // B's tab is behind; both pages have mounted their editors.
      for (const [i, s] of slots.entries()) {
        pages[i].generation = (await s.open()).generation
        expect(s.markReady(pages[i].generation)).toBe(true)
      }
      const r1 = await writeRequest(b, { add: [{ kind: 'text', text: 'behind' }] })
      const r2 = await writeRequest(a, { reviewed: true })
      expect(await waitOutcome(b, r1, 3000)).toMatchObject({ added: 1 })
      expect(await waitOutcome(a, r2, 3000)).toMatchObject({ reviewed: true })
      expect(JSON.parse(await readFile(pairOf(a).sidecar, 'utf8')).review).toBe(false)
      // A page reloaded has a new generation; the old one's writes are refused.
      const old = pages[1].generation
      pages[1].generation = (await slots[1].open()).generation
      expect(slots[1].admits(old)).toBe(false)
      expect(slots[1].admits(pages[1].generation)).toBe(true)
      expect(slots[1].markReady(old)).toBe(false)
      // Closing a tab settles its board first: nothing held, so it may close.
      expect(await slots[0].settle({ ask: async () => 'cancel' })).toBe(true)
      expect(pages[0].sent).toContain('board:flush')
    } finally {
      for (const s of slots) s.close()
    }
  })
})

describe('races between the person and the agents', () => {
  it('hold the name a board is being renamed to, and keep closing windows out of use', () => {
    const reg = createRegistry()
    const w1 = reg.addWindow()
    const w2 = reg.addWindow()
    const a = reg.addTab(w1, '/b/A.excalidraw')
    const v = reg.version()
    reg.reserve(a, 'Next')
    expect(reg.version()).toBeGreaterThan(v)
    expect(reg.named('next')?.id).toBe(a)
    expect(renameRefusal(reg, null, 'NEXT')).toMatch(/^A board named A is already open/)
    reg.release(a)
    expect(reg.named('next')).toBe(null)
    reg.reserve(a, 'Next')
    reg.setDrawing(a, '/b/Next.excalidraw')
    expect(reg.tab(a).reserved).toBe(null)
    expect(reg.usableWindow()).toBe(w1)
    reg.setClosing(w1, true)
    expect(reg.isClosing(w1)).toBe(true)
    expect(reg.usableWindow()).toBe(w2)
    reg.setClosing(w2, true)
    expect(reg.usableWindow()).toBe(null)
    reg.setClosing(w1, false)
    expect(reg.usableWindow()).toBe(w1)
  })

  it('check again before opening when the tabs changed during the check, and open nothing twice', async () => {
    const a = await makeBoard('A')
    const reg = createRegistry()
    const w = reg.addWindow()
    let sneaked = false
    // While the check is made, the same board is opened by another path (an agent's ask).
    const same = async (x, y) => {
      if (!sneaked) {
        sneaked = true
        reg.addTab(w, a)
      }
      return sameFile(x, y)
    }
    reg.addTab(w, await makeBoard('Other'))
    const opened = []
    const r = await openIfFree(reg, a, { same, open: (d) => opened.push(d) })
    expect(r.open?.drawing).toBe(a)
    expect(opened).toEqual([])
    expect(reg.all().filter((t) => t.drawing === a)).toHaveLength(1)
    const b = await makeBoard('B')
    expect(await openIfFree(reg, b, { same: sameFile, open: (d) => reg.addTab(w, d) })).toEqual({ opened: expect.any(Number) })
  })

  it('open the boards of the last quit only while no window is open, each checked before it opens', async () => {
    const [a, b] = [await makeBoard('A'), await makeBoard('B')]
    const c = await makeBoard('C')
    const plan = { windows: [win([a, b, a], b), win([c], c)], front: c }
    const reg = createRegistry()
    const made = []
    const run = () => openPlanned(reg, plan, { same: sameFile, first: (w) => (made.push(w), reg.addWindow()), open: (id, d, { front }) => reg.addTab(id, d, { front }) })
    expect(await run()).toBe(true)
    expect(made).toEqual(plan.windows)
    expect(reg.windowIds().map((id) => reg.tabsOf(id).map((t) => reg.tab(t).drawing))).toEqual([[a, b], [c]])
    expect(reg.windowIds().map((id) => reg.tab(reg.frontOf(id)).drawing)).toEqual([b, c])
    // A second launch, while the first's windows are open, opens nothing.
    expect(await run()).toBe(false)
    expect(reg.all()).toHaveLength(3)
  })

  it('settle every tab listed, then those that appeared meanwhile, and stop at the first kept open', async () => {
    const list = [1, 2]
    const settled = []
    const ok = await settleEvery(
      () => list,
      async (id) => {
        settled.push(id)
        if (id === 1) list.push(3)
        return true
      },
    )
    expect(ok).toBe(true)
    expect(settled).toEqual([1, 2, 3])
    const kept = []
    expect(await settleEvery(() => [1, 2, 3], async (id) => (kept.push(id), id !== 2))).toBe(false)
    expect(kept).toEqual([1, 2])
  })

  it('write the record one write at a time, the last state last, and try a failed write again', async () => {
    let state = { n: 0 }
    const writes = []
    let fail = false
    const record = createRecorder({
      snapshot: () => ({ ...state }),
      write: async (r) => {
        await wait(r.n === 1 ? 30 : 1)
        if (fail) throw new Error('settings cannot be read')
        writes.push(r.n)
      },
    })
    state = { n: 1 }
    const first = record()
    state = { n: 2 }
    record()
    state = { n: 3 }
    record()
    await first
    await record()
    expect(writes).toEqual([1, 3])
    fail = true
    state = { n: 4 }
    await record()
    expect(writes).toEqual([1, 3])
    fail = false
    await record()
    expect(writes).toEqual([1, 3, 4])
    // Nothing is written once stopped.
    const stopped = createRecorder({ snapshot: () => state, write: async () => writes.push('x'), stopped: () => true })
    await stopped()
    expect(writes).not.toContain('x')
  })
})

// A page that answers flushes as `flush(msg)` says: a report, or nothing.
function heldPage(flush) {
  const page = { slot: null, generation: null, flushes: [] }
  page.send = (channel, payload) => {
    if (channel === 'board:flush') {
      page.flushes.push(payload.settle)
      const report = flush(payload)
      if (report) setTimeout(() => page.slot.flushed(report), 5)
    }
    if (channel === 'board:request') setTimeout(() => page.slot.requestDone(payload.generation, payload.seq, { added: 1, relabelled: 0, removed: 0, problems: [] }), 5)
  }
  return page
}

describe("a board's held edits, settled before it closes", () => {
  // The page holds its drawing until told to keep it or take the disk's.
  const holding = () => heldPage((m) => ({ held: m.settle == null }))
  const make = async (page, opts = {}) => {
    const s = (page.slot = createSlot(await makeBoard('Held'), { send: page.send, ...opts }))
    page.generation = (await s.open()).generation
    return s
  }

  for (const [choice, settle, go] of [
    ['keep', 'keep', true],
    ['discard', 'reload', true],
    ['cancel', undefined, false],
  ]) {
    it(`are settled as the person chose: ${choice}`, async () => {
      const page = holding()
      const s = await make(page)
      const asked = []
      try {
        expect(await s.settle({ ask: async (held) => (asked.push(held), choice) })).toBe(go)
        expect(asked).toEqual([{ drawing: true, sidecar: false }])
        expect(page.flushes).toEqual(settle ? [null, settle] : [null])
      } finally {
        s.close()
      }
    })
  }

  it('report what was kept but could not be written', async () => {
    const page = heldPage(() => ({ held: true }))
    const s = await make(page)
    let told = false
    try {
      expect(await s.settle({ ask: async () => 'keep', unwritten: async () => (told = true) })).toBe(false)
      expect(told).toBe(true)
    } finally {
      s.close()
    }
  })

  it('take a page that does not answer a flush to hold nothing, and end a flush when the tab closes', async () => {
    const page = heldPage(() => null)
    const s = await make(page, { flushTimeoutMs: 50 })
    expect(await s.pending(null)).toEqual({ drawing: false, sidecar: false })
    const slow = await make(heldPage(() => null), { flushTimeoutMs: 60000 })
    const flushing = slow.flush()
    slow.close()
    expect(await flushing).toEqual({ drawing: false })
    s.close()
  })

  it('take requests where the board is after it moves, and none while paused', async () => {
    const page = heldPage(() => ({ held: false }))
    const s = await make(page)
    try {
      expect(s.markReady(page.generation)).toBe(true)
      const to = join(folder, 'moved', 'Held.excalidraw')
      await mkdir(join(folder, 'moved'))
      await s.board.moveTo(to)
      s.moved()
      const r1 = await writeRequest(to, { add: [{ kind: 'text', text: 'there' }] })
      expect(await waitOutcome(to, r1, 3000)).toMatchObject({ added: 1 })
      await s.pause()
      expect(s.paused).toBe(true)
      const r2 = await writeRequest(to, { add: [{ kind: 'text', text: 'later' }] })
      await s.takeRequests()
      expect(await pendingRequests(to)).toHaveLength(1)
      s.resume()
      expect(await waitOutcome(to, r2, 3000)).toMatchObject({ added: 1 })
    } finally {
      s.close()
    }
  })
})
