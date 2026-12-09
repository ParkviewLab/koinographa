// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board tools' server in the app (spoken to over HTTP by an MCP client),
// the session of a call from the process at the other end of its connection,
// the sessions the hooks report, the watcher of a session's boards, and the
// plugin's bash hooks against the server, with KOINOGRAPHA_HOME in a
// temporary folder.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, stat, rename, readdir, utimes, symlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import net from 'node:net'
import http from 'node:http'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { pairOf, sidecarText } from '../src/main/files.js'
import { drawingText } from '../src/main/board.js'
import { attach, addFolder } from '../src/main/attachments.js'
import { noteRecent } from '../src/main/settings.js'
import { readSession, registerSession, sessionOfProcess, sessionsDir } from '../src/main/sessions.js'
import { look, watch, seenFile } from '../src/main/watch.js'
import { claimWatch, watching, removeStaleClaimFiles } from '../src/main/mcp/hooks.js'
import { createMcpService, allowed, MAX_BODY } from '../src/main/mcp/index.js'
import { createPeerCache, lookupPeer, parseLsof, parseProcNetTcp, startOf, parseLstart } from '../src/main/mcp/peer.js'
import { parseRecord, ingestIncoming, incomingDir } from '../src/main/incoming.js'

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


// A service on a free port, with the peer of every connection given by
// `peer` and its lines logged into `lines`.
const services = []
async function serve({ peer = async () => null, intervalMs = 20 } = {}) {
  const lines = []
  const svc = createMcpService({ port: 0, peerOf: peer, log: (l) => lines.push(l), intervalMs })
  const s = await svc.start()
  services.push(svc)
  return { svc, port: s.port, url: s.url, lines }
}
afterEach(async () => {
  while (services.length) await services.pop().stop()
})

async function connect(url) {
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  return client
}

// A request with the headers given, answering `{ status, body }`.
function request(port, { path = '/mcp', method = 'POST', headers = {}, body = '' } = {}) {
  return new Promise((done, fail) => {
    const req = http.request({ host: '127.0.0.1', port, path, method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers } }, (res) => {
      let text = ''
      res.on('data', (d) => (text += d))
      res.on('end', () => done({ status: res.statusCode, body: text }))
    })
    req.on('error', fail)
    req.end(body)
  })
}

const record = ({ kind = 'turn', owner = process.pid, project = '', session = '', input = {} } = {}) => `koinographa-hook 1\nkind ${kind}\nowner ${owner}\nproject ${project}\nsession ${session}\n\n${JSON.stringify(input)}`

describe('the MCP server', () => {
  it("lists the three tools over HTTP, each saying it acts on Koinographa's boards, and answers a call for the session of the peer process", async () => {
    const one = await makeBoard('One')
    await attach({ board: one, session: 's1' })
    await registerSession({ id: 's1', cwd: folder, pid: 4242 })
    const { url, lines } = await serve({ peer: async () => ({ pid: 4242, start: null }) })
    const client = await connect(url)
    const { tools } = await client.listTools()
    expect(tools.map((t) => t.name)).toEqual(['board_read', 'board_change', 'board_answer'])
    for (const t of tools) {
      expect(t.description).toMatch(/Koinographa board/)
      expect(t.inputSchema.properties.board).toBeTruthy()
    }
    expect(client.getInstructions()).toMatch(/Koinographa's board tools/)
    const r = await client.callTool({ name: 'board_read', arguments: {} })
    expect(r.content[0].text).toMatch(/^Koinographa board: One \(/)
    expect(lines).toContain('tool call: peer 4242, session s1')
    const bad = await client.callTool({ name: 'board_nothing', arguments: {} })
    expect(bad.isError).toBe(true)
    await client.close()
  })

  it('finds the session again at every call, and gives a client with no session none', async () => {
    await registerSession({ id: 's1', cwd: folder, pid: 4242 })
    let pid = 4242
    const { url, lines } = await serve({ peer: async () => ({ pid, start: null }) })
    const client = await connect(url)
    await client.callTool({ name: 'board_read', arguments: {} })
    // A /clear: the same process, recorded later under a new id.
    await new Promise((r) => setTimeout(r, 5))
    await registerSession({ id: 's2', cwd: folder, pid: 4242 })
    await client.callTool({ name: 'board_read', arguments: {} })
    pid = 777
    const r = await client.callTool({ name: 'board_read', arguments: {} })
    expect(r.content[0].text).toMatch(/attached to this client, which has no session/)
    expect(lines.filter((l) => l.startsWith('tool call'))).toEqual(['tool call: peer 4242, session s1', 'tool call: peer 4242, session s2', 'tool call: peer 777, session none'])
    await client.close()
  })

  it('refuses a Host or an Origin that is not of this machine', async () => {
    expect(allowed({ host: '127.0.0.1:35877' }, 35877)).toBe(true)
    expect(allowed({ host: 'localhost:35877', origin: 'http://localhost:35877' }, 35877)).toBe(true)
    expect(allowed({ host: 'evil.example:35877' }, 35877)).toBe(false)
    expect(allowed({ host: '127.0.0.1:35877', origin: 'http://evil.example' }, 35877)).toBe(false)
    expect(allowed({}, 35877)).toBe(false)
    const { port } = await serve()
    const init = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } })
    expect((await request(port, { headers: { host: `evil.example:${port}` }, body: init })).status).toBe(403)
    expect((await request(port, { headers: { origin: 'http://evil.example' }, body: init })).status).toBe(403)
    expect((await request(port, { path: '/hooks/boards', headers: { host: `rebound.example:${port}` }, body: record() })).status).toBe(403)
    expect((await request(port, { body: init })).status).toBe(200)
    expect((await request(port, { path: '/elsewhere' })).status).toBe(404)
  })

  it('answers an unknown session 404 and a request without one that is not an initialize 400, making no session for either', async () => {
    const { svc, port } = await serve()
    const list = JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    const gone = await request(port, { headers: { 'mcp-session-id': 'no-such-session' }, body: list })
    expect(gone.status).toBe(404)
    expect(JSON.parse(gone.body)).toMatchObject({ jsonrpc: '2.0', error: { code: -32001 } })
    const none = await request(port, { body: list })
    expect(none.status).toBe(400)
    expect(JSON.parse(none.body)).toMatchObject({ error: { code: -32000 } })
    expect((await request(port, { body: '{nope' })).status).toBe(400)
    expect(svc.status().sessions).toBe(0)
    const init = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } })
    expect((await request(port, { body: init })).status).toBe(200)
    expect(svc.status().sessions).toBe(1)
  })

  it('reports a port taken, and serves nothing', async () => {
    const { port } = await serve()
    const second = createMcpService({ port, log: () => {} })
    const s = await second.start()
    expect(s.running).toBe(false)
    expect(s.error).toMatch(new RegExp(`port ${port} is in use`))
    await second.stop()
  })
})

describe('the peer of a connection', () => {
  it('is looked up once for each socket', async () => {
    let calls = 0
    const peerOf = createPeerCache({ lookup: async ({ clientPort }) => (calls++, clientPort + 1), start: async (pid) => pid * 10 })
    const a = { remotePort: 5000, localPort: 35877 }
    const b = { remotePort: 6000, localPort: 35877 }
    expect(await peerOf(a)).toEqual({ pid: 5001, start: 50010 })
    expect(await peerOf(a)).toEqual({ pid: 5001, start: 50010 })
    expect(await peerOf(b)).toEqual({ pid: 6001, start: 60010 })
    expect(calls).toBe(2)
    expect(await peerOf(null)).toBeNull()
  })

  it('logs a lookup that fails or finds no process, and tries it again', async () => {
    const lines = []
    let fail = true
    const peerOf = createPeerCache({ lookup: async () => (fail ? Promise.reject(new Error('/usr/sbin/lsof: not found')) : null), start: async () => null, log: (l) => lines.push(l) })
    const a = { remotePort: 5000, localPort: 35877 }
    expect(await peerOf(a)).toBeNull()
    fail = false
    expect(await peerOf(a)).toBeNull()
    expect(lines).toEqual(['peer lookup failed for 127.0.0.1:5000: /usr/sbin/lsof: not found', 'peer lookup: no process holds 127.0.0.1:5000'])
  })

  it("knows when a process started, so that a session of an earlier process of its id is not taken for its own", async () => {
    // ps is run in UTC and read as UTC, so that the hour repeated when
    // daylight saving ends is not read an hour out.
    expect(parseLstart('Sun Nov  1 01:30:00 2026')).toBe(Date.UTC(2026, 10, 1, 1, 30, 0))
    expect(parseLstart('Tue Dec  8 22:01:31 2026\n')).toBe(Date.UTC(2026, 11, 8, 22, 1, 31))
    expect(parseLstart('yesterday')).toBeNull()
    const started = Date.now() - process.uptime() * 1000
    expect(Math.abs((await startOf(process.pid)) - started)).toBeLessThan(3000)
    expect(await startOf(999999)).toBeNull()
    await registerSession({ id: 'old', cwd: folder, pid: 4242 })
    expect((await sessionOfProcess(4242)).id).toBe('old')
    expect((await sessionOfProcess(4242, { since: Date.now() - 60000 })).id).toBe('old')
    expect(await sessionOfProcess(4242, { since: Date.now() + 60000 })).toBeNull()
    const { url, lines } = await serve({ peer: async () => ({ pid: 4242, start: Date.now() + 60000 }) })
    const client = await connect(url)
    await client.callTool({ name: 'board_read', arguments: {} })
    expect(lines).toContain('tool call: peer 4242, session none')
    await client.close()
  })

  it("reads lsof's and /proc/net/tcp's answers", () => {
    const lsof = 'p100\nn127.0.0.1:35877->127.0.0.1:5000\np200\nn127.0.0.1:5000->127.0.0.1:35877\n'
    expect(parseLsof(lsof, { local: '127.0.0.1:5000', remote: '127.0.0.1:35877', self: 100 })).toBe(200)
    expect(parseLsof(lsof, { local: '127.0.0.1:5000', remote: '127.0.0.1:35877', self: 200 })).toBeNull()
    const tcp = [
      '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode',
      '   0: 0100007F:8C25 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 111 1 0 100 0 0 10 0',
      '   1: 0100007F:8C25 0100007F:1388 01 00000000:00000000 00:00000000 00000000  1000        0 222 1 0 20 4 30 10 -1',
      '   2: 0100007F:1388 0100007F:8C25 01 00000000:00000000 00:00000000 00000000  1000        0 333 1 0 20 4 30 10 -1',
    ].join('\n')
    expect(parseProcNetTcp(tcp, { localPort: 5000, remotePort: 35877 })).toBe('333')
    expect(parseProcNetTcp(tcp, { localPort: 6000, remotePort: 35877 })).toBeNull()
  })

  it.runIf(process.platform === 'darwin' || process.platform === 'linux')('is the process that holds the client end, found by this system', async () => {
    const server = net.createServer()
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const port = server.address().port
    const accepted = new Promise((r) => server.once('connection', r))
    const child = spawn(process.execPath, ['-e', `require('net').connect(${port}, '127.0.0.1'); setInterval(() => {}, 1000)`], { stdio: 'ignore' })
    try {
      const socket = await accepted
      expect(await lookupPeer({ clientPort: socket.remotePort, serverPort: socket.localPort })).toBe(child.pid)
      socket.destroy()
    } finally {
      child.kill()
      server.close()
    }
  })
})

describe('the sessions the hooks report', () => {
  it('are read from a record of header lines and the hook\'s input', () => {
    const r = parseRecord(record({ kind: 'start', owner: 4242, project: '/a/b', session: 'env-id', input: { session_id: 's1', cwd: '/c', transcript_path: '/t.jsonl' } }))
    expect(r).toEqual({ kind: 'start', owner: 4242, id: 's1', cwd: '/a/b', transcript: '/t.jsonl', input: { session_id: 's1', cwd: '/c', transcript_path: '/t.jsonl' } })
    expect(parseRecord(record({ session: 'env-id', input: { cwd: '/c' } }))).toMatchObject({ kind: 'turn', id: 'env-id', cwd: '/c' })
    expect(parseRecord('koinographa-hook 1\nkind start\nowner x\n\nnot json')).toMatchObject({ owner: null, id: null, input: {} })
    expect(parseRecord(record({ input: { session_id: '../x' } })).id).toBeNull()
  })

  it('are recorded oldest first, each file removed once read', async () => {
    await mkdir(incomingDir(), { recursive: true })
    const start = join(dir, 'start')
    // The newer file has the earlier name: the order is the files' times.
    await writeFile(join(incomingDir(), 'b.rec'), record({ kind: 'start', owner: 4242, project: start, input: { session_id: 's1' } }))
    await writeFile(join(incomingDir(), 'a.rec'), record({ kind: 'turn', owner: 4242, input: { session_id: 's1', cwd: folder } }))
    await utimes(join(incomingDir(), 'b.rec'), new Date(Date.now() - 10000), new Date(Date.now() - 10000))
    await writeFile(join(incomingDir(), '.c.rec.tmp'), record({ input: { session_id: 's9' } }))
    expect(await ingestIncoming()).toBe(2)
    // The folder of the start is kept at the end of a turn elsewhere.
    expect(await readSession('s1')).toEqual(expect.objectContaining({ id: 's1', cwd: start, pid: 4242 }))
    expect(await readSession('s9')).toBeNull()
    expect(await readdir(incomingDir())).toEqual(['.c.rec.tmp'])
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

  it('runs once per session, its claim kept in the app and not in a file', async () => {
    const release = claimWatch('s1')
    expect(release).toBeTypeOf('function')
    expect(watching('s1')).toBe(true)
    expect(claimWatch('s1')).toBeNull()
    const other = claimWatch('s2')
    expect(other).toBeTypeOf('function')
    release()
    release()
    expect(watching('s1')).toBe(false)
    expect(watching('s2')).toBe(true)
    other()
    const again = claimWatch('s1')
    expect(again).toBeTypeOf('function')
    again()
  })

  it("removes the earlier versions' claim files whose holder has ended, and leaves a live one", async () => {
    await mkdir(sessionsDir(), { recursive: true })
    await writeFile(join(sessionsDir(), 'gone.watcher.pid'), '999999')
    await writeFile(join(sessionsDir(), 'live.watcher.pid'), String(process.pid))
    await removeStaleClaimFiles()
    expect((await readdir(sessionsDir())).sort()).toEqual(['live.watcher.pid'])
  })
})

describe("the watcher's endpoint", () => {
  it('never watches at a new session\'s start, wakes the session with a new signal, and runs once per session', async () => {
    const { port } = await serve()
    const startup = await request(port, { path: '/hooks/rewake', body: record({ input: { session_id: 's1', hook_event_name: 'SessionStart', source: 'startup' } }) })
    expect(startup).toEqual({ status: 200, body: '0\n' })
    const b = await makeBoard('One')
    await attach({ board: b, session: 's1' })
    await mkdir(incomingDir(), { recursive: true })
    await writeFile(join(incomingDir(), 'r.rec'), record({ input: { session_id: 's1', cwd: folder, hook_event_name: 'Stop' } }))
    const waking = request(port, { path: '/hooks/rewake', body: record({ input: { session_id: 's1', cwd: folder, hook_event_name: 'Stop' } }) })
    await new Promise((r) => setTimeout(r, 150))
    // The record left by the hook was read before the watch began.
    expect((await readSession('s1')).pid).toBe(process.pid)
    expect(await request(port, { path: '/hooks/rewake', body: record({ input: { session_id: 's1', hook_event_name: 'Stop' } }) })).toEqual({ status: 200, body: '0\n' })
    await setState(b, { review: true, reviewAt: 'T1' })
    const { status, body } = await waking
    expect(status).toBe(200)
    expect(body).toMatch(/^2\nKoinographa: the person signalled on a board of this session\.\n- Review on the board One/)
    expect(body).toContain('connect to them with a ToolSearch whose query is exactly `plugin:koinographa:koinographa`.')
    expect(watching('s1')).toBe(false)
  })

  it('is not held back by a claim file left with a process id now in use', async () => {
    const { port } = await serve()
    const b = await makeBoard('One')
    await attach({ board: b, session: 's1' })
    await mkdir(sessionsDir(), { recursive: true })
    await writeFile(join(sessionsDir(), 's1.watcher.pid'), String(process.pid))
    const waking = request(port, { path: '/hooks/rewake', body: record({ input: { session_id: 's1', hook_event_name: 'Stop' } }) })
    for (let i = 0; i < 50 && !watching('s1'); i++) await new Promise((r) => setTimeout(r, 20))
    await setState(b, { review: true, reviewAt: 'T1' })
    expect((await waking).body).toMatch(/^2\n/)
  })

  it('refuses a body over a megabyte with 413, so that the watcher does not send it again', async () => {
    const { port } = await serve()
    const big = record({ input: { session_id: 's1', pad: 'x'.repeat(MAX_BODY) } })
    expect((await request(port, { path: '/hooks/rewake', body: big })).status).toBe(413)
    expect((await request(port, { path: '/hooks/boards', body: big })).status).toBe(413)
    expect(watching('s1')).toBe(false)
  })

  it('ends its watch and releases its claim when the connection closes', async () => {
    const { port, lines } = await serve()
    const req = http.request({ host: '127.0.0.1', port, path: '/hooks/rewake', method: 'POST' })
    req.on('error', () => {})
    req.end(record({ input: { session_id: 's1', hook_event_name: 'Stop' } }))
    for (let i = 0; i < 50 && !watching('s1'); i++) await new Promise((r) => setTimeout(r, 20))
    expect(watching('s1')).toBe(true)
    req.destroy()
    for (let i = 0; i < 50 && watching('s1'); i++) await new Promise((r) => setTimeout(r, 20))
    expect(watching('s1')).toBe(false)
    expect(lines).toContain('watcher: session s1 answered 0 (connection closed)')
  })

  it('lists the boards attached to a session for the session-start hook', async () => {
    const { port } = await serve()
    const b = await makeBoard('One')
    await attach({ board: b, session: 's1' })
    expect(await request(port, { path: '/hooks/boards', body: record({ input: { session_id: 's1' } }) })).toEqual({ status: 200, body: `The Koinographa boards attached to this session:\n- One: ${b}\n` })
    expect((await request(port, { path: '/hooks/boards', body: record({ input: { session_id: 's2' } }) })).body).toBe('No Koinographa board is attached to this session.\n')
  })
})

// Runs one of the plugin's hook scripts, as Claude Code does, with `input` on
// stdin: answers `{ code, stdout, stderr }`.
const HOOKS = join(process.cwd(), 'plugin/koinographa/hooks')
function hookProcess(name, input, env = {}) {
  const p = spawn('/bin/bash', [join(HOOKS, name)], { env: { ...process.env, CLAUDE_PROJECT_DIR: '', CLAUDE_CODE_SESSION_ID: '', ...env } })
  let stdout = ''
  let stderr = ''
  p.stdout.on('data', (d) => (stdout += d))
  p.stderr.on('data', (d) => (stderr += d))
  const done = new Promise((r) => p.on('exit', (code) => r({ code, stdout, stderr })))
  p.stdin.end(JSON.stringify(input))
  return { pid: p.pid, done, kill: () => p.kill() }
}
const hook = (name, input, env) => hookProcess(name, input, env).done
// A proxy that answers nothing: the hooks must not use it to reach the app.
const PROXY = { http_proxy: 'http://127.0.0.1:9', HTTP_PROXY: 'http://127.0.0.1:9', all_proxy: 'http://127.0.0.1:9', ALL_PROXY: 'http://127.0.0.1:9' }
// A PATH with what the hooks use but curl.
async function pathWithoutCurl() {
  const bin = join(dir, 'bin')
  await mkdir(bin)
  for (const tool of ['cat', 'dirname', 'ps', 'date', 'mkdir', 'mv', 'rm', 'sleep']) {
    const where = ['/bin', '/usr/bin'].map((d) => join(d, tool)).find((f) => existsSync(f))
    await symlink(where, join(bin, tool))
  }
  return bin
}

describe('the bash hooks', () => {
  it('record the session with its Claude Code, and put the rules and its boards into its context', async () => {
    const { port } = await serve()
    const b = await makeBoard('One')
    await attach({ board: b, session: 's1' })
    const rules = (await readFile(join(HOOKS, '../rules.md'), 'utf8')).trim()
    const start = join(dir, 'start')
    const r = await hook('session-start.sh', { session_id: 's1', cwd: folder, hook_event_name: 'SessionStart', source: 'startup' }, { KOINOGRAPHA_PORT: String(port), CLAUDE_PROJECT_DIR: start, ...PROXY })
    expect(r.code).toBe(0)
    expect(r.stdout).toBe(`${rules}\n\nThe Koinographa boards attached to this session:\n- One: ${b}\n`)
    await ingestIncoming()
    // The hook's parent process is this one, which is not a shell.
    expect(await readSession('s1')).toEqual(expect.objectContaining({ id: 's1', cwd: start, pid: process.pid }))
  })

  it('say that the board tools need the app when it is not running, and still record the session', async () => {
    const r = await hook('session-start.sh', { session_id: 's1', cwd: folder }, { KOINOGRAPHA_PORT: '1' })
    expect(r.code).toBe(0)
    expect(r.stdout).toMatch(/\n\nKoinographa is not running now\. Its board tools .* are served whilst it is open: to use them, ask the person to open Koinographa\.\n$/)
    expect((await readdir(incomingDir())).filter((n) => n.endsWith('.rec'))).toHaveLength(1)
  })

  it('without curl, record the session, say why the boards are not listed, and end the watcher at once', async () => {
    const PATH = await pathWithoutCurl()
    const r = await hook('session-start.sh', { session_id: 's1', cwd: folder }, { PATH })
    expect(r.code).toBe(0)
    expect(r.stdout).toMatch(/\n\nThe boards attached to this session cannot be listed here: curl, .* is not installed\./)
    const t = Date.now()
    expect(await hook('rewake.sh', { session_id: 's1', hook_event_name: 'Stop' }, { PATH })).toEqual({ code: 0, stdout: '', stderr: '' })
    expect(Date.now() - t).toBeLessThan(3000)
    expect((await readdir(incomingDir())).filter((n) => n.endsWith('.rec'))).toHaveLength(2)
  })

  it('keep, whilst the app is closed, only the newest watcher of a session', async () => {
    const env = { KOINOGRAPHA_PORT: '1' }
    const older = hookProcess('rewake.sh', { session_id: 's1', hook_event_name: 'Stop' }, env)
    const file = join(sessionsDir(), 's1.rewake.pid')
    for (let i = 0; i < 100 && (await readFile(file, 'utf8').catch(() => '')).trim() !== String(older.pid); i++) await new Promise((r) => setTimeout(r, 20))
    const newer = hookProcess('rewake.sh', { session_id: 's1', hook_event_name: 'Stop' }, env)
    for (let i = 0; i < 100 && (await readFile(file, 'utf8').catch(() => '')).trim() !== String(newer.pid); i++) await new Promise((r) => setTimeout(r, 20))
    try {
      // The older ends at its next try, within five seconds; the newer goes on.
      expect((await older.done).code).toBe(0)
      expect((await readFile(file, 'utf8')).trim()).toBe(String(newer.pid))
    } finally {
      newer.kill()
    }
    await newer.done
  }, 15000)

  it('watch through the app, and wake the session with what it answers', async () => {
    const { port } = await serve()
    expect(await hook('rewake.sh', { session_id: 's1', hook_event_name: 'SessionStart', source: 'startup' }, { KOINOGRAPHA_PORT: String(port) })).toEqual({ code: 0, stdout: '', stderr: '' })
    const b = await makeBoard('One')
    await attach({ board: b, session: 's1' })
    const waking = hook('rewake.sh', { session_id: 's1', cwd: folder, hook_event_name: 'Stop' }, { KOINOGRAPHA_PORT: String(port), ...PROXY })
    for (let i = 0; i < 100 && !watching('s1'); i++) await new Promise((r) => setTimeout(r, 20))
    await setState(b, { review: true, reviewAt: 'T1' })
    const { code, stderr } = await waking
    expect(code).toBe(2)
    expect(stderr).toMatch(/^Koinographa: the person signalled on a board of this session\.\n- Review on the board One/)
    expect((await readSession('s1')).pid).toBe(process.pid)
    // Its file naming the session's newest watcher goes with it.
    expect(existsSync(join(sessionsDir(), 's1.rewake.pid'))).toBe(false)
  })
})
