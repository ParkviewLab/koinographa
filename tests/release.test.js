// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
// What the release wiring promises: the plugin has no top-level bin/ folder and
// no Node program, its hooks are bash scripts that everything naming them
// finds, and its MCP server is the app's, over HTTP; the licences page is made
// from the legal/ bundle and says how to make it when it is missing; no
// Windows installer is configured anywhere.
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { licensesPage } from '../src/main/licenses-page.js'
import { LICENCES } from '../scripts/fonts.mjs'
import { manualHtml, inline } from '../src/main/manual-page.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const PLUGIN = 'plugin/koinographa'

describe('the plugin folder', () => {
  it('has no top-level bin/ folder, and no Node program', () => {
    expect(existsSync(new URL(`../${PLUGIN}/bin`, import.meta.url))).toBe(false)
    expect(existsSync(new URL(`../${PLUGIN}/dist`, import.meta.url))).toBe(false)
    expect(existsSync(new URL(`../${PLUGIN}/hooks/node.sh`, import.meta.url))).toBe(false)
  })

  it('runs its hooks with bash, from scripts that are there, and names the app\'s server', () => {
    const hooks = JSON.parse(read(`${PLUGIN}/hooks/hooks.json`))
    const commands = Object.values(hooks.hooks).flatMap((es) => es.flatMap((e) => e.hooks.map((h) => h.command)))
    expect(commands.length).toBeGreaterThan(0)
    for (const c of commands) {
      const m = /^bash "\$\{CLAUDE_PLUGIN_ROOT\}\/(hooks\/[a-z-]+\.sh)"$/.exec(c)
      expect(m, c).toBeTruthy()
      expect(existsSync(new URL(`../${PLUGIN}/${m[1]}`, import.meta.url))).toBe(true)
      expect(read(`${PLUGIN}/${m[1]}`)).not.toMatch(/\bnode\b/)
    }
    const mcp = JSON.parse(read(`${PLUGIN}/.mcp.json`))
    expect(mcp).toEqual({ mcpServers: { koinographa: { type: 'http', url: 'http://127.0.0.1:35877/mcp' } } })
  })
})

describe('the licences page', () => {
  it('lists the packages of the bundle, escaped, with links to its files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'koinographa-legal-'))
    writeFileSync(join(dir, 'oss-licenses.json'), JSON.stringify([{ name: 'react', version: '18.3.1', license: 'MIT', repository: 'https://github.com/facebook/react' }, { name: '<b>x', version: '1', license: 'ISC', repository: null }]))
    const html = licensesPage(dir)
    expect(html).toContain('color-scheme:dark')
    expect(html).toContain('<meta name="color-scheme" content="dark">')
    expect(html).toContain('All bundled packages (2)')
    expect(html).toContain('&lt;b&gt;x')
    expect(html).not.toContain('<b>x')
    expect(html).toContain('THIRD-PARTY-NOTICES.txt')
    expect(html).toContain('FONTS.txt')
    expect(html).not.toContain('Liberation')
    for (const { name } of Object.values(LICENCES)) expect(html).toContain(name)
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
    expect(read('electron.vite.config.js')).toContain('pkg.version')
    expect(pkg.scripts.legal).toContain('legal:prepare')
  })
})

describe('the manual page', () => {
  it('makes headings, paragraphs, lists, code and links, escaping everything else', () => {
    const html = manualHtml('<!--\nSPDX\n-->\n\n# T\n\nA <b>x</b> and `c<d` and **s** and [l](https://example.org/a).\nSecond line.\n\n- one\n- two\n\n```\nclaude <x>\n```\n')
    expect(html).not.toContain('SPDX')
    expect(html).toContain('<h1>T</h1>')
    expect(html).toContain('A &lt;b&gt;x&lt;/b&gt; and <code>c&lt;d</code> and <strong>s</strong> and <a href="https://example.org/a" target="_blank">l</a>. Second line.')
    expect(html).toContain('<ul>\n<li>one</li>\n<li>two</li>\n</ul>')
    expect(html).toContain('<pre><code>claude &lt;x&gt;</code></pre>')
  })

  it('links only to http and https addresses', () => {
    expect(inline('[x](javascript:alert(1))')).not.toContain('<a ')
  })

  it('renders the shipped manual, whole', () => {
    const md = read('docs/manual.md')
    const html = manualHtml(md)
    expect(html).toContain('<h1>Koinographa manual</h1>')
    expect(html).toContain('<hr>')
    expect(html).toContain('<p class="foot">© 2026')
    expect(html).not.toContain('**')
    expect(html).not.toContain('\uE000')
    expect(html).not.toContain('](')
    expect(html).not.toContain('`')
    expect(html).not.toContain('<sub>')
    // No line of the source is left as literal text of a paragraph or an item.
    for (const l of html.split('\n')) {
      const m = /^<(?:p|li)[^>]*>(.*)$/.exec(l)
      if (m) expect(m[1]).not.toMatch(/^(#{1,6} |---|\d+\. |\* |- )/)
    }
  })

  it('ends a list at a line that follows it directly', () => {
    expect(manualHtml('- one\n- two\nafter\n')).toBe('<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n<p>after</p>')
  })

  it('is shipped with the app', () => {
    expect(read('electron-builder.yml')).toContain('from: docs/manual.md')
  })
})
