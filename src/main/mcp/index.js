// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The board tools' MCP server, in the app's main process, as PensaGrex's: the
// SDK's Streamable HTTP transport over Node's own http server, at one path,
// /mcp, on 127.0.0.1 and a fixed port, 35877, which does not move to another
// when it is taken (a conflict is reported, and the tools are then not
// served). Host and Origin are checked against a localhost allowlist, so that
// a web page cannot reach the port through DNS rebinding; there is no token.
// The tools are served only whilst the app runs.
//
// The session a tool call acts for is that of the Claude Code at the other end
// of the connection (peer.js): the session recorded last for that process
// (sessions.js), looked up at every call, since a /clear changes the session
// in the same process. Any other client has no session, and names boards by
// path or by name.
//
// The same server answers the plugin's hooks (hooks.js), at /hooks/boards and
// /hooks/rewake, under the same checks.
//
// This module imports nothing from Electron.

import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { ListToolsRequestSchema, CallToolRequestSchema, isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { createTools } from './tools.js'
import { createPeerCache } from './peer.js'
import { boardsText, rewake, removeStaleClaimFiles } from './hooks.js'
import { parseRecord } from '../incoming.js'
import { sessionOfProcess } from '../sessions.js'

export const HOST = '127.0.0.1'
export const PORT = 35877

export const INSTRUCTIONS =
  "Koinographa's board tools. A board is two files kept where the person chooses: a drawing, Name.excalidraw, and its side-car, Name.board.json. These tools act on those files only; tools of the same names from another server act on other boards. Name the board with \"board\" (its path, or the name of any board this machine knows); it may be left out when one board is attached to the session. A new board is made only with newBoard in board_change. The tools are served by the Koinographa app whilst it is open."

// An MCP server for one client's session, whose session context is given by
// `context`.
export function createServer({ context, version, waitMs } = {}) {
  const tools = createTools({ context, waitMs })
  const server = new Server({ name: 'koinographa', version }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: tools.list() }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    try {
      return { content: [{ type: 'text', text: await tools.call(req.params.name, req.params.arguments ?? {}) }] }
    } catch (err) {
      return { content: [{ type: 'text', text: `Refused: ${err.message}` }], isError: true }
    }
  })
  return server
}

// The Host and Origin a request may carry, for the port bound.
export function allowlist(port) {
  return { hosts: [`127.0.0.1:${port}`, `localhost:${port}`], origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`] }
}
// Whether a request's headers pass the checks: its Host is one of the
// allowlist's, and its Origin, when it has one, too.
export function allowed(headers, port) {
  const a = allowlist(port)
  if (!a.hosts.includes(headers.host ?? '')) return false
  if (headers.origin !== undefined && !a.origins.includes(headers.origin)) return false
  return true
}

// The session context of a peer process: `{ session, cwd }`, null when the
// process has no session recorded since `since`, when it started.
export async function contextOfPeer(pid, { sessionOf = sessionOfProcess, since = null } = {}) {
  const r = pid ? await sessionOf(pid, { since }) : null
  return r ? { session: r.id, cwd: r.cwd ?? null } : { session: null, cwd: null }
}

// A request's body, read whole. One over a megabyte is refused with 413 (the
// rest of it read and dropped), not by closing the connection, so that the
// watcher's curl ends with an error it does not retry.
export const MAX_BODY = 1024 * 1024
function readBody(req) {
  return new Promise((done, fail) => {
    let size = 0
    const parts = []
    const onData = (c) => {
      size += c.length
      if (size <= MAX_BODY) return void parts.push(c)
      req.off('data', onData)
      req.resume()
      fail(Object.assign(new Error('The request is larger than a megabyte.'), { status: 413 }))
    }
    req.on('data', onData)
    req.on('end', () => done(Buffer.concat(parts).toString('utf8')))
    req.on('error', fail)
  })
}

const text = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
  res.end(body)
}
const rpcError = (res, status, code, message) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message } }))
}

// The service: `{ start, stop, status }`; nothing is bound until start().
// `port` may be 0 (any free port, for the tests); `peerOf` and `sessionOf`
// are replaceable for the tests; `log` records each client's session.
export function createMcpService({ version = '0.0.0', port = PORT, peerOf = null, sessionOf = sessionOfProcess, log = () => {}, intervalMs = 1000 } = {}) {
  peerOf ??= createPeerCache({ log })
  let httpServer = null
  let boundPort = port
  let lastError = null
  const transports = new Map() // MCP session id → transport

  // A request of a session is handed to its transport; a session id that is
  // not known (the app restarted, or the session ended) is answered 404, the
  // client's sign to start a new session; a new session is made only for an
  // initialize request without one.
  async function handleMcp(req, res) {
    const sid = req.headers['mcp-session-id']
    if (sid !== undefined) {
      const entry = transports.get(sid)
      if (!entry) return rpcError(res, 404, -32001, 'Session not found: start a new session with an initialize request.')
      entry.state.socket = req.socket
      return entry.transport.handleRequest(req, res)
    }
    if (req.method !== 'POST') return rpcError(res, 400, -32000, 'No session: POST an initialize request first.')
    let message
    try {
      message = JSON.parse(await readBody(req))
    } catch (err) {
      if (err.status) throw err
      return rpcError(res, 400, -32700, 'The request is not JSON.')
    }
    if (!isInitializeRequest(message)) return rpcError(res, 400, -32000, 'No session: POST an initialize request first.')
    // The socket of the request in hand: the session context of a tool call
    // is that of the process at its other end. Every request of one MCP
    // session comes from one client, whichever of its connections it uses.
    const state = { socket: req.socket, peer: null }
    const context = async () => {
      const peer = (await peerOf(state.socket)) ?? state.peer
      state.peer = peer
      const ctx = await contextOfPeer(peer?.pid ?? null, { sessionOf, since: peer?.start ?? null })
      log(`tool call: peer ${peer?.pid ?? 'unknown'}, session ${ctx.session ?? 'none'}`)
      return ctx
    }
    const entry = { transport: null, state }
    entry.transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      enableDnsRebindingProtection: true,
      allowedHosts: allowlist(boundPort).hosts,
      allowedOrigins: allowlist(boundPort).origins,
      onsessioninitialized: (id) => transports.set(id, entry),
    })
    entry.transport.onclose = () => {
      if (entry.transport.sessionId) transports.delete(entry.transport.sessionId)
    }
    await createServer({ context, version }).connect(entry.transport)
    peerOf(req.socket).then((p) => log(`initialize: peer ${p?.pid ?? 'unknown'}`))
    await entry.transport.handleRequest(req, res, message)
  }

  async function handleBoards(req, res) {
    const record = parseRecord(await readBody(req))
    text(res, 200, `${await boardsText(record)}\n`)
  }

  // A long poll: answered when the watch ends, with the exit code on the
  // first line and the text after it. The watch ends, and its claim is
  // released, when the request's connection closes first.
  async function handleRewake(req, res) {
    const record = parseRecord(await readBody(req))
    const abort = new AbortController()
    res.on('close', () => {
      if (!res.writableEnded) abort.abort()
    })
    log(`watcher: session ${record.id ?? 'none'}, owner ${record.owner ?? 'unknown'}`)
    const { code, text: body } = await rewake(record, { signal: abort.signal, intervalMs })
    log(`watcher: session ${record.id ?? 'none'} answered ${code}${abort.signal.aborted ? ' (connection closed)' : ''}`)
    if (!abort.signal.aborted) text(res, 200, `${code}\n${body ?? ''}`)
  }

  function onRequest(req, res) {
    if (!allowed(req.headers, boundPort)) return text(res, 403, 'Forbidden.')
    let path
    try {
      path = new URL(req.url, `http://${HOST}`).pathname
    } catch {
      return text(res, 400, 'Bad request.')
    }
    const route = path === '/mcp' ? handleMcp : req.method === 'POST' && path === '/hooks/boards' ? handleBoards : req.method === 'POST' && path === '/hooks/rewake' ? handleRewake : null
    if (!route) return text(res, 404, 'Not found.')
    route(req, res).catch((err) => {
      if (!res.headersSent) text(res, err?.status ?? 500, err?.message ?? String(err))
      else res.end()
    })
  }

  // Answers a promise of the status once the port is bound or has failed.
  function start() {
    if (httpServer) return Promise.resolve(status())
    lastError = null
    removeStaleClaimFiles().catch(() => {})
    const srv = http.createServer(onRequest)
    httpServer = srv
    return new Promise((done) => {
      srv.once('listening', () => {
        boundPort = srv.address().port
        log(`listening on http://${HOST}:${boundPort}/mcp`)
        done(status())
      })
      srv.once('error', (e) => {
        lastError = e.code === 'EADDRINUSE' ? `port ${port} is in use by another program` : (e?.message ?? String(e))
        if (httpServer === srv) httpServer = null
        log(`not started: ${lastError}`)
        done(status())
      })
      srv.listen(port, HOST)
    })
  }

  async function stop() {
    for (const { transport } of transports.values()) await transport.close().catch(() => {})
    transports.clear()
    if (httpServer) {
      const srv = httpServer
      httpServer = null
      srv.closeAllConnections?.()
      await new Promise((done) => srv.close(() => done()))
    }
    return status()
  }

  function status() {
    const running = Boolean(httpServer?.listening)
    return { running, port: boundPort, url: `http://${HOST}:${boundPort}/mcp`, error: lastError, sessions: transports.size }
  }

  return { start, stop, status }
}
