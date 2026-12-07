// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The page of the manual window, made from the manual's Markdown (docs/manual.md,
// shipped with the app). It reads the small subset the manual is written in:
// headings (levels 1 to 3), paragraphs, bulleted lists, fenced code, a rule
// (`---`), a footer line set in `<sub>`, and within a line code spans, bold and
// links. It imports nothing from Electron, so that it is tested
// without it, and it escapes everything before it marks anything up.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

// Spans within a line, on text already escaped. Only http(s) links are made.
export function inline(text) {
  const codes = []
  let t = esc(text).replace(/`([^`]+)`/g, (_, c) => `\uE000${codes.push(`<code>${c}</code>`) - 1}\uE000`)
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank">$1</a>')
  return t.replace(/\uE000(\d+)\uE000/g, (_, i) => codes[Number(i)])
}

export function manualHtml(markdown) {
  const lines = markdown.replace(/^<!--[\s\S]*?-->\s*/, '').split('\n')
  const out = []
  let para = []
  let list = false
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`)
    para = []
  }
  const closeList = () => {
    if (list) out.push('</ul>')
    list = false
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.startsWith('```')) {
      flush()
      closeList()
      const code = []
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) code.push(lines[i])
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
      continue
    }
    const h = /^(#{1,3}) (.*)$/.exec(line)
    if (h) {
      flush()
      closeList()
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`)
      continue
    }
    if (/^-{3,}\s*$/.test(line)) {
      flush()
      closeList()
      out.push('<hr>')
      continue
    }
    // The footer: a line set in <sub>, as the handbook's Markdown footers are.
    const sub = /^<sub>(.*)<\/sub>\s*$/.exec(line)
    if (sub) {
      flush()
      closeList()
      out.push(`<p class="foot">${inline(sub[1])}</p>`)
      continue
    }
    const li = /^- (.*)$/.exec(line)
    if (li) {
      flush()
      if (!list) out.push('<ul>')
      list = true
      out.push(`<li>${inline(li[1])}</li>`)
      continue
    }
    if (!line.trim()) {
      flush()
      closeList()
      continue
    }
    // A line that is neither a list item nor blank ends a list before it.
    closeList()
    para.push(line.trim())
  }
  flush()
  closeList()
  return out.join('\n')
}

const STYLE = `
  :root{color-scheme:dark;--bg:#17181a;--panel:#1e1f22;--fg:#dcddde;--muted:#8b8e94;--line:#2f3237;--accent:#e8899a}
  *{box-sizing:border-box}
  html,body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.65 system-ui,sans-serif}
  main{max-width:46rem;margin:0 auto;padding:8px 28px 56px;-webkit-user-select:text}
  h1{font-size:22px;margin:28px 0 12px} h2{font-size:17px;margin:32px 0 8px;padding-top:12px;border-top:1px solid var(--line)} h3{font-size:14px;margin:22px 0 6px;color:var(--muted);letter-spacing:.04em;text-transform:uppercase}
  p,li{margin:0 0 10px} hr{border:0;border-top:1px solid var(--line);margin:36px 0 12px} .foot{font-size:12px;color:var(--muted)} ul{padding-left:22px}
  a{color:var(--accent);text-decoration:none} a:hover{text-decoration:underline}
  code{font:12.5px ui-monospace,Menlo,monospace;background:var(--panel);padding:1px 5px;border-radius:3px}
  pre{background:var(--panel);border:1px solid var(--line);border-radius:4px;padding:10px 14px;overflow-x:auto} pre code{background:none;padding:0}`

export function manualPage(markdown) {
  return `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>Koinographa Manual</title><style>${STYLE}</style>
<main>${manualHtml(markdown)}</main>
<script>addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close() })</script>`
}
