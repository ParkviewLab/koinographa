// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The notice shown when an agent changes the board, in what the person sees:
// shapes, texts, images, connections, questions with their answers.

// What kind of thing an added item is, to the person.
export function nounOf(kind) {
  if (kind === 'image') return 'image'
  if (kind === 'text') return 'text'
  if (kind === 'arrow' || kind === 'line') return 'connection'
  return 'shape'
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const list = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0])

// From what an applied request did: `added` ({ shape, text, image,
// connection } counts), `relabelled`, `removedShapes`, `removedExchanges`,
// `problems`. Answers the sentence, with its problems.
export function agentNotice(d) {
  const added = ['shape', 'text', 'image', 'connection'].filter((k) => d.added?.[k]).map((k) => count(d.added[k], k))
  const did = []
  if (added.length) did.push(`added ${list(added)}`)
  if (d.relabelled) did.push(`relabelled ${count(d.relabelled, 'shape')}`)
  const gone = []
  if (d.removedShapes) gone.push(count(d.removedShapes, 'shape'))
  if (d.removedExchanges) gone.push(d.removedExchanges === 1 ? '1 question and its answer' : `${d.removedExchanges} questions and their answers`)
  if (gone.length) did.push(`removed ${list(gone)}`)
  const problems = d.problems?.length ? ` Problems: ${d.problems.join('; ')}.` : ''
  return `The agent ${did.length ? list(did) : 'changed nothing'}.${problems}`
}
