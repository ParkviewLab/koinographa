// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The session a board tool or a hook acts for. Claude Code starts the board
// tools' server and runs the plugin's hooks as its own child processes, and
// the hooks record each session with that process id (sessions.js); so the
// server's session is the one recorded last for its parent process, which
// follows a session cleared under a new id. Failing that, Claude Code's
// CLAUDE_CODE_SESSION_ID, when it is set; KOINOGRAPHA_SESSION names one
// outright. Another MCP client has no session: its boards are named by path,
// or found for the project of the folder it runs in.

import { readSession, sessionOfProcess, projectName, ownerPid } from '../main/sessions.js'

export async function sessionContext({ env = process.env, ppid = null, cwd = process.cwd() } = {}) {
  const named = async (id) => {
    const r = await readSession(id)
    return r ? { session: r.id, project: r.project, cwd: r.cwd } : { session: id, project: await projectName(cwd), cwd }
  }
  if (env.KOINOGRAPHA_SESSION) return named(env.KOINOGRAPHA_SESSION)
  const r = await sessionOfProcess(ppid ?? ownerPid())
  if (r) return { session: r.id, project: r.project, cwd: r.cwd }
  if (env.CLAUDE_CODE_SESSION_ID) return named(env.CLAUDE_CODE_SESSION_ID)
  return { session: null, project: await projectName(cwd), cwd }
}
