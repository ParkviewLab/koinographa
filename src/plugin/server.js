// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Koinographa's board tools as an MCP server over stdio, for Claude Code
// (carried by Koinographa's plugin) and any other MCP client. It needs no
// Electron: it finds a board's files and Koinographa's own folder from the
// board's path (src/main/files.js). KOINOGRAPHA_HOME points it at another
// folder than ~/.koinographa.

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { createTools } from './tools.js'
import { sessionContext } from './context.js'
import { ownerPid } from '../main/sessions.js'
import { VERSION } from '../main/version.js'

const INSTRUCTIONS =
  "Koinographa's board tools. A board is two files kept where the person chooses: a drawing, Name.excalidraw, and its side-car, Name.board.json. These tools act on those files only; tools of the same names from another server act on other boards. Name the board with \"board\" (its path, or the name of any board this machine knows); it may be left out when one board is attached to the session. A new board is made only with newBoard in board_change."

export function createServer({ context = null, waitMs } = {}) {
  if (!context) {
    const owner = ownerPid()
    context = () => sessionContext({ ppid: owner })
  }
  const tools = createTools({ context, waitMs })
  const server = new Server({ name: 'koinographa', version: VERSION }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS })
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

export async function main() {
  await createServer().connect(new StdioServerTransport())
}
