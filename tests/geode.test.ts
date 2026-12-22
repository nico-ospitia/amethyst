import { describe, expect, it } from 'vitest'
import { geodes, grown, pointsOf, POINTS } from '../src/lib/geode'
import type { Session } from '../src/lib/types'

const DAY = 86_400_000
const MONDAY = new Date(2026, 0, 5, 18).getTime()
const on = (week: number, day = 0): Session => ({ id: `${week}-${day}`, name: 'Workout', start: MONDAY + (week * 7 + day) * DAY, end: MONDAY + (week * 7 + day) * DAY + 3_600_000, entries: [] })

describe('the streak as a geode', () => {
  it('grows a point per week trained, however many workouts it had', () => {
    expect(geodes([], 1)).toEqual([])
    const g = geodes([on(0), on(0, 2), on(0, 6), on(1), on(2, 4)], 1)
    expect(g).toHaveLength(1)
    expect(g[0]).toMatchObject({ index: 0, weeks: 3 })
    expect(new Date(g[0].from).getDate()).toBe(5)
    expect(new Date(g[0].to).getDate()).toBe(19)
  })

  it('stops growing in a week without training, and goes on after it', () => {
    expect(geodes([on(0), on(1), on(5), on(6)], 1)[0].weeks).toBe(4)
  })

  it('is complete with 12 points; the next week starts another', () => {
    const year = Array.from({ length: 27 }, (_, i) => on(i + (i > 9 ? 3 : 0)))
    expect(geodes(year.slice(0, 12), 1).map((g) => g.weeks)).toEqual([12])
    expect(geodes(year.slice(0, 13), 1).map((g) => g.weeks)).toEqual([12, 1])
    expect(geodes([...year].reverse(), 1).map((g) => [g.index, g.weeks])).toEqual([[0, 12], [1, 12], [2, 3]])
  })

  it('leaves out the workout in progress', () => {
    expect(geodes([on(0), { ...on(1), end: undefined }], 1)[0].weeks).toBe(1)
  })

  it('shows every new point, and none of them ever shrinks', () => {
    for (let i = 0; i < POINTS; i++) {
      expect(grown(i, i)).toBe(0)
      expect(grown(i + 1, i)).toBeGreaterThan(0.4)
      for (let w = 1; w < POINTS; w++) expect(grown(w + 1, i)).toBeGreaterThanOrEqual(grown(w, i))
    }
    expect(grown(POINTS, 0)).toBe(1)
  })

  it('draws each geode its own way, the same every time', () => {
    expect(pointsOf(3)).toEqual(pointsOf(3))
    expect(pointsOf(0)).toHaveLength(POINTS)
    expect(pointsOf(1)[1].x).toBeLessThan(100)
    expect(pointsOf(0)[1].x).toBeGreaterThan(100)
    for (let n = 0; n < 12; n++) for (const p of pointsOf(n)) expect(p.length).toBeLessThan(188)
  })
})
