import { afterEach, describe, expect, it, vi } from 'vitest'
import { bodyAt, countAt, Finale, recordAt } from '../src/lib/finale'

describe('the end of a workout', () => {
  afterEach(() => vi.restoreAllMocks())

  it('starts untrained and at zero, and ends on the workout as it stays', () => {
    expect(bodyAt(0)).toEqual({ amount: 0, angle: -0.75, glow: 0 })
    expect(countAt(0)).toBe(0)
    const end = bodyAt(4.4)
    expect(end.amount).toBe(1)
    expect(end.angle).toBeCloseTo(0.5)
    expect(end.glow).toBe(0)
    expect(countAt(4.4)).toBe(1)
    // a little too big for a moment, never smaller than untrained
    const amounts = Array.from({ length: 45 }, (_, i) => bodyAt(i / 10).amount)
    expect(Math.max(...amounts)).toBeGreaterThan(1.02)
    expect(Math.max(...amounts)).toBeLessThan(1.15)
    expect(Math.min(...amounts)).toBeGreaterThanOrEqual(0)
  })

  it('lands every record within three seconds, one after the other', () => {
    for (const n of [1, 2, 9, 40]) {
      const at = Array.from({ length: n }, (_, i) => recordAt(i, n))
      expect(at[0]).toBe(2)
      expect(at.every((x, i) => !i || x > at[i - 1])).toBe(true)
      expect(at[n - 1]).toBeLessThan(3)
    }
  })

  it('waits for the body, and a tap plays the rest in a moment', () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const f = new Finale()
    now += 5000
    expect(f.t).toBe(0)
    f.start()
    now += 600
    expect(f.t).toBeCloseTo(0.6)
    f.start() // already going
    expect(f.t).toBeCloseTo(0.6)
    f.hurry()
    now += 300
    expect(f.over).toBe(true)
  })
})
