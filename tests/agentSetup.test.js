// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later

// Agent Set-up as wired into the app, with Electron stood in for: the copy at
// start from the plugin the build assembled (out/plugin/ under the app's
// folder), the commands Install runs for each state of Claude Code's files, in
// the marketplace of either name the build gives, the retry of a failed copy,
// and that nothing but a command run through `claude` changes the fake Claude
// configuration folder. The stand-in `claude` is a script that logs its
// arguments and touches a file in that folder whenever it is run, so a code
// path that ran it by mistake would be caught. Ported from Scrinotia's
// tests/agentSetup.test.js.
//
// Every path is under a temporary HOME; PATH is cut down so that no real
// `claude` can be found.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, readdir, stat, chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const fake = vi.hoisted(() => ({ appPath: '', userData: '' }))
vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => fake.appPath, getPath: () => fake.userData },
  BrowserWindow: class {},
  ipcMain: { handle() {} },
  shell: {},
}))
// The icon is an asset import that only the build resolves.
vi.mock('../src/main/icon.js', () => ({ ICON: '' }))

const { installAgentPlugin, currentState, performInstall } = await import('../src/main/agentSetup.js')
const { pluginId } = await import('../src/main/agentPlugin.js')

// The plugin as `npm run build` assembles it, in out/plugin/ of a fake app
// folder: stamped version, named marketplace.
async function fakeApp(home, { market, version }) {
  const app = join(home, 'app')
  const out = join(app, 'out', 'plugin')
  await mkdir(join(out, 'koinographa', '.claude-plugin'), { recursive: true })
  await mkdir(join(out, 'koinographa', 'hooks'), { recursive: true })
  await mkdir(join(out, '.claude-plugin'), { recursive: true })
  await writeFile(join(out, 'koinographa', '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'koinographa', version }, null, 2) + '\n')
  await writeFile(join(out, 'koinographa', 'hooks', 'hooks.json'), '{}\n')
  await writeFile(join(out, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: market, plugins: [{ name: 'koinographa', source: './koinographa', version }] }, null, 2) + '\n')
  return app
}

async function treeOf(dir) {
  const out = {}
  for (const d of await readdir(dir, { withFileTypes: true, recursive: true }).catch(() => [])) {
    const f = join(d.parentPath, d.name)
    out[f] = d.isFile() ? `${(await stat(f)).mtimeMs}:${await readFile(f, 'utf8')}` : 'dir'
  }
  return out
}

// The two builds: a release's (the app's version, marketplace koinographa) and
// a local build's (a build stamp after it, marketplace koinographa-dev).
describe.skipIf(process.platform === 'win32').each([
  ['a CI build', { market: 'koinographa', version: '1.2.0' }],
  ['a local build', { market: 'koinographa-dev', version: '1.2.1-dev0-dev.20261212101500' }],
])('Agent Set-up of %s', (_name, { market, version }) => {
  const id = pluginId(market)
  let home, config, log, saved
  const settle = async ({ installed, marketplace } = {}) => {
    await mkdir(join(config, 'plugins'), { recursive: true })
    if (installed) await writeFile(join(config, 'plugins', 'installed_plugins.json'), JSON.stringify({ version: 2, plugins: { [id]: [{ scope: 'user', version: installed }] } }))
    if (marketplace) await writeFile(join(config, 'plugins', 'known_marketplaces.json'), JSON.stringify({ [market]: { source: { source: 'directory', path: marketplace } } }))
  }
  const ran = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean)

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'koinographa-home-'))
    config = join(home, '.claude')
    log = join(home, 'claude.log')
    fake.appPath = await fakeApp(home, { market, version })
    fake.userData = join(home, 'data')
    await mkdir(config, { recursive: true })
    await mkdir(join(home, '.local', 'bin'), { recursive: true })
    const claude = join(home, '.local', 'bin', 'claude')
    await writeFile(claude, `#!/bin/sh\ncat >/dev/null\necho "$@" >> "${log}"\ntouch "${config}/touched"\n`)
    await chmod(claude, 0o755)
    saved = { HOME: process.env.HOME, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR }
    process.env.HOME = home
    process.env.PATH = '/usr/bin:/bin'
    process.env.CLAUDE_CONFIG_DIR = config
  })
  afterEach(() => {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : (process.env[k] = v)
  })

  it('copies the built plugin at start, as it is: the version and the marketplace name the build gave', async () => {
    await installAgentPlugin()
    const copy = join(fake.userData, 'claude-plugin')
    const plugin = JSON.parse(await readFile(join(copy, 'koinographa', '.claude-plugin', 'plugin.json'), 'utf8'))
    const marketJson = JSON.parse(await readFile(join(copy, '.claude-plugin', 'marketplace.json'), 'utf8'))
    expect(plugin.version).toBe(version)
    expect(marketJson).toMatchObject({ name: market, plugins: [{ version }] })
    const shipped = join(fake.appPath, 'out', 'plugin')
    for (const f of [join('koinographa', '.claude-plugin', 'plugin.json'), join('.claude-plugin', 'marketplace.json'), join('koinographa', 'hooks', 'hooks.json')])
      expect(await readFile(join(copy, f), 'utf8')).toBe(await readFile(join(shipped, f), 'utf8'))
  })

  it('reads the state without touching Claude Code\'s folder, and finds the stand-in claude', async () => {
    await settle({ installed: '0.0.1' })
    const before = await treeOf(config)
    await installAgentPlugin()
    const state = await currentState()
    expect(state.claude).toEqual({ path: join(home, '.local', 'bin', 'claude'), runnable: true })
    expect(state.configDir).toBe(config)
    expect(state.market).toBe(market)
    expect(state.plugin).toMatchObject({ state: 'version', version })
    expect(state.action).toBe('update')
    expect(state.folder).toBe(join(fake.userData, 'claude-plugin'))
    expect(state.folder.startsWith(config)).toBe(false)
    expect(await treeOf(config)).toEqual(before)
    expect(await ran()).toEqual([]) // finding claude does not run it
  })

  it('is ok when what Claude Code has is the copy\'s version, from the copy\'s folder, and not otherwise', async () => {
    await installAgentPlugin()
    const folder = join(fake.userData, 'claude-plugin')
    await settle({ installed: version, marketplace: folder })
    expect(await currentState()).toMatchObject({ plugin: { state: 'ok' }, marketplace: { state: 'same' }, action: null })
    await settle({ installed: version, marketplace: '/the/app/resources/plugin' })
    expect(await currentState()).toMatchObject({ plugin: { state: 'ok' }, marketplace: { state: 'elsewhere' }, action: 'update' })
  })

  it('Install: adds the folder and installs where Claude Code has no marketplace of the name', async () => {
    await settle()
    await installAgentPlugin()
    const folder = (await currentState()).folder
    const r = await performInstall()
    expect(r.ok).toBe(true)
    expect(await ran()).toEqual([`plugin marketplace add ${folder}`, `plugin install ${id}`])
  })

  it('Install: refreshes the marketplace first where it already points at the folder', async () => {
    await installAgentPlugin()
    await settle({ marketplace: join(fake.userData, 'claude-plugin') })
    await performInstall()
    expect(await ran()).toEqual([`plugin marketplace update ${market}`, `plugin install ${id}`])
  })

  it('Install: removes and adds again a marketplace that points elsewhere', async () => {
    await installAgentPlugin()
    await settle({ marketplace: '/old/place' })
    const folder = (await currentState()).folder
    await performInstall()
    expect(await ran()).toEqual([`plugin marketplace remove ${market}`, `plugin marketplace add ${folder}`, `plugin install ${id}`])
  })

  it('Update: refreshes from the folder, or moves the marketplace first when it points elsewhere', async () => {
    await installAgentPlugin()
    const folder = (await currentState()).folder
    await settle({ installed: '0.0.1', marketplace: folder })
    await performInstall()
    expect(await ran()).toEqual([`plugin marketplace update ${market}`, `plugin update ${id}`])
    await writeFile(log, '')
    await settle({ installed: '0.0.1', marketplace: '/old/place' })
    await performInstall()
    expect(await ran()).toEqual([`plugin marketplace remove ${market}`, `plugin marketplace add ${folder}`, `plugin install ${id}`])
  })

  it('Update moves an installation made from the app\'s resources, at the right version, to the app\'s own copy', async () => {
    await installAgentPlugin()
    const folder = (await currentState()).folder
    await settle({ installed: version, marketplace: '/Applications/Koinographa.app/Contents/Resources/plugin' })
    expect((await currentState()).action).toBe('update')
    await performInstall()
    expect(await ran()).toEqual([`plugin marketplace remove ${market}`, `plugin marketplace add ${folder}`, `plugin install ${id}`])
  })

  it('runs nothing where there is nothing to do', async () => {
    await installAgentPlugin()
    await settle({ installed: version, marketplace: join(fake.userData, 'claude-plugin') })
    const r = await performInstall()
    expect(r.ok).toBe(false)
    expect(await ran()).toEqual([])
  })

  it('tries the copy again at Install when the copy at start failed, and takes the names from the new copy', async () => {
    const app = fake.appPath
    fake.appPath = join(home, 'no-such-app')
    await installAgentPlugin().catch(() => {})
    await expect(stat(join(fake.userData, 'claude-plugin'))).rejects.toThrow()
    fake.appPath = app
    await settle()
    const r = await performInstall()
    expect(r.ok).toBe(true)
    expect((await stat(join(fake.userData, 'claude-plugin', '.claude-plugin', 'marketplace.json'))).isFile()).toBe(true)
    expect(await ran()).toEqual([`plugin marketplace add ${join(fake.userData, 'claude-plugin')}`, `plugin install ${id}`])
  })

  it('reports a copy that cannot be made, and runs nothing', async () => {
    fake.appPath = join(home, 'no-such-app')
    await installAgentPlugin().catch(() => {})
    await settle()
    const r = await performInstall()
    expect(r.ok).toBe(false)
    expect(r.output).toContain('could not be copied')
    expect(await ran()).toEqual([])
  })

  it('writes nothing in Claude Code\'s folder except through the commands it runs', async () => {
    await settle({ installed: '0.0.1', marketplace: '/old/place' })
    const before = await treeOf(config)
    // Every path but running claude: copying, reading, finding, and listing the commands.
    await installAgentPlugin()
    await installAgentPlugin()
    await currentState()
    expect(await treeOf(config)).toEqual(before)
    expect(Object.keys(await treeOf(config))).not.toContain(join(config, 'touched'))
    // Running the commands is what reaches the folder: here the stand-in touches it,
    // which shows that the check above would have caught a run made anywhere else.
    await performInstall()
    expect(Object.keys(await treeOf(config))).toContain(join(config, 'touched'))
  })
})
