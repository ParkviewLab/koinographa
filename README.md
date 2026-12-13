# Koinographa

Koinographa is a board shared by a person and AI agents: drawings with questions and notes, kept as files.

Documentation: https://parkviewlab.github.io/koinographa/

## Status

Version 0.4.0: a signed and notarised `.dmg` for macOS on Apple silicon and an `.AppImage` and a `.deb` for Ubuntu, from the [download page](https://parkviewlab.github.io/koinographa/downloads/) or the [releases page](https://github.com/ParkviewLab/koinographa/releases) (no Windows installer; see [`docs/decisions.md`](docs/decisions.md)). The app carries its Claude Code plugin and its licence notices. The app's icon is drawn in `build/icon.svg` and rendered by `npm run icon` (macOS) to `build/icon.png` and to `build/icons/`, the sizes from 16 to 512 pixels that Linux installs. The app opens, edits and saves boards, several at once in tabs that can be dragged out into windows of their own and back, under Wayland on Ubuntu too, by a method built for 0.2.0 ([`docs/tabs-under-wayland.md`](docs/tabs-under-wayland.md)): the drawing, questions asked of its shapes with the answers joined to them and follow-up questions in chains, the agent's notes, Editing and Review, and images. Since 0.3.0 it reopens as it was left: each board in the view it was last looked at in (kept on each computer, never in the board's files), and the windows with their tabs, size, and maximised or full screen state, and their position except under Wayland, where the system places windows. The agents' side is built: the board tools as an MCP server, Koinographa's Claude Code plugin with its watcher and start-up rules, boards attached to sessions, and boards named by name from any session. Version 0.1.0 was tried by hand in running Claude Code sessions, from a copy installed on macOS. On Ubuntu under Wayland, 0.2.0's icon in the Dock was tried by hand, and its tabs, with 0.2.1's Escape during a tab's drag as a copy built from its change (the tabs are recorded in [`docs/tabs-under-wayland.md`](docs/tabs-under-wayland.md#tried-by-hand-2026-12-09)); the agents' side has not been tried by hand on Ubuntu. Reopening as left was tried by hand on macOS (the tabs, each window's place and size, and each board's view), and so was Agent Set-up's Update, moving an installation made from the app's resources to the app's own folder.

## Boards

A board is two files, side by side in a folder of the person's choosing. `Name.excalidraw` is the drawing, a standard Excalidraw file in the format Excalidraw's own editor reads. `Name.board.json` is the side-car: it holds the questions and their answers, the agent's notes, Editing and Review, and nothing that belongs to one machine or one session. A drawing with no side-car opens as a board with an empty one; a side-car with no drawing beside it is not a board, and is ignored.

Nothing else is written beside a board, apart from a hidden temporary file that exists for the instant of each write (`.Name.excalidraw.<pid>.tmp`, or the same for the side-car) and is removed when the board next opens if a crash left it behind. Koinographa keeps its own files in `~/.koinographa/`, or in the folder `KOINOGRAPHA_HOME` names; the [manual](docs/manual.md) lists them.

How a person opens, saves, renames and moves boards, works with tabs and windows, and is told of a board changed on disk is in the [manual](docs/manual.md), which the app ships and opens from Help. The board code and the agents' side were taken from [garnet-scoping](https://github.com/ParkviewLab/garnet-scoping) at commit `44879d2` and reshaped; [`docs/decisions.md`](docs/decisions.md) records the choices made.

## Agents

An agent reads and changes a board with three tools, `board_read`, `board_change` and `board_answer`, the verbs of garnet-scoping's board tools, served by the app itself, whilst it runs, as an MCP server over Streamable HTTP at `http://127.0.0.1:35877/mcp` (`src/main/mcp/`). Each tool names the board it acts on, by the path of its drawing or by its name, and may leave it out when one board is attached to its session. `board_read` reads the board's two files. `board_answer` answers the person's questions, clears a Review, and pins notes to shapes; when the app has the board open, in front or not, it carries the answer out, and otherwise the answer is written to the side-car at once. `board_change` adds, relabels and removes shapes, text, connections and images; the board's page draws them, so the board must be open, and a change to an open board is made at once, whether or not its tab is in front. For a change the person asked for, Koinographa opens a board not open in a new tab in front, or brings its tab to the front; for a change the agent chose to make (`unasked`), it opens a board not open in a tab behind the one in use, or makes the change where the board is. A change waits, and the tool says why, only when another board of the same name is open, or while the board's drawing is held on the person's choice. Reading a board and answering on one never open or bring forward anything. An answer reads "Agent: …" on the board. To agents a board is a "Koinographa board" in full, since other apps have boards too; the tools' replies and the rules given to agents use that name, and both say that the person may type "koino board" for the same thing.

A board is attached to a session in this machine's settings: by the person, in the Board menu, which attaches the open board to a running session, detaches it, makes a new board for a session (a numbered draft, "Untitled 2"), and lists the folders where this machine keeps boards; or by an agent, to whose session a board it makes is attached. A session's watcher watches the boards attached to it, and no others. Any session, and any other MCP client, may name any board this machine knows by its name (its file name without `.excalidraw`, in any case): the boards attached to any session, the boards opened recently, those in the folders where boards are kept and in the folders of recent boards, and the drafts. A name means the board of that name open in Koinographa, and otherwise the one known board of that name; a name two boards bear, neither of them open, is refused, with both paths, and the agent asks the person which. With no board named, a tool acts on the one board attached to its session; `board_read` lists the attached boards when there are several, and the boards this machine knows when none is attached. An agent makes a board by giving `board_change` a name for it (`newBoard`); the tool makes a draft of that name, attached to the session, and Koinographa opens it in a tab, in front, or behind for an `unasked` change. No promise is made about names on disk, where any tool can rename a file: Koinographa only numbers a draft it makes against every board this machine knows, so as not to make a clash itself.

### The Claude Code plugin

Koinographa's plugin (`plugin/koinographa/`, assembled into `out/plugin/` by `npm run build`) carries the MCP server's address (`.mcp.json`, `http://127.0.0.1:35877/mcp`); a watcher that Claude Code runs as an `asyncRewake` hook at the end of every turn and on resume, which wakes the session when the person asks for a Review or answers a note on one of its boards, and which never runs twice for one session; and a session-start hook that puts Koinographa's rules (`plugin/koinographa/rules.md`) and the session's boards into each session at its start and after each compaction. The hooks are bash scripts that need `ps` and `curl` and no Node.js: each leaves a record of its session in `~/.koinographa/sessions/incoming/`, which the app reads as it appears and at its start, and asks the app for the rest; the watcher is a long request to the app, asked again every few seconds whilst the app is closed, and it ends when its Claude Code does. The session of a tool call is that of the Claude Code process at the other end of the connection. Nothing is written into `~/.claude/CLAUDE.md`.

The packaged app carries the plugin as real files beside it, in a local marketplace at `plugin/` among the app's resources (`Contents/Resources/plugin` on macOS, `resources/plugin` on Linux, which under an AppImage is inside a mount that changes at every start), built from the same `out/plugin/` and left out of `app.asar`, which Claude Code cannot read a plugin from. At each start the app copies it to `<userData>/claude-plugin` (`~/Library/Application Support/koinographa/claude-plugin` on macOS, `~/.config/koinographa/claude-plugin` on Ubuntu), the path from which Claude Code reads it, and Help > Agent Set-up… shows its state and runs Claude Code's own commands to install or update it, on a click; `--agent-setup` does the same from a terminal, without a window, and prints one line of JSON (see "The `--agent-setup` switch" in [`docs/decisions.md`](docs/decisions.md)); the app writes nothing in Claude Code's configuration folder itself. The plugin holds no program to build, only bash scripts, rules and JSON, and keeps its scripts in `hooks/`, not in a top-level `bin/`, a folder with which a plugin may not install from claude.ai. A plugin built in CI takes the app's version as its own, in a marketplace named `koinographa`; one built locally takes it with a build stamp, in a marketplace named `koinographa-dev`.

To use the plugin with an installed copy of the app, choose Help > Agent Set-up… and click Install, or run the commands the window lists, as the [manual](docs/manual.md#installing-the-plugin) describes.

To try a development build instead, build the plugin in a worktree (`npm ci && npm run build`), then run the following from the worktree whose sessions are to have it, with `<worktree>` standing for the path of the worktree that holds the build:

```bash
claude plugin marketplace add <worktree>/out/plugin
claude plugin install koinographa@koinographa-dev --scope local
```

The install records the plugin as enabled in the `.claude/settings.local.json` of the repository the command is run in (its top folder, as `git rev-parse --show-toplevel` gives it), which is not committed; so run it in a worktree, whose sessions then have the plugin. Run in the container folder (the folder that holds the repository's worktrees), which is not a repository, it binds to the repository that holds the container, and so to every session in that repository, which is not wanted. The marketplace is a local folder and names the plugin by a relative path, so Claude Code loads the plugin in place from `out/plugin/koinographa/` rather than from a copy ("In-place and copied plugins" in Claude Code's documentation): no update step is needed after a rebuild, and a rebuild changes the plugin under the sessions already running. The hooks run the new build at their next run, and while a build runs, the plugin's folder is made afresh, so a hook started at that moment fails. Rebuild that worktree when no session depends on it, or install from a worktree kept for the purpose. The board tools are served by whichever copy of Koinographa is running, a development build (`npm run dev`) or an installed one, since both use port 35877: run one at a time.

### Other MCP clients

Whilst the app runs, any MCP client on the same machine can connect to `http://127.0.0.1:35877/mcp` (Streamable HTTP). A client that is not a Claude Code session with the plugin has no session: it names boards by path or by name, and has no attached boards. The server takes requests only from this machine: it listens on 127.0.0.1, and refuses a request whose `Host` or `Origin` is not `127.0.0.1` or `localhost` on that port, so that a web page cannot reach it; there is no token.

## Run from source

Koinographa is an Electron application, built with electron-vite and packaged with electron-builder, and it is built for macOS and Ubuntu. It requires Node 24 or newer.

```bash
npm ci                 # install the dependencies
node node_modules/electron/install.js   # unpack Electron's runtime (Electron 43 has no install script)
npm run dev            # start the app with live reload
npm run build          # bundle the app into out/, and assemble the plugin in out/plugin/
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
