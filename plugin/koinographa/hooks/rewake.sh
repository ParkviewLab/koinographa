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
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/lib.sh"

input="$(cat)"
ws='[[:space:]]*'
if [[ $input =~ \"hook_event_name\"$ws:$ws\"SessionStart\" && $input =~ \"source\"$ws:$ws\"startup\" ]]; then exit 0; fi
if [[ ! $input =~ \"session_id\"$ws:$ws\"[^\"]+\" && -z $CLAUDE_CODE_SESSION_ID ]]; then exit 0; fi

owner="$(koino_owner)"
record="$(koino_record turn "$owner" "$input")"
koino_leave "$record"

while kill -0 "$owner" 2>/dev/null; do
  answer="$(koino_ask /hooks/rewake "$record")"
  status=$?
  if [ "$status" -eq 0 ]; then
    code="${answer%%$'\n'*}"
    text="${answer#*$'\n'}"
    [ "$text" != "$answer" ] && [ -n "$text" ] && printf '%s\n' "$text" >&2
    [ "$code" = 2 ] && exit 2
    exit 0
  fi
  # 22: the app answered with an error, and asking again would not change it.
  [ "$status" -eq 22 ] && exit 0
  sleep 5
done
exit 0
