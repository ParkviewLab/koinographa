// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The process at the other end of a loopback connection to the board tools'
// server: for a Claude Code session, the Claude Code process itself, which the
// plugin's hooks record with the session (sessions.js), so that the session of
// a tool call is the one recorded last for that process. The connection is
// found by its two ports: the client's end is 127.0.0.1:<the socket's remote
// port> joined to 127.0.0.1:<the server's port>. On macOS `lsof` names its
// process; on Linux the connection's inode is read from /proc/net/tcp (and
// tcp6) and the process holding it from /proc/<pid>/fd. Answers null when no
// other process is found (the connection has closed), and throws when the
// lookup could not be made. The process's start time is read with it, so that
// a session recorded for an earlier process of the same id is not taken for
// its own (sessions.js).
//
// This module imports nothing from Electron.

import { execFile } from 'node:child_process'
import { readFile, readdir, readlink } from 'node:fs/promises'
import { join } from 'node:path'

// `lsof -F pn` prints a `p<pid>` line for each process and an `n<name>` line
// for each of its files, a connection's name being `<local>-><remote>`.
// Answers the process whose end is `local -> remote`, other than `self`.
export function parseLsof(text, { local, remote, self = process.pid }) {
  const want = `${local}->${remote}`
  let pid = null
  for (const line of String(text).split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1))
    else if (line.startsWith('n') && line.slice(1) === want && Number.isInteger(pid) && pid !== self) return pid
  }
  return null
}

// lsof where macOS keeps it, not wherever the PATH points.
export const LSOF = '/usr/sbin/lsof'

function lsofPeer({ clientPort, serverPort, self }) {
  return new Promise((done, fail) => {
    const args = ['-nP', '-a', `-iTCP@127.0.0.1:${clientPort}`, '-sTCP:ESTABLISHED', '-Fpn']
    execFile(LSOF, args, { encoding: 'utf8', timeout: 3000 }, (err, stdout) => {
      // lsof exits 1 when it finds nothing; any other failure (not found, not
      // run, killed at the time limit) is the lookup's.
      if (err && !(err.code === 1 && !err.killed)) return fail(new Error(`${LSOF}: ${err.message}`))
      done(parseLsof(stdout ?? '', { local: `127.0.0.1:${clientPort}`, remote: `127.0.0.1:${serverPort}`, self }))
    })
  })
}

// The inode of the established connection whose local port is `localPort`
// and remote port `remotePort`, from the text of /proc/net/tcp or tcp6.
export function parseProcNetTcp(text, { localPort, remotePort }) {
  const port = (addr) => parseInt(String(addr).split(':').pop(), 16)
  for (const line of String(text).split('\n').slice(1)) {
    const f = line.trim().split(/\s+/)
    if (f.length < 10) continue
    // f[3] is the state: 01 is ESTABLISHED.
    if (f[3] === '01' && port(f[1]) === localPort && port(f[2]) === remotePort) return f[9]
  }
  return null
}

async function procPeer({ clientPort, serverPort, self }) {
  let inode = null
  for (const table of ['/proc/net/tcp', '/proc/net/tcp6']) {
    const text = await readFile(table, 'utf8').catch((err) => {
      if (table === '/proc/net/tcp') throw new Error(`${table}: ${err.message}`)
      return ''
    })
    inode = parseProcNetTcp(text, { localPort: clientPort, remotePort: serverPort })
    if (inode && inode !== '0') break
    inode = null
  }
  if (!inode) return null
  const want = `socket:[${inode}]`
  for (const name of await readdir('/proc').catch(() => [])) {
    if (!/^\d+$/.test(name) || Number(name) === self) continue
    const fds = await readdir(join('/proc', name, 'fd')).catch(() => [])
    for (const fd of fds) if ((await readlink(join('/proc', name, 'fd', fd)).catch(() => '')) === want) return Number(name)
  }
  return null
}

// The process at the client end of `{ clientPort, serverPort }`, by the
// means of this system.
export function lookupPeer(ports, platform = process.platform) {
  const self = process.pid
  if (platform === 'darwin') return lsofPeer({ ...ports, self })
  if (platform === 'linux') return procPeer({ ...ports, self })
  return Promise.reject(new Error(`no way to find a connection's process on ${platform}`))
}

// The time `ps -o lstart=` gives ("Tue Dec  8 22:01:31 2026", in the C
// locale), read as UTC: in milliseconds since the epoch, or null.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function parseLstart(text) {
  const m = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})$/.exec(String(text ?? '').trim())
  const month = m ? MONTHS.indexOf(m[1]) : -1
  return month < 0 ? null : Date.UTC(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]))
}

// When the process `pid` started, in milliseconds since the epoch (to the
// second), from `ps -o lstart=`, run in the C locale and in UTC, so that a
// start in the hour repeated when daylight saving ends is not read an hour
// out; null when it cannot be read.
export function startOf(pid) {
  return new Promise((done) => {
    execFile('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }, (err, stdout) => {
      done(err ? null : parseLstart(stdout))
    })
  })
}

// A cache of each socket's peer, `{ pid, start }`: looked up once per socket,
// for as long as the socket lives. A lookup that fails, or finds no process,
// is logged and tried again at the next call. `lookup` and `start` are
// replaceable for tests.
export function createPeerCache({ lookup = lookupPeer, start = startOf, log = () => {} } = {}) {
  const known = new WeakMap()
  return async function peerOf(socket) {
    if (!socket) return null
    if (known.has(socket)) return known.get(socket)
    const ports = { clientPort: socket.remotePort, serverPort: socket.localPort }
    if (!ports.clientPort || !ports.serverPort) return null
    const pending = (async () => {
      let pid
      try {
        pid = await lookup(ports)
      } catch (err) {
        log(`peer lookup failed for 127.0.0.1:${ports.clientPort}: ${err?.message ?? err}`)
        return null
      }
      if (!pid) {
        log(`peer lookup: no process holds 127.0.0.1:${ports.clientPort}`)
        return null
      }
      return { pid, start: await Promise.resolve(start(pid)).catch(() => null) }
    })()
    known.set(socket, pending)
    const peer = await pending
    if (!peer) known.delete(socket)
    return peer
  }
}
