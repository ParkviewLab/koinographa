// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A window's tab bar: one tab per open board, the one in front marked. A tab
// is dragged by following the pointer, never by the system's drag and drop,
// so that a dragged tab carries nothing another app could take: the bar keeps
// the pointer, and the main process decides where the tab goes (another
// window's bar, a window of its own, or a place in this bar). Under Wayland,
// where an app is not told where the pointer is on the screen, a drag only
// reorders the tabs within this bar.

const bar = window.tabbar
const tabsEl = document.getElementById('tabs')
let drag = null // { id, x, y, started, el }
let pending = null // a state that arrived during a drag, drawn when it ends

// The place among this bar's tabs for a pointer at clientX: after each tab
// whose middle is left of it. The main process asks it of a bar a tab is
// dropped on.
function indexAt(clientX) {
  let index = 0
  for (const el of tabsEl.children) {
    const r = el.getBoundingClientRect()
    if (clientX > r.left + r.width / 2) index++
  }
  return index
}
window.indexAt = indexAt

function render(s) {
  tabsEl.replaceChildren(
    ...s.tabs.map((t) => {
      const el = document.createElement('div')
      el.className = 'tab' + (t.id === s.front ? ' front' : '')
      el.title = t.draft ? `${t.name} (not saved to a folder yet)` : t.path
      const name = document.createElement('span')
      name.className = 'name' + (t.draft ? ' draft' : '')
      name.textContent = t.name
      const close = document.createElement('button')
      close.type = 'button'
      close.textContent = '×'
      close.title = 'Close Tab'
      close.addEventListener('pointerdown', (e) => e.stopPropagation())
      close.addEventListener('click', (e) => {
        e.stopPropagation()
        bar.close(t.id)
      })
      el.append(name, close)
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return
        drag = { id: t.id, x: e.screenX, y: e.screenY, started: false, el }
        el.setPointerCapture(e.pointerId)
      })
      el.addEventListener('pointermove', (e) => {
        if (!drag || drag.started || Math.hypot(e.screenX - drag.x, e.screenY - drag.y) < 6) return
        drag.started = true
        el.classList.add('dragging')
        bar.dragStart(t.id)
      })
      const end = (e) => {
        if (!drag) return
        const d = drag
        drag = null
        if (!d.started) {
          if (e.type === 'pointerup') bar.select(t.id)
        } else {
          const inside = e.clientX >= 0 && e.clientY >= 0 && e.clientX < window.innerWidth && e.clientY < window.innerHeight
          bar.dragEnd(t.id, e.type === 'pointerup' && inside ? indexAt(e.clientX) : null)
        }
        if (pending) {
          const p = pending
          pending = null
          render(p)
        } else d.el.classList.remove('dragging')
      }
      el.addEventListener('pointerup', end)
      el.addEventListener('pointercancel', end)
      return el
    }),
  )
}

bar.onState((s) => (drag ? (pending = s) : render(s)))
bar.onHover((on) => tabsEl.classList.toggle('over', on))
