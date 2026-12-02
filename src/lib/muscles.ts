import { isWorking } from './stats'
import type { Exercise, Session } from './types'

/** Muscles shown on the body map, head to feet (same ids as the exercise data). */
export const MUSCLE_ORDER = [
  'neck',
  'traps',
  'front delts',
  'side delts',
  'rear delts',
  'chest',
  'biceps',
  'triceps',
  'forearms',
  'lats',
  'middle back',
  'lower back',
  'abdominals',
  'obliques',
  'hip flexors',
  'glutes',
  'abductors',
  'adductors',
  'quadriceps',
  'hamstrings',
  'calves',
  'shins',
] as const

/** Custom exercises made before the delts were split, and "full body" ones. */
const LEGACY: Record<string, string[]> = { shoulders: ['front delts', 'side delts'] }
const FULL_BODY = ['quadriceps', 'glutes', 'hamstrings', 'chest', 'lats', 'front delts', 'abdominals']

/** How much one set of the exercise works each muscle: primary 1, secondary ½. Stretches work nothing. */
export function muscleShare(ex: Exercise): Map<string, number> {
  const m = new Map<string, number>()
  if (ex.c === 'stretching') return m
  const add = (ids: string[], v: number) => {
    for (const id of ids) m.set(id, Math.max(m.get(id) ?? 0, v))
  }
  for (const id of ex.pm) add(id === 'full body' ? FULL_BODY : (LEGACY[id] ?? [id]), id === 'full body' ? 0.5 : 1)
  for (const id of ex.sm) add(id === 'full body' ? FULL_BODY : (LEGACY[id] ?? [id]), 0.5)
  return m
}

/** Working sets per muscle (primary = 1, secondary = ½) in finished sessions started in [from, to). */
export function muscleWork(sessions: Session[], exById: Map<string, Exercise>, from = 0, to = Infinity): Map<string, number> {
  const out = new Map<string, number>()
  for (const s of sessions) {
    if (!s.end || s.start < from || s.start >= to) continue
    for (const e of s.entries) {
      const ex = exById.get(e.ex)
      if (!ex) continue
      const n = e.sets.filter(isWorking).length
      if (!n) continue
      for (const [id, share] of muscleShare(ex)) out.set(id, (out.get(id) ?? 0) + n * share)
    }
  }
  return out
}

/** 0 = not worked, 1–4 = share of the most worked muscle (darker = more). */
export function muscleLevel(value: number, max: number): number {
  if (!value || !max) return 0
  return Math.min(4, Math.max(1, Math.ceil((value / max) * 4)))
}

/** "3", "2½", "½" */
export function fmtSets(v: number): string {
  const whole = Math.floor(v + 1e-9)
  const half = v - whole >= 0.25 && v - whole < 0.75
  const n = v - whole >= 0.75 ? whole + 1 : whole
  return half ? (n ? `${n}½` : '½') : String(n)
}
