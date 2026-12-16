// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A shape's label given a new text, measured and placed as Excalidraw does when
// a person types it: wrapped within the shape, sized to its lines, centred in
// the shape (or on the middle of an arrow or line), the shape made taller
// where the text needs it and never shorter. Only the text's text, size and
// place change (and the shape's height); everything else is kept.
import { bump } from './look.js'

// `els` with the label `textId` of `shape` showing `text`. `convert` is
// Excalidraw's convertToExcalidrawElements, which does the measuring. Where it
// measures nothing, or the text is empty, only the text itself is replaced.
export function withRelabel(els, shape, textId, text, convert) {
  const t = els.find((e) => e.id === textId)
  const plain = () => els.map((e) => (e.id === textId ? bump(e, { text, originalText: text }) : e))
  if (!t || !text.trim()) return plain()
  const label = {
    text,
    fontFamily: t.fontFamily,
    fontSize: t.fontSize,
    strokeColor: t.strokeColor,
    ...(t.textAlign ? { textAlign: t.textAlign } : {}),
    ...(t.verticalAlign ? { verticalAlign: t.verticalAlign } : {}),
  }
  const linear = shape.type === 'arrow' || shape.type === 'line'
  const skeleton = linear
    ? { type: shape.type, x: shape.x, y: shape.y, width: shape.width, height: shape.height, points: shape.points, roundness: shape.roundness ?? null, label }
    : { type: shape.type, x: shape.x, y: shape.y, width: shape.width, height: shape.height, label }
  const made = convert([skeleton], { regenerateIds: true })
  const n = made.find((e) => e.type === 'text')
  const r = made.find((e) => e.id !== n?.id)
  if (!n || !r) return plain()
  // Excalidraw grows a container to fit its text and never shrinks it, so the
  // converted container's height is the new height, and the text is placed in it.
  const changes = new Map()
  if (!linear && r.height !== shape.height) changes.set(shape.id, { height: r.height })
  changes.set(textId, { text: n.text, originalText: n.originalText ?? text, width: n.width, height: n.height, lineHeight: n.lineHeight, x: n.x, y: n.y })
  return els.map((e) => (changes.has(e.id) ? bump(e, changes.get(e.id)) : e))
}

// `els` with the shape `shape`, which has no label (its text was emptied and
// taken out of it), given a new label `text` in the face, size and colour of
// `label`, measured and placed as Excalidraw does; the shape made taller where
// the text needs it.
export function withNewLabel(els, shape, text, label, convert) {
  const made = convert([{ type: shape.type, x: shape.x, y: shape.y, width: shape.width, height: shape.height, label: { text, ...label } }], { regenerateIds: true })
  const n = made.find((e) => e.type === 'text')
  const r = made.find((e) => e.id !== n?.id)
  if (!n || !r) return els
  const t = { ...n, containerId: shape.id }
  const boundElements = [...(shape.boundElements ?? []).filter((b) => b.type !== 'text'), { id: t.id, type: 'text' }]
  return [...els.map((e) => (e.id === shape.id ? bump(e, { boundElements, ...(r.height !== shape.height ? { height: r.height } : {}) }) : e)), t]
}

// `els` with the free text `t` (a text with no container) showing `text`,
// measured as Excalidraw measures a text typed on the board, in its own face
// and size; its id and its place (x, y) are kept, and so is everything else.
// A text of a fixed width (`autoResize` false, wrapped by Excalidraw within
// its width) keeps its width, and is wrapped within it. Null for a blank text:
// free text is not emptied, but removed.
export const PADDING = 5 // Excalidraw's room between a container and its text, each side
export function withFreeText(els, t, text, convert) {
  if (!text.trim()) return null
  const face = { fontFamily: t.fontFamily, fontSize: t.fontSize, strokeColor: t.strokeColor, ...(t.textAlign ? { textAlign: t.textAlign } : {}) }
  let n
  if (t.autoResize === false) {
    // Wrapped as a label is within a container as wide as the text and its room.
    const made = convert([{ type: 'rectangle', x: t.x, y: t.y, width: t.width + 2 * PADDING, height: 10, label: { text, ...face } }], { regenerateIds: true })
    const m = made.find((e) => e.type === 'text')
    n = m && { text: m.text, originalText: m.originalText, width: t.width, height: m.height, lineHeight: m.lineHeight }
  } else {
    const [m] = convert([{ type: 'text', x: t.x, y: t.y, text, ...face }], { regenerateIds: true })
    n = m?.type === 'text' ? m : null
  }
  if (!n) return els.map((e) => (e.id === t.id ? bump(e, { text, originalText: text }) : e))
  return els.map((e) => (e.id === t.id ? bump(e, { text: n.text, originalText: n.originalText ?? text, width: n.width, height: n.height, lineHeight: n.lineHeight }) : e))
}
