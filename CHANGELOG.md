# Changelog

All notable changes to this project are recorded here.

## [Unreleased]

## [v0.6.1] - 2027-01-01

### Highlights

The app itself is unchanged from 0.6.0. This is the first release made by Koinographa's new release process: a release is now a pull request into `main`, and after its merge GitHub makes the tag, builds the installers, signs the macOS one, and publishes them together with the documentation site. The in-flight ideas gain one entry, on two people sharing a board during a call.

### Docs

- README status for 0.6.0 (#50)
- In-flight idea, two people on one board during a call (#51)

### Maintenance

- Release by pull request into main (#52)

### Direct commits

- docs: README names version 0.6.1 (09c98b2)

## [v0.6.0] - 2026-12-15

### Highlights

Agents can now ask the person questions on a board: `board_answer` accepts a `questions` list, each drawn as a balloon in the agent's colours at a point, on a shape, or following an earlier question, and the person replies by right-clicking and choosing Answer, which attaches a note in their own colours that stays a draft until the next Review sends it. A Questions button counts the agent's questions still unanswered, `board_read` lists them under "## Your questions" and marks newly arrived answers, and follow-ups and chain removal work in both directions. A new `relabel` call rewords free text while keeping its id and position, and the plug-in's rules now direct agents to ask on the board rather than in plain text; boards written by this version are left unchanged by readers from 0.4.0 through 0.5.1, which do not recognise the new statuses.

### Features

- Questions both ways: an agent asks the person on the board (#48)

## [v0.5.1] - 2026-12-13

### Highlights

`koinographa --agent-setup` now works on Linux machines with no display, such as over SSH, where it previously aborted with "Missing X server or $DISPLAY" and printed no JSON. On Linux the switch re-runs the app with `--ozone-platform=headless` and exits with that run's code; macOS and Windows are unaffected, as are command lines that already name an ozone platform.

### Bug fixes

- Run --agent-setup headless on Linux, so that it needs no display (#46)

## [v0.5.0] - 2026-12-12

### Highlights

This release adds an `--agent-setup` command-line switch that installs or updates Koinographa's Claude Code plugin without opening a window, running the same code as the Install or Update button in Help > Agent Set-up. It prints a single line of JSON describing the plugin state and the commands it ran, exits 0 when the plugin is current afterwards and 1 when it is not, and leaves an already-open app untouched, so a workstation's set-up and update programs can call it directly. The manual, README, and `docs/decisions.md` have been updated to cover the switch.

### Features

- --agent-setup installs or updates the plugin without a window (#44)

### Docs

- README status for 0.4.0 (#43)

## [v0.4.0] - 2026-12-12

### Highlights

A new Help, Agent Set-up… window installs and updates Koinographa's bundled Claude Code plugin: it reports whether Claude Code was found and where, which configuration folder was read, and whether the plugin is missing, turned off, at another version or registered from another folder, with an Install or Update button that runs Claude Code's own commands and shows their output. The commands are also listed for running by hand, and nothing but Claude Code writes in its configuration folder; earlier installations made from the app's resources are moved to a copy kept under the app's user data folder, and a plugin that was turned off stays turned off. A run from source now keeps its own user data folder, so it cannot overwrite the installed app's copy. The README's status section was updated for the previous release.

### Features

- Help, Agent Set-up… installs and updates the Claude Code plugin (#41)

### Docs

- README status for 0.3.0 (#40)

## [v0.3.0] - 2026-12-10

### Highlights

Koinographa now reopens as it was left on each machine: each board's zoom and centre point are kept per-machine in `~/.koinographa/views.json` rather than in the board's files, and every window is restored with its tabs in order, its front tab, its bounds and whether it was maximised or in full screen. Boards with no saved view, or whose saved view would show none of the drawing, open centred on the drawing instead, and stay centred as the canvas changes size until the first pan or zoom. A view follows its board through Rename, Move To and a draft's first save; views of deleted drawings are pruned at start, a window placed on a screen no longer attached opens on the primary one, and under Wayland no window position is recorded or applied.

### Features

- Reopen boards and windows as they were left (#37)

### Bug fixes

- Centre a board opened with no view again when its window changes size (#38)

## [v0.2.1] - 2026-12-09

### Highlights

Pressing Escape during a tab drag under Wayland now leaves the tab where it was instead of tearing it out into a new window; the fix watches for Escape on tab bars and board pages while a drag is open or in the wait that follows, and the wait after a drag ends rises from 150 to 250 ms, so a tab dropped on the desktop opens its window about a quarter of a second after release. Escape held past that wait still tears the tab out, and macOS and X11 are unchanged. The README states the current version and what was tried by hand on Ubuntu, and `docs/tabs-under-wayland.md` records the fault, its cause in Chromium, the trial and how to repeat it.

### Bug fixes

- Escape during a tab drag under Wayland keeps the tab where it was (#34)

### Docs

- State version 0.2.1 and what was tried by hand on Ubuntu (#35)

## [v0.2.0] - 2026-12-08

### Highlights

Tabs can now be dragged out of a window under Wayland, where the previous release kept everything in one window: the drag uses the system's drag and drop, so dropping on another window's tab bar or board moves the tab there, and a drop taken by no surface tears the tab out into a new window. On Linux the package now installs the icon at the sizes the hicolor theme lists (16 through 512 px) and gives windows an app_id matching the desktop entry, so the Dock and app switcher show the app's own icon rather than a generic one; both changes are still to be tried by hand on Ubuntu. The README now links the documentation site and the download page, notes that the macOS `.dmg` is for Apple silicon, and states the current version.

### Features

- Let a tab leave its window under Wayland (#31)

### Bug fixes

- Install the icon in the sizes the Linux icon theme lists, and name the window (#30)

### Docs

- Link the documentation site and the download page from the README (#29)
- State version 0.2.0 in the README (#32)

## [v0.1.0] - 2026-12-08

### Highlights

First release of Koinographa, a desktop app (macOS `.dmg`, Ubuntu `.AppImage` and `.deb`) in which a board is a pair of files — a standard Excalidraw drawing with a side-car holding questions, answers and notes — opened in tabs that can be torn out into windows, with reload-or-ask handling for boards changed on disk. Claude Code sessions attach to boards through a bundled plugin and read, change and answer them with board tools served by the running app, drawing coloured shapes and leaving answers that sit in free space and point back to their questions, with an optional sound when an agent changes an open board. The release also ships a manual and licence notices in-app, an icon, and a documentation site with a download page.

### Features

- Scaffold the Koinographa Electron app (#1)
- Boards as files, a one-window app with reload-or-ask for outside edits (#3)
- Agents read and change boards through board tools and a Claude Code plugin (#5)
- Open boards in tabs that tear out into windows and go back (#6)
- Wire the first release (installers, signing, licence notices, plugin) (#7)
- Add the manual, the documentation site and a download page (#8)
- Sessions on a board, colours, answers in free space, see-through exchanges (#12)
- Answers point to their questions, in their own colours and faces (#13)
- The app's icon (#14)
- Serve the board tools over Streamable HTTP from the app, with bash hooks (#23)
- Play a sound when an agent changes an open board (#26)

### Bug fixes

- Keep an answered question and its answer when a board is opened again (#10)
- Nine findings of the hand trial (#11)
- An answer's pointer ends at its question's edge (#16)
- Findings of the second hand trial: removal from a question, undone with Cmd-Z; unknown keys named (#17)
- The fonts' licence texts shipped, Liberation Sans left out, and the icon on the download page (#19)
- An answer's note that grows on reading moves clear of what it covers (#20)
- Measure and place a label again when it is relabelled (#24)

### Docs

- Add the northstar (#2)
- Record merging edits from two machines as an in-flight idea (#4)
- Idea: an animated manual, as garnet-scoping has (#9)
- Two ideas: a board opens where it was left, and a sound for an agent's change (#15)
- Reword the current files for a public repository (#18)
- Point the README's plugin section to the manual's install (#21)
- Describe the icon in the all-rights-reserved licence text (#22)
- State the first release in the README, correct two stale decisions and reword private detail (#27)

### Tests

- Check a curved arrow's relabel on a deep curve (#25)

### Direct commits

- Initial commit (de997dc)
