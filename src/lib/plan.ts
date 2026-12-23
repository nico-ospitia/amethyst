import { getEx } from './exercises'
import { msg, tr } from './i18n'
import { DEFAULT_REST } from './rest'
import { routines, saveRoutine, sessions, settings } from './state'
import type { Focus, Line, Place, Template } from './templates'
import type { Routine, RoutineItem, Tracking } from './types'
import { distUnit } from './units'
import { uid } from './util'
import { blocks } from './workout'

/*
 * What a routine asks for, read from its goals and rests: how long it takes, and my own copy of one of the library
 * (templates.ts), which never changes.
 */

export const PLACE_LABEL: Record<Place, string> = { home: msg('Home'), basic: msg('Basic gear'), gym: msg('Gym') }
export const FOCUS_LABEL: Record<Focus, string> = { legs: msg('Legs'), push: msg('Push'), pull: msg('Pull'), full: msg('Full body'), core: msg('Core') }

/** "Push 2 · Gym" */
export const templateName = (t: Template) => tr('{focus} {level} · {place}', { focus: tr(FOCUS_LABEL[t.focus]), level: t.level, place: tr(PLACE_LABEL[t.place]) })

// ------------------------------------------------------------------ goals
export interface Goal {
  lo: number
  hi: number
  /** reps, seconds or metres */
  of: 'r' | 's' | 'm'
  /** for each side */
  side: boolean
}

const OF: Partial<Record<Tracking, Goal['of']>> = { time: 's', wdist: 'm', dist: 'm' }

/** Reads a goal of the library ("8-12/side", "20-40s") or one written by hand ("8–12 each side", "0:30"). */
export function readGoal(text: string | undefined, t: Tracking): Goal | null {
  if (!text) return null
  const n = [...text.replace(/(\d+):(\d\d)/g, (_, m: string, s: string) => String(+m * 60 + +s)).matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => parseFloat(m[0].replace(',', '.')))
  if (!n.length) return null
  const [lo, hi = lo] = n
  return { lo: Math.min(lo, hi), hi: Math.max(lo, hi), of: OF[t] ?? 'r', side: /\/\s*side|(?:each|per) (?:side|leg|arm)|(?:cada|por) (?:lado|pierna|brazo)/i.test(text) }
}

/** A goal of the library as it's shown: "8–12", "20–40 s", "20–30 m each side". */
export function goalText(line: Line): string {
  const t = getEx(line[0]).t
  const g = readGoal(line[2], t)!
  const n = g.lo === g.hi ? String(g.lo) : `${g.lo}–${g.hi}`
  // metres and yards are near enough for a goal
  const what = g.of === 's' ? `${n} s` : g.of === 'm' ? `${n} ${distUnit(settings.value.units, 'wdist')}` : n
  return g.side ? tr('{n} each side', { n: what }) : what
}

// ------------------------------------------------------------------ copies
/** Its exercises one after the other, each with the number of the superset it's in. */
export const linesOf = (t: Template): { line: Line; group?: number }[] =>
  t.lines.flatMap((x, i) => (Array.isArray(x[0]) ? (x as Line[]).map((line) => ({ line, group: i })) : [{ line: x as Line }]))

/** A copy of mine of a routine of the library, in the app's language, not saved yet. */
export function routineOf(t: Template): Routine {
  const now = Date.now()
  const groups = new Map<number, string>()
  const items = linesOf(t).map(({ line, group }): RoutineItem => {
    const [ex, sets, , rest, note] = line
    if (group != null && !groups.has(group)) groups.set(group, uid())
    return { id: uid(), ex, sets, reps: goalText(line), rest, ...(group != null ? { ss: groups.get(group) } : {}), ...(note ? { note: tr(note) } : {}) }
  })
  return { id: uid(), name: templateName(t), items, from: t.id, created: now, updated: now }
}

/** What makes a routine what it is, whatever the language it was copied in. */
const gist = (items: RoutineItem[]) =>
  JSON.stringify(blocks(items).map((b) => b.map((it) => [it.ex, it.sets, it.rest, ...(it.reps?.match(/\d+/g) ?? [])])))

/** The copy I have of it, if I haven't changed it. */
export const copyOf = (t: Template): Routine | undefined => {
  const like = gist(routineOf(t).items)
  return routines.value.find((r) => r.from === t.id && gist(r.items) === like)
}

/** My copy of it, to do it or change it: a new one, unless I already have it as it came. */
export async function takeCopy(t: Template): Promise<Routine> {
  const have = copyOf(t)
  if (have) return have
  const copy = routineOf(t)
  const taken = new Set(routines.value.map((r) => r.name))
  const name = copy.name
  for (let n = 2; taken.has(copy.name); n++) copy.name = `${name} (${n})`
  await saveRoutine(copy)
  return copy
}

// ------------------------------------------------------------------ how long it takes
/** Seconds: a rep, getting each exercise ready, and a hold or a walk nobody set a goal for. */
const REP = 3.5
const SETUP = 60
const HOLD = 30
/** …and what counts as distance and has no goal: a run, a ride. */
const CARDIO = 20 * 60

/** The seconds one set takes, without its rest. */
function setSeconds(it: RoutineItem): number {
  const { t } = getEx(it.ex)
  const g = readGoal(it.reps, t)
  if (t === 'dist') return CARDIO
  if (!g) return t === 'time' ? HOLD : t === 'wdist' ? HOLD : 10 * REP
  // loaded, one walks about a metre a second
  return ((g.lo + g.hi) / 2) * (g.of === 'r' ? REP : 1) * (g.side ? 2 : 1)
}

/** The rest after each set of an exercise, as in Settings if it has none of its own. */
export const restOf = (it: Pick<RoutineItem, 'rest'>) => it.rest ?? settings.value.restSecs ?? DEFAULT_REST

/** Minutes a routine takes, from its sets, its goals and its rests (with the timer off, the usual rest). */
export function planMinutes(items: RoutineItem[]): number {
  let secs = 0
  for (const b of blocks(items)) {
    b.forEach((it, i) => {
      // a superset rests after its last exercise, unless it says otherwise
      const rest = it.rest ?? (i < b.length - 1 ? 0 : restOf(it) || DEFAULT_REST)
      secs += SETUP + it.sets * (setSeconds(it) + rest)
    })
  }
  return secs / 60
}

/** How many of the last times count, and from how many on they say more than the plan. */
const LAST = 5
const ENOUGH = 2

/** About how many minutes a routine takes: what the last times took, or else what it adds up to. To the nearest 5. */
export function routineMinutes(r: Pick<Routine, 'id' | 'items'>): number {
  const took = sessions.value
    .filter((s) => s.routineId === r.id && s.end)
    .sort((a, b) => b.start - a.start)
    .slice(0, LAST)
    .map((s) => (s.end! - s.start) / 60_000)
    .sort((a, b) => a - b)
  const min = took.length >= ENOUGH ? took[took.length >> 1] : planMinutes(r.items)
  return Math.max(5, Math.round(min / 5) * 5)
}
