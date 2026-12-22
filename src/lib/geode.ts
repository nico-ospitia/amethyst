import type { Session } from './types'
import { startOfWeek } from './util'

/*
 * The week streak as an amethyst geode. Every week with a workout grows one more point; a week without one doesn't
 * break it, it only stays as it was. Twelve points complete it: it's kept, and the next week starts another. All of it
 * comes out of the history, so there's nothing to save, and nothing to lose when a phone is changed.
 */

/** Points of a complete geode, one per week. */
export const POINTS = 12

export interface Geode {
  /** 0 = the first one */
  index: number
  /** weeks trained since it began, 1 to 12 */
  weeks: number
  /** its first and its last week (when they start) */
  from: number
  to: number
}

/** Every geode in order; the last one may still be growing. */
export function geodes(sessions: Session[], weekStart: 0 | 1): Geode[] {
  const weeks = [...new Set(sessions.filter((s) => s.end).map((s) => startOfWeek(s.start, weekStart)))].sort((a, b) => a - b)
  const out: Geode[] = []
  for (let i = 0; i < weeks.length; i += POINTS) {
    const own = weeks.slice(i, i + POINTS)
    out.push({ index: i / POINTS, weeks: own.length, from: own[0], to: own[own.length - 1] })
  }
  return out
}

export interface Point {
  /** where it comes out of the rock (px of the drawing) */
  x: number
  /** degrees from straight up */
  angle: number
  length: number
  width: number
  /** 0 behind, 1 the big one, 2 in front */
  layer: 0 | 1 | 2
}

// in the order they come out, one a week
const SHAPE: [number, number, number, number, Point['layer']][] = [
  [100, -3, 176, 40, 1],
  [122, 15, 132, 31, 0],
  [78, -20, 122, 30, 0],
  [134, 27, 102, 26, 0],
  [84, -10, 84, 27, 2],
  [67, -32, 90, 24, 0],
  [117, 9, 74, 27, 2],
  [143, 40, 68, 20, 0],
  [66, -25, 60, 23, 2],
  [136, 27, 58, 23, 2],
  [57, -45, 60, 19, 0],
  [101, 1, 50, 25, 2],
]

/** The points of a geode. No two in a row are alike: every other one is mirrored, and each leans and reaches its own way. */
export function pointsOf(index: number): Point[] {
  const flip = index % 2 ? -1 : 1
  return SHAPE.map(([x, angle, length, width, layer], i) => {
    // 0 for the first geode, then somewhere in −1…1
    const r = index ? Math.sin(index * 12.9898 + i * 78.233) : 0
    return { x: 100 + flip * (x - 100), angle: flip * angle + r * 4, length: length * (1 + (i ? 0.1 : 0.04) * r), width: width * (1 - 0.06 * r), layer }
  })
}

/** How much of point `i` has come out after `weeks` (0–1). The big one takes eight weeks, the others three each. */
export function grown(weeks: number, i: number): number {
  if (weeks <= i) return 0
  return i ? Math.min(1, 0.6 + 0.2 * (weeks - i - 1)) : Math.min(1, 0.5 + (weeks - 1) / 14)
}
