// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The tests that call Excalidraw's own `restoreElements` and
// `convertToExcalidrawElements` (tests/helpers/excalidraw.js) need the
// library's package and the colour table it imports (a JSON file) read by
// vite, not by node.
export default { test: { server: { deps: { inline: [/excalidraw/, /open-color/] } } } }
