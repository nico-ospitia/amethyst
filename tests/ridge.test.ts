import { describe, expect, it } from 'vitest'
import { dayAt, FLOOR, heights, inView, months, spread, WORDS, worthOf } from '../src/lib/ridge'
import { emptyBests } from '../src/lib/stats'

const best = (o: Partial<ReturnType<typeof emptyBests>>) => ({ best: { ...emptyBests(), ...o } })

describe('what the days are compared by', () => {
  it('is the first thing that all of them have', () => {
    const [heavy, high, bare] = [best({ e1rm: 100, weight: 80, reps: 8 }), best({ weight: 60, reps: 15 }), best({ reps: 20 })]
    expect(worthOf('wr', [heavy, heavy])).toBe('e1rm')
    // 15 reps are too many to estimate one
    expect(worthOf('wr', [heavy, high])).toBe('weight')
    expect(worthOf('wr', [heavy, high, bare])).toBe('reps')
    expect(worthOf('assist', [best({ reps: 9, assist: 20 })])).toBe('reps')
    expect(worthOf('dist', [best({ dist: 400, time: 90 }), best({ time: 60 })])).toBe('time')
    expect(worthOf('wdist', [best({ weight: 24, dist: 30 })])).toBe('weight')
  })
})

describe('where the days go', () => {
  it('fills the card, but a few days stay together in its middle', () => {
    const many = spread(17, 358)
    expect([many.n, many.x0]).toEqual([17, 27])
    expect(many.x0 + 16 * many.step).toBeCloseTo(358 - 27)
    const two = spread(2, 358)
    expect([two.x0, two.x0 + two.step]).toEqual([156, 202])
    expect(spread(1, 358)).toEqual({ n: 1, step: 0, x0: 179 })
  })

  it('when they are too many, the last ones are in view and the finger finds the others', () => {
    const p = spread(130, 358)
    expect(p.n).toBe(34)
    const from = 130 - p.n
    expect(dayAt(p.x0, from, 130, p)).toBe(from)
    expect(dayAt(331, from, 130, p)).toBeCloseTo(129)
    // never past the ends
    expect(dayAt(-500, 0, 130, p)).toBe(0)
    expect(dayAt(900, from, 130, p)).toBe(129)
    // going to a day out of view brings it in, and no further
    expect([inView(5, from, p.n), inView(100, from, p.n), inView(129, 0, p.n)]).toEqual([5, from, 96])
    expect(dayAt(200, 0, 1, spread(1, 358))).toBe(0)
  })
})

describe('how tall they are', () => {
  const x = (n: number) => {
    const p = spread(n, 358)
    return Array.from({ length: n }, (_, i) => p.x0 + i * p.step)
  }

  it('goes with what was lifted, and a small step up looks like one', () => {
    const l = [60, 70, 80, 100]
    const h = heights(l, x(4))
    expect(h).toEqual([...h].sort((a, b) => a - b))
    const [a, b] = heights([99, 100], [300, 320])
    expect(a / b).toBeGreaterThan(0.95)
  })

  it('never reaches what is written on the card, whatever the history looks like', () => {
    for (const l of [[100], [100, 100, 100], [140, 120, 100, 80], [100, 60, 100, 60, 100, 60], Array.from({ length: 30 }, () => 90)]) {
      const at = x(l.length)
      heights(l, at).forEach((h, i) => {
        expect(h).toBeGreaterThan(50)
        if (at[i] < WORDS.width) expect(FLOOR - h).toBeGreaterThan(WORDS.bottom)
      })
    }
  })
})

describe('the months under them', () => {
  const day = (m: number, d: number, y = 2026) => new Date(y, m - 1, d, 18).getTime()
  const names = (l: { i: number; year: boolean }[]) => l.map((m) => `${m.i}${m.year ? '*' : ''}`).join()

  it('go where each one begins', () => {
    expect(names(months([day(8, 31), day(9, 7), day(9, 14), day(9, 21), day(10, 5), day(10, 12), day(11, 2)], 19))).toBe('1,4')
    expect(names(months([day(12, 1), day(12, 8)], 46))).toBe('0')
    expect(names(months([day(12, 1)], 0))).toBe('0')
  })

  it('leave out the ones that would be on top of another, and say the year when it changes', () => {
    const l = Array.from({ length: 24 }, (_, i) => day(3 + i, 10))
    const kept = months(l, 15)
    expect(kept.every((m, i) => !i || (m.i - kept[i - 1].i) * 15 >= 42)).toBe(true)
    expect(kept.filter((m) => m.year).map((m) => new Date(l[m.i]).getFullYear())).toEqual([2027, 2028])
  })
})
