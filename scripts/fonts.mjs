// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
//
// The fonts the board ships, which come with Excalidraw's package, and their
// notice. electron.vite.config.js copies every family in FONTS_DIR except those
// LEFT_OUT; prepare-legal.mjs writes the notice (legal/FONTS.txt) from the font
// files themselves: each family's copyright, its licence, and the full texts of
// the licences. A family with no entry in LICENCES fails the notice, so that an
// Excalidraw update cannot ship a font whose licence nobody has read.

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'

export const FONTS_DIR = 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'

// Liberation Sans 1.05 is under the GPL 2 with a font exception and an
// anti-lockdown exception, which together make it incompatible with the GPL.
// Leaving it out is a precaution at no cost to the board: Excalidraw keeps it as
// font family 9, for rendering on a server, and loads it only for text set in
// that family; the board brings any text in another face to Helvetica (the
// questions' and answers' texts excepted, in Nunito and Cascadia) as it reads a
// drawing. electron-builder.yml leaves the same folders out of the copy of
// Excalidraw's package in app.asar.
export const LEFT_OUT = ['Liberation']

// The licence of each family shipped, and where that licence is stated. Where
// the font files' own copyright line is a placeholder or differs from the
// notice that grants the licence, `copyright` gives that notice, with its source.
export const LICENCES = {
  Assistant: { name: 'Assistant', licence: 'OFL-1.1', source: 'the font’s own licence field' },
  Cascadia: {
    name: 'Cascadia Code',
    licence: 'OFL-1.1',
    source: 'the LICENSE of github.com/microsoft/cascadia-code at release v2005.15, the release of the font file shipped (version 2005.150), and the font’s licence URL; the font’s own licence field holds Microsoft’s general terms for the fonts it supplies, whereas Microsoft publishes this font under the Open Font License in that repository',
    copyright: { text: 'Copyright (c) 2019 - Present, Microsoft Corporation,\nwith Reserved Font Name Cascadia Code.', source: 'the LICENSE of github.com/microsoft/cascadia-code at release v2005.15' },
  },
  ComicShanns: { name: 'Comic Shanns', licence: 'MIT', source: 'the font’s copyright field, which holds the MIT licence' },
  Excalifont: { name: 'Excalifont', licence: 'OFL-1.1', source: 'Excalidraw’s source, packages/excalidraw/fonts/Excalifont/index.ts' },
  Lilita: { name: 'Lilita One', licence: 'OFL-1.1', source: 'the font’s licence URL' },
  Nunito: { name: 'Nunito', licence: 'OFL-1.1', source: 'the font’s licence URL' },
  Virgil: {
    name: 'Virgil',
    licence: 'OFL-1.1',
    source: 'the font’s own licence field, which holds the licence’s full text, and the LICENSE.md of github.com/excalidraw/virgil',
    copyright: { text: 'Copyright (c) 2021 - Present, Ellinor Rapp, with Reserved Font Name Virgil.', source: 'the LICENSE.md of github.com/excalidraw/virgil; the font file’s own line is a font editor’s placeholder' },
  },
  Xiaolai: { name: 'Xiaolai', licence: 'OFL-1.1', source: 'Excalidraw’s source, packages/excalidraw/fonts/Xiaolai/index.ts' },
}

// The families copied with the board.
export function shippedFamilies(fontsDir) {
  return readdirSync(fontsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !LEFT_OUT.includes(e.name))
    .map((e) => e.name)
    .sort()
}

// The filter of the copy of `fontsDir`: the folder itself and what is in the
// families shipped, and nothing else, so that what is copied is what the notice lists.
export function copiedFont(fontsDir) {
  const families = new Set(shippedFamilies(fontsDir))
  return (src) => {
    const first = relative(fontsDir, src).split(sep)[0]
    return first === '' || families.has(first)
  }
}

function base128(buf, p) {
  let v = 0
  for (let i = 0; i < 5; i++) {
    const b = buf[p.i++]
    if (i === 0 && b === 0x80) throw new Error('UIntBase128 with a leading zero in a WOFF2 table directory')
    v = v * 128 + (b & 0x7f)
    if (v > 0xffffffff) throw new Error('UIntBase128 beyond 32 bits in a WOFF2 table directory')
    if (!(b & 0x80)) return v
  }
  throw new Error('bad UIntBase128 in a WOFF2 table directory')
}

// The strings of a WOFF2 file's name table, by name ID: for each ID the
// Windows record in US English if there is one, else another Windows or Unicode
// record (UTF-16BE), else a Macintosh one (read as Latin-1).
export function woff2Names(file) {
  const buf = readFileSync(file)
  if (buf.toString('latin1', 0, 4) !== 'wOF2') throw new Error(`${file} is not a WOFF2 file`)
  const numTables = buf.readUInt16BE(12)
  const compressed = buf.readUInt32BE(20)
  const p = { i: 48 }
  const tables = []
  for (let t = 0; t < numTables; t++) {
    const flags = buf[p.i++]
    const index = flags & 0x3f
    const transform = flags >> 6
    if (index === 63) p.i += 4
    const length = base128(buf, p)
    // glyf and loca are transformed unless the version is 3; any other table only when it is not 0.
    const transformed = index === 10 || index === 11 ? transform !== 3 : transform !== 0
    tables.push({ index, length: transformed ? base128(buf, p) : length })
  }
  const data = brotliDecompressSync(buf.subarray(p.i, p.i + compressed))
  let offset = 0
  let name = null
  for (const t of tables) {
    if (t.index === 5) name = data.subarray(offset, offset + t.length)
    offset += t.length
  }
  const names = {}
  const rank = {}
  if (!name) return names
  const count = name.readUInt16BE(2)
  const strings = name.readUInt16BE(4)
  for (let r = 0; r < count; r++) {
    const b = 6 + r * 12
    const platform = name.readUInt16BE(b)
    const encoding = name.readUInt16BE(b + 2)
    const language = name.readUInt16BE(b + 4)
    const id = name.readUInt16BE(b + 6)
    const length = name.readUInt16BE(b + 8)
    const start = strings + name.readUInt16BE(b + 10)
    const utf16 = platform === 0 || platform === 3
    if (!utf16 && platform !== 1) continue
    const order = platform === 3 && encoding === 1 && language === 0x409 ? 0 : utf16 ? 1 : 2
    if (id in rank && rank[id] <= order) continue
    if (utf16 && length % 2) continue
    const raw = Buffer.from(name.subarray(start, start + length))
    names[id] = utf16 ? raw.swap16().toString('utf16le') : raw.toString('latin1')
    rank[id] = order
  }
  return names
}

const fontFiles = (fontsDir, family) =>
  readdirSync(join(fontsDir, family))
    .filter((f) => f.endsWith('.woff2'))
    .sort()
    .map((f) => join(fontsDir, family, f))

// The notice of the fonts shipped, as text.
export function fontsNotice(fontsDir) {
  const families = shippedFamilies(fontsDir)
  const unknown = families.filter((f) => !LICENCES[f])
  if (unknown.length) throw new Error(`fonts with no licence recorded in scripts/fonts.mjs: ${unknown.join(', ')}`)

  const ofl = woff2Names(fontFiles(fontsDir, 'Virgil')[0])[13] ?? ''
  if (!ofl.includes('SIL OPEN FONT LICENSE Version 1.1') || !ofl.includes('OTHER DEALINGS IN THE FONT SOFTWARE')) {
    throw new Error('the full text of the SIL Open Font License 1.1 was not found in Virgil’s licence field')
  }
  const mit = woff2Names(fontFiles(fontsDir, 'ComicShanns')[0])[0] ?? ''
  if (!/Copyright/.test(mit) || !mit.includes('Permission is hereby granted')) {
    throw new Error('the MIT licence, with its copyright line, was not found in Comic Shanns’s copyright field')
  }

  const sections = families.map((family) => {
    const { name, licence, source, copyright: stated } = LICENCES[family]
    const fromFiles = [...new Set(fontFiles(fontsDir, family).map((f) => woff2Names(f)[0]).filter(Boolean))]
    const copyright =
      licence === 'MIT'
        ? 'Copyright: see the MIT licence below, which carries the font’s copyright lines.'
        : stated
          ? `Copyright, as stated in ${stated.source}:\n${stated.text}`
          : `Copyright, as the font files state it:\n${fromFiles.join('\n') || '(none in the font files)'}`
    return `${name} (fonts/${family}/)\n${copyright}\nLicence: ${licence === 'MIT' ? 'MIT' : 'SIL Open Font License 1.1'}, as stated in ${source}.`
  })

  const rule = '-'.repeat(72)
  return [
    'Fonts bundled with Koinographa',
    '',
    'These fonts come with Excalidraw’s package (@excalidraw/excalidraw) and are',
    'shipped beside the board. Each is listed with the copyright its files state and',
    'its licence; the full texts of the licences follow.',
    '',
    ...sections.flatMap((s) => [rule, s, '']),
    rule,
    'SIL Open Font License, Version 1.1 (as carried in the Virgil font)',
    rule,
    ofl.trim(),
    '',
    rule,
    'MIT License (as carried in the Comic Shanns font)',
    rule,
    mit.trim(),
    '',
  ].join('\n')
}
