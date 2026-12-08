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
// other process is found (the connection has closed, or the lookup failed).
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

function lsofPeer({ clientPort, serverPort, self }) {
  return new Promise((done) => {
    const args = ['-nP', '-a', `-iTCP@127.0.0.1:${clientPort}`, '-sTCP:ESTABLISHED', '-Fpn']
    execFile('lsof', args, { encoding: 'utf8', timeout: 3000 }, (err, stdout) => {
      // lsof exits 1 when some file it was asked about is not found, with what
      // it did find on stdout.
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
    const text = await readFile(table, 'utf8').catch(() => '')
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
  return Promise.resolve(null)
}

// A cache of each socket's peer: looked up once per socket, for as long as
// the socket lives. `lookup` is replaceable for tests.
export function createPeerCache({ lookup = lookupPeer } = {}) {
  const known = new WeakMap()
  return async function peerOf(socket) {
    if (!socket) return null
    if (known.has(socket)) return known.get(socket)
    const ports = { clientPort: socket.remotePort, serverPort: socket.localPort }
    if (!ports.clientPort || !ports.serverPort) return null
    const pending = Promise.resolve(lookup(ports)).catch(() => null)
    known.set(socket, pending)
    const pid = await pending
    // A failed lookup is tried again at the next call.
    if (!pid) known.delete(socket)
    return pid
  }
}
