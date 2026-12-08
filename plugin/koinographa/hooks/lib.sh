# shellcheck shell=bash
# SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# What the plugin's two hooks share; sourced, never run. The hooks need bash,
# ps and curl, and no Node.js: the app holds the logic and answers them on
# 127.0.0.1:35877, the port of its board tools' server.

KOINO_URL="http://127.0.0.1:${KOINOGRAPHA_PORT:-35877}"  # KOINOGRAPHA_PORT: for the tests alone
KOINO_HOME="${KOINOGRAPHA_HOME:-$HOME/.koinographa}"

# The Claude Code this hook runs under: the parent process, or, when Claude
# Code started the hook through a shell that did not hand its process over
# (`sh -c …`), the first parent that is not a shell, at most three levels up.
koino_owner() {
  local pid=$PPID _ line ppid comm
  for _ in 1 2 3; do
    line="$(ps -o ppid= -o comm= -p "$pid" 2>/dev/null)" || break
    line="${line#"${line%%[![:space:]]*}"}"
    ppid="${line%%[[:space:]]*}"
    comm="${line#"$ppid"}"
    comm="${comm#"${comm%%[![:space:]]*}"}"
    comm="${comm##*/}"
    comm="${comm#-}"
    case "$comm" in sh|bash|dash|zsh) ;; *) break ;; esac
    [ "$ppid" -gt 1 ] 2>/dev/null || break
    pid=$ppid
  done
  printf '%s\n' "$pid"
}

# The record of the session for the app (src/main/incoming.js): header lines,
# an empty line, then the hook's input as Claude Code gave it.
# Usage: koino_record <start|turn> <owner pid> <input>
koino_record() {
  local project="${CLAUDE_PROJECT_DIR//$'\n'/}" session="${CLAUDE_CODE_SESSION_ID//$'\n'/}"
  printf 'koinographa-hook 1\nkind %s\nowner %s\nproject %s\nsession %s\n\n%s' "$1" "$2" "$project" "$session" "$3"
}

# Leaves the record where the app reads it, at once if it is running and
# otherwise when it next starts: written under a hidden name, then renamed.
koino_leave() {
  local dir="$KOINO_HOME/sessions/incoming" name
  name="$(date +%s)-$$-$RANDOM.rec"
  mkdir -p "$dir" 2>/dev/null || return 0
  printf '%s' "$1" >"$dir/.$name.tmp" 2>/dev/null && mv -f "$dir/.$name.tmp" "$dir/$name" 2>/dev/null
  return 0
}

# Sends the record to one of the app's hook endpoints, printing its answer.
# The app is on this machine, so no proxy is used whatever http_proxy says.
# Usage: koino_ask <path> <record> [curl options…]
koino_ask() {
  local path="$1" record="$2"
  shift 2
  printf '%s' "$record" | curl -s -f --noproxy '*' -X POST -H 'Content-Type: text/plain' --data-binary @- "$@" "$KOINO_URL$path"
}

# Whether curl can be run.
koino_has_curl() {
  command -v curl >/dev/null 2>&1
}
