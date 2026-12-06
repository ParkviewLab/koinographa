// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
// What the release wiring promises: the plugin's launcher is outside a top-level
// bin/ folder and everything that names it finds it; the licences page is made
// from the legal/ bundle and says how to make it when it is missing; no
// Windows installer is configured anywhere.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { licensesPage } from '../src/main/licenses-page.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const PLUGIN = 'plugin/koinographa'

describe('the plugin folder', () => {
  it('has no top-level bin/ folder, and keeps its launcher in hooks/', () => {
    expect(existsSync(new URL(`../${PLUGIN}/bin`, import.meta.url))).toBe(false)
    expect(existsSync(new URL(`../${PLUGIN}/hooks/node.sh`, import.meta.url))).toBe(true)
  })

  it('has the hooks and the MCP server run the launcher where it is', () => {
    const hooks = JSON.parse(read(`${PLUGIN}/hooks/hooks.json`))
    const commands = Object.values(hooks.hooks).flatMap((es) => es.flatMap((e) => e.hooks.map((h) => h.command)))
    expect(commands.length).toBeGreaterThan(0)
    for (const c of commands) expect(c).toContain('${CLAUDE_PLUGIN_ROOT}/hooks/node.sh')
    const mcp = JSON.parse(read(`${PLUGIN}/.mcp.json`))
    expect(mcp.mcpServers.koinographa.args[0]).toBe('${CLAUDE_PLUGIN_ROOT}/hooks/node.sh')
  })
})

describe('the licences page', () => {
  it('lists the packages of the bundle, escaped, with links to its files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'koinographa-legal-'))
    writeFileSync(join(dir, 'oss-licenses.json'), JSON.stringify([{ name: 'react', version: '18.3.1', license: 'MIT', repository: 'https://github.com/facebook/react' }, { name: '<b>x', version: '1', license: 'ISC', repository: null }]))
    const html = licensesPage(dir)
    expect(html).toContain('All bundled packages (2)')
    expect(html).toContain('&lt;b&gt;x')
    expect(html).not.toContain('<b>x')
    expect(html).toContain('THIRD-PARTY-NOTICES.txt')
  })

  it('says how to make the bundle when it is missing', () => {
    expect(licensesPage(mkdtempSync(join(tmpdir(), 'koinographa-nolegal-')))).toContain('npm run legal')
  })
})

describe('the packaging', () => {
  it('builds no Windows installer', () => {
    const yml = read('electron-builder.yml')
    expect(yml).not.toMatch(/^win:|^nsis:/m)
    for (const f of ['.github/workflows/release.yml', '.github/workflows/dev-release.yml']) {
      const w = read(f)
      expect(w).not.toContain('windows-latest')
      expect(w).not.toContain('.exe')
    }
  })

  it('takes the version from package.json alone', () => {
    const pkg = JSON.parse(read('package.json'))
    expect(read('plugin.vite.config.js')).toContain('pkg.version')
    expect(pkg.scripts.legal).toContain('legal:prepare')
  })
})
