# In-flight ideas

New ideas under consideration for Koinographa: captured, not yet decided. Each entry is a question, not a plan.

## Edits from two machines, merged shape by shape

A board kept in a synced folder (a vault that Syncthing copies between workstations) can be changed on two machines before either change reaches the other. Syncthing cannot combine two versions of one file: it keeps one as `Name.excalidraw` and renames the other to `Name.sync-conflict-<date>-<time>-<device>.excalidraw`, which Koinographa does not read, so the changes in it are missing from the board without the person being told.

The idea: Koinographa notices such a conflict copy and merges it into the board by element. Every shape has an id and an edit count; the merged board takes every shape from both versions, the later change where one shape was changed on both, and a deletion made on either; the conflict copy is then removed and the person told. The same merge would replace the banner that offers "Reload from disk" or "Keep mine" when the board changes on disk while the person has unsaved edits, asking only where one shape was changed both ways in ways that cannot be combined.

Origin: phase 4 ("edits from two machines", requirement 5) of the build plan, moved out of the first release on 2026-12-06. Until it is built, a board changed on disk is reloaded when nothing is unsaved, and otherwise the person chooses (see "A board changed on disk" in `decisions.md`). `mergeElements`, kept unused in the code since phase 2, is the starting point.
