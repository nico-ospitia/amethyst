import type { Spot } from './body-pick'
import { BODY_GROUPS, type GroupState } from './body-state'

/*
 * What the avatar on Home says when it's tapped: a label for each part that is recovering, at one side or the other of
 * the body, with a line to the muscle. No screen in here: which labels there are and where each one goes.
 */

export interface Resting {
  /** a group of BODY_GROUPS, or `arms` and `legs` for several of theirs */
  key: string
  muscles: string[]
  /** until it's ready */
  hours: number
}

/** What reads as one when at least `from` of its groups recover together. */
const TOGETHER = [
  { key: 'back', of: ['back', 'traps', 'lowerback'], from: 2 },
  { key: 'arms', of: ['biceps', 'triceps', 'forearms'], from: 2 },
  { key: 'legs', of: ['quads', 'hamstrings', 'glutes', 'calves'], from: 3 },
]
const MOST = 6

/** What's recovering in as few labels as possible; the ones it will take longest, when there are too many. */
export function resting(groups: GroupState[]): Resting[] {
  const muscles = new Map(BODY_GROUPS.map((g) => [g.key, g.muscles]))
  let left = groups.filter((g) => g.status === 'recovering' && !g.minor).map((g): Resting => ({ key: g.key, muscles: muscles.get(g.key)!, hours: g.hoursLeft }))
  for (const t of TOGETHER) {
    const some = left.filter((g) => t.of.includes(g.key))
    if (some.length < t.from) continue
    left = [...left.filter((g) => !some.includes(g)), { key: t.key, muscles: some.flatMap((g) => g.muscles), hours: Math.max(...some.map((g) => g.hours)) }]
  }
  return left.sort((a, b) => b.hours - a.hours).slice(0, MOST)
}

export interface Placed {
  key: string
  /** 0 = left, 1 = right */
  side: 0 | 1
  /** the middle of the label, from the top of the body's box (px) */
  y: number
  /** where its line goes, in the same box (px); null when nobody knows where the muscle is */
  to: { x: number; y: number; seen: boolean } | null
}

/** Half a label, and from one to the next (px). */
const HALF = 17
const STEP = 40

/** The heights a label can have: beside the head and beside the legs, where the arms don't reach. */
function heights(h: number): { y: number; more: number }[] {
  const head: { y: number; more: number }[] = []
  // the second one beside the head comes close to the shoulder: only when it's needed
  for (let y = HALF + 6; y + HALF <= Math.max(0.27 * h, 2 * HALF + 6); y += STEP) head.push({ y, more: head.length * 45 })
  const legs: { y: number; more: number }[] = []
  for (let y = h - HALF - 4; y - HALF >= 0.56 * h; y -= STEP) legs.unshift({ y, more: 0 })
  return [...head, ...legs]
}

type Point = [number, number]
const turn = (a: Point, b: Point, c: Point) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
const cross = (a: Point, b: Point, c: Point, d: Point) => turn(a, b, c) !== turn(a, b, d) && turn(c, d, a) !== turn(c, d, b)
/** How far a point is from a line that ends. */
const away = (p: Point, a: Point, b: Point) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/**
 * Where the labels go around a body `w` × `h` px big, so that their lines are short and don't cross. `spots`: where each
 * one is at the left and at the right of the picture (body-pick.ts); `out`: how far from the body's box a line starts.
 */
export function place(items: { key: string; spots: [Spot | null, Spot | null] | null }[], w: number, h: number, out = 0): Placed[] {
  const at = heights(h)
  const list = items.slice(0, at.length * 2)
  const from = [-out, w + out]
  let best: { cost: number; put: Placed[] } = { cost: Infinity, put: [] }
  const put: Placed[] = []
  const go = (i: number, cost: number) => {
    if (cost >= best.cost) return
    if (i === list.length) {
      const left = put.filter((p) => !p.side).length
      const all = cost + Math.abs(2 * left - put.length) * 30
      if (all < best.cost) best = { cost: all, put: [...put] }
      return
    }
    const { key, spots } = list[i]
    for (const side of [0, 1] as const) {
      const spot = spots?.[side] ?? spots?.[1 - side]
      const to = spot ? { x: spot.x * w, y: spot.y * h, seen: spot.seen } : null
      // better at the side where it can be seen
      const hidden = to && !to.seen && spots?.[1 - side]?.seen ? 80 : 0
      for (const { y, more } of at) {
        if (put.some((p) => p.side === side && p.y === y)) continue
        let c = cost + more + hidden + (to ? Math.abs(y - to.y) : 0)
        if (to) {
          const a: Point = [from[side], y]
          const b: Point = [to.x, to.y]
          for (const p of put) {
            if (!p.to) continue
            const c1: Point = [from[p.side], p.y]
            const d1: Point = [p.to.x, p.to.y]
            if (cross(a, b, c1, d1) || away(b, c1, d1) < 7 || away(d1, a, b) < 7) c += 90
          }
        }
        put.push({ key, side, y, to })
        go(i + 1, c)
        put.pop()
      }
    }
  }
  go(0, 0)
  return best.put
}
