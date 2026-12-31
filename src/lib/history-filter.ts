import { BODY_GROUPS, groupShare } from './body-state'
import { isWorking, sessionTotals } from './stats'
import { type HistoryFilter, matchesTags, tagKey } from './tags'
import type { Exercise, Session } from './types'
import { workoutName } from './util'

/*
 * What the History tab shows of each workout, and what it can be found by: its name, its tags, the muscles it was for and
 * whether it set records. Two names (or tags, or muscles) find what has either; a name and a tag, what has both.
 */

export interface Past {
  s: Session
  name: string
  /** the groups (BODY_GROUPS) that at least one of its exercises is for */
  muscles: string[]
  /** sets that were records */
  records: number
  /** kg */
  volume: number
  duration: number
}

export function pastOf(s: Session, exById: Map<string, Exercise>, records: Map<string, unknown>): Past {
  const { volume, duration } = sessionTotals(s)
  const worked = new Set<string>()
  for (const e of s.entries) {
    const ex = exById.get(e.ex)
    if (ex && e.sets.some(isWorking)) for (const [g, share] of groupShare(ex)) if (share === 1) worked.add(g)
  }
  return {
    s,
    name: workoutName(s.name),
    muscles: BODY_GROUPS.map((g) => g.key).filter((g) => worked.has(g)),
    records: s.entries.reduce((n, e) => n + e.sets.filter((x) => records.has(x.id)).length, 0),
    volume,
    duration,
  }
}

const same = (a: string, b: string) => tagKey(a) === tagKey(b)

export const matches = (p: Past, f: HistoryFilter): boolean =>
  (!f.names.length || f.names.some((n) => same(n, p.name))) &&
  matchesTags(p.s, f.tags, f.mode) &&
  (!f.muscles.length || f.muscles.some((m) => p.muscles.includes(m))) &&
  (!f.records || p.records > 0)

export type Facet = 'names' | 'tags' | 'muscles'

/** What there is to choose from, and how many workouts have each: the ones with more go first, but muscles from head to toe. */
export function choices(all: Past[]): Record<Facet, { value: string; n: number }[]> {
  const count = (of: (p: Past) => string[]) => {
    const m = new Map<string, { value: string; n: number }>()
    for (const p of all)
      for (const value of of(p)) {
        const had = m.get(tagKey(value))
        if (had) had.n++
        else m.set(tagKey(value), { value, n: 1 })
      }
    return [...m.values()]
  }
  const byUse = (a: { value: string; n: number }, b: { value: string; n: number }) => b.n - a.n || a.value.localeCompare(b.value)
  const order = BODY_GROUPS.map((g) => g.key)
  return {
    names: count((p) => [p.name]).sort(byUse),
    tags: count((p) => p.s.tags ?? []).sort(byUse),
    muscles: count((p) => p.muscles).sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value)),
  }
}

/** Puts one in or takes it off. */
export const toggled = (list: string[], value: string): string[] => (list.some((x) => same(x, value)) ? list.filter((x) => !same(x, value)) : [...list, value])
