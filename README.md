# Koinographa

Koinographa is a board shared by a person and AI agents: drawings with questions and notes, kept as files.

## Status

In development; no release yet. The repository holds the application's scaffold: an Electron window titled Koinographa that loads an empty page.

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
