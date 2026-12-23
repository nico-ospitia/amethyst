import { computed } from '@preact/signals'
import { allExercises } from './exercises'
import { msg } from './i18n'
import type { Entry, Exercise } from './types'

/**
 * Exercises done with a dumbbell (or kettlebell) in each hand. Their weight can be logged per dumbbell
 * (the default: what's written on one dumbbell) or for both together. Volume always counts both.
 */
export type Pair = 'dumbbell' | 'kettlebell'

// says it uses two, even when it is also single-leg (e.g. Single Leg Double Dumbbell Romanian Deadlifts)
const TWO = /\b(double|two[- ](arm|dumbbell|kettlebell)|alternat|see-?saw|farmer|rdl knee drive)/i
// one weight: one arm at a time, or one dumbbell held with both hands
const ONE =
  /\b(one|single)[- ](arm|hand|leg|dumbbell|kettlebell)|goblet|pullover|concentration|turkish get|halo|figure of 8|pass between|pass through|pirate ship|windmill|swing|side bend|russian twist|suitcase|hip thrust|sumo|pistol|bent press|leg-over|bottoms-up|box jump|calf raise on a dumbbell|lying (pro|supi)nation|^external rotation$|seated triceps press|overhead dumbbell triceps extension|bayesian|^dumbbell row$|^lunge and press$/i
// most kettlebell moves use one bell; these ones use two
const KB_TWO = /front racked|thruster|\bflyes?\b/i

/** Whether an exercise is done with a weight in each hand, and with what. */
export function pairOf(ex: Exercise): Pair | null {
  const db = ex.eq.includes('dumbbell')
  const kb = ex.eq.includes('kettlebell')
  if (!db && !kb) return null
  // the weight column must be the load itself (not added weight on a bodyweight move or assistance)
  if (ex.t !== 'wr' && ex.t !== 'time' && ex.t !== 'wdist') return null
  const name = ex.en
  // also done with a barbell, EZ bar or plate: only when the name says dumbbell or kettlebell
  if (ex.eq.some((q) => q !== 'dumbbell' && q !== 'kettlebell') && !/dumbbell|kettlebell/i.test(name)) return null
  // with either of them, the one in the name, or the one listed first
  const kind: Pair = db && !(kb && (/kettlebell/i.test(name) || ex.eq.indexOf('kettlebell') < ex.eq.indexOf('dumbbell'))) ? 'dumbbell' : 'kettlebell'
  if (TWO.test(name)) return kind
  if (ONE.test(name)) return null
  if (!db) return KB_TWO.test(name) ? kind : null
  return kind
}

/** Which exercises are pairs. Memos that compute loads depend on it: it changes when the exercise list loads or a custom exercise changes. */
export const pairs = computed(() => {
  const m = new Map<string, Pair>()
  for (const ex of allExercises.value) {
    const p = pairOf(ex)
    if (p) m.set(ex.id, p)
  }
  return m
})

export const pairFor = (exId: string): Pair | null => pairs.value.get(exId) ?? null

/**
 * How many times the logged weight goes into the total load: 2 for a two-dumbbell exercise logged
 * per dumbbell (also workouts from before the choice existed), otherwise 1.
 */
export const loadFactor = (e: Pick<Entry, 'ex' | 'both'>): 1 | 2 => (!e.both && pairFor(e.ex) ? 2 : 1)

/** English; shown with tr() */
export const PAIR_LABEL: Record<Pair, { one: string; both: string }> = {
  dumbbell: { one: msg('Per dumbbell'), both: msg('Both dumbbells') },
  kettlebell: { one: msg('Per kettlebell'), both: msg('Both kettlebells') },
}
