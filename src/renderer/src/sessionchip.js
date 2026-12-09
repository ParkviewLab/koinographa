// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The chip at the right of a board's header: the sessions the board is
// attached to, and a small menu under it to attach it to another or detach
// it. The menu uses the main process's own attach and detach (the Board
// menu's), so that the two cannot disagree.

const el = (tag, cls, text) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text != null) e.textContent = text
  return e
}

// A speech bubble, drawn here: no icon library is added for it.
function bubble() {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('width', '13')
  svg.setAttribute('height', '13')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', 'M2.5 2.5h11a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H8L4.5 14v-3h-2a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1z')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '1.3')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  return svg
}

// `kg` is the window.koinographa.board bridge; `container` is the page, which the
// menu (returned, to be added to it) is positioned in, under the chip.
export function createSessionChip(kg, container) {
  const chip = el('button', 'session-chip muted')
  chip.type = 'button'
  chip.dataset.ui = 'board-session-chip'
  chip.setAttribute('aria-haspopup', 'menu')
  chip.setAttribute('aria-expanded', 'false')
  const label = el('span', 'session-chip-text', 'No session')
  chip.append(bubble(), label)
  chip.title = 'The sessions this board is attached to'

  const menu = el('div', 'session-menu')
  menu.dataset.ui = 'board-session-menu'
  menu.setAttribute('role', 'menu')
  menu.hidden = true

  function update(summary) {
    const text = summary?.text ?? 'No session'
    label.textContent = text
    chip.classList.toggle('muted', !summary?.names?.length)
    // An open menu follows a change made elsewhere (an agent, the Board menu, a session ending).
    if (!menu.hidden) kg.sessions().then((data) => data && !menu.hidden && draw(data), () => {})
    chip.title = summary?.names?.length ? `Attached to: ${summary.names.join(', ')}` : 'No session is attached to this board. A Review would reach no one.'
  }

  const item = (s, ticked) => {
    const b = el('button', 'session-item')
    b.type = 'button'
    b.setAttribute('role', 'menuitemcheckbox')
    b.setAttribute('aria-checked', String(ticked))
    b.append(el('span', 'session-tick', ticked ? '✓' : ''), el('span', 'session-name', s.name))
    if (s.folder) b.append(el('span', 'session-folder', s.folder))
    if (ticked && s.running === false) b.append(el('span', 'session-folder', 'not running'))
    b.addEventListener('click', async () => {
      const data = await kg.toggleSession(s.id).catch(() => null)
      if (data) draw(data)
    })
    return b
  }

  function draw(data) {
    const rows = [el('div', 'session-caption', 'Sessions this board is attached to')]
    if (data.attached.length) rows.push(...data.attached.map((s) => item(s, true)))
    else rows.push(el('div', 'session-none', 'None. A Review would reach no one.'))
    rows.push(el('div', 'session-caption', 'Other sessions with the plugin'))
    if (data.others.length) rows.push(...data.others.map((s) => item(s, false)))
    else rows.push(el('div', 'session-none', 'None running.'))
    menu.replaceChildren(...rows)
    // The keyboard reaches the lines with the arrows.
    const first = menu.querySelector('.session-item')
    if (first && !menu.contains(document.activeElement)) first.tabIndex = 0
  }

  function close(refocus = true) {
    if (menu.hidden) return
    menu.hidden = true
    chip.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', outside, true)
    if (refocus) chip.focus()
  }
  function outside(e) {
    if (!menu.contains(e.target) && !chip.contains(e.target)) close(false)
  }
  async function open() {
    const data = await kg.sessions().catch(() => null)
    if (!data) return
    draw(data)
    const c = container.getBoundingClientRect()
    const r = chip.getBoundingClientRect()
    menu.style.top = `${r.bottom - c.top + 4}px`
    menu.style.right = `${Math.max(4, c.right - r.right)}px`
    menu.hidden = false
    chip.setAttribute('aria-expanded', 'true')
    document.addEventListener('pointerdown', outside, true)
  }

  chip.addEventListener('click', () => (menu.hidden ? open() : close()))
  chip.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && menu.hidden) {
      e.preventDefault()
      open()
    }
  })
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    }
    const items = [...menu.querySelectorAll('.session-item')]
    const i = items.indexOf(document.activeElement)
    if (e.key === 'ArrowDown' && items.length) (items[i + 1] ?? items[0]).focus()
    if (e.key === 'ArrowUp' && items.length) (items[i - 1] ?? items[items.length - 1]).focus()
  })
  // Escape closes it from the chip, too.
  chip.addEventListener('keydown', (e) => e.key === 'Escape' && close())

  return { chip, menu, update }
}
