// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A queue that runs the tasks given to it one at a time, in the order given:
// each starts when the one before it has settled, whether it succeeded or
// failed. `idle()` settles when every task given so far has.

export function oneAtATime() {
  let last = Promise.resolve()
  const run = (task) => {
    const result = last.then(task)
    last = result.catch(() => {})
    return result
  }
  run.idle = () => last
  return run
}
