<!--
SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
SPDX-License-Identifier: CC-BY-4.0
-->

# Koinographa manual

Koinographa is an application for boards: drawings on which a person and AI agents work together. One draws shapes, text and images on a board, asks questions of any part of it, and asks an agent to read it; the agent answers on the board, and can draw on it. The installers are built for Macs with Apple silicon (macOS) and for 64-bit Ubuntu (amd64); there is no Windows installer.

## What a board is

A board is two files, side by side in a folder of one's choosing:

- `Name.excalidraw`, the drawing. It is a standard Excalidraw file, so any tool that opens Excalidraw files opens it, with or without Koinographa.
- `Name.board.json`, the side-car. It holds what a drawing cannot: the questions asked on the board and their answers, the notes an agent has pinned to shapes, and whether one is still editing or has asked for a review. It holds nothing that belongs to one computer or one session.

The board's name is the drawing's file name without `.excalidraw`. A drawing with no side-car opens as a board with an empty one, and the side-car is written beside the drawing with the board's first change. A side-car with no drawing beside it is not a board and is ignored. A copy that a synchronising service makes of a board under another name is, to Koinographa, a different board: it is not merged with the first. Koinographa writes nothing else beside a board, except a hidden temporary file that exists for the instant of each write.

A new board is a draft. It lives in Koinographa's own folder (`~/.koinographa/drafts/`) under a name such as "Untitled" or "Untitled 2". A draft made with File > New Board is first written there with its first change; one made with Board > New Board for Session, or by an agent, is written at once. The board's header shows "Not saved to a folder yet" until one chooses a folder with File > Save. A draft is not lost when the application is closed: it is listed under Drafts in File > Open Recent. Nothing in the application deletes a draft that one has not saved elsewhere; to remove one, delete its two files from the drafts folder.

A drawing made elsewhere, or pasted into the board, is shown in Koinographa's look: every shape with a rough line is made plain (roughness 0), black ink (and one earlier yellow) becomes cream-yellow, and every text is set in Helvetica. A drawing opened is written in that look only when one changes the board, so that opening a board writes nothing.

## Opening, saving and keeping boards

Everything in this section is in the File menu. A board is opened from within the application, with Open… or Open Recent (or by an agent's request); the application registers no file type, so opening a drawing from the file manager does not open it in Koinographa.

- **New Board** (Cmd/Ctrl-N) makes a draft, in a new tab of the window in use.
- **Open…** (Cmd/Ctrl-O) asks for a drawing (`.excalidraw`) and opens it with its side-car.
- **Open Recent** lists up to twelve boards opened most recently, and below them, under Drafts, the drafts. It leaves out the board in front, and boards that are no longer on disk. A board that is open already is brought to the front, not opened a second time.
- **Save** (Cmd/Ctrl-S) puts a draft in a folder; the dialog is titled Save Board. For a board already in a folder, Save writes any change that has not yet been written; ordinarily there is none, because a board is saved as it changes.
- **Save As…** (Shift-Cmd/Ctrl-S) writes the board, drawing and side-car, under a name or in a folder one chooses, and the open board becomes that one. If a board of that name is already there, one is asked whether to replace it. For a board already in a folder, the original stays where it was, attached to the sessions it was attached to, and the new board is attached to no session; a draft saved in this way takes its attachments and waiting requests with it.
- **Rename…** types a new name in place, in the board's header; Return accepts it and Escape leaves the name as it was. Both files take the new name together. A name already borne by another board in the same folder is refused.
- **Move To…** asks for a folder and moves both files there, keeping the name. If the folder is on another disk, each file is copied and the original removed. A folder that already holds a board of the name is refused. Rename and Move To take both files or neither; if the side-car cannot follow the drawing, the drawing is put back.
- **Show in Finder** (on Ubuntu, Show in the File Manager) reveals the board's drawing. It is unavailable for a draft.

Where a board is to be written beside a side-car that has no drawing (one left behind by another board), one is asked before it is replaced. A side-car that cannot be read is never written over: Koinographa says so, and keeps the board's questions and notes in memory, unsaved, until the file is repaired or removed.

A board's changes are saved as they are made; there is no step to remember. To see where a board is kept, hold the pointer over its name in the header, which shows the path of the drawing.

## Drawing, asking and reviewing

The board is Excalidraw's editor, with its full set of tools; its documentation describes drawing. Images that one pastes or drops onto the board are kept inside the drawing file, as Excalidraw keeps them, and so travel with it. The header above the drawing carries the signals (Editing, Review, Notes, and Questions while the agent's questions wait for an answer), the board's name and place, the agent's latest notice (shortened when there is no room; hold the pointer over it for all of it) and, at the right end, the sessions chip.

**Questions.** A right-click on a shape, or on empty space, offers Add question. A question is typed in a balloon over the board and added with Return (Shift-Return starts a new line; Escape, or a click elsewhere, discards it). The balloon has an arm that points at what it concerns, and the arm's tip can be moved. A question added waits, as a draft, until one presses Review, which sends it. When an agent answers, the answer is placed on the board beside the question, joined to it, and reads "Agent: …"; a right-click on an answer offers Add question again, which asks a follow-up, so that an exchange grows as a chain. Remove from this question, in the same menu, on a question or on an answer, takes away that question, its answer and every follow-up after it in the chain, with their answers; the questions and answers before it stay. On the first question of a chain it takes away the whole chain. It asks nothing, and a person's drawing bound to a balloon (an arrow) stays where it was, unbound. Deleting a question's balloon or an answer's note with the Delete key does the same for that question. Cmd/Ctrl-Z brings back what was taken away, with the questions as they were in the board's questions; Cmd/Ctrl-Shift-Z takes it away again. Adding a question is a step of the same history, so that Cmd/Ctrl-Z takes the new question off. Cmd/Ctrl-Z undoes only one's own changes, not an agent's: a shape an agent drew is taken away by deleting it, which one can undo. When the shape a question points at is deleted, the question, its answer and its chain stay on the board, the balloon's arm pointing where the shape was. More… opens Excalidraw's own context menu. What the person writes is drawn in tan, its text in Nunito, and what the agent writes in grey-green, its text in Cascadia: a question is a balloon, and an answer is a note with a pointer to its question. Both are drawn see-through (85 per cent opaque, their text at full strength), so that they read as something other than the drawing and the drawing shows through where there is no free space for them.

**Questions from the agent.** An agent may ask a question of a shape, of a place on the board, or as a follow-up in a chain. It is drawn at once as a balloon in the agent's grey-green, in free space beside what it asks about, its arm pointing there, and the Questions button in the header shows how many of the agent's questions wait for an answer; clicking it shows the next one and selects it. A right-click on the agent's balloon offers Answer: a note opens beside it, in which one types the answer and adds it with Return (Shift-Return starts a new line; Escape, or a click elsewhere, discards it). The answer is placed as a note in tan, with a pointer to the balloon, in the nearest free space. It waits, as a draft, until one presses Review, which sends it with the questions added since the last review; until then one can change its text by double-clicking it, or take it away with Remove this answer on its right-click menu, or with the Delete key, and the question waits for an answer again. The same menu on the agent's balloon, or on an answer, offers Add question, which asks a follow-up in its chain, and Remove from this question, which works on a chain as described above, whoever asked each question in it. An agent's question offers no choices to click: it is answered in words.

**Editing.** The Editing box in the header records, in the side-car, that one is still changing the board; an agent that reads the board is told so. Any change one makes to the drawing, and any question or answer one adds, checks it; one unchecks it by hand when one has finished.

**Review.** The Review button asks the agent to read the board now, and sends the questions added since the last review and the answers given to the agent's questions. Pressing it unchecks Editing. The button stays pressed until the agent has read the board and replied; pressing it again withdraws the request. A Review reaches an agent only if the board is attached to that agent's session (see below).

**Notes from the agent.** An agent may pin a one-line note to a shape, stating something it assumed instead of stopping to ask. Notes are listed under the Notes button, which appears when there are any and shows how many are open. A note offers Confirm, Correct… (type the correction, then Return) and Dismiss; the answer reaches the agent as a signal. A note names its shape by the shape's label, or by its kind when it has none. Clicking a note shows and selects the shape it is pinned to.

**Fit** (or Shift-1) zooms to show the whole drawing; its button stands beside the zoom and undo controls at the bottom left of the board, and at the top right, in the toolbar's row, when the board's area is small (the editor then draws no zoom controls). The View menu has Toggle Full Screen and Toggle Developer Tools; zooming is Excalidraw's own.

## Tabs and windows

Each open board has a tab. A window shows one board at a time, the one whose tab is in front, and its title is that board's name. Each tab has a close button; File > Close Tab (Cmd/Ctrl-W) closes the tab in front, and Close Window (Shift-Cmd/Ctrl-W) closes the window with all its tabs. Closing the tab in front brings the tab after it to the front, or else the one before it. Closing a window's last tab closes the window.

A tab can be dragged. Along its own tab bar, it changes place. Onto another window's tab bar, it joins that window at the place where it is let go. Away from every window of the application, it becomes a window of its own. Over another window's drawing, it joins that window at the end. A board's page moves with its tab and is not reloaded, so nothing in progress is disturbed.

Under Wayland on Ubuntu an application is not told where the pointer is or where its windows are, so there a tab is dragged with the system's drag and drop, and what becomes of it depends on what it is let go on: a window's tab bar or drawing takes it as above, and anywhere else it becomes a window of its own, which the system places, not where the tab was let go. A window's only tab, let go outside every window, stays in its window, which stays where it is. Escape during a drag gives it up: the tab stays where it was, and no window is opened. An Escape held until after the drag has ended may still tear the tab out. On macOS, and in Ubuntu's X11 session, the tab follows the pointer, and a new window opens where it is let go.

When Koinographa starts, it opens again the windows that were open when it was last quit: the same number of windows, each with its boards in their order and the one that was in front in front again, each in the size and place it had, maximised or in full screen as it was, and the window that was in use in front again. A board is opened in the view it was left in (see the next paragraph). Boards that are no longer there are passed over, and a window left with none is not opened. A window whose place is on a screen that is no longer attached opens on the main screen. Under Wayland on Ubuntu an application cannot place its windows, so there each window opens in its size and the system places it. With no board to open, Koinographa begins a new draft. On macOS, closing a window closes its boards, and a board closed is not reopened at the next start; on Ubuntu, closing the last window quits the application, and its boards open again at the next start.

Koinographa also keeps where each board was last looked at, the zoom and the point at the middle of the view, and opens the board there, with that point in the middle of whatever size the board's area has then. A board never opened before opens with its drawing centred, as does a board whose saved view would show none of its drawing (it was changed elsewhere whilst it was closed); until it is first panned or zoomed, it is centred again whenever its window changes size. The view is kept on this computer only, never in the board's files, so a board kept in a synchronised folder opens in its own last view on each computer. It is saved a moment after the last pan or zoom, and when the board is closed; it goes with the board when the board is renamed, moved or saved under another name. Fit still zooms to the whole drawing.

**One board of a name is open at a time.** Boards in different folders may bear the same name, but only one of them is open at once, because agents name boards by name. Names are compared without regard to case. Opening a second says so: "A board named X is already open", with the path of the open one and the path of the one being opened, and offers Rename… or Cancel. Rename… asks for a new name for the board being opened, renames its two files in their own folder (a folder chosen in the dialog is ignored), with its attachments and waiting requests moving with it, and opens it under that name. Save As and Rename on an open board refuse the name of another open board. Move To keeps the name and needs no such check.

## When a board changes on disk

A board is two ordinary files, and something else can change them: another program, a synchronising service, or another computer when the folder is shared between two. Koinographa watches an open board's files.

- If the drawing changes on disk and one has no unsaved changes, the window takes up the new drawing at once and says "The board was changed on disk, and has been reloaded."
- If it changes while one has changes not yet saved, nothing is written, and a notice appears above the board: the drawing was changed on disk while one had changes not yet saved, and both are kept as they are until one chooses. Reload from disk shows the drawing as it is on disk and discards one's unsaved changes; Keep mine writes one's drawing over the copy on disk.
- The side-car is treated in the same way, with a notice of its own about its questions, notes and Review.

Changes held back in this way are never let go unasked. Before the tab or the window is closed, the application is quit, or the board is saved elsewhere, renamed or moved, one is asked: Keep Mine writes one's changes over the copies on disk (never over a file that cannot be read), Discard takes the copies on disk, and Cancel does nothing. If a change cannot be written, one is told, and the board stays open with one's changes. When a window or the application is closed with several boards holding changes, the boards are settled one at a time, bringing each in turn to the front.

Koinographa does not merge two versions of a board: one of them stands, as one chooses in the notice. Keep a board in a folder that only one computer writes to at a time, or let a synchronising service finish before opening the board on another computer.

## Working with agents

An agent reads and changes a board through three tools, `board_read`, `board_change` and `board_answer`, which Koinographa itself serves whilst it is open, at `http://127.0.0.1:35877/mcp` (an MCP server over Streamable HTTP, reachable from this computer only). While Koinographa is closed, the tools are not available. For Claude Code, Koinographa provides a plugin that connects each session to those tools, a watcher that wakes a session when one asks for a Review, and a short set of rules that tells each session how boards work. Another MCP client can use the tools without the plugin, by connecting to the same address; it has no session, so it names each board by its name or its path.

### Installing the plugin

Choose Help > Agent Set-up…. The window shows whether Claude Code is found (its `claude` command, and where), which Claude Code configuration folder it read, and the state of the plugin: not installed, turned off, installed at a version other than the application's, or installed from a folder other than the application's own. Where Claude Code is found and the plugin is not installed, is at another version, or comes from another folder, a button, Install or Update, runs Claude Code's own plugin commands, shows what they print, and reads the state again. A plugin that is turned off is turned on in Claude Code (the `/plugin` command in a session), not by the button, and the button leaves it off. Claude Code must be restarted, or `/reload-plugins` run in a session, for sessions to see the change. Koinographa itself changes nothing in Claude Code's configuration folder: only Claude Code's commands do, and only when one clicks the button or runs the command below.

The same can be done from a terminal, without a window, whether or not Koinographa is open: `/Applications/Koinographa.app/Contents/MacOS/Koinographa --agent-setup` on macOS, `koinographa --agent-setup` on Ubuntu with the `.deb` package (with the AppImage, the AppImage file followed by `--agent-setup`). It installs or updates the plugin as the button would, prints one line of JSON saying what it found and did, and exits with 0 when the plugin is current, 1 when it is not. A workstation's set-up program can use it to install the plugin.

At each start Koinographa copies the plugin to a folder of its own, `~/Library/Application Support/koinographa/claude-plugin` on macOS and `~/.config/koinographa/claude-plugin` on Ubuntu, and Claude Code reads it from there. The folder is the same for the `.deb` package and the AppImage, and it does not change when the application is moved, updated or started again, which the AppImage's own folder does at every start. The window names the folder and lists the commands, for a terminal, in case one prefers to run them by hand. The marketplace and the plugin are both named `koinographa`.

On macOS:

```
claude plugin marketplace add "$HOME/Library/Application Support/koinographa/claude-plugin"
claude plugin install koinographa@koinographa
```

On Ubuntu, from the `.deb` package or the AppImage alike:

```
claude plugin marketplace add ~/.config/koinographa/claude-plugin
claude plugin install koinographa@koinographa
```

After Koinographa has been updated, bring the plugin level with it:

```
claude plugin marketplace update koinographa
claude plugin update koinographa@koinographa
```

An installation made earlier, by hand from the application's own resources (`Contents/Resources/plugin` on macOS, `resources/plugin` on Ubuntu), shows in the window as installed from another folder, and Update moves it to the copy above. By hand, the move is made by removing the marketplace, adding the copy, and installing the plugin again, since removing a marketplace uninstalls its plugins:

```
claude plugin marketplace remove koinographa
claude plugin marketplace add "$HOME/Library/Application Support/koinographa/claude-plugin"
claude plugin install koinographa@koinographa
```

Adding `--scope local` to the install command limits the plugin to the repository in which the command is run; the window reads only installations for the user, so such an installation shows there as not installed. The installation changes Claude Code's own settings only; nothing is written into `~/.claude/CLAUDE.md`.

The plugin needs no Node.js: its hooks are bash scripts that use `ps` and `curl`. macOS has both; on Ubuntu, the `.deb` package installs `curl` with Koinographa, and with the AppImage, install it (`sudo apt install curl`) if it is missing. A session started whilst Koinographa is closed is still recorded, and is known to Koinographa when it opens; its watcher waits, asking again every few seconds, until Koinographa is open, and ends when the session's Claude Code ends. If another program already uses port 35877, Koinographa says so once at its start, and carries on without the board tools.

### Attaching a board to a session

A board's questions, answers and Review go to the sessions to which the board is attached. Attachment is kept in the settings of the computer, not in the board, so that the board's files carry nothing that belongs to one computer.

- **The chip in the header.** At the right end of the header, a chip names the sessions the board is attached to: the title of the session, as the Claude app shows it; for several, the first title and "+1", "+2"; "No session", muted, when there is none (a Review would then reach no one). Clicking the chip (or Enter or Space on it) opens a menu under it: the sessions the board is attached to, each ticked, with its title and, muted, its folder; then the other running sessions that have the plugin. Clicking a line attaches or detaches the board; the menu stays open, so that several can be changed; Escape or a click elsewhere closes it. A board attached to at least one session has a dot on its tab, after the name, whose tooltip names the sessions. A session with no title is shown by its folder and start time.
- **Board > Attach to Session** lists the running Claude Code sessions that have the Koinographa plugin (the plugin's hooks record each session), each as its title and folder, or without a title as its folder, its start time and the beginning of its id. Choosing one attaches the board in front to it; a checked entry is attached, and choosing it again detaches the board.
- **Board > Detach** lists the sessions the board is attached to and detaches it from the one chosen.
- **Board > New Board for Session** makes a new draft ("Untitled", or "Untitled 2" and on, numbered against every board the computer knows) and attaches it to the session chosen.
- A board an agent makes with the board tools, or on which it asks a question, is attached to that agent's session, so that one's Review reaches it.

A session may have several boards, and a board several sessions. A session's watcher watches the boards attached to it and no others. It starts at the end of each of the session's turns and when the session is resumed, and wakes the session as soon as one asks for a Review or answers one of its notes. A new session is watched only after its first turn has ended.

### The sound for an agent's change

Koinographa plays a short sound of its own whenever an agent makes a visible change of any kind to a board that is open: a shape added, relabelled, recoloured or removed, an exchange removed, an answer placed, a question asked, a note pinned, or a request for a Review cleared (the Review button returning to rest). The sound is there because the only other sign of an agent's change is the notice in the board's header, which one sees only when looking at that board; it is heard whichever tab or window the board is in, and whether the board is in front or not. One's own changes play nothing; neither does a request that was refused in full or that waits, one that changed nothing (a shape that was already there, a Review that was not asked for), or an answer written to the side-car of a board that is not open.

The sound plays at once at the first agent change; further changes stay silent until 1.5 seconds have passed with no agent change (each change restarts the 1.5 seconds), whatever board they are on, so that a burst of changes, or changes to two boards, give one sound. It is a short phrase on French horns, a low chord and four notes over it, made by Koinographa when it plays (the application has no sound file), and not the system's beep.

The sound is turned off and on in the Settings window, which holds one setting at present, under the heading Sound: the box "Play a sound when an agent changes a board", ticked as it is at first. A Play button beside it plays the sound once, whether the box is ticked or not, to show what it is. The window is opened with **Settings…** in the Koinographa menu on macOS, or in the File menu on Ubuntu, or with Cmd-, (macOS) or Ctrl-, (Ubuntu); if it is open already, that brings it forward. A change to the box takes effect at once, and is kept in the settings of the computer; if it cannot be written, the box returns to what is kept and the reason is shown. Escape or Cmd/Ctrl-W closes the window.

### Folders where boards are kept

**Board > Folders Where Boards Are Kept** lists the folders in which Koinographa looks for boards when an agent names one. Add Folder… adds a folder, and Remove Folder takes one off the list; no file is touched. The folders are searched four levels down, leaving out hidden folders, `node_modules` and the `Library` folder of one's home folder, and stopping after 4000 folders. Boards opened recently (the twelve most recent entries, drafts counting among them) and the boards beside them are known without being listed.

### How an agent finds a board

An agent names a board by its name (the file name without `.excalidraw`, in any case) or by the path of its drawing. The boards a computer knows are those attached to any session, those opened recently, those in the folders above, the boards beside recently opened ones, and the drafts. A name means the board of that name that is open in Koinographa; if none is open, the one known board of that name. If several known boards bear a name and none is open, the agent is told the paths and asks one which. With no board named, a tool acts on the one board attached to the session.

To an agent, a board is a "Koinographa board", in full, because other applications have boards too. One may say "koino board" to an agent; it means the same, and nothing else. The agent's rules say so, so that one may write, in a conversation, "put that on the koino board".

### What an agent does to an open board

A change to an open board is made at once, whether or not its tab is in front. What becomes of the board's tab depends on who asked for the change.

- A change that one asked for opens the board, if it is not open, in a new tab in front, or brings its tab to the front. With no window open (macOS), a new window is made; for a change the agent chose to make, the new window is shown without taking the focus.
- A change that the agent chose to make, without being asked, is marked "unasked": it brings nothing to the front, and opens a board that is not open in a tab behind the one in use. The agent's reply says that the board was not brought to the front, so that it can tell the person where it is.
- An agent may colour what it draws, with HTML hex codes such as `#001122` or, with transparency, `#00112277` (`#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa` are taken, in any case): a colour for a shape's outline and label, the letters of a text and the stroke of a line or arrow, and a fill for the inside of a rectangle, ellipse or diamond. It may recolour shapes already on the board, and it reads back the colour and fill of a shape that has not the board's own. A code that is not of those forms is not taken, and the agent is told so. A key that an item of `add` or `style` carries and the tool does not take (`backgroundColor` for `fill`, say) is named under Problems in the reply, with the keys the item does take; the rest of the item is applied. A relabelled shape's label is measured and placed again as Excalidraw does when a person types it (wrapped within a shape, centred in it or on the middle of an arrow, a shape made taller where the new text needs it and never shorter). An agent may also reword free text (a text with no shape round it), which keeps its place and is measured again in its own face and size. An agent cannot recolour, relabel or remove a question or an answer by id (they are changed through the answer and remove-exchange tools). A colour an agent gave is kept as given, black included; the board's own ink replaces only the default black that a drawing made elsewhere carries.
- A Claude Code session started with an earlier version of the plugin, whose board tools ran as a program of their own with Node.js, keeps that program until it is restarted: after updating Koinographa and its plugin, restart such sessions so that they use the tools Koinographa now serves.
- A change waits, and the agent's reply says why, when another board of the same name is open; when the board's drawing is held while one decides between one's changes and the copy on disk; and briefly when Koinographa is opening the board, is closing it, or has not answered within the tools' four seconds. A waiting change is kept and made when it can be.
- Reading a board and answering on one never open or bring forward anything. An answer is written to the board's side-car at once when the board is not open in Koinographa. When it is open, Koinographa places the answer; if the side-car is held (it changed on disk under one's unsaved changes, or cannot be read), the answer is held with one's changes until one settles them.

Questions arrive with a Review. The agent answers each with a note joined to the question, which reads "Agent: …" on the board. The note is put in the nearest free space beside its question, where it covers no shape (below, else to the right, to the left or above, and further out when those are taken), and the view moves only as far as it must for the question and the note both to be wholly in view, zooming out only when both cannot fit at the present zoom. A note that grows as a board is opened (its text measured again in its face) and by growing comes to cover something is moved by the same rule to the nearest free place beside its question; the arm of a follow-up that points at it, with its tip, and the end of an arrow bound to it go with it, and nothing else moves. A longer answer is given in the conversation, and the note says so. An exchange that one and the agent have settled may be removed by the agent, which says which and why. The agent's rules ask it, when it makes an image for one (a design, a chart, a mock-up), to place the image on the board it concerns, near the shapes it concerns, so that it can be pointed at and asked about; that is the agent's doing, through `board_change`, and not something the application does by itself.

## The Help menu

**Help > Open Source Licenses…** opens a window listing the software Koinographa includes, with its version and licence, and links to the full licence texts, to the Chromium and Node.js notices, and to the source code. **Help > Koinographa Manual** opens this manual in a window of its own; the manual is the copy that came with the installed version. **Help > Source Code on GitHub** opens the repository in the browser. On Ubuntu the Help menu also has About Koinographa; on macOS that entry is in the Koinographa menu.

Koinographa makes no network request of its own: it checks for no update, and a link in the licences window or in this manual opens in the system's browser.

## Where things are kept

Boards are kept where one puts them. Koinographa keeps its own files in `~/.koinographa/`, or in the folder named by the environment variable `KOINOGRAPHA_HOME`:

- `boards/` holds what is derived from each board (the text version an agent reads, a copy of each image, a picture of the area each question points at), rebuilt whenever the board opens. Deleting it loses nothing.
- `drafts/` holds new boards until they are first saved to a folder.
- `locks/` holds the short-lived lock files kept while a board's derived files are rewritten.
- `requests/` holds changes agents have asked for that wait for a board to be opened, and `show/` the boards agents have asked to have opened.
- `sessions/` holds, for each Claude Code session on the computer, its record (its folder, the process of its Claude Code, when it was first and last recorded), a file of the signals the watcher has already reported to it, and, whilst a watcher waits for Koinographa to open, a file holding the process number of the session's newest watcher (`<id>.rewake.pid`), so that the older ones end. The plugin's hooks leave their reports in `sessions/incoming/`, which Koinographa reads and empties. The records of sessions whose Claude Code ended are removed after a week.
- `settings.json` holds this computer's list of recent boards, the attachments of boards to sessions, the folders where boards are kept, whether the sound for an agent's change is on (`sound`), and what is open (`open`), so that it opens again at the next start: each window with its boards in order, its front board, its size and place (the size alone under Wayland), and whether it is maximised or in full screen, and the board in front of the window in use. `settings.json.lock` is the lock kept while it is written.
- `views.json` holds, for each board that has been opened, the view it was left in (zoom and the point at the middle of the view), so that it opens there again. Deleting it loses nothing but those views: every board then opens centred. `views.json.lock` is the lock kept while it is written.
- `app.json` names the boards the application has open and the one in front; it is removed when the application quits.

If `KOINOGRAPHA_HOME` is set, it must name the same folder for the application and for Claude Code, whose hooks leave their reports there, or the application will not know Claude Code's sessions. Only one copy of Koinographa runs at a time: starting a second brings the first forward.

---
<sub>© 2026 Gary Frattarola · Licensed under [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/)</sub>
