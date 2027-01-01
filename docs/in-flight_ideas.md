# In-flight ideas

New ideas under consideration for Koinographa: captured, not yet decided. Each entry is a question, not a plan.

## Edits from two machines, merged shape by shape

A board kept in a synced folder (one that a file-synchronisation program copies between machines) can be changed on two machines before either change reaches the other. Syncthing, for one, cannot combine two versions of one file: it keeps one as `Name.excalidraw` and renames the other to `Name.sync-conflict-<date>-<time>-<device>.excalidraw`, which Koinographa does not read, so the changes in it are missing from the board without the person being told.

The idea: Koinographa notices such a conflict copy and merges it into the board by element. Every shape has an id and an edit count; the merged board takes every shape from both versions and, where one shape was changed on both, the copy with the higher edit count; a deletion made on either carries over, since Excalidraw marks a deleted shape `isDeleted` and raises its edit count; the conflict copy is then removed and the person told. The same merge would replace the banner that offers "Reload from disk" or "Keep mine" when the board changes on disk while the person has unsaved edits, asking only where one shape was changed both ways in ways that cannot be combined. The side-car, `Name.board.json`, can have conflict copies too; whether its questions and notes are merged the same way, by id, is part of the question.

Origin: planned as a step in building the first release, and moved out of the first release on 2026-12-06. Until it is built, a board changed on disk is reloaded when nothing is unsaved, and otherwise the person chooses (see "A board changed on disk" in `decisions.md`). `mergeElements`, kept unused in the code since the board was first built, is the starting point.

## Two people on one board during a call

Two people on a video call, each with Koinographa, cannot work on one board together. One can share the window through the call, so that the other sees the board but has no copy of it; or both can open a board kept in a synced folder, which suits taking turns and not drawing at once (see "Edits from two machines, merged shape by shape").

The idea has two parts. First, a live session: one person hosts a board, the other joins it from their own Koinographa, and both draw on it at once, each seeing the other's changes and pointer. The host's Koinographa keeps the board's only files, and the guest's changes reach the board through it, as an agent's changes do now. Second, sending the board: the host can send the guest a copy, the drawing and its side-car together, so that the questions and notes go with it.

Settled 2026-12-22, should this be built: a board that has been sent is a separate board from then on. Each person may change their own, and neither affects the other. Ground: it is the simplest answer, and keeping two copies in step between calls would be a much larger feature.

What is known of the means, from documentation read on 2026-12-22 and not tried:

- **Drawing together:** Excalidraw's package supplies no connection, but exports what a host application needs to add one: `reconcileElements`, which combines two sets of shapes, and the properties that show other people's pointers. Since the guest's window holds a drawing of its own, shapes must be combined in memory even though only one copy is on disk.
- **SharePlay:** Apple's [Group Activities](https://developer.apple.com/documentation/groupactivities) framework carries an app's data over the FaceTime call itself, encrypted end to end, to people already on the call. It allows [256 kilobytes a message and 100 megabytes an attachment](https://developer.apple.com/documentation/groupactivities/synchronizing-data-during-a-shareplay-activity), so images would go as attachments. It works between Apple devices only, and Koinographa would need a native macOS component to use it.
- **A connection of Koinographa's own:** WebRTC, or a library such as [iroh](https://github.com/n0-computer/iroh), would work on macOS and Ubuntu and beside any call. Two computers on different networks cannot always reach each other directly, so a relay server is needed for the rest, and someone must run it or pay for it; iroh's documentation [advises against its free public relays](https://docs.iroh.computer/add-a-relay) in production.

To weigh before deciding: whether SharePlay may be used by an app distributed outside the App Store, as Koinographa is, since Apple's table of [macOS capabilities](https://developer.apple.com/help/account/reference/supported-capabilities-macos/) for such apps does not list Group Activities, whilst Apple's [guide to the capability](https://developer.apple.com/documentation/xcode/configuring-group-activities) says that it is available on macOS (a small signed app would settle it); whether a guest on Ubuntu matters, which SharePlay would rule out; how a guest is invited, and everyone else kept out; what the guest has left when the call ends or the connection drops; whether a guest can ask questions and send Review, and so set the host's agents to work; that the manual says Koinographa makes no network request of its own, which would no longer hold; and that the northstar speaks of one person and agents, so that a second person is a change of intent, to be made there first.

Origin: raised on 2026-12-22, in asking whether a board could be shared during a FaceTime call.

## An animated manual, as garnet-scoping has: How do I… and What's This

Koinographa's manual is one written document (`docs/manual.md`), shipped with the app and opened from Help > Koinographa Manual. garnet-scoping teaches differently: its manual is a set of short lessons that play, with spoken captions, on a demonstration session; **How do I…** in the Help menu searches every lesson's title and captions; and **What's This** turns the pointer into a help cursor, so that a click on any element shows a card saying what it is for and listing the lessons that teach it (garnet-scoping's requirements R18 and R21).

The idea: Koinographa gains the same kind of manual, lessons that play on a demonstration board, found by How do I… and by What's This on the board's own controls (the header, the tab bar, Review, the questions and notes, the Board menu).

To weigh before deciding: whether the lessons and their player are written again here or shared with garnet-scoping, which would bear on this app's independence from it; what a lesson plays on, a board needing an agent's side to show questions answered and shapes drawn; how the spoken captions are made and kept current, since each change to a control makes a caption stale; and what becomes of the written manual, which the documentation site publishes and the lessons could not replace there. garnet-scoping's lessons 20 to 24, on the board's agent-facing controls, were withdrawn when the board's tools passed to Koinographa, and are a starting point for the content.

Origin: raised on 2026-12-06, during the hand trial of the first release's build, in response to the written manual.

## One file for a board: the side-car's contents inside the drawing

A board is two files, `Name.excalidraw` and `Name.board.json`. The pair must be moved, renamed, synced and backed up together, and every tool that is not Koinographa sees two unrelated files: a file manager renames one and leaves the other, a sync tool can deliver one before the other, and [Scrinotia](https://github.com/ParkviewLab/scrinotia), a Markdown notes app, has to be taught that the two are one item. Much of the app's care (Rename and Move To taking both, a stray side-car asked about, "two files, or neither") exists only because there are two.

The idea: to think about replacing the side-car with an extension inside the drawing's own file, so that a board is one file. The Excalidraw format is JSON, and each element already carries `customData`, which Koinographa uses to mark a question's balloon, its arm and its answer; what the side-car holds (the questions and their answers, the agent's notes, Editing and Review) would go in the file as well, at its top level or on the elements they concern.

To weigh before deciding: whether Excalidraw and the other tools that open `.excalidraw` files keep a top-level key they do not know when they save, or drop it, in which case a board edited elsewhere would lose its questions and notes (elements' `customData` is kept by Excalidraw; a top-level key is not known to be); that the side-car changes without the drawing changing (a Review, an answer, a note), so one file means the drawing is rewritten for each, with what that does to the hash a save is checked against and to a sync tool's conflicts; that an agent's answer to a board that is not open is today written to the side-car alone, and would have to be written into the drawing; what becomes of the boards that exist as pairs; and the note in `decisions.md`, "What the side-car holds", on why the two were kept apart.

Origin: raised on 2026-12-06, during the hand trial of the first release's build.
