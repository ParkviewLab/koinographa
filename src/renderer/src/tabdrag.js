// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where a dragged tab would land in a tab bar, and how the other tabs move
// aside to show it. Pure: the rectangles are the tabs' places at rest
// ({ left, width }, in the bar's own coordinates), never their drawn places.

// The place among the tabs for a pointer at x: after each tab whose middle is
// left of it. 0 is before the first tab; rects.length is after the last.
export function landingIndex(x, rects) {
  let index = 0
  for (const r of rects) if (x > r.left + r.width / 2) index++
  return index
}

// The width of the gap a tab opens: the average width of the tabs in the bar.
export function averageWidth(rects) {
  return rects.length ? rects.reduce((sum, r) => sum + r.width, 0) / rects.length : 0
}

// How far each tab is moved sideways whilst a tab is dragged over the bar at
// x. `own` is the index of the dragged tab when it belongs to this bar, else
// null; `width` is the gap to open (the dragged tab's own width when it
// belongs here). Answers { index, shifts }: `index` is the place the tab
// would land (the same number a drop is given), and shifts[k] the offset of
// tab k; the dragged tab itself is carried to the gap.
export function dragLayout(x, rects, own, width) {
  const index = landingIndex(x, rects)
  const shifts = rects.map((_, k) => {
    if (k === own) return 0
    let dx = 0
    if (k >= index) dx += width
    if (own != null && k > own) dx -= width
    return dx
  })
  if (own != null) {
    // The dragged tab goes where the gap is: after the tabs that stay before it.
    const before = rects.reduce((sum, r, k) => sum + (k !== own && k < index ? r.width : 0), 0)
    const first = rects.length ? rects[0].left : 0
    shifts[own] = first + before - rects[own].left
  }
  return { index, shifts }
}
