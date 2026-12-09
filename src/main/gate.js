// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The window's generation. Each time the window opens a board, and each time
// the main process puts another board in its place, the generation moves on;
// a write that carries an earlier one (from a page since reloaded, or for a
// board no longer shown) is refused, so that it cannot reach the wrong board.

export function createGate() {
  let generation = 0
  return {
    // A new generation; the earlier ones are refused from now on.
    next: () => ++generation,
    current: () => generation,
    admits: (token) => Number.isInteger(token) && token > 0 && token === generation,
  }
}
