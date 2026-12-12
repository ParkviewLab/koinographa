// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Comparing two versions as this project writes them: X.Y.Z for a release, and
// X.Y.Z-devN for the open dev cycle, which names the release it is working
// toward and so sorts below it (0.3.1-dev0 < 0.3.1), as semver orders a
// pre-release. A plugin built locally carries a build stamp after that
// (0.3.1-dev0-dev.20261212101500), which sorts by its digits. Agent Set-up
// uses it to tell a plugin older than the app's from one newer than it.
// Taken from Scrinotia's src/shared/version.js, `compareVersions` only.

const RELEASE = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/

function parse(v) {
  const m = RELEASE.exec(typeof v === 'string' ? v.trim().replace(/^[vV]/, '') : '')
  return m ? { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || null } : null
}

// Semver's pre-release ordering: identifiers compared left to right, numeric
// ones numerically and below alphanumeric ones, and a shorter run of equal
// identifiers sorting first (1.0.0-dev < 1.0.0-dev.1).
function comparePre(a, b) {
  const A = a.split('.'), B = b.split('.')
  for (let i = 0; i < Math.max(A.length, B.length); i++) {
    if (A[i] === undefined) return -1
    if (B[i] === undefined) return 1
    const na = /^\d+$/.test(A[i]), nb = /^\d+$/.test(B[i])
    if (na && nb) { const d = Number(A[i]) - Number(B[i]); if (d) return d < 0 ? -1 : 1; continue }
    if (na !== nb) return na ? -1 : 1
    if (A[i] !== B[i]) return A[i] < B[i] ? -1 : 1
  }
  return 0
}

// -1, 0 or 1, or null where either cannot be parsed (a different answer from
// "equal", and callers must not conflate the two).
export function compareVersions(a, b) {
  const x = parse(a), y = parse(b)
  if (!x || !y) return null
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] < y.nums[i] ? -1 : 1
  if (x.pre && !y.pre) return -1
  if (!x.pre && y.pre) return 1
  if (!x.pre && !y.pre) return 0
  const c = comparePre(x.pre, y.pre)
  return c === 0 ? 0 : c < 0 ? -1 : 1
}
