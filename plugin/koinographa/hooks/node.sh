#!/bin/bash
# SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Runs the plugin's bundled scripts (the board tools' server, the hooks) with
# Node.js, which a session started from the desktop app may not have on its
# PATH: the PATH first, then the usual places. `exec`, so that the script's
# parent process is Claude Code itself, by which the session is found.
n="$(command -v node 2>/dev/null)"
if [ -z "$n" ]; then
  for c in /opt/homebrew/bin/node /usr/local/bin/node /usr/bin/node "$HOME/.volta/bin/node" "$HOME"/.nvm/versions/node/*/bin/node; do
    [ -x "$c" ] && n="$c"
  done
fi
if [ -z "$n" ]; then
  echo "Koinographa: Node.js was not found (on the PATH, in /opt/homebrew/bin, /usr/local/bin, /usr/bin, ~/.volta or ~/.nvm); the board tools and the watcher need it." >&2
  exit 1
fi
exec "$n" "$@"
