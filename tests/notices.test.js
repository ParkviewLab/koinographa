// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The notice that tells the person what an agent did to the board.
import { describe, it, expect } from 'vitest'
import { agentNotice, nounOf } from '../src/renderer/src/notices.js'

describe('the agent notice', () => {
  it('counts what the person sees', () => {
    expect(agentNotice({ removedExchanges: 1, problems: [] })).toBe('The agent removed 1 question and its answer.')
    expect(agentNotice({ removedExchanges: 2, problems: [] })).toBe('The agent removed 2 questions and their answers.')
    expect(agentNotice({ removedShapes: 2, problems: [] })).toBe('The agent removed 2 shapes.')
    expect(agentNotice({ added: { shape: 1 }, problems: [] })).toBe('The agent added 1 shape.')
    expect(agentNotice({ added: { shape: 2, image: 1, connection: 1 }, problems: [] })).toBe('The agent added 2 shapes, 1 image and 1 connection.')
  })
  it('says a mixture in short sentences', () => {
    expect(agentNotice({ added: { text: 2 }, relabelled: 1, removedShapes: 1, removedExchanges: 1, problems: [] })).toBe('The agent added 2 texts, relabelled 1 shape and removed 1 shape and 1 question and its answer.')
  })
  it('says nothing changed, and its problems', () => {
    expect(agentNotice({ problems: ['x: no'] })).toBe('The agent changed nothing. Problems: x: no.')
  })
  it('names kinds', () => {
    expect(['rectangle', 'diamond', 'text', 'image', 'arrow', 'line'].map(nounOf)).toEqual(['shape', 'shape', 'text', 'image', 'connection', 'connection'])
  })
})
