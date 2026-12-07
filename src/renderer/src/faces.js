// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The faces of the questions' and answers' text, Nunito and Cascadia, loaded
// from the app's own copy of Excalidraw's fonts before a board is read: text
// is laid out by measuring it, and Excalidraw loads a face only once the scene
// uses it, so text measured before then would be measured in a stand-in face
// and keep that size. Excalidraw names them "Nunito" and "Cascadia", and
// registers Nunito's faces at weight 500, in five parts by Unicode range. The
// files and ranges are those of Excalidraw 0.18.1 (its GOOGLE_FONTS_RANGES), so
// that text is measured in the glyphs it is drawn in, whatever its script.
const N = (key, unicodeRange) => ({ family: 'Nunito', file: `fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhd${key}.woff2`, descriptors: { weight: '500', unicodeRange } })
export const FACES = [
  N('Tk3j6zbXWjgevT5', 'U+0460-052F, U+1C80-1C88, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F'),
  N('TA3j6zbXWjgevT5', 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116'),
  N('Ts3j6zbXWjgevT5', 'U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB'),
  N('To3j6zbXWjgevT5', 'U+0100-02AF, U+0304, U+0308, U+0329, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF'),
  N('TQ3j6zbXWjgeg', 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+2074, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD'),
  { family: 'Cascadia', file: 'fonts/Cascadia/CascadiaCode-Regular.woff2', descriptors: {} },
]

// A face that does not load is left to Excalidraw, which draws a stand-in.
export async function loadFaces(base = window.EXCALIDRAW_ASSET_PATH) {
  await Promise.allSettled(
    FACES.map(async ({ family, file, descriptors }) => {
      const face = new FontFace(family, `url(${new URL(file, base).href})`, descriptors)
      await face.load()
      document.fonts.add(face)
    }),
  )
}
