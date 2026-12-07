// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The sessions a board is shown with: the header's chip, its menu and the dot
// on the board's tab. The data is the same the Board menu draws on (the
// attachments in the settings, the sessions' records), so that the two cannot
// disagree; a change is made by the same `attach` and `detach`.
//
// This module imports nothing from Electron.

import { resolve } from 'node:path'
import { loadSettings } from './settings.js'
import { allSessions, runningSessions, sessionName } from './sessions.js'

const shown = (r) => ({ id: r.id, ...sessionName(r) })

// The sessions of `board`: `attached` (each with whether its Claude Code is
// running; a record that is gone is named by the start of its id) and
// `others`, the running sessions it is not attached to. Pure.
export function boardSessions({ board, attachments, records, running }) {
  const p = resolve(board)
  const byId = new Map(records.map((r) => [r.id, r]))
  const runningIds = new Set(running.map((r) => r.id))
  const ids = attachments.filter((a) => a.board === p).map((a) => a.session)
  const attached = ids.map((id) => {
    const r = byId.get(id)
    return r ? { ...shown(r), running: runningIds.has(id) } : { id, name: `${id.slice(0, 8)} (not running)`, folder: '', running: false }
  })
  const others = running.filter((r) => !ids.includes(r.id)).map(shown)
  return { attached, others }
}

// What the chip says: the first session's name, "+1" for each other; "No session" when none.
export function chipText(attached) {
  if (!attached.length) return 'No session'
  return attached.length === 1 ? attached[0].name : `${attached[0].name} +${attached.length - 1}`
}

// The sessions of every board that has any, for the tabs' dots: board path to names.
export function attachedNames({ attachments, records }) {
  const byId = new Map(records.map((r) => [r.id, r]))
  const out = new Map()
  for (const a of attachments) {
    const r = byId.get(a.session)
    const name = r ? sessionName(r).name : `${a.session.slice(0, 8)} (not running)`
    out.set(a.board, [...(out.get(a.board) ?? []), name])
  }
  return out
}

export async function loadBoardSessions(board) {
  const [s, records, running] = await Promise.all([loadSettings(), allSessions(), runningSessions().catch(() => [])])
  const r = boardSessions({ board, attachments: s.attachments, records, running })
  return { ...r, text: chipText(r.attached), names: r.attached.map((a) => a.name) }
}

export async function loadAttachedNames() {
  const [s, records] = await Promise.all([loadSettings(), allSessions()])
  return attachedNames({ attachments: s.attachments, records })
}
