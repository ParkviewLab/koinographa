// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board's look, and the tag that marks the pieces of a question's
// exchange. Taken from garnet-scoping's board (at 44879d2) into a module of
// its own, which loads without the editor, so that it can be tested.

// Text in Helvetica, the system's own face, and shapes and connections drawn
// with straight, sharp lines.
export const NORMAL_FONT = 2 // Helvetica, in the file format's font numbering
// Midnight-blue ground and cream-yellow ink, which replaces the default black.
export const GROUND = '#0b1226'
export const INK = '#f7f0d2'
// Black, and an earlier, deeper yellow, are replaced by the board's ink.
export const DEFAULT_INKS = new Set(['#1e1e1e', '#000000', '#f2e2a0'])
// The colours of the person's questions and the agent's answers.
export const QC = { fill: '#e1f5ee', ink: '#085041', line: '#1d9e75' }
export const AC = { fill: '#faeeda', ink: '#633806', line: '#ba7517' }
// Questions and answers are see-through, so that they read as something other
// than the drawing and the drawing shows through where there is no free space
// for them: the balloon with its arm and tip, the answer's note and the link
// are this opaque, in fill and outline together (the element's `opacity`,
// which a bound text does not inherit: Excalidraw draws each element with its
// own), and the link is this thick. Their text stays at full strength.
export const SEE_THROUGH = 85
export const LINK_WIDTH = 4
export const PLAIN = { roughness: 0, roundness: null }
export const PLAIN_APP_STATE = { currentItemStrokeColor: INK, currentItemRoughness: 0, currentItemFontFamily: NORMAL_FONT, currentItemRoundness: 'sharp', currentItemArrowType: 'sharp' }

// An element changed by the app: a new version, so that a merge by element
// keeps the change.
export const bump = (e, changes) => ({ ...e, ...changes, version: (e.version ?? 1) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() })

// The board has one look: straight lines, Helvetica and yellow ink. A rough
// line, another face or black ink (from a drawing made elsewhere, a paste, or
// an edit made outside) is brought to it.
// A colour an agent gave explicitly (even black) is kept: such an element
// carries `customData.explicitInk`.
export const EXPLICIT = { explicitInk: true }
const plainInk = (e) => DEFAULT_INKS.has(e.strokeColor) && !e.customData?.explicitInk
export const offStyle = (e) => Boolean(e.roughness || plainInk(e) || (e.type === 'text' && e.fontFamily !== NORMAL_FONT))
export const straighten = (els) =>
  els.map((e) => (offStyle(e) ? bump(e, { roughness: 0, ...(plainInk(e) ? { strokeColor: INK } : {}), ...(e.type === 'text' ? { fontFamily: NORMAL_FONT } : {}) }) : e))

// The pieces of a question's exchange (balloon, arm, tip, answer, link) carry
// their role in the element's customData, under Koinographa's name; a board
// carried over from garnet-scoping has them under garnet-scoping's.
export const tag = (e) => e?.customData?.koinographa ?? e?.customData?.garnet ?? null
export const tagged = (data) => ({ customData: { koinographa: data } })

// What a save would write, in short: the elements as they are (deleted ones
// included), and which images on the board have their data. Two scenes with
// one signature write one drawing; a sum of versions cannot tell a deletion
// from an edit elsewhere, so it is not used to tell whether to save.
export function sceneSignature(elements, files = {}) {
  const used = elements.filter((e) => e.type === 'image' && !e.isDeleted && e.fileId).map((e) => e.fileId)
  const present = [...new Set(used)].filter((id) => typeof files?.[id]?.dataURL === 'string').sort()
  return `${JSON.stringify(elements)}\n${present.join(',')}`
}
