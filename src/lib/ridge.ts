import { clamp } from './motion'
import type { Bests } from './stats'
import type { Tracking } from './types'

/*
 * The history of an exercise as a mountain range: every day is a crystal, as tall as its best. Here, what the days are
 * measured by and where each thing goes; components/ex-history.tsx draws it.
 */

export type Worth = 'e1rm' | 'weight' | 'reps' | 'time' | 'dist'
const BY: Record<Tracking, Worth[]> = {
  wr: ['e1rm', 'weight', 'reps'],
  reps: ['reps'],
  assist: ['reps'],
  time: ['time'],
  dist: ['dist', 'time'],
  wdist: ['weight', 'dist'],
}

/** What the days are compared by: the first that all of them have (one with sets of 15 has no estimated 1RM). */
export function worthOf(t: Tracking, days: { best: Bests }[]): Worth {
  return BY[t].find((k) => days.every((d) => d.best[k] > 0)) ?? BY[t].at(-1)!
}

/** The drawing, in px: the floor the crystals stand on, and how tall the lowest and the best are. */
export const FLOOR = 304
const LOW = 84
const TALL = 210
/** What's written on the card, at its top left: no crystal reaches it. */
export const WORDS = { width: 232, bottom: 120 }

/** From the edge of the card to the first and the last crystal; how close together they get, and how far apart. */
const MARGIN = 27
const CLOSE = 9
const APART = 46

/** Where the days go in a card that wide. When they don't all fit, `n` are in view and the rest are past its left edge. */
export function spread(days: number, width: number): { n: number; x0: number; step: number } {
  const room = Math.max(0, width - 2 * MARGIN)
  const n = Math.min(days, Math.floor(room / CLOSE) + 1)
  const step = n > 1 ? Math.min(APART, room / (n - 1)) : 0
  return { n, step, x0: (width - step * (n - 1)) / 2 }
}

/**
 * How tall each day is. The lowest still stands, and a small step up looks like one: against the best, not against the
 * worst. `x`: where each one stands, so that the ones under the words stay below them (all of them shrink alike).
 */
export function heights(values: number[], x: number[]): number[] {
  const hi = Math.max(...values)
  const lo = Math.min(...values, hi * 0.75)
  const all = values.map((v) => LOW + (TALL - LOW) * (hi > lo ? (v - lo) / (hi - lo) : 1))
  const under = Math.max(0, ...all.filter((_, i) => x[i] < WORDS.width))
  const k = Math.min(1, (FLOOR - WORDS.bottom - 8) / (under || 1))
  return all.map((h) => h * k)
}

/** The months under them: where each one begins, if there's room for its name. `year`: the first one of another year. */
export function months(dates: number[], step: number, room = 42): { i: number; year: boolean }[] {
  const of = (i: number) => {
    const d = new Date(dates[i])
    return d.getFullYear() * 12 + d.getMonth()
  }
  const begin = dates.map((_, i) => i).filter((i) => !i || of(i) !== of(i - 1))
  // the first one in view may have begun long before: the next one goes first
  if (begin.length > 1 && begin[1] * step < room) begin.shift()
  const out: { i: number; year: boolean }[] = []
  for (const i of begin) {
    const last = out.at(-1)
    if (last && (i - last.i) * step < room) continue
    out.push({ i, year: !!last && Math.floor(of(i) / 12) !== Math.floor(of(last.i) / 12) })
  }
  return out
}

/** The day under the finger (between two, 4.3), and the first one in view when it isn't where it was. */
export const dayAt = (px: number, from: number, days: number, { x0, step }: { x0: number; step: number }) => (step ? clamp(from + (px - x0) / step, 0, days - 1) : 0)
export const inView = (i: number, from: number, n: number) => clamp(from, i - n + 1, i)
