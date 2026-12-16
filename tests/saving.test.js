// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// When the editor's report of a scene is taken as saved: an agent's change
// made on a board just opened, before the editor's first report, is written.
import { describe, it, expect } from 'vitest'
import { saveTrack, readIn, appChanged, reported } from '../src/renderer/src/saving.js'

describe('the editor\'s first report of a scene read', () => {
  it('is taken as saved when nothing changed it', () => {
    const r = reported(readIn(saveTrack()), { version: 7, knownVersion: 7 })
    expect(r.saved).toBe(true)
    // Only the first report.
    expect(reported(r.track, { version: 7, knownVersion: 7 }).saved).toBe(false)
  })

  it('is not taken as saved when the app changed the scene first, as an agent\'s change to a board just made does', () => {
    // A new board opens; the agent's shape is added as soon as the page is
    // ready, before the editor's first report, which carries the shape.
    const t = appChanged(readIn(saveTrack()))
    expect(reported(t, { version: 9, knownVersion: 9 }).saved).toBe(false)
  })

  it('is not taken as saved when the person changed it', () => {
    expect(reported(readIn(saveTrack()), { version: 8, knownVersion: 7 }).saved).toBe(false)
  })
})
