// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from 'vitest'
import { compareVersions } from '../src/main/compareversions.js'

describe('compareVersions', () => {
  it('orders by major, then minor, then patch', () => {
    expect(compareVersions('3.3.0', '3.3.0')).toBe(0)
    expect(compareVersions('4.0.0', '3.9.9')).toBe(1)
    expect(compareVersions('3.4.0', '3.3.9')).toBe(1)
    expect(compareVersions('3.3.1', '3.3.0')).toBe(1)
    expect(compareVersions('3.3.0', '3.3.1')).toBe(-1)
  })

  it('compares numerically, not as text', () => {
    expect(compareVersions('3.10.0', '3.9.0')).toBe(1)
    expect(compareVersions('10.0.0', '9.0.0')).toBe(1)
  })

  it('sorts a dev cycle below the release it names and above the one before it', () => {
    expect(compareVersions('3.3.1-dev0', '3.3.1')).toBe(-1)
    expect(compareVersions('3.3.1-dev0', '3.3.0')).toBe(1)
    expect(compareVersions('3.3.1-dev1', '3.3.1-dev0')).toBe(1)
    expect(compareVersions('1.0.0-dev', '1.0.0-dev.1')).toBe(-1)
  })

  it('orders the build stamp of a local build by its digits, below the release it leads to', () => {
    expect(compareVersions('0.3.1-dev0-dev.20261212101500', '0.3.1-dev0-dev.20261212101501')).toBe(-1)
    expect(compareVersions('0.3.1-dev0-dev.20261212101500', '0.3.1-dev0-dev.20261212101500')).toBe(0)
    expect(compareVersions('0.3.1-dev0-dev.20261212101500', '0.3.1')).toBe(-1)
    expect(compareVersions('0.3.1-dev0-dev.20261212101500', '0.3.0')).toBe(1)
  })

  it('tolerates a leading v and answers null, not zero, for anything it cannot read', () => {
    expect(compareVersions('v3.3.0', '3.3.0')).toBe(0)
    for (const bad of ['', 'latest', '3.3', 'v', null, undefined, {}, '3.3.0.1.2.x']) {
      expect(compareVersions(bad, '3.3.0')).toBeNull()
      expect(compareVersions('3.3.0', bad)).toBeNull()
    }
  })
})
