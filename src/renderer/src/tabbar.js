// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A window's tab bar: one tab per open board, the one in front marked. A tab
// is dragged by following the pointer: the bar keeps the pointer, and the
// main process decides where the tab goes (another window's bar, a window of
// its own, or a place in this bar). Under Wayland, where an app is not told
// where the pointer or its windows are on the screen, a tab is dragged with
// the system's drag and drop instead. The drag offers no text, file or link,
// only a data type of the app's own carrying the tab's number, so no other
// app is given anything it can use: each bar and each board's page reports
// a drop of a tab on it, and the main process moves the tab there, or tears
// it out when no surface of the app took it.

import { landingIndex, averageWidth, dragLayout } from './tabdrag.js'

const bar = window.tabbar
const tabsEl = document.getElementById('tabs')
let drag = null // { id, x, y, started, el, pointerId }
let pending = null // a state that arrived during a drag, drawn when it ends
// Under Wayland: whether tabs are dragged with the system's drag and drop,
// and the tab of such a drag that began in this bar, { id, el }.
let systemDrag = false
let sysDrag = null
// The data type a tab carries in the system's drag; the board's preload
// (src/preload/index.js) names the same.
const TAB_TYPE = 'application/x-koinographa-tab'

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
  systemDrag = s.systemDrag === true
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
      if (systemDrag) systemDragTab(el, t)
      else pointerDragTab(el, t)
      return el
    }),
  )
}

// Under Wayland: the tab is dragged with the system's drag and drop, and a
// click selects it.
function systemDragTab(el, t) {
  el.draggable = true
  el.addEventListener('click', () => bar.select(t.id))
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData(TAB_TYPE, String(t.id))
    sysDrag = { id: t.id, el }
    // Marked after the drag's picture is taken, so that the picture is not faded.
    setTimeout(() => sysDrag?.el === el && el.classList.add('dragging'))
    bar.systemDragStart(t.id)
  })
  // Fires in the bar the drag began in, wherever the tab was let go.
  el.addEventListener('dragend', () => {
    if (sysDrag?.el !== el) return
    endSystemDrag()
    bar.systemDragEnd(t.id)
  })
}

// The system's drag that began in this bar is over: the tab is drawn again,
// and a state that arrived during it drawn.
function endSystemDrag() {
  const d = sysDrag
  sysDrag = null
  d.el.classList.remove('dragging')
  if (pending) {
    const p = pending
    pending = null
    render(p)
  } else holdGap()
}
// No pointer reaches the bar during the system's drag, so a press in the bar
// while one is recorded means that its end was never reported: the bar stops
// waiting for it and draws the tabs as they are. Nothing is reported, so
// nothing moves.
document.addEventListener(
  'pointerdown',
  () => {
    if (sysDrag) endSystemDrag()
  },
  true,
)

// Elsewhere: the tab is dragged by following the pointer.
function pointerDragTab(el, t) {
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

bar.onState((s) => (drag || sysDrag ? (pending = s) : render(s)))

// Under Wayland, a tab carried by the system's drag over this bar: the bar is
// outlined and the tabs open a gap where it would land; let go, the tab is
// reported with that place. The gap closes when the drag has not been over
// the bar for a moment, since leaving is not reliably reported.
const carriesTab = (e) => systemDrag && [...(e.dataTransfer?.types ?? [])].includes(TAB_TYPE)
let overTimer = null
function leaveBar() {
  clearTimeout(overTimer)
  tabsEl.classList.remove('over')
  closeGap()
}
document.addEventListener('dragover', (e) => {
  if (!carriesTab(e)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  tabsEl.classList.add('over')
  showGap(e.clientX, sysDrag ? [...tabsEl.children].indexOf(sysDrag.el) : null)
  clearTimeout(overTimer)
  // dragover repeats about every 350 ms whilst the pointer is still.
  overTimer = setTimeout(leaveBar, 600)
})
document.addEventListener('drop', (e) => {
  if (!carriesTab(e) || !e.isTrusted) return
  e.preventDefault()
  clearTimeout(overTimer)
  tabsEl.classList.remove('over')
  const id = Number(e.dataTransfer.getData(TAB_TYPE))
  if (!Number.isInteger(id)) return closeGap()
  holdGap()
  bar.drop(id, indexAt(e.clientX))
})
// A tab of another window is over this bar: `at` is the pointer's place in
// the bar (null when it has left).
bar.onHover((at) => {
  tabsEl.classList.toggle('over', at !== null && at !== false && at !== 'drop')
  if (typeof at?.x === 'number') showGap(at.x, null)
  else if (at === 'drop') holdGap()
  else if (!at) closeGap()
})
