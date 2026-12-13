// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later

// The Claude Code plugin: the copy made at each start, the state read from
// Claude Code's files, finding `claude`, and the commands, in the marketplace
// of either name the build gives (`koinographa` or `koinographa-dev`). Ported
// from Scrinotia's tests/agentPlugin.test.js.

import { describe, it, expect, vi } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, readdir, stat, chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  writeMarketplace,
  readPlugin,
  pluginStatus,
  marketplaceStatus,
  findClaude,
  isRunnable,
  commandPlan,
  commandTexts,
  actionFor,
  runCommands,
  claudeConfigDir,
  pluginId,
  agentSetupReport,
  isCurrent,
} from '../src/main/agentPlugin.js'

// The file system's writes, in order, so that the atomicity test can see how
// a file reaches its place. Everything passes through to the real functions.
const fsCalls = vi.hoisted(() => [])
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal()
  return {
    ...fs,
    writeFile: (f, ...rest) => (fsCalls.push(['write', String(f)]), fs.writeFile(f, ...rest)),
    rename: (a, b) => (fsCalls.push(['rename', String(a), String(b)]), fs.rename(a, b)),
  }
})

const tmp = () => mkdtemp(join(tmpdir(), 'koinographa-agent-'))
const json = async (file) => JSON.parse(await readFile(file, 'utf8'))

// A plugin folder as `npm run build` assembles it (out/plugin/), with the
// version and the marketplace name stamped in.
async function shippedPlugin(market = 'koinographa', version = '1.2.0') {
  const dir = await tmp()
  const root = join(dir, 'koinographa')
  await mkdir(join(root, '.claude-plugin'), { recursive: true })
  await mkdir(join(root, 'hooks'), { recursive: true })
  await mkdir(join(dir, '.claude-plugin'), { recursive: true })
  await writeFile(join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'koinographa', version }, null, 2) + '\n')
  await writeFile(join(root, 'hooks', 'hooks.json'), '{}\n')
  await writeFile(join(root, 'rules.md'), 'rules\n')
  const plugins = [{ name: 'koinographa', source: './koinographa', version }]
  await writeFile(join(dir, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: market, plugins }, null, 2) + '\n')
  return dir
}

// Every file under a folder with its modification time and bytes.
async function snapshot(dir) {
  const out = {}
  for (const d of await readdir(dir, { withFileTypes: true, recursive: true }))
    if (d.isFile()) {
      const f = join(d.parentPath, d.name)
      out[f] = `${(await stat(f)).mtimeMs}:${await readFile(f, 'utf8')}`
    }
  return out
}

describe('readPlugin', () => {
  it('reads the marketplace\'s name and the plugin\'s version from a folder, for either name', async () => {
    expect(await readPlugin(await shippedPlugin('koinographa', '1.2.0'))).toEqual({ market: 'koinographa', version: '1.2.0' })
    expect(await readPlugin(await shippedPlugin('koinographa-dev', '1.2.0-dev0-dev.20261212101500'))).toEqual({ market: 'koinographa-dev', version: '1.2.0-dev0-dev.20261212101500' })
  })
  it('is null for what cannot be read', async () => {
    expect(await readPlugin(join(await tmp(), 'absent'))).toEqual({ market: null, version: null })
    const d = await shippedPlugin()
    await writeFile(join(d, '.claude-plugin', 'marketplace.json'), '{not json')
    expect(await readPlugin(d)).toEqual({ market: null, version: '1.2.0' })
  })
})

describe('writeMarketplace', () => {
  it('copies the plugin and the marketplace as they are, the stamped version and the name included', async () => {
    const shipped = await shippedPlugin('koinographa-dev', '9.8.7-dev0-dev.20261212101500')
    const to = await tmp()
    await writeMarketplace(shipped, to)
    const bytes = async (dir) => Object.fromEntries(Object.entries(await snapshot(dir)).map(([f, v]) => [f.slice(dir.length), v.slice(v.indexOf(':'))]))
    expect(await bytes(to)).toEqual(await bytes(shipped))
    expect((await json(join(to, 'koinographa', '.claude-plugin', 'plugin.json'))).version).toBe('9.8.7-dev0-dev.20261212101500')
    expect((await json(join(to, '.claude-plugin', 'marketplace.json'))).name).toBe('koinographa-dev')
    expect(await readFile(join(to, 'koinographa', 'rules.md'), 'utf8')).toBe('rules\n')
  })

  it('is idempotent: a second copy rewrites nothing, and a new build rewrites the manifests only', async () => {
    const shipped = await shippedPlugin('koinographa', '1.0.0')
    const to = await tmp()
    await writeMarketplace(shipped, to)
    const first = await snapshot(to)
    await new Promise((r) => setTimeout(r, 20))
    await writeMarketplace(shipped, to)
    expect(await snapshot(to)).toEqual(first)
    const next = await shippedPlugin('koinographa', '1.1.0')
    await writeFile(join(next, 'koinographa', 'rules.md'), 'rules\n')
    await writeMarketplace(next, to)
    const second = await snapshot(to)
    const changed = Object.keys(first).filter((f) => second[f] !== first[f])
    expect(changed.map((f) => f.slice(to.length + 1)).sort()).toEqual([join('.claude-plugin', 'marketplace.json'), join('koinographa', '.claude-plugin', 'plugin.json')])
  })

  it('keeps a shipped script executable, and makes an existing copy of it executable again', async () => {
    const shipped = await shippedPlugin()
    const script = join('koinographa', 'hooks', 'session-start.sh')
    await writeFile(join(shipped, script), '#!/bin/bash\n', { mode: 0o755 })
    await chmod(join(shipped, script), 0o755)
    const to = await tmp()
    await writeMarketplace(shipped, to)
    expect((await stat(join(to, script))).mode & 0o777).toBe(0o755)
    await chmod(join(to, script), 0o644)
    await writeMarketplace(shipped, to)
    expect((await stat(join(to, script))).mode & 0o777).toBe(0o755)
  })
  it('removes a file no longer shipped and leaves no temporary file', async () => {
    const shipped = await shippedPlugin()
    const to = await tmp()
    await mkdir(join(to, 'koinographa', 'hooks', 'old'), { recursive: true })
    await writeFile(join(to, 'koinographa', 'hooks', 'old', 'x.sh'), 'x')
    await writeFile(join(to, 'koinographa', 'stale.tmp-1'), 'x')
    await writeMarketplace(shipped, to)
    const left = Object.keys(await snapshot(to)).map((f) => f.slice(to.length + 1))
    expect(left.some((f) => f.includes('old'))).toBe(false)
    expect(left.some((f) => f.includes('.tmp-'))).toBe(false)
  })

  it('is atomic: every file is written under a temporary name and moved into place', async () => {
    const to = await tmp()
    const [one, two] = [await shippedPlugin('koinographa', '1.0.0'), await shippedPlugin('koinographa', '2.0.0')]
    await writeMarketplace(one, to)
    fsCalls.length = 0
    await writeMarketplace(two, to) // over an existing copy
    const writes = fsCalls.filter((c) => c[0] === 'write').map((c) => c[1])
    expect(writes.length).toBeGreaterThan(0) // the two manifests changed, so something was written
    for (const w of writes) {
      expect(w).toMatch(/\.tmp-/) // never straight onto the file a reader opens
      const at = fsCalls.findIndex((c) => c[0] === 'write' && c[1] === w)
      const moved = fsCalls.slice(at + 1).find((c) => c[0] === 'rename' && c[1] === w)
      expect(moved, `${w} is moved into place`).toBeTruthy()
      expect(moved[2]).not.toMatch(/\.tmp-/)
    }
  })

  it('removes the folders it leaves empty, but not the target itself', async () => {
    const to = await tmp()
    await mkdir(join(to, 'koinographa', 'hooks', 'old', 'deeper'), { recursive: true })
    await writeFile(join(to, 'koinographa', 'hooks', 'old', 'deeper', 'x.sh'), 'x')
    await writeMarketplace(await shippedPlugin(), to)
    const dirs = (await readdir(to, { withFileTypes: true, recursive: true })).filter((d) => d.isDirectory()).map((d) => join(d.parentPath, d.name).slice(to.length + 1))
    expect(dirs).not.toContain(join('koinographa', 'hooks', 'old'))
    expect(dirs).not.toContain(join('koinographa', 'hooks', 'old', 'deeper'))
    expect(dirs).toContain(join('koinographa', 'hooks'))
  })
})

async function claudeDir({ installed, settings, scope = 'user', marketplaces, market = 'koinographa' } = {}) {
  const d = await tmp()
  await mkdir(join(d, 'plugins'), { recursive: true })
  if (installed) await writeFile(join(d, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { [pluginId(market)]: [{ scope, version: installed }] } }))
  if (settings) await writeFile(join(d, 'settings.json'), JSON.stringify(settings))
  if (marketplaces) await writeFile(join(d, 'plugins', 'known_marketplaces.json'), JSON.stringify(marketplaces))
  return d
}

// The market is a parameter, not a constant: the build names it koinographa
// in CI and koinographa-dev locally.
const status = (version, dir, market = 'koinographa') => pluginStatus(version, dir, market)
const where = (folder, dir, platform, market = 'koinographa') => marketplaceStatus(folder, dir, market, platform)

describe('pluginStatus', () => {
  it('is ok when the app version is installed', async () => {
    expect(await status('1.2.0', await claudeDir({ installed: '1.2.0', settings: {} }))).toEqual({ state: 'ok', disabled: false, installedVersion: '1.2.0', version: '1.2.0' })
  })
  it('is missing when nothing is installed, with no file at all, or with an unreadable one', async () => {
    expect((await status('1.2.0', await claudeDir())).state).toBe('missing')
    expect((await status('1.2.0', join(await tmp(), 'absent'))).state).toBe('missing')
    const d = await claudeDir()
    await writeFile(join(d, 'plugins', 'installed_plugins.json'), '{not json')
    expect((await status('1.2.0', d)).state).toBe('missing')
  })
  it('is version when installed at an older version', async () => {
    expect(await status('1.2.0', await claudeDir({ installed: '1.1.0' }))).toEqual({ state: 'version', disabled: false, installedVersion: '1.1.0', version: '1.2.0' })
  })
  it('is newer, not version, when installed at a later version than the app\'s', async () => {
    expect((await status('1.2.0', await claudeDir({ installed: '1.3.0' }))).state).toBe('newer')
    expect((await status('1.2.0', await claudeDir({ installed: '1.2.1' }))).state).toBe('newer')
    expect((await status('1.2.1-dev0', await claudeDir({ installed: '1.2.0' }))).state).toBe('version')
  })
  it('is disabled, besides its version, when settings.json turns it off', async () => {
    const off = { enabledPlugins: { [pluginId('koinographa')]: false } }
    expect(await status('1.2.0', await claudeDir({ installed: '1.2.0', settings: off }))).toMatchObject({ state: 'ok', disabled: true })
    expect(await status('1.2.0', await claudeDir({ installed: '1.1.0', settings: off }))).toMatchObject({ state: 'version', disabled: true })
  })
  it('counts only an install for the user: a project or local one alone is missing', async () => {
    expect((await status('1.2.0', await claudeDir({ installed: '1.2.0', scope: 'project' }))).state).toBe('missing')
    expect((await status('1.2.0', await claudeDir({ installed: '1.2.0', scope: 'local' }))).state).toBe('missing')
  })
})

describe('marketplaceStatus', () => {
  const folder = join('/data', 'claude-plugin')
  const entry = (path, name = 'koinographa') => ({ [name]: { source: { source: 'directory', path }, installLocation: path } })
  it('is absent when Claude Code has no marketplace of the name, or no file', async () => {
    expect((await where(folder, await claudeDir())).state).toBe('absent')
    expect((await where(folder, await claudeDir({ marketplaces: { other: { source: { path: folder } } } }))).state).toBe('absent')
    expect((await where(folder, join(await tmp(), 'nowhere'))).state).toBe('absent')
  })
  it('is same when it points at the folder, however the path is written', async () => {
    expect(await where(folder, await claudeDir({ marketplaces: entry(folder) }))).toEqual({ state: 'same', path: folder })
    expect((await where(folder, await claudeDir({ marketplaces: entry(folder + '/') }))).state).toBe('same')
  })
  it('is elsewhere when it points at another folder, or at a source that is not a folder', async () => {
    expect(await where(folder, await claudeDir({ marketplaces: entry('/old/place') }))).toEqual({ state: 'elsewhere', path: '/old/place' })
    const github = { koinographa: { source: { source: 'github', repo: 'a/b' } } }
    expect(await where(folder, await claudeDir({ marketplaces: github }))).toEqual({ state: 'elsewhere', path: null })
  })
  it('compares Windows paths without regard to case', async () => {
    const d = await claudeDir({ marketplaces: entry('C:\\Users\\A\\Claude-Plugin') })
    expect((await where('c:\\users\\a\\claude-plugin', d, 'win32')).state).toBe('same')
    expect((await where('/data/claude-plugin', await claudeDir({ marketplaces: entry('/DATA/claude-plugin') }), 'linux')).state).toBe('elsewhere')
  })
})

describe('claudeConfigDir', () => {
  it('is CLAUDE_CONFIG_DIR where set, else .claude in the home folder', () => {
    expect(claudeConfigDir({ CLAUDE_CONFIG_DIR: '/x/cfg' }, '/home/a')).toBe('/x/cfg')
    expect(claudeConfigDir({}, '/home/a')).toBe(join('/home/a', '.claude'))
  })
})

describe.skipIf(process.platform === 'win32')('findClaude', () => {
  const at = (...present) => async (p) => present.includes(p)
  const home = '/home/a'
  it('finds claude on the PATH', async () => {
    expect(await findClaude({ platform: 'linux', env: { PATH: '/bin:/opt/x' }, home, exists: at('/opt/x/claude') })).toBe('/opt/x/claude')
  })
  it('looks in the places Claude Code installs to when the PATH is minimal', async () => {
    for (const p of [join(home, '.local', 'bin', 'claude'), join(home, '.claude', 'local', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'])
      expect(await findClaude({ platform: 'darwin', env: { PATH: '/usr/bin:/bin' }, home, exists: at(p) })).toBe(p)
  })
  it('is null when it is nowhere', async () => {
    expect(await findClaude({ platform: 'darwin', env: { PATH: '/usr/bin' }, home, exists: at() })).toBeNull()
  })
  it('on Windows asks where, preferring an .exe, then looks in the usual places', async () => {
    const where = async () => ({ err: null, stdout: 'C:\\n\\claude.cmd\r\nC:\\n\\claude.exe\r\n', stderr: '' })
    expect(await findClaude({ platform: 'win32', env: {}, home: 'C:\\u', exists: at('C:\\n\\claude.cmd', 'C:\\n\\claude.exe'), runCommand: where })).toBe('C:\\n\\claude.exe')
    const none = async () => ({ err: new Error('not found'), stdout: '', stderr: '' })
    const found = await findClaude({ platform: 'win32', env: {}, home: 'C:\\u', exists: async (p) => p.endsWith('claude.exe') && p.includes('.local'), runCommand: none })
    expect(found).toMatch(/\.local.*claude\.exe$/)
  })
})

describe('isRunnable', () => {
  it('runs only what it can run without a shell', () => {
    expect(isRunnable('/usr/local/bin/claude', 'darwin')).toBe(true)
    expect(isRunnable('C:\\n\\claude.exe', 'win32')).toBe(true)
    expect(isRunnable('C:\\n\\claude.cmd', 'win32')).toBe(false)
    expect(isRunnable(null, 'linux')).toBe(false)
  })
})

describe('the commands', () => {
  const add = ['plugin', 'marketplace', 'add', '/data/claude-plugin']
  const refresh = ['plugin', 'marketplace', 'update', 'koinographa']
  const remove = ['plugin', 'marketplace', 'remove', 'koinographa']
  const install = ['plugin', 'install', 'koinographa@koinographa']
  const update = ['plugin', 'update', 'koinographa@koinographa']
  it('install: add the folder where Claude Code has no such marketplace, refresh it where it points at the folder, move it where it points elsewhere', () => {
    expect(commandPlan('install', '/data/claude-plugin', 'absent', 'koinographa')).toEqual([add, install])
    expect(commandPlan('install', '/data/claude-plugin', 'same', 'koinographa')).toEqual([refresh, install])
    expect(commandPlan('install', '/data/claude-plugin', 'elsewhere', 'koinographa')).toEqual([remove, add, install])
  })
  it('update: refresh from the folder Koinographa keeps, whichever way Claude Code has the marketplace', () => {
    expect(commandPlan('update', '/data/claude-plugin', 'same', 'koinographa')).toEqual([refresh, update])
    expect(commandPlan('update', '/data/claude-plugin', 'absent', 'koinographa')).toEqual([add, update])
    expect(commandPlan('update', '/data/claude-plugin', 'elsewhere', 'koinographa')).toEqual([remove, add, install])
  })
  it('keep a plugin the person turned off turned off when a move reinstalls it', () => {
    const disable = ['plugin', 'disable', 'koinographa@koinographa']
    expect(commandPlan('update', '/data/claude-plugin', 'elsewhere', 'koinographa', true)).toEqual([remove, add, install, disable])
    expect(commandPlan('install', '/data/claude-plugin', 'elsewhere', 'koinographa', true)).toEqual([remove, add, install, disable])
    // No remove, nothing reinstalled: Claude Code keeps the plugin off by itself.
    expect(commandPlan('update', '/data/claude-plugin', 'same', 'koinographa', true)).toEqual([refresh, update])
  })
  it('are listed as text, with the move', () => {
    expect(commandTexts('/data/claude-plugin', 'koinographa', 'linux')).toEqual({
      install: 'claude plugin marketplace add /data/claude-plugin\nclaude plugin install koinographa@koinographa',
      update: 'claude plugin marketplace update koinographa\nclaude plugin update koinographa@koinographa',
      move: 'claude plugin marketplace remove koinographa\nclaude plugin marketplace add /data/claude-plugin\nclaude plugin install koinographa@koinographa',
    })
  })
  it('quote a folder whose name has a space, as macOS\'s Application Support does', () => {
    expect(commandTexts('/Users/a/Library/Application Support/koinographa/claude-plugin', 'koinographa', 'darwin').install.split('\n')[0]).toBe("claude plugin marketplace add '/Users/a/Library/Application Support/koinographa/claude-plugin'")
    expect(commandTexts('C:\\Users\\a b\\AppData\\Roaming\\koinographa\\claude-plugin', 'koinographa', 'win32').install.split('\n')[0]).toBe('claude plugin marketplace add "C:\\Users\\a b\\AppData\\Roaming\\koinographa\\claude-plugin"')
  })
  it('quote what a POSIX shell reads specially: a backslash, a dollar, a quote', () => {
    const first = (folder) => commandTexts(folder, 'koinographa', 'linux').install.split('\n')[0]
    expect(first('/a/b\\c')).toBe("claude plugin marketplace add '/a/b\\c'")
    expect(first('/a/$HOME')).toBe("claude plugin marketplace add '/a/$HOME'")
    expect(first("/a/it's")).toBe("claude plugin marketplace add '/a/it'\\''s'")
  })
  it('quote on Windows a path with a % (which cmd.exe expands even then) as well as one with a space', () => {
    expect(commandTexts('C:\\u\\100%\\p', 'koinographa', 'win32').install.split('\n')[0]).toBe('claude plugin marketplace add "C:\\u\\100%\\p"')
    expect(commandTexts('C:\\u\\plain\\p', 'koinographa', 'win32').install.split('\n')[0]).toBe('claude plugin marketplace add C:\\u\\plain\\p')
  })
  it('are chosen by the plugin\'s state: install when missing, update when older, nothing else', () => {
    expect(['missing', 'version', 'ok', 'newer'].map((st) => actionFor(st, 'same'))).toEqual(['install', 'update', null, null])
    expect(['missing', 'version', 'ok', 'newer'].map((st) => actionFor(st, 'elsewhere'))).toEqual(['install', 'update', 'update', null])
  })
})

describe('in the marketplace of a local build, koinographa-dev', () => {
  const dev = 'koinographa-dev'
  const stamp = '1.2.1-dev0-dev.20261212101500'
  it('names the marketplace and the plugin\'s id in every command', () => {
    expect(commandPlan('install', '/f', 'absent', dev)).toEqual([['plugin', 'marketplace', 'add', '/f'], ['plugin', 'install', 'koinographa@koinographa-dev']])
    expect(commandPlan('update', '/f', 'same', dev)).toEqual([['plugin', 'marketplace', 'update', dev], ['plugin', 'update', 'koinographa@koinographa-dev']])
    expect(commandPlan('update', '/f', 'elsewhere', dev)).toEqual([['plugin', 'marketplace', 'remove', dev], ['plugin', 'marketplace', 'add', '/f'], ['plugin', 'install', 'koinographa@koinographa-dev']])
    expect(commandTexts('/f', dev, 'linux').move).toBe('claude plugin marketplace remove koinographa-dev\nclaude plugin marketplace add /f\nclaude plugin install koinographa@koinographa-dev')
  })
  it('reads the install and the marketplace under that name only', async () => {
    const d = await claudeDir({ installed: stamp, market: dev, marketplaces: { [dev]: { source: { source: 'directory', path: '/data/p' } } } })
    expect(await status(stamp, d, dev)).toMatchObject({ state: 'ok', installedVersion: stamp })
    expect((await status(stamp, d, 'koinographa')).state).toBe('missing')
    expect((await where('/data/p', d, undefined, dev)).state).toBe('same')
    expect((await where('/data/p', d, undefined, 'koinographa')).state).toBe('absent')
  })
  it('takes a local build\'s stamp as older or newer by its digits, and a release as newer than the dev cycle', async () => {
    expect((await status(stamp, await claudeDir({ installed: '1.2.1-dev0-dev.20261212101459', market: dev }), dev)).state).toBe('version')
    expect((await status(stamp, await claudeDir({ installed: '1.2.1-dev0-dev.20261212101501', market: dev }), dev)).state).toBe('newer')
    expect((await status(stamp, await claudeDir({ installed: '1.2.1', market: dev }), dev)).state).toBe('newer')
    expect((await status(stamp, await claudeDir({ installed: '1.2.0', market: dev }), dev)).state).toBe('version')
  })
})

describe.skipIf(process.platform === 'win32')('runCommands', () => {
  it('runs each command in turn without a shell, and returns what they print', async () => {
    const calls = []
    const runCommand = async (file, args, opts) => (calls.push({ file, args, opts }), { err: null, stdout: `ran ${args[1]}\n`, stderr: '' })
    const r = await runCommands('/x/bin/claude', commandPlan('install', '/f', 'absent', 'koinographa'), { runCommand, env: { PATH: '/bin' } })
    expect(r.ok).toBe(true)
    expect(r.output).toBe('$ claude plugin marketplace add /f\nran marketplace\n$ claude plugin install koinographa@koinographa\nran install\n')
    expect(calls.map((c) => c.file)).toEqual(['/x/bin/claude', '/x/bin/claude'])
    expect(calls[0].opts.shell).toBeUndefined()
    expect(calls[0].opts.env.PATH.split(':')[0]).toBe('/x/bin')
  })
  it('stops at the first command that fails and says so', async () => {
    const calls = []
    const runCommand = async (file, args) => (calls.push(args), { err: new Error('exit 1'), stdout: '', stderr: 'no such marketplace\n' })
    const r = await runCommands('/x/claude', commandPlan('update', '/f', 'same', 'koinographa'), { runCommand })
    expect(r.ok).toBe(false)
    expect(calls).toHaveLength(1)
    expect(r.output).toContain('no such marketplace')
    expect(r.output).toContain('Failed: exit 1')
    expect(r.commands).toEqual([{ args: 'plugin marketplace update koinographa', ok: false, error: 'no such marketplace' }])
    expect(r.error).toBe('claude plugin marketplace update koinographa failed: no such marketplace')
  })
  it('records each command run, its arguments as one string', async () => {
    const runCommand = async () => ({ err: null, stdout: '', stderr: '' })
    const r = await runCommands('/x/claude', commandPlan('update', '/f', 'same', 'koinographa'), { runCommand })
    expect(r.commands).toEqual([
      { args: 'plugin marketplace update koinographa', ok: true },
      { args: 'plugin update koinographa@koinographa', ok: true },
    ])
  })
  it('gives the error\'s own first line where the command printed nothing on its error output', async () => {
    const runCommand = async () => ({ err: new Error('spawn EACCES\nmore'), stdout: '', stderr: '' })
    const r = await runCommands('/x/claude', [['plugin', 'install', 'x']], { runCommand })
    expect(r.commands).toEqual([{ args: 'plugin install x', ok: false, error: 'spawn EACCES' }])
  })
  it('closes the command\'s standard input, so that a prompt reads end-of-file and cannot hang it', async () => {
    const dir = await tmp()
    const claude = join(dir, 'claude')
    // Reads its input to the end before answering: with an open input it would wait for ever.
    await writeFile(claude, '#!/bin/sh\ncat >/dev/null\necho "read to the end"\n')
    await chmod(claude, 0o755)
    const r = await runCommands(claude, [['plugin', 'update', 'x']])
    expect(r).toEqual({ ok: true, output: '$ claude plugin update x\nread to the end\n', commands: [{ args: 'plugin update x', ok: true }] })
  })
})

// The line `--agent-setup` prints, from the state before and after.
describe('agentSetupReport', () => {
  const state = (plugin, marketplace, { installed = null, disabled = false, version = '0.5.0' } = {}) => ({
    plugin: { state: plugin, disabled, installedVersion: installed, version },
    marketplace: { state: marketplace },
    action: actionFor(plugin, marketplace),
  })
  const update = [
    { args: 'plugin marketplace update koinographa', ok: true },
    { args: 'plugin update koinographa@koinographa', ok: true },
  ]

  it('reports an update that made the plugin current, in the agreed fields and order', () => {
    const r = agentSetupReport({ appVersion: '0.5.0', before: state('version', 'same', { installed: '0.4.0' }), after: state('ok', 'same', { installed: '0.5.0' }), commands: update })
    expect(JSON.stringify(r)).toBe(
      '{"app":"koinographa","appVersion":"0.5.0","pluginBefore":"0.4.0","pluginAfter":"0.5.0","state":"version","marketplace":"same","disabled":false,"action":"update","commands":[{"args":"plugin marketplace update koinographa","ok":true},{"args":"plugin update koinographa@koinographa","ok":true}],"ok":true}',
    )
  })
  it('reports an install from nothing', () => {
    const r = agentSetupReport({ appVersion: '0.5.0', before: state('missing', 'absent'), after: state('ok', 'same', { installed: '0.5.0' }), commands: [] })
    expect(r).toMatchObject({ pluginBefore: null, pluginAfter: '0.5.0', state: 'missing', marketplace: 'absent', action: 'install', ok: true })
  })
  it('is ok with nothing to run where the plugin is current, or newer than the app', () => {
    const ok = state('ok', 'same', { installed: '0.5.0' })
    expect(agentSetupReport({ appVersion: '0.5.0', before: ok })).toMatchObject({ action: null, commands: [], ok: true, pluginAfter: '0.5.0' })
    const newer = state('newer', 'same', { installed: '0.6.0' })
    expect(agentSetupReport({ appVersion: '0.5.0', before: newer })).toMatchObject({ state: 'newer', action: null, ok: true })
    expect(agentSetupReport({ appVersion: '0.5.0', before: newer }).error).toBeUndefined()
  })
  it('counts a plugin turned off as current, and says it is off', () => {
    const off = state('ok', 'same', { installed: '0.5.0', disabled: true })
    expect(agentSetupReport({ appVersion: '0.5.0', before: off })).toMatchObject({ disabled: true, ok: true })
  })
  it('is not ok where something stopped it, and says what', () => {
    const r = agentSetupReport({ appVersion: '0.5.0', before: state('missing', 'absent'), error: "Claude Code's claude command was not found." })
    expect(r).toMatchObject({ action: 'install', commands: [], ok: false, error: "Claude Code's claude command was not found.", pluginAfter: null })
  })
  it('is not ok where the plugin is still not current afterwards', () => {
    const r = agentSetupReport({ appVersion: '0.5.0', before: state('version', 'same', { installed: '0.4.0' }), after: state('version', 'same', { installed: '0.4.0' }), commands: update })
    expect(r).toMatchObject({ ok: false, error: 'The plugin is not current.' })
  })
  it('holds only what is known where no state could be read', () => {
    expect(agentSetupReport({ appVersion: '0.5.0', error: 'boom' })).toEqual({ app: 'koinographa', appVersion: '0.5.0', pluginBefore: null, pluginAfter: null, state: null, marketplace: null, disabled: false, action: null, commands: [], ok: false, error: 'boom' })
  })
  it('takes a plugin at the right version from another folder as not current', () => {
    expect(isCurrent(state('ok', 'elsewhere', { installed: '0.5.0' }))).toBe(false)
    expect(isCurrent(state('ok', 'same', { installed: '0.5.0' }))).toBe(true)
    expect(isCurrent(state('missing', 'absent'))).toBe(false)
    expect(isCurrent(null)).toBe(false)
  })
})
