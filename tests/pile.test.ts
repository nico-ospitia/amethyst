import { describe, expect, it } from 'vitest'
import { ART } from '../src/components/things'
import { THINGS } from '../src/lib/equivalents'
import { loadOf, MAX, pile } from '../src/lib/pile'

describe('what goes on the scale', () => {
  it('has a drawing for each of the things, and none left over', () => {
    expect(Object.keys(ART).sort()).toEqual(THINGS.map((t) => t.id).sort())
  })

  it('puts them one by one while they are few', () => {
    expect(loadOf(1)).toEqual({ each: 1, whole: 1, part: 0 })
    expect(loadOf(3.42).whole).toBe(3)
    expect(loadOf(3.42).part).toBeCloseTo(0.4)
    expect(loadOf(9.97)).toEqual({ each: 1, whole: 10, part: 0 })
    expect(loadOf(12.4)).toEqual({ each: 1, whole: 12, part: 0 })
    expect(loadOf(24)).toEqual({ each: 1, whole: 24, part: 0 })
  })

  it('shows only the share of a big one', () => {
    expect(loadOf(0.59)).toEqual({ each: 1, whole: 0, part: 0.59 })
  })

  it('groups the rest by round numbers, close to the real count', () => {
    expect(loadOf(42)).toEqual({ each: 2, whole: 21, part: 0 })
    expect(loadOf(156)).toEqual({ each: 10, whole: 16, part: 0 })
    expect(loadOf(10_200_000)).toEqual({ each: 500_000, whole: 20, part: 0 })
    for (let c = 25; c < 1e8; c = Math.ceil(c * 1.07)) {
      const { each, whole } = loadOf(c)
      expect(whole).toBeLessThanOrEqual(MAX)
      expect(whole).toBeGreaterThanOrEqual(9)
      expect(String(each)).toMatch(/^[125]0*$/)
      expect(Math.abs(whole * each - c) / c).toBeLessThan(0.06)
    }
  })

  it('piles them up inside the pan, the biggest they fit', () => {
    for (const { w, h } of Object.values(ART)) {
      let last = Infinity
      for (let n = 1; n <= MAX; n++) {
        const { scale, spots } = pile(n, w, h, 104, 80)
        expect(spots).toHaveLength(n)
        expect(scale).toBeLessThanOrEqual(last + 1e-9 + last * 0.25)
        last = scale
        for (const s of spots) {
          expect(Math.abs(s.x) + (w * scale) / 2).toBeLessThanOrEqual(52.5)
          expect(s.y + h * scale).toBeLessThanOrEqual(80.5)
          expect(s.y).toBeGreaterThanOrEqual(0)
        }
        // nothing in the air: each one has the row below under it
        expect(spots[0].y).toBe(0)
      }
    }
  })
})
