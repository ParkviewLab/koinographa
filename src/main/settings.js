// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's settings on this machine, in its own folder: what belongs to
// one machine is kept here and never in a board's files. For now, the boards
// opened most recently, most recent first.

import { readFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { home, writeAtomic } from './files.js'

const RECENT = 12
export const settingsFile = () => join(home(), 'settings.json')

export function cleanSettings(raw) {
  const recent = (Array.isArray(raw?.recent) ? raw.recent : []).filter((p) => typeof p === 'string' && p.endsWith('.excalidraw'))
  return { recent: [...new Set(recent)].slice(0, RECENT) }
}

export async function loadSettings() {
  try {
    return cleanSettings(JSON.parse(await readFile(settingsFile(), 'utf8')))
  } catch {
    return cleanSettings(null)
  }
}

async function saveSettings(s) {
  await mkdir(home(), { recursive: true })
  await writeAtomic(settingsFile(), JSON.stringify(cleanSettings(s), null, 2) + '\n')
}

// Puts a board at the head of the recent list, or takes it off.
export async function noteRecent(path, { remove = false } = {}) {
  const s = await loadSettings()
  const p = resolve(path)
  const rest = s.recent.filter((x) => x !== p)
  await saveSettings({ ...s, recent: remove ? rest : [p, ...rest] })
}
