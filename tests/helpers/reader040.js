// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The side-car's reader of Koinographa 0.4.0, unchanged through 0.5.1: its
// `cleanState`, `unreadEntries` and `extraKeys` (src/main/board.js at the tag
// v0.4.0), the part of its `applyAnswer` that takes an agent's answers
// (src/main/agentside.js at v0.4.0), and the way its board writes a side-car
// back (the board's state, then the entries it could not read, with its
// unknown keys; `sidecarOut` in openBoard and `answerOnDisk`). Copied here, as
// they were, so that a side-car written by this version can be read and
// written back as 0.4.0 would, after this version's reader has changed.
import { sidecarText } from '../../src/main/files.js'

const NO_STATE = { editing: false, review: false, reviewAt: null, questions: [], notes: [] }
const STATE_KEYS = new Set(['type', 'version', ...Object.keys(NO_STATE)])
export const extraKeys = (raw) => Object.fromEntries(Object.entries(raw ?? {}).filter(([k]) => !STATE_KEYS.has(k)))
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const optText = (v) => v == null || typeof v === 'string'
const readable = (x, ids, texts, statuses) => isObject(x) && ids.every((k) => typeof x[k] === 'string') && texts.every((k) => optText(x[k])) && (x.status === undefined || statuses.includes(x.status))
const QUESTION_STATUS = ['draft', 'open', 'answered']
const NOTE_STATUS = ['open', 'confirmed', 'corrected', 'dismissed']
function cleanQuestion(q) {
  if (!readable(q, ['id', 'exchange'], ['text', 'about', 'follows', 'at', 'answer', 'answeredAt'], QUESTION_STATUS)) return null
  const rest = { ...q }
  delete rest.picture
  return { ...rest, text: q.text ?? '', about: q.about ?? null, follows: q.follows ?? null, at: q.at ?? null, status: q.status ?? 'open', answer: q.answer ?? null, answeredAt: q.answeredAt ?? null }
}
function cleanNote(n) {
  if (!readable(n, ['id', 'shape'], ['text', 'at', 'reply', 'answeredAt'], NOTE_STATUS)) return null
  return { ...n, text: n.text ?? '', at: n.at ?? null, status: n.status ?? 'open', reply: n.reply ?? null, answeredAt: n.answeredAt ?? null }
}
export function cleanState(raw) {
  const review = raw?.review === true
  return {
    editing: raw?.editing === true,
    review,
    reviewAt: review && typeof raw.reviewAt === 'string' ? raw.reviewAt : null,
    questions: (Array.isArray(raw?.questions) ? raw.questions : []).map(cleanQuestion).filter(Boolean),
    notes: (Array.isArray(raw?.notes) ? raw.notes : []).map(cleanNote).filter(Boolean),
  }
}
export function unreadEntries(raw) {
  const left = (list, clean) => (Array.isArray(list) ? list.filter((x) => !clean(x)) : [])
  return { questions: left(raw?.questions, cleanQuestion), notes: left(raw?.notes, cleanNote) }
}
// The agent's answers, as 0.4.0 takes them.
export function applyAnswers(state, answers, at = 'T') {
  const problems = []
  const next = { ...state, questions: [...state.questions] }
  for (const a of answers) {
    const text = typeof a?.text === 'string' ? a.text.trim() : ''
    const i = next.questions.findIndex((q) => q.id === a?.id)
    if (!text) problems.push(`answer to ${a?.id ?? '(no id)'}: it has no text`)
    else if (i < 0 || next.questions[i].status === 'draft') problems.push(`answer to ${a?.id ?? '(no id)'}: no question with that id has been sent to you`)
    else next.questions[i] = { ...next.questions[i], status: 'answered', answer: text, answeredAt: at }
  }
  return { state: cleanState(next), problems }
}
// A side-car as 0.4.0 writes it back after changing its state with `change`
// (the state as it reads it, to the state it writes): what it could not read
// follows what it could, with the keys it does not know.
export function rewrite(raw, change = (s) => s) {
  const state = change(cleanState(raw))
  const unread = unreadEntries(raw)
  return JSON.parse(sidecarText({ ...state, questions: [...state.questions, ...unread.questions], notes: [...state.notes, ...unread.notes] }, extraKeys(raw)))
}
