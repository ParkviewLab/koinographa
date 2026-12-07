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

// The words for removed exchanges: `questions` asked in them and `answered`
// of those that have an answer.
export function exchangeWords(exchanges, questions, answered) {
  if (!questions) return count(exchanges, 'exchange')
  if (answered === questions) return questions === 1 ? '1 question and its answer' : `${questions} questions and their answers`
  if (!answered) return count(questions, 'question')
  return `${count(questions, 'question')} and ${count(answered, 'answer')}`
}

// From what an applied request did: `added` and `removedItems` ({ shape,
// text, image, connection } counts), `relabelled`, `removedExchanges` (a
// count) with `removedQuestions` and `removedAnswers`, `problems`. Answers
// the sentence, with its problems.
export function agentNotice(d) {
  const nouns = ['shape', 'text', 'image', 'connection']
  const added = nouns.filter((k) => d.added?.[k]).map((k) => count(d.added[k], k))
  const did = []
  if (added.length) did.push(`added ${list(added)}`)
  if (d.relabelled) did.push(`relabelled ${count(d.relabelled, 'shape')}`)
  if (d.restyled) did.push(`recoloured ${count(d.restyled, 'shape')}`)
  const gone = nouns.filter((k) => d.removedItems?.[k]).map((k) => count(d.removedItems[k], k))
  if (d.removedExchanges) gone.push(exchangeWords(d.removedExchanges, d.removedQuestions ?? 0, d.removedAnswers ?? 0))
  if (gone.length) did.push(`removed ${list(gone)}`)
  const problems = d.problems?.length ? ` Problems: ${d.problems.join('; ')}.` : ''
  return `The agent ${did.length ? list(did) : 'changed nothing'}.${problems}`
}

// The notice after a person's removal of questions: what went, and that
// Cmd/Ctrl-Z brings it back.
export function removalNotice(questions, answered) {
  const one = questions === 1
  return `${exchangeWords(1, questions, answered)} removed. Cmd/Ctrl-Z brings ${one ? 'it' : 'them'} back.`
}
