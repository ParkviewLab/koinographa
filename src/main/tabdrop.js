// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where a tab dragged by the system's drag and drop goes, under Wayland. The
// outcome is decided by which of the app's surfaces took the drop (a window's
// tab bar or a tab's page), never by positions on the screen: a Wayland
// session tells an app neither where the pointer is nor where its windows are
// (found in trying tabs by hand on Ubuntu, 2026-11-24). Pure: the main
// process carries the answers out with the registry's moves.
//
// This module imports nothing from Electron.

// How long the main process waits, after the drag's source reports its end,
// for a drop that may be reported just after it, and for the Escape key's
// release, which reached the app 64 to 95 ms after a drag given up with
// Escape (docs/tabs-under-wayland.md, "Escape, 2026-12-09"). The first trial
// waited 150 ms for a drop alone.
export const DROP_WAIT_MS = 250

// What becomes of a dragged tab. `from` is the window it is in; `drop` is the
// surface that took it, `{ surface: 'bar', win, index }` (the place under the
// drop among that bar's tabs) or `{ surface: 'page', win }`, or null when no
// surface of the app took it; `alone` is whether it is its window's only tab.
// Answers `{ move: { win, index } }` (within one window it reorders),
// `{ tearOut: true }` (a new window, placed by the system) or `{ stay: true }`.
export function dropOutcome({ from, drop, alone }) {
  if (drop?.surface === 'bar') return { move: { win: drop.win, index: Number.isInteger(drop.index) ? drop.index : Infinity } }
  if (drop?.surface === 'page') return drop.win === from ? { stay: true } : { move: { win: drop.win, index: Infinity } }
  // Let go where no surface of the app took it. A window's only tab stays:
  // the window would be all the new window is, and under Wayland an app
  // cannot move its window to where the tab was let go.
  return alone ? { stay: true } : { tearOut: true }
}

// The system's drags open, one per tab, each with a token of its own, and
// whether a surface of the app took it. A drop may be reported before or just
// after the drag's end, so a drag stays open until its end has been waited
// on. `start(id, win)` opens a drag of tab `id` from window `win`, replacing
// any earlier drag of the tab (a drag whose drop emptied its window reports
// no end, since its tab bar has closed), and answers its token. `current(id)`
// answers the open drag of the tab, `{ token, win }`, or null. `took(id)`
// marks the open drag of the tab as taken and answers true, or answers false
// when the tab has no open drag or its drag was taken already: a drop is
// accepted only once, and only for a drag still open. `ended(id, token)`
// settles the drag of that token and answers 'taken', 'cancelled' or
// 'untaken'; it answers 'stale' when another drag of the tab has begun since,
// which the drag of that token then leaves alone. `cancelled()` marks the
// most recently begun open drag that no surface has taken as given up (Escape
// was pressed, and a drag given up is told apart from one let go nowhere only
// by that key); `ended` then answers 'cancelled' for it. An earlier drag
// still in its wait is not marked, a drag already taken stays taken, and a
// drag begun after the Escape is not affected by it.
export function createDropTracker() {
  const open = new Map() // tab id → { token, win, taken, given: false }
  let next = 1
  return {
    start(id, win) {
      const token = next++
      open.set(id, { token, win, taken: false, given: false })
      return token
    },
    current(id) {
      const d = open.get(id)
      return d ? { token: d.token, win: d.win } : null
    },
    took(id) {
      const d = open.get(id)
      if (!d || d.taken) return false
      d.taken = true
      return true
    },
    cancelled() {
      let latest = null
      for (const d of open.values()) if (!d.taken && (!latest || d.token > latest.token)) latest = d
      if (latest) latest.given = true
    },
    ended(id, token) {
      const d = open.get(id)
      if (!d || d.token !== token) return 'stale'
      open.delete(id)
      return d.taken ? 'taken' : d.given ? 'cancelled' : 'untaken'
    },
  }
}
