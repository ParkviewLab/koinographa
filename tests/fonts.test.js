// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The fonts shipped with the board and their notice, read from Excalidraw's own font files.
import { describe, it, expect } from 'vitest'
import { FONTS_DIR, LEFT_OUT, LICENCES, shippedFamilies, fontsNotice, woff2Names } from '../scripts/fonts.mjs'

describe('the fonts shipped with the board', () => {
  it('leaves Liberation Sans out', () => {
    expect(LEFT_OUT).toEqual(['Liberation'])
    expect(shippedFamilies(FONTS_DIR)).not.toContain('Liberation')
  })

  it('has a licence recorded for every family shipped', () => {
    expect(shippedFamilies(FONTS_DIR).filter((f) => !LICENCES[f])).toEqual([])
  })

  it('reads a font file’s copyright', () => {
    expect(woff2Names(`${FONTS_DIR}/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhdTA3j6zbXWjgevT5.woff2`)[0]).toMatch(/Nunito Project Authors/)
  })

  it('writes a notice naming every family shipped, with the full texts of their licences', () => {
    const notice = fontsNotice(FONTS_DIR)
    for (const f of shippedFamilies(FONTS_DIR)) expect(notice).toContain(`(fonts/${f}/)`)
    expect(notice).not.toContain('Liberation')
    expect(notice).toContain('SIL OPEN FONT LICENSE Version 1.1')
    expect(notice).toContain('OTHER DEALINGS IN THE FONT SOFTWARE')
    expect(notice).toContain('Permission is hereby granted, free of charge')
    expect(notice).toMatch(/Copyright \(c\) 2018 Shannon Miwa/)
  })
})
