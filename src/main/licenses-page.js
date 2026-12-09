// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The page of the Open Source Licenses window, made from the generated legal/
// bundle (see the handbook's electron-tooling.md, "License notices + in-app
// viewer"). It imports nothing from Electron, so that it is tested without it.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const SOURCE_URL = 'https://github.com/ParkviewLab/koinographa'

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const HIGHLIGHTS = [
  { pkg: 'electron', label: 'Electron', role: 'Desktop runtime (Chromium and Node.js)', note: 'MIT · bundles Chromium and Node.js', repo: 'https://github.com/electron/electron' },
  { pkg: '@excalidraw/excalidraw', label: 'Excalidraw', role: 'The board' },
  { pkg: 'react', label: 'React', role: 'Runs the board' },
]

const FONTS =
  'Excalidraw’s fonts, bundled with the board: Assistant, Cascadia Code, Excalifont, Lilita One, Nunito, Virgil and Xiaolai under the SIL Open Font License 1.1; Comic Shanns under the MIT licence. They come with Excalidraw’s package, listed below.'

const STYLE = `
  :root{color-scheme:dark;--bg:#17181a;--panel:#1e1f22;--fg:#dcddde;--muted:#8b8e94;--line:#2f3237;--accent:#e8899a}
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;background:var(--bg);color:var(--fg);font:13px/1.55 system-ui,sans-serif}
  a{color:var(--accent);text-decoration:none} a:hover{text-decoration:underline}
  body{display:flex;flex-direction:column}
  header{padding:16px 22px 12px;border-bottom:1px solid var(--line)}
  h1{margin:0;font-size:13px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}
  .sub{margin-top:4px;font-size:12px;color:var(--muted)}
  main{flex:1;overflow-y:auto;padding:2px 22px 24px;-webkit-user-select:text}
  .st{font-size:10px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:20px 0 10px}
  .cards{display:flex;flex-direction:column;gap:8px}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:9px 13px}
  .hn{font-weight:600} .hr{font-size:12px;color:var(--muted)} .hm{font-size:11px;color:var(--muted)}
  table{width:100%;border-collapse:collapse} th,td{border:1px solid var(--line);padding:5px 10px;text-align:left;font-size:12px}
  th{color:var(--muted)} td.m{color:var(--muted);white-space:nowrap}
  .foot{margin-top:18px;font-size:11px;color:var(--muted);line-height:1.7}
  .missing{padding:48px 0;text-align:center;color:var(--muted);line-height:1.9}
  code{background:var(--panel);padding:1px 6px;border-radius:3px}`

// The page, from the bundle's files in `dir`; a page that says how to make the
// bundle when it is missing. `href(name)` gives a link to a bundle file.
export function licensesPage(dir) {
  const href = (f) => esc(pathToFileURL(join(dir, f)).href)
  const listPath = join(dir, 'oss-licenses.json')
  let body
  if (existsSync(listPath)) {
    const list = JSON.parse(readFileSync(listPath, 'utf8'))
    const byName = Object.fromEntries(list.map((p) => [p.name, p]))
    const cards = HIGHLIGHTS.map((h) => {
      const p = byName[h.pkg]
      const meta = h.note || (p ? `${esc(p.license)}${p.version ? ' · v' + esc(p.version) : ''}` : '')
      const repo = p?.repository || h.repo
      return `<div class="card"><div class="hn">${esc(h.label)}</div><div class="hr">${esc(h.role)}</div><div class="hm">${meta}${repo ? ` · <a href="${esc(repo)}" target="_blank">repository</a>` : ''}</div></div>`
    }).join('')
    const rows = list
      .map((p) => `<tr><td>${p.repository ? `<a href="${esc(p.repository)}" target="_blank">${esc(p.name)}</a>` : esc(p.name)}</td><td class="m">${esc(p.version)}</td><td class="m">${esc(p.license)}</td></tr>`)
      .join('')
    body =
      `<div class="st">Key components</div><div class="cards">${cards}</div>` +
      `<div class="st">Fonts</div><div class="cards"><div class="card"><div class="hr">${esc(FONTS)}</div><div class="hm">Copyrights and full licence texts: <a href="${href('FONTS.txt')}" target="_blank">FONTS.txt</a></div></div></div>` +
      `<div class="st">All bundled packages (${list.length})</div>` +
      `<table><thead><tr><th>Package</th><th>Version</th><th>Licence</th></tr></thead><tbody>${rows}</tbody></table>` +
      `<p class="foot">Chromium and Node.js notices: <a href="${href('LICENSES.chromium.html')}" target="_blank">LICENSES.chromium.html</a> · full texts: <a href="${href('THIRD-PARTY-NOTICES.txt')}" target="_blank">THIRD-PARTY-NOTICES.txt</a> · this app: <a href="${href('LICENSE.txt')}" target="_blank">AGPL-3.0-or-later</a> · <a href="${esc(SOURCE_URL)}" target="_blank">source code</a></p>`
  } else {
    body = '<div class="missing">The licence notices are generated when the app is packaged.<br>Run <code>npm run legal</code> in the project, then reopen this window.</div>'
  }
  return `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>Open Source Licenses</title><style>${STYLE}</style>
<header><h1>Open Source Licenses</h1><div class="sub">Koinographa includes the open-source software below.</div></header>
<main>${body}</main>
<script>addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close() })</script>`
}

