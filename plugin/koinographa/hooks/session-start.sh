#!/bin/bash
# SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# The session-start hook (at startup, on resume, after /clear and after a
# compaction): records the session for the app, and prints Koinographa's rules
# for the agent, then the boards attached to the session when the app is
# running, into the session's context.
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/lib.sh"

input="$(cat)"
record="$(koino_record start "$(koino_owner)" "$input")"
koino_leave "$record"

printf '%s\n\n' "$(cat "$here/../rules.md")"
if ! koino_has_curl; then
  printf '%s\n' 'The boards attached to this session cannot be listed here: curl, which Koinographa'"'"'s plugin uses to reach the app, is not installed. The board tools (board_read, board_change, board_answer) are served by Koinographa whilst it is open; board_read lists the attached boards.'
elif boards="$(koino_ask /hooks/boards "$record" --max-time 5 2>/dev/null)"; then
  printf '%s\n' "$boards"
else
  printf '%s\n' 'Koinographa is not running now. Its board tools (board_read, board_change, board_answer) are served whilst it is open: to use them, ask the person to open Koinographa.'
fi
exit 0
