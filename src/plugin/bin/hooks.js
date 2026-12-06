// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Runs one of the plugin's hooks (bundled as the plugin's dist/hooks.mjs).
import { main } from '../hooks.js'

main().then(
  (code) => process.exit(code),
  (err) => {
    process.stderr.write(`koinographa hooks: ${err.message}\n`)
    process.exit(1)
  },
)
