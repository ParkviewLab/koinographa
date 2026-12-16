// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// When the editor's report of the scene is taken as the scene saved. A scene
// just read (a board opened, or reloaded from disk) is what is on disk, and
// the editor's first report of it, before anything is changed, is taken as
// saved, so that the editor's own normalising of the elements is not written
// as an edit. A change the app makes before that first report (an agent's
// change, or an answer placed, carried out as soon as the page is ready) ends
// this: the report then holds a change not yet written, and is not taken as
// saved, so that the change is written. Loads without the editor.

export const saveTrack = () => ({ fresh: false })
// A scene read from disk is given to the editor.
export const readIn = (t) => ({ ...t, fresh: true })
// The app changed the scene.
export const appChanged = (t) => ({ ...t, fresh: false })
// The editor reports the scene at `version`, the app's last change being at
// `knownVersion`: { track, saved }, `saved` saying whether the report is the
// scene as saved.
export const reported = (t, { version, knownVersion }) => ({ track: { ...t, fresh: false }, saved: t.fresh && version === knownVersion })
