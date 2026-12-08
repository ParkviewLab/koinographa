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
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { createTools } from './tools.js'
import { createPeerCache } from './peer.js'
import { boardsText, rewake } from './hooks.js'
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
// process has no session recorded.
export async function contextOfPeer(pid, { sessionOf = sessionOfProcess } = {}) {
  const r = pid ? await sessionOf(pid) : null
  return r ? { session: r.id, cwd: r.cwd ?? null } : { session: null, cwd: null }
}

const MAX_BODY = 1024 * 1024
function readBody(req) {
  return new Promise((done, fail) => {
    let size = 0
    const parts = []
    req.on('data', (c) => {
      size += c.length
      if (size > MAX_BODY) {
        fail(new Error('too large'))
        req.destroy()
      } else parts.push(c)
    })
    req.on('end', () => done(Buffer.concat(parts).toString('utf8')))
    req.on('error', fail)
  })
}

const text = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
  res.end(body)
}

// The service: `{ start, stop, status }`; nothing is bound until start().
// `port` may be 0 (any free port, for the tests); `peerOf` and `sessionOf`
// are replaceable for the tests; `log` records each client's session.
export function createMcpService({ version = '0.0.0', port = PORT, peerOf = createPeerCache(), sessionOf = sessionOfProcess, log = () => {}, intervalMs = 1000 } = {}) {
  let httpServer = null
  let boundPort = port
  let lastError = null
  const transports = new Map() // MCP session id → transport

  async function handleMcp(req, res) {
    const sid = req.headers['mcp-session-id']
    let entry = sid ? transports.get(sid) : null
    if (!entry) {
      if (req.method !== 'POST') return text(res, 400, 'No session: POST an initialize request first.')
      // The socket of the request in hand: the session context of a tool call
      // is that of the process at its other end. Every request of one MCP
      // session comes from one client, whichever of its connections it uses.
      const state = { socket: req.socket, pid: null }
      const context = async () => {
        const pid = (await peerOf(state.socket)) ?? state.pid
        state.pid = pid
        const ctx = await contextOfPeer(pid, { sessionOf })
        log(`tool call: peer ${pid ?? 'unknown'}, session ${ctx.session ?? 'none'}`)
        return ctx
      }
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableDnsRebindingProtection: true,
        allowedHosts: allowlist(boundPort).hosts,
        allowedOrigins: allowlist(boundPort).origins,
        onsessioninitialized: (id) => transports.set(id, entry),
      })
      entry = { transport, state }
      transport.onclose = () => {
        if (transport.sessionId) transports.delete(transport.sessionId)
      }
      await createServer({ context, version }).connect(transport)
      peerOf(req.socket).then((pid) => log(`initialize: peer ${pid ?? 'unknown'}`))
    } else entry.state.socket = req.socket
    await entry.transport.handleRequest(req, res)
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
      if (!res.headersSent) text(res, 500, err?.message ?? String(err))
      else res.end()
    })
  }

  // Answers a promise of the status once the port is bound or has failed.
  function start() {
    if (httpServer) return Promise.resolve(status())
    lastError = null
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
    return { running, port: boundPort, url: `http://${HOST}:${boundPort}/mcp`, error: lastError }
  }

  return { start, stop, status }
}
