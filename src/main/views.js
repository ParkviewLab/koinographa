// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Where each board was left: the zoom and the scene point at the centre of
// the view, kept per machine in `views.json` in Koinographa's own folder and
// never in the board's files, so that a board synced between machines is the
// same board on each. A board is found by its drawing's full path with its
// folder's links resolved (`boardKey`). A board with no view saved opens
// fitted.
//
// Several tabs write at once, so every change is made under a lock, from the
// file as it is at that moment (as the settings are). An unreadable file is
// taken as empty and written over at the next change: a view is cheap to lose
// and never worth refusing a write for.
//
// This module imports nothing from Electron.

import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { home, writeAtomic, boardKey, exists } from './files.js'
import { withLock } from './lock.js'

export const viewsFile = () => join(home(), 'views.json')
export const VIEWS_VERSION = 1

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)

// A view as `{ zoom, x, y }`, or null when it is not one.
export function cleanView(v) {
  if (!isObject(v)) return null
  const { zoom, x, y } = v
  if (![zoom, x, y].every((n) => typeof n === 'number' && Number.isFinite(n)) || !(zoom > 0)) return null
  return { zoom, x, y }
}

function cleanViews(raw) {
  const out = {}
  for (const [k, v] of Object.entries(isObject(raw?.views) ? raw.views : {})) {
    const view = cleanView(v)
    if (view && typeof k === 'string' && k) out[k] = view
  }
  return out
}

async function readViews() {
  try {
    return cleanViews(JSON.parse(await readFile(viewsFile(), 'utf8')))
  } catch {
    return {}
  }
}

// Changes the views: `fn` is given them as they are on disk now (an object of
// views by board key) and answers them changed, or null to leave the file as
// it is. Answers what is there afterwards.
async function updateViews(fn) {
  await mkdir(home(), { recursive: true })
  return withLock(viewsFile(), async () => {
    const before = await readViews()
    const after = await fn({ ...before })
    if (!after) return before
    const next = cleanViews({ views: after })
    await writeAtomic(viewsFile(), JSON.stringify({ version: VIEWS_VERSION, views: next }, null, 2) + '\n')
    return next
  })
}

// The view saved for a board, or null.
export async function getView(drawing) {
  return (await readViews())[boardKey(drawing)] ?? null
}

// Saves views, `[[drawing, view], …]`, in one write.
export async function saveViews(entries) {
  const given = entries.map(([d, v]) => [boardKey(d), cleanView(v)]).filter(([, v]) => v)
  if (!given.length) return
  await updateViews((all) => {
    for (const [k, v] of given) all[k] = v
    return all
  })
}

// A board moved, renamed or saved out of the drafts: its view goes with it.
// `latest` is a view newer than the one on disk, if any. With `keep`, the
// board is still where it was (Save As of a board in a folder), and the new
// one is given a copy.
export async function moveView(from, to, { latest = null, keep = false } = {}) {
  const a = boardKey(from)
  const b = boardKey(to)
  if (a === b) return
  await updateViews((all) => {
    const view = cleanView(latest) ?? all[a]
    if (!keep) delete all[a]
    // A board with no view takes none, and a view left at its new place by
    // an earlier board there is not taken for its own.
    if (view) all[b] = view
    else delete all[b]
    return all
  })
}

// Views of drawings that are no longer there are dropped (a board merely not
// open is not one of them).
export async function pruneViews() {
  const gone = []
  for (const k of Object.keys(await readViews())) if (!(await exists(k))) gone.push(k)
  if (!gone.length) return
  await updateViews((all) => {
    for (const k of gone) delete all[k]
    return all
  })
}
