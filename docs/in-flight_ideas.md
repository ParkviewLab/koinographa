# In-flight ideas

New ideas under consideration for Koinographa: captured, not yet decided. Each entry is a question, not a plan.

## Edits from two machines, merged shape by shape

A board kept in a synced folder (a vault that Syncthing copies between workstations) can be changed on two machines before either change reaches the other. Syncthing cannot combine two versions of one file: it keeps one as `Name.excalidraw` and renames the other to `Name.sync-conflict-<date>-<time>-<device>.excalidraw`, which Koinographa does not read, so the changes in it are missing from the board without the person being told.

The idea: Koinographa notices such a conflict copy and merges it into the board by element. Every shape has an id and an edit count; the merged board takes every shape from both versions and, where one shape was changed on both, the copy with the higher edit count; a deletion made on either carries over, since Excalidraw marks a deleted shape `isDeleted` and raises its edit count; the conflict copy is then removed and the person told. The same merge would replace the banner that offers "Reload from disk" or "Keep mine" when the board changes on disk while the person has unsaved edits, asking only where one shape was changed both ways in ways that cannot be combined. The side-car, `Name.board.json`, can have conflict copies too; whether its questions and notes are merged the same way, by id, is part of the question.

Origin: phase 4 ("edits from two machines") of the build plan, which `decisions.md` and the code's comments still name, moved out of the first release on 2026-12-06. Until it is built, a board changed on disk is reloaded when nothing is unsaved, and otherwise the person chooses (see "A board changed on disk" in `decisions.md`). `mergeElements`, kept unused in the code since phase 2, is the starting point.

## An animated manual, as garnet-scoping has: How do I… and What's This

Koinographa's manual is one written document (`docs/manual.md`), shipped with the app and opened from Help > Koinographa Manual. garnet-scoping teaches differently: its manual is a set of short lessons that play, with spoken captions, on a demonstration session; **How do I…** in the Help menu searches every lesson's title and captions; and **What's This** turns the pointer into a help cursor, so that a click on any element shows a card saying what it is for and listing the lessons that teach it (garnet-scoping's requirements R18 and R21).

The idea: Koinographa gains the same kind of manual, lessons that play on a demonstration board, found by How do I… and by What's This on the board's own controls (the header, the tab bar, Review, the questions and notes, the Board menu).

To weigh before deciding: whether the lessons and their player are written again here or shared with garnet-scoping, which would bear on this app's independence from it; what a lesson plays on, a board needing an agent's side to show questions answered and shapes drawn; how the spoken captions are made and kept current, since each change to a control makes a caption stale; and what becomes of the written manual, which the documentation site publishes and the lessons could not replace there. garnet-scoping's lessons 20 to 24, on the board's agent-facing controls, were withdrawn when the board's tools passed to Koinographa, and are a starting point for the content.

Origin: raised by the owner on 2026-12-06, during the hand trial of the first release's build, after seeing the written manual.
