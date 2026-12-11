// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The boards open in Koinographa, as data: the windows, the tabs in each (in
// the order of its tab bar) and the tab in front of each, and the rules that
// decide what is opened where. Only one board of a name (its file name without
// the extension, in any case) is open at a time; a board asked for by an agent
// opens in front or behind, as the ask says; and at start the boards open at
// the last quit are opened again. The main process keeps one registry and
// does in Electron what it says; the record of it is what the board tools
// read.
//
// This module imports nothing from Electron.

import { resolve } from 'node:path'
import { pairOf } from './files.js'
import { loadSettings, updateSettings } from './settings.js'

const nameKey = (drawing) => pairOf(drawing).name.toLowerCase()

export function createRegistry() {
  const windows = new Map() // id → { id, order: [tab id], front: tab id or null, closing }
  const tabs = new Map() // id → { id, drawing, win, reserved }
  let nextWin = 1
  let nextTab = 1
  let focused = null
  // Moves on at every change of the tabs and windows, so that a check made
  // across awaits can tell whether it still holds.
  let version = 0
  const changed = () => ++version

  const win = (id) => {
    const w = windows.get(id)
    if (!w) throw new Error(`no window ${id}`)
    return w
  }
  // Takes a tab out of its window's order; the tab beside it comes to the
  // front if it was in front, the one after it first.
  const unlink = (t) => {
    const w = win(t.win)
    const at = w.order.indexOf(t.id)
    w.order.splice(at, 1)
    if (w.front === t.id) w.front = w.order[Math.min(at, w.order.length - 1)] ?? null
    return w
  }

  return {
    version: () => version,
    addWindow() {
      changed()
      const id = nextWin++
      windows.set(id, { id, order: [], front: null, closing: false })
      focused ??= id
      return id
    },
    // A window and its tabs go; answers the ids of the tabs it held.
    removeWindow(id) {
      const w = windows.get(id)
      if (!w) return []
      changed()
      for (const t of w.order) tabs.delete(t)
      windows.delete(id)
      if (focused === id) focused = windows.keys().next().value ?? null
      return [...w.order]
    },
    // Opens a tab for `drawing` in window `winId`, at `index` (the end by
    // default), in front unless `front` is false; a window's first tab is in
    // front whatever is asked.
    addTab(winId, drawing, { front = true, index = Infinity } = {}) {
      const w = win(winId)
      changed()
      const id = nextTab++
      tabs.set(id, { id, drawing: resolve(drawing), win: winId, reserved: null })
      w.order.splice(Math.max(0, Math.min(index, w.order.length)), 0, id)
      if (front || w.front == null) w.front = id
      return id
    },
    // Closes a tab; answers its window and whether that window is now empty.
    closeTab(id) {
      const t = tabs.get(id)
      if (!t) return { win: null, emptied: false }
      changed()
      const w = unlink(t)
      tabs.delete(id)
      return { win: w.id, emptied: w.order.length === 0 }
    },
    // Moves a tab into window `toId` at `index` among its tabs, in front
    // there; within one window it reorders. Answers the window it left and
    // whether that window is now empty.
    moveTab(id, toId, index = Infinity) {
      const t = tabs.get(id)
      if (!t) return { from: null, emptied: false }
      changed()
      const to = win(toId)
      const fromId = t.win
      if (fromId === toId) {
        const at = to.order.indexOf(id)
        if (at < index) index--
      }
      const from = unlink(t)
      to.order.splice(Math.max(0, Math.min(index, to.order.length)), 0, id)
      to.front = id
      t.win = toId
      return { from: fromId, emptied: fromId !== toId && from.order.length === 0 }
    },
    // Brings a tab to the front of its window.
    select(id) {
      const t = tabs.get(id)
      if (t) {
        changed()
        win(t.win).front = id
      }
    },
    focus(winId) {
      if (windows.has(winId)) focused = winId
    },
    // The board a tab shows has moved, been renamed or saved elsewhere.
    setDrawing(id, drawing) {
      const t = tabs.get(id)
      if (!t) return
      changed()
      t.drawing = resolve(drawing)
      t.reserved = null
    },
    // While a tab's board is being renamed, saved as or moved, the name it is
    // to bear is held for it, so that no board of that name is opened
    // meanwhile; `release` gives it up when the action does not go ahead.
    reserve(id, name) {
      const t = tabs.get(id)
      if (!t) return
      changed()
      t.reserved = String(name)
    },
    release(id) {
      const t = tabs.get(id)
      if (t) t.reserved = null
    },
    // A window whose boards are being settled before it closes takes no new
    // tab; the mark is taken off if the person keeps it open.
    setClosing(winId, closing) {
      const w = windows.get(winId)
      if (w) w.closing = closing === true
    },
    isClosing: (winId) => windows.get(winId)?.closing === true,
    // The window a board is opened in: the window in use, unless it is
    // closing, then any other that is not; null when there is none.
    usableWindow() {
      const f = this.focused()
      if (f != null && !windows.get(f).closing) return f
      for (const w of windows.values()) if (!w.closing) return w.id
      return null
    },
    tab: (id) => tabs.get(id) ?? null,
    hasWindow: (id) => windows.has(id),
    windowIds: () => [...windows.keys()],
    tabsOf: (winId) => [...(windows.get(winId)?.order ?? [])],
    frontOf: (winId) => windows.get(winId)?.front ?? null,
    // The window in use: the one focused last, else any.
    focused: () => (focused != null && windows.has(focused) ? focused : (windows.keys().next().value ?? null)),
    // The tab in front of the window in use.
    front() {
      const w = this.focused()
      return w == null ? null : this.frontOf(w)
    },
    // Every tab, window by window, each in its bar's order.
    all: () => [...windows.values()].flatMap((w) => w.order.map((id) => tabs.get(id))),
    byDrawing: (drawing) => [...tabs.values()].find((t) => t.drawing === resolve(drawing)) ?? null,
    // The open tab whose board bears `name` (any case), or is about to,
    // other than `except`.
    named(name, except = null) {
      const key = String(name).toLowerCase()
      return [...tabs.values()].find((t) => t.id !== except && (nameKey(t.drawing) === key || t.reserved?.toLowerCase() === key)) ?? null
    },
    // What the board tools read: every open board, with its window and
    // whether it is in front there, and the board in front of the window in
    // use.
    record() {
      const front = this.front()
      return {
        boards: this.all().map((t) => ({ board: t.drawing, window: t.win, front: windows.get(t.win).front === t.id })),
        front: front == null ? null : tabs.get(front).drawing,
      }
    },
  }
}

// ---- the one-name rule ----

// Whether `drawing` can be opened: `{ open }`, the tab that already shows it
// (by whatever path: `same(a, b)` says whether two paths reach one file);
// `{ clash }`, the tab of another board of the same name; or `{}`.
export async function openCheck(reg, drawing, same) {
  const p = resolve(drawing)
  for (const t of reg.all()) if (t.drawing === p || (await same(t.drawing, p))) return { open: t }
  const clash = reg.named(pairOf(p).name)
  return clash ? { clash } : {}
}

// Opens `drawing` only if, at the moment of opening, it is not open and no
// board of its name is: the check is made again whenever the tabs changed
// while it was being made, and `open(drawing)`, which must add the tab to the
// registry before it returns, is called with no wait after it. Answers
// `{ opened }` (what `open` answered), `{ open }` or `{ clash }`.
export async function openIfFree(reg, drawing, { same, open }) {
  for (;;) {
    const v = reg.version()
    const c = await openCheck(reg, drawing, same)
    if (v !== reg.version()) continue
    if (c.open || c.clash) return c
    return { opened: open(resolve(drawing)) }
  }
}

// What the person is told when a board of the name of one being opened is
// open already.
export function clashMessage(drawing, clash) {
  const other = pairOf(clash.drawing)
  return {
    message: `A board named ${other.name} is already open.`,
    detail: `Only one board of a name is open at a time. The one open is ${other.drawing}; the one being opened is ${resolve(drawing)}. Rename the one being opened, and it opens under its new name, or cancel.`,
  }
}

// Why a tab's board may not take the name `name`, or null when it may.
export function renameRefusal(reg, tabId, name) {
  const other = reg.named(name, tabId)
  if (!other) return null
  return `A board named ${pairOf(other.drawing).name} is already open (${other.drawing}), and only one board of a name is open at a time. Choose another name, or close that board first.`
}

// ---- what an agent's ask opens ----

// The boards agents asked for, `{ board, front }`, oldest first, carried out
// on the registry: a board not open is opened in a new tab, in front for a
// change the person asked for and behind otherwise (`open(drawing, { front })`
// opens it, adding it to the registry); a board open already is brought to
// the front of its window when the ask says front, and otherwise left where
// it is. A board that cannot be opened because a board of its name is open
// is passed over, and so is one no longer there. Answers what was done.
export async function takeAsks(reg, asks, { same, exists, open }) {
  const done = []
  for (const ask of asks) {
    if (!(await exists(ask.board))) continue
    const c = await openIfFree(reg, ask.board, { same, open: (d) => open(d, { front: ask.front === true }) })
    if (c.open) {
      if (ask.front) reg.select(c.open.id)
      done.push({ board: c.open.drawing, did: ask.front ? 'front' : 'none' })
    } else if (c.clash) {
      done.push({ board: resolve(ask.board), did: 'clash', clash: c.clash.drawing })
    } else {
      done.push({ board: resolve(ask.board), did: ask.front ? 'opened in front' : 'opened behind' })
    }
  }
  return done
}

// ---- the boards open at the last quit ----

// The record of the windows open, kept in this machine's settings under
// `open` while the app runs, so that the next start finds them; it is not
// changed once quitting begins. Its form is `{ windows, front }`: each window
// is `{ boards, front, bounds, maximized, fullScreen }`, its boards in the
// order of its tab bar, `front` the board in front there, `bounds` the size
// and place it has when neither maximised nor in full screen
// (`{ x, y, width, height }`, or the size alone where an app cannot place its
// windows, or null); and the record's `front` is the board in front of the
// window in use, which names that window. The earlier form, `{ boards,
// front }`, is read as one window with no bounds.
const MIN_WINDOW = { width: 200, height: 150 }
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const finite = (n) => typeof n === 'number' && Number.isFinite(n)

function cleanBounds(b) {
  if (!isObject(b) || !finite(b.width) || !finite(b.height) || b.width < MIN_WINDOW.width || b.height < MIN_WINDOW.height) return null
  const size = { width: Math.round(b.width), height: Math.round(b.height) }
  return finite(b.x) && finite(b.y) ? { x: Math.round(b.x), y: Math.round(b.y), ...size } : size
}

// A window of the record; `seen` holds the boards of the windows before it,
// so that a board is in one window only. A window with no board is dropped.
function cleanWindow(w, seen) {
  if (!isObject(w) || !Array.isArray(w.boards)) return null
  const boards = []
  for (const b of w.boards) {
    if (typeof b !== 'string' || !b || seen.has(b)) continue
    seen.add(b)
    boards.push(b)
  }
  if (!boards.length) return null
  return { boards, front: typeof w.front === 'string' && boards.includes(w.front) ? w.front : null, bounds: cleanBounds(w.bounds), maximized: w.maximized === true, fullScreen: w.fullScreen === true }
}

export function cleanOpenRecord(raw) {
  const list = Array.isArray(raw?.windows) ? raw.windows : Array.isArray(raw?.boards) ? [{ boards: raw.boards, front: raw.front }] : []
  const seen = new Set()
  const windows = list.map((w) => cleanWindow(w, seen)).filter(Boolean)
  const front = typeof raw?.front === 'string' && windows.some((w) => w.boards.includes(raw.front)) ? raw.front : null
  return { windows, front }
}
export async function readOpenRecord() {
  return cleanOpenRecord((await loadSettings()).open)
}
// `record` is the registry's (`boards`, objects with a `board`, and `front`),
// or one with `windows` as the app writes it, or a record as read.
export async function saveOpenRecord(record) {
  const path = (b) => (typeof b === 'string' ? b : b?.board)
  const windows = record.windows ?? [{ boards: record.boards ?? [], front: record.front }]
  const r = cleanOpenRecord({ windows: windows.map((w) => ({ ...w, boards: (w.boards ?? []).map(path) })), front: record.front })
  await updateSettings((s) => ({ ...s, open: r }))
}

// The registry's record with the windows as they are kept for the next start:
// each window's boards, in order, its front board, and what `stateOf(winId)`
// answers of it (`bounds`, `maximized`, `fullScreen`).
export function snapshotOf(reg, stateOf = () => ({})) {
  const windows = reg.windowIds().map((id) => ({
    boards: reg.tabsOf(id).map((t) => reg.tab(t).drawing),
    front: reg.tab(reg.frontOf(id))?.drawing ?? null,
    ...stateOf(id),
  }))
  return { ...reg.record(), windows }
}

// What opens at start: the windows of the last quit, each with its boards
// that are still there, in this order, its front board, and its bounds,
// maximised and full-screen state; then the boards asked for to be shown
// while the app was not running, added to the window that was in use (a
// window of their own when none is left). In front, the newest board asked
// for, else the board in front at the last quit. Only asks to be shown in
// front are taken. A board already listed (by whatever path) is passed over,
// and so is one of a name already listed; a window left with no board is not
// opened. Answers `{ windows, front }` (the same form as the record, `front`
// naming the front window's front board); with no board, the app begins a new
// draft.
export async function startPlan({ record, asks = [], exists, same }) {
  const rec = cleanOpenRecord(record)
  const listed = []
  // Adds a board unless it is gone, listed or of a name listed; answers the
  // board as listed (a board listed already by another path is that one) and
  // whether it is new.
  const add = async (p) => {
    const b = resolve(p)
    if (!(await exists(b))) return { board: null, fresh: false }
    for (const o of listed) if (o === b || (await same(o, b))) return { board: o, fresh: false }
    if (listed.some((o) => nameKey(o) === nameKey(b))) return { board: null, fresh: false }
    listed.push(b)
    return { board: b, fresh: true }
  }
  const windows = []
  let front = null
  // The window that held the record's front board, which stays the window in
  // use if that board is gone and others of the window are not.
  let holder = null
  for (const w of rec.windows) {
    const mine = { boards: [], front: null, bounds: w.bounds, maximized: w.maximized, fullScreen: w.fullScreen }
    for (const b of w.boards) {
      const got = await add(b)
      if (got.fresh) mine.boards.push(got.board)
      if (got.fresh && w.front && resolve(w.front) === resolve(b)) mine.front = got.board
      if (got.board && rec.front && resolve(rec.front) === resolve(b)) front = got.board
    }
    if (rec.front && w.boards.includes(rec.front)) holder = mine
    if (mine.boards.length) windows.push(mine)
  }
  const holding = (b) => windows.find((w) => w.boards.includes(b)) ?? null
  const inUse = () => holding(front) ?? (windows.includes(holder) ? holder : null) ?? windows[0] ?? null
  for (const a of asks) {
    if (!a.front) continue
    const got = await add(a.board)
    if (!got.board) continue
    if (got.fresh) {
      let w = inUse()
      if (!w) windows.push((w = { boards: [], front: null, bounds: null, maximized: false, fullScreen: false }))
      w.boards.push(got.board)
    }
    front = got.board
  }
  for (const w of windows) w.front ??= w.boards[0]
  const w = holding(front)
  if (w) w.front = front
  return { windows, front: front ?? (windows.includes(holder) ? holder.front : null) ?? windows[0]?.front ?? null }
}

// At start, and when the app is activated with no window: the boards of the
// plan are opened only while no window is open, so that a start asked for
// twice opens nothing twice; and each is checked against the boards open
// just before it is opened. `first(window)` makes a window for each of the
// plan's, in its order, and answers its id; `open(winId, drawing, { front })`
// opens a board in it, adding it to the registry before it returns. Answers
// whether anything was done.
export async function openPlanned(reg, plan, { same, open, first }) {
  if (reg.windowIds().length) return false
  for (const w of plan.windows) {
    const winId = first(w)
    for (const b of w.boards) await openIfFree(reg, b, { same, open: (d) => open(winId, d, { front: b === w.front }) })
  }
  return true
}

// ---- closing ----

// Settles every tab `tabs()` lists, one at a time with `settle(id)`, and then
// any listed afresh that were not yet settled (a tab opened or moved in while
// the person was answering), until none is new. Answers false as soon as one
// may not close.
export async function settleEvery(tabs, settle) {
  const done = new Set()
  for (;;) {
    const next = tabs().filter((id) => !done.has(id))
    if (!next.length) return true
    for (const id of next) {
      if (!(await settle(id))) return false
      done.add(id)
    }
  }
}

// ---- the record the tools read ----

// Writes the record of the boards open, one write at a time: a call while one
// is under way asks for another pass, which writes the state as it is then,
// so that writes never land out of order and the last one written is the
// state last asked for. A state is taken as written only once `write`
// succeeds, so a failed write is tried again at the next call. Nothing is
// written once `stopped()`.
export function createRecorder({ snapshot, write, stopped = () => false }) {
  let written = null
  let running = null
  let again = false
  return function record() {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        if (stopped()) break
        const r = snapshot()
        const sig = JSON.stringify(r)
        if (sig === written) continue
        try {
          await write(r)
          written = sig
        } catch {}
      } while (again)
    })().finally(() => {
      running = null
    })
    return running
  }
}
