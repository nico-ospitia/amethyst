import { describe, expect, it } from 'vitest'
import { readPhotos } from '../src/lib/friend-data'
import { cropSquare, firstCrop, keepIn, MAX_ZOOM, photoData, photoOf, photoWeight, readPhoto } from '../src/lib/photo'

const jpeg = (bytes: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, ...Array(bytes - 3).fill(5)]).toString('base64')}`

describe('profile photo', () => {
  it('starts as the largest square, over the middle when the picture is tall', () => {
    expect(cropSquare(firstCrop(4000, 3000), 4000, 3000)).toEqual({ x: 500, y: 0, side: 3000 })
    const tall = cropSquare(firstCrop(3000, 4000), 3000, 4000)
    expect(tall.side).toBe(3000)
    expect(tall.x).toBeCloseTo(0)
    expect(tall.y).toBeGreaterThan(0)
    expect(tall.y).toBeLessThan(500)
  })

  it('never leaves the picture, however it is moved or zoomed', () => {
    for (const [w, h] of [[4000, 3000], [300, 900], [500, 500]])
      for (const x of [-3, 0, 0.3, 1, 9])
        for (const zoom of [0.1, 1, 2.5, 80]) {
          const c = keepIn({ x, y: 1 - x, zoom }, w, h)
          const q = cropSquare(c, w, h)
          expect(c.zoom).toBeGreaterThanOrEqual(1)
          expect(c.zoom).toBeLessThanOrEqual(MAX_ZOOM)
          expect(q.x).toBeGreaterThanOrEqual(-1e-6)
          expect(q.y).toBeGreaterThanOrEqual(-1e-6)
          expect(q.x + q.side).toBeLessThanOrEqual(w + 1e-6)
          expect(q.y + q.side).toBeLessThanOrEqual(h + 1e-6)
        }
  })

  it('takes only small pictures that are all there', () => {
    const ok = jpeg(30_000)
    expect(readPhoto(ok)).toBe(ok)
    expect(photoWeight(ok)).toBeGreaterThan(29_990)
    expect(photoWeight(ok)).toBeLessThan(30_010)
    for (const bad of [undefined, null, 7, '', jpeg(60_000), 'https://example.com/me.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,"onerror=', 'data:text/html;base64,AAAA']) expect(readPhoto(bad)).toBeUndefined()
  })

  it('goes and comes back the same', () => {
    const [j, w] = [jpeg(900), `data:image/webp;base64,${Buffer.from('RIFF0000WEBPVP8 ').toString('base64')}`]
    for (const url of [j, w]) expect(photoOf(photoData(url))).toBe(url)
    expect(
      readPhotos([{ person: 3, v: 'ab', photo: photoData(j) }, { person: 4, v: 'cd' }, { person: 5, v: 'ef', photo: '<script>' }, { person: 'x', v: 'ab' }, { person: 6 }, null]),
    ).toEqual([{ person: 3, v: 'ab', url: j }, { person: 4, v: 'cd', url: undefined }, { person: 5, v: 'ef', url: undefined }])
    expect(readPhotos({ not: 'a list' })).toEqual([])
  })
})
