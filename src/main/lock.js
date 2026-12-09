// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A lock on a file shared by several processes (the app, the board tools'
// server of each session, the plugin's hooks): a lock file beside it, made by
// exclusive create, holding the holder's process id. A lock whose holder has
// ended, or that is older than any holder keeps it, is taken over.
//
// This module imports nothing from Electron.

import { open, readFile, unlink, stat, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

export const STALE_MS = 5000
const WAIT_MS = 4000
const STEP_MS = 15

const pause = (ms) => new Promise((r) => setTimeout(r, ms))

// Whether the process `pid` is running.
export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code === 'EPERM'
  }
}

async function stale(lock) {
  const pid = Number((await readFile(lock, 'utf8').catch(() => '')).trim())
  const age = await stat(lock).then((s) => Date.now() - s.mtimeMs, () => 0)
  // A lock just made, whose maker has not yet written its id in it, is held.
  if (!(pid > 0)) return age > 1000
  return (pid !== process.pid && !alive(pid)) || age > STALE_MS
}

// Runs `fn` holding the lock of `path`; throws if the lock cannot be had
// within a few seconds.
export async function withLock(path, fn) {
  const lock = `${path}.lock`
  await mkdir(dirname(lock), { recursive: true })
  const until = Date.now() + WAIT_MS
  for (;;) {
    try {
      const h = await open(lock, 'wx')
      await h.writeFile(String(process.pid))
      await h.close()
      break
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
      if (await stale(lock)) await unlink(lock).catch(() => {})
      else if (Date.now() > until) throw new Error(`${path} is locked by another process`, { cause: err })
      else await pause(STEP_MS)
    }
  }
  try {
    return await fn()
  } finally {
    await unlink(lock).catch(() => {})
  }
}
