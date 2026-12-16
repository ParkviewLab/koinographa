// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A change the board's window makes to a list of the side-car (its questions,
// its notes), sent to the main process as the entries it changed rather than
// as the whole list, so that an entry the main process changed or added
// meanwhile (an agent's question, an agent's answer, an agent's note) is not
// written over by the window's older copy. Loads without the editor, and is
// used by both processes.

const idOf = (x) => (x && typeof x.id === 'string' ? x.id : null)

// What turns the list `before` into `after`, by id: `set`, the entries added
// or changed (whole); `remove`, the ids taken out; `order`, the ids of `after`
// in order, by which an added entry is put in its place.
export function listPatch(before, after) {
  const was = new Map((Array.isArray(before) ? before : []).filter(idOf).map((x) => [x.id, JSON.stringify(x)]))
  const now = (Array.isArray(after) ? after : []).filter(idOf)
  const kept = new Set(now.map((x) => x.id))
  return {
    set: now.filter((x) => was.get(x.id) !== JSON.stringify(x)),
    remove: [...was.keys()].filter((id) => !kept.has(id)),
    order: now.map((x) => x.id),
  }
}

// The list `list` with `patch` applied: the ids removed taken out, each entry
// set put in place of the entry of its id, or, when the list has none, after
// the nearest entry before it in the patch's order that the list holds (at the
// start when none is). Entries the patch does not name are kept as they are.
export function applyListPatch(list, patch) {
  const remove = new Set(Array.isArray(patch?.remove) ? patch.remove : [])
  const order = Array.isArray(patch?.order) ? patch.order : []
  let out = (Array.isArray(list) ? list : []).filter((x) => !remove.has(idOf(x)))
  for (const x of Array.isArray(patch?.set) ? patch.set : []) {
    const id = idOf(x)
    if (!id) continue
    const i = out.findIndex((y) => idOf(y) === id)
    if (i >= 0) {
      out = [...out.slice(0, i), x, ...out.slice(i + 1)]
      continue
    }
    const at = order.indexOf(id)
    let j = -1
    for (let k = at - 1; k >= 0 && j < 0; k--) j = out.findIndex((y) => idOf(y) === order[k])
    out = j < 0 && at <= 0 ? [x, ...out] : j < 0 ? [...out, x] : [...out.slice(0, j + 1), x, ...out.slice(j + 1)]
  }
  return out
}
