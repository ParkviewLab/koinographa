// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The plugin's parts: the MCP server spoken to by an MCP client, the watcher
// of a session's boards, and the hooks, against scratch folders with
// KOINOGRAPHA_HOME in a temporary folder.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, stat, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { pairOf, sidecarText } from '../src/main/files.js'
import { drawingText } from '../src/main/board.js'
import { attach, addFolder } from '../src/main/attachments.js'
import { noteRecent } from '../src/main/settings.js'
import { readSession, ownerPid, registerSession } from '../src/main/sessions.js'
import { createServer } from '../src/plugin/server.js'
import { look, watch, claimWatcher, pidFile, seenFile } from '../src/plugin/watch.js'
import { startText, rewake } from '../src/plugin/hooks.js'

let dir
let folder
const saved = process.env.KOINOGRAPHA_HOME
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'koinographa-plugin-'))
  process.env.KOINOGRAPHA_HOME = join(dir, 'home')
  folder = join(dir, 'notes')
  await mkdir(folder)
})
afterEach(async () => {
  process.env.KOINOGRAPHA_HOME = saved
  await rm(dir, { recursive: true, force: true })
})

const BASE = { editing: false, review: false, reviewAt: null, questions: [], notes: [] }
async function makeBoard(name, state = {}) {
  const { drawing, sidecar } = pairOf(join(folder, `${name}.excalidraw`))
  await writeFile(drawing, drawingText({ elements: [{ id: 'a', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, version: 1 }] }))
  await writeFile(sidecar, sidecarText({ ...BASE, ...state }))
  return drawing
}
const setState = async (drawing, state) => writeFile(pairOf(drawing).sidecar, sidecarText({ ...BASE, ...state }))

describe('the MCP server', () => {
  it("lists the three tools, each saying it acts on Koinographa's boards, and answers a call", async () => {
    const one = await makeBoard('One')
    await attach({ board: one, session: 's1' })
    const server = createServer({ context: async () => ({ session: 's1', cwd: null }) })
    const client = new Client({ name: 'test', version: '0' })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(a), client.connect(b)])
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual(['board_read', 'board_change', 'board_answer'])
    for (const t of tools) {
      expect(t.description).toMatch(/Koinographa board/)
      expect(t.inputSchema.properties.board).toBeTruthy()
    }
    expect(client.getInstructions()).toMatch(/Koinographa's board tools/)
    const r = await client.callTool({ name: 'board_read', arguments: {} })
    expect(r.content[0].text).toMatch(/^Koinographa board: One \(/)
    const bad = await client.callTool({ name: 'board_nothing', arguments: {} })
    expect(bad.isError).toBe(true)
    await client.close()
  })
})

describe('the watcher', () => {
  it('reports a Review and an answered note once each, and a Review given again', async () => {
    const b = await makeBoard('One')
    const boards = [{ board: b }]
    expect(await look('s1', boards)).toEqual([])
    await setState(b, { review: true, reviewAt: 'T1', questions: [{ id: 'q1', exchange: 'x', text: '?', status: 'open' }] })
    const [review] = await look('s1', boards)
    expect(review).toMatch(/Review on the board One .* It holds 1 question for you/)
    expect(await look('s1', boards)).toEqual([])
    await setState(b, { notes: [{ id: 'n1', shape: 'a', text: 'Assumed: A.', status: 'corrected', reply: 'No, B.', answeredAt: 'T2' }] })
    expect(await look('s1', boards)).toEqual([expect.stringMatching(/answered your note .*id n1.*corrected: "No, B\."/)])
    await setState(b, { review: true, reviewAt: 'T3' })
    expect(await look('s1', boards)).toEqual([expect.stringMatching(/^Review on the board One/)])
  })

  it('leaves its record of what was seen alone while nothing changes', async () => {
    const b = await makeBoard('One', { review: true, reviewAt: 'T1' })
    await look('s1', [{ board: b }])
    const before = (await stat(seenFile('s1'))).mtimeMs
    await new Promise((r) => setTimeout(r, 30))
    expect(await look('s1', [{ board: b }])).toEqual([])
    expect((await stat(seenFile('s1'))).mtimeMs).toBe(before)
  })

  it('waits for a signal on a board attached while it watches, and ends when its owner has', async () => {
    const b = await makeBoard('One')
    const context = async () => ({ session: 's1' })
    const watching = watch({ id: 's1', context, intervalMs: 20, refreshMs: 30 })
    await new Promise((r) => setTimeout(r, 60))
    await attach({ board: b, session: 's1' })
    await setState(b, { review: true, reviewAt: 'T1' })
    expect(await watching).toEqual([expect.stringMatching(/^Review on the board One/)])
    expect(await watch({ id: 's2', context, owner: 999999, intervalMs: 20 })).toBeNull()
  })

  it("watches only the boards attached to its session, not the others this machine knows", async () => {
    const known = await makeBoard('Known')
    const mine = await makeBoard('Mine')
    await addFolder(folder)
    await noteRecent(known)
    await attach({ board: known, session: 'other' })
    await attach({ board: mine, session: 's1' })
    const watching = watch({ id: 's1', context: async () => ({ session: 's1' }), intervalMs: 20, refreshMs: 30 })
    await setState(known, { review: true, reviewAt: 'T1' })
    await new Promise((r) => setTimeout(r, 120))
    await setState(mine, { review: true, reviewAt: 'T2' })
    expect(await watching).toEqual([expect.stringMatching(/^Review on the board Mine/)])
  })

  it('keeps a standing Review seen while its board is missing for a moment', async () => {
    const b = await makeBoard('One', { review: true, reviewAt: 'T1' })
    expect(await look('s1', [{ board: b }])).toHaveLength(1)
    await rename(pairOf(b).sidecar, join(dir, 'away.json'))
    expect(await look('s1', [{ board: b }])).toEqual([])
    expect(await look('s1', [])).toEqual([])
    await rename(join(dir, 'away.json'), pairOf(b).sidecar)
    expect(await look('s1', [{ board: b }])).toEqual([])
  })

  it('ends when its Claude Code runs another session', async () => {
    const context = async () => ({ session: 's1' })
    let now = true
    const watching = watch({ id: 's1', context, current: async () => now, intervalMs: 10, refreshMs: 20 })
    await new Promise((r) => setTimeout(r, 40))
    now = false
    expect(await watching).toBeNull()
  })

  it('runs once per session across processes', async () => {
    const script = `import { claimWatcher } from ${JSON.stringify(join(process.cwd(), 'src/plugin/watch.js'))}; const r = await claimWatcher('s1'); console.log(r ? 'claimed' : 'refused'); await new Promise((d) => setTimeout(d, 400)); if (r) await r()`
    const one = () =>
      new Promise((done, fail) => {
        let out = ''
        const p = spawn(process.execPath, ['--input-type=module', '-e', script], { env: process.env })
        p.stdout.on('data', (d) => (out += d))
        p.on('exit', (code) => (code === 0 ? done(out.trim()) : fail(new Error(`exit ${code}`))))
      })
    const results = await Promise.all(Array.from({ length: 4 }, one))
    expect(results.filter((r) => r === 'claimed')).toHaveLength(1)
    expect(results.filter((r) => r === 'refused')).toHaveLength(3)
  })

  it('refuses to run beside a copy of itself', async () => {
    const release = await claimWatcher('s1')
    expect(release).toBeTypeOf('function')
    expect(await claimWatcher('s1')).toBeNull()
    await release()
    // A watcher that ended without removing its file is not running.
    await writeFile(pidFile('s1'), '999999')
    const again = await claimWatcher('s1')
    expect(again).toBeTypeOf('function')
    await again()
  })
})

describe('the hooks', () => {
  it('find the Claude Code they run under through the shells that started them', () => {
    const tree = { 10: { ppid: 9, comm: 'node' }, 20: { ppid: 21, comm: '/bin/sh' }, 21: { ppid: 22, comm: '-bash' }, 22: { ppid: 1, comm: 'claude' } }
    const lookup = (pid) => tree[pid] ?? null
    expect(ownerPid(10, lookup)).toBe(10)
    expect(ownerPid(20, lookup)).toBe(22)
    expect(ownerPid(99, lookup)).toBe(99)
    expect(ownerPid(process.ppid)).toBeGreaterThan(0)
  })

  it("record the session at its start and put the rules and its boards into its context", async () => {
    const b = await makeBoard('One')
    await attach({ board: b, session: 's1' })
    const text = await startText({ input: { session_id: 's1', cwd: folder, hook_event_name: 'SessionStart', source: 'startup' }, rules: '## Rules\n', env: {}, owner: 4242 })
    expect(text).toBe(`## Rules\n\nThe Koinographa boards attached to this session:\n- One: ${b}\n`)
    expect(await readSession('s1')).toEqual(expect.objectContaining({ id: 's1', cwd: folder, pid: 4242 }))
    expect(await readSession('s1')).not.toHaveProperty('project')
    // A board known to the machine but not attached is not listed.
    await addFolder(folder)
    expect(await startText({ input: { session_id: 's2', cwd: folder }, rules: 'R', env: {}, owner: 4242 })).toBe('R\n\nNo Koinographa board is attached to this session.\n')
  })

  it("take the session's folder from CLAUDE_PROJECT_DIR, and keep it at the end of a turn elsewhere", async () => {
    const start = join(dir, 'start')
    await mkdir(start)
    await startText({ input: { session_id: 's3', cwd: folder }, rules: 'R', env: { CLAUDE_PROJECT_DIR: start }, owner: 4242 })
    expect((await readSession('s3')).cwd).toBe(start)
    await registerSession({ id: 's3', cwd: folder, pid: 4242 })
    expect((await readSession('s3')).cwd).toBe(start)
  })

  it('never watch at a new session\'s start, and wake the session with a new signal', async () => {
    expect(await rewake({ input: { session_id: 's1', hook_event_name: 'SessionStart', source: 'startup' }, env: {} })).toEqual({ code: 0 })
    const b = await makeBoard('One')
    await attach({ board: b, session: 's1' })
    const waking = rewake({ input: { session_id: 's1', cwd: folder, hook_event_name: 'Stop' }, env: {}, owner: process.pid, intervalMs: 20 })
    await new Promise((r) => setTimeout(r, 80))
    // A second hook while the first watches exits at once.
    expect(await rewake({ input: { session_id: 's1', cwd: folder, hook_event_name: 'Stop' }, env: {}, owner: process.pid, intervalMs: 20 })).toEqual({ code: 0 })
    await setState(b, { review: true, reviewAt: 'T1' })
    const { code, text } = await waking
    expect(code).toBe(2)
    expect(text).toMatch(/^Koinographa: the person signalled on a board of this session\.\n- Review on the board One/)
    await expect(readFile(pidFile('s1'))).rejects.toThrow()
  })
})
