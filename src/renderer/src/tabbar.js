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

import { landingIndex, averageWidth, dragLayout } from './tabdrag.js'

const bar = window.tabbar
const tabsEl = document.getElementById('tabs')
let drag = null // { id, x, y, started, el, pointerId }
let pending = null // a state that arrived during a drag, drawn when it ends

// The place among this bar's tabs for a pointer at clientX: after each tab
// whose middle is left of it. The main process asks it of a bar a tab is
// dropped on.
function indexAt(clientX) {
  return landingIndex(clientX, restRects())
}
window.indexAt = indexAt

// The tabs' places at rest: transforms do not alter them.
const restRects = () => [...tabsEl.children].map((el) => ({ left: el.offsetLeft, width: el.offsetWidth }))

// Shows where a dragged tab would land at clientX: the other tabs slide aside
// and open a gap. `own` is the dragged tab's index here, or null for a tab
// from another window (the gap is then the average tab's width).
function showGap(clientX, own) {
  const rects = restRects()
  const width = own != null ? rects[own].width : averageWidth(rects)
  const { shifts } = dragLayout(clientX, rects, own, width)
  ;[...tabsEl.children].forEach((el, k) => (el.style.transform = shifts[k] ? `translateX(${shifts[k]}px)` : ''))
}
// A drop keeps the gap until the bar is drawn again in its new order, so that
// the tabs go straight from the gap to their places; should no new order
// come (the tab went nowhere), the gap closes after a moment.
let holdTimer = null
function holdGap() {
  clearTimeout(holdTimer)
  holdTimer = setTimeout(closeGap, 400)
}
function closeGap() {
  clearTimeout(holdTimer)
  for (const el of tabsEl.children) el.style.transform = ''
}

function render(s) {
  // New tabs are drawn without a gap or a transition.
  clearTimeout(holdTimer)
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
      // A dot on a board attached to at least one session.
      if (t.sessions?.length) {
        const dot = document.createElement('span')
        dot.className = 'dot'
        dot.title = `Attached to: ${t.sessions.join(', ')}`
        el.append(name, dot, close)
      } else el.append(name, close)
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return
        drag = { id: t.id, x: e.screenX, y: e.screenY, started: false, el, pointerId: e.pointerId }
        el.setPointerCapture(e.pointerId)
      })
      el.addEventListener('pointermove', (e) => {
        if (!drag || drag.started || Math.hypot(e.screenX - drag.x, e.screenY - drag.y) < 6) return
        drag.started = true
        el.classList.add('dragging')
        bar.dragStart(t.id)
      })
      el.addEventListener('pointermove', (e) => {
        if (!drag || !drag.started) return
        const inside = e.clientX >= 0 && e.clientY >= 0 && e.clientX < window.innerWidth && e.clientY < window.innerHeight
        if (inside) showGap(e.clientX, [...tabsEl.children].indexOf(el))
        else closeGap()
      })
      el.addEventListener('pointerup', (e) => {
        if (!drag) return
        const d = finish(true)
        if (!d.started) bar.select(t.id)
        else {
          const inside = e.clientX >= 0 && e.clientY >= 0 && e.clientX < window.innerWidth && e.clientY < window.innerHeight
          bar.dragEnd(t.id, inside ? indexAt(e.clientX) : null)
        }
      })
      el.addEventListener('pointercancel', cancel)
      return el
    }),
  )
}

// The drag ends: the tab is drawn again, and a state that arrived during it
// drawn. Answers the drag that ended.
function finish(dropped = false) {
  const d = drag
  drag = null
  if (pending) {
    const p = pending
    pending = null
    render(p)
  } else {
    d.el.classList.remove('dragging')
    if (dropped && d.started) holdGap()
    else closeGap()
  }
  return d
}

// The drag is given up, by Escape or because the pointer was taken away: the
// tab stays where it was.
function cancel() {
  if (!drag) return
  const d = finish()
  try {
    d.el.releasePointerCapture(d.pointerId)
  } catch {}
  if (d.started) bar.dragCancel(d.id)
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') cancel()
})

bar.onState((s) => (drag ? (pending = s) : render(s)))
// A tab of another window is over this bar: `at` is the pointer's place in
// the bar (null when it has left).
bar.onHover((at) => {
  tabsEl.classList.toggle('over', at !== null && at !== false && at !== 'drop')
  if (typeof at?.x === 'number') showGap(at.x, null)
  else if (at === 'drop') holdGap()
  else if (!at) closeGap()
})
