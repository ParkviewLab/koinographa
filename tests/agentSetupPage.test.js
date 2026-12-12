// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom

// The Agent Set-up page, run in jsdom against a stand-in for the
// preload's `window.agentSetup`: what it shows for each state of Claude Code
// and of the plugin, and what its button does. Ported from Scrinotia's
// tests/agentSetupPage.test.js.

import { describe, it, expect } from 'vitest'
import { JSDOM } from 'jsdom'
import { agentSetupPage } from '../src/main/agentSetupPage.js'
import { commandTexts } from '../src/main/agentPlugin.js'

const folder = '/data/claude-plugin'
const state = (plugin, claude = { path: '/x/bin/claude', runnable: true }, market = 'koinographa') => ({
  folder,
  market,
  configDir: '/home/a/.claude',
  note: null,
  texts: commandTexts(folder, market, 'linux'),
  marketplace: { state: 'absent', path: null },
  plugin: { installedVersion: null, version: '2.0.0', disabled: false, ...plugin },
  action: { missing: 'install', version: 'update' }[plugin.state] ?? null,
  claude,
})

async function open(initial, api = {}) {
  const dom = new JSDOM(agentSetupPage(), {
    runScripts: 'dangerously',
    beforeParse(window) {
      window.agentSetup = { state: async () => initial, run: async () => ({ ok: true, output: '', state: initial }), ...api }
    },
  })
  await new Promise((r) => setTimeout(r, 10))
  const $ = (id) => dom.window.document.getElementById(id)
  return { $, dom }
}

describe('Agent Set-up page', () => {
  it('shows Claude Code found, its path, and an Install button when the plugin is missing', async () => {
    const { $ } = await open(state({ state: 'missing' }))
    expect($('claude').textContent).toBe('Found: /x/bin/claude')
    expect($('plugin').textContent).toBe('Not installed.')
    expect($('go').hidden).toBe(false)
    expect($('go').textContent).toBe('Install')
  })
  it('shows an Update button, and both versions, when the plugin is of another version', async () => {
    const { $ } = await open(state({ state: 'version', installedVersion: '1.0.0' }))
    expect($('plugin').textContent).toContain('version 1.0.0')
    expect($('plugin').textContent).toContain('version 2.0.0')
    expect($('go').textContent).toBe('Update')
    expect($('go').hidden).toBe(false)
  })
  it('has no button when the plugin is installed at the app\'s version', async () => {
    const { $ } = await open(state({ state: 'ok', installedVersion: '2.0.0' }))
    expect($('plugin').textContent).toContain('the version this Koinographa carries')
    expect($('go').hidden).toBe(true)
  })
  it('has no button, and says it is turned off, for a plugin that is turned off at the right version', async () => {
    const { $ } = await open(state({ state: 'ok', disabled: true, installedVersion: '2.0.0' }))
    expect($('plugin').textContent).toContain('turned off')
    expect($('go').hidden).toBe(true)
  })
  it('says it is turned off and also offers Update when it is turned off and of another version', async () => {
    const { $ } = await open(state({ state: 'version', disabled: true, installedVersion: '1.0.0' }))
    expect($('plugin').textContent).toContain('turned off')
    expect($('plugin').textContent).toContain('version 1.0.0')
    expect($('go').hidden).toBe(false)
    expect($('go').textContent).toBe('Update')
  })
  it('says a later installed version is newer than this app, with no button', async () => {
    const { $ } = await open(state({ state: 'newer', installedVersion: '3.0.0' }))
    expect($('plugin').textContent).toContain('newer than this app')
    expect($('go').hidden).toBe(true)
  })
  it('shows which Claude Code folder was read', async () => {
    const { $ } = await open(state({ state: 'missing' }))
    expect($('config').textContent).toContain('/home/a/.claude')
  })
  it('lists the move of a marketplace from another folder, and shows a note about % where there is one', async () => {
    const withNote = { ...state({ state: 'missing' }), note: 'The folder\'s path contains %' }
    const { $ } = await open(withNote)
    expect($('move').textContent).toBe('claude plugin marketplace remove koinographa\nclaude plugin marketplace add /data/claude-plugin\nclaude plugin install koinographa@koinographa')
    expect($('note').textContent).toContain('contains %')
  })
  it('names the marketplace of a local build in the commands and the text about moving it', async () => {
    const { $ } = await open(state({ state: 'missing' }, undefined, 'koinographa-dev'))
    expect($('install').textContent).toBe('claude plugin marketplace add /data/claude-plugin\nclaude plugin install koinographa@koinographa-dev')
    expect($('move').textContent).toBe('claude plugin marketplace remove koinographa-dev\nclaude plugin marketplace add /data/claude-plugin\nclaude plugin install koinographa@koinographa-dev')
    expect(Array.from($('move').ownerDocument.querySelectorAll('.market')).map((e) => e.textContent)).toEqual(['koinographa-dev'])
  })
  it('says an installation from another folder, at the right version, is moved by Update, and offers it', async () => {
    const elsewhere = { ...state({ state: 'ok', installedVersion: '2.0.0' }), marketplace: { state: 'elsewhere', path: '/old' }, action: 'update' }
    const { $ } = await open(elsewhere)
    expect($('plugin').textContent).toContain('another folder')
    expect($('go').hidden).toBe(false)
    expect($('go').textContent).toBe('Update')
  })
  it('says when Claude Code is not found, and offers no button', async () => {
    const { $ } = await open(state({ state: 'missing' }, null))
    expect($('claude').textContent).toMatch(/^Not found/)
    expect($('go').hidden).toBe(true)
  })
  it('offers no button for a claude it cannot run, and says to use the commands', async () => {
    const { $ } = await open(state({ state: 'missing' }, { path: 'C:\\n\\claude.cmd', runnable: false }))
    expect($('claude').textContent).toContain('run the commands below by hand')
    expect($('go').hidden).toBe(true)
  })
  it('lists the commands and the folder for running by hand, and the restart note', async () => {
    const { $, dom } = await open(state({ state: 'ok', installedVersion: '2.0.0' }))
    expect($('install').textContent).toBe('claude plugin marketplace add /data/claude-plugin\nclaude plugin install koinographa@koinographa')
    expect($('update').textContent).toBe('claude plugin marketplace update koinographa\nclaude plugin update koinographa@koinographa')
    expect($('folder').textContent).toBe(folder)
    expect(dom.window.document.body.textContent).toContain('/reload-plugins')
  })
  it('runs the commands on a click, shows what they printed, and shows the state read afterwards', async () => {
    const { $, dom } = await open(state({ state: 'missing' }), {
      run: async () => ({ ok: true, output: '$ claude plugin install koinographa@koinographa\ninstalled\n', state: state({ state: 'ok', installedVersion: '2.0.0' }) }),
    })
    $('go').click()
    await new Promise((r) => setTimeout(r, 10))
    expect($('out').hidden).toBe(false)
    expect($('out').textContent).toContain('installed')
    expect($('plugin').textContent).toContain('Installed, version 2.0.0')
    expect($('go').hidden).toBe(true)
    expect(dom.window.document.querySelector('script')).not.toBeNull()
  })
  it('shows what a failed run printed, and keeps the button', async () => {
    const { $ } = await open(state({ state: 'missing' }), {
      run: async () => ({ ok: false, output: '$ claude plugin install x\nFailed: exit 1\n', state: state({ state: 'missing' }) }),
    })
    $('go').click()
    await new Promise((r) => setTimeout(r, 10))
    expect($('out').textContent).toContain('Failed: exit 1')
    expect($('go').hidden).toBe(false)
    expect($('go').disabled).toBe(false)
  })
  it('draws data as text, never as markup', async () => {
    const { $ } = await open(state({ state: 'version', installedVersion: '<img src=x onerror=alert(1)>' }, { path: '/x/<b>claude', runnable: true }))
    expect($('plugin').querySelector('img')).toBeNull()
    expect($('claude').querySelector('b')).toBeNull()
  })
})
