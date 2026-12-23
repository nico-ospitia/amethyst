import { signal } from '@preact/signals'
import { getEx } from './exercises'
import { activeSession, deleteCustomExercise, deleteSession, editSession, history, routines, saveRoutine, sessions, upsertSession } from './state'
import { lastPerformance } from './stats'
import type { Entry, Routine, Session, SetEntry } from './types'
import { defaultWorkoutName, uid, workoutName } from './util'

export const emptySet = (type: SetEntry['type'] = 'n'): SetEntry => ({ id: uid(), type, done: false })

/**
 * Sets for a new entry. Without a target: the same sets as last time (warm-ups included), else a default.
 * With a target number of working sets (routines): last time's leading warm-ups + that many working sets,
 * so rows line up with last time's sets for the "previous" placeholders.
 * A two-dumbbell exercise keeps last time's choice of per dumbbell or both.
 */
export function newEntry(exId: string, workingSets?: number): Entry {
  const ex = getEx(exId)
  const last = lastPerformance(exId, sessions.value)
  let types: SetEntry['type'][]
  if (workingSets) {
    let warm = 0
    while (last && last.sets[warm]?.type === 'w') warm++
    types = [...Array(warm).fill('w'), ...Array(workingSets).fill('n')]
  } else if (last?.sets.length) {
    types = last.sets.slice(0, 12).map((s) => s.type)
  } else {
    types = Array(ex.t === 'dist' || ex.t === 'time' || ex.t === 'wdist' ? 1 : 3).fill('n')
  }
  // two-dumbbell exercises: weights per dumbbell or for both, the way it was logged last time
  return { id: uid(), ex: exId, ...(last?.both ? { both: true as const } : {}), sets: types.map((t) => emptySet(t)) }
}

/** Working sets to plan for an exercise in a routine: last time's count, else 3 (1 for cardio/holds). */
export function suggestedSets(exId: string): number {
  const last = lastPerformance(exId, sessions.value)
  const n = last?.sets.filter((s) => s.type !== 'w').length
  if (n) return Math.min(n, 10)
  const t = getEx(exId).t
  return t === 'dist' || t === 'time' || t === 'wdist' ? 1 : 3
}

/** The exercises of a routine, ready to be done. */
function entriesOf(r: Routine): Entry[] {
  const ssMap = new Map<string, string>()
  return r.items.map((it) => {
    const e = newEntry(it.ex, it.sets || undefined)
    if (it.ss) {
      if (!ssMap.has(it.ss)) ssMap.set(it.ss, uid())
      e.ss = ssMap.get(it.ss)
    }
    if (it.note) e.note = it.note
    if (it.reps) e.target = it.reps
    if (it.rest != null) e.rest = it.rest
    return e
  })
}

export function startWorkout(opts: { routine?: Routine; from?: Session } = {}): Session {
  const now = Date.now()
  let entries: Entry[] = []
  let name = defaultWorkoutName(now)
  if (opts.routine) {
    name = opts.routine.name
    entries = entriesOf(opts.routine)
    void saveRoutine({ ...opts.routine, lastUsed: now })
  } else if (opts.from) {
    name = opts.from.name
    const ssMap = new Map<string, string>()
    entries = opts.from.entries.map((src) => {
      const e = newEntry(src.ex, src.sets.filter((s) => s.done && s.type !== 'w').length || undefined)
      if (src.ss) {
        if (!ssMap.has(src.ss)) ssMap.set(src.ss, uid())
        e.ss = ssMap.get(src.ss)
      }
      if (src.target) e.target = src.target
      if (src.rest != null) e.rest = src.rest
      return e
    })
  }
  const tags = opts.routine?.tags ?? opts.from?.tags
  const s: Session = { id: uid(), name, start: now, entries, routineId: opts.routine?.id, ...(tags?.length ? { tags: [...tags] } : {}) }
  upsertSession(s, true)
  return s
}

/** A workout just started, with nothing in it yet, takes the exercises, the name and the tags of a routine. */
export function fillWorkout(id: string, r: Routine): void {
  editSession(
    id,
    (s) => {
      s.entries = entriesOf(r)
      // a name written by hand stays
      if (!s.name.trim() || workoutName(s.name) === defaultWorkoutName(s.start)) s.name = r.name
      s.routineId = r.id
      if (r.tags?.length) s.tags = [...new Set([...(s.tags ?? []), ...r.tags])]
    },
    true,
  )
  void saveRoutine({ ...r, lastUsed: Date.now() })
}

export function addExercises(sessionId: string, exIds: string[], asSuperset = false): void {
  editSession(sessionId, (s) => {
    const ss = asSuperset && exIds.length > 1 ? uid() : undefined
    for (const id of exIds) s.entries.push({ ...newEntry(id), ...(ss ? { ss } : {}) })
  })
}

// ------------------------------------------------------------------ supersets
type Linked = { ss?: string; rest?: number }

/** Link item `i` with the item after it; a superset can grow to any size and two supersets merge. */
export function linkWithNext<T extends Linked>(list: T[], i: number): void {
  const a = list[i]
  const b = list[i + 1]
  if (!a || !b) return
  const ss = a.ss ?? b.ss ?? uid()
  const old = b.ss
  a.ss = ss
  // bring b and the rest of b's superset along
  for (let k = i + 1; k < list.length && (k === i + 1 || (old && list[k].ss === old)); k++) list[k].ss = ss
  fixSupersets(list)
}

/** Split the whole superset that item `i` belongs to. */
export function ungroup<T extends Linked>(list: T[], i: number): void {
  const ss = list[i]?.ss
  if (!ss) return
  for (let k = i; k >= 0 && list[k].ss === ss; k--) delete list[k].ss
  for (let k = i + 1; k < list.length && list[k].ss === ss; k++) delete list[k].ss
  fixRests(list)
}

/** A superset without rest between its exercises rests after the last one, whichever it is now; alone, none goes without. */
function fixRests<T extends Linked>(list: T[]): void {
  for (const b of blocks(list)) {
    if (!b.some((x) => x.rest === 0)) continue
    const rest = Math.max(...b.map((x) => x.rest ?? 0))
    b.forEach((x, i) => {
      if (i < b.length - 1) x.rest = 0
      else if (rest) x.rest = rest
      else delete x.rest
    })
  }
}

/** Keep supersets consistent after moves and removals: no supersets of one, one id per run. */
export function fixSupersets<T extends Linked>(list: T[]): void {
  const seen = new Set<string>()
  for (let i = 0; i < list.length; ) {
    const ss = list[i].ss
    let j = i + 1
    while (ss && j < list.length && list[j].ss === ss) j++
    if (ss) {
      if (j - i === 1) delete list[i].ss
      else if (seen.has(ss)) {
        const fresh = uid()
        for (let k = i; k < j; k++) list[k].ss = fresh
      } else seen.add(ss)
    }
    i = j
  }
  fixRests(list)
}

/**
 * Move item `from` so that it ends up at `to`. Dropped between two exercises of a superset it joins them; taken away
 * from its own superset it leaves it.
 */
export function moveItem<T extends Linked>(list: T[], from: number, to: number): void {
  if (from === to || !list[from] || to < 0 || to >= list.length) return
  const [x] = list.splice(from, 1)
  list.splice(to, 0, x)
  const [before, after] = [list[to - 1]?.ss, list[to + 1]?.ss]
  if (before && before === after) x.ss = before
  else if (!x.ss || (x.ss !== before && x.ss !== after)) delete x.ss
  fixSupersets(list)
}

const hasValue = (s: SetEntry) => s.w != null || s.r != null || s.t != null || s.d != null

export function finishCheck(s: Session): { done: number; unchecked: number; empty: number } {
  let done = 0
  let unchecked = 0
  let empty = 0
  for (const e of s.entries)
    for (const set of e.sets) {
      if (set.done) done++
      else if (hasValue(set)) unchecked++
      else empty++
    }
  return { done, unchecked, empty }
}

/** Mark sets that have values as done, drop empty sets and exercises, and close the workout. */
function close(s: Session, end: number): void {
  for (const e of s.entries) {
    for (const set of e.sets)
      if (!set.done && hasValue(set)) {
        set.done = true
        set.at = end
      }
    e.sets = e.sets.filter((x) => x.done)
  }
  s.entries = s.entries.filter((e) => e.sets.length)
  fixSupersets(s.entries)
  s.end = end
}

export const finishWorkout = (id: string): void => editSession(id, (s) => close(s, Date.now()), true)

// ------------------------------------------------------------------ a friend's workout, copied
/** Deletes the exercises made for a copy that nothing uses. */
async function dropMade(made: string[]): Promise<void> {
  const used = new Set([...sessions.peek().flatMap((s) => s.entries), ...routines.peek().flatMap((r) => r.items)].map((e) => e.ex))
  for (const id of made) if (!used.has(id)) await deleteCustomExercise(id)
}

/** From here on it's one of mine: in the history, the records and what I share. */
export async function saveCopy(id: string): Promise<void> {
  const made = sessions.peek().find((s) => s.id === id)?.copy?.made ?? []
  editSession(
    id,
    (s) => {
      close(s, s.copy?.end ?? s.start)
      delete s.copy
    },
    true,
  )
  await dropMade(made)
}

export async function discardCopy(id: string): Promise<void> {
  const made = sessions.peek().find((s) => s.id === id)?.copy?.made ?? []
  await deleteSession(id)
  await dropMade(made)
}

export function routineFromSession(s: Session, name: string): Routine {
  const now = Date.now()
  const ss = new Map<string, string>()
  return {
    id: uid(),
    name,
    items: s.entries.map((e) => {
      if (e.ss && !ss.has(e.ss)) ss.set(e.ss, uid())
      return {
        id: uid(),
        ex: e.ex,
        sets: e.sets.filter((x) => x.type !== 'w').length || e.sets.length || 3,
        ss: e.ss ? ss.get(e.ss) : undefined,
        ...(e.target ? { reps: e.target } : {}),
        ...(e.rest != null ? { rest: e.rest } : {}),
      }
    }),
    created: now,
    updated: now,
  }
}

/** Superset blocks: runs of consecutive entries sharing `ss`. */
export function blocks<T extends { ss?: string }>(entries: T[]): T[][] {
  const out: T[][] = []
  for (const e of entries) {
    const last = out[out.length - 1]
    if (e.ss && last && last[0].ss === e.ss) last.push(e)
    else out.push([e])
  }
  return out
}

export const supersetLetter = (entries: { ss?: string }[], ss: string) => {
  const groups = [...new Set(entries.filter((e) => e.ss).map((e) => e.ss))]
  return String.fromCharCode(65 + Math.max(0, groups.indexOf(ss)))
}

export const lastWorkout = () => history.value[0]
export const isActive = (id: string) => activeSession.value?.id === id

/** Id of the workout that was just finished (the summary shows its celebration view). */
export const justFinished = signal<string | null>(null)
