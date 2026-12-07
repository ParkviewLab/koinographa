// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A person's removal from a question: which elements and side-car questions
// go for a click on the first, a middle and the last question of a chain, and
// how the side-car follows the scene through undo and redo.
import { describe, it, expect } from 'vitest'
import { chainFrom, removalFrom, qidOfPiece, lostQuestions, applyRemoval, putBackPieces, keepRecords, syncKept } from '../src/renderer/src/questions.js'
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
    expect(plan.records.map((r) => r.id)).toEqual(['q1', 'q2', 'q3'])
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
    expect(plan.records.map((r) => r.id)).toEqual(['q3'])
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

describe('the side-car through undo, redo and every removal', () => {
  const kept0 = new Map()
  const seen = new Set(['q1', 'q2', 'q3', 'q4'])
  const live = (...qids) => new Set(qids)
  const person = () => keepRecords(kept0, removalFrom(scene(), questions, 'q2').records, questions)
  const afterRemoval = questions.filter((q) => q.id === 'q1' || q.id === 'q4')

  it('puts the removed records back, exactly, when their balloons are live again (undo)', () => {
    const r = syncKept(afterRemoval, person(), live('q1', 'q2', 'q3', 'q4'), seen)
    expect(r.questions).toEqual(questions)
    expect(r.questions[1]).toBe(questions[1])
  })
  it('takes them out again when the balloons are gone again (redo), and back again after', () => {
    const undone = syncKept(afterRemoval, person(), live('q1', 'q2', 'q3', 'q4'), seen)
    const redone = syncKept(undone.questions, undone.kept, live('q1', 'q4'), seen)
    expect(redone.questions).toEqual(afterRemoval)
    expect(syncKept(redone.questions, redone.kept, live('q1', 'q2', 'q3', 'q4'), seen).questions).toEqual(questions)
  })
  it('changes nothing while scene and side-car agree', () => {
    const kept = person()
    const r = syncKept(afterRemoval, kept, live('q1', 'q4'), seen)
    expect(r.kept).toBe(kept)
    expect(r.questions).toBe(afterRemoval)
  })
  it('keeps a record that changed meanwhile as it now is when it is taken out again', () => {
    const undone = syncKept(afterRemoval, person(), live('q1', 'q2', 'q3', 'q4'), seen)
    const edited = undone.questions.map((q) => (q.id === 'q2' ? { ...q, text: 'Edited' } : q))
    const redone = syncKept(edited, undone.kept, live('q1', 'q4'), seen)
    expect(redone.kept.get('q2').record.text).toBe('Edited')
    expect(syncKept(redone.questions, redone.kept, live('q1', 'q2', 'q3', 'q4'), seen).questions[1].text).toBe('Edited')
  })
  it('takes out of the side-car, and keeps, a question whose balloon went by any path (a reload, a settling)', () => {
    const r = syncKept(questions, kept0, live('q1', 'q2', 'q3'), seen)
    expect(r.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3'])
    expect(r.kept.get('q4').record).toBe(questions[3])
    expect(syncKept(r.questions, r.kept, live('q1', 'q2', 'q3', 'q4'), seen).questions).toEqual(questions)
  })
  it('does not touch a question whose balloon was never live on this page', () => {
    const r = syncKept(questions, kept0, live('q1'), new Set(['q1']))
    expect(r.questions).toBe(questions)
  })
  it('keeps the records after an agent removes another exchange meanwhile', () => {
    const kept = person()
    // The agent removes x2 (q4): kept as well, never dropping the person's.
    const agent = keepRecords(kept, [questions[3]], afterRemoval)
    const left = afterRemoval.filter((q) => q.id !== 'q4')
    const undone = syncKept(left, agent, live('q1', 'q2', 'q3'), seen)
    expect(undone.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3'])
    expect(undone.questions[1]).toBe(questions[1])
  })
  it('puts a chain removed whole back though an agent then removes its exchange (nothing left to remove)', () => {
    const kept = keepRecords(kept0, removalFrom(scene(), questions, 'q1').records, questions)
    const left = questions.filter((q) => q.id === 'q4')
    const r = syncKept(left, kept, live('q1', 'q2', 'q3', 'q4'), seen)
    expect(r.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3', 'q4'])
  })
  it('puts a record back at its relative place, not at its index', () => {
    const list = [record('qA', null), record('q2', null), record('qB', null)]
    const kept = keepRecords(kept0, [list[1]], list)
    // The agent removes qA's exchange meanwhile; the person's undo brings q2 back.
    const agent = keepRecords(kept, [list[0]], [list[0], list[2]])
    const r = syncKept([list[2]], agent, new Set(['q2', 'qB']), new Set(['qA', 'q2', 'qB']))
    expect(r.questions.map((q) => q.id)).toEqual(['q2', 'qB'])
    // With qA still there, q2 goes after it.
    expect(syncKept([list[0], list[2]], kept, new Set(['qA', 'q2', 'qB']), new Set(['qA', 'q2', 'qB'])).questions.map((q) => q.id)).toEqual(['qA', 'q2', 'qB'])
  })
})

describe('a question added by the person', () => {
  it('is one step: undo takes it out of the side-car and keeps its record, redo puts it back', () => {
    const q5 = record('q5', null, { status: 'draft', answer: null, answeredAt: null })
    const list = [...questions, q5]
    const seen = new Set(['q1', 'q2', 'q3', 'q4', 'q5'])
    const undone = syncKept(list, new Map(), new Set(['q1', 'q2', 'q3', 'q4']), seen)
    expect(undone.questions).toEqual(questions)
    const redone = syncKept(undone.questions, undone.kept, new Set(['q1', 'q2', 'q3', 'q4', 'q5']), seen)
    expect(redone.questions).toEqual(list)
    expect(redone.questions[4]).toBe(q5)
  })
})

// The scene after the person deletes `ids` (the Delete key's step), then the
// sweep of what lost a piece, as the board does it.
const deleted = (els, ids) => els.map((e) => (ids.includes(e.id) ? { ...e, isDeleted: true, version: e.version + 1 } : e))
const sweep = (els, list) => {
  let now = els
  const steps = []
  for (const qid of lostQuestions(now.filter((e) => !e.isDeleted))) {
    const plan = removalFrom(now, list, qid)
    if (!plan.ids.size) continue
    const res = applyRemoval(now, plan)
    now = res.elements
    steps.push(res.before)
  }
  return { now, steps }
}
const bare = (els) => els.map((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !['version', 'versionNonce', 'updated'].includes(k))))
const stateOf = (els) => bare(els)

describe('a deletion by the Delete key', () => {
  it('of a balloon sweeps its answer and follow-ups, and Cmd-Z brings back all of it as before', () => {
    const original = scene()
    const pressed = deleted(original, ['b-q2', 'q2-t'])
    expect([...lostQuestions(pressed.filter((e) => !e.isDeleted))]).toEqual(['q2'])
    const { now, steps } = sweep(pressed, questions)
    // Every piece of q2 and q3 is gone; q1, q4 and the shape stay.
    expect(now.filter((e) => !e.isDeleted).map((e) => e.id).sort()).toEqual(['s1', ...idsOf('q1'), ...idsOf('q4')].sort())
    // The editor's undo brings the balloon's rectangle and text back; the rest is put back.
    const undone = deleted(now, []).map((e) => (e.id === 'b-q2' || e.id === 'q2-t' ? { ...e, isDeleted: false, version: e.version + 1 } : e))
    expect(lostQuestions(undone.filter((e) => !e.isDeleted)).size).toBe(0)
    const restored = steps.reduce((els, before) => putBackPieces(els, before), undone)
    expect(stateOf(restored)).toEqual(stateOf(original))
    // Newer than the deleted copies, so that the editor takes them.
    for (const e of restored) expect(e.version).toBeGreaterThanOrEqual(now.find((x) => x.id === e.id).version)
  })
  it('of an answer is the same as of its question, from the question', () => {
    const original = scene()
    const pressed = deleted(original, ['a-q2', 'q2-at'])
    expect([...lostQuestions(pressed.filter((e) => !e.isDeleted))].sort()).toContain('q2')
    const { now, steps } = sweep(pressed, questions)
    expect(now.filter((e) => !e.isDeleted).map((e) => e.id).sort()).toEqual(['s1', ...idsOf('q1'), ...idsOf('q4')].sort())
    const undone = now.map((e) => (e.id === 'a-q2' || e.id === 'q2-at' ? { ...e, isDeleted: false, version: e.version + 1 } : e))
    expect(stateOf(steps.reduce((els, before) => putBackPieces(els, before), undone))).toEqual(stateOf(original))
  })
  it('of everything unlocked (select all, Delete) is put back as before', () => {
    const original = scene().map((e) => (tag0(e)?.role === 'arm' || tag0(e)?.role === 'link' ? { ...e, locked: true } : e))
    const unlocked = original.filter((e) => !e.locked).map((e) => e.id)
    const pressed = deleted(original, unlocked)
    const { now, steps } = sweep(pressed, questions)
    expect(now.every((e) => e.isDeleted)).toBe(true)
    const undone = now.map((e) => (unlocked.includes(e.id) ? { ...e, isDeleted: false, version: e.version + 1 } : e))
    expect(lostQuestions(undone.filter((e) => !e.isDeleted)).size).toBe(0)
    expect(stateOf(steps.reduce((els, before) => putBackPieces(els, before), undone))).toEqual(stateOf(original))
  })
})

const tag0 = (e) => e.customData?.koinographa

describe('what the person drew themselves', () => {
  it('an arrow bound to a balloon stays on the board, unbound, and is bound again by the undo', () => {
    const arrow = el('mine', { type: 'arrow', startBinding: { elementId: 's1', focus: 0, gap: 1 }, endBinding: { elementId: 'b-q2', focus: 0, gap: 1 } })
    const els = [...scene(), arrow]
    const plan = removalFrom(els, questions, 'q2')
    expect(plan.ids.has('mine')).toBe(false)
    const res = applyRemoval(els, plan)
    const mine = res.elements.find((e) => e.id === 'mine')
    expect(mine.isDeleted).toBe(false)
    expect(mine.endBinding).toBeNull()
    expect(mine.startBinding).toMatchObject({ elementId: 's1' })
    const back = putBackPieces(res.elements, res.before).find((e) => e.id === 'mine')
    expect(back.endBinding).toMatchObject({ elementId: 'b-q2' })
  })
  it('an untagged arrow bound to an answer is left as well', () => {
    const arrow = el('mine', { type: 'arrow', startBinding: { elementId: 'a-q3', focus: 0, gap: 1 }, endBinding: null })
    expect(removalFrom([...scene(), arrow], questions, 'q3').ids.has('mine')).toBe(false)
  })
})

describe('the notice after a removal', () => {
  it('says what was removed and that Cmd/Ctrl-Z brings it back', () => {
    expect(removalNotice(2, 2)).toBe('2 questions and their answers removed. Cmd/Ctrl-Z brings them back.')
    expect(removalNotice(1, 1)).toBe('1 question and its answer removed. Cmd/Ctrl-Z brings it back.')
    expect(removalNotice(1, 0)).toBe('1 question removed. Cmd/Ctrl-Z brings it back.')
    expect(removalNotice(3, 2)).toBe('3 questions and 2 answers removed. Cmd/Ctrl-Z brings them back.')
    expect(removalNotice(2, 2)).toContain(exchangeWords(1, 2, 2))
  })
})
