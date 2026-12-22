import { describe, expect, it } from 'vitest'
import { liquid } from '../src/lib/liquid'

const box = { x: 12, y: 700, w: 300, h: 64 }
const points = (css: string) => [...css.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g)].map((m) => [Number(m[1]), Number(m[2])])
/** share of the box that the polygon covers */
const share = (css: string) => {
  const p = points(css)
  let a = 0
  p.forEach(([x, y], i) => {
    const [u, v] = p[(i + 1) % p.length]
    a += x * v - u * y
  })
  return Math.abs(a) / 2 / (box.w * box.h)
}

describe('the liquid of the rest timer', () => {
  it('covers as much of the box as time is left, whichever way it is turned', () => {
    for (const turn of [0, 0.35, 0.7, 1]) {
      expect(share(liquid(box, 0, turn, 3, 1))).toBe(0)
      expect(share(liquid(box, 1, turn, 3, 1))).toBeCloseTo(1, 5)
    }
    for (const p of [0.1, 0.5, 0.9]) {
      expect(share(liquid(box, p, 0, 0, 0))).toBeCloseTo(p, 2)
      expect(share(liquid(box, p, 1, 0, 0))).toBeCloseTo(p, 2)
    }
  })
  it('drains from the right in the bar and from the top when it fills the screen', () => {
    const bar = points(liquid(box, 0.5, 0, 0, 0))
    expect(Math.min(...bar.map((p) => p[0]))).toBe(12)
    expect(Math.max(...bar.map((p) => p[0]))).toBe(162)
    const full = points(liquid(box, 0.5, 1, 0, 0))
    expect(Math.min(...full.map((p) => p[1]))).toBe(732)
    expect(Math.max(...full.map((p) => p[1]))).toBe(764)
  })
  it('waves stay small and move with time', () => {
    const a = points(liquid(box, 0.5, 0, 2, 0))
    const b = points(liquid(box, 0.5, 0, 2, 0.4))
    expect(a).not.toEqual(b)
    for (const [x] of [...a, ...b]) expect(x).toBeLessThan(162 + 3)
  })
})
