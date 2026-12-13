// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's main process: windows of tabs, one open board in each tab,
// and the File menu's commands on the board in front (new, open, save, save
// as, rename and move). Which boards are open where is kept in a registry
// (tabs.js); each board's work, front or not, is its slot's (slot.js); the
// board itself is read and written by board.js.
//
// Each window is a tab bar (a page of its own) above one view per tab; only
// the front tab's view is shown. A tab is dragged by following the pointer:
// let go over another window's tab bar it joins that window, over the window
// it came from it moves within the bar, and elsewhere it tears out into a
// window of its own. A view moves between windows without its page being
// reloaded. Under Wayland an app is not told where the pointer or its windows
// are, so there a tab is dragged with the system's drag and drop, and where
// it goes is decided by which tab bar or board page took the drop (tabdrop.js);
// a tab no surface took tears out into a window the system places.

import { app, BaseWindow, BrowserWindow, WebContentsView, ipcMain, dialog, Menu, shell, session, screen } from 'electron'
import { join, basename } from 'node:path'
import { watch, mkdirSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { VERSION } from './version.js'
import { ICON, setDockIcon } from './icon.js'
import { helpMenu } from './legal.js'
import { installAgentPlugin, registerAgentIpc, agentSetupMain, headlessRelaunch } from './agentSetup.js'
import { home, pairOf, isDraft, cleanName, drawingFor, readDrawing, listDrafts, occupant, removePair, exists, sameFile, saveAsTarget, draftsDir, movePair, DRAWING, SIDECAR } from './files.js'
import { loadSettings, updateSettings, noteRecent as recordRecent } from './settings.js'
import { createChime } from './chime.js'
import { createSoundSetting } from './soundsetting.js'
import { appMenu, fileMenuEnd } from './appmenu.js'
import { openSettingsWindow, fromSettingsWindow } from './settingswin.js'
import { attach, detach, attachmentsOf, moveAttachments, addFolder, removeFolder, newSessionBoard, newDraftPath } from './attachments.js'
import { runningSessions, sessionsDir, sessionLabel } from './sessions.js'
import { loadBoardSessions, loadAttachedNames } from './boardsessions.js'
import { moveRequests, writeAppMarker, clearAppMarkerSync, showDir, takeShowAsks } from './requests.js'
import { createRegistry, openCheck, openIfFree, openPlanned, settleEvery, createRecorder, clashMessage, renameRefusal, takeAsks, startPlan, readOpenRecord, saveOpenRecord, snapshotOf } from './tabs.js'
import { createSlot } from './slot.js'
import { saveViews, moveView, pruneViews } from './views.js'
import { createViewKeeper } from './viewkeeper.js'
import { DEFAULT_SIZE, recordBounds, windowOptions } from './windowplace.js'
import { dropOutcome, createDropTracker, DROP_WAIT_MS } from './tabdrop.js'
import { createMcpService } from './mcp/index.js'
import { ingestIncoming, ensureIncomingDir, incomingDir } from './incoming.js'

const isMac = process.platform === 'darwin'
// Under Wayland the positions an app is given are not real ones (found in
// trying tabs by hand, 2026-11-24), so a tab is dragged there with the
// system's drag and drop, decided by the surface that takes the drop.
const wayland = process.platform === 'linux' && (process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY)) && !process.argv.some((a) => /ozone-platform(-hint)?=x11/.test(a))
// Tells a board page's preload to take a dragged tab; src/preload/index.js
// names the same.
const SYSTEM_DRAG_ARG = '--koinographa-system-drag'
const FILTERS = [{ name: 'Boards (Excalidraw drawings)', extensions: ['excalidraw'] }]
const BAR = 34
const SIZE = DEFAULT_SIZE
// A moved, resized, maximised or full-screen window is recorded this long
// after the last change.
const WINDOW_RECORD_MS = 500
const PREVIEW_WIDTH = 240

const reg = createRegistry()
const wins = new Map() // window id → { win: BaseWindow, bar: WebContentsView, closing }
const views = new Map() // tab id → { view: WebContentsView, slot }
// Each board's last view, written a moment after it changes and when the board
// closes. A tab whose board is being renamed or moved waits (its name is held).
const viewKeeper = createViewKeeper({
  drawingOf: (tabId) => {
    const t = reg.tab(tabId)
    return t ? (t.reserved ? null : t.drawing) : undefined
  },
  save: saveViews,
})
let quitting = false
// Quitting has begun: every board is being settled, and no agent's ask is taken.
let ending = false

const viewOf = (tabId) => views.get(tabId)?.view ?? null
const slotOf = (tabId) => views.get(tabId)?.slot ?? null
const live = (wc) => wc && !wc.isDestroyed()
const sendTo = (tabId, channel, payload) => {
  const v = viewOf(tabId)
  if (v && live(v.webContents)) v.webContents.send(channel, payload)
}
// The tab of a board page that sent a message.
const tabOfSender = (sender) => {
  for (const [id, v] of views) if (v.view.webContents === sender) return id
  return null
}
const windowOfBar = (sender) => {
  for (const [id, w] of wins) if (w.bar.webContents === sender) return id
  return null
}
// The window a tab is in now, for its dialogs: a tab may have moved since
// the action began.
const windowOfTab = (tabId) => {
  const t = reg.tab(tabId)
  const w = t && wins.get(t.win)
  return w && !w.win.isDestroyed() ? w.win : null
}
// The tab in front of the window in use.
const current = () => reg.front()

// The recent list is kept in the settings; settings that cannot be read are
// left as they are, and the person told, without stopping what was asked.
const noteRecent = (path, opts, tabId = current()) => recordRecent(path, opts).catch((err) => sendTo(tabId, 'board:status', { text: err.message, error: true }))

// A message box on a window, or on its own when there is none.
const box = (win, options) => (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))

// ---- windows, tabs and their order ----

function layout(winId) {
  const w = wins.get(winId)
  if (!w || w.win.isDestroyed()) return
  const [width, height] = w.win.getContentSize()
  w.bar.setBounds({ x: 0, y: 0, width, height: BAR })
  const front = reg.frontOf(winId)
  for (const id of reg.tabsOf(winId)) {
    const v = viewOf(id)
    if (!v) continue
    v.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) })
    v.setVisible(id === front)
  }
}

// The sessions each board is attached to (board path to the sessions' names),
// for the dots on the tabs and the chip in each board's header; reloaded at
// every refresh and whenever the settings or a session's record change.
let attachedNow = new Map()
async function loadAttached() {
  attachedNow = await loadAttachedNames().catch(() => new Map())
}
// Tells each open board page what its chip says.
async function pushChips() {
  for (const id of reg.all().map((t) => t.id)) {
    const d = slotOf(id)?.drawing
    if (!d) continue
    const { text, names } = await loadBoardSessions(d).catch(() => ({ text: 'No session', names: [] }))
    sendTo(id, 'board:sessions', { text, names })
  }
}

function pushBar(winId) {
  const w = wins.get(winId)
  if (!w || !live(w.bar.webContents)) return
  const tabs = reg.tabsOf(winId).map((id) => ({ id, ...(slotOf(id)?.describe() ?? { name: '', draft: false }), sessions: attachedNow.get(slotOf(id)?.drawing) ?? [] }))
  w.bar.webContents.send('tabs:state', { tabs, front: reg.frontOf(winId), systemDrag: wayland })
}

function title(winId) {
  const w = wins.get(winId)
  if (!w || w.win.isDestroyed()) return
  const d = slotOf(reg.frontOf(winId))?.describe()
  w.win.setTitle(d ? (d.draft ? `${d.name} (not saved)` : d.name) : 'Koinographa')
  if (isMac) w.win.setRepresentedFilename(d && !d.draft ? d.path : '')
}

// What is kept of a window for the next start: its size and place when neither
// maximised nor in full screen (the size alone under Wayland, where the
// position it reports is not a real one), and whether it is maximised or in
// full screen. A state asked for at its opening is taken as the state until
// the window reports it, so that a record written meanwhile does not lose it.
function windowState(winId) {
  const w = wins.get(winId)
  if (!w || w.win.isDestroyed()) return {}
  try {
    return { bounds: recordBounds(w.win.getNormalBounds(), { wayland }), maximized: w.expect.maximized ?? w.win.isMaximized(), fullScreen: w.expect.fullScreen ?? w.win.isFullScreen() }
  } catch {
    return {}
  }
}

// The record the board tools read, and the record of the boards open kept
// for the next start, written one at a time whenever they have changed;
// neither is changed once quitting begins, so that the boards open then are
// opened again.
const record = createRecorder({
  snapshot: () => snapshotOf(reg, windowState),
  write: async (r) => {
    await writeAppMarker(r)
    await saveOpenRecord(r)
  },
  stopped: () => quitting,
})

// After any change to the tabs: every window laid out, its bar and title
// drawn, the records written and the menu built for the window in use.
async function refresh() {
  for (const id of reg.windowIds()) {
    layout(id)
    pushBar(id)
    title(id)
  }
  // The dots and the chips are filled when their data has been read, not before
  // the window is laid out.
  showAttached()
  await record()
  await buildMenu()
}

// Reads the attachments and draws the dots on the tabs and the headers' chips.
function showAttached() {
  return loadAttached()
    .then(() => {
      for (const id of reg.windowIds()) pushBar(id)
      return pushChips()
    })
    .catch(() => {})
}

function focusFront(winId) {
  const v = viewOf(reg.frontOf(winId))
  if (v && live(v.webContents)) v.webContents.focus()
}

// A window, with its tab bar and no tabs yet. `inactive` shows it without
// taking the focus, for a board an agent opened unasked.
function createWindow({ bounds = null, inactive = false, maximized = false, fullScreen = false } = {}) {
  const win = new BaseWindow({ ...SIZE, ...(bounds ?? {}), title: 'Koinographa', icon: ICON, backgroundColor: '#17181a', show: false })
  const bar = new WebContentsView({ webPreferences: { preload: join(__dirname, '../preload/tabbar.js'), contextIsolation: true, sandbox: true } })
  const id = reg.addWindow()
  // `expect`: a state asked for (maximised, full screen) that the window has not
  // yet reported, which `windowState` answers until it does.
  const w = { win, bar, closing: false, expect: {} }
  wins.set(id, w)
  const expecting = (key, events) => {
    w.expect[key] = true
    const done = () => {
      delete w.expect[key]
      clearTimeout(timer)
      for (const e of events) win.removeListener(e, done)
    }
    const timer = setTimeout(done, 3000)
    for (const e of events) win.on(e, done)
  }
  win.contentView.addChildView(bar)
  bar.webContents.on('did-finish-load', () => pushBar(id))
  guardPage(bar.webContents)
  watchEscape(bar.webContents)
  load(bar.webContents, 'tabbar.html')
  win.on('resize', () => layout(id))
  // The window's size, place and state are recorded a moment after the last
  // change. `move` is reported on every system; under Wayland none is.
  let geometry = null
  const geometryChanged = () => {
    clearTimeout(geometry)
    geometry = setTimeout(() => record().catch(() => {}), WINDOW_RECORD_MS)
  }
  for (const e of ['move', 'resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(e, geometryChanged)
  win.on('focus', () => {
    reg.focus(id)
    focusFront(id)
    refresh().catch(() => {})
  })
  // A window's boards are settled before it closes; the person may cancel.
  // On Linux, closing the last window quits, and the boards in it are
  // opened again at the next start.
  win.on('close', (e) => {
    if (w.closing || quitting) return
    e.preventDefault()
    if (!isMac && reg.windowIds().length === 1) return app.quit()
    if (reg.isClosing(id)) return
    // From now on no board is opened or moved into the window.
    reg.setClosing(id, true)
    command(async () => {
      // Whatever goes wrong in settling, the window can be closed again.
      let go = false
      try {
        go = await settleForClose(() => reg.tabsOf(id))
      } finally {
        if (!go) reg.setClosing(id, false)
      }
      if (!go) return
      w.closing = true
      if (!win.isDestroyed()) win.close()
    })
  })
  win.on('closed', () => {
    clearTimeout(geometry)
    for (const tabId of reg.tabsOf(id)) dropTab(tabId)
    if (live(bar.webContents)) bar.webContents.close()
    reg.removeWindow(id)
    wins.delete(id)
    refresh().catch(() => {})
  })
  layout(id)
  // Maximising a window not yet shown shows it, without the focus.
  if (maximized) {
    expecting('maximized', ['maximize', 'unmaximize'])
    win.maximize()
  }
  if (inactive) win.showInactive()
  else win.show()
  if (fullScreen) {
    expecting('fullScreen', ['enter-full-screen', 'leave-full-screen'])
    win.setFullScreen(true)
  }
  return id
}

// The page a view shows, from the dev server or the build.
function load(wc, page) {
  if (process.env.ELECTRON_RENDERER_URL) wc.loadURL(`${process.env.ELECTRON_RENDERER_URL}/${page}`)
  else wc.loadFile(join(__dirname, '../renderer', page))
}

// A link opens in the system's browser; a page never leaves the app.
function guardPage(wc) {
  const openLink = (url) => /^https?:/i.test(url) && shell.openExternal(url)
  wc.setWindowOpenHandler(({ url }) => (openLink(url), { action: 'deny' }))
  wc.on('will-navigate', (e, url) => {
    e.preventDefault()
    openLink(url)
  })
}

// ---- the sound for an agent's change to an open board ----

// One quiet period for the whole app. Whether the sound is on is read from the
// settings at the start and when the Settings window's switch is used; a board's
// page plays it, the one whose board the agent changed, in front or not.
const chime = createChime()
let soundOn = true
loadSettings().then((s) => (soundOn = s.sound), () => {})
function agentChanged(tabId) {
  chime.change(soundOn, () => sendTo(tabId, 'board:sound'))
}

// What the Settings window asks of the main process about it: a change is
// written, and takes effect at once.
const soundSetting = createSoundSetting({ load: loadSettings, update: updateSettings, applied: (on) => (soundOn = on) })

// Opens a tab for the board at `drawing` in window `winId`, in front unless
// `front` is false. The board's page lives in the tab for the tab's life.
function openTab(winId, drawing, { front = true } = {}) {
  // Not throttled when behind, so that its saves and agents' changes go on.
  // Under Wayland the page's preload takes a dragged tab (the system's drag).
  const view = new WebContentsView({ webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', additionalArguments: wayland ? [SYSTEM_DRAG_ARG] : [] } })
  view.setBackgroundColor('#17181a')
  const id = reg.addTab(winId, drawing, { front })
  const slot = createSlot(drawing, { send: (channel, payload) => live(view.webContents) && view.webContents.send(channel, payload), onAgentChange: () => agentChanged(id) })
  views.set(id, { view, slot })
  guardPage(view.webContents)
  watchEscape(view.webContents)
  wins.get(winId).win.contentView.addChildView(view)
  load(view.webContents, 'index.html')
  if (!isDraft(drawing)) app.addRecentDocument(drawing)
  noteRecent(drawing, undefined, id)
  return id
}

// A tab's board and page go (its board already settled).
function dropTab(tabId) {
  const v = views.get(tabId)
  if (!v) return
  views.delete(tabId)
  viewKeeper.forget(tabId)
  v.slot.close()
  const t = reg.tab(tabId)
  const w = t && wins.get(t.win)
  if (w && !w.win.isDestroyed()) w.win.contentView.removeChildView(v.view)
  if (live(v.view.webContents)) v.view.webContents.close()
}

// Moves a tab into window `toId` at `index`; within one window it reorders.
// A window left with no tabs closes.
function moveTab(tabId, toId, index) {
  const t = reg.tab(tabId)
  const to = wins.get(toId)
  if (!t || !to || reg.isClosing(toId)) return
  const fromId = t.win
  if (fromId !== toId) {
    wins.get(fromId)?.win.contentView.removeChildView(viewOf(tabId))
    to.win.contentView.addChildView(viewOf(tabId))
  }
  const { emptied } = reg.moveTab(tabId, toId, index)
  if (emptied) {
    const from = wins.get(fromId)
    from.closing = true
    from.win.close()
  }
  reg.focus(toId)
  to.win.focus()
  focusFront(toId)
  refresh().catch(() => {})
}

// The window in which a board is opened: the one in use, or a new one.
// A window being closed is passed over.
const targetWindow = ({ inactive = false } = {}) => reg.usableWindow() ?? createWindow({ inactive })

// ---- settling a board's held edits ----

// Before a board is closed, saved elsewhere, renamed or moved, or the app
// quits: its pending edits are written, and any held back are settled by the
// person, whose tab is brought to the front first. Answers whether the action
// may proceed.
function settle(tabId, { quitting: forQuit = false } = {}) {
  const slot = slotOf(tabId)
  if (!slot) return Promise.resolve(true)
  const name = () => slot.board.paths.name
  return slot.settle({
    ask: async (held) => {
      // The board asked about is brought to the front, and its window raised.
      reg.select(tabId)
      await refresh()
      const win = windowOfTab(tabId)
      if (win) {
        if (win.isMinimized()) win.restore()
        win.show()
        win.focus()
      }
      const parts = [held.drawing && 'drawing', held.sidecar && 'questions, notes or Review'].filter(Boolean).join(' and ')
      const r = await box(windowOfTab(tabId), {
        type: 'warning',
        buttons: ['Keep Mine', 'Discard', 'Cancel'],
        defaultId: 0,
        cancelId: 2,
        message: `Changes to ${name()} are not saved.`,
        detail: `The board's ${parts} changed on disk while you had changes not yet saved, or the file cannot be read, or your changes could not be written. Keep Mine writes yours over the copy on disk (never over a file that cannot be read); Discard drops yours and keeps the copy on disk; Cancel leaves both as they are.`,
      })
      return ['keep', 'discard', 'cancel'][r.response] ?? 'cancel'
    },
    unwritten: () => box(windowOfTab(tabId), { type: 'error', message: `Changes to ${name()} could not be written.`, detail: 'Nothing else was done; the board is still open, with your changes.' }),
    failed: async (err) => {
      if (!forQuit) {
        await box(windowOfTab(tabId), { type: 'error', message: `Changes to ${name()} could not be saved.`, detail: `${err.message}\n\nNothing else was done; the board is still open, with your changes.` })
        return false
      }
      const r = await box(windowOfTab(tabId), { type: 'error', buttons: ['Don’t Quit', 'Quit Anyway'], defaultId: 0, cancelId: 0, message: `Changes to ${name()} could not be saved.`, detail: `${err.message}\n\nQuit anyway? Changes not saved are lost.` })
      return r.response === 1
    },
  })
}

// Before boards are closed (a tab, a window, or every board at quitting):
// each takes no more agents' requests, is settled in turn with the person
// (the boards `tabs()` lists afresh are settled too, until none is new), and
// is then saved once more without asking, so that a change made in a page
// meanwhile is written. Answers whether they may close; when they may not,
// they take requests again.
async function settleForClose(tabs, opts) {
  const paused = new Set()
  const pause = async () => {
    for (const id of tabs()) {
      if (paused.has(id)) continue
      paused.add(id)
      await slotOf(id)?.pause()
    }
  }
  let go = false
  try {
    await pause()
    go = await settleEvery(tabs, async (id) => (await pause(), settle(id, opts)))
  } finally {
    // The boards that stay open take requests again, also when settling
    // failed; so does a tab dragged out of a closing window meanwhile.
    const listed = new Set(tabs())
    for (const id of paused) if (!go || !listed.has(id)) slotOf(id)?.resume()
  }
  if (!go) return false
  for (const id of tabs()) await slotOf(id)?.pending(null).catch(() => {})
  // The page may be gone by the time the board closes, so the views held for
  // these boards are written now.
  await viewKeeper.flush(tabs())
  return true
}

async function closeTab(tabId) {
  const t = reg.tab(tabId)
  if (!t || !(await settleForClose(() => (reg.tab(tabId) ? [tabId] : [])))) return
  if (!reg.tab(tabId)) return
  const winId = reg.tab(tabId).win
  dropTab(tabId)
  const { emptied } = reg.closeTab(tabId)
  if (emptied) {
    const w = wins.get(winId)
    w.closing = true
    w.win.close()
  }
  await refresh()
}

async function closeWindow() {
  const id = reg.focused()
  if (id != null) wins.get(id)?.win.close()
}

// ---- opening boards ----

// Opens a drawing, or the drawing beside a side-car, in a tab in front. A
// board open already is brought to the front; a board of the name of one open
// is opened only under another name, if the person renames it. A side-car
// with no drawing beside it is not a board, and is ignored.
async function openFile(path) {
  const drawing = await drawingFor(path)
  if (!drawing) return
  const c = await openCheck(reg, drawing, sameFile)
  if (c.open) return bringForward(c.open.id)
  try {
    await readDrawing(drawing)
  } catch (err) {
    if (err.code === 'ENOENT') await noteRecent(drawing, { remove: true })
    await box(windowOfTab(current()), { type: 'error', message: `${basename(drawing)} could not be opened.`, detail: err.code === 'ENOENT' ? 'It is no longer there.' : err.message })
    return refresh()
  }
  // Checked again at the moment of opening: an agent's board may have been
  // opened meanwhile. A board renamed to be opened is opened as any other.
  const r = await openIfFree(reg, drawing, { same: sameFile, open: (d) => openTab(targetWindow(), d) })
  if (r.open) return bringForward(r.open.id)
  if (r.clash) {
    const renamed = await renameToOpen(drawing, r.clash)
    return renamed ? openFile(renamed) : undefined
  }
  await refresh()
}

function bringForward(tabId) {
  reg.select(tabId)
  const winId = reg.tab(tabId).win
  reg.focus(winId)
  wins.get(winId)?.win.focus()
  focusFront(winId)
  return refresh()
}

// A board of the name of an open board: the person is told where the open
// one is, and renames the one being opened, in its own folder, or cancels.
// Answers its new place, or null.
async function renameToOpen(drawing, clash) {
  const parent = windowOfTab(current())
  const m = clashMessage(drawing, clash)
  const r = await box(parent, { type: 'warning', buttons: ['Rename…', 'Cancel'], defaultId: 0, cancelId: 1, message: m.message, detail: m.detail })
  if (r.response !== 0) return null
  const p = pairOf(drawing)
  for (;;) {
    const s = await (parent ? dialog.showSaveDialog(parent, renameOptions(p)) : dialog.showSaveDialog(renameOptions(p)))
    if (s.canceled || !s.filePath) return null
    const n = cleanName(basename(s.filePath).replace(/\.excalidraw$/i, ''))
    if (!n) {
      await box(parent, { type: 'warning', message: 'A name cannot be empty, begin with a full stop, or contain / \\ or :.' })
      continue
    }
    const target = join(p.dir, `${n}${DRAWING}`)
    const refusal = renameRefusal(reg, null, n)
    if (refusal) {
      await box(parent, { type: 'warning', message: refusal })
      continue
    }
    const there = await occupant(target, { from: drawing })
    if (there === 'board') {
      await box(parent, { type: 'warning', message: `A board named ${n} is already in ${p.dir}.`, detail: 'Choose another name.' })
      continue
    }
    if (there === 'stray' && !(await strayAllowed(target, parent))) continue
    try {
      await movePair(drawing, target, { replaceStray: there === 'stray' })
    } catch (err) {
      await box(parent, { type: 'error', message: `${p.name} could not be renamed.`, detail: err.message })
      return null
    }
    await noteRecent(drawing, { remove: true })
    await follow(drawing, target, null)
    return target
  }
}
const renameOptions = (p) => ({ title: `Rename ${p.name} To Open It`, buttonLabel: 'Rename and Open', defaultPath: join(p.dir, `${p.name} 2${DRAWING}`), filters: FILTERS, properties: ['showOverwriteConfirmation'] })

// The names of the boards open: a new draft open in a tab has no file until
// its first change, so drafts are numbered against these too.
const openNames = () => reg.all().map((t) => pairOf(t.drawing).name)

const newBoard = async () => {
  for (;;) {
    const r = await openIfFree(reg, await newDraftPath('Untitled', { taken: openNames() }), { same: sameFile, open: (d) => openTab(targetWindow(), d) })
    if (r.opened != null) break
  }
  await refresh()
}

async function openDialog() {
  const r = await dialog.showOpenDialog(windowOfTab(current()) ?? undefined, { title: 'Open Board', filters: FILTERS, properties: ['openFile'] })
  if (!r.canceled && r.filePaths[0]) await openFile(r.filePaths[0])
}

// Asks whether a side-car left without its drawing, where the board is to be
// written, may be replaced by the board's own.
async function strayAllowed(target, parent) {
  const { name, dir } = pairOf(target)
  const r = await box(parent, {
    type: 'question',
    buttons: ['Replace', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: `${name}${SIDECAR} is already in ${dir}, with no drawing beside it.`,
    detail: "It is a side-car left behind by another board. Replace it with this board's?",
  })
  return r.response === 0
}

// ---- the File menu's commands on the board in front ----

// Save: a board in a folder of the person's is saved as it changes, so Save
// only makes sure every change is written; a new board is saved as.
async function save(tabId) {
  const slot = slotOf(tabId)
  if (!slot) return
  if (isDraft(slot.drawing)) return saveAs(tabId)
  const held = await slot.pending(null)
  if (held.drawing || held.sidecar) sendTo(tabId, 'board:status', { text: 'Not saved: the board changed on disk while you had changes, or one of its files cannot be read or written; the notice above the board says which. You are asked about your changes before the board is closed or left.', error: true })
  else sendTo(tabId, 'board:status', 'Saved.')
}

// Save As: the board written as a new pair, which the tab then shows. A
// draft, saved, leaves Koinographa's folder. Any name may be chosen that no
// other open board bears: boards in different folders may bear one name, as
// files may, but only one board of a name is open at a time.
async function saveAs(tabId) {
  const slot = slotOf(tabId)
  if (!slot) return
  const p = slot.board.paths
  const draft = isDraft(p.drawing)
  const parent = windowOfTab(tabId)
  const r = await dialog.showSaveDialog(parent, {
    title: draft ? 'Save Board' : 'Save Board As',
    defaultPath: join(draft ? app.getPath('documents') : p.dir, `${p.name}${DRAWING}`),
    filters: FILTERS,
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  })
  if (r.canceled || !r.filePath) return
  const { target, appended } = saveAsTarget(r.filePath)
  if (target === p.drawing || (await sameFile(target, p.drawing))) return draft ? undefined : save(tabId)
  const refusal = renameRefusal(reg, tabId, pairOf(target).name)
  if (refusal) return void (await box(windowOfTab(tabId), { type: 'warning', message: refusal }))
  const there = await occupant(target)
  // A board there under the name chosen: the save dialog asked already whether
  // to replace it; under the name with the extension added, it did not.
  if (there === 'board' && appended && !(await boardReplaceAllowed(target, windowOfTab(tabId)))) return
  if (there === 'stray' && !(await strayAllowed(target, windowOfTab(tabId)))) return
  if (!(await settle(tabId))) return
  // Checked again, and the name held, at the moment of saving.
  if (!(await nameStillFree(tabId, pairOf(target).name))) return
  try {
    const { warning, base } = await slot.board.saveAs(target)
    // A draft's side-car that could not be read was carried to the new place.
    if (draft) {
      await removePair(p.drawing)
      await noteRecent(p.drawing, { remove: true }, tabId)
      // A draft saved elsewhere takes its attachments and waiting requests.
      await follow(p.drawing, target, tabId)
    } else {
      // The board stays where it was; the new one is given its view as well,
      // and the old one's is brought up to date.
      const latest = viewKeeper.latest(tabId)
      try {
        if (latest) await saveViews([[p.drawing, latest]])
        await moveView(p.drawing, target, { keep: true, latest })
        viewKeeper.carried(tabId, latest)
      } catch {}
    }
    await placed(tabId, target, warning, base)
  } finally {
    reg.release(tabId)
  }
}

// The name a tab's board is to take, checked again just before the files are
// written and then held for it until the action ends: answers false, having
// told the person, when another open board has taken it meanwhile.
async function nameStillFree(tabId, name) {
  const refusal = renameRefusal(reg, tabId, name)
  if (refusal) {
    await box(windowOfTab(tabId), { type: 'warning', message: refusal })
    return false
  }
  reg.reserve(tabId, name)
  return true
}

async function boardReplaceAllowed(target, parent) {
  const { name, dir } = pairOf(target)
  const r = await box(parent, {
    type: 'warning',
    buttons: ['Replace', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: `A board named ${name} is already in ${dir}.`,
    detail: 'Replace it with this board? Its drawing and side-car are both replaced.',
  })
  return r.response === 0
}

// Rename and Move To: both files go, or neither. A name another open board
// bears is refused.
async function relocate(tabId, target) {
  const slot = slotOf(tabId)
  if (!slot) return { error: null }
  const from = slot.drawing
  const to = pairOf(target)
  if (to.drawing === from) return {}
  const refusal = renameRefusal(reg, tabId, to.name)
  if (refusal) {
    await box(windowOfTab(tabId), { type: 'warning', message: refusal })
    return { error: refusal }
  }
  const there = await occupant(to.drawing, { from })
  if (there === 'board') {
    const message = `A board named ${to.name} is already in ${to.dir}.`
    await box(windowOfTab(tabId), { type: 'warning', message, detail: 'Choose another name or folder.' })
    return { error: message }
  }
  if (there === 'stray' && !(await strayAllowed(to.drawing, windowOfTab(tabId)))) return { error: null }
  if (!(await settle(tabId))) return { error: null }
  if (!(await nameStillFree(tabId, to.name))) return { error: renameRefusal(reg, tabId, to.name) }
  try {
    let warning, base
    try {
      ;({ warning, base } = await slot.board.moveTo(to.drawing, { replaceStray: there === 'stray' }))
    } catch (err) {
      await box(windowOfTab(tabId), { type: 'error', message: `The board could not be moved to ${to.dir}.`, detail: err.message })
      return { error: err.message }
    }
    await noteRecent(from, { remove: true }, tabId)
    await follow(from, to.drawing, tabId)
    await placed(tabId, to.drawing, warning, base)
    return {}
  } finally {
    reg.release(tabId)
  }
}

// After Save As, Rename or Move To: the board's new place is shown in its
// tab, with the hash of its drawing there for the page's next save, and a
// failure to make its derived files there is reported.
async function placed(tabId, target, warning = null, base = null) {
  if (!isDraft(target)) app.addRecentDocument(target)
  await noteRecent(target, undefined, tabId)
  reg.setDrawing(tabId, target)
  const slot = slotOf(tabId)
  slot?.moved()
  sendTo(tabId, 'board:placed', { ...slot?.describe(), base })
  if (warning) sendTo(tabId, 'board:status', { text: warning, error: true })
  await refresh()
}

// A board's attachments, the requests waiting for it and its view follow it to
// its new place. A failure is reported, not taken for a failure of the move;
// the view is moved on its own, so that settings that cannot be read do not
// keep it behind.
async function follow(from, to, tabId) {
  const told = async (what, err) => {
    const text = `The board moved, but its ${what} could not follow it: ${err.message}`
    if (tabId != null) sendTo(tabId, 'board:status', { text, error: true })
    else await box(windowOfTab(current()), { type: 'warning', message: text })
  }
  try {
    await moveAttachments(from, to)
    await moveRequests(from, to)
  } catch (err) {
    await told('attachments or waiting requests', err)
  }
  try {
    // The view taken at the moment of the move; one reported meanwhile stays to be written.
    const latest = tabId != null ? viewKeeper.latest(tabId) : null
    await moveView(from, to, { latest })
    if (tabId != null) viewKeeper.carried(tabId, latest)
  } catch (err) {
    await told('view', err)
  }
}

async function rename(tabId, name) {
  const slot = slotOf(tabId)
  const n = cleanName(name)
  if (!slot) return { error: null }
  if (!n) return { error: 'A name cannot be empty, begin with a full stop, or contain / \\ or :.' }
  return relocate(tabId, join(slot.board.paths.dir, `${n}${DRAWING}`))
}

async function moveDialog(tabId) {
  const slot = slotOf(tabId)
  if (!slot) return
  const p = slot.board.paths
  const r = await dialog.showOpenDialog(windowOfTab(tabId), { title: `Move ${p.name} To`, buttonLabel: 'Move Here', defaultPath: isDraft(p.drawing) ? app.getPath('documents') : p.dir, properties: ['openDirectory', 'createDirectory'] })
  if (!r.canceled && r.filePaths[0]) await relocate(tabId, join(r.filePaths[0], `${p.name}${DRAWING}`))
}

// ---- the agents' side ----

// The boards agents asked for are opened: in a tab in front for a change the
// person asked for, in a tab behind otherwise; a board open behind is brought
// to the front of its window for a change the person asked for. Asks arriving
// while some are being taken are taken in another pass. They are taken
// beside the menu's commands, not after them, so that a dialog the person
// has open does not hold an agent's change; but not before the boards of the
// last quit are opened at start, nor once quitting begins.
let showing = null
let showAgain = false
let launched = false
function showAsked() {
  if (!launched || quitting || ending) return Promise.resolve()
  if (showing) {
    showAgain = true
    return showing
  }
  showing = (async () => {
    do {
      showAgain = false
      const asks = await takeShowAsks()
      if (!asks.length) continue
      await takeAsks(reg, asks, { same: sameFile, exists, open: async (drawing, { front }) => openTab(targetWindow({ inactive: !front }), drawing, { front }) })
      await refresh()
      // The keys go to the tab now in front of the window in use.
      const w = reg.focused()
      if (w != null && wins.get(w)?.win.isFocused()) focusFront(w)
    } while (showAgain)
  })().finally(() => {
    showing = null
  })
  return showing
}

async function watchShowAsks() {
  try {
    await mkdir(showDir(), { recursive: true })
    const w = watch(showDir(), () => showAsked().catch(() => {}))
    w.on('error', () => {})
  } catch {}
}

// ---- attachments, in the Board menu ----

async function toggleSession(tabId, id) {
  const p = slotOf(tabId)?.drawing
  if (!p) return
  if ((await attachmentsOf(p)).some((a) => a.session === id)) await detach({ board: p, session: id })
  else await attach({ board: p, session: id })
  await refresh()
}

// An ordinary numbered draft ("Untitled 2"), attached to the session, in a tab in front.
async function newBoardFor(r) {
  await openIfFree(reg, await newSessionBoard({ session: r.id, taken: openNames() }), { same: sameFile, open: (d) => openTab(targetWindow(), d) })
  await refresh()
}

async function addFolderDialog() {
  const parent = windowOfTab(current())
  const opts = { title: 'Add a Folder Where Boards Are Kept', buttonLabel: 'Add', properties: ['openDirectory'] }
  const r = await (parent ? dialog.showOpenDialog(parent, opts) : dialog.showOpenDialog(opts))
  if (!r.canceled && r.filePaths[0]) await addFolder(r.filePaths[0])
  await refresh()
}

async function boardMenu(currentPath) {
  const s = await loadSettings()
  const sessions = await runningSessions().catch(() => [])
  const attached = currentPath ? s.attachments.filter((a) => a.board === currentPath) : []
  const none = (label) => [{ label, enabled: false }]
  const labelOf = (id) => {
    const r = sessions.find((x) => x.id === id)
    return r ? sessionLabel(r) : `${id.slice(0, 8)} (not running)`
  }
  return {
    label: 'Board',
    submenu: [
      {
        label: 'Attach to Session',
        enabled: Boolean(currentPath),
        submenu: sessions.length ? sessions.map((r) => ({ label: sessionLabel(r), type: 'checkbox', checked: attached.some((a) => a.session === r.id), click: () => command(() => toggleSession(current(), r.id)) })) : none('No session is running'),
      },
      {
        label: 'Detach',
        enabled: attached.length > 0,
        submenu: attached.length ? attached.map((a) => ({ label: `From Session ${labelOf(a.session)}`, click: () => command(() => toggleSession(current(), a.session)) })) : none('Not attached'),
      },
      { type: 'separator' },
      { label: 'New Board for Session', submenu: sessions.length ? sessions.map((r) => ({ label: sessionLabel(r), click: () => command(() => newBoardFor(r)) })) : none('No session is running') },
      { type: 'separator' },
      {
        label: 'Folders Where Boards Are Kept',
        submenu: [
          ...(s.folders.length ? s.folders.map((f) => ({ label: f, enabled: false })) : none('None yet')),
          { type: 'separator' },
          { label: 'Add Folder…', click: () => command(addFolderDialog) },
          { label: 'Remove Folder', enabled: s.folders.length > 0, submenu: s.folders.length ? s.folders.map((f) => ({ label: f, click: () => command(async () => (await removeFolder(f), refresh())) })) : none('None') },
        ],
      },
    ],
  }
}

// The menu follows the sessions as they start and end, and the drafts an
// agent makes. It is rebuilt only when the list of running sessions or of
// drafts has changed, not at every write in those folders (a session's
// record at the end of each turn, a draft's autosave), so that a menu the
// person has open is not closed under them.
const homeWatchers = []
let menuSignature = null
async function menuInputs() {
  const sessions = await runningSessions().catch(() => [])
  return JSON.stringify([sessions.map((r) => [r.id, sessionLabel(r)]), await listDrafts(), [...(await loadAttachedNames().catch(() => new Map()))]])
}
async function watchHome() {
  menuSignature = await menuInputs()
  let timer = null
  const later = (_event, name) => {
    if (name && (name.startsWith('.') || !/\.(json|excalidraw)$/.test(name))) return
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const sig = await menuInputs()
      if (sig === menuSignature) return
      menuSignature = sig
      buildMenu().catch(() => {})
      // An attachment or a title changed elsewhere (an agent, a hook).
      showAttached()
    }, 500)
  }
  for (const d of [sessionsDir(), draftsDir(), home()]) {
    try {
      await mkdir(d, { recursive: true })
      const w = watch(d, later)
      w.on('error', () => {})
      homeWatchers.push(w)
    } catch {}
  }
}

// The sessions the plugin's hooks report (incoming.js): read at start, as
// they appear, and at every sweep, since file events can be missed.
const ingest = () => ingestIncoming().catch(() => {})
async function watchIncoming() {
  try {
    await ensureIncomingDir()
    const w = watch(incomingDir(), (_event, name) => {
      if (!name || !name.startsWith('.')) ingest()
    })
    w.on('error', () => {})
    homeWatchers.push(w)
  } catch {}
  await ingest()
}

// The board tools' server (mcp/index.js), started at launch and stopped at
// quitting. A port taken by another program is told to the person once; the
// app then carries on without the tools.
const mcp = createMcpService({ version: VERSION, log: (line) => console.log(`[koinographa mcp] ${line}`) })
async function startMcp() {
  const s = await mcp.start()
  if (s.running || !s.error) return
  await dialog.showMessageBox({
    type: 'warning',
    message: 'The board tools are not available.',
    detail: `Koinographa serves its board tools to agents at ${s.url}, but ${s.error}. Boards open and work as usual; agents cannot read or change them, and the watcher does not wake their sessions, until the port is free and Koinographa is started again.`,
  })
}

// The menu's commands run one at a time; a failure is shown, not lost.
let commands = Promise.resolve()
function command(fn) {
  const result = commands.then(fn)
  commands = result.catch((err) => dialog.showErrorBox('Koinographa', err.message))
  return result
}

// The front tab's page, for the View menu.
const frontContents = () => {
  const v = viewOf(current())
  return v && live(v.webContents) ? v.webContents : null
}
const focusedWindow = () => wins.get(reg.focused())?.win ?? null

// The menu acts on the board in front of the window in use, as it is when
// the menu is built; a command chosen acts on that tab.
let menuBuild = 0
async function buildMenu() {
  const n = ++menuBuild
  const { recent } = await loadSettings()
  const tabId = current()
  const slot = slotOf(tabId)
  const currentPath = slot?.drawing ?? null
  const items = []
  for (const p of recent) if (p !== currentPath && !isDraft(p) && (await exists(p))) items.push({ label: p, click: () => command(() => openFile(p)) })
  const drafts = (await listDrafts()).filter((p) => p !== currentPath)
  if (drafts.length) {
    if (items.length) items.push({ type: 'separator' })
    items.push({ label: 'Drafts', enabled: false }, ...drafts.map((p) => ({ label: pairOf(p).name, click: () => command(() => openFile(p)) })))
  }
  if (!items.length) items.push({ label: 'None', enabled: false })
  const draft = currentPath ? isDraft(currentPath) : true
  const has = Boolean(slot)
  const boardItems = await boardMenu(currentPath)
  // A build begun later has the menu; this one, made from an earlier state, is dropped.
  if (n !== menuBuild) return
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [appMenu(app.name, openSettingsWindow)] : []),
      {
        label: 'File',
        submenu: [
          { label: 'New Board', accelerator: 'CmdOrCtrl+N', click: () => command(newBoard) },
          { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => command(openDialog) },
          { label: 'Open Recent', submenu: items },
          { type: 'separator' },
          { label: 'Save', accelerator: 'CmdOrCtrl+S', enabled: has, click: () => command(() => save(current())) },
          { label: 'Save As…', accelerator: 'Shift+CmdOrCtrl+S', enabled: has, click: () => command(() => saveAs(current())) },
          { label: 'Rename…', enabled: has, click: () => sendTo(current(), 'board:rename-prompt') },
          { label: 'Move To…', enabled: has, click: () => command(() => moveDialog(current())) },
          { type: 'separator' },
          { label: isMac ? 'Show in Finder' : 'Show in the File Manager', enabled: !draft, click: () => shell.showItemInFolder(currentPath) },
          { type: 'separator' },
          { label: 'Close Tab', accelerator: 'CmdOrCtrl+W', enabled: has, click: () => command(() => closeTab(current())) },
          { label: 'Close Window', accelerator: 'Shift+CmdOrCtrl+W', enabled: reg.focused() != null, click: () => closeWindow() },
          ...fileMenuEnd(isMac, openSettingsWindow),
        ],
      },
      { role: 'editMenu' },
      boardItems,
      {
        label: 'View',
        submenu: [
          { label: 'Toggle Full Screen', accelerator: isMac ? 'Ctrl+Cmd+F' : 'F11', click: () => focusedWindow()?.setFullScreen(!focusedWindow().isFullScreen()) },
          { type: 'separator' },
          { label: 'Toggle Developer Tools', accelerator: isMac ? 'Alt+Cmd+I' : 'Ctrl+Shift+I', click: () => frontContents()?.toggleDevTools() },
        ],
      },
      { label: 'Window', submenu: [{ label: 'Minimize', accelerator: 'CmdOrCtrl+M', click: () => focusedWindow()?.minimize() }, ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [])] },
      helpMenu(isMac),
    ]),
  )
}

// ---- dragging tabs ----

// A drag in progress: the tab, the small window with a picture of its page
// that follows the pointer, the bar it is over, and the timer that follows it.
let drag = null

const inside = (p, b) => p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
// The window whose tab bar is under a point of the screen, the drag's own first.
function barAt(point, firstId) {
  const ids = reg.windowIds().sort((a, b) => (b === firstId) - (a === firstId))
  return (
    ids.find((id) => {
      const w = wins.get(id)
      if (!w || w.win.isDestroyed()) return false
      const c = w.win.getContentBounds()
      return inside(point, { x: c.x, y: c.y, width: c.width, height: BAR })
    }) ?? null
  )
}
// The window under a point of the screen, the drag's own first.
const windowAt = (point, firstId) =>
  reg
    .windowIds()
    .sort((a, b) => (b === firstId) - (a === firstId))
    .find((id) => inside(point, wins.get(id).win.getBounds())) ?? null

// Ends the drag in progress, if any, without moving its tab: the timer
// stops, the bar it was over is no longer outlined, and its picture goes.
function stopDrag({ dropped = false } = {}) {
  const d = drag
  drag = null
  if (!d) return null
  clearInterval(d.timer)
  const w = wins.get(d.over)
  if (w && live(w.bar.webContents)) w.bar.webContents.send('tabs:hover', dropped ? 'drop' : false)
  // The picture stays a moment, so that a new window is seen to take its place.
  if (d.preview) setTimeout(() => !d.preview.isDestroyed() && d.preview.destroy(), 60)
  return d
}

// A drag given up (Escape, or the pointer taken away): nothing moves.
function dragCancel(tabId) {
  stopDrag()
  const t = reg.tab(tabId)
  if (t) focusFront(t.win)
}
const previewPlace = (point) => ({ x: Math.round(point.x - PREVIEW_WIDTH / 2), y: Math.round(point.y - 11) })

async function dragStart(tabId) {
  if (drag || wayland || !reg.tab(tabId)) return
  const d = (drag = { tabId, preview: null, over: null, size: null, timer: null })
  // The tab dragged is brought to the front, so that its page can be pictured.
  reg.select(tabId)
  await refresh()
  if (drag !== d) return
  d.timer = setInterval(() => dragStep(screen.getCursorScreenPoint()), 16)
  const image = await viewOf(tabId)
    ?.webContents.capturePage()
    .catch(() => null)
  if (drag !== d) return
  const size = image?.getSize() ?? { width: 0, height: 0 }
  const height = size.width ? Math.round((PREVIEW_WIDTH * size.height) / size.width) : 150
  const picture = size.width ? image.resize({ width: PREVIEW_WIDTH * 2 }).toDataURL() : ''
  d.size = { width: PREVIEW_WIDTH, height: height + 22 }
  const preview = new BrowserWindow({ ...d.size, show: false, frame: false, alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, hasShadow: true, webPreferences: { sandbox: true, contextIsolation: true } })
  preview.setIgnoreMouseEvents(true)
  if (isMac) preview.setOpacity(0.85)
  const name = (slotOf(tabId)?.describe().name ?? '').replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))
  await preview.loadURL('data:text/html,' + encodeURIComponent(`<!doctype html><meta charset=utf-8><body style="margin:0;overflow:hidden;background:#1b1c1f;color:#d8d4c8;font:12px Helvetica,Arial,sans-serif"><div style="height:22px;line-height:22px;padding:0 8px">${name}</div>${picture ? `<img src="${picture}" style="display:block;width:100%">` : ''}`))
  if (drag !== d) return preview.destroy()
  d.preview = preview
}

function dragStep(point) {
  const d = drag
  if (!d) return
  // The tab, or its window, closed under the drag: the drag ends.
  const t = reg.tab(d.tabId)
  if (!t || !wins.has(t.win)) return void stopDrag()
  const over = barAt(point, t.win)
  if (over !== d.over) {
    const was = wins.get(d.over)
    if (was && live(was.bar.webContents)) was.bar.webContents.send('tabs:hover', false)
    d.over = over
    d.x = null
    // The tab's own bar follows its pointer itself (true: only outlined).
    if (over === t.win && live(wins.get(over).bar.webContents)) wins.get(over).bar.webContents.send('tabs:hover', true)
  }
  // A bar another window's tab is over learns where, to open a gap there.
  const now = over !== t.win ? wins.get(over) : null
  if (now && live(now.bar.webContents)) {
    const x = Math.round(point.x - now.win.getContentBounds().x)
    if (x !== d.x) now.bar.webContents.send('tabs:hover', { x })
    d.x = x
  }
  if (!d.preview || d.preview.isDestroyed()) return
  if (over != null) {
    if (d.preview.isVisible()) d.preview.hide()
    return
  }
  d.preview.setBounds({ ...previewPlace(point), ...d.size })
  if (!d.preview.isVisible()) d.preview.showInactive()
}

// The drag ends. `index` is the place in the tab's own bar where the pointer
// was let go, or null when it was let go off that bar.
async function dragEnd(tabId, index) {
  // Whatever becomes of the tab, the drag's timer and picture end first. The
  // bar it was over keeps its gap until the new order is drawn.
  const d = stopDrag({ dropped: true })
  const t = reg.tab(tabId)
  if (!t || !wins.has(t.win)) return
  const point = screen.getCursorScreenPoint()
  const own = t.win
  const over = Number.isInteger(index) ? own : barAt(point, own)
  if (over === own && Number.isInteger(index)) moveTab(tabId, own, index)
  else if (over != null) {
    const w = wins.get(over)
    const x = point.x - w.win.getContentBounds().x
    const at = await w.bar.webContents.executeJavaScript(`indexAt(${Number(x)})`).catch(() => Infinity)
    moveTab(tabId, over, Number.isInteger(at) ? at : Infinity)
  } else {
    const under = windowAt(point, own)
    if (under === own) {
      // Let go over its own window's board: nothing moves.
      focusFront(own)
    } else if (under != null) moveTab(tabId, under, Infinity)
    else tearOut(tabId, point, d?.size ? { ...previewPlace(point), ...d.size } : null)
  }
}

// A tab let go where no window of the app is: a window of its own, starting
// at the picture's place and growing to full size. A window's only tab moves
// the window instead. With no point (under Wayland) the system places the new
// window, and a window's only tab leaves its window where it is.
function tearOut(tabId, point = null, startAt = null) {
  const t = reg.tab(tabId)
  const from = wins.get(t.win)
  const position = point && { x: Math.round(point.x - 120), y: Math.round(point.y - BAR / 2) }
  if (reg.tabsOf(t.win).length === 1) {
    if (position) from.win.setPosition(position.x, position.y)
    return
  }
  const id = createWindow({ bounds: startAt ?? position })
  moveTab(tabId, id, 0)
  if (startAt) wins.get(id).win.setBounds({ x: startAt.x, y: startAt.y, ...SIZE }, true)
}

// ---- the system's drag, under Wayland ----

// The system carries the drag between windows; each window's tab bar and
// each board's page reports a drop of a tab on it, and the tab bar the drag
// began in reports its end.
const dropped = createDropTracker()

// Carries out what dropOutcome answers for tab `tabId`, `drop` being the
// surface that took it or null.
function settleDrop(tabId, drop) {
  const t = reg.tab(tabId)
  if (!t || !wins.has(t.win)) return
  const out = dropOutcome({ from: t.win, drop, alone: reg.tabsOf(t.win).length === 1 })
  if (out.move) moveTab(tabId, out.move.win, out.move.index)
  else if (out.tearOut) tearOut(tabId)
  else focusFront(t.win)
}

// A surface took the tab: it goes there at once. A drop is taken only for a
// tab whose drag is open and not yet taken.
function dropTaken(tabId, drop) {
  if (!reg.tab(tabId) || !wins.has(drop.win) || !dropped.took(tabId)) return
  settleDrop(tabId, drop)
}

// The drag of `token` ended. A drop may be reported just after the end, so
// the main process waits a moment; a tab no surface took by then is torn out,
// unless the tab is being dragged again.
function systemDragEnd(tabId, token) {
  setTimeout(() => {
    const outcome = dropped.ended(tabId, token)
    if (outcome === 'untaken') settleDrop(tabId, null)
    else if (outcome === 'cancelled') {
      // Given up with Escape: the tab stays where it was.
      const t = reg.tab(tabId)
      if (t && wins.has(t.win)) focusFront(t.win)
    }
  }, DROP_WAIT_MS)
}

// Under Wayland, a drag given up with Escape reaches the app as one let go
// where no surface took it, so the key is what tells them apart: GNOME
// consumes its press, and its release reaches the focused page of the app
// (64 to 95 ms after the drag's end, by trial), where this listener saw it;
// the tab bar's own key listeners, logged in the trial, did not (the bar did
// not have the focus). The key is not stopped: Escape keeps its other uses.
// See docs/tabs-under-wayland.md, "Escape, 2026-12-09".
function watchEscape(contents) {
  if (!wayland) return
  contents.on('before-input-event', (_e, input) => {
    if (input.key === 'Escape') dropped.cancelled()
  })
}

// ---- the pages' messages ----

// The board works without a network: its fonts are the app's own, and nothing
// is fetched from elsewhere.
function refuseNetwork() {
  const dev = process.env.ELECTRON_RENDERER_URL
  session.defaultSession.webRequest.onBeforeRequest((details, done) => {
    const u = details.url
    const ok = u.startsWith('file:') || u.startsWith('devtools:') || u.startsWith('data:') || u.startsWith('blob:') || (dev && u.startsWith(dev))
    done({ cancel: !ok })
  })
}

function registerIpc() {
  // The Settings window's own page only.
  ipcMain.handle('settings:get', (e) => (fromSettingsWindow(e.sender) ? soundSetting.get() : null))
  ipcMain.handle('settings:set-sound', async (e, on) => {
    if (!fromSettingsWindow(e.sender)) return null
    const r = await soundSetting.set(on)
    if (r.error) dialog.showErrorBox('Koinographa', r.error)
    return r
  })
  // A write is taken only from a tab's page of its present generation.
  const slotFor = (e) => slotOf(tabOfSender(e.sender))
  const write = (e, token, fn) => {
    const slot = slotFor(e)
    return slot && slot.admits(token) ? fn(slot) : Promise.reject(new Error('This page no longer shows that board; the change was not written.'))
  }
  // The board as the page opens it, with the view it was left in.
  ipcMain.handle('board:open', async (e) => (await slotFor(e)?.open()) ?? null)
  // The page reports where its board is looked at, as it changes.
  ipcMain.on('board:view', (e, token, view) => {
    const tabId = tabOfSender(e.sender)
    if (tabId != null && slotOf(tabId)?.admits(token)) viewKeeper.report(tabId, view)
  })
  ipcMain.handle('board:save', (e, token, scene, opts) => write(e, token, (s) => s.board.save(scene, { force: opts?.force === true })))
  ipcMain.handle('board:reload', (e, token) => write(e, token, (s) => s.board.reload()))
  ipcMain.handle('board:set-state', (e, token, next) => write(e, token, (s) => s.board.setState(next ?? {})))
  ipcMain.handle('board:settle-sidecar', (e, token, choice) => write(e, token, (s) => s.board.settleSidecar(choice === 'keep' ? 'keep' : 'reload')))
  ipcMain.handle('board:picture', (e, token, qid, bytes) => {
    const s = slotFor(e)
    return s && s.admits(token) ? s.board.picture(qid, bytes) : null
  })
  ipcMain.handle('board:ready', (e, token) => {
    slotFor(e)?.markReady(token)
    return null
  })
  ipcMain.handle('board:request-done', (e, token, seq, result) => slotFor(e)?.requestDone(token, seq, result))
  ipcMain.handle('board:rename', (e, token, name) => {
    const tabId = tabOfSender(e.sender)
    return write(e, token, () => command(() => rename(tabId, name)))
  })
  // The header's chip: the sessions of the page's board, to attach to or detach
  // from by the Board menu's own path (toggleSession).
  ipcMain.handle('board:sessions', async (e) => {
    const d = slotFor(e)?.drawing
    return d ? loadBoardSessions(d) : { attached: [], others: [], text: 'No session', names: [] }
  })
  ipcMain.handle('board:session-toggle', async (e, id) => {
    const tabId = tabOfSender(e.sender)
    if (typeof id !== 'string') return null
    await command(() => toggleSession(tabId, id))
    const d = slotOf(tabId)?.drawing
    return d ? loadBoardSessions(d) : null
  })
  ipcMain.handle('board:flushed', (e, report) => slotFor(e)?.flushed(report))
  // The tab bars.
  ipcMain.on('tabs:select', (e, id) => {
    const winId = windowOfBar(e.sender)
    if (winId == null || reg.tab(id)?.win !== winId) return
    reg.select(id)
    focusFront(winId)
    refresh().catch(() => {})
  })
  ipcMain.on('tabs:close', (e, id) => {
    if (windowOfBar(e.sender) != null && reg.tab(id)) command(() => closeTab(id))
  })
  // The pointer drag, everywhere but under Wayland.
  ipcMain.on('tabs:drag-start', (e, id) => {
    if (wayland || windowOfBar(e.sender) == null) return
    // The keys go to the bar during a drag, so that Escape gives it up.
    e.sender.focus()
    dragStart(id).catch(() => {})
  })
  ipcMain.on('tabs:drag-cancel', (e, id) => {
    if (!wayland && windowOfBar(e.sender) != null) dragCancel(id)
  })
  ipcMain.on('tabs:drag-end', (e, msg) => {
    if (!wayland && windowOfBar(e.sender) != null) dragEnd(msg?.id, Number.isInteger(msg?.index) ? msg.index : null).catch(() => {})
  })
  // The system's drag, under Wayland only: a drag begins in a tab bar, a tab
  // is let go on a tab bar or on a board's page, and the drag ends.
  // A drag begins in the bar of the tab's own window, and ends in the bar it
  // began in, where the tab may no longer be (a drop may come first).
  ipcMain.on('tabs:system-drag-start', (e, id) => {
    const winId = windowOfBar(e.sender)
    if (wayland && winId != null && reg.tab(id)?.win === winId) dropped.start(id, winId)
  })
  ipcMain.on('tabs:drop', (e, msg) => {
    const winId = windowOfBar(e.sender)
    if (wayland && winId != null) dropTaken(msg?.id, { surface: 'bar', win: winId, index: msg?.index })
  })
  ipcMain.on('tabs:drop-on-page', (e, id) => {
    const winId = reg.tab(tabOfSender(e.sender))?.win
    if (wayland && winId != null) dropTaken(id, { surface: 'page', win: winId })
  })
  ipcMain.on('tabs:system-drag-end', (e, id) => {
    const winId = windowOfBar(e.sender)
    const d = dropped.current(id)
    if (wayland && winId != null && d?.win === winId) systemDragEnd(id, d.token)
  })
}

// At start: the windows open at the last quit, each with its boards in their
// order, its front board, size, place, and maximised and full-screen state,
// the window that was in use in front again; with the boards asked for while
// the app was not running added; with none, a new draft.
// Only while no window is open: a launch asked for again (a second start, or
// macOS's activate, during the first) opens nothing a second time.
async function launch() {
  try {
    if (reg.windowIds().length) return
    const plan = await startPlan({ record: await readOpenRecord(), asks: await takeShowAsks(), exists, same: sameFile })
    if (reg.windowIds().length) return
    if (!plan.windows.length) return await newBoard()
    const workAreas = screen.getAllDisplays().map((d) => d.workArea)
    const primary = screen.getPrimaryDisplay().workArea
    await openPlanned(reg, plan, {
      same: sameFile,
      first: (w) => createWindow({ bounds: windowOptions(w.bounds, { workAreas, primary, wayland }), maximized: w.maximized, fullScreen: w.fullScreen }),
      open: (winId, d, { front }) => openTab(winId, d, { front }),
    })
    // A window none of whose boards could be opened is not kept.
    for (const id of reg.windowIds()) {
      if (reg.tabsOf(id).length) continue
      const w = wins.get(id)
      w.closing = true
      w.win.close()
    }
    const front = plan.front && reg.byDrawing(plan.front)
    if (front) {
      reg.focus(front.win)
      wins.get(front.win)?.win.focus()
    }
    await refresh()
  } finally {
    launched = true
  }
}

// `--agent-setup` installs or updates the Claude Code plugin without a window
// and exits (see "The --agent-setup switch" in docs/decisions.md). It runs
// beside an open Koinographa: it takes no single-instance lock, opens no
// board, serves no board tools, and exits by app.exit, which runs none of the
// quit handlers below (they settle boards and remove the open app's marker).
const agentSetupRun = process.argv.includes('--agent-setup')
// On Linux it runs again headless, so that it needs no display; this process
// only waits for that run and exits with its code.
if (agentSetupRun) {
  const code = headlessRelaunch()
  if (code !== null) process.exit(code)
}
// One Koinographa at a time: a second one started gives way to the first,
// whose window in use comes to the front, so that two never write one board.
const first = agentSetupRun ? false : app.requestSingleInstanceLock()
if (!first && !agentSetupRun) app.quit()
// A run from source keeps Electron's own folder apart from the installed app's,
// so that the two never share the plugin's copy (`<userData>/claude-plugin`),
// whose marketplace each names differently (see "Agent Set-up" in
// docs/decisions.md). It is set after the lock, which stays the installed
// app's, so that the two still never run at once (they serve one port).
if (!app.isPackaged) {
  const dev = join(app.getPath('appData'), `${app.getName()}-dev`)
  mkdirSync(dev, { recursive: true })
  app.setPath('userData', dev)
}
if (agentSetupRun) {
  app.dock?.hide()
  app.whenReady().then(() => agentSetupMain({ appVersion: VERSION }))
}
app.on('second-instance', () => {
  const w = focusedWindow()
  if (!w) return command(launch)
  if (w.isMinimized()) w.restore()
  w.show()
  w.focus()
})

// Quitting settles every open board first; the record of the boards open is
// kept as it is then, for the next start.
app.on('before-quit', (e) => {
  if (quitting || !first) return
  e.preventDefault()
  if (ending) return
  // From now on no agent's ask is taken, and no board takes a request.
  ending = true
  command(async () => {
    // Whatever goes wrong in settling, the app can be quit again.
    let go = false
    try {
      go = await settleForClose(() => reg.all().map((t) => t.id), { quitting: true })
    } finally {
      if (!go) ending = false
    }
    if (!go) return
    // A window moved or resized in the last moments is recorded before the
    // record is frozen.
    await record().catch(() => {})
    quitting = true
    app.quit()
  })
})

app.setAboutPanelOptions({ applicationName: 'Koinographa', applicationVersion: VERSION })

app.whenReady().then(() => {
  if (!first) return
  setDockIcon()
  refuseNetwork()
  registerIpc()
  registerAgentIpc()
  // The plugin for Claude Code is copied to the app's data folder at each
  // start, before anything reads it (Help > Agent Set-up).
  installAgentPlugin().catch(() => {})
  pruneViews().catch(() => {})
  command(launch)
  watchHome()
  watchIncoming()
  startMcp().catch(() => {})
  // File events can be missed, so waiting requests and asks are also looked
  // for every two seconds.
  setInterval(() => {
    for (const { slot } of views.values()) slot.takeRequests()
    showAsked().catch(() => {})
    record().catch(() => {})
    ingest()
  }, 2000)
  watchShowAsks()
  app.on('activate', () => {
    if (!reg.windowIds().length) command(launch)
  })
})

// The board tools' server stops, and the record of the boards open is
// removed, so that nothing takes the app to be running.
app.on('will-quit', () => {
  // A second Koinographa that gave way leaves the first one's marker alone.
  if (!first) return
  mcp.stop().catch(() => {})
  for (const w of homeWatchers) w.close()
  for (const { slot } of views.values()) slot.close()
  clearAppMarkerSync()
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
