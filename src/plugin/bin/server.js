// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Starts the board tools' MCP server on stdio (bundled as the plugin's dist/server.mjs).
import { main } from '../server.js'

main().catch((err) => {
  process.stderr.write(`koinographa: the board tools' server stopped: ${err.message}\n`)
  process.exit(1)
})
