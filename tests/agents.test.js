// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The agents' side without Electron: settings and attachments, the session
// registry, request files, answers written to a side-car, and the board
// tools, against scratch folders with KOINOGRAPHA_HOME in a temporary folder.
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir, symlink } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { pairOf, draftsDir, sidecarText, isDraft, listDrafts } from '../src/main/files.js'
import { drawingText, openBoard } from '../src/main/board.js'
import { loadSettings, updateSettings, noteRecent, settingsFile } from '../src/main/settings.js'
import { attach, detach, attachmentsOf, moveAttachments, boardsOf, knownBoards, boardsNamed, newDraftPath, addFolder, newSessionBoard } from '../src/main/attachments.js'
import { registerSession, readSession, runningSessions, sessionOfProcess, sessionLabel } from '../src/main/sessions.js'
import { newRequestId, writeRequest, pendingRequests, finishRequest, takeOutcome, moveRequests, requestsDir, writeAppMarker, clearAppMarker, clearAppMarkerSync, appState, takeShowAsks } from '../src/main/requests.js'
import { applyAnswer, answerOnDisk, readBoard, carryOutRequests } from '../src/main/agentside.js'
import { createTools } from '../src/main/mcp/tools.js'
import { createWindowAsk } from '../src/main/windowask.js'
import { contextOfPeer } from '../src/main/mcp/index.js'

const rect = (id, text) => [
  { id, type: 'rectangle', x: 0, y: 0, width: 100, height: 50, version: 1, boundElements: [{ id: `${id}-t`, type: 'text' }] },
  { id: `${id}-t`, type: 'text', text, originalText: text, containerId: id, x: 0, y: 0, width: 1, height: 1, version: 1 },
]

let dir
let folder
const saved = process.env.KOINOGRAPHA_HOME
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'koinographa-agents-'))
  process.env.KOINOGRAPHA_HOME = join(dir, 'home')
  folder = join(dir, 'notes')
  await mkdir(folder)
})
afterEach(async () => {
  process.env.KOINOGRAPHA_HOME = saved
  await rm(dir, { recursive: true, force: true })
})

// A board's two files in `where`, written as the app writes them.
async function makeBoard(name, { where = folder, elements = rect('a', name), state = {} } = {}) {
  const { drawing, sidecar } = pairOf(join(where, `${name}.excalidraw`))
  await mkdir(where, { recursive: true })
  await writeFile(drawing, drawingText({ elements }))
  await writeFile(sidecar, sidecarText({ editing: false, review: false, reviewAt: null, questions: [], notes: [], ...state }))
  return drawing
}
const sidecarOf = async (drawing) => JSON.parse(await readFile(pairOf(drawing).sidecar, 'utf8'))

describe('settings', () => {
  it('keep attachments, folders and keys this version does not know when the recent list changes', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    await writeFile(settingsFile(), JSON.stringify({ later: { x: 1 }, attachments: [{ board: '/b/One.excalidraw', session: 's1' }], folders: ['/b'] }))
    await noteRecent(join(folder, 'One.excalidraw'))
    const s = await loadSettings()
    expect(s.later).toEqual({ x: 1 })
    expect(s.attachments).toEqual([{ board: '/b/One.excalidraw', session: 's1' }])
    expect(s.folders).toEqual(['/b'])
  })

  it('drop attachments that name no board or no session', async () => {
    await updateSettings((s) => ({ ...s, attachments: [{ board: '/x.png', session: 's' }, { board: '/x.excalidraw' }, { board: '/x.excalidraw', session: '../bad' }, { board: '/y.excalidraw', session: 's' }] }))
    expect((await loadSettings()).attachments).toEqual([{ board: '/y.excalidraw', session: 's' }])
  })

  it('keep the sound on unless it is set to false', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    expect((await loadSettings()).sound).toBe(true)
    await writeFile(settingsFile(), JSON.stringify({ sound: 'no' }))
    expect((await loadSettings()).sound).toBe(true)
    await updateSettings((s) => ({ ...s, sound: false }))
    expect((await loadSettings()).sound).toBe(false)
    expect(JSON.parse(await readFile(settingsFile(), 'utf8')).sound).toBe(false)
    await noteRecent(join(folder, 'One.excalidraw'))
    expect((await loadSettings()).sound).toBe(false)
  })

  it("drop an earlier version's attachments to a project when read, and so from the file at its next write, keeping folders and recent boards", async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    const raw = { recent: ['/b/One.excalidraw'], folders: ['/b'], attachments: [{ board: '/b/One.excalidraw', project: 'koinographa' }, { board: '/b/One.excalidraw', session: 's1' }] }
    await writeFile(settingsFile(), JSON.stringify(raw))
    expect((await loadSettings()).attachments).toEqual([{ board: '/b/One.excalidraw', session: 's1' }])
    // Read only: the file is not written.
    expect(JSON.parse(await readFile(settingsFile(), 'utf8'))).toEqual(raw)
    await noteRecent('/b/Two.excalidraw')
    const after = JSON.parse(await readFile(settingsFile(), 'utf8'))
    expect(after.attachments).toEqual([{ board: '/b/One.excalidraw', session: 's1' }])
    expect(after.folders).toEqual(['/b'])
    expect(after.recent).toEqual(['/b/Two.excalidraw', '/b/One.excalidraw'])
    await expect(attach({ board: '/b/One.excalidraw' })).rejects.toThrow(/attached to a session/)
  })

  it('lose no change when several processes write at once', async () => {
    const script = `import { attach } from ${JSON.stringify(join(process.cwd(), 'src/main/attachments.js'))}; await attach({ board: process.argv[1], session: 's1' })`
    const runs = Array.from({ length: 6 }, (_, i) =>
      new Promise((done, fail) => {
        const p = spawn(process.execPath, ['--input-type=module', '-e', script, join(folder, `B${i}.excalidraw`)], { env: process.env, stdio: 'ignore' })
        p.on('exit', (code) => (code === 0 ? done() : fail(new Error(`exit ${code}`))))
      }),
    )
    await Promise.all(runs)
    expect((await loadSettings()).attachments).toHaveLength(6)
  })
})

describe('attachments', () => {
  it('attach a board to sessions, several to one session, and detach', async () => {
    const one = await makeBoard('One')
    const two = await makeBoard('Two')
    await attach({ board: one, session: 's1' })
    await attach({ board: two, session: 's1' })
    await attach({ board: one, session: 's1' })
    await attach({ board: one, session: 's2' })
    expect((await boardsOf({ session: 's1' })).map((b) => b.board)).toEqual([one, two])
    expect(await attachmentsOf(one)).toEqual([{ board: one, session: 's1' }, { board: one, session: 's2' }])
    await detach({ board: one, session: 's1' })
    expect((await boardsOf({ session: 's1' })).map((b) => b.board)).toEqual([two])
    expect(await boardsOf({})).toEqual([])
  })

  it('follow a board that is moved', async () => {
    const one = await makeBoard('One')
    await attach({ board: one, session: 's1' })
    const moved = join(folder, 'sub', 'Renamed.excalidraw')
    await moveAttachments(one, moved)
    expect(await attachmentsOf(moved)).toEqual([{ board: moved, session: 's1' }])
  })

  it("leave out boards whose drawing is gone", async () => {
    await attach({ board: join(folder, 'Gone.excalidraw'), session: 's1' })
    expect(await boardsOf({ session: 's1' })).toEqual([])
  })

  it('know the boards attached to any session, the recent boards, those in the folders and the folders of recent boards, and the drafts', async () => {
    const deep = await makeBoard('Deep', { where: join(folder, 'Plans', 'Koinographa') })
    await makeBoard('Hidden', { where: join(folder, '.hidden') })
    await makeBoard('Module', { where: join(folder, 'node_modules') })
    const tooDeep = await makeBoard('TooDeep', { where: join(folder, 'a', 'b', 'c', 'd', 'e') })
    const elsewhere = join(dir, 'elsewhere')
    const recent = await makeBoard('Recent', { where: elsewhere })
    const besideRecent = await makeBoard('Beside', { where: elsewhere })
    const attached = await makeBoard('Attached', { where: join(dir, 'other') })
    const draft = await newDraftPath()
    await mkdir(draftsDir(), { recursive: true })
    await writeFile(draft, drawingText())
    expect(await knownBoards()).toEqual([draft])
    await addFolder(folder)
    await noteRecent(recent)
    await attach({ board: attached, session: 'someone-else' })
    // Gone boards are left out.
    await attach({ board: join(folder, 'Gone.excalidraw'), session: 's1' })
    const known = await knownBoards()
    expect(known[0]).toBe(recent)
    expect(new Set(known)).toEqual(new Set([recent, besideRecent, attached, draft, deep]))
    expect(known).not.toContain(tooDeep)
    // A board reached by two paths (a link) is one board.
    await symlink(folder, join(dir, 'link'))
    await addFolder(join(dir, 'link'))
    expect((await knownBoards()).filter((b) => b.endsWith('Deep.excalidraw'))).toHaveLength(1)
    // By name, in any case; a board just made is found at once.
    expect(await boardsNamed('deep')).toEqual([deep])
    const fresh = await makeBoard('Fresh', { where: join(folder, 'Plans') })
    expect(await boardsNamed('FRESH')).toEqual([fresh])
  })

  it('make a numbered draft board for a session, attached to it, named apart from every known board', async () => {
    const d = await newSessionBoard({ session: 's1' })
    expect(isDraft(d)).toBe(true)
    expect(pairOf(d).name).toBe('Untitled')
    expect((await boardsOf({ session: 's1' })).map((b) => b.board)).toEqual([d])
    expect(JSON.parse(await readFile(d, 'utf8')).elements).toEqual([])
    expect(await newSessionBoard({ session: 's2' })).toBe(join(draftsDir(), 'Untitled 2.excalidraw'))
    // A board of the name outside the drafts is passed over too.
    await makeBoard('untitled 3')
    await addFolder(folder)
    expect(await newDraftPath()).toBe(join(draftsDir(), 'Untitled 4.excalidraw'))
  })
})

describe('sessions', () => {
  it('make no draft for a session while the settings cannot be read', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    await writeFile(settingsFile(), 'broken')
    await expect(newSessionBoard({ session: 's1' })).rejects.toThrow(/cannot be read/)
    expect(await readdir(process.env.KOINOGRAPHA_HOME)).not.toContain('drafts')
  })

  it("answer a request sent again with what the window did, even after a late answer", async () => {
    const sent = []
    const w = createWindowAsk({ send: (m) => sent.push(m), timeoutMs: 20 })
    const ask = w.ask('/b/One.excalidraw', 3)
    expect(await ask({ remove: ['a'] }, 'r1')).toEqual({ timeout: true })
    // The answer arrives late; the request sent again is not sent to the window.
    w.reply(sent[0].seq, { removed: 1 })
    expect(await ask({ remove: ['a'] }, 'r1')).toEqual({ removed: 1 })
    expect(sent).toHaveLength(1)
    // Refused and waiting answers are not taken for what was done.
    const p = ask({ add: [] }, 'r2')
    w.reply(sent[1].seq, { wait: 'later' })
    expect(await p).toEqual({ wait: 'later' })
    const q = w.ask('/b/One.excalidraw', 4)({ add: [] }, 'r2')
    expect(sent[2]).toMatchObject({ id: 'r2', generation: 4 })
    w.reply(sent[2].seq, { added: 0 })
    expect(await q).toEqual({ added: 0 })
    // Another board's request of the same id is its own.
    w.ask('/b/Two.excalidraw', 4)({}, 'r1')
    expect(sent).toHaveLength(4)
  })

  it("set a session's folder at its start only, record no project, and name the session by folder, time and id", async () => {
    const a = join(dir, 'alpha')
    const b = join(dir, 'beta')
    await registerSession({ id: 's1', cwd: a, pid: 1, start: true })
    await registerSession({ id: 's1', cwd: b, pid: 1 })
    const r = await readSession('s1')
    expect(r.cwd).toBe(a)
    expect(r).not.toHaveProperty('project')
    await registerSession({ id: 's1', cwd: b, pid: 1, start: true })
    expect((await readSession('s1')).cwd).toBe(b)
    const label = sessionLabel({ id: 'abcdef123456', cwd: b, at: '2026-12-06T10:00:00Z' })
    expect(label.startsWith(`${b} · started `)).toBe(true)
    expect(label.endsWith(' · abcdef12')).toBe(true)
    expect(sessionLabel({ id: 'abcdef123456', cwd: join(homedir(), 'projects'), at: null })).toBe('~/projects · started ? · abcdef12')
  })

  it('take as a process\'s session the one recorded last, after a session resumed in place', async () => {
    await registerSession({ id: 'first', cwd: folder, pid: process.pid })
    await new Promise((r) => setTimeout(r, 5))
    await registerSession({ id: 'second', cwd: folder, pid: process.pid })
    expect((await sessionOfProcess(process.pid)).id).toBe('second')
    await new Promise((r) => setTimeout(r, 5))
    // /resume of the first, in the same Claude Code.
    await registerSession({ id: 'first', cwd: folder, pid: process.pid, start: true })
    expect((await sessionOfProcess(process.pid)).id).toBe('first')
    expect((await runningSessions()).map((r) => r.id)).toEqual(['first'])
  })

  it('record sessions, list those running, and find the one a process runs', async () => {
    await registerSession({ id: 'old', cwd: folder, pid: process.pid })
    await new Promise((r) => setTimeout(r, 5))
    await registerSession({ id: 'new', cwd: folder, pid: process.pid })
    await registerSession({ id: 'gone', cwd: folder, pid: 999999 })
    expect((await runningSessions()).map((r) => r.id)).toEqual(['new'])
    // A record made before its process started is of an earlier process of
    // that id, which is not running; each process's start is read once.
    const asked = []
    const future = async (pid) => (asked.push(pid), Date.now() + 60000)
    expect(await runningSessions({ start: future })).toEqual([])
    expect(asked).toEqual([process.pid])
    expect((await runningSessions({ start: async () => Date.now() - 60000 })).map((r) => r.id)).toEqual(['new'])
    expect((await sessionOfProcess(process.pid)).id).toBe('new')
    // Recorded again at the end of a turn: the time it was first recorded stays.
    const first = (await readSession('old')).at
    await registerSession({ id: 'old', cwd: null, pid: process.pid })
    expect((await readSession('old')).at).toBe(first)
    expect((await readSession('old')).cwd).toBe(folder)
    expect(await registerSession({ id: '../x', cwd: folder, pid: 1 })).toBeNull()
  })

  it('give the server the session recorded last for the process at the other end of a call, or none', async () => {
    await registerSession({ id: 's1', cwd: folder, pid: 4242 })
    expect(await contextOfPeer(4242)).toEqual({ session: 's1', cwd: folder })
    // A /clear: the same process, recorded later under a new id.
    await new Promise((r) => setTimeout(r, 5))
    await registerSession({ id: 's2', cwd: folder, pid: 4242 })
    expect(await contextOfPeer(4242)).toEqual({ session: 's2', cwd: folder })
    expect(await contextOfPeer(1)).toEqual({ session: null, cwd: null })
    expect(await contextOfPeer(null)).toEqual({ session: null, cwd: null })
  })
})

describe('requests', () => {
  it('have ids that sort in the order they were made', () => {
    const ids = Array.from({ length: 2000 }, () => newRequestId())
    expect([...ids].sort()).toEqual(ids)
  })

  it('are kept one file each, in order, and their outcomes read once', async () => {
    const b = await makeBoard('One')
    const r1 = await writeRequest(b, { add: [{ kind: 'text', text: 'a' }] })
    const r2 = await writeRequest(b, { remove: ['x'] })
    await mkdir(requestsDir(b), { recursive: true })
    await writeFile(join(requestsDir(b), 'r~bad.request.json'), '{nope')
    const pending = await pendingRequests(b)
    expect(pending.map((p) => p.id)).toEqual([r1, r2, 'r~bad'])
    expect(pending[0].request).toMatchObject({ add: [{ kind: 'text', text: 'a' }], requestId: r1, board: b })
    expect(pending[2].error).toMatch(/not valid JSON/)
    await finishRequest(b, r1, { added: 1 })
    expect((await pendingRequests(b)).map((p) => p.id)).toEqual([r2, 'r~bad'])
    expect(await takeOutcome(b, r1)).toMatchObject({ added: 1, requestId: r1 })
    expect(await takeOutcome(b, r1)).toBeNull()
  })

  it('follow a board that is moved', async () => {
    const b = await makeBoard('One')
    const id = await writeRequest(b, { remove: ['x'] })
    const to = join(folder, 'Two.excalidraw')
    await moveRequests(b, to)
    expect((await pendingRequests(to)).map((p) => p.id)).toEqual([id])
    expect(await pendingRequests(b)).toEqual([])
  })

  it("tell whether the app runs and which boards it has open", async () => {
    expect(await appState()).toEqual({ running: false, board: null, boards: [] })
    const b = await makeBoard('One')
    await writeAppMarker(b)
    expect(await appState()).toEqual({ running: true, board: b, boards: [{ board: b, window: 1, front: true }] })
    await clearAppMarker()
    expect(await appState()).toEqual({ running: false, board: null, boards: [] })
    // An earlier version's record names one board, read as open in front.
    await writeFile(join(process.env.KOINOGRAPHA_HOME, 'app.json'), JSON.stringify({ pid: process.pid, board: b }))
    expect(await appState()).toEqual({ running: true, board: b, boards: [{ board: b, window: null, front: true }] })
    // At quitting: the marker, and a write of it cut short.
    await writeAppMarker(b)
    await writeFile(join(process.env.KOINOGRAPHA_HOME, `.app.json.${process.pid}.tmp`), '{')
    clearAppMarkerSync()
    expect(await readdir(process.env.KOINOGRAPHA_HOME)).not.toContain('app.json')
    expect((await readdir(process.env.KOINOGRAPHA_HOME)).filter((n) => n.endsWith('.tmp'))).toEqual([])
  })
})

describe('answers', () => {
  const state = { editing: false, review: true, reviewAt: '2026-12-06T10:00:00Z', questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }, { id: 'q2', exchange: 'x1', text: 'Not sent', status: 'draft' }], notes: [] }

  it('answer questions sent, clear the review, and pin notes to shapes on the board', () => {
    const { state: s, outcome } = applyAnswer(state, { answers: [{ id: 'q1', text: ' Because. ' }, { id: 'q2', text: 'x' }, { id: 'q9', text: 'x' }], reviewed: true, notes: [{ on: 'shape:a', text: 'Assumed: A.' }, { on: 'shape:zz', text: 'x' }, { on: 'plan:step', text: 'x' }] }, { elements: rect('a', 'A'), at: 'T' })
    expect(s.questions[0]).toMatchObject({ status: 'answered', answer: 'Because.', answeredAt: 'T' })
    expect(s.questions[1].status).toBe('draft')
    expect(s.review).toBe(false)
    expect(s.notes).toHaveLength(1)
    expect(s.notes[0]).toMatchObject({ shape: 'a', text: 'Assumed: A.', status: 'open' })
    expect(outcome).toMatchObject({ answered: 1, reviewed: true, pinned: 1, notesRefused: 2 })
    expect(outcome.problems).toHaveLength(4)
  })

  it("are written to the side-car when the app does not show the board, keeping what this version does not read", async () => {
    const b = await makeBoard('One', { state })
    const raw = await sidecarOf(b)
    await writeFile(pairOf(b).sidecar, JSON.stringify({ ...raw, later: 1, questions: [...raw.questions, { id: 'q3', exchange: 'x2', status: 'someday' }] }))
    const o = await answerOnDisk(b, { answers: [{ id: 'q1', text: 'Yes.' }], reviewed: true })
    expect(o).toMatchObject({ answered: 1, reviewed: true })
    const after = await sidecarOf(b)
    expect(after.later).toBe(1)
    expect(after.review).toBe(false)
    expect(after.questions.map((q) => [q.id, q.status])).toEqual([
      ['q1', 'answered'],
      ['q2', 'draft'],
      ['q3', 'someday'],
    ])
  })

  it('never write over a side-car that cannot be read', async () => {
    const b = await makeBoard('One')
    await writeFile(pairOf(b).sidecar, '{"version": 9}')
    expect((await answerOnDisk(b, { reviewed: true })).error).toMatch(/cannot be read/)
    expect(await readFile(pairOf(b).sidecar, 'utf8')).toBe('{"version": 9}')
  })

  it('read the board as text from its files, with its images written out', async () => {
    const png = 'iVBORw0KGgo='
    const elements = [...rect('a', 'Alpha'), { id: 'i', type: 'image', fileId: 'f1', x: 0, y: 100, width: 10, height: 10, version: 1 }]
    const b = await makeBoard('One', { elements, state })
    const data = JSON.parse(await readFile(b, 'utf8'))
    data.files = { f1: { id: 'f1', mimeType: 'image/png', dataURL: `data:image/png;base64,${png}` } }
    await writeFile(b, JSON.stringify(data))
    const text = await readBoard(b)
    expect(text).toMatch(/\[a\] rectangle "Alpha"/)
    expect(text).toMatch(/Review: requested/)
    expect(text).toMatch(/\[q1\] in exchange \[x1\], open/)
    expect(text).not.toMatch(/Not sent/)
    const image = /image at .*: (.*\.png)/.exec(text)[1]
    expect((await readFile(image)).toString('base64')).toBe(png)
  })
})

describe('the board tools', () => {
  const ctx = { session: 's1', cwd: null }
  const tools = (c = ctx) => createTools({ context: async () => c, waitMs: 1500 })

  it('list the boards attached to a session with several, and read one by path or name', async () => {
    const one = await makeBoard('One')
    const two = await makeBoard('Two')
    await attach({ board: one, session: 's1' })
    await attach({ board: two, session: 's1' })
    const t = tools()
    const list = await t.call('board_read', {})
    expect(list).toMatch(/^2 Koinographa boards are attached to this session/)
    expect(list).toContain(one)
    expect(list).not.toMatch(/project/)
    expect(await t.call('board_read', { board: 'two' })).toMatch(/^Koinographa board: Two \(/)
    expect(await t.call('board_read', { board: one })).toMatch(/\[a\] rectangle "One"/)
    expect(await t.call('board_read', { board: join(folder, 'None.excalidraw') })).toMatch(/^Refused: there is no board/)
    expect(await t.call('board_read', { board: 'Nameless' })).toMatch(/^Refused: no Koinographa board named "Nameless" is known on this machine \(to make a new board of that name, give newBoard in board_change\)\.$/)
  })

  it('find a board by its name amongst the drafts, the recent boards and the folders, for a session with nothing attached', async () => {
    const t = tools()
    const draft = await newDraftPath('Sketch')
    await mkdir(draftsDir(), { recursive: true })
    await writeFile(draft, drawingText())
    const recent = await makeBoard('Recent', { where: join(dir, 'elsewhere') })
    await noteRecent(recent)
    const kept = await makeBoard('Kept', { where: join(folder, 'deep', 'down') })
    await addFolder(folder)
    expect(await t.call('board_read', { board: 'sketch' })).toMatch(/^Koinographa board: Sketch \(/)
    expect(await t.call('board_read', { board: 'RECENT' })).toContain(`(${recent})`)
    expect(await t.call('board_change', { board: 'Kept', remove: ['a'] })).toMatch(/^Koinographa board: Kept .*\nQueued/s)
    expect((await pendingRequests(kept))[0].request.remove).toEqual(['a'])
    // Another client, with no session, names boards the same way.
    expect(await tools({ session: null, cwd: null }).call('board_answer', { board: 'kept', reviewed: true })).toMatch(/^Koinographa board: Kept .*\nDone: marked the review done/s)
  })

  it('refuse a name that two boards bear, listing both by path, even when one is attached to the session', async () => {
    const a = await makeBoard('Plan', { where: join(folder, 'a') })
    const b = await makeBoard('plan', { where: join(dir, 'b') })
    await addFolder(folder)
    await noteRecent(b)
    await attach({ board: a, session: 's1' })
    for (const call of [['board_read', {}], ['board_change', { add: [{ kind: 'text', text: 'x' }] }], ['board_answer', { reviewed: true }]]) {
      const out = await tools().call(call[0], { ...call[1], board: 'Plan' })
      expect(out).toMatch(/^Refused: 2 Koinographa boards are named "Plan"; name one by its path, asking the person which if you cannot tell:\n- /)
      expect(out).toContain(`- ${a}`)
      expect(out).toContain(`- ${b}`)
    }
    expect(await pendingRequests(a)).toEqual([])
    // By path, each is taken.
    expect(await tools().call('board_read', { board: b })).toContain(`(${b})`)
  })

  it('with no board named and none attached: list the known boards to read, refuse an answer, and refuse a change, making no board', async () => {
    const t = tools()
    expect(await t.call('board_read', {})).toMatch(/^No Koinographa board is attached to this session\. .*\nThis machine knows no Koinographa board yet\.$/s)
    const boards = []
    for (let i = 0; i < 32; i++) boards.push(await makeBoard(`B${i}`))
    await addFolder(folder)
    await noteRecent(boards[5])
    const list = await t.call('board_read', {})
    expect(list).toMatch(/The Koinographa boards this machine knows, most recently used first \(the first 30 of 32\):\n- B5: /)
    expect(list.split('\n').filter((l) => l.startsWith('- '))).toHaveLength(30)
    expect(list).toMatch(/…and 2 more, not listed\.$/)
    expect(await t.call('board_answer', { reviewed: true })).toMatch(/^Refused: no Koinographa board is named and none is attached to this session\. Name the board/)
    expect(await t.call('board_change', { add: [{ kind: 'rectangle', text: 'Start' }] })).toMatch(/^Refused: no Koinographa board is named and none is attached to this session, so nothing was changed\. .*newBoard/)
    expect(await listDrafts()).toEqual([])
    expect(await boardsOf({ session: 's1' })).toEqual([])
    expect(await takeShowAsks()).toEqual([])
    expect(await tools({ session: null, cwd: null }).call('board_change', { add: [{ kind: 'text', text: 'x' }] })).toMatch(/^Refused: .*attached to this client, which has no session/)
  })

  it('make the first change at once when Koinographa shows the new board in time', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    // Koinographa runs, showing another board.
    await writeAppMarker(await makeBoard('Other'))
    // Stands in for the app: shows the board asked for, then answers its request.
    let stop = false
    const app = (async () => {
      while (!stop) {
        const [ask] = await takeShowAsks()
        if (ask) {
          const asked = ask.board
          await writeAppMarker(asked)
          for (;;) {
            const [r] = await pendingRequests(asked)
            if (r) {
              await finishRequest(asked, r.id, { added: 1 })
              return
            }
            await new Promise((res) => setTimeout(res, 20))
          }
        }
        await new Promise((res) => setTimeout(res, 20))
      }
    })()
    const out = await tools().call('board_change', { newBoard: 'Now', add: [{ kind: 'rectangle', text: 'Now' }] })
    stop = true
    await app
    await clearAppMarker()
    expect(out).toMatch(/Koinographa has it open, in front\./)
    expect(out).toMatch(/added 1/)
    expect(out).not.toMatch(/Queued/)
  })

  it('say truly when Koinographa runs but has not shown the new board', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    await writeAppMarker(await makeBoard('Other'))
    const out = await tools().call('board_change', { newBoard: 'Wait', add: [{ kind: 'rectangle', text: 'Wait' }] })
    await clearAppMarker()
    expect(out).toMatch(/Koinographa was asked to open it, and has not yet/)
    expect(out).toMatch(/Queued: Koinographa was asked to open the board, and has not yet/)
    expect(out).not.toMatch(/when it next starts/)
  }, 10000)

  it('make a new board of a given name on request, beside the boards a session has', async () => {
    const one = await makeBoard('One')
    await attach({ board: one, session: 's1' })
    // The app is asked to open each board, and here never does.
    const t = createTools({ context: async () => ctx, waitMs: 100, openMs: 100 })
    const out = await t.call('board_change', { newBoard: 'Sketch', add: [{ kind: 'ellipse', text: 'Switch' }] })
    expect(out).toMatch(/Made a new board for this session, Sketch: a draft/)
    expect(out).toMatch(/Koinographa was asked to open it, and has not yet\.\nQueued: Koinographa was asked to open the board, and has not yet/)
    const made = join(draftsDir(), 'Sketch.excalidraw')
    const mine = (await boardsOf({ session: 's1' })).map((b) => b.board)
    expect(mine).toContain(one)
    expect(mine).toContain(made)
    expect((await pendingRequests(made))[0].request.add).toEqual([{ kind: 'ellipse', text: 'Switch' }])
    // It is asked to be opened in front, once: the person asked for it.
    expect(await takeShowAsks()).toEqual([{ board: made, front: true }])
    expect(await takeShowAsks()).toEqual([])
    // A name already taken gets a number, as other drafts do.
    const empty = await t.call('board_change', { newBoard: 'Sketch.excalidraw' })
    expect(empty).toMatch(/Made a new board for this session, Sketch 2: /)
    expect(empty).toMatch(/Nothing to change\.$/)
    expect(await takeShowAsks()).toEqual([{ board: join(draftsDir(), 'Sketch 2.excalidraw'), front: true }])
    // A change of the agent's own choosing asks for the board to be opened behind.
    const own = await t.call('board_change', { board: made, unasked: true, add: [{ kind: 'text', text: 'Later' }] })
    expect(own).toMatch(/Queued: Koinographa was asked to open the board, and has not yet/)
    expect(await takeShowAsks()).toEqual([{ board: made, front: false }])
    // A later change the person asked for asks for it in front.
    const again = await t.call('board_change', { board: made, add: [{ kind: 'text', text: 'Asked' }] })
    expect(again).toMatch(/Koinographa was asked to open it, and has not yet\.\nQueued: Koinographa was asked to open the board, and has not yet/)
    expect(await takeShowAsks()).toEqual([{ board: made, front: true }])
    expect(await t.call('board_read', { board: made })).toMatch(/3 changes from agents wait for Koinographa to open this board/)
    // A board there is, is not asked for when there is nothing to change on it.
    expect(await t.call('board_change', { board: made })).toMatch(/\)\nNothing to change\.$/)
    expect(await takeShowAsks()).toEqual([])
    // A board the agent makes of its own choosing is asked to be opened behind.
    const ownBoard = await t.call('board_change', { newBoard: 'Own', unasked: true })
    expect(ownBoard).toMatch(/Made a new board for this session, Own: .* elsewhere\. Koinographa was asked to open it, and has not yet\.\nNothing to change\.$/)
    expect(await takeShowAsks()).toEqual([{ board: join(draftsDir(), 'Own.excalidraw'), front: false }])
    // Numbered against every board this machine knows, not only the drafts.
    await makeBoard('switch', { where: join(folder, 'deep') })
    await addFolder(folder)
    expect(await t.call('board_change', { newBoard: 'Switch' })).toMatch(/Made a new board for this session, Switch 2: /)
    // No board is made when nothing asked for it could be added, or for a
    // name the file system would refuse or that holds a line break.
    const before = (await boardsOf({ session: 's1' })).length
    expect(await t.call('board_change', { newBoard: 'Pictures', add: [{ kind: 'image', path: 'relative.png' }] })).toMatch(/^Refused: nothing asked for the new board could be added, so no board was made\. Problems: image relative\.png/)
    expect(await t.call('board_change', { newBoard: '\u677f'.repeat(100) })).toMatch(/^Refused: newBoard is the name/)
    expect(await t.call('board_change', { newBoard: 'two\nlines' })).toMatch(/^Refused: newBoard is the name/)
    expect((await boardsOf({ session: 's1' })).length).toBe(before)
    // What is refused, and the hint where a board named is not found.
    expect(await t.call('board_change', { board: 'One', newBoard: 'Two' })).toMatch(/^Refused: give board .* or newBoard/)
    expect(await t.call('board_change', { newBoard: 'a/b' })).toMatch(/^Refused: newBoard is the name/)
    expect(await t.call('board_change', { newBoard: '  ' })).toMatch(/^Refused: newBoard is the name/)
    expect(await tools({ session: null, cwd: null }).call('board_change', { newBoard: 'Free' })).toMatch(/^Refused: a new board is made for a session/)
    expect(await t.call('board_change', { board: 'Nameless', add: [{ kind: 'text', text: 'x' }] })).toMatch(/give newBoard in board_change/)
  })

  it('take a name to mean the board Koinographa shows, when two boards bear it', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    await makeBoard('Plan', { where: join(folder, 'a') })
    const b = await makeBoard('plan', { where: join(folder, 'b') })
    await addFolder(folder)
    const t = tools()
    expect(await t.call('board_read', { board: 'Plan' })).toMatch(/^Refused: 2 Koinographa boards are named "Plan"/)
    await writeAppMarker(b)
    const out = await t.call('board_read', { board: 'Plan' })
    expect(out).toMatch(/^Koinographa board: plan \(/)
    expect(out).toContain(b)
    // A change by that name goes to the board shown, and asks for nothing.
    const changed = await t.call('board_change', { board: 'PLAN', add: [{ kind: 'text', text: 'here' }] })
    expect(changed).toMatch(/^Koinographa board: plan \(/)
    expect((await pendingRequests(b)).length).toBe(1)
    expect(await takeShowAsks()).toEqual([])
    // Once the board shown is gone, its name falls back to the boards known.
    await rm(b)
    const gone = await t.call('board_read', { board: 'Plan' })
    await clearAppMarker()
    expect(gone).toMatch(/^Koinographa board: Plan \(/)
  })

  it('show a board there is for a change the person asked for, and make the change at once', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    const there = await makeBoard('There')
    await writeAppMarker(await makeBoard('Other'))
    // Stands in for the app: shows the board asked for, then answers its request.
    const app = (async () => {
      for (;;) {
        const [ask] = await takeShowAsks()
        if (ask) {
          const asked = ask.board
          await writeAppMarker(asked)
          for (;;) {
            const [r] = await pendingRequests(asked)
            if (r) return finishRequest(asked, r.id, { added: 1 })
            await new Promise((res) => setTimeout(res, 20))
          }
        }
        await new Promise((res) => setTimeout(res, 20))
      }
    })()
    const out = await tools().call('board_change', { board: there, add: [{ kind: 'rectangle', text: 'Now' }] })
    await app
    await clearAppMarker()
    expect(out).toMatch(/^Koinographa board: There \(.*\)\nKoinographa has it open, in front\.\nDone: added 1/)
    expect(out).not.toMatch(/Queued/)
  })

  it('make a board on request in a session with none, and say truly when Koinographa runs but has not shown it', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    await writeAppMarker(await makeBoard('Other'))
    const out = await tools().call('board_change', { newBoard: 'First', add: [{ kind: 'rectangle', text: 'Wait' }] })
    await clearAppMarker()
    expect(out).toMatch(/^Koinographa board: First \(/)
    expect(out).toMatch(/Koinographa was asked to open it, and has not yet/)
    expect(out).toMatch(/Queued: Koinographa was asked to open the board, and has not yet/)
    expect((await boardsOf({ session: 's1' })).map((b) => b.board)).toEqual([join(draftsDir(), 'First.excalidraw')])
    expect(await takeShowAsks()).toEqual([{ board: join(draftsDir(), 'First.excalidraw'), front: true }])
  }, 10000)

  it("check images' paths before sending", async () => {
    const one = await makeBoard('One')
    const pic = join(folder, 'pic.png')
    await writeFile(pic, 'x')
    const out = await tools().call('board_change', { board: one, add: [{ kind: 'image', path: 'rel.png' }, { kind: 'image', path: join(folder, 'missing.png') }, { kind: 'image', path: pic }] })
    expect(out).toMatch(/Queued/)
    expect(out).toMatch(/rel\.png: give the image's absolute path/)
    expect(out).toMatch(/missing\.png: no such file/)
    expect((await pendingRequests(one))[0].request.add).toEqual([{ kind: 'image', path: pic }])
  })

  it('answer straight to the side-car when the app does not show the board', async () => {
    const one = await makeBoard('One', { state: { review: true, reviewAt: 'T', questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }] } })
    await attach({ board: one, session: 's1' })
    expect(await tools().call('board_answer', { answers: [{ id: 'q1', text: 'Because.' }], reviewed: true })).toMatch(/Done: marked the review done, placed 1 answer on the board\./)
    expect((await sidecarOf(one)).questions[0].answer).toBe('Because.')
    expect(await pendingRequests(one)).toEqual([])
  })

  it('send to the app when it shows the board, and report its outcome', async () => {
    const one = await makeBoard('One')
    await attach({ board: one, session: 's1' })
    await writeAppMarker(one)
    // The app's side: carry out what arrives.
    let stop = false
    const app = (async () => {
      while (!stop) {
        for (const { id, request } of await pendingRequests(one)) await finishRequest(one, id, request.add ? { added: request.add.length } : { reviewed: request.reviewed === true })
        await new Promise((r) => setTimeout(r, 20))
      }
    })()
    try {
      expect(await tools().call('board_change', { add: [{ kind: 'text', text: 'x' }, { kind: 'ellipse' }] })).toMatch(/Done: added 2\./)
      expect(await tools().call('board_answer', { reviewed: true })).toMatch(/Done: marked the review done\./)
    } finally {
      stop = true
      await app
    }
    // The app does not answer: the request stays.
    expect(await tools().call('board_change', { remove: ['a'] })).toMatch(/^Koinographa board: One .*\nSent: Koinographa has not answered/s)
    expect(await pendingRequests(one)).toHaveLength(1)
    await clearAppMarker()
  })

  it('leave the request folders of other boards alone', async () => {
    const one = await makeBoard('One')
    await tools().call('board_change', { board: one, remove: ['a'] })
    expect(await readdir(join(process.env.KOINOGRAPHA_HOME, 'requests'))).toHaveLength(1)
  })
})

describe("the app's side of the requests", () => {
  it('carries out answers on the open board, changes through the window, and writes each outcome', async () => {
    const one = await makeBoard('One', { state: { review: true, reviewAt: 'T', questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }] } })
    const pic = join(folder, 'pic.png')
    await writeFile(pic, Buffer.from('iVBORw0KGgo=', 'base64'))
    const b = openBoard(one)
    await b.load()
    const seen = []
    const r1 = await writeRequest(one, { answers: [{ id: 'q1', text: 'Because.' }], reviewed: true, notes: [{ on: 'shape:a', text: 'Assumed.' }] })
    const r2 = await writeRequest(one, { add: [{ kind: 'image', path: pic }, { kind: 'image', path: join(folder, 'gone.png') }], remove: ['a'] })
    await mkdir(requestsDir(one), { recursive: true })
    await writeFile(join(requestsDir(one), 'r~bad.request.json'), 'no')
    await carryOutRequests({
      board: b,
      askWindow: async (changes) => {
        seen.push(changes)
        return { added: 1, removed: 1, problems: ['one'] }
      },
    })
    b.close()
    expect(await takeOutcome(one, r1)).toMatchObject({ answered: 1, reviewed: true, pinned: 1, problems: [] })
    expect(await takeOutcome(one, r2)).toMatchObject({ added: 1, removed: 1, problems: ['one'] })
    expect((await takeOutcome(one, 'r~bad')).error).toMatch(/not valid JSON/)
    expect(await pendingRequests(one)).toEqual([])
    // The image's data is read for the window; one that cannot be read says why.
    expect(seen[0].add[0]).toMatchObject({ kind: 'image', mimeType: 'image/png', dataURL: 'data:image/png;base64,iVBORw0KGgo=' })
    expect(seen[0].add[1].error).toBeTruthy()
    expect(seen[0].remove).toEqual(['a'])
    const after = await sidecarOf(one)
    expect(after.review).toBe(false)
    expect(after.questions[0]).toMatchObject({ status: 'answered', answer: 'Because.' })
    expect(after.notes[0]).toMatchObject({ shape: 'a', text: 'Assumed.' })
  })

  it('hold an answer, and say so, while the side-car changed on disk is not settled', async () => {
    const one = await makeBoard('One', { state: { questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }] } })
    const b = openBoard(one)
    await b.load()
    await b.setState({ editing: true })
    await writeFile(pairOf(one).sidecar, sidecarText({ editing: false, review: true, reviewAt: 'T2', questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }], notes: [] }))
    // The person's change held: the side-car changed on disk under it.
    await b.setState({ editing: false })
    const o = await b.update((state, elements) => applyAnswer(state, { answers: [{ id: 'q1', text: 'Yes.' }] }, { elements }))
    b.close()
    expect(o.answered).toBe(1)
    expect(o.problems.join()).toMatch(/held in Koinographa until the person settles it/)
    expect((await sidecarOf(one)).questions[0].status).toBe('open')
  })

  it('tell of each part that altered what the board shows: an answer placed, a note pinned, a Review cleared, each kind of change to the drawing', async () => {
    const one = await makeBoard('One', {
      state: { review: true, reviewAt: 'T', questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }, { id: 'q2', exchange: 'x2', text: 'How?', status: 'open' }] },
    })
    const b = openBoard(one)
    await b.load()
    let changes = 0
    const changed = () => changes++
    const run = async (request, answer = {}) => {
      const before = changes
      await writeRequest(one, request)
      await carryOutRequests({ board: b, askWindow: async () => answer, changed })
      return changes - before
    }
    expect(await run({ answers: [{ id: 'q1', text: 'Because.' }] })).toBe(1)
    expect(await run({ notes: [{ on: 'shape:a', text: 'Assumed.' }] })).toBe(1)
    expect(await run({ reviewed: true })).toBe(1)
    // Each kind of change to the drawing, and each part of a request, is told.
    expect(await run({ answers: [{ id: 'q2', text: 'Thus.' }], notes: [{ on: 'shape:a', text: 'Again.' }], remove: ['a'] }, { removed: 1 })).toBe(3)
    expect(await run({ add: [{ kind: 'rectangle' }], relabel: [{ id: 'a', text: 'B' }], style: [{ id: 'a', color: '#001122' }], removeExchange: ['x1'] }, { added: 1, relabelled: 1, restyled: 1, removed: 1 })).toBe(4)
    b.close()
  })

  it('tell of nothing for a request refused in full, one that waits or times out, one that altered nothing, a Review not asked, an answer or a note refused', async () => {
    const one = await makeBoard('One', { state: { review: false } })
    const b = openBoard(one)
    await b.load()
    let changes = 0
    const changed = () => changes++
    for (const answer of [{ refused: true }, { timeout: true }, { wait: 'later' }]) {
      await writeRequest(one, { remove: ['a'] })
      await carryOutRequests({ board: b, askWindow: async () => answer, changed })
      for (const r of await pendingRequests(one)) await finishRequest(one, r.id, {})
    }
    await writeRequest(one, { add: [{ kind: 'rectangle', id: 'a' }] })
    await carryOutRequests({ board: b, askWindow: async () => ({ added: 0, problems: ['id "a" is already on the board'] }), changed })
    // No Review was asked, so clearing it changes nothing on the board.
    await writeRequest(one, { reviewed: true })
    await carryOutRequests({ board: b, askWindow: async () => ({}), changed })
    // An answer to no question, and a note on no shape, are refused.
    await writeRequest(one, { answers: [{ id: 'nope', text: 'Hm.' }], notes: [{ on: 'shape:gone', text: 'Hm.' }] })
    await carryOutRequests({ board: b, askWindow: async () => ({}), changed })
    b.close()
    expect(changes).toBe(0)
  })

  it('carry a request out whole when telling of its change throws', async () => {
    const one = await makeBoard('One', { state: { questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }] } })
    const b = openBoard(one)
    await b.load()
    const id = await writeRequest(one, { answers: [{ id: 'q1', text: 'Because.' }], remove: ['a'] })
    let asked = 0
    await carryOutRequests({
      board: b,
      askWindow: async () => (asked++, { removed: 1 }),
      changed: () => {
        throw new Error('no sound')
      },
    })
    b.close()
    expect(asked).toBe(1)
    expect(await takeOutcome(one, id)).toMatchObject({ answered: 1, removed: 1 })
    expect(await pendingRequests(one)).toEqual([])
  })

  it('stop when the board is no longer shown', async () => {
    const one = await makeBoard('One')
    await writeRequest(one, { remove: ['a'] })
    const b = openBoard(one)
    await carryOutRequests({ board: b, askWindow: async () => ({}), current: () => false })
    b.close()
    expect(await pendingRequests(one)).toHaveLength(1)
  })
})

const tools2 = () => createTools({ context: async () => ({ session: 's1', cwd: null }), waitMs: 100 })

describe('review fixes', () => {
  it('put nothing beside a board but its two files when an answer is written', async () => {
    const one = await makeBoard('One', { state: { review: true, reviewAt: 'T' } })
    await answerOnDisk(one, { reviewed: true })
    expect((await readdir(folder)).sort()).toEqual(['One.board.json', 'One.excalidraw'])
  })

  it('never write over settings that cannot be read, and say so', async () => {
    await mkdir(process.env.KOINOGRAPHA_HOME, { recursive: true })
    await writeFile(settingsFile(), '{"attachments": [ broken')
    await expect(attach({ board: join(folder, 'One.excalidraw'), session: 's1' })).rejects.toThrow(/cannot be read .* left as it is/)
    await expect(noteRecent(join(folder, 'One.excalidraw'))).rejects.toThrow(/cannot be read/)
    expect(await readFile(settingsFile(), 'utf8')).toBe('{"attachments": [ broken')
    // The board tools' server answers such an error as a refusal.
    await expect(tools2().call('board_change', { newBoard: 'Plan', add: [{ kind: 'text', text: 'x' }] })).rejects.toThrow(/cannot be read/)
  })

  it('give boards made at once for sessions names of their own', async () => {
    const made = await Promise.all(Array.from({ length: 5 }, (_, i) => newSessionBoard({ session: `s${i}` })))
    expect(new Set(made).size).toBe(5)
    for (const d of made) expect(JSON.parse(await readFile(d, 'utf8')).elements).toEqual([])
    expect((await loadSettings()).attachments).toHaveLength(5)
  })

  it('remove a moved request folder only once it is empty', async () => {
    const b = await makeBoard('One')
    const id = await writeRequest(b, { remove: ['a'] })
    const to = join(folder, 'Two.excalidraw')
    await moveRequests(b, to)
    await moveRequests(b, to)
    expect((await pendingRequests(to)).map((p) => p.id)).toEqual([id])
  })
})

describe('the board-switch race and waiting changes', () => {
  async function setUp() {
    const one = await makeBoard('One', { state: { questions: [{ id: 'q1', exchange: 'x1', text: 'Why?', status: 'open' }] } })
    const b = openBoard(one)
    await b.load()
    return { one, b }
  }

  it('leave the drawing part of a request when the board stops being shown during it, without its answers', async () => {
    const { one, b } = await setUp()
    const id = await writeRequest(one, { answers: [{ id: 'q1', text: 'Yes.' }], add: [{ kind: 'text', text: 'x' }] })
    let shown = true
    let asked = 0
    const realUpdate = b.update
    b.update = async (fn) => {
      const o = await realUpdate(fn)
      shown = false // another board is shown while the answer was written
      return o
    }
    await carryOutRequests({ board: b, current: () => shown, askWindow: async () => (asked++, { added: 1 }) })
    b.close()
    expect(asked).toBe(0)
    const [left] = await pendingRequests(one)
    expect(left.id).toBe(id)
    expect(left.request.answers).toBeUndefined()
    expect(left.request.add).toEqual([{ kind: 'text', text: 'x' }])
    expect(left.request.partial).toMatchObject({ answered: 1 })
    expect((await sidecarOf(one)).questions[0].status).toBe('answered')
    // Carried out later: one outcome with both parts.
    const c = openBoard(one)
    await carryOutRequests({ board: c, askWindow: async () => ({ added: 1 }) })
    c.close()
    expect(await takeOutcome(one, id)).toMatchObject({ answered: 1, added: 1 })
  })

  it('leave a request the window refused or did not answer, and stop behind it', async () => {
    const { one, b } = await setUp()
    const first = await writeRequest(one, { add: [{ kind: 'text', text: 'x' }] })
    const second = await writeRequest(one, { remove: ['a'] })
    for (const answer of [{ refused: true }, { timeout: true }]) {
      await carryOutRequests({ board: b, askWindow: async () => answer })
      expect((await pendingRequests(one)).map((p) => p.id)).toEqual([first, second])
      expect(await takeOutcome(one, first)).toBeNull()
    }
    b.close()
  })

  it('tell the agent once why a change waits, and keep it', async () => {
    const { one, b } = await setUp()
    const id = await writeRequest(one, { add: [{ kind: 'text', text: 'x' }] })
    const told = new Set()
    const askWindow = async () => ({ wait: 'the person has unsaved changes' })
    await carryOutRequests({ board: b, askWindow, told })
    expect(await takeOutcome(one, id)).toMatchObject({ queued: true, note: 'the person has unsaved changes.' })
    await carryOutRequests({ board: b, askWindow, told })
    expect(await takeOutcome(one, id)).toBeNull()
    expect(await pendingRequests(one)).toHaveLength(1)
    b.close()
  })
})
