// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's Claude Code plugin. At each start the app copies the plugin,
// with the local marketplace that holds it, as `npm run build` assembled them
// (out/plugin/, in the app's resources when packaged), to a folder of its own
// in the app's data folder, so that the path Claude Code is told stays the
// same across updates, on an AppImage and wherever the app was put. The build
// has already stamped the plugin's version and named the marketplace
// (`koinographa` in CI, `koinographa-dev` in a local build), so the copy
// changes nothing in them, and Agent Set-up reads both from the copy. Agent
// Set-up finds the `claude` command, reads what Claude Code has installed, and
// runs Claude Code's own plugin commands. Nothing here writes, moves or deletes
// anything in Claude Code's configuration folder: `pluginStatus` only reads it,
// and the commands are Claude Code's to carry out.
//
// No Electron import: the app's folders are passed in, so the module is tested
// as plain Node. Ported from Scrinotia's src/main/agentPlugin.js.

import { readFile, writeFile, readdir, mkdir, rename, rm, rmdir, stat, chmod } from 'node:fs/promises'
import { join, dirname, relative, delimiter, resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { compareVersions } from './compareversions.js'

export const PLUGIN = 'koinographa'
// The plugin's id in the marketplace of the given name.
export const pluginId = (market) => `${PLUGIN}@${market}`

const PLUGIN_MANIFEST = join(PLUGIN, '.claude-plugin', 'plugin.json')
const MARKET_MANIFEST = join('.claude-plugin', 'marketplace.json')

async function filesUnder(dir) {
  const out = []
  for (const d of await readdir(dir, { withFileTypes: true, recursive: true })) if (d.isFile()) out.push(relative(dir, join(d.parentPath, d.name)))
  return out
}

// Writes a file by a temporary name moved over the old one, so that nothing
// reads it half written. A file that already holds these bytes is left alone.
// `mode` is the shipped file's, so that a script stays executable.
async function put(file, data, mode) {
  const old = await readFile(file).catch(() => null)
  if (old && Buffer.compare(old, data) === 0) {
    if (mode !== undefined) await chmod(file, mode).catch(() => {})
    return
  }
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}`
  await writeFile(tmp, data, mode !== undefined ? { mode } : undefined)
  await rename(tmp, file)
}

// Copies the shipped marketplace folder `from` to `to`, byte for byte: the
// build has already stamped the manifests. Files no longer shipped are removed
// from `to`, which is the app's own.
export async function writeMarketplace(from, to) {
  const shipped = await filesUnder(from)
  for (const rel of shipped) await put(join(to, rel), await readFile(join(from, rel)), (await stat(join(from, rel))).mode & 0o777)
  for (const rel of await filesUnder(to).catch(() => [])) if (!shipped.includes(rel)) await rm(join(to, rel), { force: true })
  await pruneEmpty(to)
}

// Removes the folders under `dir` that hold nothing, deepest first; `dir` itself stays.
async function pruneEmpty(dir) {
  for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory()) continue
    const sub = join(dir, d.name)
    await pruneEmpty(sub)
    if ((await readdir(sub).catch(() => [1])).length === 0) await rmdir(sub).catch(() => {})
  }
}

const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

// The marketplace's name and the plugin's version, as the folder has them (the
// copy, or the shipped plugin); null for what cannot be read. The name is the
// marketplace's own, not a constant: `koinographa` or `koinographa-dev`.
export async function readPlugin(folder) {
  const market = await readJson(join(folder, MARKET_MANIFEST))
  const plugin = await readJson(join(folder, PLUGIN_MANIFEST))
  return {
    market: typeof market?.name === 'string' && market.name ? market.name : null,
    version: typeof plugin?.version === 'string' && plugin.version ? plugin.version : null,
  }
}

// Claude Code's configuration folder: CLAUDE_CONFIG_DIR where it is set, as
// Claude Code reads it, else .claude in the home folder.
export const claudeConfigDir = (env, home) => env.CLAUDE_CONFIG_DIR || join(home, '.claude')

// What Claude Code has installed for the user, against the plugin's `version`
// (the copy's) in the marketplace named `market`.
// Reads only. `state` is 'missing' (no user-scope install; an install for one
// project or local scope alone does not count), 'ok', 'version' (another
// version, older or not comparable) or 'newer' (newer than the app's).
// `disabled` is true when settings.json turns the plugin off, whatever its version.
export async function pluginStatus(version, configDir, market) {
  const installed = await readJson(join(configDir, 'plugins', 'installed_plugins.json'))
  const id = pluginId(market)
  const entries = installed?.plugins?.[id]
  const entry = Array.isArray(entries) ? entries.find((e) => e?.scope === 'user') : null
  const settings = await readJson(join(configDir, 'settings.json'))
  const disabled = !!entry && settings?.enabledPlugins?.[id] === false
  let state = 'ok'
  if (!entry) state = 'missing'
  else if (entry.version !== version) state = compareVersions(entry.version, version) === 1 ? 'newer' : 'version'
  return { state, disabled, installedVersion: entry?.version ?? null, version }
}

// Where Claude Code has the marketplace `market` from, read from
// known_marketplaces.json: 'absent' (not configured), 'same' (the folder
// `folder`) or 'elsewhere' (another folder, or not a folder at all). Reads only.
export async function marketplaceStatus(folder, configDir, market, platform = process.platform) {
  const known = await readJson(join(configDir, 'plugins', 'known_marketplaces.json'))
  const entry = known?.[market]
  if (!entry) return { state: 'absent', path: null }
  const path = typeof entry.source?.path === 'string' ? entry.source.path : null
  const norm = (p) => (platform === 'win32' ? resolve(p).toLowerCase() : resolve(p))
  return { state: path && norm(path) === norm(folder) ? 'same' : 'elsewhere', path }
}

const isFile = (p) => stat(p).then((s) => s.isFile(), () => false)

// Runs a program without a shell, its standard input closed at once so that a
// prompt reads end-of-file and cannot hang it.
const run = (file, args, opts = {}) =>
  new Promise((done) => {
    const child = execFile(file, args, { timeout: 15000, windowsHide: true, ...opts }, (err, stdout, stderr) => done({ err, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') }))
    child.stdin?.on('error', () => {})
    child.stdin?.end()
  })

// Finds Claude Code's `claude` command. A GUI app's PATH is often minimal (on
// macOS it lacks the folders a shell adds), so the places Claude Code installs
// itself to are checked too. On Windows `where` is asked first, then the same
// places. Returns the path, or null.
export async function findClaude({ platform = process.platform, env = process.env, home, exists = isFile, runCommand = run } = {}) {
  const win = platform === 'win32'
  const names = win ? ['claude.exe', 'claude.cmd', 'claude'] : ['claude']
  if (win) {
    const { err, stdout } = await runCommand('where', ['claude'])
    const lines = err ? [] : stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const pick = lines.find((l) => /\.exe$/i.test(l)) ?? lines[0]
    if (pick && (await exists(pick))) return pick
  }
  const dirs = [
    ...(env.PATH ?? '').split(delimiter).filter(Boolean),
    join(home, '.local', 'bin'),
    join(home, '.claude', 'local'),
    ...(win ? [] : ['/opt/homebrew/bin', '/usr/local/bin']),
  ]
  for (const dir of dirs) for (const name of names) if (await exists(join(dir, name))) return join(dir, name)
  return null
}

// Koinographa runs the command without a shell, which on Windows reaches an
// executable but not a .cmd or .bat shim (an npm install of Claude Code).
export const isRunnable = (path, platform = process.platform) => !!path && (platform !== 'win32' || /\.exe$/i.test(path))

// A word for a terminal: bare where it holds nothing a shell treats specially,
// else quoted: single quotes on macOS and Linux, double quotes on Windows
// (where cmd.exe still expands a % inside them; the window says so).
const quote = (s, platform) => {
  if (platform === 'win32' ? /^[\w@+=:,./\\-]+$/.test(s) : /^[\w@%+=:,./-]+$/.test(s)) return s
  return platform === 'win32' ? `"${s}"` : `'${s.replace(/'/g, `'\\''`)}'`
}

// Claude Code's own commands, as argument lists for `claude`, in the
// marketplace named `market`.
const ARGS = (market) => ({
  add: (folder) => ['plugin', 'marketplace', 'add', folder],
  remove: ['plugin', 'marketplace', 'remove', market],
  refresh: ['plugin', 'marketplace', 'update', market],
  install: ['plugin', 'install', pluginId(market)],
  update: ['plugin', 'update', pluginId(market)],
  disable: ['plugin', 'disable', pluginId(market)],
})

// The commands for an `action` ('install' or 'update') given where Claude Code
// has the marketplace from (`marketplace`, from marketplaceStatus): the folder
// is added where Claude Code has no marketplace of the name, the marketplace
// is refreshed where it already points at the folder, and one that points
// elsewhere is removed and added again, so that the plugin always comes from
// the folder Koinographa keeps. `disabled` is whether the person has turned
// the plugin off, which a move keeps.
export function commandPlan(action, folder, marketplace, market, disabled = false) {
  const args = ARGS(market)
  const step = action === 'update' ? args.update : args.install
  if (marketplace === 'same') return [args.refresh, step]
  // Removing a marketplace uninstalls its plugins (Claude Code, 2026-12-12), so
  // after a remove the plugin is installed afresh, whatever the action; and the
  // fresh install turns it on, so a plugin that was off is turned off again.
  if (marketplace === 'elsewhere') return [args.remove, args.add(folder), args.install, ...(disabled ? [args.disable] : [])]
  return [args.add(folder), step]
}

// The commands as text for a terminal, the folder quoted where it needs it:
// the first install, the update after an app update, and the move of a
// marketplace that Claude Code has from another folder.
export function commandTexts(folder, market, platform = process.platform) {
  const text = (list) => list.map((args) => ['claude', ...args.map((a) => quote(a, platform))].join(' ')).join('\n')
  const args = ARGS(market)
  return {
    install: text(commandPlan('install', folder, 'absent', market)),
    update: text(commandPlan('update', folder, 'same', market)),
    move: text([args.remove, args.add(folder), args.install]),
  }
}

// What the Install or Update button does for a state: the plugin is installed
// when it is missing and updated when it is of another, older version;
// otherwise there is nothing to run (a plugin that is turned off is turned on
// in Claude Code, not by reinstalling it; one newer than the app's is left).
// An installation at the right version that comes from another folder is moved
// to this one, so that later updates come from the app's own copy.
export const actionFor = (state, marketplace) =>
  state === 'missing' ? 'install' : state === 'version' || (state === 'ok' && marketplace === 'elsewhere') ? 'update' : null

// Runs `claude` with each argument list in turn, without a shell, stopping at
// the first that fails. `output` is what they printed, each under its command;
// `commands` is a record of each command run (its arguments as one string, and
// whether it succeeded, with the first line of its error output where it did
// not); `error` names the command that failed.
export async function runCommands(claude, lists, { runCommand = run, env = process.env } = {}) {
  // A `claude` that is a script finds its interpreter on PATH, which a GUI app's lacks.
  const path = [dirname(claude), env.PATH, '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].filter(Boolean).join(delimiter)
  let output = ''
  const commands = []
  for (const args of lists) {
    const { err, stdout, stderr } = await runCommand(claude, args, { env: { ...env, PATH: path }, timeout: 120000, maxBuffer: 4 * 1024 * 1024 })
    output += `$ claude ${args.join(' ')}\n${stdout}${stderr}`
    if (output && !output.endsWith('\n')) output += '\n'
    if (err) {
      const message = err.message.split('\n')[0]
      const error = stderr.split('\n').map((l) => l.trim()).find(Boolean) ?? message
      commands.push({ args: args.join(' '), ok: false, error })
      return { ok: false, output: output + `Failed: ${message}\n`, commands, error: `claude ${args.join(' ')} failed: ${error}` }
    }
    commands.push({ args: args.join(' '), ok: true })
  }
  return { ok: true, output, commands }
}

// The plugin is current when there is nothing left to run for it: installed
// for the user at the copy's version from the app's own folder (turned off or
// not), or newer than the app's, which is left as it is.
export const isCurrent = (state) => !!state && actionFor(state.plugin.state, state.marketplace.state) === null

// The line `--agent-setup` prints, from the state read before acting
// (`before`, as currentState gives it), the state read afterwards (`after`),
// the commands run, and an `error` where something stopped it. `ok` is
// whether the plugin is current afterwards; the exit code follows it.
export function agentSetupReport({ appVersion, before, after, commands = [], error = null }) {
  const last = after ?? before
  const ok = !error && isCurrent(last)
  return {
    app: PLUGIN,
    appVersion,
    pluginBefore: before?.plugin.installedVersion ?? null,
    pluginAfter: last?.plugin.installedVersion ?? null,
    state: before?.plugin.state ?? null,
    marketplace: before?.marketplace.state ?? null,
    disabled: last?.plugin.disabled ?? false,
    action: before?.action ?? null,
    commands,
    ok,
    ...(ok ? {} : { error: error ?? 'The plugin is not current.' }),
  }
}
