// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The sessions a board is shown with: chip, menu and the dots on tabs.
import { describe, it, expect } from 'vitest'
import { boardSessions, chipText, attachedNames } from '../src/main/boardsessions.js'

const rec = (id, title, cwd = '/w/' + id) => ({ id, title, cwd, at: '2026-12-06T10:00:00Z' })
const records = [rec('s1aaaaaa', 'Chat session', '/w/alpha'), rec('s2bbbbbb', 'Plan', '/w/beta'), rec('s3cccccc', null, '/w/gamma')]
const running = [records[0], records[1], records[2]]

describe('the sessions of a board', () => {
  it('lists the attached ones, then the running ones it is not attached to', () => {
    const attachments = [{ board: '/b/One.excalidraw', session: 's1aaaaaa' }, { board: '/b/Two.excalidraw', session: 's2bbbbbb' }]
    const r = boardSessions({ board: '/b/One.excalidraw', attachments, records, running })
    expect(r.attached).toEqual([{ id: 's1aaaaaa', name: 'Chat session', folder: 'alpha', running: true }])
    expect(r.others.map((o) => o.id)).toEqual(['s2bbbbbb', 's3cccccc'])
    expect(r.others[0]).toEqual({ id: 's2bbbbbb', name: 'Plan', folder: 'beta' })
  })
  it('keeps an attached session whose Claude Code has ended, marked, and one with no record by its id', () => {
    const attachments = [{ board: '/b/One.excalidraw', session: 's1aaaaaa' }, { board: '/b/One.excalidraw', session: 'gone1234567' }]
    const r = boardSessions({ board: '/b/One.excalidraw', attachments, records, running: [records[1]] })
    expect(r.attached[0]).toMatchObject({ name: 'Chat session', running: false })
    expect(r.attached[1]).toMatchObject({ name: 'gone1234 (not running)', running: false })
    expect(r.others.map((o) => o.id)).toEqual(['s2bbbbbb'])
  })
  it('says what the chip reads', () => {
    expect(chipText([])).toBe('No session')
    expect(chipText([{ name: 'Plan' }])).toBe('Plan')
    expect(chipText([{ name: 'Plan' }, { name: 'B' }, { name: 'C' }])).toBe('Plan +2')
  })
  it('names the sessions of each board for the tabs', () => {
    const m = attachedNames({ attachments: [{ board: '/b/One.excalidraw', session: 's1aaaaaa' }, { board: '/b/One.excalidraw', session: 's2bbbbbb' }], records })
    expect(m.get('/b/One.excalidraw')).toEqual(['Chat session', 'Plan'])
    expect(m.get('/b/Two.excalidraw')).toBeUndefined()
  })
})
