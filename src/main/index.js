// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's main process: one window on one board at a time, and the File
// menu's commands on the board's two files (new, open, save, save as, rename
// and move). The board itself is read and written by board.js.

import { app, BrowserWindow, ipcMain, dialog, Menu, shell, session } from 'electron'
import { join, basename } from 'node:path'
import { VERSION } from './version.js'
import { openBoard } from './board.js'
import { pairOf, isDraft, cleanName, drawingFor, readDrawing, nextDraft, listDrafts, occupant, removePair, exists, saveAsTarget, DRAWING, SIDECAR } from './files.js'
import { loadSettings, noteRecent } from './settings.js'
import { createGate } from './gate.js'

const isMac = process.platform === 'darwin'
const FILTERS = [{ name: 'Boards (Excalidraw drawings)', extensions: ['excalidraw'] }]

let win = null
let board = null
// The window's writes carry the generation its page was given when it opened
// the board; those of an earlier page, or for an earlier board, are refused.
const gate = createGate()

const send = (channel, payload) => win && !win.isDestroyed() && win.webContents.send(channel, payload)
const describe = () => {
  const p = board.paths
  return { path: p.drawing, name: p.name, dir: p.dir, draft: isDraft(p.drawing) }
}

// The window's pending edits are saved, then every write asked for is done.
// Called before the board is moved, replaced, or closed with the window.
let flushWaiters = []
function flush() {
  if (!board) return Promise.resolve()
  const settled = () => board?.settled()
  if (!win || win.isDestroyed()) return settled()
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000)
    flushWaiters.push(() => {
      clearTimeout(timer)
      resolve()
    })
    send('board:flush')
  }).then(settled)
}

// The window's title, the represented file on macOS, and the menu.
async function refresh() {
  if (win && !win.isDestroyed() && board) {
    const d = describe()
    win.setTitle(d.draft ? `${d.name} (not saved)` : d.name)
    if (isMac) win.setRepresentedFilename(d.draft ? '' : d.path)
  }
  await buildMenu()
}

// Shows the board whose drawing is at `path` in the window, in place of the
// one there.
async function showBoard(path) {
  if (board) {
    await flush()
    board.close()
  }
  gate.next()
  board = openBoard(path, { onExternal: () => send('board:external'), onState: (s) => send('board:state', s), onSidecar: (n) => send('board:sidecar', n) })
  if (!isDraft(path)) app.addRecentDocument(path)
  await noteRecent(path)
  if (win && !win.isDestroyed()) win.reload()
  else createWindow()
  await refresh()
}

// Opens a drawing, or the drawing beside a side-car. A side-car with no
// drawing beside it is not a board, and is ignored.
async function openFile(path) {
  const drawing = await drawingFor(path)
  if (!drawing) return
  if (board?.paths.drawing === drawing) return win?.focus()
  try {
    await readDrawing(drawing)
  } catch (err) {
    if (err.code === 'ENOENT') await noteRecent(drawing, { remove: true })
    await dialog.showMessageBox(win, { type: 'error', message: `${basename(drawing)} could not be opened.`, detail: err.code === 'ENOENT' ? 'It is no longer there.' : err.message })
    return refresh()
  }
  await showBoard(drawing)
}

const newBoard = async () => showBoard(await nextDraft())

async function openDialog() {
  const r = await dialog.showOpenDialog(win, { title: 'Open Board', filters: FILTERS, properties: ['openFile'] })
  if (!r.canceled && r.filePaths[0]) await openFile(r.filePaths[0])
}

// Asks whether a side-car left without its drawing, where the board is to be
// written, may be replaced by the board's own.
async function strayAllowed(target) {
  const { name, dir } = pairOf(target)
  const r = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Replace', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: `${name}${SIDECAR} is already in ${dir}, with no drawing beside it.`,
    detail: "It is a side-car left behind by another board. Replace it with this board's?",
  })
  return r.response === 0
}

// Save: a board in a folder of the person's is saved as it changes, so Save
// only makes sure every change is written; a new board is saved as.
async function save() {
  if (isDraft(board.paths.drawing)) return saveAs()
  await flush()
  send('board:status', 'Saved.')
}

// Save As: the board written as a new pair, which the window then shows. A
// draft, saved, leaves Koinographa's folder.
async function saveAs() {
  const p = board.paths
  const draft = isDraft(p.drawing)
  const r = await dialog.showSaveDialog(win, {
    title: draft ? 'Save Board' : 'Save Board As',
    defaultPath: join(draft ? app.getPath('documents') : p.dir, `${p.name}${DRAWING}`),
    filters: FILTERS,
    properties: ['createDirectory', 'showOverwriteConfirmation'],
  })
  if (r.canceled || !r.filePath) return
  const { target, appended } = saveAsTarget(r.filePath)
  if (target === p.drawing) return draft ? undefined : save()
  const there = await occupant(target)
  // A board there under the name chosen: the save dialog asked already whether
  // to replace it; under the name with the extension added, it did not.
  if (there === 'board' && appended && !(await boardReplaceAllowed(target))) return
  if (there === 'stray' && !(await strayAllowed(target))) return
  await flush()
  const { warning } = await board.saveAs(target)
  // A draft's side-car that could not be read was carried to the new place.
  if (draft) {
    await removePair(p.drawing)
    await noteRecent(p.drawing, { remove: true })
  }
  await placed(target, warning)
}

async function boardReplaceAllowed(target) {
  const { name, dir } = pairOf(target)
  const r = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Replace', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: `A board named ${name} is already in ${dir}.`,
    detail: 'Replace it with this board? Its drawing and side-car are both replaced.',
  })
  return r.response === 0
}

// Rename and Move To: both files go, or neither.
async function relocate(target) {
  const from = board.paths.drawing
  const to = pairOf(target)
  if (to.drawing === from) return {}
  const there = await occupant(to.drawing, { from })
  if (there === 'board') {
    const message = `A board named ${to.name} is already in ${to.dir}.`
    await dialog.showMessageBox(win, { type: 'warning', message, detail: 'Choose another name or folder.' })
    return { error: message }
  }
  if (there === 'stray' && !(await strayAllowed(to.drawing))) return { error: null }
  await flush()
  let warning
  try {
    ;({ warning } = await board.moveTo(to.drawing, { replaceStray: there === 'stray' }))
  } catch (err) {
    await dialog.showMessageBox(win, { type: 'error', message: `The board could not be moved to ${to.dir}.`, detail: err.message })
    return { error: err.message }
  }
  await noteRecent(from, { remove: true })
  await placed(to.drawing, warning)
  return {}
}

// After Save As, Rename or Move To: the board's new place is shown, and a
// failure to make its derived files there is reported.
async function placed(target, warning = null) {
  if (!isDraft(target)) app.addRecentDocument(target)
  await noteRecent(target)
  send('board:placed', describe())
  if (warning) send('board:status', { text: warning, error: true })
  await refresh()
}

async function rename(name) {
  const n = cleanName(name)
  if (!n) return { error: 'A name cannot be empty, begin with a full stop, or contain / \\ or :.' }
  return relocate(join(board.paths.dir, `${n}${DRAWING}`))
}

async function moveDialog() {
  const p = board.paths
  const r = await dialog.showOpenDialog(win, { title: `Move ${p.name} To`, buttonLabel: 'Move Here', defaultPath: isDraft(p.drawing) ? app.getPath('documents') : p.dir, properties: ['openDirectory', 'createDirectory'] })
  if (!r.canceled && r.filePaths[0]) await relocate(join(r.filePaths[0], `${p.name}${DRAWING}`))
}

// The menu's commands run one at a time; a failure is shown, not lost.
let commands = Promise.resolve()
function command(fn) {
  const result = commands.then(fn)
  commands = result.catch((err) => dialog.showErrorBox('Koinographa', err.message))
  return result
}

async function buildMenu() {
  const { recent } = await loadSettings()
  const current = board?.paths.drawing ?? null
  const items = []
  for (const p of recent) if (p !== current && !isDraft(p) && (await exists(p))) items.push({ label: p, click: () => command(() => openFile(p)) })
  const drafts = (await listDrafts()).filter((p) => p !== current)
  if (drafts.length) {
    if (items.length) items.push({ type: 'separator' })
    items.push({ label: 'Drafts', enabled: false }, ...drafts.map((p) => ({ label: pairOf(p).name, click: () => command(() => openFile(p)) })))
  }
  if (!items.length) items.push({ label: 'None', enabled: false })
  const draft = current ? isDraft(current) : true
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isMac ? [{ role: 'appMenu' }] : []),
      {
        label: 'File',
        submenu: [
          { label: 'New Board', accelerator: 'CmdOrCtrl+N', click: () => command(newBoard) },
          { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => command(openDialog) },
          { label: 'Open Recent', submenu: items },
          { type: 'separator' },
          { label: 'Save', accelerator: 'CmdOrCtrl+S', enabled: Boolean(board), click: () => command(save) },
          { label: 'Save As…', accelerator: 'Shift+CmdOrCtrl+S', enabled: Boolean(board), click: () => command(saveAs) },
          { label: 'Rename…', enabled: Boolean(board), click: () => send('board:rename-prompt') },
          { label: 'Move To…', enabled: Boolean(board), click: () => command(moveDialog) },
          { type: 'separator' },
          { label: isMac ? 'Show in Finder' : 'Show in the File Manager', enabled: !draft, click: () => shell.showItemInFolder(current) },
          { type: 'separator' },
          isMac ? { role: 'close' } : { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
      { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
      { role: 'windowMenu' },
      ...(isMac ? [] : [{ role: 'help', submenu: [{ label: 'About Koinographa', click: () => app.showAboutPanel() }] }]),
    ]),
  )
}

// Quitting saves the window's pending edits first.
let quitting = false

function createWindow() {
  const w = new BrowserWindow({
    width: 1200,
    height: 800,
    title: 'Koinographa',
    backgroundColor: '#17181a',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: true },
  })
  win = w
  // The window's pending edits are saved before it closes.
  let closing = false
  w.on('close', (e) => {
    if (closing || quitting) return
    e.preventDefault()
    flush().finally(() => {
      closing = true
      if (!w.isDestroyed()) w.close()
    })
  })
  // The title names the board, not the page.
  w.on('page-title-updated', (e) => e.preventDefault())
  w.on('closed', () => {
    if (win === w) win = null
  })
  // A link opens in the system's browser; the window never leaves the app's page.
  const openLink = (url) => /^https?:/i.test(url) && shell.openExternal(url)
  w.webContents.setWindowOpenHandler(({ url }) => (openLink(url), { action: 'deny' }))
  w.webContents.on('will-navigate', (e, url) => {
    e.preventDefault()
    openLink(url)
  })
  if (process.env.ELECTRON_RENDERER_URL) w.loadURL(process.env.ELECTRON_RENDERER_URL)
  else w.loadFile(join(__dirname, '../renderer/index.html'))
}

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
  const own = (e) => Boolean(win && !win.isDestroyed() && e.sender === win.webContents && board)
  // A write is taken only from the window's page of the board's present generation.
  const current = (e, token) => own(e) && gate.admits(token)
  const stale = () => Promise.reject(new Error('This window no longer shows that board; the change was not written.'))
  ipcMain.handle('board:open', async (e) => {
    if (!own(e)) return null
    const generation = gate.next()
    try {
      return { ...describe(), generation, ...(await board.load()) }
    } catch (err) {
      return { ...describe(), generation, error: err.message }
    }
  })
  ipcMain.handle('board:save', (e, token, scene, opts) => (current(e, token) ? board.save(scene, { force: opts?.force === true }) : stale()))
  ipcMain.handle('board:reload', (e, token) => (current(e, token) ? board.reload() : stale()))
  ipcMain.handle('board:set-state', (e, token, next) => (current(e, token) ? board.setState(next ?? {}) : stale()))
  ipcMain.handle('board:settle-sidecar', (e, token, choice) => (current(e, token) ? board.settleSidecar(choice === 'keep' ? 'keep' : 'reload') : stale()))
  ipcMain.handle('board:picture', (e, token, qid, bytes) => (current(e, token) ? board.picture(qid, bytes) : null))
  ipcMain.handle('board:ready', (e, token) => (current(e, token) ? board.ready() : null))
  ipcMain.handle('board:rename', (e, token, name) => (current(e, token) ? command(() => rename(name)) : stale()))
  ipcMain.handle('board:flushed', (e) => {
    if (!own(e)) return
    for (const done of flushWaiters.splice(0)) done()
  })
}
// At start: the board open last, if it is still there, else a new one.
async function launch() {
  const { recent } = await loadSettings()
  for (const p of recent) {
    try {
      await readDrawing(p)
      return showBoard(p)
    } catch {}
  }
  return newBoard()
}

// One Koinographa at a time: a second one started gives way to the first,
// whose window comes to the front, so that two never write one board.
const first = app.requestSingleInstanceLock()
if (!first) app.quit()
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
})

app.on('before-quit', (e) => {
  if (quitting || !first) return
  e.preventDefault()
  flush()
    .catch(() => {})
    .finally(() => {
      quitting = true
      app.quit()
    })
})

app.setAboutPanelOptions({ applicationName: 'Koinographa', applicationVersion: VERSION })

app.whenReady().then(() => {
  if (!first) return
  refuseNetwork()
  registerIpc()
  command(launch)
  app.on('activate', () => {
    if (!win) command(async () => (board ? (createWindow(), refresh()) : launch()))
  })
})

app.on('window-all-closed', () => {
  if (!isMac) app.quit()
})
