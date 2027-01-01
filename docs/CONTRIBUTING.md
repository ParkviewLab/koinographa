# Contributing

The authoritative, org-wide version of all of this is the [ParkviewLab handbook](https://github.com/ParkviewLab/handbook/tree/main).

This repo follows the ParkviewLab conventions. The essentials:

## Branch & PR flow

- Branch off `develop` into an ephemeral worktree named with a prefix: `feature-`, `bug-`/`fix-`, `doc-`, `test-`, `ops-`, `ci-`, `build-`, `release-` (hyphen, not slash). See the handbook's `branching.md`.
- Open a PR into `develop`. The repo is merge-commit only, so the merge button can only make a merge commit; who merges it is in the handbook's `branching.md`, "Who merges".
- A release is a pull request from a `release-vX.Y.Z` branch into `main`, which sets the version and writes its section of `CHANGELOG.md`. The reviewer marks it, the owner merges it, GitHub makes the tag and publishes, and `git back-merge` brings `main` back into `develop`. See the handbook's `releases.md`.

## Commit / PR-title convention (this is what the changelog reads)

Because a PR is merged with a merge commit titled `<PR title> (#N)`, the PR title becomes the commit subject, and the changelog is generated from it (by dev-tools' shared `generate-changelog`, which lists every merged PR by its title, under the group its type names). Prefix every PR title with a [Conventional Commit](https://www.conventionalcommits.org/) type:

| Title | Group in the notes | Notes |
|---|---|---|
| any type with `!` after it (`feat!:`), or a breaking-change footer | Breaking changes | listed there once, whatever its type |
| `feat:` | Features | user-visible |
| `fix:` | Bug fixes | user-visible |
| `perf:` | Performance | user-visible |
| `refactor:` | Refactor | |
| `docs:` | Docs | |
| `test:` | Tests | |
| `revert:` | Reverts | GitHub's Revert button titles a PR `Revert "…"`, which has no type |
| `build:` / `chore:` / `ci:` / `style:` | Maintenance | |
| any other title | Other changes | the whole title |
| a commit with no pull request | Direct commits | its subject and short hash |

A `BREAKING CHANGE:` footer belongs in the PR's description, which becomes the merge commit's message. A title without a recognised type is listed under Other changes, where its place says nothing about what kind of change it is. So: prefix it. See the handbook's `commits-and-changelogs.md`.

## Local checks before opening a PR

Run the same checks CI requires, so the PR is green on arrival:

```bash
npm ci
node node_modules/electron/install.js   # unpacks Electron's runtime, which `npm run legal` reads (Electron 43 has no install script)
npm run lint
npm run build
npm test
npm run legal
uvx --from "reuse[charset-normalizer]" reuse lint
```

A PR can't be merged until the required checks pass on a branch up to date with `develop` (lint, build, tests, REUSE, the version guard; see the handbook's `ci.md`); administrators are bound too. Push the branch when it is created, then after each commit. See also `electron-tooling.md` and `testing.md`.

To prove the packaging locally without signing, run `CSC_IDENTITY_AUTO_DISCOVERY=false npm run build:dist` (the installers land in the untracked `dist/`). A change to `.github/workflows/release.yml` or `dev-release.yml` is made in the handbook's parts and assembled with dev-tools' `assemble-workflows --handbook <handbook>`; `--check` reports a difference, and the repository's one declared slot (no Windows installer, in `.github/workflows/.assembly.toml`) is restored by hand after an assembly, keeping the job's `environment: release`. Run `actionlint` on the result.

The app's icon is `build/icon.png` (1024 by 1024, all rights reserved: `build/**` and the site's copy `site/assets/icon.svg` are the brand bucket in `REUSE.toml`, whose text is `LICENSES/LicenseRef-AllRightsReserved.txt`). The plugin's hooks are bash scripts in `plugin/koinographa/hooks/` that need only `ps` and `curl`, never Node.js; check them with `shellcheck -x` where it is installed, and keep no top-level `bin/` in the plugin folder. The board tools' server runs in the app's main process (`src/main/mcp/`) on port 35877, so a development build (`npm run dev`) and an installed copy cannot both serve the tools: run one at a time. The tests start the server on a free port and point the hook scripts at it with `KOINOGRAPHA_PORT`, a variable for the tests alone.

## Versioning

The version lives in `package.json` only; never hard-code it elsewhere, and make no tag by hand: bump it with `git bump` from [`dev-tools`](https://github.com/ParkviewLab/dev-tools), on the release branch. See `releases.md`.

## AI contributors

If the repo has a `docs/northstar.md`, read it first; and follow the behavioural contract in the handbook's `ai-collaboration.md` (notably: an agent under a person's account merges only on that person's word, only the owner changes `main`, and a release needs an explicit, per-release go-ahead). The northstar leads: a change that alters intent amends it in the same PR, and an unintended disagreement between it and the code is a defect in the code.

## The manual and the documentation site

`docs/manual.md` is the manual, for the person who uses the app. It is shipped with the app and opened by Help > Koinographa Manual, so it says what the code does and nothing it does not; a change to the behaviour a person sees is made to the manual in the same pull request. It is written in the small Markdown subset `src/main/manual-page.js` reads, and only that subset: headings of levels one to three (`#`, `##`, `###`); paragraphs (consecutive lines join, a blank line ends one); bulleted lists of single-line items (`- `), ended by any line that is not an item; fenced code (three backticks, no language); a rule (`---`); a footer line written as `<sub>…</sub>`; and, within a line, code spans, bold (`**`) and links to `http` or `https` addresses (`[text](https://…)`). It does not read deeper headings, italics, numbered or nested lists, blockquotes, tables, inline HTML (other than the footer line), autolinks or relative links: they would appear as literal text, and `tests/release.test.js` fails when the shipped manual holds one.

The documentation site is built by `.github/workflows/pages-docs.yml` from the handbook's template, on a release's tag and from `main` only, with `site/intro.html` and the download page `site/downloads/`. To try it, run dev-tools' `build-pages-site --out <empty folder> --tag v<version>` and open the result with `python3 -m http.server`. The README's line for the site is added after the release that first publishes it, in a pull request of its own.
