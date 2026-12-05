# Decisions

A record of decisions made for Koinographa, each with its date and its ground.

## No Windows installer

Decided 2026-12-05: Koinographa builds installers for macOS (`.dmg`) and Ubuntu (`.AppImage` and `.deb`) and none for Windows, because the lab's workstations run macOS and Ubuntu only, and a Windows build would need testing of its own on a Windows machine. The decision is due for another look when a Windows workstation joins the lab or the app is offered to people beyond it.

## The board's code comes from garnet-scoping at 44879d2

Decided 2026-12-04 by the build plan (its decision 1), carried out 2026-12-05: the board's code was copied from garnet-scoping's `develop` at commit `44879d2` and reshaped here, with garnet-scoping left unchanged. The files taken are `src/main/board.js`, `src/renderer/src/board.js`, `src/renderer/src/questions.js` and `tests/board.test.js`, unchanged in their first commit so that the reshaping shows as a diff, together with the board's parts of garnet-scoping's main process, preload, page, stylesheet, build configuration (the plugins for Excalidraw's fonts, full layout and image colours) and ESLint rule for empty catches. The Desk's signals (Discuss, Hold, Away, asides), the receipts, the session inheritance, and the agents' request and outcome files were left behind: the first four belong to garnet-scoping, and the agents' side is built in phase 3. `mergeElements` and the merge of outside edits by element were kept for phase 4. Ground: the board starts from code that works, and the two apps share no code.

## Derived files live in ~/.koinographa, not in the app's user-data folder

Decided 2026-12-05: what is derived from a board (its rendition `board.md`, a copy of each image under `files/`, and a picture `q-<id>.png` of each question's area) is kept in `~/.koinographa/boards/<name>-<hash>/`. The hash is of the drawing's full path, with its folder's links resolved. The folder is cleared and rebuilt each time the board opens, and removed when the board is moved. New boards are drafts in `~/.koinographa/drafts/` until first saved, and this machine's settings are in `~/.koinographa/settings.json`. `KOINOGRAPHA_HOME` points all of it elsewhere, which the tests use. Ground: the folder is found from a board's path alone, by any process, Electron or not (the board tools' MCP server of phase 3 among them), and is the same on macOS and Ubuntu; Electron's user-data folder differs between the two and is known only inside Electron. The derivation is in `src/main/files.js`, which imports nothing from Electron for that reason.

## What the side-car holds

Decided 2026-12-05: `Name.board.json` is a JSON object with `type` `koinographa-board` and `version` `1`, as Excalidraw's files name their own, and the board's state: `editing`, `review`, `reviewAt`, `questions` and `notes`. A question no longer records the path of its picture, as garnet-scoping's did, because a path in Koinographa's folder belongs to one machine; the picture's path is derived from the question's id. A note is pinned to a shape by the shape's id (`shape`). The pieces of a question's exchange in the drawing are tagged `customData.koinographa`; garnet-scoping's tag, `customData.garnet`, is still read, so that its boards can be carried over later. Ground: the side-car holds what a drawing cannot and nothing tied to one machine or session (the build plan's question 4), so a board synchronised between workstations is the same board on each.

## A board is saved as it changes

Decided 2026-12-05: as in garnet-scoping, every change to a board is written to its files 400 ms after the last change, and Save makes sure every change is written; a new board is a draft in Koinographa's folder, and Save puts it in a folder of the person's (Save As). Pending changes are written before the board is moved, replaced in the window, or closed, and before the app quits. Ground: an agent reads the board as the person changes it, as it does in garnet-scoping, and a board that saved only on command would show an agent a drawing the person had already changed. Accepted cost: there is no way to discard unsaved changes, and no unsaved state to warn about.

## Two files, or neither

Decided 2026-12-05: Rename and Move To take a board's two files together, and put the drawing back if its side-car cannot follow; a board is not moved onto another board. A side-car is read only beside its drawing, so a side-car with no drawing beside it (one left behind when the drawing was moved or removed outside the app) is never taken for a board and never reported as an error. Where a board is to be written beside such a side-car, the person is asked before it is replaced, and a board with no side-car of its own is given an empty one there, so that it never takes up another's questions. A side-car that cannot be read is left as it is: the person is told, and the board's state is kept in memory, unsaved, until the side-car is repaired or removed. Opening a board writes nothing beside it; the side-car is first written with the board's first change. Ground: the files are the board, the person's folder holds only what the person made, and nothing is lost silently (the northstar's first three axioms).

## The board's look, and answers labelled by role

Decided 2026-12-05: garnet-scoping's one look for the board (straight lines, Helvetica, cream ink on a midnight-blue ground) is kept, and applied when a drawing made elsewhere is shown; it is written into the drawing only when the person changes the board. garnet-scoping's one-time conversion of its own earlier boards, which also squared rounded corners, is not carried over, so rounded corners drawn elsewhere stay rounded. An agent's answer on the board reads "Agent: …" where garnet-scoping's read "Claude: …". Ground: opening a board must not rewrite it, and Koinographa is not tied to one agent (the northstar).
