// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Agent Set-up: the copy of Koinographa's Claude Code plugin made at each
// start, and the Help window that shows whether Claude Code and the plugin are
// there and runs Claude Code's own commands to install or update it. The logic
// is in agentPlugin.js; this file joins it to Electron. Ported from
// Scrinotia's src/main/agentSetup.js.

import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { agentSetupPage } from './agentSetupPage.js'
import { ICON } from './icon.js'
import { lockDown } from './links.js'
import { writeMarketplace, readPlugin, pluginStatus, marketplaceStatus, findClaude, isRunnable, commandPlan, commandTexts, actionFor, runCommands, claudeConfigDir, PLUGIN } from './agentPlugin.js'

// The plugin's folder of its own, in the app's data folder (the same name in
// every app of the lab, so that Claude Code reads it from one path whatever
// the app's own).
const marketFolder = () => join(app.getPath('userData'), 'claude-plugin')
// The shipped plugin, as `npm run build` assembled it (out/plugin/): among the
// app's resources when packaged, in the project's out/ when run from source.
const shippedPlugin = () => (app.isPackaged ? join(process.resourcesPath, 'plugin') : join(app.getAppPath(), 'out', 'plugin'))

// Copies the plugin as the build made it. Called at each start; Install runs
// it again if the copy at start failed.
let copied = Promise.resolve()
export function installAgentPlugin() {
  copied = (async () => writeMarketplace(shippedPlugin(), marketFolder()))()
  copied.catch((err) => console.error('Claude Code plugin not copied:', err))
  return copied
}

export async function currentState() {
  // The copy is read once it is made, so that its names are not read half written.
  await copied.catch(() => {})
  const folder = marketFolder()
  const configDir = claudeConfigDir(process.env, homedir())
  const path = await findClaude({ home: homedir() })
  // The marketplace's name and the plugin's version are the copy's; where the
  // copy could not be made they are read from the shipped plugin, which the
  // copy is of, so that the window can still say what is wrong.
  const fromCopy = await readPlugin(folder)
  const fromShipped = fromCopy.market && fromCopy.version ? fromCopy : await readPlugin(shippedPlugin())
  const market = fromCopy.market ?? fromShipped.market ?? PLUGIN
  const version = fromCopy.version ?? fromShipped.version
  const plugin = await pluginStatus(version, configDir, market)
  const marketplace = await marketplaceStatus(folder, configDir, market)
  return {
    folder,
    configDir,
    market,
    texts: commandTexts(folder, market),
    // cmd.exe expands a % even inside double quotes, so a folder holding one
    // cannot be typed there as it stands.
    note: process.platform === 'win32' && folder.includes('%') ? 'The folder\'s path contains %, which cmd.exe expands even inside quotes: run these commands in PowerShell.' : null,
    plugin,
    marketplace,
    action: actionFor(plugin.state, marketplace.state),
    claude: path ? { path, runnable: isRunnable(path) } : null,
  }
}

let win = null
let running = false

// Runs the commands for the button; the state is re-read afterwards.
export async function performInstall() {
  const first = await currentState()
  if (!first.action || !first.claude?.runnable) return { ok: false, output: 'Nothing to run.\n', state: first }
  try {
    await copied
  } catch {
    try {
      await installAgentPlugin()
    } catch (err) {
      return { ok: false, output: `The plugin could not be copied to ${first.folder}: ${err.message}\n`, state: first }
    }
  }
  // Read again: a copy made just now may name another marketplace or version.
  const before = await currentState()
  if (!before.action) return { ok: false, output: 'Nothing to run.\n', state: before }
  const result = await runCommands(before.claude.path, commandPlan(before.action, before.folder, before.marketplace.state, before.market, before.plugin.disabled))
  return { ...result, state: await currentState() }
}

async function install(e) {
  if (!win || e.sender !== win.webContents) throw new Error('not from the Agent Set-up window')
  if (running) throw new Error('already running')
  running = true
  try {
    return await performInstall()
  } finally {
    running = false
  }
}

export function registerAgentIpc() {
  ipcMain.handle('agent:state', (e) => {
    if (!win || e.sender !== win.webContents) throw new Error('not from the Agent Set-up window')
    return currentState()
  })
  ipcMain.handle('agent:run', install)
}

export function openAgentSetup() {
  if (win && !win.isDestroyed()) return win.focus()
  win = new BrowserWindow({
    width: 680,
    height: 680,
    minWidth: 460,
    minHeight: 400,
    backgroundColor: '#17181a',
    title: 'Agent Set-up',
    icon: ICON,
    webPreferences: { contextIsolation: true, sandbox: true, preload: join(__dirname, '../preload/agentSetup.js') },
  })
  lockDown(win)
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(agentSetupPage()))
  win.on('closed', () => {
    win = null
  })
}
