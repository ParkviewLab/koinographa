// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The window's page: one board. Excalidraw finds its fonts beside the page,
// so the board loads them from the app and not from a network; the path is
// set before Excalidraw is loaded.
window.EXCALIDRAW_ASSET_PATH = new URL('./', location.href).href
import('./board.js').then(({ mountBoard }) => mountBoard(document.getElementById('board')))
