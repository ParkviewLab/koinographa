// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A person's removal from a question: which elements and side-car questions
// go for a click on the first, a middle and the last question of a chain, and
// how the side-car follows the scene through undo and redo.
import { describe, it, expect } from 'vitest'
import { chainFrom, removalFrom, qidOfPiece, syncRemoved } from '../src/renderer/src/questions.js'
import { removalNotice, exchangeWords } from '../src/renderer/src/notices.js'

const k = (d) => ({ customData: { koinographa: d } })
const el = (id, extra = {}) => ({ id, type: 'rectangle', version: 1, isDeleted: false, ...extra })

// The pieces of one question with its answer, as the board lays them.
function pieces(qid, exchange) {
  const b = `b-${qid}`
  const a = `a-${qid}`
  return [
    el(b, k({ role: 'question', qid, exchange })),
    el(`${qid}-t`, { type: 'text', containerId: b, ...k({ role: 'question-text', exchange }) }),
    el(`${b}-wedge`, { type: 'line', ...k({ role: 'arm', of: b, exchange }) }),
    el(`${b}-sides`, { type: 'line', ...k({ role: 'arm', of: b, exchange }) }),
    el(`${b}-tip`, { type: 'ellipse', ...k({ role: 'tip', of: b, exchange }) }),
    el(a, k({ role: 'answer', qid, exchange })),
    el(`${qid}-at`, { type: 'text', containerId: a, ...k({ role: 'answer-text', exchange }) }),
    el(`${a}-wedge`, { type: 'line', ...k({ role: 'arm', of: a, exchange }) }),
    el(`${a}-sides`, { type: 'line', ...k({ role: 'arm', of: a, exchange }) }),
    el(`l-${qid}`, { type: 'line', ...k({ role: 'link', qid, exchange }) }),
  ]
}
const shape = el('s1', { x: 0, y: 0 })
const record = (id, follows, extra = {}) => ({ id, exchange: 'x1', text: `Question ${id}`, about: 's1', follows, at: `2026-12-0${id.slice(1)}T10:00:00Z`, status: 'answered', answer: `Answer ${id}`, answeredAt: '2026-12-06T10:00:00Z', ...extra })
// A chain q1 <- q2 <- q3, and a second exchange x2 with q4 which stays always.
const questions = [record('q1', null), record('q2', 'q1'), record('q3', 'q2'), record('q4', null, { exchange: 'x2' })]
const scene = () => [shape, ...pieces('q1', 'x1'), ...pieces('q2', 'x1'), ...pieces('q3', 'x1'), ...pieces('q4', 'x2')]
const idsOf = (qid) => pieces(qid, 'x1').map((e) => e.id)

describe('the chain from a question', () => {
  it('is the question and every question after it, never one before it', () => {
    expect([...chainFrom(questions, 'q1')].sort()).toEqual(['q1', 'q2', 'q3'])
    expect([...chainFrom(questions, 'q2')].sort()).toEqual(['q2', 'q3'])
    expect([...chainFrom(questions, 'q3')]).toEqual(['q3'])
    expect([...chainFrom(questions, 'q4')]).toEqual(['q4'])
  })
  it('follows a branch: two follow-ups of one question both go', () => {
    const branched = [...questions, record('q5', 'q2')]
    expect([...chainFrom(branched, 'q2')].sort()).toEqual(['q2', 'q3', 'q5'])
  })
})

describe('a removal from a question', () => {
  it('on the first question takes the whole chain and leaves the other exchange and the shape', () => {
    const plan = removalFrom(scene(), questions, 'q1')
    expect([...plan.ids].sort()).toEqual([...idsOf('q1'), ...idsOf('q2'), ...idsOf('q3')].sort())
    expect(plan.records.map((r) => r.record.id)).toEqual(['q1', 'q2', 'q3'])
  })
  it('on a middle question takes it and the follow-ups after it, and keeps the question and answer before', () => {
    const plan = removalFrom(scene(), questions, 'q2')
    expect([...plan.ids].sort()).toEqual([...idsOf('q2'), ...idsOf('q3')].sort())
    expect([...plan.qids].sort()).toEqual(['q2', 'q3'])
    for (const id of idsOf('q1')) expect(plan.ids.has(id)).toBe(false)
  })
  it('on the last question takes only it, its answer and its link', () => {
    const plan = removalFrom(scene(), questions, 'q3')
    expect([...plan.ids].sort()).toEqual(idsOf('q3').sort())
    expect(plan.records.map((r) => r.record.id)).toEqual(['q3'])
  })
  it('is the same from the answer as from the question, and from an arm', () => {
    const els = scene()
    const by = (id) => els.find((e) => e.id === id)
    expect(qidOfPiece(by('a-q2'), els)).toBe('q2')
    expect(qidOfPiece(by('b-q2'), els)).toBe('q2')
    expect(qidOfPiece(by('a-q2-wedge'), els)).toBe('q2')
    expect(qidOfPiece(by('b-q3-tip'), els)).toBe('q3')
    expect(qidOfPiece(by('s1'), els)).toBeNull()
  })
  it('counts what is live only', () => {
    const els = scene().map((e) => (e.id === 'a-q3' ? { ...e, isDeleted: true } : e))
    expect(removalFrom(els, questions, 'q3').ids.has('a-q3')).toBe(false)
  })
})

describe('the side-car through undo and redo', () => {
  const live = (...qids) => new Set(qids)
  const removed = () => {
    const plan = removalFrom(scene(), questions, 'q2')
    return new Map(plan.records.map((r) => [r.record.id, r]))
  }
  const afterRemoval = questions.filter((q) => q.id === 'q1' || q.id === 'q4')

  it('puts the removed records back, exactly and where they stood, when their balloons are live again (undo)', () => {
    const r = syncRemoved(afterRemoval, removed(), live('q1', 'q2', 'q3', 'q4'))
    expect(r.questions).toEqual(questions)
    expect(r.questions[1]).toBe(questions[1])
  })
  it('takes them out again when the balloons are gone again (redo)', () => {
    const undone = syncRemoved(afterRemoval, removed(), live('q1', 'q2', 'q3', 'q4'))
    const redone = syncRemoved(undone.questions, undone.removed, live('q1', 'q4'))
    expect(redone.questions).toEqual(afterRemoval)
    const again = syncRemoved(redone.questions, redone.removed, live('q1', 'q2', 'q3', 'q4'))
    expect(again.questions).toEqual(questions)
  })
  it('changes nothing while scene and side-car agree', () => {
    const rm = removed()
    const r = syncRemoved(afterRemoval, rm, live('q1', 'q4'))
    expect(r.removed).toBe(rm)
    expect(r.questions).toEqual(afterRemoval)
  })
  it('keeps a record that changed meanwhile as it now is when it is taken out again', () => {
    const undone = syncRemoved(afterRemoval, removed(), live('q1', 'q2', 'q3', 'q4'))
    const edited = undone.questions.map((q) => (q.id === 'q2' ? { ...q, text: 'Edited' } : q))
    const redone = syncRemoved(edited, undone.removed, live('q1', 'q4'))
    expect(redone.removed.get('q2').record.text).toBe('Edited')
    expect(syncRemoved(redone.questions, redone.removed, live('q1', 'q2', 'q3', 'q4')).questions[1].text).toBe('Edited')
  })
  it('leaves a question that was never removed alone, whatever the scene holds', () => {
    const r = syncRemoved(afterRemoval, removed(), live('q1'))
    expect(r.questions.map((q) => q.id)).toEqual(['q1', 'q4'])
  })
})

describe('the notice after a removal', () => {
  it('says what was removed and that Cmd-Z brings it back', () => {
    expect(removalNotice(2, 2)).toBe('2 questions and their answers removed. Cmd-Z brings them back.')
    expect(removalNotice(1, 1)).toBe('1 question and its answer removed. Cmd-Z brings it back.')
    expect(removalNotice(1, 0)).toBe('1 question removed. Cmd-Z brings it back.')
    expect(removalNotice(3, 2)).toBe('3 questions and 2 answers removed. Cmd-Z brings them back.')
    expect(removalNotice(2, 2)).toContain(exchangeWords(1, 2, 2))
  })
})
