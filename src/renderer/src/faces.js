// SPDX-FileCopyrightText: 2026 Gary Frattarola <garyf@parkviewlab.ai>
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The faces of the questions' and answers' text, Nunito and Cascadia, loaded
// from the app's own copy of Excalidraw's fonts before a board is read: text
// is laid out by measuring it, and Excalidraw loads a face only once the scene
// uses it, so text measured before then would be measured in a stand-in face
// and keep that size. Excalidraw names them "Nunito" and "Cascadia", and
// registers Nunito's faces at weight 500. The files are those of Excalidraw
// 0.18.1; the Latin part of Nunito is the one loaded.
export const FACES = [
  { family: 'Nunito', file: 'fonts/Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhdTQ3j6zbXWjgeg.woff2', descriptors: { weight: '500' } },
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
