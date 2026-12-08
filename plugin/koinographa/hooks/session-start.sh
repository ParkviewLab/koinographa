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
if boards="$(koino_ask /hooks/boards "$record" --max-time 5 2>/dev/null)"; then
  printf '%s\n' "$boards"
else
  printf '%s\n' 'Koinographa is not running now: the board tools (board_read, board_change, board_answer) are available whilst it is open, and the boards attached to this session are listed then by board_read.'
fi
exit 0
