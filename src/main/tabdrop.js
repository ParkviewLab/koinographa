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
// for a drop that may be reported just after it (the trial waited as long).
export const DROP_WAIT_MS = 150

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

// Which drags a surface of the app took. A drop may be reported before or
// just after the drag's end; `start` forgets a mark left from an earlier drag
// of the tab (a drag whose drop emptied its window reports no end, since its
// tab bar has closed), `took` marks the tab as taken, and `ended` answers
// whether it was taken, forgetting the mark.
export function createDropTracker() {
  const taken = new Set()
  return {
    start: (id) => void taken.delete(id),
    took: (id) => void taken.add(id),
    ended: (id) => taken.delete(id),
  }
}
