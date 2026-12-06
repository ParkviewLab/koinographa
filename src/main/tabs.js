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
  const windows = new Map() // id → { id, order: [tab id], front: tab id or null }
  const tabs = new Map() // id → { id, drawing, win }
  let nextWin = 1
  let nextTab = 1
  let focused = null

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
    addWindow() {
      const id = nextWin++
      windows.set(id, { id, order: [], front: null })
      focused ??= id
      return id
    },
    // A window and its tabs go; answers the ids of the tabs it held.
    removeWindow(id) {
      const w = windows.get(id)
      if (!w) return []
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
      const id = nextTab++
      tabs.set(id, { id, drawing: resolve(drawing), win: winId })
      w.order.splice(Math.max(0, Math.min(index, w.order.length)), 0, id)
      if (front || w.front == null) w.front = id
      return id
    },
    // Closes a tab; answers its window and whether that window is now empty.
    closeTab(id) {
      const t = tabs.get(id)
      if (!t) return { win: null, emptied: false }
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
      if (t) win(t.win).front = id
    },
    focus(winId) {
      if (windows.has(winId)) focused = winId
    },
    // The board a tab shows has moved, been renamed or saved elsewhere.
    setDrawing(id, drawing) {
      const t = tabs.get(id)
      if (t) t.drawing = resolve(drawing)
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
    // The open tab whose board bears `name` (any case), other than `except`.
    named(name, except = null) {
      const key = String(name).toLowerCase()
      return [...tabs.values()].find((t) => t.id !== except && nameKey(t.drawing) === key) ?? null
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
    const c = await openCheck(reg, ask.board, same)
    if (c.open) {
      if (ask.front) reg.select(c.open.id)
      done.push({ board: c.open.drawing, did: ask.front ? 'front' : 'none' })
    } else if (c.clash) {
      done.push({ board: resolve(ask.board), did: 'clash', clash: c.clash.drawing })
    } else {
      await open(resolve(ask.board), { front: ask.front === true })
      done.push({ board: resolve(ask.board), did: ask.front ? 'opened in front' : 'opened behind' })
    }
  }
  return done
}

// ---- the boards open at the last quit ----

// The record of the boards open, kept in this machine's settings under
// `open` while the app runs, so that the next start finds them; it is not
// changed once quitting begins.
export function cleanOpenRecord(raw) {
  const boards = Array.isArray(raw?.boards) ? [...new Set(raw.boards.filter((b) => typeof b === 'string' && b))] : []
  const front = typeof raw?.front === 'string' && boards.includes(raw.front) ? raw.front : null
  return { boards, front }
}
export async function readOpenRecord() {
  return cleanOpenRecord((await loadSettings()).open)
}
export async function saveOpenRecord(record) {
  const r = cleanOpenRecord({ boards: record.boards.map((b) => (typeof b === 'string' ? b : b.board)), front: record.front })
  await updateSettings((s) => ({ ...s, open: r }))
}

// What opens at start, in one window and in this order: the boards open at
// the last quit that are still there, then the boards asked for to be shown
// while the app was not running; in front, the newest board asked for, else
// the one in front at the last quit. Only asks to be shown in front are
// taken. A board already listed (by whatever path) is passed over, and so is
// one of a name already listed. Answers `{ boards, front }`; with no boards,
// the app begins a new draft.
export async function startPlan({ record, asks = [], exists, same }) {
  const boards = []
  const add = async (p) => {
    const b = resolve(p)
    if (!(await exists(b))) return null
    for (const o of boards) if (o === b || (await same(o, b))) return o
    if (boards.some((o) => nameKey(o) === nameKey(b))) return null
    boards.push(b)
    return b
  }
  let front = null
  for (const b of record.boards) {
    const got = await add(b)
    if (got && record.front && resolve(record.front) === resolve(b)) front = got
  }
  for (const a of asks) {
    if (!a.front) continue
    const got = await add(a.board)
    if (got) front = got
  }
  return { boards, front: front ?? boards[0] ?? null }
}
