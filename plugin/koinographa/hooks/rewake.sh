#!/bin/bash
# SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# The watcher, run by Claude Code as an asyncRewake hook at the end of every
# turn and when a session is resumed. It records the session for the app, then
# asks the app to watch the session's boards (a long poll), and exits with the
# app's answer: code 2, with the text on stderr, wakes the session; code 0
# ends the watcher without a signal. While the app is closed or restarting it
# asks again every few seconds; it ends when its Claude Code has ended. Never
# at a new session's start: there Claude Code waits for a SessionStart hook to
# finish before the session answers, asyncRewake or not.
#
# The app runs one watch per session; whilst it is closed, the newest of a
# session's watchers keeps asking and the older ones end: each writes its
# process id into sessions/<id>.rewake.pid, and one that finds another live
# watcher's id there ends at its next try.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/lib.sh"

input="$(cat)"
ws='[[:space:]]*'
if [[ $input =~ \"hook_event_name\"$ws:$ws\"SessionStart\" && $input =~ \"source\"$ws:$ws\"startup\" ]]; then exit 0; fi
id="$CLAUDE_CODE_SESSION_ID"
if [[ $input =~ \"session_id\"$ws:$ws\"([^\"]+)\" ]]; then id="${BASH_REMATCH[1]}"; fi
[ -n "$id" ] || exit 0

owner="$(koino_owner)"
record="$(koino_record turn "$owner" "$input")"
koino_leave "$record"
koino_has_curl || exit 0

# The file naming the session's newest watcher, for an id that is a plain
# file name only.
mine=""
if [[ $id =~ ^[A-Za-z0-9._-]+$ && $id != .* ]]; then
  mine="$KOINO_HOME/sessions/$id.rewake.pid"
  printf '%s\n' "$$" >"$mine" 2>/dev/null || mine=""
fi
# At the end, the file is removed if it still names this watcher.
# shellcheck disable=SC2329  # invoked by the trap
leave_file() {
  if [ -n "$mine" ] && [ "$(cat "$mine" 2>/dev/null)" = "$$" ]; then rm -f "$mine"; fi
}
trap leave_file EXIT
# Whether this watcher is still the session's newest: the file holds its id,
# or names none that runs (then it takes the file over).
newest() {
  [ -z "$mine" ] && return 0
  local other
  other="$(cat "$mine" 2>/dev/null)"
  [ "$other" = "$$" ] && return 0
  if [ -n "$other" ] && kill -0 "$other" 2>/dev/null; then return 1; fi
  printf '%s\n' "$$" >"$mine" 2>/dev/null
  return 0
}

while kill -0 "$owner" 2>/dev/null && newest; do
  answer="$(koino_ask /hooks/rewake "$record")"
  status=$?
  if [ "$status" -eq 0 ]; then
    code="${answer%%$'\n'*}"
    text="${answer#*$'\n'}"
    [ "$text" != "$answer" ] && [ -n "$text" ] && printf '%s\n' "$text" >&2
    [ "$code" = 2 ] && exit 2
    exit 0
  fi
  # 22: the app answered with an error; 126, 127: curl cannot be run. Asking
  # again would change neither.
  case "$status" in 22 | 126 | 127) exit 0 ;; esac
  sleep 5
done
exit 0
