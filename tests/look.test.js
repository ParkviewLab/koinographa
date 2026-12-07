// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { FACES } from '../src/renderer/src/faces.js'
import { offStyle, straighten, bump, tag, tagged, INK, NORMAL_FONT } from '../src/renderer/src/look.js'
import { armSide, armGeometry, asLine, tipOf, orphanedExchanges, draftNoticeHolds, shapeName } from '../src/renderer/src/questions.js'

describe('the board’s look', () => {
  it('brings rough lines, black ink and other faces to the board’s one look, as a new version', () => {
    const rough = { id: 'r', type: 'rectangle', roughness: 1, strokeColor: '#1e1e1e', version: 3 }
    const text = { id: 't', type: 'text', fontFamily: 1, strokeColor: '#e03131', version: 1 }
    const plain = { id: 'p', type: 'ellipse', roughness: 0, strokeColor: INK, version: 2 }
    expect([rough, text, plain].map(offStyle)).toEqual([true, true, false])
    const [r, t, p] = straighten([rough, text, plain])
    expect(r).toMatchObject({ roughness: 0, strokeColor: INK, version: 4 })
    // A colour the person chose is kept.
    expect(t).toMatchObject({ fontFamily: NORMAL_FONT, strokeColor: '#e03131', version: 2 })
    expect(p).toBe(plain)
  })
  it('bumps an element’s version when the app changes it', () => {
    const e = bump({ id: 'a', version: 1, x: 0 }, { x: 5 })
    expect(e).toMatchObject({ id: 'a', version: 2, x: 5 })
    expect(Number.isInteger(e.versionNonce)).toBe(true)
  })
  it('tags the pieces of an exchange under Koinographa’s name, and reads garnet-scoping’s', () => {
    expect(tagged({ role: 'question' })).toEqual({ customData: { koinographa: { role: 'question' } } })
    expect(tag({ customData: { koinographa: { role: 'arm' } } })).toEqual({ role: 'arm' })
    expect(tag({ customData: { garnet: { role: 'answer' } } })).toEqual({ role: 'answer' })
    expect(tag({ id: 'plain' })).toBeNull()
    expect(tag(null)).toBeNull()
  })
})

describe('a question’s balloon', () => {
  const r = { x: 0, y: 0, width: 200, height: 80 }
  it('leaves by the side facing its tip, and has none when the tip is inside', () => {
    expect(armSide(r, { x: 100, y: 300 })).toBe('bottom')
    expect(armSide(r, { x: 500, y: 40 })).toBe('right')
    expect(armSide(r, { x: -300, y: 40 })).toBe('left')
    expect(armSide(r, { x: 100, y: -200 })).toBe('top')
    expect(armSide(r, { x: 100, y: 40 })).toBeNull()
    expect(armGeometry(r, { x: 100, y: 40 })).toBeNull()
  })
  it('draws the arm from the balloon’s edge to its tip', () => {
    const tip = { x: 100, y: 300 }
    const geo = armGeometry(r, tip)
    expect(geo.side).toBe('bottom')
    expect(geo.sides[1]).toEqual(tip)
    expect(geo.sides[0].y).toBe(80)
    expect(geo.wedge).toHaveLength(4)
    expect(geo.wedge[0]).toEqual(geo.wedge[3])
    expect(asLine(geo.sides)).toMatchObject({ x: geo.sides[0].x, y: 80, points: [[0, 0], [tip.x - geo.sides[0].x, 220], [24, 0]] })
  })
  it('points at a place on its shape, at the edge of the answer it follows, or at a point', () => {
    const shape = { x: 100, y: 100, width: 100, height: 50 }
    expect(tipOf({ fx: 0.5, fy: 0.5 }, shape, r)).toEqual({ x: 150, y: 125 })
    const edge = tipOf({ edge: true }, shape, { x: 100, y: 300, width: 100, height: 50 })
    expect(edge).toEqual({ x: 150, y: 150 })
    expect(tipOf({ x: 7, y: 9 }, null, r)).toEqual({ x: 7, y: 9 })
  })
})

describe('an exchange that has lost a piece', () => {
  const k = (id, data, more = {}) => ({ id, customData: { koinographa: data }, ...more })
  // A question, its arm and tip, its answer and the link between them, as a
  // drawing read from disk holds them: the link, a line, has no bindings.
  const exchange = (link = { role: 'link', exchange: 'x1', qid: 'q1' }) => [
    k('b-q1', { role: 'question', qid: 'q1', exchange: 'x1' }),
    k('b-q1-sides', { role: 'arm', of: 'b-q1', exchange: 'x1' }),
    k('b-q1-tip', { role: 'tip', of: 'b-q1', exchange: 'x1' }),
    k('a-q1', { role: 'answer', qid: 'q1', exchange: 'x1' }),
    k('l1', link, { type: 'line', startBinding: null, endBinding: null }),
  ]

  it('keeps an answered exchange whose link has lost its bindings, as every link read from disk has', () => {
    expect([...orphanedExchanges(exchange())]).toEqual([])
    expect([...orphanedExchanges(exchange({ role: 'link', exchange: 'x1' }))]).toEqual([])
  })

  it('removes the exchange when the answer, or the question, is gone', () => {
    expect([...orphanedExchanges(exchange().filter((e) => e.id !== 'a-q1'))]).toEqual(['x1'])
    expect([...orphanedExchanges(exchange().filter((e) => e.id !== 'b-q1'))]).toEqual(['x1'])
    expect([...orphanedExchanges(exchange({ role: 'link', exchange: 'x1' }).filter((e) => e.id !== 'a-q1'))]).toEqual(['x1'])
  })

  it('leaves alone what belongs to no exchange', () => {
    expect([...orphanedExchanges([{ id: 'r1' }, { id: 'l2', type: 'line', startBinding: null, endBinding: null }])]).toEqual([])
  })
})

describe('the notice about a draft question', () => {
  it('holds only whilst a question is a draft', () => {
    expect(draftNoticeHolds([{ status: 'draft' }, { status: 'open' }])).toBe(true)
    expect(draftNoticeHolds([{ status: 'open' }, { status: 'answered' }])).toBe(false)
    expect(draftNoticeHolds(undefined)).toBe(false)
  })
})

describe('naming a shape for the person', () => {
  it('uses the label, trimmed, else the kind, never an id', () => {
    expect(shapeName('rectangle', ' Plan\nA ')).toBe('"Plan A"')
    expect(shapeName('ellipse', 'x'.repeat(100))).toBe('"' + 'x'.repeat(39) + '…"')
    expect(shapeName('ellipse', '')).toBe('an ellipse')
    expect(shapeName('arrow')).toBe('an arrow')
    expect(shapeName('mystery')).toBe('a shape')
  })
})

import { balloonPath, balloonBox, notePath, NOTE_OUTSET, pointerTip, POINTER_BASE, POINTER_TIP, exchangeChanges, withExchangeLook } from '../src/renderer/src/questions.js'
import { SEE_THROUGH, QC, AC, QUESTION_FONT, ANSWER_FONT } from '../src/renderer/src/look.js'

describe('the see-through look of questions and answers', () => {
  const rect = (id, role, extra = {}) => ({ id, type: 'rectangle', x: 0, y: 0, width: 240, height: 70, strokeColor: '#1d9e75', backgroundColor: '#e1f5ee', opacity: 100, strokeWidth: 2, version: 1, customData: { koinographa: { role, qid: 'q1', exchange: 'x1', tip: { x: 400, y: 35 }, ...extra } } })
  const piece = (id, role, extra = {}) => ({ id, type: 'line', x: 0, y: 0, width: 1, height: 1, points: [[0, 0], [1, 1]], strokeColor: '#000', backgroundColor: 'transparent', opacity: 100, strokeWidth: 2, version: 1, customData: { koinographa: { role, exchange: 'x1', ...extra } } })
  const exchange = () => [rect('b-q1', 'question'), piece('b-q1-wedge', 'arm', { of: 'b-q1' }), piece('b-q1-sides', 'arm', { of: 'b-q1' }), { ...piece('b-q1-tip', 'tip'), type: 'ellipse' }, { ...rect('a-q1', 'answer'), y: 200 }, piece('a-q1-wedge', 'arm', { of: 'a-q1' }), piece('a-q1-sides', 'arm', { of: 'a-q1' }), piece('l1', 'link', { qid: 'q1' })]

  it('draws a balloon and its arm as one closed path, the arm reaching the tip', () => {
    const path = balloonPath({ x: 0, y: 0, width: 240, height: 70 }, { x: 400, y: 35 })
    expect(path[0]).toEqual(path[path.length - 1])
    expect(path.some((p) => p.x === 400 && p.y === 35)).toBe(true)
    // the arm leaves the right side: both its base points are on x = 240
    expect(path.filter((p) => p.x === 240).length).toBeGreaterThanOrEqual(3)
    const xs = path.map((p) => p.x)
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0)
    // without an arm it is the rounded rectangle alone
    const plain = balloonPath({ x: 0, y: 0, width: 240, height: 70 }, { x: 100, y: 30 })
    expect(Math.max(...plain.map((p) => p.x))).toBe(240)
  })
  it('asks for opacity, the one-path balloon and the pointed note, takes the link off, and asks nothing already so', () => {
    const els = exchange()
    const ch = exchangeChanges(els)
    expect(ch.get('b-q1')).toMatchObject({ strokeColor: 'transparent', backgroundColor: `${QC.fill}01` })
    expect(ch.get('b-q1')).not.toHaveProperty('opacity')
    expect(ch.get('b-q1-wedge')).toMatchObject({ strokeColor: 'transparent', backgroundColor: QC.fill, opacity: SEE_THROUGH })
    expect(ch.get('b-q1-sides')).toMatchObject({ strokeColor: QC.line, opacity: SEE_THROUGH })
    expect(ch.get('b-q1-wedge').points.length).toBeGreaterThan(10)
    expect(ch.get('b-q1-tip')).toEqual({ strokeColor: QC.line, backgroundColor: QC.line, opacity: SEE_THROUGH })
    // the answer: a nearly invisible rectangle, drawn by its own wedge and sides
    expect(ch.get('a-q1')).toMatchObject({ strokeColor: 'transparent', backgroundColor: `${AC.fill}01` })
    expect(ch.get('a-q1-wedge')).toMatchObject({ strokeColor: 'transparent', backgroundColor: AC.fill, opacity: SEE_THROUGH })
    expect(ch.get('a-q1-sides')).toMatchObject({ strokeColor: AC.line, opacity: SEE_THROUGH })
    expect(ch.get('l1')).toEqual({ isDeleted: true })
    expect(SEE_THROUGH).toBe(85)
    // done once, nothing is asked again
    const done = withExchangeLook(els)
    expect(done.find((e) => e.id === 'l1')).toMatchObject({ isDeleted: true, version: 2 })
    expect(exchangeChanges(done.filter((e) => !e.isDeleted)).size).toBe(0)
    expect(withExchangeLook(done)).toBe(done)
  })
  it('gives the person tan and the agent grey-green, as the owner chose', () => {
    expect(QC).toEqual({ fill: '#faeeda', ink: '#633806', line: '#ba7517' })
    expect(AC).toEqual({ fill: '#bcc2c0', ink: '#28302e', line: '#576460' })
  })
  it("leaves the text at full strength, in its side's ink", () => {
    const t = { id: 't', type: 'text', opacity: 100, strokeColor: AC.ink, version: 1, customData: { koinographa: { role: 'answer-text', exchange: 'x1' } } }
    expect(exchangeChanges([t]).size).toBe(0)
    expect(exchangeChanges([{ ...t, opacity: 85 }]).get('t')).toEqual({ opacity: 100 })
    expect(exchangeChanges([{ ...t, strokeColor: '#633806' }]).get('t')).toEqual({ strokeColor: AC.ink })
  })
})

describe("a question's balloon round its text", () => {
  it('keeps its rounded corners clear of the corners of the text, 5 px inside the rectangle', () => {
    for (const r of [{ x: 0, y: 0, width: 240, height: 70 }, { x: 0, y: 0, width: 240, height: 100 }, { x: 0, y: 0, width: 300, height: 160 }]) {
      const pts = balloonPath(balloonBox(r), null)
      for (const c of [{ x: 5, y: 5 }, { x: r.width - 5, y: 5 }, { x: r.width - 5, y: r.height - 5 }, { x: 5, y: r.height - 5 }]) {
        expect(Math.min(...pts.map((p) => Math.hypot(p.x - c.x, p.y - c.y)))).toBeGreaterThanOrEqual(8)
      }
    }
  })
})

describe("the answer's note and its pointer", () => {
  const r = { x: 0, y: 200, width: 300, height: 100 }
  it('is one closed path, out of square round the note, with a pointer to the tip', () => {
    const tip = { x: 120, y: 70 }
    const path = notePath(r, tip)
    expect(path[0]).toEqual(path[path.length - 1])
    // the pointer's end is POINTER_TIP wide, centred on the tip
    const ends = path.filter((p) => Math.hypot(p.x - 120, p.y - 70) < POINTER_TIP)
    expect(ends).toHaveLength(2)
    expect(Math.hypot(ends[0].x - ends[1].x, ends[0].y - ends[1].y)).toBeCloseTo(POINTER_TIP)
    expect((ends[0].x + ends[1].x) / 2).toBeCloseTo(120)
    expect((ends[0].y + ends[1].y) / 2).toBeCloseTo(70)
    // its top rises to the right: the top right corner is above the top left
    const plain = notePath(r, null)
    const topAt = (pts) => Math.min(...pts.map((p) => p.y))
    expect(topAt(plain.filter((p) => p.x > r.x + r.width))).toBeLessThan(topAt(plain.filter((p) => p.x < r.x)) - 5)
    expect(POINTER_BASE).toBe(45)
  })
  it('stands out from its rectangle by no more than NOTE_OUTSET, by which it is placed', () => {
    for (const box of [r, { x: 0, y: 0, width: 300, height: 70 }, { x: 0, y: 0, width: 300, height: 400 }]) {
      for (const p of notePath(box, null)) {
        expect(p.x).toBeGreaterThanOrEqual(box.x - NOTE_OUTSET.left)
        expect(p.x).toBeLessThanOrEqual(box.x + box.width + NOTE_OUTSET.right)
        expect(p.y).toBeGreaterThanOrEqual(box.y - NOTE_OUTSET.top)
        expect(p.y).toBeLessThanOrEqual(box.y + box.height + NOTE_OUTSET.bottom)
      }
    }
  })
  it('has no pointer without a tip, or with the tip inside the note', () => {
    expect(Math.min(...notePath(r, null).map((p) => p.y))).toBeGreaterThan(170)
    expect(Math.min(...notePath(r, { x: 100, y: 250 }).map((p) => p.y))).toBeGreaterThan(170)
  })
  it("meets the question's balloon as drawn: no gap, not under its fill, never crossing itself, clear of its arm", () => {
    const toPath = (pts, p) =>
      Math.min(...pts.slice(1).map((a, i) => {
        const c = pts[i]
        const L = (a.x - c.x) ** 2 + (a.y - c.y) ** 2 || 1
        const k = Math.max(0, Math.min(1, ((p.x - c.x) * (a.x - c.x) + (p.y - c.y) * (a.y - c.y)) / L))
        return Math.hypot(p.x - (c.x + k * (a.x - c.x)), p.y - (c.y + k * (a.y - c.y)))
      }))
    const inside = (pts, p) => {
      let n = false
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [a, c] = [pts[i], pts[j]]
        if (a.y > p.y !== c.y > p.y && p.x < ((c.x - a.x) * (p.y - a.y)) / (c.y - a.y) + a.x) n = !n
      }
      return n
    }
    const cross = (p1, p2, p3, p4) => {
      const o = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
      return o(p1, p2, p3) * o(p1, p2, p4) < 0 && o(p3, p4, p1) * o(p3, p4, p2) < 0
    }
    // a one-line question (a question is made 240 wide, and never empty), a usual one, a tall one
    // and a wide flat one; notes of two shapes
    const balloons = [{ width: 240, height: 35 }, { width: 240, height: 70 }, { width: 240, height: 160 }, { width: 600, height: 20 }]
    const notes = [{ width: 300, height: 70 }, { width: 300, height: 200 }]
    let checked = 0
    for (const size of balloons) {
      const q = { x: 0, y: 0, ...size }
      const b = balloonBox(q)
      const outline = balloonPath(b, null)
      const bc = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
      for (const ns of notes) {
        for (let deg = 0; deg < 360; deg += 10) {
          for (const gap of [4, 14, 80]) {
            // the note moved out from the balloon until `gap` lies between their boxes
            const u = { x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) }
            let k = 0
            let note
            let o
            do {
              k += 2
              note = { x: bc.x + u.x * k - ns.width / 2, y: bc.y + u.y * k - ns.height / 2, ...ns }
              // measured to the box round the note's outline, as notes are placed
              o = { x: note.x - NOTE_OUTSET.left, y: note.y - NOTE_OUTSET.top, width: note.width + NOTE_OUTSET.left + NOTE_OUTSET.right, height: note.height + NOTE_OUTSET.top + NOTE_OUTSET.bottom }
            } while (!(o.x > b.x + b.width + gap || o.x + o.width < b.x - gap || o.y > b.y + b.height + gap || o.y + o.height < b.y - gap))
            for (const arm of [null, { x: bc.x + 30, y: bc.y + 600 }, { x: bc.x + 30, y: bc.y - 600 }]) {
              const tip = pointerTip(b, note, arm)
              const drawn = balloonPath(b, arm)
              const at = `${size.width}x${size.height}, note ${ns.height} at ${deg}° gap ${gap}, arm ${arm ? arm.y : 'none'}`
              expect(tip, at).not.toBeNull()
              // the end lies along the outline drawn with the arm: within its stroke, not in the arm's opening
              for (const p of tip.end) expect(toPath(drawn, p), at).toBeLessThanOrEqual(1.6)
              const path = notePath(note, tip)
              // the pointer's sides never cross each other or the note
              for (let i = 0; i < path.length - 1; i++)
                for (let j = i + 2; j < path.length - 1; j++) if (!(i === 0 && j === path.length - 2)) expect(cross(path[i], path[i + 1], path[j], path[j + 1]), `${at}: segments ${i} and ${j}`).toBe(false)
              // no point of the pointer lies more than 2 px under the balloon's fill
              const from = path.findIndex((p) => p === tip.end[0] || p === tip.end[tip.end.length - 1])
              const side = [path[from - 1], path[from], path[from + tip.end.length - 1], path[from + tip.end.length]]
              for (const [s1, s2] of [[side[0], side[1]], [side[2], side[3]]])
                for (let f = 0; f <= 1; f += 0.05) {
                  const p = { x: s1.x + (s2.x - s1.x) * f, y: s1.y + (s2.y - s1.y) * f }
                  if (inside(outline, p)) expect(toPath(outline, p), at).toBeLessThanOrEqual(2)
                }
              checked += 1
            }
          }
        }
      }
    }
    expect(checked).toBe(4 * 2 * 36 * 3 * 3)
    expect(pointerTip(null, r)).toBeNull()
  }, 30000) // some 3,500 placements: about 4 s here, 9 s on a CI runner
})

describe('the faces of questions and answers', () => {
  it("are Nunito and Cascadia, and the board's own look leaves them so", () => {
    expect([QUESTION_FONT, ANSWER_FONT]).toEqual([6, 3])
    const q = { id: 't', type: 'text', fontFamily: QUESTION_FONT, strokeColor: QC.ink, roughness: 0, customData: { koinographa: { role: 'question-text', exchange: 'x1' } } }
    expect(offStyle(q)).toBe(false)
    expect(offStyle({ ...q, customData: {} })).toBe(true)
  })
})

describe('the faces loaded before a board is read', () => {
  it('are files of the Excalidraw the app carries', () => {
    for (const f of FACES) expect(existsSync(join('node_modules/@excalidraw/excalidraw/dist/prod', f.file)), f.file).toBe(true)
    expect(FACES.map((f) => f.family)).toEqual(['Nunito', 'Nunito', 'Nunito', 'Nunito', 'Nunito', 'Cascadia'])
    // Nunito in its five parts, each for its range, as Excalidraw registers them
    expect(FACES.filter((f) => f.family === 'Nunito').every((f) => f.descriptors.weight === '500' && f.descriptors.unicodeRange)).toBe(true)
  })
})

describe("a question's or answer's text straightened for another reason", () => {
  it('keeps its face, as when the person gives the note a black stroke', () => {
    const t = { id: 'n', type: 'text', fontFamily: 3, strokeColor: '#1e1e1e', roughness: 0, version: 1, customData: { koinographa: { role: 'answer-text' } } }
    const [s] = straighten([t])
    expect(s.fontFamily).toBe(3)
    expect(s.strokeColor).not.toBe('#1e1e1e')
  })
})

describe('a text just made in a face of its own', () => {
  it("keeps its face through the board's look, before it carries its tag", () => {
    const t = { id: 'n', type: 'text', fontFamily: 6, strokeColor: '#633806', roughness: 0, version: 1 }
    expect(straighten([t])[0].fontFamily).toBe(NORMAL_FONT)
    expect(straighten([t], new Set(['n']))[0]).toBe(t)
    expect(straighten([{ ...t, roughness: 1 }], new Set(['n']))[0]).toMatchObject({ fontFamily: 6, roughness: 0 })
  })
})

