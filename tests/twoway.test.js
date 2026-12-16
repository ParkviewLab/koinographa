// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Questions both ways: the agent asks the person on the board, and the person
// answers in a note, sent with the next Review. The side-car's record of who
// asked, read as this version and as 0.4.0 read it; the board tool's key; the
// rendition; the watcher's Review; the drafts kept in step with their notes;
// and each piece drawn in the colours and face of whoever wrote it.
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pairOf, sidecarText } from '../src/main/files.js'
import { settingsFile } from '../src/main/settings.js'
import { cleanState, unreadEntries, extraKeys, rendition, drawingText, openBoard } from '../src/main/board.js'
import { applyAnswer, answerOnDisk, carryOutRequests } from '../src/main/agentside.js'
import { writeRequest } from '../src/main/requests.js'
import { attach, boardsOf } from '../src/main/attachments.js'
import { listPatch, applyListPatch } from '../src/renderer/src/patch.js'
import { createTools, describeOutcome } from '../src/main/mcp/tools.js'
import { standingSignals } from '../src/main/watch.js'
import * as v040 from './helpers/reader040.js'
import { loadExcalidraw } from './helpers/excalidraw.js'
import { withRelabel, withNewLabel } from '../src/renderer/src/relabel.js'
import { reviveNote, removedUnseen, subjectGone, moveAnswer, syncDraftAnswers, sendDrafts, lostQuestions, lostDraftAnswers, answerRemoval, unsentAnswers, waitingQuestions, hasAnswer, draftNoticeHolds, chainFrom, removalFrom, asRead } from '../src/renderer/src/questions.js'
import { QC, AC, INK, QUESTION_FONT, ANSWER_FONT, authorOf, coloursOf, faceOf } from '../src/renderer/src/look.js'

const rect = (id, text) => [
  { id, type: 'rectangle', x: 0, y: 0, width: 100, height: 50, version: 1, boundElements: [{ id: `${id}-t`, type: 'text' }] },
  { id: `${id}-t`, type: 'text', text, originalText: text, containerId: id, x: 0, y: 0, width: 1, height: 1, version: 1 },
]

// A side-car holding every state of an agent's question, and a follow-up of
// the person's to one of them.
const mixed = () => ({
  type: 'koinographa-board',
  version: 1,
  editing: false,
  review: false,
  reviewAt: null,
  later: { kept: true },
  questions: [
    { id: 'q1', exchange: 'x1', by: 'person', text: 'Why?', about: '[a] rectangle', follows: null, at: 'T0', status: 'open', answer: null, answeredAt: null },
    { id: 'q2', exchange: 'x2', by: 'agent', text: 'Which layout?', about: '[a] rectangle "A"', follows: null, shape: 'a', point: null, at: 'T1', status: 'asked', answer: null, answeredAt: null },
    { id: 'q3', exchange: 'x3', by: 'agent', text: 'Here?', about: 'a spot on the board at (5, 6)', follows: null, shape: null, point: { x: 5, y: 6 }, at: 'T2', status: 'answer-draft', answer: 'Not yet sent', answeredAt: 'T3' },
    { id: 'q4', exchange: 'x2', by: 'agent', text: 'And the colour?', about: null, follows: 'q2', shape: null, point: null, at: 'T4', status: 'answer-sent', answer: 'Blue', answeredAt: 'T5' },
    { id: 'q5', exchange: 'x2', by: 'person', text: 'Why blue?', about: 'your question q4', follows: 'q4', at: 'T6', status: 'draft', answer: null, answeredAt: null },
  ],
  notes: [],
})

describe('the side-car records who asked', () => {
  it('reads an agent\'s question in each of its states, with what it asks about', () => {
    const s = cleanState(mixed())
    expect(s.questions.map((q) => [q.id, q.by, q.status])).toEqual([
      ['q1', 'person', 'open'],
      ['q2', 'agent', 'asked'],
      ['q3', 'agent', 'answer-draft'],
      ['q4', 'agent', 'answer-sent'],
      ['q5', 'person', 'draft'],
    ])
    expect(s.questions[1]).toMatchObject({ shape: 'a', point: null })
    expect(s.questions[2]).toMatchObject({ point: { x: 5, y: 6 }, answer: 'Not yet sent' })
    expect(unreadEntries(mixed())).toEqual({ questions: [], notes: [] })
  })

  it('leaves out, to be written back unchanged, an entry whose status is not one of its asker\'s', () => {
    const raw = { questions: [{ id: 'q1', exchange: 'x1', by: 'agent', status: 'open' }, { id: 'q2', exchange: 'x2', status: 'asked' }, { id: 'q3', exchange: 'x3', by: 'agent', point: { x: 'a' } }] }
    expect(cleanState(raw).questions).toEqual([])
    expect(unreadEntries(raw).questions).toEqual(raw.questions)
  })

  it('reads a question with no `by` as the person\'s, as before', () => {
    expect(cleanState({ questions: [{ id: 'q1', exchange: 'x1', status: 'answered', answer: 'A' }] }).questions[0].status).toBe('answered')
  })
})

describe('a board written by this version and opened by 0.4.0', () => {
  it('keeps every agent\'s question and draft answer whole, and reads none of them as the person\'s', () => {
    const raw = mixed()
    const state = v040.cleanState(raw)
    // 0.4.0 reads only the person's questions; the agent's are left out of its state.
    expect(state.questions.map((q) => q.id)).toEqual(['q1', 'q5'])
    const agents = raw.questions.filter((q) => q.by === 'agent')
    expect(v040.unreadEntries(raw).questions).toEqual(agents)
    // Written back by 0.4.0 after a Review (its drafts sent) and an answer of its agent.
    const back = v040.rewrite(raw, (s) => {
      const reviewed = { ...s, review: true, questions: s.questions.map((q) => (q.status === 'draft' ? { ...q, status: 'open' } : q)) }
      return v040.applyAnswers(reviewed, [{ id: 'q1', text: 'Because' }]).state
    })
    for (const q of agents) expect(back.questions.find((x) => x.id === q.id)).toEqual(q)
    expect(back.later).toEqual({ kept: true })
    // Its own entries move to the head of the list; the order changes, nothing is lost.
    expect(back.questions.map((q) => q.id)).toEqual(['q1', 'q5', 'q2', 'q3', 'q4'])
    // Read again by this version, the agent's questions are as they were.
    const again = cleanState(back)
    for (const q of agents) expect(again.questions.find((x) => x.id === q.id)).toEqual(cleanState({ questions: [q] }).questions[0])
  })

  it('refuses its agent\'s answer to an agent\'s question, so that the person\'s answer is never overwritten', () => {
    const { state, problems } = v040.applyAnswers(v040.cleanState(mixed()), [{ id: 'q4', text: 'Overwritten' }, { id: 'q3', text: 'Overwritten' }])
    expect(problems).toHaveLength(2)
    expect(state.questions.some((q) => q.answer === 'Overwritten')).toBe(false)
  })

  it('keeps the keys it does not know, as this version does', () => {
    expect(v040.extraKeys(mixed())).toEqual(extraKeys(mixed()))
  })
})

describe('the agent asks', () => {
  const state = cleanState({ questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }, { id: 'q2', exchange: 'x2', text: 'Draft', status: 'draft' }] })

  it('of a shape, of a place, or following a question sent, each waiting at once for the person', () => {
    const { state: s, outcome } = applyAnswer(
      state,
      {
        questions: [
          { on: 'shape:a', text: ' Which one? ' },
          { x: 10.4, y: 20.6, text: 'Here?' },
          { follows: 'q1', text: 'Did my answer help?' },
        ],
      },
      { elements: rect('a', 'Plan'), at: 'T' },
    )
    expect(outcome).toMatchObject({ asked: 3, questionsRefused: 0 })
    const mine = s.questions.filter((q) => q.by === 'agent')
    expect(mine).toHaveLength(3)
    expect(mine[0]).toMatchObject({ by: 'agent', text: 'Which one?', shape: 'a', point: null, follows: null, about: '[a] rectangle "Plan"', status: 'asked', answer: null, at: 'T' })
    expect(mine[1]).toMatchObject({ point: { x: 10.4, y: 20.6 }, about: 'a spot on the board at (10, 21)', status: 'asked' })
    // A follow-up joins the exchange of the question it follows.
    expect(mine[2]).toMatchObject({ follows: 'q1', exchange: 'x1', status: 'asked' })
    expect(new Set(mine.map((q) => q.exchange)).size).toBe(3)
    expect(mine.every((q) => /^q/.test(q.id) && /^x/.test(q.exchange))).toBe(true)
  })

  it('follows up its own question, and is refused what it cannot ask', () => {
    const asked = applyAnswer(state, { questions: [{ on: 'shape:a', text: 'Which?' }] }, { elements: rect('a', 'A') }).state
    const mine = asked.questions.find((q) => q.by === 'agent')
    const piece = { id: 'b-q1', type: 'rectangle', x: 0, y: 0, width: 1, height: 1, customData: { koinographa: { role: 'question', qid: 'q1', exchange: 'x1' } } }
    const { state: s, outcome } = applyAnswer(
      asked,
      {
        questions: [
          { follows: mine.id, text: 'And then?' },
          { text: 'No place' },
          { on: 'shape:a', x: 1, y: 2, text: 'Two places' },
          { on: 'shape:zz', text: 'Gone' },
          { on: 'shape:b-q1', text: 'A balloon' },
          { follows: 'q2', text: 'A draft' },
          { x: 'a', y: 2, text: 'Not a number' },
          { on: 'shape:a' },
        ],
        answers: [{ id: mine.id, text: 'My own answer' }],
      },
      { elements: [...rect('a', 'A'), piece] },
    )
    expect(outcome).toMatchObject({ asked: 1, questionsRefused: 7, answered: 0 })
    expect(s.questions.at(-1)).toMatchObject({ follows: mine.id, exchange: mine.exchange })
    expect(outcome.problems.join('\n')).toMatch(/give one of "on"/)
    expect(outcome.problems.join('\n')).toMatch(/shape zz is not on the board/)
    expect(outcome.problems.join('\n')).toMatch(/b-q1 is a part of a question or an answer; to ask about a question, give "follows"/)
    expect(outcome.problems.join('\n')).toMatch(/no question q2 has been sent/)
    expect(outcome.problems.join('\n')).toMatch(/"x" and "y" must both be numbers/)
    expect(outcome.problems.join('\n')).toMatch(/it has no text/)
    expect(outcome.problems.join('\n')).toMatch(/that is your own question; the person answers it on the board/)
  })

  it('is said in the tool\'s reply', () => {
    expect(describeOutcome({ asked: 2, questionsRefused: 1, problems: ['question 3: it has no text'] })).toBe('Done: asked 2 questions on the board, refused 1 question. Problems: question 3: it has no text.')
  })
})

describe('board_read', () => {
  it('lists the agent\'s questions apart, waiting or answered, and shows no draft of the person\'s', () => {
    const text = rendition(rect('a', 'A'), { state: cleanState(mixed()) })
    expect(text).toMatch(/^Questions: 1 open/m)
    expect(text).toMatch(/^Your questions: 2 waiting for the person, 1 answered \(listed under "## Your questions" below\)$/m)
    const [, people, mine] = text.split(/^## (?:Questions|Your questions)$/m)
    expect(people).toMatch(/\[q1\]/)
    expect(people).not.toMatch(/\[q[2345]\]/)
    expect(mine).toMatch(/- \[q2\] in exchange \[x2\], waiting for the person \(asked T1\): "Which layout\?"\n {2}about: \[a\] rectangle "A"/)
    // A draft answer is the person's still: the question shows as waiting.
    expect(mine).toMatch(/- \[q3\] in exchange \[x3\], waiting for the person/)
    expect(text).not.toMatch(/Not yet sent/)
    expect(mine).toMatch(/- \[q4\] in exchange \[x2\], answered \(asked T4\): "And the colour\?"\n {2}follows your question \[q2\]\n {2}the person's answer: "Blue"/)
  })

  it('says what a person\'s follow-up follows: an agent\'s answer, or an agent\'s question', () => {
    const s = cleanState({ questions: [...mixed().questions.slice(0, 4), { ...mixed().questions[4], status: 'open' }, { id: 'q6', exchange: 'x1', text: 'More?', follows: 'q1', status: 'open' }] })
    const text = rendition([], { state: s })
    expect(text).toMatch(/\[q5\][^\n]*\n {2}about: your question q4\n {2}follows your question \[q4\]/)
    expect(text).toMatch(/\[q6\][^\n]*\n {2}follows your answer to \[q1\]/)
    expect(rendition([], { state: cleanState({}) })).toMatch(/^Your questions: none$/m)
  })
})

describe('on disk and through the tools', () => {
  let dir
  let folder
  const saved = process.env.KOINOGRAPHA_HOME
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'koinographa-twoway-'))
    process.env.KOINOGRAPHA_HOME = join(dir, 'home')
    folder = join(dir, 'notes')
    await mkdir(folder)
  })
  afterEach(async () => {
    process.env.KOINOGRAPHA_HOME = saved
    await rm(dir, { recursive: true, force: true })
  })
  async function makeBoard(name, state = {}) {
    const { drawing, sidecar } = pairOf(join(folder, `${name}.excalidraw`))
    await writeFile(drawing, drawingText({ elements: rect('a', name) }))
    await writeFile(sidecar, sidecarText({ editing: false, review: false, reviewAt: null, questions: [], notes: [], ...state }))
    return drawing
  }
  const sidecarOf = async (drawing) => JSON.parse(await readFile(pairOf(drawing).sidecar, 'utf8'))
  const tools = (session = 's1') => createTools({ context: async () => ({ session, cwd: null }), waitMs: 300, openMs: 300 })

  it('writes the agent\'s question to the side-car when the board is not open, and attaches the board to the session that asked', async () => {
    const one = await makeBoard('One')
    await attach({ board: one, session: 's1' })
    // Attached already: nothing more is said.
    expect(await tools().call('board_answer', { questions: [{ on: 'shape:a', text: 'Which?' }] })).toMatch(/Done: asked 1 question on the board\.$/)
    const q = (await sidecarOf(one)).questions[0]
    expect(q).toMatchObject({ by: 'agent', text: 'Which?', shape: 'a', status: 'asked' })
    // Another session asks: the board is attached to it, and the reply says so.
    expect(await boardsOf({ session: 's2' })).toEqual([])
    const other = await tools('s2').call('board_answer', { board: one, questions: [{ x: 1, y: 2, text: 'Here?' }] })
    expect(other).toMatch(/Done: asked 1 question on the board\.\nThe board is now attached to this session, so that the Review that brings the person's answers wakes it\.$/)
    expect((await boardsOf({ session: 's2' })).map((b) => b.board)).toEqual([one])
    expect(await tools('s2').call('board_answer', { board: one, questions: [{ x: 3, y: 4, text: 'Again?' }] })).toMatch(/Done: asked 1 question on the board\.$/)
    // A question refused attaches nothing; a client with no session is told it will not be woken.
    expect(await tools('s3').call('board_answer', { board: one, questions: [{ on: 'shape:zz', text: 'x' }] })).not.toMatch(/attached/)
    expect(await boardsOf({ session: 's3' })).toEqual([])
    expect(await tools(null).call('board_answer', { board: one, questions: [{ x: 1, y: 2, text: 'x' }] })).toMatch(/This board is not attached to this client, which has no session, so the person's Review will not wake it/)
    expect(await answerOnDisk(one, { questions: [{ on: 'shape:zz', text: 'x' }] })).toMatchObject({ asked: 0, questionsRefused: 1 })
  })

  it('says the questions were asked when the board cannot be attached, rather than failing', async () => {
    const one = await makeBoard('One')
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    await writeFile(settingsFile(), '{"attachments": [ broken')
    const out = await tools('s2').call('board_answer', { board: one, questions: [{ x: 1, y: 2, text: 'Here?' }] })
    expect(out).toMatch(/Done: asked 1 question on the board\.\nThe questions were asked, but the board could not be attached to this session \(.*cannot be read.*\), so the person's Review will not wake it/)
    expect((await sidecarOf(one)).questions[0]).toMatchObject({ by: 'agent', text: 'Here?' })
  })

  it('marks again, at the next Review, the answers sent with a Review that was withdrawn', async () => {
    const one = await makeBoard('One', { questions: cleanState(mixed()).questions })
    const b = openBoard(one)
    await b.load()
    const seen = (await b.state()).questions
    let s = await b.setState({ review: true, questionsPatch: listPatch(seen, sendDrafts(seen)) })
    const first = s.reviewAt
    expect(s.questions.find((q) => q.id === 'q3').sentAt).toBe(first)
    // Withdrawn: the mark goes.
    s = await b.setState({ review: false })
    expect(s.questions.find((q) => q.id === 'q3').sentAt).toBeNull()
    await new Promise((r) => setTimeout(r, 1100))
    s = await b.setState({ review: true })
    expect(s.reviewAt).not.toBe(first)
    expect(s.questions.find((q) => q.id === 'q3').sentAt).toBe(s.reviewAt)
    const { signals } = await standingSignals([{ board: one }])
    expect(signals[0].text).toMatch(/It brings the person's answers to 2 of your questions/)
    b.close()
  })

  it('finds a shape the agent added a moment before, still unsaved in the window, by having the window write its scene first', async () => {
    const one = await makeBoard('One')
    const b = openBoard(one)
    const { base } = await b.load()
    // The window holds the shape `server` that an earlier board_change added; its save is not yet due.
    const flush = () => b.save({ elements: [...rect('a', 'One'), ...rect('server', 'Server')], base })
    const ask = { questions: [{ on: 'shape:server', text: 'Which port?' }], notes: [{ on: 'shape:server', text: 'Assumed: one instance.' }] }
    // Without the flush, the drawing as last written lacks it.
    await writeRequest(one, ask)
    await carryOutRequests({ board: b, askWindow: async () => ({}) })
    expect((await b.state()).questions).toEqual([])
    await writeRequest(one, ask)
    await carryOutRequests({ board: b, askWindow: async () => ({}), flush })
    const s = await b.state()
    expect(s.questions).toHaveLength(1)
    expect(s.questions[0]).toMatchObject({ shape: 'server', about: '[server] rectangle "Server"' })
    expect(s.notes).toHaveLength(1)
    expect(s.notes[0].shape).toBe('server')
    b.close()
  })

  it('tells the open board of a question asked, so that it chimes as for an answer', async () => {
    const one = await makeBoard('One')
    const b = openBoard(one)
    await b.load()
    let changes = 0
    await writeRequest(one, { questions: [{ on: 'shape:a', text: 'Which?' }] })
    await carryOutRequests({ board: b, askWindow: async () => ({}), changed: () => changes++ })
    expect(changes).toBe(1)
    expect((await b.state()).questions[0]).toMatchObject({ by: 'agent', status: 'asked' })
    b.close()
  })

  it('wakes the session with a Review that says the person has answered its questions', async () => {
    // q3's answer was sent with this Review; q4's with an earlier one.
    const questions = mixed().questions.map((q) => (q.status === 'draft' ? { ...q, status: 'open' } : q.id === 'q3' ? { ...q, status: 'answer-sent', sentAt: 'T9' } : q.id === 'q4' ? { ...q, sentAt: 'T1' } : q))
    const one = await makeBoard('One', { review: true, reviewAt: 'T9', questions })
    const { signals } = await standingSignals([{ board: one }])
    expect(signals[0].text).toMatch(/It holds 2 questions for you, under "## Questions"/)
    expect(signals[0].text).toMatch(/It brings the person's answer to 1 of your questions, under "## Your questions", marked new\./)
    const text = rendition([], { state: cleanState({ review: true, reviewAt: 'T9', questions }) })
    expect(text).toMatch(/\[q3\][^\n]*\n(?: {2}[^\n]*\n)* {2}the person's answer, new with this Review: "Not yet sent"/)
    expect(text).toMatch(/ {2}the person's answer: "Blue"/)
  })

  it('marks the answers a Review sends with its time, and keeps what an agent added while the window changed the questions', async () => {
    const one = await makeBoard('One', { questions: cleanState(mixed()).questions.map((q) => (q.id === 'q4' ? { ...q, sentAt: 'T1' } : q)) })
    const b = openBoard(one)
    await b.load()
    const seen = (await b.state()).questions
    // An agent asks meanwhile, in the main process.
    await b.update((state, elements) => applyAnswer(state, { questions: [{ on: 'shape:a', text: 'Meanwhile?' }], answers: [{ id: 'q1', text: 'Because' }] }, { elements }))
    // The window, from its older copy, sends the Review with its drafts.
    const next = sendDrafts(seen)
    const s = await b.setState({ review: true, questionsPatch: listPatch(seen, next) })
    expect(s.questions.find((q) => q.text === 'Meanwhile?')).toMatchObject({ by: 'agent', status: 'asked' })
    expect(s.questions.find((q) => q.id === 'q1')).toMatchObject({ status: 'answered', answer: 'Because' })
    expect(s.questions.find((q) => q.id === 'q3')).toMatchObject({ status: 'answer-sent', sentAt: s.reviewAt })
    // q4 was sent with an earlier Review, and keeps that Review's mark.
    expect(s.questions.find((q) => q.id === 'q4').sentAt).toBe('T1')
    expect(s.questions.find((q) => q.id === 'q5').status).toBe('open')
    b.close()
  })
})

describe('the person\'s draft answers', () => {
  const note = (qid, text, extra = {}) => [
    { id: `a-${qid}`, type: 'rectangle', isDeleted: false, boundElements: [{ id: `ta-${qid}`, type: 'text' }], customData: { koinographa: { role: 'answer', qid, exchange: 'x', by: 'person' } }, ...extra },
    { id: `ta-${qid}`, type: 'text', isDeleted: false, containerId: `a-${qid}`, text, originalText: text, customData: { koinographa: { role: 'answer-text', exchange: 'x', by: 'person' } } },
    { id: `a-${qid}-wedge`, type: 'line', isDeleted: false, customData: { koinographa: { role: 'arm', of: `a-${qid}`, exchange: 'x' } } },
    { id: `a-${qid}-sides`, type: 'line', isDeleted: false, customData: { koinographa: { role: 'arm', of: `a-${qid}`, exchange: 'x' } } },
  ]
  const qs = () => cleanState(mixed()).questions

  it('are their notes\' text, as typed or edited since, and the question waits again when the note is gone', () => {
    const list = qs()
    // q2 is answered in a note; q3's note was removed (or undone); q4 was sent and stays.
    const out = syncDraftAnswers(list, note('q2', ' Grid, please '), 'T7')
    expect(out.find((q) => q.id === 'q2')).toMatchObject({ status: 'answer-draft', answer: 'Grid, please', answeredAt: 'T7' })
    expect(out.find((q) => q.id === 'q3')).toMatchObject({ status: 'asked', answer: null, answeredAt: null })
    expect(out.find((q) => q.id === 'q4')).toEqual(list.find((q) => q.id === 'q4'))
    // Nothing to change: the same list.
    expect(syncDraftAnswers(out, note('q2', 'Grid, please'), 'T8')).toBe(out)
    // An edited note changes the draft.
    expect(syncDraftAnswers(out, note('q2', 'Columns'), 'T8').find((q) => q.id === 'q2').answer).toBe('Columns')
  })

  it('go with the next Review, with the person\'s drafts', () => {
    const sent = sendDrafts(qs())
    expect(sent.map((q) => q.status)).toEqual(['open', 'asked', 'answer-sent', 'answer-sent', 'open'])
    expect(draftNoticeHolds(qs())).toBe(true)
    expect(draftNoticeHolds(sent)).toBe(false)
  })

  it('removed alone leave the question standing; a sent answer removed takes its question, as before', () => {
    const els = [{ id: 'b-q2', isDeleted: false, customData: { koinographa: { role: 'question', qid: 'q2', exchange: 'x2', by: 'agent' } } }, ...note('q2', 'Grid').slice(2)]
    const unsent = unsentAnswers(qs())
    expect([...unsent]).toEqual(['q2', 'q3'])
    // The note was deleted, its outline is left: a lost draft answer, not a lost question.
    expect([...lostDraftAnswers(els, unsent)]).toEqual(['q2'])
    expect([...lostQuestions(els, unsent)]).toEqual([])
    expect([...lostQuestions(els)]).toEqual(['q2'])
    // What removing the answer alone takes: the note, its text and its outline.
    expect([...answerRemoval(note('q2', 'Grid'), 'q2').ids].sort()).toEqual(['a-q2', 'a-q2-sides', 'a-q2-wedge', 'ta-q2'])
  })

  it('whose balloon an older version deleted, keeping the record, are removed rather than counted for ever', () => {
    const els = [{ id: 'b-q2', isDeleted: true }, { id: 'b-q3', isDeleted: false }, { id: 'b-q4', isDeleted: true }]
    // q2: deleted and never seen here; q3: live; q4: deleted after being seen live here (its record goes with it as usual).
    expect([...removedUnseen(qs(), els, new Set(['q4']))]).toEqual(['q2'])
    expect([...removedUnseen(qs(), [], new Set())]).toEqual([])
  })

  it('whose subject is gone cannot be drawn, are not counted, and are taken off', () => {
    const live = new Set(['a', 'b-q1'])
    expect(subjectGone({ shape: 'a' }, live)).toBe(false)
    expect(subjectGone({ shape: 'zz' }, live)).toBe(true)
    expect(subjectGone({ follows: 'q1' }, live)).toBe(false)
    expect(subjectGone({ follows: 'q9' }, live)).toBe(true)
    expect(subjectGone({ point: { x: 1, y: 2 } }, live)).toBe(false)
    // Only a question whose balloon is on the board is counted as waiting.
    const qsx = [{ id: 'q2', by: 'agent', status: 'asked' }, { id: 'q7', by: 'agent', status: 'asked' }]
    expect(waitingQuestions(qsx, [{ id: 'b-q2', isDeleted: false }, { id: 'b-q7', isDeleted: true }]).map((q) => q.id)).toEqual(['q2'])
  })

  it('go to the main process as the entries changed, so that an entry changed there meanwhile is kept', () => {
    const before = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }, { id: 'c', v: 1 }]
    const after = [{ id: 'a', v: 1 }, { id: 'n', v: 1 }, { id: 'c', v: 2 }]
    const patch = listPatch(before, after)
    expect(patch).toEqual({ set: [{ id: 'n', v: 1 }, { id: 'c', v: 2 }], remove: ['b'], order: ['a', 'n', 'c'] })
    // Meanwhile the main process changed a and added m.
    const main = [{ id: 'a', v: 9 }, { id: 'b', v: 1 }, { id: 'c', v: 1 }, { id: 'm', v: 1 }]
    expect(applyListPatch(main, patch)).toEqual([{ id: 'a', v: 9 }, { id: 'n', v: 1 }, { id: 'c', v: 2 }, { id: 'm', v: 1 }])
    expect(applyListPatch([{ id: 'z' }], { set: [{ id: 'first' }], order: ['first'] })).toEqual([{ id: 'first' }, { id: 'z' }])
  })

  it('count the agent\'s questions still waiting, and those with an answer', () => {
    expect(waitingQuestions(qs()).map((q) => q.id)).toEqual(['q2'])
    expect(qs().filter(hasAnswer).map((q) => q.id)).toEqual(['q3', 'q4'])
  })

  it('leave a chain removable as one, whoever asked each question of it', () => {
    expect([...chainFrom(qs(), 'q2')].sort()).toEqual(['q2', 'q4', 'q5'])
    const els = ['q2', 'q4', 'q5'].map((qid) => ({ id: `b-${qid}`, isDeleted: false, customData: { koinographa: { role: 'question', qid, exchange: 'x2' } } }))
    expect([...removalFrom(els, qs(), 'q4').qids].sort()).toEqual(['q4', 'q5'])
  })
})

describe('each piece in the colours and face of whoever wrote it', () => {
  let X
  beforeAll(async () => {
    X = await loadExcalidraw()
  })
  const k = (d) => ({ customData: { koinographa: d } })
  const base = { version: 1, versionNonce: 1, isDeleted: false, angle: 0, roughness: 0, strokeStyle: 'solid', opacity: 100, groupIds: [], frameId: null, seed: 1, boundElements: [], locked: false, fillStyle: 'solid', strokeWidth: 2 }
  // An agent's question about s1 and the person's answer, as 0.4.0 would
  // restyle them: the balloon in the person's tan and Nunito, the answer in the
  // agent's grey-green and Cascadia, by their roles.
  function asRestyledBy040() {
    const s1 = { ...base, id: 's1', type: 'rectangle', x: 0, y: 400, width: 200, height: 100, strokeColor: INK, backgroundColor: 'transparent' }
    const b = { ...base, id: 'b-q1', type: 'rectangle', x: 60, y: 100, width: 240, height: 70, strokeColor: 'transparent', backgroundColor: `${QC.fill}01`, roundness: { type: 3 }, boundElements: [{ id: 't1', type: 'text' }], ...k({ role: 'question', qid: 'q1', exchange: 'x1', tip: { target: 's1', edge: true }, by: 'agent' }) }
    const t1 = { ...base, id: 't1', type: 'text', x: 70, y: 120, width: 200, height: 25, text: 'Which?', originalText: 'Which?', fontSize: 20, fontFamily: QUESTION_FONT, containerId: 'b-q1', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.25, strokeColor: QC.ink, backgroundColor: 'transparent', ...k({ role: 'question-text', exchange: 'x1', by: 'agent' }) }
    const wedge = { ...base, id: 'b-q1-wedge', type: 'line', x: 60, y: 100, width: 1, height: 1, points: [[0, 0], [1, 1]], strokeColor: 'transparent', backgroundColor: QC.fill, locked: true, ...k({ role: 'arm', of: 'b-q1', exchange: 'x1' }) }
    const sides = { ...wedge, id: 'b-q1-sides', strokeColor: QC.line, backgroundColor: 'transparent' }
    const handle = { ...base, id: 'b-q1-tip', type: 'ellipse', x: 94, y: 344, width: 12, height: 12, strokeColor: QC.line, backgroundColor: QC.line, ...k({ role: 'tip', of: 'b-q1', exchange: 'x1' }) }
    const a = { ...base, id: 'a-q1', type: 'rectangle', x: 100, y: 230, width: 300, height: 70, strokeColor: 'transparent', backgroundColor: `${AC.fill}01`, boundElements: [{ id: 't2', type: 'text' }], ...k({ role: 'answer', qid: 'q1', exchange: 'x1', by: 'person' }) }
    const t2 = { ...t1, id: 't2', containerId: 'a-q1', text: 'This one', originalText: 'This one', fontFamily: ANSWER_FONT, strokeColor: AC.ink, ...k({ role: 'answer-text', exchange: 'x1', by: 'person' }) }
    return [s1, b, t1, wedge, sides, handle, a, t2]
  }

  it('brings a removed draft answer back under its own id when the person answers again, which a new note could not keep', () => {
    const made = X.convertToExcalidrawElements([{ type: 'rectangle', id: 'a-q2', x: 0, y: 0, width: 300, height: 70, label: { text: 'First', fontFamily: QUESTION_FONT, fontSize: 20 } }], { regenerateIds: false })
    const tags = (e) => (e.type === 'text' ? k({ role: 'answer-text', exchange: 'x2', by: 'person' }) : k({ role: 'answer', qid: 'q2', exchange: 'x2', by: 'person' }))
    const outline = ['wedge', 'sides'].map((p) => ({ ...base, id: `a-q2-${p}`, type: 'line', x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [1, 1]], ...k({ role: 'arm', of: 'a-q2', exchange: 'x2' }) }))
    const removed = [...made.map((e) => ({ ...e, ...tags(e) })), ...outline].map((e) => ({ ...e, isDeleted: true }))
    // A new note of the same id is renamed by Excalidraw: why the note is brought back instead.
    const [fresh] = X.convertToExcalidrawElements([{ type: 'rectangle', id: 'a-q2', x: 400, y: 0, width: 300, height: 70 }], { regenerateIds: false })
    expect(X.restoreElements([...removed, fresh], null).filter((e) => !e.isDeleted).map((e) => e.id)).not.toContain('a-q2')
    const back = reviveNote(removed, 'a-q2')
    const textId = made.find((e) => e.type === 'text').id
    let els = withRelabel(back, back.find((e) => e.id === 'a-q2'), textId, 'Second', X.convertToExcalidrawElements)
    els = moveAnswer(els, 'a-q2', { x: 500, y: 40 })
    const live = X.restoreElements(els, null).filter((e) => !e.isDeleted)
    expect(live.map((e) => e.id).sort()).toEqual(['a-q2', 'a-q2-sides', 'a-q2-wedge', textId].sort())
    expect(live.find((e) => e.id === textId)).toMatchObject({ originalText: 'Second', fontFamily: QUESTION_FONT, containerId: 'a-q2' })
    expect(live.find((e) => e.id === 'a-q2')).toMatchObject({ x: 500, y: 40 })
    expect(syncDraftAnswers(cleanState(mixed()).questions, live).find((q) => q.id === 'q2')).toMatchObject({ status: 'answer-draft', answer: 'Second' })
  })

  it('gives a removed draft answer whose text the person emptied a new text when it is brought back', () => {
    const [note] = X.convertToExcalidrawElements([{ type: 'rectangle', id: 'a-q2', x: 0, y: 0, width: 300, height: 70 }], { regenerateIds: false })
    // Excalidraw took the emptied text out of the note; the text is left deleted.
    const removed = [{ ...note, boundElements: [], isDeleted: true, ...k({ role: 'answer', qid: 'q2', exchange: 'x2', by: 'person' }) }, { ...base, id: 'old-t', type: 'text', containerId: 'a-q2', text: '', originalText: '', isDeleted: true }]
    const back = reviveNote(removed, 'a-q2')
    expect(back.find((e) => e.id === 'old-t').isDeleted).toBe(true)
    const els = withNewLabel(back, back.find((e) => e.id === 'a-q2'), 'Again', { fontFamily: QUESTION_FONT, fontSize: 20, strokeColor: QC.ink }, X.convertToExcalidrawElements)
    const live = X.restoreElements(els, null).filter((e) => !e.isDeleted)
    const t = live.find((e) => e.type === 'text')
    expect(t).toMatchObject({ containerId: 'a-q2', originalText: 'Again', fontFamily: QUESTION_FONT })
    expect(live.find((e) => e.id === 'a-q2').boundElements).toEqual([{ id: t.id, type: 'text' }])
    expect(syncDraftAnswers(cleanState(mixed()).questions, live).find((q) => q.id === 'q2')).toMatchObject({ status: 'answer-draft', answer: 'Again' })
  })

  it('knows the writer by the tag, and by the role where the tag has none', () => {
    expect(authorOf({ role: 'question', by: 'agent' })).toBe('agent')
    expect(authorOf({ role: 'answer', by: 'person' })).toBe('person')
    expect(authorOf({ role: 'question' })).toBe('person')
    expect(authorOf({ role: 'answer-text' })).toBe('agent')
    expect([coloursOf('agent'), coloursOf('person'), faceOf('agent'), faceOf('person')]).toEqual([AC, QC, ANSWER_FONT, QUESTION_FONT])
  })

  it('takes its own colours and face again as the board is read, after 0.4.0 restyled it by role', () => {
    const els = asRead(X.restoreElements(JSON.parse(JSON.stringify(asRestyledBy040())), null), X.convertToExcalidrawElements, (e, s) => X.restoreElements(e, s))
    const by = new Map(els.map((e) => [e.id, e]))
    expect(by.get('b-q1-wedge').backgroundColor).toBe(AC.fill)
    expect(by.get('b-q1-sides').strokeColor).toBe(AC.line)
    expect(by.get('b-q1-tip').strokeColor).toBe(AC.line)
    expect(by.get('b-q1').backgroundColor).toBe(`${AC.fill}01`)
    expect(by.get('t1')).toMatchObject({ strokeColor: AC.ink, fontFamily: ANSWER_FONT })
    expect(by.get('a-q1-wedge').backgroundColor).toBe(QC.fill)
    expect(by.get('a-q1-sides').strokeColor).toBe(QC.line)
    expect(by.get('a-q1').backgroundColor).toBe(`${QC.fill}01`)
    expect(by.get('t2')).toMatchObject({ strokeColor: QC.ink, fontFamily: QUESTION_FONT })
    // Every piece kept, none orphaned.
    expect(els.filter((e) => !e.isDeleted).map((e) => e.id).sort()).toEqual(['a-q1', 'a-q1-sides', 'a-q1-wedge', 'b-q1', 'b-q1-sides', 'b-q1-tip', 'b-q1-wedge', 's1', 't1', 't2'])
  })
})
