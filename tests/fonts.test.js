// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The fonts shipped with the board and their notice, read from Excalidraw's own font files.
import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { FONTS_DIR, LEFT_OUT, LICENCES, copiedFont, shippedFamilies, fontsNotice, woff2Names } from '../scripts/fonts.mjs'

describe('the fonts shipped with the board', () => {
  it('leaves Liberation Sans out of the build and of the package', () => {
    expect(LEFT_OUT).toEqual(['Liberation'])
    expect(readdirSync(FONTS_DIR)).toContain('Liberation')
    const copied = copiedFont(resolve(FONTS_DIR))
    expect(copied(resolve(FONTS_DIR))).toBe(true)
    expect(copied(resolve(FONTS_DIR, 'Liberation', 'LiberationSans-Regular.woff2'))).toBe(false)
    expect(copied(resolve(FONTS_DIR, 'Nunito'))).toBe(true)
    expect(copied(resolve(FONTS_DIR, 'stray.woff2'))).toBe(false)
    const builder = readFileSync('electron-builder.yml', 'utf8')
    for (const family of LEFT_OUT) expect(builder).toContain(`- '!node_modules/@excalidraw/excalidraw/dist/*/fonts/${family}/**'`)
  })

  it('has a licence recorded for every family shipped', () => {
    expect(shippedFamilies(FONTS_DIR).filter((f) => !LICENCES[f])).toEqual([])
  })

  it('refuses a notice for a family with no licence recorded', () => {
    const dir = mkdtempSync(join(tmpdir(), 'koinographa-fonts-'))
    mkdirSync(join(dir, 'Unrecorded'))
    expect(() => fontsNotice(dir)).toThrow(/Unrecorded/)
  })

  it('reads a font file’s copyright', () => {
    const file = readdirSync(join(FONTS_DIR, 'Nunito')).find((f) => f.endsWith('.woff2'))
    expect(woff2Names(join(FONTS_DIR, 'Nunito', file))[0]).toMatch(/Nunito Project Authors/)
  })

  it('writes a notice naming every family shipped, with the full texts of their licences', () => {
    const notice = fontsNotice(FONTS_DIR)
    for (const f of shippedFamilies(FONTS_DIR)) expect(notice).toContain(`(fonts/${f}/)`)
    expect(notice).not.toContain('Liberation')
    expect(notice).toContain('Ellinor Rapp, with Reserved Font Name Virgil')
    expect(notice).not.toContain('Your Own Font Foundry')
    expect(notice).toContain('Microsoft Corporation,\nwith Reserved Font Name Cascadia Code')
    expect(notice).toContain('SIL OPEN FONT LICENSE Version 1.1')
    expect(notice).toContain('OTHER DEALINGS IN THE FONT SOFTWARE')
    expect(notice).toContain('Permission is hereby granted, free of charge')
    expect(notice).toMatch(/Copyright \(c\) 2018 Shannon Miwa/)
  })
})

describe('the download page’s icon', () => {
  it('is the app’s icon, as drawn', () => {
    expect(readFileSync('site/assets/icon.svg', 'utf8')).toBe(readFileSync('build/icon.svg', 'utf8'))
  })
})
