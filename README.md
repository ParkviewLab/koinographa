# Koinographa

Koinographa is a board shared by a person and AI agents: drawings with questions and notes, kept as files.

## Status

In development; no release yet. The app opens, edits and saves boards in one window: the drawing, questions asked of its shapes with the answers joined to them and follow-up questions in chains, the agent's notes, Editing and Review, and images. The agents' side is not built yet: the board tools, Koinographa's Claude Code plugin and its watcher, and boards attached to sessions. Until it is, nothing answers a Review or a question.

## Boards

A board is two files, side by side in a folder of the person's choosing. `Name.excalidraw` is the drawing, a standard Excalidraw file in the format Excalidraw's own editor reads. `Name.board.json` is the side-car: it holds the questions and their answers, the agent's notes, Editing and Review, and nothing that belongs to one machine or one session. A drawing with no side-car opens as a board with an empty one; a side-car with no drawing beside it is not a board, and is ignored.

Nothing else is written beside a board, apart from a hidden temporary file that exists for the instant of each write (`.Name.excalidraw.<pid>.tmp`, or the same for the side-car) and is removed when the board next opens if a crash left it behind. Koinographa keeps its own files in `~/.koinographa/`:

- **`boards/`** holds what is derived from each board (the text the agent reads, a copy of each image, a picture of the area each question points at), rebuilt whenever the board opens.
- **`drafts/`** holds new boards until they are first saved to a folder.
- **`settings.json`** holds this machine's list of recent boards.

`KOINOGRAPHA_HOME` points the app at another folder.

The File menu makes a new board, opens one (or a recent one, or a draft), saves, saves as, renames and moves. A board is saved as it changes; Save puts a new board in a folder, and Rename and Move To take both files or neither. A board changed on disk by something else is reloaded when the window holds no unsaved edits; otherwise the window asks whether to reload it or keep its own. Changes held back because a board's file changed on disk are never let go unasked: before the board is closed, replaced, saved elsewhere, renamed or moved, the person keeps them, discards them, or cancels. The board code was taken from [garnet-scoping](https://github.com/ParkviewLab/garnet-scoping) at commit `44879d2` and reshaped; [`docs/decisions.md`](docs/decisions.md) records the choices made.

## Run from source

Koinographa is an Electron application, built with electron-vite and packaged with electron-builder, and it runs on macOS and Ubuntu. It requires Node 24 or newer.

```bash
npm ci                 # install the dependencies
node node_modules/electron/install.js   # unpack Electron's runtime (Electron 43 has no install script)
npm run dev            # start the app with live reload
npm run build          # bundle the app into out/
npm run build:dist     # bundle, then package installers into dist/
npm run lint           # ESLint
npm test               # Vitest
```

## Contributing and licensing

Contribution conventions are in [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md). The code is licensed under AGPL-3.0-or-later, with a commercial license available; the writing is CC-BY-4.0. [`LICENSING.md`](LICENSING.md) gives the terms.

---
<sub>© 2026 Gary Frattarola · Licensed under [CC-BY-4.0](LICENSES/CC-BY-4.0.txt)</sub>
