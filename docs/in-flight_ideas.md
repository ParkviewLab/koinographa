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

## One file for a board: the side-car's contents inside the drawing

A board is two files, `Name.excalidraw` and `Name.board.json`. The pair must be moved, renamed, synced and backed up together, and every tool that is not Koinographa sees two unrelated files: a file manager renames one and leaves the other, a sync tool can deliver one before the other, and Scrinotia has to be taught that the two are one item. Much of the app's care (Rename and Move To taking both, a stray side-car asked about, "two files, or neither") exists only because there are two.

The idea: to think about replacing the side-car with an extension inside the drawing's own file, so that a board is one file. The Excalidraw format is JSON, and each element already carries `customData`, which Koinographa uses to mark a question's balloon, its arm and its answer; what the side-car holds (the questions and their answers, the agent's notes, Editing and Review) would go in the file as well, at its top level or on the elements they concern.

To weigh before deciding: whether Excalidraw and the other tools that open `.excalidraw` files keep a top-level key they do not know when they save, or drop it, in which case a board edited elsewhere would lose its questions and notes (elements' `customData` is kept by Excalidraw; a top-level key is not known to be); that the side-car changes without the drawing changing (a Review, an answer, a note), so one file means the drawing is rewritten for each, with what that does to the hash a save is checked against and to a sync tool's conflicts; that an agent's answer to a board that is not open is today written to the side-car alone, and would have to be written into the drawing; what becomes of the boards that exist as pairs; and the note in `decisions.md`, "What the side-car holds", on why the two were kept apart.

Origin: raised by the owner on 2026-12-06, during the hand trial of the first release's build.


## A board opens where it was left: its zoom and scroll kept

Each time a board opens, Koinographa zooms and scrolls it to fit the whole drawing (`scrollToContent` in `src/renderer/src/board.js`); where the person had panned and zoomed to is not kept, and the saved drawing holds only its background colour.

The idea: each board's zoom and scroll are written to its side-car, `Name.board.json`, as the person pans and zooms, and restored when the board next opens; a board with no view saved opens fitted to its drawing, as now. The view stays out of the `.excalidraw` file, so other programs that open the drawing are not affected.

To weigh before deciding: how often the view is written (each pan and zoom would otherwise be a write, and a sync tool's change); whether a view saved on one machine suits another with a different window size; and whether a board torn out into its own window keeps one view or one per window.

Origin: raised by the owner on 2026-12-06, during the second hand trial, on reopening Trial in the installed app; to take up after the trial.


## A sound when an agent changes an open board

At present the only sign of an agent's change is the notice in the board's window ("The agent added 1."), which one sees only when looking at that board.

The idea: Koinographa plays a short sound of its own whenever an agent makes a visible change to an open board, the board in a background tab included. One sound for each agent change (a `board_change` call or an answer), however many shapes it touches; changes that come within about 1.5 s of one another play one sound. A switch in Settings turns it off. The person's own changes play nothing.

The sound is chosen: a kalimba turn of four notes, C5, E5, G5, E5 (523, 659, 784 and 659 Hz), 75 ms apart, each a triangle wave with a sine at 2.01 times its pitch, rising in 3 ms and dying away over 0.35 s. It is synthesised with the Web Audio API when played, so the app ships no sound file and takes on no licence; the system beep is not used, as macOS also gives it for errors.

To weigh before deciding: whether it also plays when the board is in front and its window has the focus, where the notice is already seen.

Origin: raised by the owner on 2026-12-06, during the second hand trial ("it should make a sound whenever an agents makes a visual change to an open board"). The owner rejected a beep, a pluck and a tick as not identifiable as Koinographa, narrowed eleven synthesised candidates to two, and chose the kalimba turn ("G"); to take up after the trial.
