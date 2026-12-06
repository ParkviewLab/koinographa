<!--
SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
SPDX-License-Identifier: CC-BY-4.0
-->

# Koinographa manual

Koinographa is an application for boards: drawings on which one and AI agents work together. One draws shapes, text and images on a board, asks questions of any part of it, and asks an agent to read it; the agent answers on the board, and can draw on it. This manual follows the order in which one meets the application: boards and where they are kept, tabs and windows, saving, working with agents, and where Koinographa keeps its own files. It runs on macOS and on Ubuntu.

## What a board is

A board is two files, side by side in a folder of one's choosing:

- `Name.excalidraw`, the drawing. It is a standard Excalidraw file, so any tool that opens Excalidraw files opens it, with or without Koinographa.
- `Name.board.json`, the side-car. It holds what a drawing cannot: the questions asked on the board and their answers, the notes an agent has pinned to shapes, and whether one is still editing or has asked for a review. It holds nothing that belongs to one computer or one session.

The board's name is the drawing's file name without `.excalidraw`. A drawing with no side-car opens as a board with an empty one, and the side-car is written beside the drawing with the board's first change. A side-car with no drawing beside it is not a board and is ignored. Koinographa writes nothing else beside a board, except a hidden temporary file that exists for the instant of each write.

A new board is a draft. It lives in Koinographa's own folder (`~/.koinographa/drafts/`) under a name such as "Untitled" or "Untitled 2", and is first written there with its first change. The board's header shows "Not saved to a folder yet" until one chooses a folder with File > Save. A draft is not lost when the application is closed: it is listed under Drafts in File > Open Recent.

## Opening, saving and keeping boards

Everything in this section is in the File menu.

- **New Board** (Cmd/Ctrl-N) makes a draft, in a new tab of the window in use.
- **Open…** (Cmd/Ctrl-O) asks for a drawing (`.excalidraw`) and opens it with its side-car.
- **Open Recent** lists the twelve boards opened most recently, and below them the drafts. A board that is open already is brought to the front, not opened a second time.
- **Save** (Cmd/Ctrl-S) puts a draft in a folder; the dialog is titled Save Board. For a board already in a folder, Save writes any change that has not yet been written; ordinarily there is none, because a board is saved as it changes.
- **Save As…** (Shift-Cmd/Ctrl-S) writes the board, drawing and side-car, under a name or in a folder one chooses, and the open board becomes that one. If a board of that name is already there, one is asked whether to replace it.
- **Rename…** types a new name in place, in the board's header; Return accepts it and Escape leaves the name as it was. Both files take the new name together.
- **Move To…** asks for a folder and moves both files there, keeping the name. If the folder is on another disk, each file is copied and the original removed. Rename and Move To take both files or neither; if the side-car cannot follow the drawing, the drawing is put back.
- **Show in Finder** (on Ubuntu, Show in the File Manager) reveals the board's drawing. It is unavailable for a draft.

Where a board is to be written beside a side-car that has no drawing (one left behind by another board), one is asked before it is replaced. A side-car that cannot be read is never written over: Koinographa says so, and keeps the board's questions and notes in memory, unsaved, until the file is repaired or removed.

A board's changes are saved as they are made; there is no step to remember. To see where a board is kept, hold the pointer over its name in the header, which shows the path of the drawing.

## Drawing, asking and reviewing

The board is Excalidraw's editor, with its full set of tools; its documentation describes drawing. Images that one pastes or drops onto the board are kept inside the drawing file, as Excalidraw keeps them, and so travel with it. The header above the drawing carries the signals and the board's name and place.

**Questions.** A right-click on a shape, or on empty space, offers Add question. A question is typed in a balloon over the board and sent with Return (Escape abandons it). The balloon has an arm that points at what it concerns, and the arm's tip can be moved. A question waits, as a draft, until one presses Review. When an agent answers, the answer is placed on the board beside the question, joined to it, and reads "Agent: …"; a right-click on an answer offers Add question again, which asks a follow-up, so that an exchange grows as a chain. Remove this exchange, in the same menu, takes away a question with its answer and follow-ups. More… opens Excalidraw's own context menu.

**Editing.** The Editing box in the header records, in the side-car, that one is still changing the board; an agent that reads the board is told so. Any change one makes to the drawing, and any question one adds, checks it; one unchecks it by hand when one has finished.

**Review.** The Review button asks the agent to read the board now, and sends the questions added since the last review. Pressing it unchecks Editing. The button stays pressed until the agent has read the board and replied; pressing it again withdraws the request. A Review reaches an agent only if the board is attached to that agent's session (see below).

**Notes from the agent.** An agent may pin a one-line note to a shape, stating something it assumed instead of stopping to ask. Notes are listed under the Notes button, which appears when there are any and shows how many are open. A note offers Confirm, Correct… (type the correction, then Return) and Dismiss; the answer reaches the agent as a signal. Clicking a note shows and selects the shape it is pinned to.

**Fit** (or Shift-1) zooms to show the whole drawing. The View menu has Actual Size, Zoom In and Zoom Out, Toggle Full Screen, and Toggle Developer Tools.

## Tabs and windows

Each open board has a tab. A window shows one board at a time, the one whose tab is in front, and its title is that board's name. Each tab has a close button; File > Close Tab (Cmd/Ctrl-W) closes the tab in front, and Close Window (Shift-Cmd/Ctrl-W) closes the window with all its tabs. Closing the tab in front brings the tab after it to the front, or else the one before it.

A tab can be dragged. Along its own tab bar, it changes place. Onto another window's tab bar, it joins that window at the place where it is let go. Away from every window of the application, it becomes a window of its own. Over another window's drawing, it joins that window at the end. A board's page moves with its tab and is not reloaded, so nothing in progress is disturbed.

Under Wayland on Ubuntu an application is not told where the pointer is or where its windows are, so a tab cannot leave its window: dragging reorders the tabs along the bar, and does nothing when the tab is let go off it. Koinographa keeps to one window there. Where the pointer's position is known (macOS, and Ubuntu's X11 session), the full drag is available.

When Koinographa starts, it opens again the boards that were open when it was last quit, in one window, with the one that was in front in front again; with none, it begins a new draft. On macOS, closing a window closes its boards, and a board closed is not reopened at the next start; on Ubuntu, closing the last window quits the application.

**One board of a name is open at a time.** Boards in different folders may bear the same name, but only one of them is open at once, because agents name boards by name. Opening a second says so: "A board named X is already open", with the path of the open one and the path of the one being opened, and offers Rename… or Cancel. Rename… asks for a new name for the board being opened, keeps it in its own folder, and opens it under that name. Save As and Rename on an open board refuse the name of another open board. Move To keeps the name and needs no such check.

## When a board changes on disk

A board is two ordinary files, and something else can change them: another program, a synchronising service, or another computer when the folder is shared between two. Koinographa watches an open board's files.

- If the drawing changes on disk and one has no unsaved changes, the window takes up the new drawing at once and says "The board was changed on disk, and has been reloaded."
- If it changes while one has changes not yet saved, nothing is written, and a notice appears above the board: the drawing was changed on disk while one had changes not yet saved, and both are kept as they are until one chooses. Reload from disk shows the drawing as it is on disk and discards one's unsaved changes; Keep mine writes one's drawing over the copy on disk.
- The side-car is treated in the same way, with a notice of its own about its questions, notes and Review.

Changes held back in this way are never let go unasked. Before the tab or the window is closed, the application is quit, or the board is saved elsewhere, renamed or moved, one is asked: Keep Mine writes one's changes over the copies on disk (never over a file that cannot be read), Discard takes the copies on disk, and Cancel does nothing. If a change cannot be written, one is told, and the board stays open with one's changes. When a window or the application is closed with several boards holding changes, the boards are settled one at a time, bringing each in turn to the front.

Koinographa does not merge two versions of a board: one of them stands, as one chooses in the notice. Keep a board in a folder that only one computer writes to at a time, or let a synchronising service finish before opening the board on another computer.

## Working with agents

An agent reads and changes a board through three tools served by Koinographa's own MCP server: `board_read`, `board_change` and `board_answer`. For Claude Code, Koinographa provides a plugin that carries those tools, a watcher that wakes a session when one asks for a Review, and a short set of rules that tells each session how boards work. Other MCP clients can use the server without the plugin (see the README).

### Installing the plugin

The application carries the plugin as a local marketplace in its resources folder, in a folder named `plugin`: on macOS `/Applications/Koinographa.app/Contents/Resources/plugin`, and on Ubuntu, for the `.deb` package, `/opt/Koinographa/resources/plugin`. An AppImage has no fixed folder: `./Koinographa-*.AppImage --appimage-extract` unpacks one beside it, and its `squashfs-root/resources/plugin` is the marketplace. From a terminal, add the marketplace and install the plugin:

```
claude plugin marketplace add /Applications/Koinographa.app/Contents/Resources/plugin
claude plugin install koinographa@koinographa-dev
```

Without a scope option the plugin is installed for oneself, in every project. Adding `--scope local` to the second command limits it to the repository in which the command is run. The installation changes Claude Code's own settings only; nothing is written into `~/.claude/CLAUDE.md`. Sessions started after the installation have the tools; a session already running does not.

### Attaching a board to a session

A board's questions, answers and Review go to the sessions to which the board is attached. Attachment is kept in the settings of the computer, not in the board, so that the board's files carry nothing that belongs to one computer.

- **Board > Attach to Session** lists the Claude Code sessions running on the computer, each as its folder, its start time and the beginning of its id. Choosing one attaches the board in front to it; a checked entry is attached, and choosing it again detaches the board.
- **Board > Detach** lists the sessions the board is attached to and detaches it from the one chosen.
- **Board > New Board for Session** makes a new draft ("Untitled", or "Untitled 2" and on, numbered against every board the computer knows) and attaches it to the session chosen.
- A board an agent makes with the board tools is attached to that agent's session.

A session may have several boards, and a board several sessions. A session's watcher watches the boards attached to it and no others, and wakes the session at the end of a turn, or when it is resumed, if one has asked for a Review or has answered one of its notes.

### Folders where boards are kept

**Board > Folders Where Boards Are Kept** lists the folders in which Koinographa looks for boards when an agent names one. Add Folder… adds a folder, and Remove Folder takes one off the list; no file is touched. The boards in the listed folders are searched to four levels down. Boards one opens, and the boards beside them, are known without being listed.

### How an agent finds a board

An agent names a board by its name (the file name without `.excalidraw`, in any case) or by the path of its drawing. The boards a computer knows are those attached to any session, those opened recently, those in the folders above, the boards beside recently opened ones, and the drafts. A name means the board of that name that is open in Koinographa; if none is open, the one known board of that name. If several known boards bear a name and none is open, the agent is told the paths and asks one which. With no board named, a tool acts on the one board attached to the session.

To an agent, a board is a "Koinographa board", in full, because other applications have boards too. One may say "koino board" to an agent; it means the same, and nothing else. The agent's rules say so, so that one may write, in a conversation, "put that on the koino board".

### What an agent does to an open board

A change to an open board is made at once, whether or not its tab is in front. What becomes of the board's tab depends on who asked for the change.

- A change that one asked for opens the board, if it is not open, in a new tab in front, or brings its tab to the front. With no window open (macOS), a new window is made.
- A change that the agent chose to make, without being asked, is marked "unasked": it brings nothing to the front, and opens a board that is not open in a tab behind the one in use.
- A change waits, and the agent's reply says why, only in three cases: Koinographa is not running (a change one asked for then opens its board, in front, at the next start; an unasked one waits until the board is next opened); another board of the same name is open; or the board's drawing is held while one decides between one's changes and the copy on disk.
- Reading a board and answering on one never open or bring forward anything. An answer is written to the board's side-car at once if the application is not running.

Questions arrive with a Review. The agent answers each with a note joined to the question, which reads "Agent: …" on the board; a longer answer is given in the conversation, and the note says so. An exchange that one and the agent have settled may be removed by the agent, which says which and why. A person who asks an agent to put an image on a board gets it placed near the shapes it concerns, where it can be pointed at and asked about.

## Open Source Licenses and this manual

**Help > Open Source Licenses…** opens a window listing the software Koinographa includes, with its version and licence, and links to the full licence texts, to the Chromium and Node.js notices, and to the source code. **Help > Koinographa Manual** opens this manual in a window of its own; the manual is the copy that came with the installed version. **Help > Source Code on GitHub** opens the repository in the browser. On Ubuntu the Help menu also has About Koinographa; on macOS that entry is in the Koinographa menu.

Koinographa makes no network request of its own: it checks for no update, and a link in the licences window or in this manual opens in the system's browser.

## Where things are kept

Boards are kept where one puts them. Koinographa keeps its own files in `~/.koinographa/`, or in the folder named by the environment variable `KOINOGRAPHA_HOME`:

- `boards/` holds what is derived from each board (the text version an agent reads, a copy of each image, a picture of the area each question points at), rebuilt whenever the board opens. Deleting it loses nothing.
- `drafts/` holds new boards until they are first saved to a folder.
- `settings.json` holds this computer's list of recent boards, the attachments of boards to sessions, the folders where boards are kept, and the boards that are open, so that they open again at the next start.
- `sessions/` holds the Claude Code sessions running on the computer, as the plugin records them.
- `requests/` holds changes agents have asked for that wait for a board to be opened, and `show/` the boards agents have asked to have opened.
- `app.json` names the boards the application has open and the one in front; it is removed when the application quits.

Only one copy of Koinographa runs at a time: starting a second brings the first forward.
