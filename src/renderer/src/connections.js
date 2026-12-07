// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// How a connection an agent adds between two shapes is stored. Excalidraw
// 0.18.1 drops the bindings of every linear element that is not an arrow when
// it restores a drawing, so a connection that is to keep following its shapes
// is an arrow; a "line" is an arrow without arrowheads, which looks the same
// and which the board's text calls a line. `plain` keeps a true line, for the
// link between a question and its answer (judged by its tag, not its bindings).

export const connectionType = (kind, plain = false) => (kind === 'line' && !plain ? 'arrow' : kind)

export function connectionHeads(kind, plain = false) {
  if (kind === 'arrow') return { endArrowhead: 'arrow' }
  return plain ? {} : { startArrowhead: null, endArrowhead: null }
}

// What an element is to the person and to the agent: an arrow whose two
// arrowheads are both null is a line (the main process applies the same rule
// in `rendition`, src/main/board.js).
export const kindOf = (e) => (e?.type === 'arrow' && e.startArrowhead === null && e.endArrowhead === null ? 'line' : e?.type)
