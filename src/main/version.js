// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import pkg from '../../package.json'

// The version's one source of truth is package.json; nothing else types it.
export const VERSION = pkg.version
