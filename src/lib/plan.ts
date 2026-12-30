import { gearOf, groupShare } from './body-state'
import { EQUIPMENT_LABEL, getEx } from './exercises'
import { msg, tr } from './i18n'
import { muscleShare } from './muscles'
import { DEFAULT_REST } from './rest'
import { routines, saveRoutine, sessions, settings } from './state'
import { type Focus, type Level, type Line, type Place, type Template, templateOf } from './templates'
import type { Exercise, Routine, RoutineItem, Tracking } from './types'
import { distUnit } from './units'
import { uid } from './util'
import { blocks } from './workout'

/*
 * What a routine asks for, read from its exercises, goals and rests: how long it takes, what it works, the equipment
 * and its level. And my own copy of one of the library (templates.ts), which never changes.
 */

export const PLACE_LABEL: Record<Place, string> = { home: msg('Home'), basic: msg('Basic gear'), gym: msg('Gym') }
/** Each kind is called by what it works. */
export const FOCUS_LABEL: Record<Focus, string> = {
  push: msg('Chest, shoulders, triceps'),
  pull: msg('Back and biceps'),
  legs: msg('Legs and glutes'),
  full: msg('Whole body'),
  core: msg('Abs and lower back'),
}
/** "Gym, level 2" */
export const templatePlace = (t: Template) => tr('{place}, level {n}', { place: tr(PLACE_LABEL[t.place]), n: t.level })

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
  return { id: uid(), name: tr(FOCUS_LABEL[t.focus]), items, from: t.id, created: now, updated: now }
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

// ------------------------------------------------------------------ what it works and how hard it is
/** Sets per muscle: 1 for the main ones of each exercise, ½ for the secondary. */
export function routineWork(items: Pick<RoutineItem, 'ex' | 'sets'>[]): Map<string, number> {
  const work = new Map<string, number>()
  for (const it of items) for (const [m, v] of muscleShare(getEx(it.ex))) work.set(m, (work.get(m) ?? 0) + v * it.sets)
  return work
}

/** The one of the library it's a copy of, while at least half of its exercises are still there. */
function originOf(r: Pick<Routine, 'items' | 'from'>): Template | undefined {
  const t = r.from ? templateOf(r.from) : undefined
  if (!t) return undefined
  const ids = new Set(linesOf(t).map((x) => x.line[0]))
  return r.items.filter((it) => ids.has(it.ex)).length * 2 >= ids.size ? t : undefined
}

/** The muscle groups each focus is for, as they're named in the filters. */
export const FOCUS_GROUPS: Record<Focus, string[]> = {
  legs: ['quads', 'glutes', 'hamstrings', 'calves'],
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['back', 'shoulders', 'biceps'],
  full: ['quads', 'glutes', 'chest', 'back', 'shoulders'],
  core: ['abs', 'lowerback'],
}

/** The muscle groups it's for: up to 5, the ones that get at least half as many sets as the first. */
export function mainGroups(r: Pick<Routine, 'items' | 'from'>): string[] {
  const from = originOf(r)
  if (from) return FOCUS_GROUPS[from.focus]
  const work = new Map<string, number>()
  for (const it of r.items) for (const [g, v] of groupShare(getEx(it.ex))) work.set(g, (work.get(g) ?? 0) + v * it.sets)
  const all = [...work].sort((a, b) => b[1] - a[1])
  return all.filter(([, n]) => n * 2 >= all[0][1]).slice(0, 5).map(([g]) => g)
}

/** The most sets of a level 1 and of a level 2: where the library's own are best told apart. */
const LEVEL_SETS = [12, 17]

/** Its level: the library's if it comes from there, or else what its sets and its hardest exercises say. */
export function levelOf(r: Pick<Routine, 'items' | 'from'>): Level {
  const from = originOf(r)
  if (from) return from.level
  const sets = r.items.reduce((n, it) => n + it.sets, 0)
  const level = 1 + LEVEL_SETS.filter((most) => sets > most).length + (r.items.some((it) => getEx(it.ex).lvl === 'expert') ? 1 : 0)
  return Math.min(level, 3) as Level
}

// ------------------------------------------------------------------ what it needs
/** At home there's no gym equipment: what each exercise of the library is done with there. */
const HOUSE: Record<string, string[]> = {
  REAR_LEG_RAISED_LUNGE: ['chair'],
  CHAIR_DIPS: ['chair'],
  SHOULDER_FOCUSED_PRESS_UP: ['chair'],
  SL_COPENHAGEN_PLANK: ['chair'],
  DECLINE_PUSH_UP: ['chair'],
  INCLINE_PUSH_UP: ['table'],
  INVERTED_ROW: ['table'],
  SLIDING_LEG_CURL: ['towel'],
  DOUBLE_LEG_CALF_RAISE_ON_STEP: ['step'],
  SINGLE_LEG_STANDING_CALF_RAISE: ['step'],
  STEP_UP_AND_KNEE_DRIVE: ['step'],
  MODIFIED_SHOULDER_FOCUSED_PRESS_UP: ['sofa'],
  NORDIC_CURL: ['sofa'],
  DRAGON_FLAG: ['sofa'],
  WALL_SLIDE: ['wall'],
  HANDSTAND_PUSH_UP: ['wall'],
  WALL_WALK: ['wall'],
  PISTOL_SQUAT: ['door'],
}

/** Everything a routine can ask for, in the order it's shown and with the names that EQUIPMENT_LABEL doesn't have (or has in the singular). */
const GEAR_LABEL: Record<string, string> = {
  dumbbell: msg('Dumbbells'),
  barbell: '',
  'ez bar': '',
  'trap bar': '',
  landmine: '',
  kettlebell: '',
  plate: msg('Plates'),
  bench: msg('Bench'),
  'incline bench': msg('Adjustable bench'),
  'decline bench': msg('Decline bench'),
  'preacher bench': msg('Preacher bench'),
  rack: msg('Rack'),
  'pull-up bar': '',
  'parallel bars': msg('Parallel bars'),
  rings: msg('Rings'),
  suspension: '',
  cable: msg('Cables'),
  machine: msg('Machines'),
  'smith machine': '',
  'cardio machine': '',
  box: msg('Box or step'),
  band: '',
  'medicine ball': '',
  'swiss ball': '',
  'ab wheel': msg('Ab wheel'),
  'wrist roller': msg('Wrist roller'),
  'climbing rope': msg('Climbing rope'),
  sandbag: '',
  sled: '',
  'foam roller': '',
  chair: msg('Chair'),
  table: msg('Table'),
  sofa: msg('Sofa'),
  step: msg('Step'),
  towel: msg('Towel'),
  wall: msg('Wall'),
  door: msg('Door frame'),
  other: msg('Other gear'),
}
const RANK = Object.keys(GEAR_LABEL)
const rank = (key: string) => (RANK.includes(key) ? RANK.indexOf(key) : RANK.length)

export const gearName = (key: string): string =>
  GEAR_LABEL[key] ? tr(GEAR_LABEL[key]) : (EQUIPMENT_LABEL[key]?.[settings.value.lang] ?? key)

/** Named in `nd`, they take the place of the exercise's equipment: dips are listed with the pull-up bar, the ab wheel with nothing. */
const INSTEAD = new Set(['parallel bars', 'rings', 'ab wheel', 'wrist roller', 'climbing rope'])
/** What comes with something else: a barbell has its plates, and an adjustable bench also lies flat. */
const COMES_WITH: Record<string, string[]> = { barbell: ['plate'], 'incline bench': ['bench'] }

/** What an exercise needs: for each thing, the ones that would do. */
function needsOf(ex: Exercise, home: boolean): string[][] {
  if (home && HOUSE[ex.id]) return HOUSE[ex.id].map((x) => [x])
  const extra = (ex.nd ?? []).map((x) => x.split('|'))
  const eq = gearOf(ex)
  return eq.includes('bodyweight') || !eq.length || extra.some(([x]) => INSTEAD.has(x)) ? extra : [eq, ...extra]
}

/** What a routine asks for: as few things as will do. When any of several would, one of mine, or else the most usual. */
export function gearFor(r: Pick<Routine, 'items' | 'from'>, mine = settings.value.equipment): string[] {
  const home = originOf(r)?.place === 'home'
  const needs = r.items.flatMap((it) => needsOf(getEx(it.ex), home))
  const got = new Set<string>()
  const has = (x: string) => got.has(x) || [...got].some((g) => COMES_WITH[g]?.includes(x))
  // first what nothing else can do
  for (const n of needs) if (n.length === 1) got.add(n[0])
  for (;;) {
    const times = new Map<string, number>()
    for (const n of needs) if (!n.some(has)) for (const x of n) times.set(x, (times.get(x) ?? 0) + 1)
    if (!times.size) break
    const own = (x: string) => (mine?.includes(x) ? 1 : 0)
    got.add([...times.keys()].sort((a, b) => own(b) - own(a) || times.get(b)! - times.get(a)! || rank(a) - rank(b))[0])
  }
  return [...got].filter((x) => ![...got].some((g) => COMES_WITH[g]?.includes(x))).sort((a, b) => rank(a) - rank(b))
}
