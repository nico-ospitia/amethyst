import { describe, expect, it } from 'vitest'
import { heatLabels, heatLevel, heatSteps, monthCells, trainingDays } from '../src/lib/calendar'
import type { Session } from '../src/lib/types'

const workout = (id: string, start: Date, sets: number, warmups = 0): Session => ({
  id,
  name: id,
  start: start.getTime(),
  end: start.getTime() + 3_600_000,
  entries: [
    {
      id: `${id}-e`,
      ex: 'BARBELL_BENCH_PRESS',
      sets: [
        ...Array.from({ length: warmups }, (_, i) => ({ id: `${id}-w${i}`, type: 'w' as const, w: 40, r: 10, done: true })),
        ...Array.from({ length: sets }, (_, i) => ({ id: `${id}-${i}`, type: 'n' as const, w: 80, r: 8, done: true })),
      ],
    },
  ],
})

describe('training calendar', () => {
  it('lays out a month in weeks starting on Monday or Sunday', () => {
    // November 2026 starts on a Sunday and has 30 days
    const mon = monthCells(2026, 10, 1)
    expect(mon).toHaveLength(42)
    expect(mon.slice(0, 6).every((c) => c === null)).toBe(true)
    expect(mon[6]).toBe(new Date(2026, 10, 1).getTime())
    expect(mon[35]).toBe(new Date(2026, 10, 30).getTime())
    expect(mon.slice(36).every((c) => c === null)).toBe(true)
    const sun = monthCells(2026, 10, 0)
    expect(sun).toHaveLength(35)
    expect(sun[0]).toBe(new Date(2026, 10, 1).getTime())
    // February 2027: Monday the 1st, 28 days, exactly four weeks
    expect(monthCells(2027, 1, 1)).toHaveLength(28)
  })

  it('adds up the working sets of each day and keeps its workouts in order', () => {
    const days = trainingDays([workout('evening', new Date(2026, 10, 24, 18, 10), 10, 2), workout('morning', new Date(2026, 10, 24, 7, 0), 1), workout('next', new Date(2026, 10, 25, 18), 13)])
    const d = days.get(new Date(2026, 10, 24).getTime())!
    expect(d.sets).toBe(11)
    expect(d.workouts.map((w) => w.id)).toEqual(['morning', 'evening'])
    expect(days.get(new Date(2026, 10, 25).getTime())!.sets).toBe(13)
    expect(days.size).toBe(2)
  })

  it('shades follow your own big days, not one marathon session', () => {
    // mostly 10–14 sets, the odd 1-set run, one 40-set day
    const sets = [...Array(16).fill(13), ...Array(16).fill(10), ...Array(16).fill(14), ...Array(4).fill(12), ...Array(4).fill(1), 40]
    const steps = heatSteps(sets)
    expect(steps).toEqual([4, 7, 11])
    expect(heatLabels(steps)).toEqual(['1–4', '5–7', '8–11', '12+'])
    expect([0, 1, 4, 5, 10, 11, 12, 14, 40].map((n) => heatLevel(n, steps))).toEqual([0, 1, 1, 2, 3, 3, 4, 4, 4])
  })

  it('a new user still gets four sensible shades', () => {
    expect(heatSteps([])).toEqual([2, 4, 6])
    expect(heatSteps([1, 1, 1])).toEqual([2, 4, 6])
    expect(heatLabels(heatSteps([3]))).toEqual(['1–2', '3–4', '5–6', '7+'])
    expect(heatLabels([1, 2, 3])).toEqual(['1', '2', '3', '4+'])
  })
})
