// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Changes held back from a board's files: the window's drawing, while the
// drawing changed on disk under it, and the board's questions, notes and
// Review, while the side-car did. Before the board is closed, replaced, saved
// elsewhere, renamed or moved, the person settles them: Keep mine writes them
// over the copies on disk, Discard takes the copies on disk, Cancel stops the
// action. Nothing held is let go unasked.
//
// This module imports nothing from Electron, so that it can be tested alone.

const nothing = (h) => !h?.drawing && !h?.sidecar

// `pending(settle)` writes what can be written (settling held changes as
// `settle` says: 'keep', 'reload', or null to settle nothing) and answers what
// is still held, as `{ drawing, sidecar }`. `ask(held)` answers 'keep',
// 'discard' or 'cancel'. `settleSidecar(choice)` settles the side-car in the
// main process, for when the window did not.
// Answers `{ go: true }` when the action may proceed; `{ go: false }` when the
// person cancelled; `{ go: false, held }` when what was kept could not be
// written.
export async function settleHeld({ pending, ask, settleSidecar }) {
  const held = await pending(null)
  if (nothing(held)) return { go: true }
  const choice = await ask(held)
  if (choice !== 'keep' && choice !== 'discard') return { go: false }
  const settle = choice === 'keep' ? 'keep' : 'reload'
  let after = await pending(settle)
  if (after?.sidecar) {
    await settleSidecar(settle)
    after = await pending(null)
  }
  return nothing(after) ? { go: true } : { go: false, held: after }
}
