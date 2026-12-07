// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Builds Koinographa's Claude Code plugin into out/plugin/: the plugin folder
// (plugin/koinographa/, copied), its two scripts bundled with every dependency
// into dist/ (Claude Code may copy an installed plugin to a cache of its own, so
// the plugin must not reach for this repository's node_modules), and a local
// marketplace naming it. The plugin's version is the app's with a build stamp
// after it, so that each build is a version Claude Code takes as new; a build
// in CI (GITHUB_ACTIONS set) takes the app's version as it is, a release's or a
// dev build's own, and its marketplace is `koinographa`, a local build's being
// `koinographa-dev`, so that the two can be known to one machine together.
// The folder is made afresh at every build, so that nothing of an earlier
// build stays in it, and it carries the notices of the packages bundled into
// its scripts (THIRD-PARTY-NOTICES.txt), since Claude Code may copy a plugin
// away from the app and its notices.
import { resolve, join } from 'node:path'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const OUT = resolve('out/plugin')
const ROOT = join(OUT, 'koinographa')
const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))

const ci = Boolean(process.env.GITHUB_ACTIONS)

// The folder of the package a bundled module comes from, or null for the
// project's own modules.
const MODULES = '/node_modules/'
function packageDir(id) {
  const file = id.replace(/^\0/, '').split('?')[0]
  const at = file.lastIndexOf(MODULES)
  if (at < 0) return null
  const [scope, name] = file.slice(at + MODULES.length).split('/')
  return join(file.slice(0, at + MODULES.length), scope.startsWith('@') ? `${scope}/${name}` : scope)
}

// The notices of the packages in `dirs`: each one's name, version and
// licence, and the text of the licence files it carries.
function notices(dirs) {
  const parts = [...dirs]
    .map((dir) => ({ dir, pkg: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) }))
    .sort((a, b) => a.pkg.name.localeCompare(b.pkg.name))
    .map(({ dir, pkg }) => {
      const texts = readdirSync(dir)
        .filter((f) => /^(licen[sc]e|copying|notice)/i.test(f))
        .sort()
        .map((f) => readFileSync(join(dir, f), 'utf8').trim())
      return `${pkg.name} ${pkg.version} (${typeof pkg.license === 'string' ? pkg.license : 'licence not stated'})\n\n${texts.join('\n\n') || 'The package carries no licence file.'}`
    })
  return `Koinographa's Claude Code plugin: the packages bundled into its scripts (dist/), and their licences.\n\n${parts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`
}

const bundled = new Set()
const pluginFolder = {
  name: 'koinographa-plugin-folder',
  buildStart() {
    rmSync(OUT, { recursive: true, force: true })
  },
  generateBundle(_, bundle) {
    for (const chunk of Object.values(bundle)) for (const id of Object.keys(chunk.modules ?? {})) if (packageDir(id)) bundled.add(packageDir(id))
  },
  closeBundle() {
    cpSync(resolve('plugin/koinographa'), ROOT, { recursive: true })
    writeFileSync(join(ROOT, 'THIRD-PARTY-NOTICES.txt'), notices(bundled))
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const manifest = JSON.parse(readFileSync(resolve('plugin/koinographa/.claude-plugin/plugin.json'), 'utf8'))
    const version = ci ? pkg.version : `${pkg.version}-dev.${stamp}`
    writeFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), JSON.stringify({ ...manifest, version }, null, 2) + '\n')
    mkdirSync(join(OUT, '.claude-plugin'), { recursive: true })
    const market = { name: ci ? 'koinographa' : 'koinographa-dev', owner: { name: 'ParkviewLab' }, plugins: [{ name: 'koinographa', source: './koinographa', description: manifest.description, version }] }
    writeFileSync(join(OUT, '.claude-plugin', 'marketplace.json'), JSON.stringify(market, null, 2) + '\n')
  },
}

export default defineConfig({
  plugins: [pluginFolder],
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: true,
    target: 'node22',
    outDir: join(ROOT, 'dist'),
    emptyOutDir: true,
    minify: false,
    rollupOptions: {
      input: { server: resolve('src/plugin/bin/server.js'), hooks: resolve('src/plugin/bin/hooks.js') },
      output: { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' },
    },
  },
})
