import { msg } from './i18n'
import { loadFactor } from './pairs'
import type { Entry, Exercise, Session, SetEntry, Tracking } from './types'
import { addDays, startOfDay, startOfWeek } from './util'

/**
 * A done set that isn't a warm-up. Warm-ups never count as sets, toward records or for muscles,
 * but their weight × reps do count toward volume and reps (see sessionTotals).
 */
export const isWorking = (s: SetEntry) => s.done && s.type !== 'w'

/** Estimated one-rep max (Epley). Unreliable above 12 reps, so those return 0. */
export function e1rm(w?: number, r?: number): number {
  if (!w || !r || r < 1) return 0
  if (r === 1) return w
  if (r > 12) return 0
  return w * (1 + r / 30)
}

export const setVolume = (s: SetEntry) => (s.w && s.r ? s.w * s.r : 0)

/**
 * The set with its weight as the load it really was: ×2 for a two-dumbbell exercise logged per dumbbell
 * (k from loadFactor). Records and volume compare loads, so per dumbbell and both dumbbells agree.
 */
export const asLoad = (s: SetEntry, k: number): SetEntry => (k === 1 || s.w == null ? s : { ...s, w: s.w * k })

export type RecordKind = 'e1rm' | 'weight' | 'reps' | 'volume' | 'time' | 'dist' | 'assist'

export interface Bests {
  e1rm: number
  weight: number
  reps: number
  volume: number
  time: number
  dist: number
  /** lowest assistance used for an assisted movement (Infinity = none yet) */
  assist: number
}
export const emptyBests = (): Bests => ({ e1rm: 0, weight: 0, reps: 0, volume: 0, time: 0, dist: 0, assist: Infinity })

/** Which records matter for each kind of exercise. */
export function recordKinds(t: Tracking): RecordKind[] {
  switch (t) {
    case 'wr':
      return ['e1rm', 'weight', 'volume']
    case 'reps':
      return ['reps', 'weight']
    case 'time':
      return ['time', 'weight']
    case 'dist':
      return ['dist', 'time']
    case 'wdist':
      return ['weight', 'dist']
    case 'assist':
      return ['reps', 'assist']
  }
}

/** English; shown with tr() */
export const RECORD_LABEL: Record<RecordKind, string> = {
  e1rm: msg('Est. 1RM'),
  weight: msg('Heaviest'),
  reps: msg('Most reps'),
  volume: msg('Best set volume'),
  time: msg('Longest'),
  dist: msg('Longest distance'),
  assist: msg('Least assistance'),
}

function setValue(kind: RecordKind, s: SetEntry): number {
  switch (kind) {
    case 'e1rm':
      return e1rm(s.w, s.r)
    case 'weight':
      return s.w ?? 0
    case 'reps':
      return s.r ?? 0
    case 'volume':
      return setVolume(s)
    case 'time':
      return s.t ?? 0
    case 'dist':
      return s.d ?? 0
    case 'assist':
      return s.r ? (s.w ?? 0) : Infinity
  }
}

export function updateBests(b: Bests, s: SetEntry): void {
  b.e1rm = Math.max(b.e1rm, e1rm(s.w, s.r))
  b.weight = Math.max(b.weight, s.w ?? 0)
  b.reps = Math.max(b.reps, s.r ?? 0)
  b.volume = Math.max(b.volume, setVolume(s))
  b.time = Math.max(b.time, s.t ?? 0)
  b.dist = Math.max(b.dist, s.d ?? 0)
  if (s.r) b.assist = Math.min(b.assist, s.w ?? 0)
}

/** Records a set beats, compared with `prior` bests. A first-ever set is not a record. */
export function recordsBeaten(t: Tracking, s: SetEntry, prior: Bests, hasHistory: boolean): RecordKind[] {
  if (!hasHistory || !isWorking(s)) return []
  const out: RecordKind[] = []
  for (const k of recordKinds(t)) {
    const v = setValue(k, s)
    if (k === 'assist') {
      if (v !== Infinity && prior.assist !== Infinity && v < prior.assist) out.push(k)
    } else if (v > 0 && v > prior[k] + 1e-9) out.push(k)
  }
  return out
}

/** The set that says most about an exercise in a workout: the one worth most for its records. A warm-up only when there's nothing else. */
export function topSet(t: Tracking, sets: SetEntry[]): SetEntry | undefined {
  const done = sets.filter((s) => s.done)
  const from = done.some(isWorking) ? done.filter(isWorking) : done
  let best = from[0]
  for (const s of from.slice(1))
    for (const k of recordKinds(t)) {
      const more = (setValue(k, s) - setValue(k, best)) * (k === 'assist' ? -1 : 1)
      if (more > 1e-9) best = s
      if (Math.abs(more) > 1e-9) break
    }
  return best
}

/** Best values for an exercise across finished sessions (optionally excluding one), weights as loads (asLoad). */
export function bestsFor(exId: string, sessions: Session[], excludeId?: string): { bests: Bests; count: number } {
  const bests = emptyBests()
  let count = 0
  for (const s of sessions) {
    if (!s.end || s.id === excludeId) continue
    for (const e of s.entries) {
      if (e.ex !== exId) continue
      const k = loadFactor(e)
      for (const set of e.sets) {
        if (!isWorking(set)) continue
        updateBests(bests, asLoad(set, k))
        count++
      }
    }
  }
  return { bests, count }
}

/** Set ids that were records when they were done, for every finished session (chronological replay). */
export function recordSets(sessions: Session[], exById: Map<string, Exercise>): Map<string, RecordKind[]> {
  const out = new Map<string, RecordKind[]>()
  const running = new Map<string, Bests>()
  const seen = new Set<string>()
  const ordered = sessions.filter((s) => s.end).sort((a, b) => a.start - b.start)
  for (const s of ordered) {
    for (const e of s.entries) {
      const t = exById.get(e.ex)?.t ?? 'wr'
      let b = running.get(e.ex)
      if (!b) running.set(e.ex, (b = emptyBests()))
      const hadHistory = seen.has(e.ex)
      const before = { ...b }
      const k = loadFactor(e)
      for (const set of e.sets) {
        if (!isWorking(set)) continue
        const load = asLoad(set, k)
        const beaten = recordsBeaten(t, load, before, hadHistory)
        if (beaten.length) {
          out.set(set.id, beaten)
          // later sets in the same session must beat this one to count too
          updateBests(before, load)
        }
      }
      for (const set of e.sets) if (isWorking(set)) updateBests(b, asLoad(set, k))
      if (e.sets.some(isWorking)) seen.add(e.ex)
    }
  }
  return out
}

/** A set that is a record: of what, how much it is, and how much more than your best before this workout (0: nothing to compare). Weights as loads. */
export interface SetRecord {
  kind: RecordKind
  value: number
  gain: number
}

/**
 * The records among an exercise's sets in one workout, by set, against the `prior` bests: the same ones recordSets
 * will give once it's finished, so they can stay on their sets while you train.
 */
export function sessionRecords(s: Session, exId: string, t: Tracking, prior: Bests, hasHistory: boolean): Map<string, SetRecord> {
  const out = new Map<string, SetRecord>()
  const before = { ...prior }
  for (const e of s.entries) {
    if (e.ex !== exId) continue
    for (const set of e.sets) {
      if (!isWorking(set)) continue
      const load = asLoad(set, loadFactor(e))
      const [kind] = recordsBeaten(t, load, before, hasHistory)
      if (!kind) continue
      const value = setValue(kind, load)
      out.set(set.id, { kind, value, gain: prior[kind] > 0 && prior[kind] < Infinity ? Math.abs(value - prior[kind]) : 0 })
      // later sets must beat this one to count too
      updateBests(before, load)
    }
  }
  return out
}

export interface ExerciseSession {
  sessionId: string
  date: number
  /** working sets, weights as loads (asLoad): divide by loadFactor() to show them per dumbbell */
  sets: SetEntry[]
  /** exercise notes written in that workout */
  notes: string[]
  best: Bests
  volume: number
  reps: number
  time: number
  dist: number
}

/** Every finished session that included the exercise, newest first. */
export function exerciseHistory(exId: string, sessions: Session[]): ExerciseSession[] {
  const out: ExerciseSession[] = []
  for (const s of sessions) {
    if (!s.end) continue
    const entries = s.entries.filter((e) => e.ex === exId)
    const sets = entries.flatMap((e) => e.sets.filter(isWorking).map((x) => asLoad(x, loadFactor(e))))
    if (!sets.length) continue
    const notes = entries.map((e) => e.note).filter((n): n is string => !!n)
    const best = emptyBests()
    let volume = 0
    let reps = 0
    let time = 0
    let dist = 0
    for (const set of sets) {
      updateBests(best, set)
      time += set.t ?? 0
      dist += set.d ?? 0
    }
    // warm-ups add to the volume and reps too
    for (const e of entries)
      for (const set of e.sets)
        if (set.done) {
          volume += setVolume(set) * loadFactor(e)
          reps += set.r ?? 0
        }
    out.push({ sessionId: s.id, date: s.start, sets, notes, best, volume, reps, time, dist })
  }
  return out.sort((a, b) => b.date - a.date)
}

/**
 * The sets done the last time this exercise was trained (all set types, in order), and that time's
 * loadFactor: the sets are as logged then (per dumbbell or both, see pairs.ts).
 */
export function lastPerformance(exId: string, sessions: Session[], excludeId?: string): { date: number; sets: SetEntry[]; k: 1 | 2; both?: true; unit?: Entry['unit'] } | null {
  let best: Session | null = null
  for (const s of sessions) {
    if (!s.end || s.id === excludeId) continue
    if (!s.entries.some((e) => e.ex === exId && e.sets.some((x) => x.done))) continue
    if (!best || s.start > best.start) best = s
  }
  if (!best) return null
  const entries = best.entries.filter((e) => e.ex === exId && e.sets.some((x) => x.done))
  const k = loadFactor(entries[0])
  // a second entry of the exercise logged the other way: in the first one's terms
  const sets = entries.flatMap((e) => e.sets.filter((x) => x.done).map((x) => asLoad(x, loadFactor(e) / k)))
  const { both, unit } = entries[0]
  return { date: best.start, sets, k, ...(both ? { both } : {}), ...(unit ? { unit } : {}) }
}

/** How a set went against the one before it: better, the same or worse, and by how much of what (kg, reps, seconds or metres). */
export interface Change {
  way: 'up' | 'same' | 'down'
  of: 'w' | 'r' | 't' | 'd'
  by: number
}

/** What decides if a set was better when the weight is the same. */
const THEN: Record<Exclude<Tracking, 'dist'>, 'r' | 't' | 'd'> = { wr: 'r', reps: 'r', assist: 'r', time: 't', wdist: 'd' }

/** Null when they can't be compared: one has a weight (or a distance) and the other doesn't. */
export function setChange(t: Tracking, now: SetEntry, was: SetEntry): Change | null {
  // closer than what the app shows is the same: what's typed in pounds is saved in kilos
  const step = (of: Change['of'], a: number, b: number, less = false): Change => {
    const by = Math.abs(a - b)
    const near = of === 'd' && t === 'dist' ? 5 : of === 'w' || of === 'd' ? 0.05 : 0.5
    return by < near ? { way: 'same', of, by: 0 } : { way: a > b !== less ? 'up' : 'down', of, by }
  }
  if (t === 'dist') {
    const far = now.d != null && was.d != null ? step('d', now.d, was.d) : null
    if (far && far.way !== 'same') return far
    // the same way in less time is better; without distances, more time is
    return now.t != null && was.t != null ? step('t', now.t, was.t, !!far) : far
  }
  // the weight is optional in the moves done with the body
  if ((t === 'wr' || t === 'wdist') && (now.w == null) !== (was.w == null)) return null
  // the weight of an assisted move is help: less of it is better
  const heavy = step('w', now.w ?? 0, was.w ?? 0, t === 'assist')
  if (heavy.way !== 'same') return heavy
  const then = THEN[t]
  const [a, b] = [now[then], was[then]]
  return a != null && b != null ? step(then, a, b) : null
}

/**
 * Each exercise of a workout against the last time it was done before: when that was, and how each set went against the
 * one in its place (by id; one with none to compare isn't there), weights as this workout logs them. Warm-ups aren't
 * compared, and drop sets only with drop sets.
 */
export function againstLast(s: Session, sessions: Session[], exById: Map<string, Exercise>): Map<string, { date: number; sets: Map<string, Change> }> {
  const out = new Map<string, { date: number; sets: Map<string, Change> }>()
  const earlier = sessions.filter((x) => x.start < s.start)
  for (const id of new Set(s.entries.map((e) => e.ex))) {
    const last = lastPerformance(id, earlier, s.id)
    const ex = exById.get(id)
    if (!last || !ex) continue
    const drop = (x: SetEntry) => x.type === 'd'
    const [plain, drops] = [last.sets.filter((x) => isWorking(x) && !drop(x)), last.sets.filter(drop)]
    const sets = new Map<string, Change>()
    for (const e of s.entries)
      if (e.ex === id)
        for (const x of e.sets.filter(isWorking)) {
          const was = (drop(x) ? drops : plain).shift()
          const change = was && setChange(ex.t, x, asLoad(was, last.k / loadFactor(e)))
          if (change) sets.set(x.id, change)
        }
    out.set(id, { date: last.date, sets })
  }
  return out
}

/** The most recent note written for this exercise in a finished workout. */
export function lastNote(exId: string, sessions: Session[], excludeId?: string): { date: number; text: string } | null {
  let best: { date: number; text: string } | null = null
  for (const s of sessions) {
    if (!s.end || s.id === excludeId || (best && s.start <= best.date)) continue
    const note = s.entries.find((e) => e.ex === exId && e.note)?.note
    if (note) best = { date: s.start, text: note }
  }
  return best
}

export interface SessionTotals {
  exercises: number
  sets: number
  reps: number
  volume: number
  duration: number
}

/** What one exercise adds to its workout. A warm-up's weight and reps count toward volume and reps, but it isn't counted as a set. */
export function entryTotals(e: Entry): { sets: number; reps: number; volume: number; time: number; dist: number } {
  // both dumbbells of a two-dumbbell exercise logged per dumbbell
  const k = loadFactor(e)
  const sum = { sets: 0, reps: 0, volume: 0, time: 0, dist: 0 }
  for (const set of e.sets) {
    if (!set.done) continue
    if (set.type !== 'w') sum.sets++
    sum.reps += set.r ?? 0
    sum.volume += setVolume(set) * k
    sum.time += set.t ?? 0
    sum.dist += set.d ?? 0
  }
  return sum
}

export function sessionTotals(s: Session): SessionTotals {
  const each = s.entries.map(entryTotals)
  const sum = (key: 'sets' | 'reps' | 'volume') => each.reduce((n, e) => n + e[key], 0)
  return {
    exercises: each.filter((e) => e.sets).length,
    sets: sum('sets'),
    reps: sum('reps'),
    volume: sum('volume'),
    duration: (s.end ?? Date.now()) - s.start,
  }
}

export interface WeekStat {
  week: number
  workouts: number
  sets: number
  volume: number
  duration: number
}

/** Continuous weekly buckets from the week containing `from` to the week containing `to`. */
export function weeklyStats(sessions: Session[], weekStart: 0 | 1, from: number, to: number): WeekStat[] {
  const first = startOfWeek(from, weekStart)
  const last = startOfWeek(to, weekStart)
  const weeks: WeekStat[] = []
  const byWeek = new Map<number, WeekStat>()
  for (let w = first; w <= last; w = addDays(w, 7)) {
    const ws = { week: w, workouts: 0, sets: 0, volume: 0, duration: 0 }
    weeks.push(ws)
    byWeek.set(w, ws)
  }
  for (const s of sessions) {
    if (!s.end || s.start < first || s.start > addDays(last, 7)) continue
    const ws = byWeek.get(startOfWeek(s.start, weekStart))
    if (!ws) continue
    const t = sessionTotals(s)
    ws.workouts++
    ws.sets += t.sets
    ws.volume += t.volume
    ws.duration += t.duration
  }
  return weeks
}

/** Consecutive weeks with at least one workout, counting back from this week (or last week). */
export function weekStreak(sessions: Session[], weekStart: 0 | 1, now = Date.now()): number {
  const weeks = new Set(sessions.filter((s) => s.end).map((s) => startOfWeek(s.start, weekStart)))
  let w = startOfWeek(now, weekStart)
  if (!weeks.has(w)) w = addDays(w, -7)
  let n = 0
  while (weeks.has(w)) {
    n++
    w = addDays(w, -7)
  }
  return n
}

/** Workouts per calendar day (start of day → count). */
export function dayCounts(sessions: Session[]): Map<number, number> {
  const m = new Map<number, number>()
  for (const s of sessions) if (s.end) m.set(startOfDay(s.start), (m.get(startOfDay(s.start)) ?? 0) + 1)
  return m
}
