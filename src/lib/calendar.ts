import { sessionTotals } from './stats'
import type { Session } from './types'
import { startOfDay } from './util'

/** What happened on one day of the training calendar. */
export interface CalDay {
  /** working sets of all that day's workouts */
  sets: number
  /** in the order they were done */
  workouts: Session[]
}

/** Finished workouts by day (local midnight). */
export function trainingDays(sessions: Session[]): Map<number, CalDay> {
  const days = new Map<number, CalDay>()
  for (const s of sessions) {
    const d = startOfDay(s.start)
    const day = days.get(d) ?? { sets: 0, workouts: [] }
    day.sets += sessionTotals(s).sets
    day.workouts.push(s)
    days.set(d, day)
  }
  for (const day of days.values()) day.workouts.sort((a, b) => a.start - b.start)
  return days
}

/** A month laid out in weeks: each day as its local midnight, null for the blanks around it. */
export function monthCells(year: number, month: number, weekStart: 0 | 1): (number | null)[] {
  const lead = (new Date(year, month, 1).getDay() - weekStart + 7) % 7
  const cells: (number | null)[] = Array.from({ length: lead }, () => null)
  const days = new Date(year, month + 1, 0).getDate()
  for (let d = 1; d <= days; d++) cells.push(new Date(year, month, d).getTime())
  while (cells.length % 7) cells.push(null)
  return cells
}

export type HeatSteps = [number, number, number]

/**
 * Where the four shades of purple change, in sets per day: a quarter, half and three quarters of a big day
 * for you (90% of the days you trained had at most that many sets; at least 8). So the shades follow how you
 * train, and one marathon session doesn't make every other day look pale.
 */
export function heatSteps(daySets: number[]): HeatSteps {
  const v = daySets.filter((n) => n > 0).sort((a, b) => a - b)
  const big = Math.max(8, v.length ? v[Math.ceil(v.length * 0.9) - 1] : 0)
  const t1 = Math.max(1, Math.round(big / 4))
  const t2 = Math.max(t1 + 1, Math.round(big / 2))
  const t3 = Math.max(t2 + 1, Math.round((big * 3) / 4))
  return [t1, t2, t3]
}

/** 0 = no sets, 1–4 = the shade for that many sets. */
export const heatLevel = (sets: number, [t1, t2, t3]: HeatSteps): number => (sets <= 0 ? 0 : sets <= t1 ? 1 : sets <= t2 ? 2 : sets <= t3 ? 3 : 4)

/** The sets each shade stands for, for the legend: "1–4", "5–7", "8–11", "12+". */
export function heatLabels([t1, t2, t3]: HeatSteps): string[] {
  const span = (a: number, b: number) => (a === b ? String(a) : `${a}–${b}`)
  return [span(1, t1), span(t1 + 1, t2), span(t2 + 1, t3), `${t3 + 1}+`]
}
