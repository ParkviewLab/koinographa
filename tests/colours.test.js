// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The colours an agent gives, and the board's look pass keeping them.
import { describe, it, expect } from 'vitest'
import { colour, itemColours } from '../src/renderer/src/colours.js'
import { offStyle, straighten, EXPLICIT, INK } from '../src/renderer/src/look.js'
import { rendition } from '../src/main/board.js'
import { TOOLS } from '../src/plugin/tools.js'
import { describeOutcome } from '../src/plugin/tools.js'
import { agentNotice } from '../src/renderer/src/notices.js'

describe('hex colours an agent gives', () => {
  it('takes the four forms, in any case, and answers them in lower case', () => {
    for (const v of ['#012', '#0123', '#001122', '#00112277', '#ABCDEF', '#aBcDeF12']) expect(colour('color', v)).toEqual({ value: v.toLowerCase(), note: null })
  })
  it('leaves a code that is not one of them, and says why', () => {
    for (const v of ['001122', '#00112', '#0011223', '#001122334', 'red', '#gg0011', 5, '']) {
      const c = colour('color', v)
      expect(c.value).toBeNull()
      expect(c.note).toContain('was not taken')
    }
    expect(colour('color', undefined)).toEqual({ value: null, note: null })
  })
  it('gives a fill only to what has an inside', () => {
    expect(itemColours({ color: '#112233', fill: '#445566' }, { fillable: true })).toEqual({ color: '#112233', fill: '#445566', notes: [] })
    const t = itemColours({ color: '#112233', fill: '#445566' }, { fillable: false })
    expect(t.fill).toBeNull()
    expect(t.notes).toHaveLength(1)
    expect(itemColours({ color: 'nope' }, { fillable: true }).notes[0]).toContain('color "nope" was not taken')
  })
})

describe('the look pass and explicit colours', () => {
  const black = { id: 'b', type: 'rectangle', roughness: 0, strokeColor: '#000000', version: 1 }
  it('brings black to the board ink, but keeps black an agent gave', () => {
    const marked = { ...black, customData: EXPLICIT }
    expect(offStyle(black)).toBe(true)
    expect(offStyle(marked)).toBe(false)
    const [a, b] = straighten([black, marked])
    expect(a.strokeColor).toBe(INK)
    expect(b).toBe(marked)
  })
})

describe('what an agent reads back', () => {
  const box = (extra) => ({ id: 'r', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, strokeColor: INK, backgroundColor: 'transparent', ...extra })
  it('tells a colour and fill that are not the board defaults, and nothing otherwise', () => {
    const text = rendition([box({ id: 'p' }), box({ id: 'q', strokeColor: '#ff0000', backgroundColor: '#00112277' }), box({ id: 'k', strokeColor: '#000000', customData: EXPLICIT }), box({ id: 'z', backgroundColor: '#aabb0000' })])
    expect(text).toMatch(/- \[p\] rectangle "" at \(0, 0\) 10×10\n/)
    expect(text).toContain('[q] rectangle "" at (0, 0) 10×10 color #ff0000 fill #00112277')
    expect(text).toContain('[k] rectangle "" at (0, 0) 10×10 color #000000\n')
    expect(text).toMatch(/\[z\] rectangle "" at \(0, 0\) 10×10\n/)
  })
})

describe('the tool and its notices', () => {
  it('describes color, fill and style', () => {
    const t = TOOLS.find((x) => x.name === 'board_change').inputSchema.properties
    expect(t.add.description).toContain('color?, fill?')
    expect(t.add.description).toContain('#rrggbbaa')
    expect(t.style.description).toContain('{ id, color?, fill? }')
  })
  it('counts recoloured shapes', () => {
    expect(describeOutcome({ restyled: 2, problems: [] })).toBe('Done: recoloured 2.')
    expect(agentNotice({ restyled: 1, problems: [] })).toBe('The agent recoloured 1 shape.')
  })
})
