import { EQUIPMENT_ORDER } from './exercises'
import { MUSCLE_ORDER, muscleShare, muscleWork } from './muscles'
import { isWorking } from './stats'
import type { Exercise, Session, SetEntry } from './types'
import { startOfDay } from './util'

/*
 * How each muscle is doing right now, from the workouts logged: recovering (red and pumped on the 3D body),
 * ready to train again, or left alone for a week or more (it thins, exaggerated, as a nudge).
 *
 * Recovery. Every working set adds fatigue to the muscles it trains (primary 1, secondary ½), more for sets near
 * failure, and the fatigue fades exponentially. A muscle is ready once what's left falls under a threshold. The
 * constants put a usual session (about 4 hard sets for a muscle) at ~48 h, a long one (12 sets) at ~72 h and very
 * long or to-failure work at 80–90 h, in line with studies of how strength comes back after resistance training:
 *  - Morán-Navarro et al. 2017, Eur J Appl Physiol 117:2387 (PubMed 28965198): sets to failure slow recovery
 *    for 24–48 h compared with stopping short of failure.
 *  - Korak et al. 2015, Int J Exerc Sci 8:85: at 48 h most lifters were back within a rep of baseline, fewer
 *    after bench press (70 %) and deadlift (60 %); 72 h suggested for heavy multi-joint lifts.
 *  - Bartolomei et al. 2017 (PubMed 28447186): 8 × 10 left strength down at 72 h, 8 × 3 didn't.
 *  - MacDougall et al. 1995 (PubMed 8563679): muscle protein synthesis back near baseline ~36 h after heavy
 *    training in trained men.
 * Strength guidelines (ACSM, NSCA) also leave ~48 h between sessions for the same muscles. Muscles that work all
 * day (calves, abs, forearms) are given a slightly faster pace and the big muscles of squats and deadlifts a
 * slightly slower one.
 *
 * Thinning. Real muscle loss is small in the first 2–3 weeks without training; here a muscle starts to look
 * thinner after 7 days and is at its thinnest after 28, on purpose, as a reminder.
 */

const HOUR = 3_600_000
export const DAY = 24 * HOUR

/** Fatigue fades by e every TAU hours: 4 sets are ready after 48 h, 12 sets after 72 h. */
const TAU = 24 / Math.log(3)
/** Fatigue (in hard sets) under which a muscle is ready. */
const READY = 4 / 9
/** Full red and pump from this much fatigue (4 hard sets) down to READY. */
const FULL = 4

/** How fast a muscle recovers, as a factor on TAU. */
const PACE: Record<string, number> = {
  quadriceps: 1.15,
  glutes: 1.15,
  hamstrings: 1.15,
  'lower back': 1.15,
  chest: 1.05,
  lats: 1.05,
  'middle back': 1.05,
  calves: 0.8,
  abdominals: 0.8,
  obliques: 0.8,
  forearms: 0.8,
  neck: 0.8,
  shins: 0.8,
}

const tauOf = (m: string) => TAU * (PACE[m] ?? 1)

/** Starts thinning after this many days without training… */
export const THIN_FROM = 7
/** …and is at its thinnest after this many. */
export const THIN_FULL = 28

/**
 * How tiring a set is: one to failure (or RPE 10) counts almost double, an easy one less. The RPE, when given,
 * says how hard a normal set was; drop and failure sets count at least as their type.
 */
export function effort(s: SetEntry): number {
  const byType = s.type === 'f' ? 1.8 : s.type === 'd' ? 1.4 : 1
  if (s.rpe == null) return byType
  const byRpe = s.rpe >= 9.5 ? 1.8 : s.rpe >= 9 ? 1.4 : s.rpe >= 8 ? 1.15 : s.rpe >= 7 ? 0.9 : 0.7
  return Math.max(s.type === 'n' ? 0 : byType, byRpe)
}

/** Hard sets per muscle in one workout (primary 1, secondary ½, times effort). Warm-ups don't count. */
export function sessionDose(s: Session, exById: Map<string, Exercise>): Map<string, number> {
  const out = new Map<string, number>()
  for (const e of s.entries) {
    const ex = exById.get(e.ex)
    if (!ex) continue
    const sets = e.sets.filter(isWorking)
    if (!sets.length) continue
    const load = sets.reduce((a, st) => a + effort(st), 0)
    for (const [m, share] of muscleShare(ex)) out.set(m, (out.get(m) ?? 0) + load * share)
  }
  return out
}

export interface MuscleState {
  /** fatigue left, in hard sets */
  fatigue: number
  /** until it's ready again (0 = ready) */
  hoursLeft: number
  /** 0–1: how red and pumped it shows (1 = just trained hard, 0 = ready) */
  pump: number
  /** last time it got at least one hard set; null = not since the first workout logged */
  last: number | null
  /** days without training it (counted from the first workout logged if it never was) */
  days: number
  /** 0–1: how thin it shows (0 until day 7, 1 from day 28) */
  thin: number
}

export interface BodyState {
  now: number
  /** the first workout with sets; null when there's none yet */
  first: number | null
  muscles: Map<string, MuscleState>
}

/** Minor muscles: shown while they recover, but they don't thin and aren't asked for. */
export const MINOR = new Set(['neck', 'shins', 'hip flexors', 'adductors', 'abductors'])

/** How a muscle with this much fatigue is at `now`, last trained at `last` (`first`: the first workout logged). */
function muscleState(m: string, fatigue: number, last: number | null, first: number | null, now: number, canThin: boolean): MuscleState {
  const tired = fatigue > READY
  const hoursLeft = tired ? tauOf(m) * Math.log(fatigue / READY) : 0
  const pump = tired ? Math.min(1, Math.log(fatigue / READY) / Math.log(FULL / READY)) : 0
  const days = Math.max(0, (now - (last ?? first ?? now)) / DAY)
  const t = Math.min(1, Math.max(0, (days - THIN_FROM) / (THIN_FULL - THIN_FROM)))
  const thin = !canThin || MINOR.has(m) || tired ? 0 : 1 - (1 - t) * (1 - t)
  return { fatigue, hoursLeft, pump, last, days, thin }
}

/**
 * The state of every muscle at `now`: finished workouts count from when they ended, the one in progress as of now.
 * `thin: false` keeps untrained muscles at their normal size.
 */
export function bodyState(sessions: Session[], exById: Map<string, Exercise>, now = Date.now(), opts: { thin?: boolean } = {}): BodyState {
  const fatigue = new Map<string, number>()
  const last = new Map<string, number>()
  let first = Infinity
  for (const s of sessions) {
    const at = Math.min(s.end ?? now, now)
    if (s.start > now) continue
    const dose = sessionDose(s, exById)
    if (!dose.size) continue
    first = Math.min(first, s.start)
    for (const [m, d] of dose) {
      fatigue.set(m, (fatigue.get(m) ?? 0) + d * Math.exp(-(now - at) / HOUR / tauOf(m)))
      if (d >= 1) last.set(m, Math.max(last.get(m) ?? 0, at))
    }
  }
  const since = first < Infinity ? first : null
  const muscles = new Map(MUSCLE_ORDER.map((m) => [m as string, muscleState(m, fatigue.get(m) ?? 0, last.get(m) ?? null, since, now, opts.thin !== false)]))
  return { now, first: since, muscles }
}

/** The same body `hours` later if it only rests: its fatigue goes on fading at each muscle's pace. */
export function stateIn(state: BodyState, hours: number, opts: { thin?: boolean } = {}): BodyState {
  const now = state.now + hours * HOUR
  const muscles = new Map(
    [...state.muscles].map(([m, s]) => [m, muscleState(m, s.fatigue * Math.exp(-hours / tauOf(m)), s.last, state.first, now, opts.thin !== false)]),
  )
  return { now, first: state.first, muscles }
}

/** How the 3D body shows it: each muscle's pump (red, swollen) and, for those that thin, how thin. */
export function looksOf(state: BodyState): { pump: Map<string, number>; thin: Map<string, number> } {
  const pump = new Map<string, number>()
  const thin = new Map<string, number>()
  for (const [m, s] of state.muscles) {
    if (s.pump > 0) pump.set(m, s.pump)
    if (!MINOR.has(m)) thin.set(m, s.thin)
  }
  return { pump, thin }
}

// ------------------------------------------------------------------ muscle groups, as people talk about them
export interface Group {
  /** same keys as the exercise browser's muscle chips (for the labels) */
  key: string
  muscles: string[]
  minor?: boolean
}

export const BODY_GROUPS: Group[] = [
  { key: 'chest', muscles: ['chest'] },
  { key: 'back', muscles: ['lats', 'middle back'] },
  { key: 'traps', muscles: ['traps'] },
  { key: 'shoulders', muscles: ['front delts', 'side delts', 'rear delts'] },
  { key: 'biceps', muscles: ['biceps'] },
  { key: 'triceps', muscles: ['triceps'] },
  { key: 'forearms', muscles: ['forearms'] },
  { key: 'abs', muscles: ['abdominals', 'obliques'] },
  { key: 'lowerback', muscles: ['lower back'] },
  { key: 'glutes', muscles: ['glutes'] },
  { key: 'quads', muscles: ['quadriceps'] },
  { key: 'hamstrings', muscles: ['hamstrings'] },
  { key: 'calves', muscles: ['calves'] },
  { key: 'neck', muscles: ['neck'], minor: true },
  { key: 'shins', muscles: ['shins'], minor: true },
  { key: 'hipflexors', muscles: ['hip flexors'], minor: true },
  { key: 'adductors', muscles: ['adductors'], minor: true },
  { key: 'abductors', muscles: ['abductors'], minor: true },
]

export type Status = 'recovering' | 'ready' | 'due'

export interface GroupState {
  key: string
  minor: boolean
  /** recovering; ready; or due: not trained for THIN_FROM calendar days or more */
  status: Status
  /** until all its muscles are ready */
  hoursLeft: number
  /** days since any of its muscles was trained (from the first workout if never) */
  days: number
  /** the same in calendar days, as people count them: trained yesterday evening is 1 even 10 hours later */
  ago: number
  /** not trained since the first workout logged */
  never: boolean
  /** working sets in the last 14 days (its most worked muscle) */
  sets14: number
}

export function groupStates(state: BodyState, sessions: Session[], exById: Map<string, Exercise>): GroupState[] {
  const recent = muscleWork(sessions, exById, state.now - 14 * DAY, state.now + 1)
  return BODY_GROUPS.map((g) => {
    const ms = g.muscles.map((m) => state.muscles.get(m)!)
    const hoursLeft = Math.max(...ms.map((m) => m.hoursLeft))
    const days = Math.min(...ms.map((m) => m.days))
    const never = ms.every((m) => m.last == null)
    const since = Math.max(...ms.map((m) => m.last ?? 0)) || (state.first ?? state.now)
    const ago = Math.max(0, Math.round((startOfDay(state.now) - startOfDay(since)) / DAY))
    const sets14 = Math.max(...g.muscles.map((m) => recent.get(m) ?? 0))
    const status: Status = hoursLeft > 0 ? 'recovering' : !g.minor && state.first != null && ago >= THIN_FROM ? 'due' : 'ready'
    return { key: g.key, minor: !!g.minor, status, hoursLeft, days, ago, never, sets14 }
  })
}

// ------------------------------------------------------------------ what to train
/** Equipment presets for Settings. */
export const EQUIPMENT_PRESETS: { key: 'gym' | 'home' | 'none'; equipment: string[] | undefined }[] = [
  { key: 'gym', equipment: undefined },
  { key: 'home', equipment: ['dumbbell', 'band', 'pull-up bar'] },
  { key: 'none', equipment: [] },
]

/** Equipment one can say they have (bodyweight is always there). */
export const EQUIPMENT_CHOICES = EQUIPMENT_ORDER.filter((q) => !['bodyweight', 'foam roller', 'cardio machine', 'other'].includes(q))

/** Gear some exercises need that the data leaves out (it lists them as bodyweight). */
const GEAR: Record<string, string[]> = {
  'f:Chin-Up': ['pull-up bar'],
  'f:Gorilla_Chin_Crunch': ['pull-up bar'],
  'f:Hanging_Pike': ['pull-up bar'],
  'f:Scapular_Pull-Up': ['pull-up bar'],
  'f:V-Bar_Pullup': ['pull-up bar'],
  'f:Crunch_-_Legs_On_Exercise_Ball': ['swiss ball'],
  AB_WHEEL_ROLLOUT: ['other'],
  WRIST_ROLLER: ['other'],
  ROPE_CLIMB: ['other'],
  BACK_EXTENSION: ['machine'],
  LEG_EXTENSIONS: ['machine'],
  CHEST_PRESS: ['machine', 'dumbbell', 'barbell'],
  FLOOR_BENCH_PRESS: ['barbell', 'dumbbell'],
  PAUSED_BENCH_PRESS: ['barbell'],
  ROMANIAN_DEADLIFTS: ['barbell', 'dumbbell', 'kettlebell'],
  STRAIGHT_LEG_DEADLIFT: ['barbell', 'dumbbell', 'kettlebell'],
  BENT_OVER_ROW: ['barbell', 'dumbbell'],
  SEAL_ROW: ['barbell', 'dumbbell'],
  GORILLA_ROW: ['kettlebell', 'dumbbell'],
  JUMP_SHRUG: ['barbell', 'dumbbell'],
  INCLINE_REVERSE_FLY: ['dumbbell'],
  TWENTY_ONES_BICEP_CURL: ['barbell', 'ez bar', 'dumbbell'],
  THRUSTER: ['barbell', 'dumbbell', 'kettlebell'],
  LUNGE_AND_PRESS: ['dumbbell', 'kettlebell'],
  OVERHEAD_LUNGE: ['barbell', 'dumbbell', 'kettlebell', 'plate'],
  FLOOR_SEATED_SINGLE_ARM_SHOULDER_PRESS: ['dumbbell', 'kettlebell'],
  FLOOR_SEATED_DOUBLE_ARM_SHOULDER_PRESS: ['dumbbell', 'kettlebell'],
  WEIGHTED_DECLINE_CRUNCH: ['plate', 'dumbbell', 'medicine ball'],
  WEIGHTED_TOE_TAPS: ['plate', 'dumbbell', 'medicine ball'],
  'f:Close-Grip_Push-Up_off_of_a_Dumbbell': ['dumbbell'],
}

/**
 * Whether `ex` can be done with `equipment` (undefined = a full gym). Exercises listing several pieces take any
 * of them (e.g. a dumbbell or a kettlebell); ones listing none are only assumed in a full gym.
 */
export function doable(ex: Exercise, equipment?: string[]): boolean {
  if (equipment == null) return true
  const eq = GEAR[ex.id] ?? ex.eq
  return eq.some((q) => q === 'bodyweight' || equipment.includes(q))
}

const MAIN = BODY_GROUPS.filter((g) => !g.minor)

const shares = new WeakMap<Exercise, Map<string, number>>()

/** How much `ex` trains each main group: 1 as a primary muscle, ½ as a secondary one. */
export function groupShare(ex: Exercise): Map<string, number> {
  const known = shares.get(ex)
  if (known) return known
  const share = muscleShare(ex)
  const out = new Map<string, number>()
  for (const g of MAIN) {
    const v = Math.max(0, ...g.muscles.map((m) => share.get(m) ?? 0))
    if (v > 0) out.set(g.key, v)
  }
  shares.set(ex, out)
  return out
}

/**
 * Well-known exercises, suggested before the rest: the usual gym staples with every kind of equipment, so the
 * list reads like a coach's and not like the bottom of the database.
 */
export const STAPLES = new Set([
  // chest
  'BARBELL_BENCH_PRESS',
  'DUMBBELL_BENCH_PRESS',
  'INCLINE_DUMBBELL_BENCH_PRESS',
  'INCLINE_BARBELL_BENCH_PRESS',
  'PUSH_UP_GENERIC',
  'CHEST_DIP',
  'MACHINE_CHEST_PRESS',
  'CABLE_CROSSOVER',
  'DUMBBELL_FLYE',
  'PEC_DECK_BUTTERFLY',
  'f:Bench_Press_-_With_Bands',
  'f:Suspended_Push-Up',
  // back
  'PULL_UP_GENERIC',
  'CLOSE_GRIP_CHIN_UP',
  'LAT_PULLDOWN',
  'SEATED_CABLE_ROW',
  'BENT_OVER_BARBELL_ROW',
  'DUMBBELL_ROW',
  'INVERTED_ROW',
  'T_BAR_ROW',
  'MACHINE_SEATED_ROW',
  'KETTLEBELL_ROW',
  'SUSPENSION_LOW_ROW',
  'f:Band_Assisted_Pull-Up',
  // shoulders
  'f:Barbell_Shoulder_Press',
  'SEATED_DUMBBELL_SHOULDER_PRESS',
  'MACHINE_SEATED_SHOULDER_PRESS',
  'ARNOLD_PRESS',
  'PIKE_PUSH_UP',
  'LATERAL_RAISE_GENERIC',
  'CABLE_LATERAL_RAISE',
  'FACE_PULL',
  'DUMBBELL_REAR_DELT_FLY',
  'MACHINE_REAR_DELT_REVERSE_FLY',
  'BAND_PULLAPARTS',
  'f:Shoulder_Press_-_With_Bands',
  'f:Lateral_Raise_-_With_Bands',
  // traps
  'BARBELL_SHRUG',
  'DUMBBELL_SHRUG',
  'FARMERS_WALK',
  // biceps
  'BARBELL_BICEPS_CURL',
  'STANDING_DUMBBELL_BICEPS_CURL',
  'DUMBBELL_HAMMER_CURL',
  'STANDING_EZ_BAR_BICEPS_CURL',
  'CABLE_BICEPS_CURL',
  'EZ_BAR_PREACHER_CURL',
  'INCLINE_DUMBBELL_BICEPS_CURL',
  'KETTLEBELL_BICEPS_CURL',
  'SUSPENSION_BICEP_CURL',
  // triceps
  'CABLE_TRICEPS_PUSHDOWN',
  'SKULL_CRUSHER',
  'OVERHEAD_DUMBBELL_TRICEPS_EXTENSION',
  'CABLE_OVERHEAD_TRICEPS_EXTENSION',
  'CLOSE_GRIP_BARBELL_BENCH_PRESS',
  'TRICEP_DIP',
  'BENCH_DIP',
  'DIAMOND_PUSH_UP',
  'DUMBBELL_KICKBACK',
  'f:Band_Skull_Crusher',
  // forearms
  'BARBELL_WRIST_CURL',
  'DUMBBELL_WRIST_CURL',
  'BARBELL_REVERSE_WRIST_CURL',
  'DUMBBELL_REVERSE_WRIST_CURL',
  // abs
  'PLANK_GENERIC',
  'SIDE_PLANK',
  'CRUNCH',
  'CABLE_CRUNCH',
  'HANGING_KNEE_RAISE',
  'HANGING_LEG_RAISE',
  'AB_WHEEL_ROLLOUT',
  'RUSSIAN_TWIST',
  'BICYCLE_CRUNCH',
  'DEADBUG',
  'PALLOF_PRESS',
  'AB_CRUNCH_MACHINE',
  // lower back
  'BACK_EXTENSION',
  'SUPERMAN',
  'GOOD_MORNING',
  // glutes
  'BARBELL_HIP_THRUST',
  'GLUTE_BRIDGE',
  'SINGLE_LEG_GLUTE_BRIDGE',
  'CABLE_KICKBACK',
  'f:Pull_Through',
  'f:Hip_Lift_with_Band',
  'DUMBBELL_BULGARIAN_SPLIT_SQUATS',
  'DUMBBELL_REVERSE_LUNGE',
  'WALKING_LUNGE',
  'f:Dumbbell_Lunges',
  'STEP_UP',
  'KETTLEBELL_SWING',
  // quads
  'BARBELL_SQUAT',
  'BARBELL_FRONT_SQUAT',
  'GOBLET_SQUAT',
  'LEG_PRESS',
  'MACHINE_LEG_EXTENSION',
  'MACHINE_HACK_SQUAT',
  'SMITH_MACHINE_SQUAT',
  'DUMBBELL_SQUAT',
  'DUMBBELL_SPLIT_SQUAT',
  'AIR_SQUAT',
  'f:Squats_-_With_Bands',
  // hamstrings
  'BARBELL_DEADLIFT',
  'TRAP_BAR_DEADLIFT',
  'BARBELL_ROMANIAN_DEADLIFT',
  'f:Stiff-Legged_Dumbbell_Deadlift',
  'KETTLEBELL_DEADLIFT',
  'f:Lying_Leg_Curls',
  'MACHINE_LEG_CURL_SEATED',
  'NORDIC_CURL',
  'BANDED_HAMSTRING_CURL',
  'f:Ball_Leg_Curl',
  'f:Band_Good_Morning',
  // calves
  'STANDING_CALF_RAISE',
  'SEATED_CALF_RAISE',
  'MACHINE_CALF_PRESS',
  'SINGLE_LEG_STANDING_CALF_RAISE',
  'SINGLE_LEG_DUMBBELL_STANDING_CALF_RAISE',
  'f:Calf_Raises_-_With_Bands',
])

/** Training kinds that make sense to suggest; others (olympic lifts, plyometrics…) only if the person does them. */
const SUGGEST = new Set(['strength', 'powerlifting'])

export interface RecOptions {
  equipment?: string[]
  /** times each exercise was logged */
  used?: Map<string, number>
  /** not to suggest (swapped away) */
  skip?: Set<string>
  /** already in the workout: not suggested again, and the groups they train count as covered */
  have?: Exercise[]
  count?: number
}

/** How much each group needs training: 0 while it recovers, more the longer it waited and the less it got lately. */
export function needs(groups: GroupState[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const g of groups) {
    if (g.minor) continue
    out.set(g.key, g.status === 'recovering' ? 0 : 1 + Math.min(g.days, THIN_FULL) / 7 + Math.max(0, 1 - g.sets14 / 10))
  }
  return out
}

/** Needs once the exercises already in the workout are counted, as if they'd been suggested first. */
function needsWith(groups: GroupState[], o: RecOptions): Map<string, number> {
  const need = needs(groups)
  for (const ex of o.have ?? []) cover(need, ex)
  return need
}

/** Fewer needs for the groups `ex` trains: much less for its primary muscles, a bit for its secondary ones. */
function cover(need: Map<string, number>, ex: Exercise) {
  for (const [g, v] of groupShare(ex)) if (need.has(g)) need.set(g, need.get(g)! * (v >= 1 ? 0.15 : 0.6))
}

function candidates(exercises: Exercise[], o: RecOptions): Exercise[] {
  const have = new Set(o.have?.map((ex) => ex.id))
  return exercises.filter((ex) => {
    if (o.skip?.has(ex.id) || have.has(ex.id)) return false
    const known = (o.used?.get(ex.id) ?? 0) > 0
    if (!SUGGEST.has(ex.c) && !(known && ex.c !== 'stretching' && ex.c !== 'cardio')) return false
    // olympic lifts need coaching: some are filed as strength
    if (!known && ex.g === 'Olympic Lift') return false
    if (!known && !STAPLES.has(ex.id) && (ex.lvl === 'expert' || !ex.eq.length || ex.eq.includes('other'))) return false
    return doable(ex, o.equipment)
  })
}

/** How good a suggestion `ex` is in general: the person's own exercises first, then the staples. */
function quality(ex: Exercise, o: RecOptions): number {
  const used = o.used?.get(ex.id) ?? 0
  if (used) return 1.2 + 0.06 * Math.min(used, 5)
  return STAPLES.has(ex.id) ? 1 : ex.img ? 0.45 : 0.35
}

/**
 * How well `ex` fits: the needs of the groups it trains (primary muscles fully, secondary ones a little), so moves
 * that train several groups that need it come first. Never one that loads a recovering group as a primary muscle.
 */
function fit(ex: Exercise, need: Map<string, number>, recovering: Set<string>, o: RecOptions): number {
  const share = groupShare(ex)
  let score = 0
  let primary = false
  for (const [g, v] of share) {
    if (recovering.has(g)) {
      if (v >= 1) return -Infinity
      score -= 0.5
      continue
    }
    const n = need.get(g) ?? 0
    if (v >= 1 && n > 0) primary = true
    score += n * (v >= 1 ? 1 : 0.3)
  }
  return primary ? score * quality(ex, o) : -Infinity
}

/** The groups `ex` trains that need it, primary ones first. */
export function trainsFor(ex: Exercise, groups: GroupState[]): string[] {
  const ready = new Set(groups.filter((g) => !g.minor && g.status !== 'recovering').map((g) => g.key))
  return [...groupShare(ex)].filter(([g]) => ready.has(g)).sort((a, b) => b[1] - a[1]).map(([g]) => g)
}

/**
 * Exercises to do next, best first: several needy groups at once before single ones, one per movement, and fewer
 * for groups already covered by an earlier pick.
 */
export function recommend(groups: GroupState[], exercises: Exercise[], o: RecOptions = {}): Exercise[] {
  const need = needsWith(groups, o)
  const recovering = new Set(groups.filter((g) => !g.minor && g.status === 'recovering').map((g) => g.key))
  const pool = candidates(exercises, o)
  const out: Exercise[] = []
  const count = o.count ?? 5
  const primary = (ex: Exercise) => [...groupShare(ex)].filter(([, v]) => v >= 1).map(([g]) => g)
  // one exercise per movement and muscle: not a second squat for the quads, also when the workout has one
  const same = (ex: Exercise) => [...(o.have ?? []), ...out].some((p) => p.g === ex.g && primary(p).some((g) => primary(ex).includes(g)))
  while (out.length < count) {
    let best: Exercise | null = null
    let bestScore = 0
    for (const ex of pool) {
      if (out.includes(ex) || same(ex)) continue
      const s = fit(ex, need, recovering, o)
      if (s > bestScore) {
        best = ex
        bestScore = s
      }
    }
    if (!best) break
    out.push(best)
    cover(need, best)
  }
  return out
}

/**
 * Another exercise for the same groups as `ex` (its primary ones that need training), for "Swap": one that trains
 * at least half of them, the person's own and the staples first, any movement, not one already `shown` or skipped.
 */
export function alternative(ex: Exercise, groups: GroupState[], exercises: Exercise[], shown: Set<string>, o: RecOptions = {}): Exercise | null {
  const need = needsWith(groups, o)
  const recovering = new Set(groups.filter((g) => !g.minor && g.status === 'recovering').map((g) => g.key))
  const target = new Set([...groupShare(ex)].filter(([g, v]) => v >= 1 && (need.get(g) ?? 0) > 0).map(([g]) => g))
  if (!target.size) for (const [g, v] of groupShare(ex)) if (v >= 1) target.add(g)
  const least = Math.ceil(target.size / 2)
  let best: Exercise | null = null
  let bestScore = 0
  for (const c of candidates(exercises, o)) {
    if (c.id === ex.id || shown.has(c.id)) continue
    const share = groupShare(c)
    let hit = 0
    for (const g of target) if ((share.get(g) ?? 0) >= 1) hit++
    if (hit < least || fit(c, need, recovering, o) === -Infinity) continue
    // what it does for those groups counts; the rest of what it trains, a little
    let on = 0
    let off = 0
    for (const [g, v] of share) {
      const n = need.get(g) ?? 0
      if (target.has(g) && v >= 1) on += n
      else off += n * (v >= 1 ? 1 : 0.3)
    }
    const score = (on + 0.25 * off) * quality(c, o)
    if (score > bestScore) {
      best = c
      bestScore = score
    }
  }
  return best
}
