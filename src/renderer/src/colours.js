// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The colours an agent gives a shape: HTML hex codes (#rgb, #rgba, #rrggbb,
// #rrggbbaa; the last two digits or the last digit are the transparency),
// checked here and nowhere trusted blindly.

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

// One colour as given: { value, note }. `value` is the code in lower case, or
// null when none is taken (and `note` says why). Nothing given, nothing said.
export function colour(name, v) {
  if (v === undefined || v === null) return { value: null, note: null }
  if (typeof v !== 'string' || !HEX.test(v.trim())) return { value: null, note: `${name} ${JSON.stringify(v)} was not taken: it must be a hex code such as #001122 or #00112277 (#rgb, #rgba, #rrggbb or #rrggbbaa)` }
  return { value: v.trim().toLowerCase(), note: null }
}

// The ink and fill an item asks for, with the notes for what is not taken.
// `fillable`: whether the item has an inside (rectangle, ellipse, diamond).
export function itemColours(a, { fillable }) {
  const c = colour('color', a.color)
  const f = colour('fill', a.fill)
  const notes = [c.note, f.note].filter(Boolean)
  let fill = f.value
  if (fill && !fillable) {
    notes.push(`fill ${fill} was not taken: only a rectangle, an ellipse or a diamond has an inside`)
    fill = null
  }
  return { color: c.value, fill, notes }
}

