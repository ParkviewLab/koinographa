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
import { spawnSync } from 'node:child_process'
import { agentSetupPage } from './agentSetupPage.js'
import { ICON } from './icon.js'
import { lockDown } from './links.js'
import { writeMarketplace, readPlugin, pluginStatus, marketplaceStatus, findClaude, isRunnable, commandPlan, commandTexts, actionFor, runCommands, claudeConfigDir, agentSetupReport, PLUGIN } from './agentPlugin.js'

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
  return { ...result, before, state: await currentState() }
}

// `--agent-setup`: what the Install or Update button does, through the same
// code, without a window. Returns the line to print (agentSetupReport): the
// plugin's state before and after, the commands run, and whether the plugin
// is current. A copy that cannot be made is a failure, since Claude Code
// would read a stale folder.
export async function runAgentSetup({ appVersion }) {
  try {
    await installAgentPlugin()
  } catch (err) {
    const state = await currentState()
    return agentSetupReport({ appVersion, before: state, error: `The plugin could not be copied to ${state.folder}: ${err.message}` })
  }
  const first = await currentState()
  if (!first.action) return agentSetupReport({ appVersion, before: first })
  if (!first.claude) return agentSetupReport({ appVersion, before: first, error: "Claude Code's claude command was not found." })
  if (!first.claude.runnable) return agentSetupReport({ appVersion, before: first, error: `${first.claude.path} cannot be run without a shell.` })
  const r = await performInstall()
  // Where performInstall ran nothing (the copy just made left nothing to do),
  // whether the plugin is current is read from the state alone.
  return agentSetupReport({ appVersion, before: r.before ?? first, after: r.state, commands: r.commands ?? [], error: r.commands && !r.ok ? r.error : null })
}

// On Linux the switch runs headless, so that it works with no display (over
// SSH, say). Chromium picks its display platform before the main script runs,
// so app.commandLine.appendSwitch('ozone-platform', 'headless') comes too late
// (tried on Ubuntu, 2026-12-13: the run still aborted for want of an X
// server). The switch therefore runs the app again with the option on its
// command line, waits for it, and exits with its code; that run prints the
// line. Returns the code, or null where no second run is made: elsewhere than
// Linux, or where the command line already names a platform.
export const HEADLESS = '--ozone-platform=headless'
export function headlessRelaunch({ platform = process.platform, argv = process.argv, execPath = process.execPath, run = spawnSync } = {}) {
  if (platform !== 'linux' || argv.some((a) => a.startsWith('--ozone-platform='))) return null
  const r = run(execPath, [...argv.slice(1), HEADLESS], { stdio: 'inherit' })
  if (r.error) process.stderr.write(`The headless run could not be started: ${r.error.message}\n`)
  return r.status ?? 1
}

// Runs the switch, prints its line on standard output and exits: 0 when the
// plugin is current, 1 when it is not. The exit is made once the line is
// written, so that a pipe receives all of it.
// A reader that has gone (a closed pipe) makes the write fail; the exit still
// follows, and the error is caught, so that it shows no error dialog.
const writeOut = (s, done) => {
  process.stdout.once('error', () => done())
  process.stdout.write(s, done)
}
export async function agentSetupMain({ appVersion, write = writeOut, exit = (code) => app.exit(code) }) {
  let report
  try {
    report = await runAgentSetup({ appVersion })
  } catch (err) {
    report = agentSetupReport({ appVersion, error: err.message })
  }
  let exited = false
  write(JSON.stringify(report) + '\n', () => {
    if (exited) return
    exited = true
    exit(report.ok ? 0 : 1)
  })
  return report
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
