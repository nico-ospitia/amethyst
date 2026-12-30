import { doable, gearOf, type RecOptions, STAPLES } from './body-state'
import { ES } from './es'
import { getEx } from './exercises'
import { muscleShare } from './muscles'
import { pairFor } from './pairs'
import { linesOf } from './plan'
import { TEMPLATES } from './templates'
import type { Entry, Exercise, RoutineItem, SetEntry, Tracking } from './types'
import { uid } from './util'

/*
 * "Replace exercise": what works the same muscles, first with the same equipment, and the same sets for the new one.
 */

// ------------------------------------------------------------------ what else there is

/** Kinds of training one can be changed for: a lift is never changed for a stretch or a run. */
const LIFTS = ['strength', 'powerlifting']
const KIN: Record<string, string[]> = {
  strength: LIFTS,
  powerlifting: LIFTS,
  olympic: ['olympic', ...LIFTS],
  strongman: ['strongman', ...LIFTS],
  plyometrics: ['plyometrics', ...LIFTS],
}

/** How much it works each muscle; a stretch, how much it stretches it. */
const muscles = (ex: Exercise) => muscleShare({ ...ex, c: '' })

/** 1 when both work the same muscles just as much, 0 when they have none in common. */
function alike(a: Map<string, number>, b: Map<string, number>): number {
  let both = 0
  for (const [m, v] of a) both += v * (b.get(m) ?? 0)
  const size = (x: Map<string, number>) => Math.hypot(...x.values())
  return both ? both / (size(a) * size(b)) : 0
}

/** How alike two of them must be, and how many are suggested with the same equipment and with other. */
const ALIKE = 0.65
const SAME = 5
const OTHER = 6
/** …of these, with each kind of equipment. */
const EACH = 2

/** How well known it is: one the person does, then the usual ones, then Strava's, then the rest. */
const known = (ex: Exercise, used: boolean) => (used ? 1.5 : STAPLES.has(ex.id) ? 1.35 : ex.sx ? 1.1 : 1) * (ex.img ? 1 : 0.95)

const oneSided = (ex: Exercise) => /\b(single|one)[\s-](arm|leg|side)/i.test(ex.en)

/** What else works the muscles of `ex`, the most alike first: with its equipment, and with any other. */
export function similar(ex: Exercise, all: Exercise[], o: RecOptions = {}): { same: Exercise[]; other: Exercise[] } {
  const mine = muscles(ex)
  const main = [...mine].filter(([, v]) => v >= 1).map(([m]) => m)
  const kin = KIN[ex.c] ?? [ex.c]
  // of its equipment, what the person has
  const gear = gearOf(ex).filter((q) => q === 'bodyweight' || !o.equipment || o.equipment.includes(q))
  const found: { x: Exercise; score: number }[] = []
  for (const x of all) {
    if (x.id === ex.id || o.skip?.has(x.id) || !kin.includes(x.c) || !doable(x, o.equipment)) continue
    const its = muscles(x)
    const near = alike(mine, its)
    if (near < ALIKE || !main.some((m) => (its.get(m) ?? 0) >= 1)) continue
    const used = !!o.used?.get(x.id)
    // hard to learn, a whole kind ("Core", "Bench Press") or without saying what it takes: only if the person does it
    if (!used && ((x.lvl === 'expert' && ex.lvl !== 'expert') || (x.id.endsWith('_GENERIC') && !STAPLES.has(x.id)) || !gearOf(x).length)) continue
    let score = near * near * known(x, used)
    if (x.g !== ex.g) score *= 0.8
    if (x.c !== ex.c) score *= 0.9
    if (x.t !== ex.t) score *= 0.8
    if (oneSided(x) !== oneSided(ex)) score *= 0.85
    found.push({ x, score })
  }
  found.sort((a, b) => b.score - a.score)
  const same = found.filter(({ x }) => gearOf(x).some((q) => gear.includes(q)))
  const times = new Map<string, number>()
  const other = found.filter(({ x }) => {
    const q = gearOf(x)[0]
    if (gearOf(x).some((y) => gear.includes(y)) || (times.get(q) ?? 0) >= EACH) return false
    times.set(q, (times.get(q) ?? 0) + 1)
    return true
  })
  const best = (l: typeof found, n: number) => l.slice(0, n).map(({ x }) => x)
  return { same: best(same, SAME), other: best(other, OTHER) }
}

// ------------------------------------------------------------------ the same sets
type Value = 'w' | 'r' | 't' | 'd'

/** What a set has in each way of measuring; the last one is what it can't do without. */
export const VALUES: Record<Tracking, Value[]> = {
  wr: ['w', 'r'],
  reps: ['w', 'r'],
  assist: ['w', 'r'],
  time: ['w', 't'],
  dist: ['t', 'd'],
  wdist: ['w', 'd'],
}
const needed = (ex: Exercise) => VALUES[ex.t][1]

/** The sets of `from`, for `to`: all they have, or what still means something if they aren't measured the same way. */
function setsFor(sets: SetEntry[], from: Exercise, to: Exercise): SetEntry[] {
  if (from.t === to.t) return sets
  return sets.map(({ w: _, r, t, d, done, at, rpe, ...st }) => {
    // the weight goes: lifted, added or taken off, it isn't the same
    const had = { r, t, d }
    const now: SetEntry = { ...st, done: false }
    for (const k of VALUES[to.t]) if (k !== 'w' && had[k] != null) now[k] = had[k]
    return done && now[needed(to)] != null ? { ...now, done, at, rpe } : now
  })
}

let fromLibrary: Set<string> | undefined
/** A note that came with a routine of the library is about its exercise ("Under a sturdy table…"), so it goes with it. */
function isLibraryNote(note: string): boolean {
  fromLibrary ??= new Set(TEMPLATES.flatMap((t) => linesOf(t).flatMap(({ line }) => (line[4] ? [line[4], ES[line[4]]] : []))))
  return fromLibrary.has(note)
}

/** Another exercise in an item of a routine, with its sets, goal, rest and superset. */
export function replaceItem(it: RoutineItem, id: string): void {
  if (needed(getEx(it.ex)) !== needed(getEx(id))) delete it.reps
  if (it.note && isLibraryNote(it.note)) delete it.note
  it.ex = id
}

/**
 * Another exercise in place of one of a workout, with its sets, goal, rest and superset. `both` and `unit`: how its
 * weights were logged last time. `left`: only for the sets that aren't done; the ones done stay in the exercise they were
 * of, and the new one goes after it. Returns the id of the entry it's in.
 */
export function replaceEntry(entries: Entry[], entryId: string, id: string, o: { both?: boolean; unit?: Entry['unit']; left?: boolean } = {}): string | undefined {
  const i = entries.findIndex((x) => x.id === entryId)
  if (i < 0) return
  let e = entries[i]
  if (o.left) {
    const { note: _, ...rest } = e
    e = { ...rest, id: uid(), sets: e.sets.filter((x) => !x.done) }
    entries[i].sets = entries[i].sets.filter((x) => x.done)
    entries.splice(i + 1, 0, e)
  }
  const [from, to] = [getEx(e.ex), getEx(id)]
  e.sets = setsFor(e.sets, from, to)
  if (needed(from) !== needed(to)) delete e.target
  if (e.note && isLibraryNote(e.note)) delete e.note
  // a weight that's already there goes on being for one dumbbell, or for both, and in the unit it was typed in
  const typed = e.sets.some((x) => x.w != null)
  const both = pairFor(e.ex) && pairFor(id) && typed ? e.both : o.both
  if (both) e.both = true
  else delete e.both
  const unit = typed ? e.unit : o.unit
  if (unit) e.unit = unit
  else delete e.unit
  e.ex = id
  return e.id
}
