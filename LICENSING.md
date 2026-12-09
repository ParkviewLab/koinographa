# Licensing

Copyright © 2026 Gary Frattarola.

## How this project is licensed

This project is dual-licensed:

- **Open source:** `AGPL-3.0-or-later`. You may use, modify, and distribute it under those terms. The full text is in [`LICENSE`](LICENSE) and [`LICENSES/`](LICENSES/).
- **Commercial:** if the open-source terms don't fit your use, a commercial license is available. Inquiries: garyf@parkviewlab.ai.

## Per-bucket licensing

Different kinds of content carry different licenses (encoded in [`REUSE.toml`](REUSE.toml) and per-file SPDX headers):

| Bucket | License |
|---|---|
| Code, build scripts, configs, lockfiles, workflows | `AGPL-3.0-or-later` |
| Documentation and repository metadata (`docs/`, `site/` apart from the icon's copy, `README.md`, `CHANGELOG.md`, this file, `REUSE.toml`, `.gitignore`, `AGENTS.md`, `CLAUDE.md`) | `CC-BY-4.0` |
| The app icon (`build/`, and its copy `site/assets/icon.svg`) | `LicenseRef-AllRightsReserved` (all rights reserved, apart from unmodified redistribution with an unmodified copy of Koinographa or its repository) |

## REUSE compliance

This repo is [REUSE](https://reuse.software/)-compliant. Every file has a license via an SPDX header or a `REUSE.toml` annotation. Verify with:

```bash
uvx --from "reuse[charset-normalizer]" reuse lint
```

Any new file needs an SPDX header or a `REUSE.toml` entry, or the lint breaks.
