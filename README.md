# Koinographa

Koinographa is a board shared by a person and AI agents: drawings with questions and notes, kept as files.

## Status

In development; no release yet, though the release is wired: a tag `v*` on `main` builds a signed and notarised macOS `.dmg` and, for Ubuntu, an `.AppImage` and a `.deb` (no Windows installer; see [`docs/decisions.md`](docs/decisions.md)), and the app carries its Claude Code plugin and its licence notices. The app's icon is still to come: until `build/icon.png` exists, the default Electron icon ships. The app opens, edits and saves boards, several at once in tabs that can be dragged out into windows of their own and back: the drawing, questions asked of its shapes with the answers joined to them and follow-up questions in chains, the agent's notes, Editing and Review, and images. The agents' side is built: the board tools as an MCP server, Koinographa's Claude Code plugin with its watcher and start-up rules, boards attached to sessions, and boards named by name from any session. It has been tested headless only, not yet in a running Claude Code session.

## Boards

A board is two files, side by side in a folder of the person's choosing. `Name.excalidraw` is the drawing, a standard Excalidraw file in the format Excalidraw's own editor reads. `Name.board.json` is the side-car: it holds the questions and their answers, the agent's notes, Editing and Review, and nothing that belongs to one machine or one session. A drawing with no side-car opens as a board with an empty one; a side-car with no drawing beside it is not a board, and is ignored.

Nothing else is written beside a board, apart from a hidden temporary file that exists for the instant of each write (`.Name.excalidraw.<pid>.tmp`, or the same for the side-car) and is removed when the board next opens if a crash left it behind. Koinographa keeps its own files in `~/.koinographa/`:

- **`boards/`** holds what is derived from each board (the text the agent reads, a copy of each image, a picture of the area each question points at), rebuilt whenever the board opens.
- **`drafts/`** holds new boards until they are first saved to a folder.
- **`settings.json`** holds this machine's list of recent boards, the boards' attachments to sessions, the folders where boards are kept, and the boards open (opened again at the next start).
- **`sessions/`** holds the Claude Code sessions on this machine, as Koinographa's plugin records them.
- **`requests/`** holds agents' changes waiting for a board to be opened, **`show/`** the boards agents asked to be opened, and **`app.json`** names the boards the app has open and the one in front.

`KOINOGRAPHA_HOME` points the app at another folder.

Each open board has a tab; a window's title is the name of the board in front. A tab dragged out of its window's tab bar and let go away from the app's windows becomes a window of its own; dragged onto another window's tab bar, it joins that window; dragged along its own bar, it changes place. A board's page moves with its tab and is never reloaded. Under Wayland on Linux, where an app is not told where the pointer is, the tabs stay within one window and can only be reordered. Only one board of a name (its file name without `.excalidraw`, in any case) is open at a time: opening a second says where the one open is, and offers to rename the one being opened, which then opens under its new name; and an open board cannot be renamed, or saved as, to the name of another open board. Opening a board already open brings its tab to the front. At start the app opens the boards that were open when it last quit, in one window, with the one in front then in front again; with none, a new draft.

The File menu makes a new board and opens one (or a recent one, or a draft), each in a tab of the window in use; saves, saves as, renames and moves the board in front; and closes a tab (Cmd/Ctrl-W) or a window. Closing a window's last tab closes the window. A board is saved as it changes, whether its tab is in front or not; Save puts a new board in a folder, and Rename and Move To take both files or neither. A board changed on disk by something else is reloaded when the window holds no unsaved edits; otherwise the window asks whether to reload it or keep its own. Changes held back because a board's file changed on disk are never let go unasked: before the board's tab, its window or the app is closed, and before it is saved elsewhere, renamed or moved, the person keeps them, discards them, or cancels. The board code and the agents' side were taken from [garnet-scoping](https://github.com/ParkviewLab/garnet-scoping) at commit `44879d2` and reshaped; [`docs/decisions.md`](docs/decisions.md) records the choices made.

## Agents

An agent reads and changes a board with three tools, `board_read`, `board_change` and `board_answer`, the verbs of garnet-scoping's board tools, served by Koinographa's own MCP server over stdio (`src/plugin/server.js`). Each tool names the board it acts on, by the path of its drawing or by its name, and may leave it out when one board is attached to its session. `board_read` reads the board's two files, whether or not the app is running. `board_answer` answers the person's questions, clears a Review, and pins notes to shapes; when the app has the board open, in front or not, it carries the answer out, and otherwise the answer is written to the side-car at once. `board_change` adds, relabels and removes shapes, text, connections and images; the board's page draws them, so the board must be open, and a change to an open board is made at once, whether or not its tab is in front. For a change the person asked for, Koinographa opens a board not open in a new tab in front, or brings its tab to the front; for a change the agent chose to make (`unasked`), it opens a board not open in a tab behind the one in use, or makes the change where the board is. A change waits, and the tool says why, only when Koinographa is not running, when another board of the same name is open, or while the board's drawing is held on the person's choice; with Koinographa not running, a change asked for has its board opened, in front, at the next start. Reading a board and answering on one never open or bring forward anything. An answer reads "Agent: …" on the board. To agents a board is a "Koinographa board" in full, since other apps have boards too; the tools' replies and the rules given to agents use that name, and both say that the person may type "koino board" for the same thing.

A board is attached to a session in this machine's settings: by the person, in the Board menu, which attaches the open board to a running session, detaches it, makes a new board for a session (a numbered draft, "Untitled 2"), and lists the folders where this machine keeps boards; or by an agent, to whose session a board it makes is attached. A session's watcher watches the boards attached to it, and no others. Any session, and any other MCP client, may name any board this machine knows by its name (its file name without `.excalidraw`, in any case): the boards attached to any session, the boards opened recently, those in the folders where boards are kept and in the folders of recent boards, and the drafts. A name means the board of that name open in Koinographa, and otherwise the one known board of that name; a name two boards bear, neither of them open, is refused, with both paths, and the agent asks the person which. With no board named, a tool acts on the one board attached to its session; `board_read` lists the attached boards when there are several, and the boards this machine knows when none is attached. An agent makes a board by giving `board_change` a name for it (`newBoard`); the tool makes a draft of that name, attached to the session, and Koinographa opens it in a tab, in front, or behind for an `unasked` change. No promise is made about names on disk, where any tool can rename a file: Koinographa only numbers a draft it makes against every board this machine knows, so as not to make a clash itself.

### The Claude Code plugin

Koinographa's plugin (`plugin/koinographa/`, built into `out/plugin/` by `npm run build`) carries the MCP server; a watcher that Claude Code runs as an `asyncRewake` hook at the end of every turn and on resume, which wakes the session when the person asks for a Review or answers a note on one of its boards, and which never runs twice for one session; and a session-start hook that puts Koinographa's rules (`plugin/koinographa/rules.md`) and the session's boards into each session at its start and after each compaction. Nothing is written into `~/.claude/CLAUDE.md`.

The packaged app carries the plugin as real files beside it, in a local marketplace at `plugin/` among the app's resources (`Contents/Resources/plugin` on macOS, `resources/plugin` on Linux, which under an AppImage is inside a mount that changes at every start), built from the same `out/plugin/` and left out of `app.asar`, which Claude Code cannot read a plugin from. Nothing in the app installs it yet. The plugin's folder carries the notices of the packages bundled into its scripts (`THIRD-PARTY-NOTICES.txt`). The plugin keeps its launcher script in `hooks/node.sh`, not in a top-level `bin/`, a folder with which a plugin may not install from claude.ai. A plugin built in CI takes the app's version as its own, in a marketplace named `koinographa`; one built on a workstation takes it with a build stamp, in a marketplace named `koinographa-dev`.

Until the first release the plugin is turned on for the koinographa folder only, in local scope, so that no other session sees unfinished tools. Build it in a worktree (`npm ci && npm run build`, in, say, `koinographa-develop`), then, from the folder whose sessions are to have it:

```bash
claude plugin marketplace add ~/dev/github/ParkviewLab/koinographa/koinographa-develop/out/plugin
claude plugin install koinographa@koinographa-dev --scope local
```

The install records the plugin as enabled in the `.claude/settings.local.json` of the repository the command is run in (its top folder, as `git rev-parse --show-toplevel` gives it), which is not committed; so run it in a worktree, whose sessions then have the plugin. Run in the container folder, which is not a repository, it binds to whichever repository holds the container (on a workstation whose `~/dev` is a repository, every session under `~/dev`), which is not wanted. The marketplace is a local folder and names the plugin by a relative path, so Claude Code loads the plugin in place from `out/plugin/koinographa/` rather than from a copy ("In-place and copied plugins" in Claude Code's documentation): no update step is needed after a rebuild, and a rebuild changes the plugin under the sessions already running. The hooks run the new build at their next run; a session's MCP server keeps the code it started with until the session restarts; and while a build runs, `dist/` is emptied and written again, so a hook or a server started at that moment fails. Rebuild that worktree when no session depends on it, or install from a worktree kept for the purpose. These commands have not been run in building the plugin; whether a session outside the folder lists no Koinographa tools is the build plan's check for phase 3.

### Other MCP clients

The server needs neither Electron nor Claude Code. After `npm run build`, any MCP client can start it over stdio with `node out/plugin/koinographa/dist/server.mjs` (Node.js 22 or newer). Such a client names boards by path or by name; `KOINOGRAPHA_SESSION` gives it a session's attached boards, and `KOINOGRAPHA_HOME` another folder than `~/.koinographa`.

## Run from source

Koinographa is an Electron application, built with electron-vite and packaged with electron-builder, and it runs on macOS and Ubuntu. It requires Node 24 or newer.

```bash
npm ci                 # install the dependencies
node node_modules/electron/install.js   # unpack Electron's runtime (Electron 43 has no install script)
npm run dev            # start the app with live reload
npm run build          # bundle the app, and the plugin, into out/
npm run build:plugin   # bundle the plugin alone into out/plugin/
npm run legal          # the licence notices bundle, legal/ (needs the unpacked Electron above)
npm run build:dist     # legal, then build, then package installers into dist/ (signed where a Developer ID is found; see docs/CONTRIBUTING.md for an unsigned build)
npm run lint           # ESLint
npm test               # Vitest
```

## Releases and licence notices

A release is a tag `v<version>` on `main`, cut with `git release` from [`dev-tools`](https://github.com/ParkviewLab/dev-tools); `.github/workflows/release.yml` then checks the tag against `package.json`, builds the installers on a macOS and an Ubuntu runner, and creates the GitHub Release with them. `dev-release.yml`, run from `develop` with a `kind`, builds the same installers unsigned, stamped `X.Y.Z-devN`, as seven-day workflow artifacts. The macOS build is signed and notarised with the organisation's secrets `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY_B64`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. The version is `package.json`'s alone; the app takes it from there when it is built (`src/main/version.js`).

The third-party notices travel with the app: `npm run legal` makes the gitignored `legal/` (the project's licences, Electron's Chromium and Node.js notices, the full texts of the licences of the packages bundled into the app, and their list), `electron-builder.yml` ships it as `legal/` among the app's resources, and Help, Open Source Licenses opens a window that lists it. The Help menu also links to the source code.

## Contributing and licensing

Contribution conventions are in [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md). The code is licensed under AGPL-3.0-or-later, with a commercial license available; the writing is CC-BY-4.0. [`LICENSING.md`](LICENSING.md) gives the terms.

---
<sub>© 2026 Gary Frattarola · Licensed under [CC-BY-4.0](LICENSES/CC-BY-4.0.txt)</sub>
