// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board tools: `board_read`, `board_change` and `board_answer`, the verbs
// of garnet-scoping's board tools, acting on Koinographa's board files. Each
// names the board it acts on (a path, or the name of any board this machine
// knows; it may be left out when one board is attached to the session), and
// answers at once with what became of the call. The tools are served by the
// app (index.js), so they run only whilst it is open.
//
// `board_read` reads the board's two files.
// `board_answer` is carried out by the app when it has the board open, in
// front or not, and is otherwise written straight to the side-car.
// `board_change` is carried out by the board's page in the app, which draws
// the shapes: a board not open is opened for it, in a tab in front for a
// change the person asked for and in a tab behind for one of the agent's own
// choosing, and a board open behind is brought to the front for a change the
// person asked for. A change waits when the board cannot be opened because a
// board of its name is open, or while the person chooses between their edits
// and the copy on disk.

import { resolve, isAbsolute } from 'node:path'
import { stat } from 'node:fs/promises'
import { pairOf, drawingFor, exists, sameFile, cleanName, SIDECAR } from '../files.js'
import { attach, boardsOf, knownBoards, boardsNamed, newSessionBoard } from '../attachments.js'
import { readBoard, answerOnDisk } from '../agentside.js'
import { writeRequest, waitOutcome, appState, pendingRequests, askToShow, MAX_IMAGE_BYTES } from '../requests.js'

// The short name the person may use, said in each tool's description.
const KOINO = 'The person may call a Koinographa board a "koino board".'

const BOARD = {
  type: 'string',
  description: "The Koinographa board: the path of its drawing (Name.excalidraw), or the name of any Koinographa board this machine knows (its file name without the extension, in any case); a name means the board of that name open in Koinographa, if one is. May be left out when one board is attached to this session.",
}

export const TOOLS = [
  {
    name: 'board_read',
    description:
      "Reads a Koinographa board (a drawing file Name.excalidraw with its side-car Name.board.json) as text: every shape with its id, kind, text and position, the connections, free text, images, the notes you pinned, the questions the person asked (under \"## Questions\"), the questions you asked the person, open or answered, with the person's answers once a Review has sent them (under \"## Your questions\"), and the person's signals (Editing, Review). Without a board: the one board attached to this session; when several are attached, a list of them; when none is, a list of the Koinographa boards this machine knows. " + KOINO,
    inputSchema: { type: 'object', properties: { board: BOARD } },
  },
  {
    name: 'board_change',
    description:
      "Changes a Koinographa board's drawing: add shapes, text, images and connections (a shape takes an optional width and height: equal width and height make a circle from an ellipse and a square from a rectangle; with neither, the default size); relabel shapes or reword free text, recolour (style) or remove shapes by id; remove settled question exchanges. Answers with what changed, why something was refused, or why the change waits. Koinographa opens each board in a tab: for a change the person asked for, it opens the board in a tab in front, or brings its tab to the front; for one that is your own initiative (say unasked), it opens the board in a tab behind the one in use, or makes the change where the board is. A change waits only when another board of the same name is open in Koinographa, or when the person must first choose between their edits and the copy on disk. Without a board, acts on the one board attached to this session. To make a new board, give newBoard, a name that says what the board is for. " + KOINO,
    inputSchema: {
      type: 'object',
      properties: {
        board: BOARD,
        newBoard: { type: 'string', description: "A name for a new Koinographa board, saying what it is for; numbered if another board has it. The board is made for this session as a draft in Koinographa, opened in a tab (in front, or behind when unasked), and the change is made on it. Give it in place of board." },
        unasked: { type: 'boolean', description: 'True when the person did not ask for this change and it is your own initiative: Koinographa then brings nothing to the front, opening a board that is not open in a tab behind the one in use. Leave it out for a change the person asked for: Koinographa then opens the board in a tab in front, or brings its tab to the front.' },
        add: { type: 'array', description: 'Items: { id?, kind: rectangle|ellipse|diamond|text|image|arrow|line, text?, x?, y?, path? (image: an absolute path to a png, jpg, gif, webp or svg), width?, color?, fill? (HTML hex codes #rgb, #rgba, #rrggbb or #rrggbbaa, any case, the last digits being the transparency, as in #00112277: color for the outline and label, the letters of a text, the stroke of a line or arrow; fill for the inside of a rectangle, ellipse or diamond; a shape given neither keeps the ink of the board, a code not of those forms is not taken and is said under Problems), height? (rectangle, ellipse, diamond, image: in board units, at most 20000 a side; a value that is not a number above 0 is not taken, and one over 20000 is cut to it, each said under Problems in the reply; give both and equal for a circle or a square; an image given one of the two keeps its proportions, given both is drawn at exactly that size and may be distorted), from?, to? (arrow, line: shape ids); a key not listed here is ignored and named under Problems in the reply, the rest of the item being applied }', items: { type: 'object' } },
        style: { type: 'array', description: 'Recolour shapes already on the board: { id, color?, fill? }, the same hex codes as in add. color is the outline and the label (the letters of a text, the stroke of a line or arrow); fill is the inside of a rectangle, ellipse or diamond. A key other than these is ignored and named under Problems in the reply.', items: { type: 'object', properties: { id: { type: 'string' }, color: { type: 'string' }, fill: { type: 'string' } } } },
        relabel: { type: 'array', description: 'New text for shapes already on the board, by id: { id, text }. The id of a shape or connection with a label gives its label the text; the id of free text (a text with no shape round it) rewords it, keeping its id and place. A part of a question or an answer is refused.', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } } } },
        remove: { type: 'array', description: 'Shape ids to remove. A part of a question or an answer is refused: use removeExchange.', items: { type: 'string' } },
        removeExchange: { type: 'array', description: 'Exchange ids (x…) of settled questions to remove from the board, with every balloon, answer and link in them; say in the conversation which and why.', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'board_answer',
    description:
      "Answers the person's signals on a Koinographa board, and asks the person questions there: answers (to questions asked on the board, by id), reviewed (the board has been read; clears the Review request), notes (one-line notes pinned to shapes instead of stopping to ask), questions (questions for the person about the board, drawn as balloons; the person answers each on the board, and the answers reach you with the next Review, the board being attached to this session for it). Carried out at once, by Koinographa when the board is open there and in its files otherwise; it never opens a board or brings one to the front. Without a board, acts on the one board attached to this session. " + KOINO,
    inputSchema: {
      type: 'object',
      properties: {
        board: BOARD,
        answers: { type: 'array', description: 'Answers to questions asked on the board, by question id (q…): a few lines each, placed as a note "Agent: …" joined to the question.', items: { type: 'object', properties: { id: { type: 'string' }, text: { type: 'string' } } } },
        reviewed: { type: 'boolean' },
        notes: { type: 'array', description: 'One-line notes to pin to a shape instead of stopping to ask: { on: "shape:<id>", text: "Assumed: …" }. Carry on without waiting; the answer comes as a signal.', items: { type: 'object', properties: { on: { type: 'string' }, text: { type: 'string' } } } },
        questions: { type: 'array', description: 'Questions for the person about the board, each drawn as a balloon in your colours with its arm pointing at what it asks about: { text, and one of on: "shape:<id>" (a shape on the board), x and y (a place on the board), or follows: "q…" (a question sent on the board, the person\'s or your own, followed up in its exchange) }. Drawn at once on a board open in Koinographa, and when the board is next opened otherwise. The person answers on the board; the answers are sent with the next Review, and board_read lists them under "## Your questions". The board is attached to this session, if it was not, so that the Review wakes it. Ask a question for the person about a board here, never as plain text on the board.', items: { type: 'object', properties: { text: { type: 'string' }, on: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, follows: { type: 'string' } } } },
      },
    },
  },
]

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
// Replies name the board in full, so that it is not taken for a board of
// another app.
const header = (board) => `Koinographa board: ${pairOf(board).name} (${board})`

// What became of a request, in a line.
export function describeOutcome(o) {
  if (o.error) return `Refused: ${o.error}`
  if (o.queued) return `Queued: ${o.note ?? 'the change waits in Koinographa.'} The request is kept and carried out when it can be.`
  const parts = []
  if (o.added) parts.push(`added ${o.added}`)
  if (o.relabelled) parts.push(`relabelled ${o.relabelled}`)
  if (o.restyled) parts.push(`recoloured ${o.restyled}`)
  if (o.removed) parts.push(`removed ${o.removed}`)
  if (o.reviewed) parts.push('marked the review done')
  if (o.answered) parts.push(`placed ${plural(o.answered, 'answer')} on the board`)
  if (o.pinned) parts.push(`pinned ${plural(o.pinned, 'note')}`)
  if (o.notesRefused) parts.push(`refused ${plural(o.notesRefused, 'note')}`)
  if (o.asked) parts.push(`asked ${plural(o.asked, 'question')} on the board`)
  if (o.questionsRefused) parts.push(`refused ${plural(o.questionsRefused, 'question')}`)
  const did = parts.length ? `Done: ${parts.join(', ')}.` : 'Nothing changed.'
  return o.problems?.length ? `${did} Problems: ${o.problems.join('; ')}.` : did
}

const looksLikePath = (s) => /[/\\]/.test(s) || s.endsWith('.excalidraw') || s.endsWith(SIDECAR)

// The known boards listed when none is named and none is attached.
const LIST_MAX = 30

// `ctx` is the session's `{ session, cwd }`, either of them null.
export function createTools({ context, waitMs = 4000, openMs = 3000 }) {
  // The board named by `arg`, or the session's one attached board: `{ board }`,
  // or `{ none }` when no board is attached to the session, `{ several }` when
  // more than one is, or `{ error }`. A name means the board of that name
  // open in Koinographa (only one of a name is open at a time); otherwise it
  // is looked for among all the boards this machine knows, the session's own
  // taking no precedence, and one that several bear is refused, never
  // settled by a guess.
  async function target(arg, ctx) {
    if (typeof arg === 'string' && arg.trim()) {
      const a = arg.trim()
      if (looksLikePath(a)) {
        if (!isAbsolute(a) && !ctx.cwd) return { error: `give the board's absolute path: ${a}.` }
        const drawing = await drawingFor(resolve(ctx.cwd ?? '/', a))
        if (!drawing || !(await exists(drawing))) return { error: `there is no board at ${a}.` }
        return { board: drawing }
      }
      for (const { board: open } of (await appState()).boards) if (pairOf(open).name.toLowerCase() === a.toLowerCase() && (await exists(open))) return { board: open }
      const named = await boardsNamed(a)
      if (named.length === 1) return { board: named[0] }
      if (named.length > 1) return { error: `${named.length} Koinographa boards are named "${a}"; name one by its path, asking the person which if you cannot tell:\n${named.map((b) => `- ${b}`).join('\n')}` }
      return { error: `no Koinographa board named "${a}" is known on this machine (to make a new board of that name, give newBoard in board_change).` }
    }
    const mine = await boardsOf(ctx)
    if (!mine.length) return { none: true }
    if (mine.length > 1) return { several: mine }
    return { board: mine[0].board }
  }

  const whose = (ctx) => (ctx.session ? 'this session' : 'this client, which has no session')
  const listing = (several) => `${several.length} Koinographa boards are attached to this session; name one with "board" (its path or its name):\n${several.map((b) => `- ${pairOf(b.board).name}: ${b.board}`).join('\n')}`
  // With no board named and none attached: the boards this machine knows.
  async function knownListing(ctx) {
    const known = await knownBoards()
    const head = `No Koinographa board is attached to ${whose(ctx)}. Name one with "board" (its path or its name), or make a new one with board_change and newBoard.`
    if (!known.length) return `${head}\nThis machine knows no Koinographa board yet.`
    const shown = known.slice(0, LIST_MAX)
    const more = known.length > shown.length ? `\n…and ${known.length - shown.length} more, not listed.` : ''
    return `${head}\nThe Koinographa boards this machine knows, most recently used first${more ? ` (the first ${LIST_MAX} of ${known.length})` : ''}:\n${shown.map((b) => `- ${pairOf(b).name}: ${b}`).join('\n')}${more}`
  }

  async function read(args, ctx) {
    const t = await target(args.board, ctx)
    if (t.error) return `Refused: ${t.error}`
    if (t.none) return knownListing(ctx)
    if (t.several) return listing(t.several)
    try {
      const waiting = (await pendingRequests(t.board)).length
      const note = waiting ? `${plural(waiting, 'change')} from agents ${waiting === 1 ? 'waits' : 'wait'} for Koinographa to open this board, and ${waiting === 1 ? 'is' : 'are'} not shown below.\n\n` : ''
      return `${header(t.board)}\n\n${note}${await readBoard(t.board)}`
    } catch (err) {
      return `${header(t.board)}\n\nRefused: the board could not be read: ${err.message}`
    }
  }

  // The app's entry for `board` among the boards it has open (`{ board,
  // window, front }`), by whatever path it is reached, or null.
  async function openEntry(app, board) {
    for (const b of app.boards) if (b.board === resolve(board) || (await sameFile(b.board, board))) return b
    return null
  }
  // The board open in the app that bears `board`'s name but is another file:
  // only one board of a name is open at a time, so `board` cannot be opened
  // while it is.
  async function clashOf(app, board) {
    const name = pairOf(board).name.toLowerCase()
    for (const b of app.boards) if (pairOf(b.board).name.toLowerCase() === name && !(await sameFile(b.board, board)) && b.board !== resolve(board)) return b.board
    return null
  }

  // After the app is asked to open a board, waits up to `openMs` (three
  // seconds) for it to be open (and in front of its window, when `front`), so
  // that the change is made at once.
  async function waitOpen(board, front) {
    for (let i = 0; i < openMs / 100; i++) {
      const app = await appState()
      const e = await openEntry(app, board)
      if (e && (!front || e.front)) return true
      await new Promise((r) => setTimeout(r, 100))
    }
    return false
  }

  // Sends a request to the app and waits for its outcome when the app has
  // the board open; otherwise leaves it waiting, `why` saying why.
  async function send(board, request, why) {
    return (await sendFor(board, request, why)).text
  }
  // As send, with the outcome (null when there is none yet).
  async function sendFor(board, request, why) {
    const open = await openEntry(await appState(), board)
    const id = await writeRequest(board, request)
    if (!open) return { text: `Queued: ${why}, so the change waits and is made when this board is next opened in Koinographa. Until then board_read shows the board without it.`, outcome: null }
    const o = await waitOutcome(board, id, waitMs)
    return { text: o ? describeOutcome(o) : 'Sent: Koinographa has not answered within four seconds. The request is kept and is carried out when the app reads it.', outcome: o }
  }

  // Images are checked before they are sent, so that a wrong path is reported
  // at once; the app reads them when it makes the change.
  async function checkImages(add, problems) {
    const out = []
    for (const a of add) {
      if (a?.kind !== 'image') {
        out.push(a)
        continue
      }
      const path = typeof a.path === 'string' ? a.path : ''
      let problem = null
      if (!isAbsolute(path)) problem = 'give the image\'s absolute path'
      else if (!/\.(png|jpe?g|gif|webp|svg)$/i.test(path)) problem = 'not an image this board takes (png, jpg, gif, webp or svg)'
      else {
        const s = await stat(path).catch(() => null)
        if (!s?.isFile()) problem = 'no such file'
        else if (s.size > MAX_IMAGE_BYTES) problem = 'larger than 20 MB'
      }
      if (problem) problems.push(`image ${path || '(no path)'}: ${problem}`)
      else out.push(a)
    }
    return out
  }

  async function change(args, ctx) {
    const problems = []
    const request = {}
    if (Array.isArray(args.add) && args.add.length) request.add = await checkImages(args.add, problems)
    for (const k of ['relabel', 'style', 'remove', 'removeExchange']) if (Array.isArray(args[k]) && args[k].length) request[k] = args[k]
    if (request.add && !request.add.length) delete request.add
    // A change the person asked for opens its board in a tab in front, or
    // brings it to the front; one the agent chose to make (`unasked`) opens
    // its board in a tab behind, or is made where the board is.
    const asked = args.unasked !== true
    let t
    let made = false
    if (args.newBoard !== undefined) {
      // A new board on request, beside whatever boards the session has.
      if (typeof args.board === 'string' && args.board.trim()) return 'Refused: give board (a board there is) or newBoard (a name for a new one), not both.'
      const name = cleanName(args.newBoard)
      if (!name) return 'Refused: newBoard is the name for a new board: a file name, without a folder.'
      if (!ctx.session) return 'Refused: a new board is made for a session, and this client has none.'
      if (problems.length && !Object.keys(request).length) return `Refused: nothing asked for the new board could be added, so no board was made. Problems: ${problems.join('; ')}.`
      // Numbered against the boards open in Koinographa too: a new draft
      // there has no file until its first change.
      const taken = (await appState()).boards.map((b) => pairOf(b.board).name)
      t = { board: await newSessionBoard({ session: ctx.session, name, taken }) }
      made = true
    } else {
      t = await target(args.board, ctx)
      if (t.error) return `Refused: ${t.error}`
      if (t.several) return listing(t.several)
      if (t.none) return `Refused: no Koinographa board is named and none is attached to ${whose(ctx)}, so nothing was changed. Name a board there is with "board" (its path or its name; board_read without a board lists them), or make a new one with "newBoard", a name that says what the board is for.`
    }
    // A board there is, is opened only when there is a change to make on it;
    // a board just made is opened whatever it holds.
    const has = Object.keys(request).length > 0
    let why = 'Koinographa was asked to open the board, and has not yet'
    let opening = null
    if (made || has) {
      const app = await appState()
      const open = await openEntry(app, t.board)
      const clash = open ? null : await clashOf(app, t.board)
      if (clash) why = `another board named ${pairOf(clash).name} is open in Koinographa (${clash}), and only one board of a name is open at a time; ask the person to close it, or to rename one of the two`
      else if (open) {
        why = 'Koinographa closed the board before the change reached it'
        // Behind another tab: brought to the front for the person's change.
        if (asked && !open.front) {
          await askToShow(t.board, { front: true })
          await waitOpen(t.board, true)
          opening = 'front'
        }
      } else {
        await askToShow(t.board, { front: asked })
        await waitOpen(t.board, asked)
        opening = asked ? 'front' : 'behind'
      }
    }
    const reported = problems.length ? ` Problems: ${problems.join('; ')}.` : ''
    const result = has ? await send(t.board, request, why) : 'Nothing to change.'
    // Where the board is, said after the change from the app's state then.
    let where = ''
    if (opening || (!asked && has)) {
      const app = await appState()
      const e = await openEntry(app, t.board)
      // In front of its own window, but not in the window in use: the person is not looking at it.
      const apart = Boolean(e && e.front && app.board && resolve(app.board) !== resolve(e.board))
      if (opening) {
        where = !e ? 'Koinographa was asked to open it, and has not yet.' : e.front ? 'Koinographa has it open, in front.' : 'Koinographa has it open, in a tab behind the one in use.'
        if (e && !asked && !e.front) where = `Koinographa ${opening === 'behind' ? 'opened' : 'has'} it in a tab behind the one in use; the board was not brought to the front, so tell the person that it is there.`
        else if (e && !asked && apart) where = `Koinographa ${opening === 'behind' ? 'opened' : 'has'} it in front of a window that is not the one in use; the board was not brought to the front, so tell the person that it is there.`
      } else if (e && !e.front) where = 'The board was not brought to the front: it is open in a tab behind the one in use, so tell the person that it is there.'
      else if (apart) where = 'The board was not brought to the front: it is in front in a window that is not the one in use, so tell the person that it is there.'
    }
    const madeLine = made ? `Made a new board for this session, ${pairOf(t.board).name}: a draft in Koinographa's folder (${t.board}) until the person saves it elsewhere.${where ? ` ${where}` : ''}\n` : where ? `${where}\n` : ''
    return `${header(t.board)}\n${madeLine}${result}${reported}`
  }

  async function answer(args, ctx) {
    const request = {}
    if (Array.isArray(args.answers) && args.answers.length) request.answers = args.answers
    if (args.reviewed === true) request.reviewed = true
    if (Array.isArray(args.notes) && args.notes.length) request.notes = args.notes
    if (Array.isArray(args.questions) && args.questions.length) request.questions = args.questions
    const t = await target(args.board, ctx)
    if (t.error) return `Refused: ${t.error}`
    if (t.none) return `Refused: no Koinographa board is named and none is attached to ${whose(ctx)}. Name the board to answer on with "board" (its path or its name).`
    if (t.several) return listing(t.several)
    if (!Object.keys(request).length) return `${header(t.board)}\nNothing to answer.`
    // Never opens a board: carried out by the app when the board is open
    // there, in front or not, and in its side-car otherwise.
    let r
    if (await openEntry(await appState(), t.board)) r = await sendFor(t.board, request, 'Koinographa closed the board')
    else {
      const o = await answerOnDisk(t.board, request)
      r = { text: describeOutcome(o), outcome: o }
    }
    return `${header(t.board)}\n${r.text}${await attachForAnswers(ctx, t.board, request, r.outcome)}`
  }

  // A Review wakes only the sessions a board is attached to, so a board on
  // which an agent asks the person a question is attached to its session
  // (ruled 2026-12-15), as a board it makes is; the reply says so when it was
  // not attached already. A client with no session cannot be woken, and is
  // told so.
  async function attachForAnswers(ctx, board, request, outcome) {
    if (!request.questions || (outcome && !(Number(outcome.asked) > 0))) return ''
    try {
      if (await attachedTo(ctx, board)) return ''
      if (!ctx.session) return `\nThis board is not attached to ${whose(ctx)}, so the person's Review will not wake it: read the board again later for the answers.`
      await attach({ board, session: ctx.session })
    } catch (err) {
      // The questions are asked; only the attachment failed.
      return `\nThe questions were asked, but the board could not be attached to this session (${err.message}), so the person's Review will not wake it: read the board again later for the answers, or ask the person to attach it (Board menu).`
    }
    return '\nThe board is now attached to this session, so that the Review that brings the person\'s answers wakes it.'
  }

  // Whether `board` is attached to the session of `ctx`.
  async function attachedTo(ctx, board) {
    if (!ctx.session) return false
    for (const b of await boardsOf(ctx)) if (b.board === resolve(board) || (await sameFile(b.board, board))) return true
    return false
  }

  const handlers = { board_read: read, board_change: change, board_answer: answer }
  return {
    list: () => TOOLS,
    // Answers the tool's text, or throws for an unknown tool.
    async call(name, args = {}) {
      const fn = handlers[name]
      if (!fn) throw new Error(`Unknown tool: ${name}`)
      const ctx = { session: null, cwd: null, ...((await context()) ?? {}) }
      return fn(args ?? {}, ctx)
    },
  }
}

