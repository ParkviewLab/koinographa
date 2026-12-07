// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The notice that tells the person what an agent did to the board.
import { describe, it, expect } from 'vitest'
import { agentNotice, nounOf } from '../src/renderer/src/notices.js'

describe('the agent notice', () => {
  it('counts what the person sees', () => {
    expect(agentNotice({ removedExchanges: 1, removedQuestions: 1, removedAnswers: 1, problems: [] })).toBe('The agent removed 1 question and its answer.')
    expect(agentNotice({ removedExchanges: 1, removedQuestions: 2, removedAnswers: 2, problems: [] })).toBe('The agent removed 2 questions and their answers.')
    expect(agentNotice({ removedItems: { shape: 2 }, problems: [] })).toBe('The agent removed 2 shapes.')
    expect(agentNotice({ added: { shape: 1 }, problems: [] })).toBe('The agent added 1 shape.')
    expect(agentNotice({ added: { shape: 2, image: 1, connection: 1 }, problems: [] })).toBe('The agent added 2 shapes, 1 image and 1 connection.')
  })
  it('counts the questions and answers of removed exchanges', () => {
    expect(agentNotice({ removedExchanges: 1, removedQuestions: 1, removedAnswers: 0, problems: [] })).toBe('The agent removed 1 question.')
    expect(agentNotice({ removedExchanges: 1, removedQuestions: 2, removedAnswers: 1, problems: [] })).toBe('The agent removed 2 questions and 1 answer.')
    expect(agentNotice({ removedExchanges: 2, removedQuestions: 3, removedAnswers: 3, problems: [] })).toBe('The agent removed 3 questions and their answers.')
    expect(agentNotice({ removedExchanges: 2, problems: [] })).toBe('The agent removed 2 exchanges.')
  })
  it('names what was removed by id as the person sees it', () => {
    expect(agentNotice({ removedItems: { connection: 1, text: 1, image: 2 }, problems: [] })).toBe('The agent removed 1 text, 2 images and 1 connection.')
  })
  it('says a mixture in short sentences', () => {
    expect(agentNotice({ added: { text: 2 }, relabelled: 1, removedItems: { shape: 1 }, removedExchanges: 1, removedQuestions: 1, removedAnswers: 1, problems: [] })).toBe('The agent added 2 texts, relabelled 1 shape and removed 1 shape and 1 question and its answer.')
  })
  it('says nothing changed, and its problems', () => {
    expect(agentNotice({ problems: ['x: no'] })).toBe('The agent changed nothing. Problems: x: no.')
  })
  it('names kinds', () => {
    expect(['rectangle', 'diamond', 'text', 'image', 'arrow', 'line'].map(nounOf)).toEqual(['shape', 'shape', 'text', 'image', 'connection', 'connection'])
  })
})

import { connectionType, connectionHeads, kindOf } from '../src/renderer/src/connections.js'
import { rendition } from '../src/main/board.js'

describe('connections an agent draws', () => {
  it('stores a line as an arrow without arrowheads, so that it keeps its bindings', () => {
    expect(connectionType('line')).toBe('arrow')
    expect(connectionHeads('line')).toEqual({ startArrowhead: null, endArrowhead: null })
    expect(connectionType('arrow')).toBe('arrow')
    expect(connectionHeads('arrow')).toEqual({ endArrowhead: 'arrow' })
  })
  it('keeps the link of a question and its answer a true line', () => {
    expect(connectionType('line', true)).toBe('line')
    expect(connectionHeads('line', true)).toEqual({})
  })
  it('names an arrow with both heads none a line, to the person and the agent', () => {
    expect(kindOf({ type: 'arrow', startArrowhead: null, endArrowhead: null })).toBe('line')
    expect(kindOf({ type: 'arrow', startArrowhead: null, endArrowhead: 'arrow' })).toBe('arrow')
    expect(kindOf({ type: 'arrow' })).toBe('arrow')
    expect(kindOf({ type: 'rectangle' })).toBe('rectangle')
    expect(nounOf(kindOf({ type: 'arrow', startArrowhead: null, endArrowhead: null }))).toBe('connection')
  })
  it('reads such a connection back as a line', () => {
    const box = (id) => ({ id, type: 'rectangle', x: 0, y: 0, width: 10, height: 10 })
    const link = (id, extra) => ({ id, type: 'arrow', x: 0, y: 0, width: 5, height: 5, startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, ...extra })
    const text = rendition([box('a'), box('b'), link('l', { startArrowhead: null, endArrowhead: null }), link('r', { startArrowhead: null, endArrowhead: 'arrow' })])
    expect(text).toMatch(/- \[l\] \[a\] — \[b\]/)
    expect(text).toMatch(/- \[r\] \[a\] → \[b\]/)
  })
})
