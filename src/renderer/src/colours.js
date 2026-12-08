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

// The keys an item of `add` and of `style` takes (the tool's descriptions in
// src/main/mcp/tools.js), and those the app itself puts on an image item when it
// reads and sizes the file.
export const ADD_KEYS = ['id', 'kind', 'text', 'x', 'y', 'path', 'width', 'height', 'color', 'fill', 'from', 'to']
export const STYLE_KEYS = ['id', 'color', 'fill']
const APP_KEYS = ['dataURL', 'mimeType', 'error', 'sizeNotes']

// The note for the keys of `item` that the tool does not take (an agent that
// passed `backgroundColor` for `fill`), saying which it does; null when every
// key is taken. The item is applied as it is, whatever the note.
export function strangeKeys(item, taken) {
  if (!item || typeof item !== 'object') return null
  const odd = Object.keys(item).filter((k) => !taken.includes(k) && !APP_KEYS.includes(k))
  if (!odd.length) return null
  return `${odd.map((k) => `"${k}"`).join(', ')} ${odd.length === 1 ? 'is a key' : 'are keys'} this item does not take and ${odd.length === 1 ? 'was' : 'were'} ignored; it takes ${taken.join(', ')}`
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


// Marks the elements an agent gave a colour, and the labels bound to them, so
// that the board's look pass keeps it, black included. `made` is what
// convertToExcalidrawElements answered for skeleton items whose colours are
// `inks` (one, or null, for each): the items come first, in order, and every
// label after them (not each beside its item), so a label is known by its
// `containerId`. `mark` is the mark to add to `customData`.
export function markInks(made, inks, mark) {
  const ink = new Map()
  let i = -1
  for (const e of made) {
    if (e.type === 'text' && e.containerId) continue
    i += 1
    if (inks[i]) ink.set(e.id, inks[i])
  }
  return made.map((e) => {
    const colour = ink.get(e.id) ?? (e.containerId ? ink.get(e.containerId) : undefined)
    return colour ? { ...e, ...(e.containerId ? { strokeColor: colour } : {}), customData: { ...e.customData, ...mark } } : e
  })
}
