// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The page of the Agent Set-up window: Claude Code and the plugin's
// state, the Install or Update button, what the commands printed, and the
// commands as text. The page is drawn from data with textContent, never
// interpolated into markup. It asks main for the state and runs the commands
// through `window.agentSetup`, which the window's preload provides. Ported from
// Scrinotia's src/main/agentSetupPage.js, in Koinographa's colours.

const STYLE = `
  :root{color-scheme:dark;--bg:#17181a;--panel:#1e1f22;--fg:#dcddde;--muted:#8b8e94;--line:#2f3237;--accent:#e8899a}
  *{box-sizing:border-box}
  html,body{margin:0;background:var(--bg);color:var(--fg);font:13px/1.55 system-ui,sans-serif}
  main{padding:18px 24px 26px}
  h1{margin:0 0 6px;font-size:16px}
  h2{margin:22px 0 6px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
  p{margin:0 0 8px;max-width:46em}
  .muted{color:var(--muted)}
  code,pre{font-family:ui-monospace,Menlo,Consolas,monospace}
  pre{margin:0;padding:10px 12px;background:var(--panel);border:1px solid var(--line);border-radius:6px;white-space:pre-wrap;word-break:break-word;font-size:12px;line-height:1.5;-webkit-user-select:text;user-select:text}
  .block{position:relative;margin-bottom:8px}
  .block button{position:absolute;top:6px;right:6px}
  button{font:inherit;font-size:12px;color:var(--fg);background:#26282c;border:1px solid var(--line);border-radius:5px;padding:2px 10px;cursor:pointer}
  button:hover:not(:disabled){border-color:var(--accent)}
  button:disabled{opacity:.5;cursor:default}
  #go{margin-top:4px;padding:4px 16px}
  #out{margin-top:10px}
  [hidden]{display:none!important}`

const SCRIPT = `
const api = window.agentSetup
const $ = (id) => document.getElementById(id)
let busy = false

const PLUGIN_LINES = {
  missing: () => 'Not installed.',
  version: (s) => 'Installed at version ' + s.plugin.installedVersion + '; this Koinographa carries version ' + (s.plugin.version || '(unknown)') + '. Update to bring it level.',
  newer: (s) => 'Installed at version ' + s.plugin.installedVersion + ', which is newer than this app (version ' + s.plugin.version + '). Nothing to update here.',
  ok: (s) => 'Installed, version ' + s.plugin.installedVersion + ', the version this Koinographa carries.' + (s.marketplace && s.marketplace.state === 'elsewhere' ? ' It comes from another folder; Update moves it to this copy.' : ''),
}
const OFF = ' It is turned off: turn it on in Claude Code (the /plugin command in a session); Install and Update do not turn it on, and leave it off.'

function render(s) {
  $('claude').textContent = s.claude
    ? 'Found: ' + s.claude.path + (s.claude.runnable ? '' : ' (a shell script, which Koinographa cannot run; run the commands below by hand)')
    : 'Not found. Install Claude Code, then reopen this window; the commands below can be run once it is installed.'
  $('plugin').textContent = PLUGIN_LINES[s.plugin.state](s) + (s.plugin.disabled ? OFF : '')
  $('config').textContent = "Read from Claude Code's folder " + s.configDir + '.'
  $('note').textContent = s.note || ''
  $('move').textContent = s.texts.move
  for (const el of document.querySelectorAll('.market')) el.textContent = s.market
  const go = $('go')
  const can = s.action && s.claude && s.claude.runnable
  go.hidden = !can
  go.textContent = s.action === 'update' ? 'Update' : 'Install'
  go.disabled = busy
  $('install').textContent = s.texts.install
  $('update').textContent = s.texts.update
  $('folder').textContent = s.folder
}

async function refresh() {
  render(await api.state())
}

$('go').addEventListener('click', async () => {
  busy = true
  $('go').disabled = true
  $('out').hidden = false
  $('out').textContent = 'Running…'
  try {
    const r = await api.run()
    $('out').textContent = (r.output || '(no output)') + (r.ok ? '' : '\\nNothing further was run.')
    render(r.state)
  } catch (e) {
    $('out').textContent = 'Could not run: ' + e.message
  }
  busy = false
  $('go').disabled = false
})

document.addEventListener('click', (e) => {
  const id = e.target.dataset && e.target.dataset.copy
  if (!id) return
  const r = document.createRange()
  r.selectNodeContents($(id))
  const s = getSelection()
  s.removeAllRanges()
  s.addRange(r)
  document.execCommand('copy')
  s.removeAllRanges()
  e.target.textContent = 'Copied'
  setTimeout(() => (e.target.textContent = 'Copy'), 1200)
})
addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close() })
// The state is read again whenever the window comes to the front, so that a
// change made in Claude Code is shown without reopening it.
addEventListener('focus', () => { if (!busy) refresh() })
refresh()`

export function agentSetupPage() {
  return `<!doctype html><meta charset="utf-8"><title>Agent Set-up</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>${STYLE}</style><main>
<h1>Agent Set-up</h1>
<p>Koinographa carries a plugin for Claude Code that connects each session to the board tools, wakes a session when one asks for a Review, and gives it the rules for boards. Koinographa changes nothing in Claude Code's own folder; Install and Update run Claude Code's own plugin commands.</p>
<h2>Claude Code</h2>
<p id="claude">Looking…</p>
<h2>Plugin</h2>
<p id="plugin">Looking…</p>
<p id="config" class="muted"></p>
<button id="go" hidden>Install</button>
<pre id="out" hidden></pre>
<p class="muted">Claude Code must be restarted, or <code>/reload-plugins</code> run in a session, for new sessions to see the plugin.</p>
<h2>The commands, to run by hand</h2>
<p>Koinographa keeps its copy of the plugin, at its own version, in <code id="folder"></code>. Install it once:</p>
<div class="block"><pre id="install"></pre><button data-copy="install">Copy</button></div>
<p>After an update of Koinographa, update it:</p>
<div class="block"><pre id="update"></pre><button data-copy="update">Copy</button></div>
<p>If Claude Code already has a marketplace named <code class="market">koinographa</code> from another folder, remove it, add this one and install the plugin afresh, in place of either of the above, since removing the marketplace uninstalls the plugin (the button does this itself):</p>
<div class="block"><pre id="move"></pre><button data-copy="move">Copy</button></div>
<p id="note" class="muted"></p>
</main>
<script>${SCRIPT}</script>`
}
