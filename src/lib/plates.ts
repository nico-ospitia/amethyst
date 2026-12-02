/** Plate maths for loading a barbell. Works in whatever unit the gym's plates use (kg or lb). */

export type PlateUnit = 'kg' | 'lb'

export interface PlateSetup {
  bar: number
  /** plate sizes this gym has (any number of each) */
  plates: number[]
  /** weight of ONE collar/clip (0 = none) */
  collar: number
}

export const PLATE_OPTIONS: Record<PlateUnit, number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5, 0.25],
  lb: [55, 45, 35, 25, 10, 5, 2.5, 1.25],
}
export const BAR_OPTIONS: Record<PlateUnit, number[]> = {
  kg: [20, 15, 10, 7],
  lb: [45, 35, 25, 15],
}
export const DEFAULT_SETUP: Record<PlateUnit, PlateSetup> = {
  kg: { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25], collar: 0 },
  lb: { bar: 45, plates: [45, 35, 25, 10, 5, 2.5], collar: 0 },
}

// integer arithmetic in 0.05 units so 1.25 / 0.25 plates add up exactly
const U = 20
const toU = (x: number) => Math.round(x * U)
const fromU = (u: number) => Math.round((u / U) * 100) / 100

export interface PlateResult {
  /** plates for ONE side, heaviest first */
  side: number[]
  /** total weight of this load (bar + collars + both sides) */
  total: number
  exact: boolean
  /** closest loads you can make below / above the target when it isn't exact */
  below?: number
  above?: number
  /** target lighter than the empty bar (+ collars) */
  tooLight: boolean
}

/** Fewest plates per side that make `target` exactly; otherwise the nearest loads below and above. */
export function solvePlates(target: number, s: PlateSetup): PlateResult {
  const base = s.bar + 2 * s.collar
  const sizes = [...new Set(s.plates.filter((p) => p > 0))].sort((a, b) => b - a)
  if (!Number.isFinite(target) || target <= base || !sizes.length) {
    return { side: [], total: base, exact: Math.abs(target - base) < 1e-9, tooLight: target < base - 1e-9 }
  }
  const want = toU((target - base) / 2)
  const units = sizes.map(toU)
  const max = want + units[0]
  const best = new Int32Array(max + 1).fill(-1) // fewest plates to reach each amount
  const pick = new Int32Array(max + 1).fill(-1)
  best[0] = 0
  for (let a = 1; a <= max; a++) {
    for (let k = 0; k < units.length; k++) {
      const p = units[k]
      if (p > a || best[a - p] < 0) continue
      if (best[a] < 0 || best[a - p] + 1 < best[a]) {
        best[a] = best[a - p] + 1
        pick[a] = k
      }
    }
  }
  const platesFor = (a: number) => {
    const out: number[] = []
    while (a > 0) {
      const k = pick[a]
      out.push(sizes[k])
      a -= units[k]
    }
    return out.sort((x, y) => y - x)
  }
  if (best[want] >= 0) return { side: platesFor(want), total: fromU(toU(base) + 2 * want), exact: true, tooLight: false }
  let lo = want
  while (lo > 0 && best[lo] < 0) lo--
  let hi = want
  while (hi <= max && best[hi] < 0) hi++
  return {
    side: platesFor(lo),
    total: fromU(toU(base) + 2 * lo),
    exact: false,
    below: fromU(toU(base) + 2 * lo),
    above: hi <= max ? fromU(toU(base) + 2 * hi) : undefined,
    tooLight: false,
  }
}

/** Total of a loaded bar: plates listed for one side. */
export const loadedTotal = (side: number[], s: PlateSetup) => fromU(toU(s.bar) + 2 * toU(s.collar) + 2 * side.reduce((a, p) => a + toU(p), 0))

/** Smallest jump you can make with these plates (two of the smallest plate). */
export const plateStep = (s: PlateSetup) => (s.plates.length ? Math.min(...s.plates) * 2 : 1)

/** "2 × 25, 15, 2 × 1.25" */
export function groupPlates(side: number[]): { size: number; count: number }[] {
  const out: { size: number; count: number }[] = []
  for (const p of side) {
    const last = out[out.length - 1]
    if (last && last.size === p) last.count++
    else out.push({ size: p, count: 1 })
  }
  return out
}

export const fmtPlate = (n: number) => String(Math.round(n * 100) / 100)
