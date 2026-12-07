// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// A session's title, read from its transcript, and how a session is named.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, writeFile, appendFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { latestTitle, searchTitle, registerSession, readSession, sessionName, sessionLabel } from '../src/main/sessions.js'

let dir
const saved = process.env.KOINOGRAPHA_HOME
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'koinographa-title-'))
  process.env.KOINOGRAPHA_HOME = join(dir, 'home')
  await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
})
afterEach(async () => {
  if (saved === undefined) delete process.env.KOINOGRAPHA_HOME
  else process.env.KOINOGRAPHA_HOME = saved
  await rm(dir, { recursive: true, force: true })
})

const rec = (o) => JSON.stringify(o) + '\n'
const filler = (n) => rec({ type: 'user', message: { content: 'x'.repeat(n) } })

describe('the title of a session', () => {
  it('is the latest custom-title record of the transcript', async () => {
    const f = join(dir, 't.jsonl')
    await writeFile(f, rec({ type: 'custom-title', customTitle: 'First', sessionId: 's' }) + filler(100) + rec({ type: 'custom-title', customTitle: 'Chat session', sessionId: 's' }) + filler(100))
    expect(await latestTitle(f)).toBe('Chat session')
  })
  it('is found across chunk boundaries and in a long transcript', async () => {
    const f = join(dir, 'long.jsonl')
    await writeFile(f, filler(10) + rec({ type: 'custom-title', customTitle: 'Far back', sessionId: 's' }) + (filler(5000) + '\n').repeat(300))
    expect(await latestTitle(f, { chunk: 1000 })).toBe('Far back')
    // A line much longer than a chunk is joined from its pieces.
    const g = join(dir, 'wide.jsonl')
    await writeFile(g, rec({ type: 'custom-title', customTitle: 'Wide ' + 'w'.repeat(3000), sessionId: 's' }) + filler(50))
    expect(await latestTitle(g, { chunk: 500 })).toBe('Wide ' + 'w'.repeat(3000))
  })
  it('is read whole when a chunk ends inside a character of more than one byte', async () => {
    const f = join(dir, 'utf8.jsonl')
    await writeFile(f, filler(40) + rec({ type: 'custom-title', customTitle: 'Café plans 日本語', sessionId: 's' }) + filler(40))
    for (let chunk = 5; chunk < 90; chunk++) expect(await latestTitle(f, { chunk })).toBe('Café plans 日本語')
  })
  it('is searched for only in what was appended since the last search', async () => {
    const f = join(dir, 'inc.jsonl')
    await writeFile(f, rec({ type: 'custom-title', customTitle: 'Old', sessionId: 's' }) + filler(100))
    const first = await searchTitle(f)
    expect(first.title).toBe('Old')
    await appendFile(f, filler(100))
    expect(await searchTitle(f, { from: first.size })).toMatchObject({ title: null })
    await appendFile(f, rec({ type: 'custom-title', customTitle: 'New', sessionId: 's' }))
    expect((await searchTitle(f, { from: first.size })).title).toBe('New')
    // a file replaced by a shorter one is searched whole
    await writeFile(f, rec({ type: 'custom-title', customTitle: 'Fresh', sessionId: 's' }))
    expect((await searchTitle(f, { from: 99999 })).title).toBe('Fresh')
  })
  it('records how far it searched, keeps the title found before, and takes a newer one', async () => {
    const f = join(dir, 'rec.jsonl')
    await writeFile(f, rec({ type: 'custom-title', customTitle: 'One', sessionId: 's' }) + filler(50))
    await registerSession({ id: 's9', cwd: dir, pid: 1, start: true, transcript: f })
    const r1 = await readSession('s9')
    expect(r1).toMatchObject({ title: 'One' })
    expect(r1.titleSearched).toBeGreaterThan(50)
    await appendFile(f, filler(50))
    await registerSession({ id: 's9', pid: 1, transcript: f })
    const r2 = await readSession('s9')
    expect(r2.title).toBe('One')
    expect(r2.titleSearched).toBeGreaterThan(r1.titleSearched)
    await appendFile(f, rec({ type: 'custom-title', customTitle: 'Two', sessionId: 's' }))
    await registerSession({ id: 's9', pid: 1, transcript: f })
    expect((await readSession('s9')).title).toBe('Two')
  })
  it('is not looked for further back than the bound, and is null when there is none', async () => {
    const f = join(dir, 'bound.jsonl')
    await writeFile(f, rec({ type: 'custom-title', customTitle: 'Too far', sessionId: 's' }) + (filler(900) + '\n').repeat(100))
    expect(await latestTitle(f, { chunk: 1000, maxBytes: 20000 })).toBeNull()
    expect(await latestTitle(f, { chunk: 1000 })).toBe('Too far')
    const none = join(dir, 'none.jsonl')
    await writeFile(none, filler(100))
    expect(await latestTitle(none)).toBeNull()
  })
  it('is recorded with the session, refreshed at each recording, and kept when a recording finds none', async () => {
    const f = join(dir, 'r.jsonl')
    await writeFile(f, rec({ type: 'custom-title', customTitle: 'One', sessionId: 's' }))
    await registerSession({ id: 's1', cwd: join(dir, 'proj'), pid: 1, start: true, transcript: f })
    expect((await readSession('s1')).title).toBe('One')
    await writeFile(f, rec({ type: 'custom-title', customTitle: 'One', sessionId: 's' }) + rec({ type: 'custom-title', customTitle: 'Two', sessionId: 's' }))
    await registerSession({ id: 's1', pid: 1, transcript: f })
    expect((await readSession('s1')).title).toBe('Two')
    await registerSession({ id: 's1', pid: 1, transcript: join(dir, 'missing.jsonl') })
    expect((await readSession('s1')).title).toBe('Two')
    await registerSession({ id: 's2', cwd: dir, pid: 1 })
    expect(await readSession('s2')).not.toHaveProperty('title')
  })
  it('names a session by title and folder, or by folder and start time without a title', () => {
    expect(sessionName({ id: 'abcdef12', title: 'Chat session', cwd: '/a/b/proj' })).toEqual({ name: 'Chat session', folder: 'proj' })
    expect(sessionLabel({ id: 'abcdef12', title: 'Chat session', cwd: '/a/b/proj' })).toBe('Chat session · proj')
    const plain = sessionName({ id: 'abcdef12', cwd: '/a/b/proj', at: '2026-12-06T10:00:00Z' })
    expect(plain.folder).toBe('')
    expect(plain.name.startsWith('proj · started ')).toBe(true)
  })
})
