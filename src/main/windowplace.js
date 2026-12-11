// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where a window opens at start: the size and place it was left in, brought
// onto a screen that is attached now. Rectangles are `{ x, y, width, height }`
// in screen coordinates; a screen's rectangle is its work area, the part not
// taken by a menu bar or a dock. Under Wayland an app can neither set nor
// read where its windows are, so there a window is recorded and opened with
// its size only, and the system places it.
//
// This module imports nothing from Electron.

export const DEFAULT_SIZE = { width: 1200, height: 800 }
// The least of a window that must lie on a screen for it to count as on it,
// enough to reach its title bar.
export const VISIBLE = { width: 100, height: 50 }

const num = (n) => typeof n === 'number' && Number.isFinite(n)

// The bounds a window is recorded with, from its normal bounds (those it has
// when neither maximised nor in full screen): the size alone under Wayland.
export function recordBounds(normal, { wayland = false } = {}) {
  if (!normal || !num(normal.width) || !num(normal.height)) return null
  const size = { width: Math.round(normal.width), height: Math.round(normal.height) }
  if (wayland || !num(normal.x) || !num(normal.y)) return size
  return { x: Math.round(normal.x), y: Math.round(normal.y), ...size }
}

const overlap = (a, b) => ({ width: Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x), height: Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) })

// Whether enough of the window lies on one of the screens to be reached.
export function onAScreen(bounds, workAreas) {
  return workAreas.some((wa) => {
    const o = overlap(bounds, wa)
    return o.width >= Math.min(VISIBLE.width, bounds.width) && o.height >= Math.min(VISIBLE.height, bounds.height)
  })
}

// What a window is made with: its recorded bounds where they lie on a screen
// attached now; else the primary screen, at its size if that fits the work
// area, centred there, and otherwise at the whole work area. With no bounds
// the default size, the system placing it; under Wayland the size only.
export function windowOptions(bounds, { workAreas = [], primary = null, wayland = false } = {}) {
  if (!bounds || !num(bounds.width) || !num(bounds.height)) return { ...DEFAULT_SIZE }
  const { width, height } = bounds
  if (wayland || !num(bounds.x) || !num(bounds.y)) return { width, height }
  if (!workAreas.length || onAScreen(bounds, workAreas)) return { x: bounds.x, y: bounds.y, width, height }
  const wa = primary ?? workAreas[0]
  if (width <= wa.width && height <= wa.height) return { x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2), width, height }
  return { x: wa.x, y: wa.y, width: wa.width, height: wa.height }
}
