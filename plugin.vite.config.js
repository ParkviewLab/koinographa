// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Builds Koinographa's Claude Code plugin into out/plugin/: the plugin folder
// (plugin/koinographa/, copied), its two scripts bundled with every dependency
// into dist/ (Claude Code copies an installed plugin to a cache of its own, so
// the plugin cannot reach this repository's node_modules), and a local
// marketplace naming it. The plugin's version is the app's with a build stamp
// after it, so that each build is a version Claude Code takes as new; a build
// in CI (GITHUB_ACTIONS set) takes the app's version as it is, a release's or a
// dev build's own.
import { resolve, join } from 'node:path'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const OUT = resolve('out/plugin')
const ROOT = join(OUT, 'koinographa')
const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'))

const pluginFolder = {
  name: 'koinographa-plugin-folder',
  closeBundle() {
    cpSync(resolve('plugin/koinographa'), ROOT, { recursive: true })
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const manifest = JSON.parse(readFileSync(resolve('plugin/koinographa/.claude-plugin/plugin.json'), 'utf8'))
    const version = process.env.GITHUB_ACTIONS ? pkg.version : `${pkg.version}-dev.${stamp}`
    writeFileSync(join(ROOT, '.claude-plugin', 'plugin.json'), JSON.stringify({ ...manifest, version }, null, 2) + '\n')
    mkdirSync(join(OUT, '.claude-plugin'), { recursive: true })
    const market = { name: 'koinographa-dev', owner: { name: 'ParkviewLab' }, plugins: [{ name: 'koinographa', source: './koinographa', description: manifest.description, version }] }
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
