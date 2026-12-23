/*
 * What the moving body holds, hangs from or lies on, in simple shapes: a bar, dumbbells, a kettlebell, a bench, a
 * cable… Each piece is a small mesh that follows a part of the body, or stays in the room where the first pose needs
 * it. The kinds are at the end (KINDS); tools/curation/poses.txt says what each exercise uses.
 */

import { chestFront, gripOf, type Placed, type Quat, type Rig, rotate, turnBy, type V3 } from './pose'

/** A piece of equipment in the data: its kind and its measures (metres, for a man; degrees). */
export type GearSpec = [kind: string, ...params: (number | string)[]]

/** Part of the drawing. */
export interface Piece {
  count: number
  tris: number[]
  /** RGB 0–1 and how much it shines, per vertex (negative: flat, and how much it covers) */
  paint: number[]
  /** Writes its vertices for a placed body, from vertex `start` on. `when`: the number of the pose, with decimals. */
  put(at: Placed, out: Float32Array, start: number, when: number): void
  /** scenery: the picture isn't framed around it */
  scene?: boolean
  /** only seen from its front, so it never hides the body (a wall) */
  thin?: boolean
  /** it doesn't bend with the body (reel.ts, `warp`) */
  stiff?: boolean
}

export const hex = (h: string): V3 => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as V3
const STEEL = hex('#c3c2d2')
const IRON = hex('#34313f')
const RUBBER = hex('#4a4658')
const PAD = hex('#4b3a86')
const FRAME = hex('#8b879c')
const BAND = hex('#8b5cff')
const BALL = hex('#7a55ff')
const LEATHER = hex('#6b4a3a')
const WOOD = hex('#c8ae92')
const WALL = hex('#8672d8')
const ROPE = hex('#d8cdb8')
const CABLE = hex('#55516a')
const SAND = hex('#5b5673')

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const mid = (a: V3, b: V3): V3 => mul(add(a, b), 0.5)
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const size = (a: V3) => Math.hypot(a[0], a[1], a[2])
const unit = (a: V3): V3 => mul(a, 1 / (size(a) || 1))
const O: V3 = [0, 0, 0]
const X: V3 = [1, 0, 0]
const Y: V3 = [0, 1, 0]
const Z: V3 = [0, 0, 1]

/** The turn that takes x to `axis` (and keeps y as near to `up` as it can). */
export function facing(axis: V3, up: V3 = Y): Quat {
  const x = unit(axis)
  let y = sub(up, mul(x, dot(up, x)))
  y = size(y) > 1e-3 ? unit(y) : unit(sub(Z, mul(x, dot(Z, x))))
  const z = cross(x, y)
  // from its matrix [x y z]
  const t = x[0] + y[1] + z[2]
  let q: Quat
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2
    q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]
  } else if (x[0] > y[1] && x[0] > z[2]) {
    const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2
    q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]
  } else if (y[1] > z[2]) {
    const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2
    q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]
  } else {
    const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2
    q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]
  }
  return q
}

// ------------------------------------------------------------------ shapes
/** A shape that doesn't change, standing at the origin. */
export interface Shape {
  at: V3[]
  tris: number[]
  paint: number[]
}
const shine = (c: V3, gloss: number) => [c[0], c[1], c[2], gloss]

/** Turned on a lathe around x: `profile` is [x, radius] from end to end; each stretch keeps its own edge. */
export function lathe(profile: [number, number][], color: V3, gloss = 0.3, sides = 18, soft = false): Shape {
  const at: V3[] = []
  const tris: number[] = []
  const paint: number[] = []
  const ring = ([x, r]: [number, number]) => {
    const first = at.length
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2
      at.push([x, r * Math.cos(a), r * Math.sin(a)])
      paint.push(...shine(color, gloss))
    }
    return first
  }
  let last = soft ? ring(profile[0]) : -1
  for (let k = 0; k + 1 < profile.length; k++) {
    const a = soft ? last : ring(profile[k])
    const b = ring(profile[k + 1])
    last = b
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      tris.push(a + i, b + j, b + i, a + i, a + j, b + j)
    }
  }
  return { at, tris, paint }
}

/** A box with soft edges. */
export function block(w: number, h: number, d: number, color: V3, gloss = 0.05, edge = 0.012): Shape {
  const at: V3[] = []
  const tris: number[] = []
  const half: V3 = [w / 2, h / 2, d / 2]
  const e = Math.min(edge, w / 2, h / 2, d / 2)
  // each corner has three vertices, one on each of its faces
  const id = (sx: number, sy: number, sz: number, face: number) => ((sx > 0 ? 4 : 0) + (sy > 0 ? 2 : 0) + (sz > 0 ? 1 : 0)) * 3 + face
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1])
        for (let f = 0; f < 3; f++) at.push([sx, sy, sz].map((s, i) => s * (half[i] - (i === f ? 0 : e))) as V3)
  const tri = (a: number, b: number, c: number) => {
    // facing out
    const n = cross(sub(at[b], at[a]), sub(at[c], at[a]))
    if (dot(n, add(add(at[a], at[b]), at[c])) < 0) tris.push(a, c, b)
    else tris.push(a, b, c)
  }
  const quad = (a: number, b: number, c: number, d: number) => {
    tri(a, b, c)
    tri(a, c, d)
  }
  for (const s of [-1, 1]) {
    quad(id(s, -1, -1, 0), id(s, 1, -1, 0), id(s, 1, 1, 0), id(s, -1, 1, 0))
    quad(id(-1, s, -1, 1), id(1, s, -1, 1), id(1, s, 1, 1), id(-1, s, 1, 1))
    quad(id(-1, -1, s, 2), id(1, -1, s, 2), id(1, 1, s, 2), id(-1, 1, s, 2))
    for (const t of [-1, 1]) {
      quad(id(-1, s, t, 1), id(1, s, t, 1), id(1, s, t, 2), id(-1, s, t, 2))
      quad(id(s, -1, t, 0), id(s, 1, t, 0), id(s, 1, t, 2), id(s, -1, t, 2))
      quad(id(s, t, -1, 0), id(s, t, 1, 0), id(s, t, 1, 1), id(s, t, -1, 1))
      for (const u of [-1, 1]) tri(id(s, t, u, 0), id(s, t, u, 1), id(s, t, u, 2))
    }
  }
  return { at, tris, paint: at.flatMap(() => shine(color, gloss)) }
}

export function ball(r: number, color: V3, gloss = 0.15): Shape {
  // a big one needs more sides to look round
  const n = r > 0.2 ? 24 : 12
  return lathe(
    Array.from({ length: n + 1 }, (_, i): [number, number] => [-r * Math.cos((i / n) * Math.PI), Math.max(1e-4, r * Math.sin((i / n) * Math.PI))]),
    color,
    gloss,
    r > 0.2 ? 48 : 20,
    true,
  )
}

/** Shapes put together, each moved by `by` and turned. */
export function join(...parts: [Shape, V3?, Quat?][]): Shape {
  const out: Shape = { at: [], tris: [], paint: [] }
  for (const [s, by = O, turn] of parts) {
    const n = out.at.length
    for (const p of s.at) out.at.push(add(turn ? rotate(turn, p) : p, by))
    for (const t of s.tris) out.tris.push(t + n)
    out.paint.push(...s.paint)
  }
  return out
}

/** A shape that goes along with something. */
export function rigid(shape: Shape, where: (at: Placed, when: number) => { p: V3; q?: Quat }): Piece {
  return {
    count: shape.at.length,
    tris: shape.tris,
    paint: shape.paint,
    put(at, out, start, when) {
      const { p, q } = where(at, when)
      shape.at.forEach((v, i) => out.set(add(p, q ? rotate(q, v) : v), (start + i) * 3))
    },
  }
}
const fixed = (shape: Shape, p: V3, q?: Quat) => rigid(shape, () => ({ p, q }))
const scenery = (piece: Piece): Piece => ({ ...piece, scene: true })

/** A round cord, rod or tube through some points, which can move and stretch. */
export function cord(points: (at: Placed, when: number) => V3[], count: number, radius: number, color: V3, gloss = 0.1, sides = 8): Piece {
  const tris: number[] = []
  for (let k = 0; k + 1 < count; k++)
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      const [a, b] = [k * sides, (k + 1) * sides]
      tris.push(a + i, b + i, b + j, a + i, b + j, a + j)
    }
  const caps = count * sides
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    tris.push(caps, i, j, caps + 1, (count - 1) * sides + j, (count - 1) * sides + i)
  }
  return {
    count: caps + 2,
    tris,
    paint: Array.from({ length: caps + 2 }, () => shine(color, gloss)).flat(),
    put(at, out, start, when) {
      const p = points(at, when)
      let u: V3 = [0, 0, 0]
      p.forEach((c, k) => {
        const d = unit(sub(p[Math.min(k + 1, count - 1)], p[Math.max(k - 1, 0)]))
        // each ring keeps the turn of the one before
        const from = size(u) ? u : Math.abs(d[1]) < 0.9 ? Y : X
        u = unit(sub(from, mul(d, dot(from, d))))
        const v = cross(d, u)
        for (let i = 0; i < sides; i++) {
          const a = (i / sides) * Math.PI * 2
          out.set(add(c, add(mul(u, radius * Math.cos(a)), mul(v, radius * Math.sin(a)))), (start + k * sides + i) * 3)
        }
      })
      out.set(p[0], (start + caps) * 3)
      out.set(p[count - 1], (start + caps + 1) * 3)
    },
  }
}

// ------------------------------------------------------------------ equipment
export const rod = (half: number, r: number, color = STEEL, gloss = 0.6): Shape =>
  lathe(
    [
      [-half, 0.001],
      [-half, r],
      [half, r],
      [half, 0.001],
    ],
    color,
    gloss,
    12,
  )
export const disc = (r: number, half: number, x: number): Shape =>
  lathe(
    [
      [x - half, 0.02],
      [x - half, r * 0.94],
      [x - half * 0.55, r],
      [x + half * 0.55, r],
      [x + half, r * 0.94],
      [x + half, 0.02],
    ],
    IRON,
    0.25,
    32,
  )
const barbell = (half = 0.8, r = 0.19): Shape => join([rod(half, 0.013)], [disc(r, 0.028, half - 0.09)], [disc(r, 0.028, 0.09 - half)])
const dumbbell = (r = 0.056): Shape =>
  join(
    [rod(0.06, 0.014)],
    ...[-1, 1].map((s): [Shape] => [
      lathe(
        (
          [
            [0.056, 0.001],
            [0.056, r * 0.86],
            [0.064, r],
            [0.122, r],
            [0.13, r * 0.86],
            [0.13, 0.001],
          ] as [number, number][]
        ).map(([x, y]): [number, number] => [x * s, y]),
        IRON,
        0.25,
        20,
      ),
    ]),
  )
/** A tube through fixed points, as a shape. */
export function tube(points: V3[], r: number, color: V3, gloss: number): Shape {
  const c = cord(() => points, points.length, r, color, gloss)
  const p = new Float32Array(c.count * 3)
  c.put(null as unknown as Placed, p, 0, 0)
  return { at: Array.from({ length: c.count }, (_, i): V3 => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]), tris: c.tris, paint: c.paint }
}
export const ring = (r: number, thick: number, color: V3, gloss: number): Shape =>
  tube(
    Array.from({ length: 25 }, (_, i): V3 => [0, r * Math.cos((i / 24) * Math.PI * 2), r * Math.sin((i / 24) * Math.PI * 2)]),
    thick,
    color,
    gloss,
  )
/** Its handle runs along x at the origin and the weight hangs toward −y. */
function kettlebell(): Shape {
  const r = 0.088
  const arch = Array.from({ length: 11 }, (_, i): V3 => {
    const a = (i / 10) * Math.PI
    return [0.062 * Math.cos(a) * (1 + 0.12 * Math.sin(a)), 0.058 * Math.min(1, Math.sin(a) * 1.35) - 0.058, 0]
  })
  return join([tube(arch, 0.014, IRON, 0.35)], [ball(r, IRON, 0.35), [0, -0.058 - r * 0.93, 0]])
}

const SIDES = ['L', 'R'] as const
export const bothHands = (rig: Rig, at: Placed) => {
  const [l, r] = SIDES.map((s) => gripOf(rig, at, s))
  return { l, r, p: mid(l.p, r.p), axis: unit(sub(l.p, r.p)) }
}
/** Which hands a piece goes in: `L`, `R` or both. */
const handsOf = (which: string | number | undefined) => SIDES.filter((s) => which === undefined || which === 'both' || which === s)

/**
 * A point in the room or on the body: `@x/y/z`, a joint (`footL`), a place for a hand (`hipL`; `.kneeL` when a joint has
 * its name), `handL`, `hands`; `!`: where it was at first.
 */
function placeOf(rig: Rig, first: Placed, name: string): (at: Placed) => V3 {
  if (name[0] === '@') {
    const p = name.slice(1).split('/').map((v) => Number(v) * rig.scale) as V3
    return () => p
  }
  if (name.endsWith('!')) {
    const p = placeOf(rig, first, name.slice(0, -1))(first)
    return () => p
  }
  const side = name.endsWith('R') ? 'R' : 'L'
  const what = name.replace(/^\.|[LR]$/g, '')
  if (what === 'hands') return (at) => bothHands(rig, at).p
  if (what === 'hand') return (at) => gripOf(rig, at, side).p
  const joint = name[0] === '.' ? undefined : rig.part.get(`${what}.${side}`)
  if (joint !== undefined) return (at) => at.j[joint]
  const spot = rig.spots[what + side]
  if (!spot) throw new Error(`gear: no place called ${name}`)
  return (at) => add(at.j[spot.part], rotate(at.q[spot.part], sub(spot.at, rig.joint[spot.part])))
}

/** What there is for each pose, by its number: the last one counts for the poses after it, and a loop starts over. */
function each<T>(list: T[], poses: Placed[]): (pose: number) => T {
  const loop = list.length === poses.length - 1 && poses[0] === poses[poses.length - 1]
  return (pose) => list[loop ? pose % list.length : Math.min(pose, list.length - 1)]
}

/** Something that is in a different place in each pose, and on its way between them the rest of the time. */
function passing(rig: Rig, poses: Placed[], names: (number | string)[]): (at: Placed, when: number) => V3 {
  const place = each(names.map((name) => placeOf(rig, poses[0], String(name))), poses)
  return (at, when) => {
    const i = Math.floor(when)
    const a = place(i)(at)
    return add(a, mul(sub(place(i + 1)(at), a), when - i))
  }
}

/** How far the parts of a body reach toward −n: where something facing n touches them. */
function touch(rig: Rig, at: Placed, n: V3, parts: string[]): number {
  let low = Infinity
  rig.body.regions.forEach((r, i) => {
    if (parts.length && !parts.includes(r.name.split('.')[0])) return
    for (const p of rig.points[i]) low = Math.min(low, dot(n, add(at.j[i], rotate(at.q[i], sub(p, rig.joint[i])))))
  })
  return low
}

type Make = (rig: Rig, poses: Placed[], spec: (number | string)[]) => Piece[]

const KINDS: Record<string, Make> = {
  /** in both hands: half its length and the plates' radius */
  barbell: (rig, _, [half, r]) => [
    rigid(barbell(half as number | undefined, r as number | undefined), (at) => {
      const { p, axis } = bothHands(rig, at)
      return { p, q: facing(axis) }
    }),
  ],
  /** one in each hand, or in one of them; `one`: the same one in both, upright; `across`: from hand to hand */
  dumbbell: (rig, _, [which]) => {
    if (which === 'one' || which === 'across')
      return [
        rigid(dumbbell(which === 'one' ? 0.062 : 0.07), (at) => {
          const { l, r, p, axis } = bothHands(rig, at)
          return { p, q: facing(which === 'one' ? unit(add(l.axis, r.axis)) : axis) }
        }),
      ]
    return handsOf(which).map((s) =>
      rigid(dumbbell(), (at) => {
        const g = gripOf(rig, at, s)
        return { p: g.p, q: facing(g.axis) }
      }),
    )
  },
  /**
   * in one hand (`L`, `R`), one in each (`two`) or the same in both. `rack`: resting on the forearm; `up`: upside down;
   * one for all the poses or one for each. `pass`: it goes from place to place, one for each pose
   */
  kettlebell: (rig, poses, [which = 'both', way = 'hang', ...more]) => {
    const k = kettlebell()
    if (which === 'pass') {
      const goes = passing(rig, poses, [way, ...more])
      return [rigid(k, (at, when) => ({ p: goes(at, when) }))]
    }
    if (which === 'both')
      return [
        rigid(k, (at) => {
          const { l, r, p, axis } = bothHands(rig, at)
          const down = unit(add(l.long, r.long))
          return { p, q: facing(axis, mul(down, way === 'up' ? 1 : -1)) }
        }),
      ]
    const held = each([way, ...more], poses)
    return handsOf(which === 'two' ? 'both' : which).map((s) =>
      rigid(k, (at, when) => {
        const g = gripOf(rig, at, s)
        // it hangs from the hand, or lies on the back of the forearm
        const down = (w: number | string): V3 => (w === 'rack' ? unit(add(mul(g.palm, -1), mul(g.long, -0.3))) : w === 'up' ? mul(g.long, -1) : unit(add(g.long, [0, -1.4, 0])))
        const i = Math.floor(when)
        const [a, b] = [down(held(i)), down(held(i + 1))]
        const u = when - i
        return { p: g.p, q: facing(g.axis, mul(add(mul(a, 1 - u), mul(b, u)), -1)) }
      }),
    )
  },
  /** a plate held by its edge with both hands, squeezed between the palms, or lying on a part of the body */
  plate: (rig, _, [r = 0.17, way = 'edge']) => [
    rigid(disc(r as number, 0.016, 0), (at) => {
      const { l, r: right, p, axis } = bothHands(rig, at)
      const on = rig.spots[`${way}L`]
      if (on) return { p, q: facing(rotate(at.q[on.part], [0, on.out[1], on.out[2]])) }
      return { p, q: facing(way === 'palms' ? axis : unit(cross(axis, add(l.long, right.long)))) }
    }),
  ],
  /** a ball: its radius and where it is in each pose (one place for all, or one for each) */
  ball: (rig, poses, [r = 0.14, ...where]) => {
    const goes = passing(rig, poses, where.length ? where : ['hands'])
    const big = (r as number) > 0.2
    return [rigid(ball(r as number, big ? BALL : LEATHER, big ? 0.3 : 0.12), (at, when) => ({ p: goes(at, when) }))]
  },
  /** half a ball under the feet */
  dome: (rig, _, [x = 0, z = 0, r = 0.3]) => {
    const n = 8
    const h = 0.2 * rig.scale
    const shape = lathe(
      Array.from({ length: n + 1 }, (_, i): [number, number] => [h * Math.sin((i / n) * (Math.PI / 2)), Math.max(1e-4, (r as number) * Math.cos((i / n) * (Math.PI / 2)))]),
      BALL,
      0.3,
      24,
      true,
    )
    return [fixed(shape, [(x as number) * rig.scale, 0, (z as number) * rig.scale], facing(Y, Z))]
  },
  /** something flat where the body rests on it: facing up (90), forward (0), backward (180)… */
  pad: (rig, poses, [parts, facesUp = 90, wide = 0.3, long = 0.4, thick = 0.07, shift = 0, follow = '']) => {
    const names = String(parts).split('&')
    const e = ((facesUp as number) * Math.PI) / 180
    const n: V3 = [0, Math.sin(e), Math.cos(e)]
    const way: V3 = [0, -Math.cos(e), Math.sin(e)]
    const q = turnBy(X, 90 - (facesUp as number))
    const where = (at: Placed) => {
      const ids = rig.body.regions.flatMap((r, i) => (names.includes(r.name.split('.')[0]) ? [i] : []))
      const c = mul(ids.map((i) => at.j[i]).reduce(add), 1 / ids.length)
      const base = add(c, mul(n, touch(rig, at, n, names) - dot(n, c) - (thick as number) / 2))
      return add(base, mul(way, shift as number))
    }
    const shape = block(wide as number, thick as number, long as number, PAD, 0.12, Math.min(0.022, (thick as number) * 0.4))
    if (follow === 'follow') return [rigid(shape, (at) => ({ p: where(at), q }))]
    const p = where(poses[0])
    const under = add(p, mul(n, -(thick as number) / 2))
    const post = under[1]
    if (follow === 'bare' || post < 0.08) return [fixed(shape, p, q)]
    const feet = (long as number) > 0.9 && (facesUp as number) > 80 && (facesUp as number) < 100 ? [-1, 1] : [0]
    return [
      fixed(shape, p, q),
      ...feet.map((s) =>
        fixed(join([block(0.05, post, 0.05, FRAME, 0.3, 0.006), [0, post / 2, 0]], [block(0.4, 0.035, 0.05, FRAME, 0.3, 0.006), [0, 0.0175, 0]]), [
          under[0],
          0,
          under[2] + s * ((long as number) / 2 - 0.14),
        ]),
      ),
    ]
  },
  /** a flat bench under the trunk, along it */
  bench: (rig, poses, [high = 0.42, long = 1.15, shift = 0]) => {
    const h = (high as number) * rig.scale
    const l = long as number
    const head = poses[0].j[rig.part.get('head')!]
    const hips = poses[0].j[0]
    const way = unit([hips[0] - head[0], 0, hips[2] - head[2]])
    const far = dot(hips, way)
    const side = sub([hips[0], 0, hips[2]], mul(way, far))
    const leg = (s: number): [Shape, V3][] => [
      [block(0.05, h - 0.08, 0.05, FRAME, 0.3, 0.006), [s * (l / 2 - 0.14), -h / 2, 0]],
      [block(0.05, 0.035, 0.4, FRAME, 0.3, 0.006), [s * (l / 2 - 0.14), 0.0575 - h, 0]],
    ]
    return [fixed(join([block(l, 0.08, 0.28, PAD, 0.12, 0.022)], ...leg(-1), ...leg(1)), add(add(mul(way, far - l / 2 + 0.1 + (shift as number)), side), [0, h - 0.04, 0]), facing(way))]
  },
  /** a bar to hang from, where the hands are in the first pose; `low`: on posts down to the floor */
  pullbar: (rig, poses, [half = 0.75, way = '']) => {
    const { p } = bothHands(rig, poses[0])
    const w = half as number
    const bar = (a: V3, b: V3, r: number) => cord(() => [a, b], 2, r, STEEL, 0.6, 12)
    const end = way === 'low' ? 0 : p[1] + 0.22
    return [bar([p[0] - w, p[1], p[2]], [p[0] + w, p[1], p[2]], 0.016), ...[-1, 1].map((s) => bar([p[0] + s * w * 0.86, p[1], p[2]], [p[0] + s * w * 0.86, end, p[2]], 0.012))]
  },
  /** a bar on the floor to jump over */
  floorbar: (rig, _, [z = 0.5, r = 0.225]) => [fixed(barbell(0.8, r as number), [0, r as number, (z as number) * rig.scale])],
  /** a box or a step on the floor: its middle, its height, how wide and how deep */
  box: (rig, _, [x = 0, z = 0, high = 0.5, wide = 0.6, deep = 0.5]) => {
    const [a, b, h] = [x, z, high].map((v) => (v as number) * rig.scale)
    return [fixed(block(wide as number, h, deep as number, WOOD, 0.05, 0.014), [a, h / 2, b])]
  },
  /** a padded stool or bench to sit on or lean against: its middle, its height, how wide and how deep */
  stool: (rig, _, [x = 0, z = 0, high = 0.42, wide = 0.9, deep = 0.3]) => {
    const [a, b, h] = [x, z, high].map((v) => (v as number) * rig.scale)
    const [w, d] = [wide as number, deep as number]
    const legs = [-1, 1].flatMap((i) => [-1, 1].map((k): [Shape, V3] => [block(0.04, h - 0.07, 0.04, FRAME, 0.3, 0.006), [i * (w / 2 - 0.06), (h - 0.07) / 2, k * (d / 2 - 0.05)]]))
    return [fixed(join([block(w, 0.08, d, PAD, 0.12, 0.022), [0, h - 0.04, 0]], ...legs), [a, 0, b])]
  },
  /** a rail to go under or over, from front to back at x, this high */
  rail: (rig, _, [x = 0, high = 1, long = 0.9]) => {
    const [a, h] = [x, high].map((v) => (v as number) * rig.scale)
    const l = (long as number) / 2
    return [fixed(join([rod(l, 0.014), [0, h, 0], facing(Z)], ...[-1, 1].flatMap((s): [Shape, V3][] => [[block(0.035, h, 0.035, FRAME, 0.3, 0.006), [0, h / 2, s * l]], [block(0.3, 0.03, 0.05, FRAME, 0.3, 0.006), [0, 0.015, s * l]]])), [a, 0, 0])]
  },
  /** a towel on the floor: its z in each pose */
  towel: (rig, _, far) => {
    const folds: [Shape, V3][] = Array.from({ length: 7 }, (_, i) => [block(0.34, 0.008 + (i % 2) * 0.008, 0.05, BAND, 0, 0.004), [0, 0.004, (i - 3) * 0.047]])
    return [
      rigid(join(...folds), (_, when) => {
        const i = Math.min(Math.floor(when), far.length - 1)
        const a = far[i] as number
        return { p: [0, 0, (a + ((far[Math.min(i + 1, far.length - 1)] as number) - a) * (when - Math.floor(when))) * rig.scale] }
      }),
    ]
  },
  /** a wall that the body touches in the first pose (or this far from it): behind it, in front, or at its left or right */
  wall: (rig, poses, [where = 'back', wide = 1.5, high = 2.1, away = 0]) => {
    const n: V3 = where === 'back' ? Z : where === 'front' ? [0, 0, -1] : where === 'left' ? [-1, 0, 0] : X
    const off = touch(rig, poses[0], n, []) - 0.004 - (away as number) * rig.scale
    const side = cross(Y, n)
    const c = add(mul(n, off), mul(side, dot(side, poses[0].j[0])))
    const w = wide as number
    const h = high as number
    // it fades out at the sides and at the top
    const [across, up] = [
      [-0.5, -0.26, 0.26, 0.5],
      [0, 0.62, 1],
    ]
    const at = up.flatMap((b) => across.map((a) => add(add(c, mul(side, a * w)), [0, b * h, 0])))
    const paint = up.flatMap((b) => across.map((a) => [...WALL, -(Math.abs(a) < 0.5 && b < 1 ? 0.34 : 0.004)])).flat()
    const tris = up.slice(1).flatMap((_, k) => across.slice(1).flatMap((_, i) => [0, 1, 5, 0, 5, 4].map((v) => v + k * 4 + i)))
    return [{ ...fixed({ at, tris, paint }, [0, 0, 0]), scene: true, thin: true }]
  },
  /** a stretched band between two places */
  band: (rig, poses, [from = 'handL', to = 'handR', thick = 0.008]) => {
    const [a, b] = [placeOf(rig, poses[0], from as string), placeOf(rig, poses[0], to as string)]
    return [{ ...cord((at) => [a(at), b(at)], 2, thick as number, BAND, 0.15), scene: String(from)[0] === '@' || String(to)[0] === '@' }]
  },
  /** a loop of band around both legs: `knee` or `ankle` */
  loop: (rig, _, [where = 'knee']) => {
    const knee = where === 'knee'
    const n = 20
    return [
      cord(
        (at) => {
          const [l, r] = SIDES.map((s) => {
            const [top, end] = [at.j[rig.leg[s].mid], at.j[knee ? rig.leg[s].top : rig.leg[s].end]]
            const k = knee ? 0.2 : 0.86
            return { p: add(top, mul(sub(end, top), k)), d: unit(sub(top, end)), front: rotate(at.q[knee ? rig.leg[s].top : rig.leg[s].mid], rig.leg[s].frames[knee ? 0 : 1][2]) }
          })
          const radius = (knee ? 0.074 : 0.052) * Math.sqrt(rig.scale)
          const a = unit(sub(l.p, r.p))
          return Array.from({ length: n + 1 }, (_, i) => {
            const left = i % n < n / 2
            const u = ((i % (n / 2)) / (n / 2 - 1)) * Math.PI - Math.PI / 2
            const leg = left ? l : r
            const out = unit(sub(a, mul(leg.d, dot(a, leg.d))))
            let f = cross(out, leg.d)
            if (dot(f, leg.front) < 0) f = mul(f, -1)
            const s = left ? 1 : -1
            return add(leg.p, add(mul(out, radius * Math.cos(u) * s), mul(f, radius * Math.sin(u) * s)))
          })
        },
        n + 1,
        0.011,
        BAND,
        0.15,
      ),
    ]
  },
  /**
   * a pulley at x, y, z on its post (`free`: hanging, without one) and its cable to a hand (`handL`), to a straight
   * bar or a rope in both (`bar`, `rope`), or to a cuff (`ankleL`)
   */
  cable: (rig, poses, [x = 0, y = 1, z = 1, to = 'bar', way = '']) => {
    const p = [x, y, z].map((v) => (v as number) * rig.scale) as V3
    const post = way !== 'free'
    const tall = Math.max(2, p[1] + 0.15)
    const back = unit([p[0], 0, p[2]])
    const out: Piece[] = [scenery(fixed(ball(0.032, IRON, 0.4), p))]
    if (post) {
      const at = add([p[0], 0, p[2]], mul(size(back) ? back : Z, 0.09))
      const q = facing(cross(Y, size(back) ? back : Z))
      out.push(scenery(fixed(join([block(0.09, tall, 0.07, FRAME, 0.3, 0.01), [0, tall / 2, 0]], [block(0.5, 0.04, 0.32, FRAME, 0.3, 0.01), [0, 0.02, 0]]), at, q)))
      out.push(scenery(fixed(block(0.12, 0.14, 0.12, IRON, 0.3, 0.012), add(at, [0, p[1], 0]), q)))
    }
    const line = (b: (at: Placed) => V3) => out.push(scenery(cord((at) => [p, b(at)], 2, 0.0045, CABLE, 0.3, 6)))
    if (to === 'bar' || to === 'long' || to === 'grips') {
      const half = to === 'long' ? 0.52 : to === 'grips' ? 0.1 : 0.25
      const where = (at: Placed) => bothHands(rig, at)
      line((at) => where(at).p)
      out.push(
        rigid(rod(half, 0.013), (at) => {
          const { p: c, axis } = where(at)
          return { p: c, q: facing(axis) }
        }),
      )
    } else if (to === 'rope') {
      // from the knot, a rope to each hand
      const knot = (at: Placed) => {
        const { p: c } = bothHands(rig, at)
        return add(c, mul(unit(sub(p, c)), 0.13))
      }
      line(knot)
      for (const s of SIDES)
        out.push(
          cord(
            (at) => {
              const g = gripOf(rig, at, s)
              const k = knot(at)
              const d = dot(g.axis, sub(k, g.p)) > 0 ? 1 : -1
              return [k, add(g.p, mul(g.axis, 0.045 * d)), add(g.p, mul(g.axis, -0.07 * d))]
            },
            3,
            0.012,
            ROPE,
            0,
          ),
        )
    } else {
      const place = placeOf(rig, poses[0], to as string)
      line(place)
      if (String(to).startsWith('hand')) out.push(...KINDS.handle(rig, poses, [String(to).slice(-1)]))
    }
    return out
  },
  /** a short handle in the hand */
  handle: (rig, _, [which]) =>
    handsOf(which).map((s) =>
      rigid(rod(0.065, 0.014, RUBBER, 0.1), (at) => {
        const g = gripOf(rig, at, s)
        return { p: g.p, q: facing(g.axis) }
      }),
    ),
  /** straps from a point above to each hand (`hand`) or foot (`ankle`); `rings`: ending in rings */
  straps: (rig, poses, [y = 2.4, z = 0, to = 'hand', end = '', apart = 0.04]) =>
    SIDES.flatMap((s, i) => {
      const place = placeOf(rig, poses[0], `${to}${s}`)
      const from: V3 = [(i ? -1 : 1) * (apart as number), (y as number) * rig.scale, (z as number) * rig.scale]
      const out = [scenery(cord((at) => [from, place(at)], 2, 0.008, IRON, 0.1))]
      if (end === 'rings')
        out.push(
          rigid(ring(0.105, 0.014, WOOD, 0.2), (at) => {
            const g = gripOf(rig, at, s)
            const up = unit(sub(from, g.p))
            return { p: add(g.p, mul(up, 0.1)), q: facing(unit(cross(up, g.axis)), up) }
          }),
        )
      else if (to === 'hand') out.push(...KINDS.handle(rig, poses, [s]))
      return out
    }),
  /**
   * a roller across, on a place of the body (it goes along with it) or where it was in the first pose (`!`): around a
   * joint, or against the skin (`.kneeL`)
   */
  roller: (rig, poses, [where, r = 0.055, long = 0.4, x = 0, y = 0, z = 0]) => {
    const both = String(where).replace('*', 'L')
    const other = String(where).replace('*', 'R')
    const [a, b] = [both, other].map((name) => {
      const at = placeOf(rig, poses[0], name)
      const spot = name[0] === '.' ? rig.spots[name.slice(1)] : undefined
      return spot ? (b: Placed) => add(at(b), mul(rotate(b.q[spot.part], spot.out), r as number)) : at
    })
    const by = [x, y, z].map((v) => (v as number) * rig.scale) as V3
    return [rigid(rod((long as number) / 2, r as number, PAD, 0.12), (at) => ({ p: add(mid(a(at), b(at)), by) }))]
  },
  /** a metal arm between two places */
  arm: (rig, poses, [from, to, r = 0.018]) => {
    const [a, b] = [placeOf(rig, poses[0], from as string), placeOf(rig, poses[0], to as string)]
    return [cord((at) => [a(at), b(at)], 2, r as number, FRAME, 0.35, 10)]
  },
  /**
   * the torso rotation machine: a pad across the chest and a handle for each hand, on an arm that hangs from over the
   * head and turns with the trunk, and behind the seat the post that holds it, with its weights
   */
  rotary: (rig, poses, [behind = -0.44, high = 1.43]) => {
    const chest = rig.part.get('chest')!
    const [first, k] = [poses[0], rig.scale]
    const ahead = (at: Placed): V3 => {
      const f = rotate(at.q[chest], Z)
      return unit([f[0], 0, f[2]])
    }
    // it turns around the hips
    const axis: V3 = [first.j[0][0], 0, first.j[0][2]]
    // on the upper chest
    const over = 0.15 * k
    const pad = first.j[chest][1] + over
    const out = dot(sub(first.j[chest], axis), ahead(first)) + chestFront(rig, over - 0.04, over + 0.04) + 0.05
    const [back, top] = [(behind as number) * k, (high as number) * k]
    const bars = (r: number, ...p: V3[]) => p.slice(1).map((b, i): [Shape] => [tube([p[i], b], r, FRAME, 0.35)])
    const end = (at: Placed, side: number): V3 => {
      const f = ahead(at)
      return add(axis, add([0, pad, 0], add(mul(f, out), mul(cross(Y, f), side * 0.17))))
    }
    return [
      fixed(
        join(
          ...bars(0.028, [0, 0.02, back], [0, top + 0.05, back], [0, top + 0.05, 0.03]),
          [block(0.44, 0.04, 0.05, FRAME, 0.3, 0.01), [0, 0.02, back]],
          [block(0.24, 0.62, 0.13, IRON, 0.25, 0.01), [0, 0.39, back - 0.1]],
        ),
        axis,
      ),
      rigid(join([rod(0.17, 0.05, PAD, 0.12), [0, pad, out]], ...[-1, 1].flatMap((i) => bars(0.016, [0, top, 0], [i * 0.15, top, 0.06], [i * 0.15, top, out + 0.03], [i * 0.15, pad, out + 0.03]))), (at) => ({
        p: axis,
        q: facing(cross(Y, ahead(at))),
      })),
      ...SIDES.map((s, i) => cord((at) => [end(at, i ? -1 : 1), gripOf(rig, at, s).p], 2, 0.014, FRAME, 0.35)),
      ...KINDS.handle(rig, poses, []),
    ]
  },
  /** a platform under the soles that goes along with them (`fixed`: it stays) */
  platform: (rig, poses, [wide = 0.5, long = 0.36, way = '']) => {
    const shape = block(wide as number, 0.04, long as number, FRAME, 0.2, 0.01)
    const where = (at: Placed) => {
      const legs = SIDES.filter((s) => (way === 'L' || way === 'R' ? way === s : at.ask.leg[s].on === 'foot' || way === 'both'))
      const on = (legs.length ? legs : ['L' as const]).map((s) => {
        const l = rig.leg[s]
        const q = at.q[l.end]
        return { p: add(at.j[l.end], rotate(q, [0, l.ball[1], l.ball[2] * 0.4])), up: rotate(q, l.frames[2][2]), toe: rotate(q, l.frames[2][1]) }
      })
      const up = unit(on.map((o) => o.up).reduce(add))
      const p = mul(on.map((o) => o.p).reduce(add), 1 / on.length)
      const toe = on.map((o) => o.toe).reduce(add)
      return { p: add(p, mul(up, -0.022)), q: facing(unit(cross(up, toe)), up) }
    }
    const first = where(poses[0])
    return [rigid(shape, (at) => (way === 'fixed' ? first : where(at)))]
  },
  /** a bar with one end on the floor at x, z and the other in the hands */
  landmine: (rig, _, [x = 0, z = 1.9]) => {
    const base: V3 = [(x as number) * rig.scale, 0.05, (z as number) * rig.scale]
    const hands = (at: Placed) => bothHands(rig, at).p
    return [
      fixed(block(0.24, 0.05, 0.24, IRON, 0.2, 0.01), [base[0], 0.025, base[2]]),
      cord(
        (at) => {
          const h = hands(at)
          return [base, add(h, mul(unit(sub(h, base)), 0.08))]
        },
        2,
        0.018,
        STEEL,
        0.6,
        12,
      ),
      rigid(disc(0.17, 0.028, 0), (at) => {
        const h = hands(at)
        const d = unit(sub(h, base))
        return { p: add(h, mul(d, -0.22)), q: facing(d) }
      }),
    ].map((p, i) => (i ? p : scenery(p)))
  },
  /** a sandbag across a place of the body */
  sandbag: (rig, poses, [where = 'hands', x = 0, y = 0, z = 0]) => {
    const place = placeOf(rig, poses[0], where as string)
    const bag = lathe(
      [
        [-0.34, 0.02],
        [-0.33, 0.07],
        [-0.27, 0.105],
        [-0.1, 0.115],
        [0.1, 0.115],
        [0.27, 0.105],
        [0.33, 0.07],
        [0.34, 0.02],
      ],
      SAND,
      0.05,
      20,
      true,
    )
    const by = [x, y, z].map((v) => (v as number) * rig.scale) as V3
    return [rigid(bag, (at) => ({ p: add(place(at), by) }))]
  },
  /** a loaded sled on the floor, tied to the hands: how far it is in each pose */
  sled: (rig, _, far) => {
    const z = (when: number) => {
      const i = Math.min(Math.floor(when), far.length - 1)
      const a = far[i] as number
      return (a + ((far[Math.min(i + 1, far.length - 1)] as number) - a) * (when - Math.floor(when))) * rig.scale
    }
    const sled = join(
      [block(0.62, 0.05, 0.07, FRAME, 0.3, 0.01), [0, 0.1, -0.24]],
      [block(0.62, 0.05, 0.07, FRAME, 0.3, 0.01), [0, 0.1, 0.24]],
      [block(0.05, 0.08, 0.86, FRAME, 0.3, 0.01), [-0.28, 0.04, 0]],
      [block(0.05, 0.08, 0.86, FRAME, 0.3, 0.01), [0.28, 0.04, 0]],
      [disc(0.2, 0.05, 0), [0, 0.17, 0], facing(Y, Z)],
      [rod(0.2, 0.022), [0, 0.3, 0], facing(Y, Z)],
    )
    return [rigid(sled, (_, when) => ({ p: [0, 0, z(when)] })), cord((at, when) => [bothHands(rig, at).p, [0, 0.12, z(when) - 0.28]], 2, 0.012, ROPE, 0)]
  },
  /** a skipping rope: how far around it is in each pose (degrees: 0 under the feet, 180 over the head) */
  rope: (rig, _, around) => {
    const n = 21
    return [
      cord(
        (at, when) => {
          const { l, r } = bothHands(rig, at)
          const i = Math.min(Math.floor(when), around.length - 1)
          const a = around[i] as number
          const turn = ((a + ((around[Math.min(i + 1, around.length - 1)] as number) - a) * (when - Math.floor(when))) * Math.PI) / 180
          const c = mid(l.p, r.p)
          // it brushes the floor below and clears the head above
          const far = Math.cos(turn) > 0 ? c[1] - 0.012 : 1.32 * rig.scale
          const d: V3 = [0, -Math.cos(turn) * far, Math.sin(turn) * far]
          return Array.from({ length: n }, (_, k) => {
            const u = (k / (n - 1)) * 2 - 1
            const belly = Math.sqrt(1 - u ** 4)
            const x = l.p[0] * ((1 - u) / 2) + r.p[0] * ((1 + u) / 2)
            return add([x * (1 + 0.25 * belly * (1 - u * u)), c[1], c[2]], mul(d, belly))
          })
        },
        n,
        0.006,
        BAND,
        0.1,
        6,
      ),
    ]
  },
  /** an agility ladder on the floor, along z */
  ladder: (rig, _, [x = 0]) => {
    const bars: [Shape, V3][] = []
    for (let i = 0; i <= 5; i++) bars.push([block(0.46, 0.012, 0.035, BAND, 0.05, 0.004), [0, 0.006, -0.95 + i * 0.38]])
    for (const s of [-1, 1]) bars.push([block(0.02, 0.008, 1.94, SAND, 0.05, 0.003), [s * 0.24, 0.004, 0]])
    return [scenery(fixed(join(...bars), [(x as number) * rig.scale, 0, 0]))]
  },
  /** a tower with two cords from its top, one to each hand */
  skierg: (rig, poses, [z = 0.62]) => {
    const at: V3 = [0, 0, (z as number) * rig.scale]
    return [
      scenery(fixed(join([block(0.16, 2.05, 0.1, FRAME, 0.3, 0.02), [0, 1.025, 0.06]], [block(0.5, 0.05, 0.5, FRAME, 0.3, 0.012), [0, 0.025, 0]], [lathe([[-0.05, 0.02], [-0.05, 0.22], [0.05, 0.22], [0.05, 0.02]], IRON, 0.3, 28), [0, 1.86, 0.02], facing(Z)]), at)),
      ...SIDES.map((s, i) => scenery(cord((b) => [add(at, [(i ? -1 : 1) * 0.12, 2.0, -0.06]), gripOf(rig, b, s).p], 2, 0.005, CABLE, 0.2, 6))),
      ...KINDS.handle(rig, poses, []),
    ]
  },
  /** a bike whose handles move too: the hub's z and height */
  bike: (rig, poses, [z = 0.72, y = 0.42]) => {
    const hub: V3 = [0, (y as number) * rig.scale, (z as number) * rig.scale]
    const seat = add(poses[0].j[0], [0, touch(rig, poses[0], Y, ['pelvis']) - poses[0].j[0][1] - 0.035, -0.03])
    const crank: V3 = mul(SIDES.map((s) => poses[0].j[rig.leg[s].end]).reduce(add), 0.5)
    const c: V3 = [0, crank[1] - 0.03, crank[2] + 0.05]
    return [
      fixed(lathe([[-0.05, 0.03], [-0.05, 0.27], [-0.02, 0.3], [0.02, 0.3], [0.05, 0.27], [0.05, 0.03]], IRON, 0.25, 36), hub),
      fixed(block(0.22, 0.07, 0.24, PAD, 0.12, 0.022), seat),
      fixed(tube([seat, [0, 0.06, seat[2] + 0.1]], 0.024, FRAME, 0.35), [0, 0, 0]),
      fixed(tube([[0, 0.06, seat[2]], [0, 0.06, hub[2] + 0.1]], 0.026, FRAME, 0.35), [0, 0, 0]),
      fixed(tube([hub, [0, 0.06, hub[2]]], 0.024, FRAME, 0.35), [0, 0, 0]),
      ...[seat[2] - 0.02, hub[2] + 0.12].map((v) => fixed(block(0.44, 0.04, 0.05, FRAME, 0.3, 0.01), [0, 0.02, v])),
      ...SIDES.flatMap((s, i) => {
        const side = i ? -1 : 1
        const pedal = (at: Placed) => add(at.j[rig.leg[s].end], rotate(at.q[rig.leg[s].end], [0, rig.leg[s].ball[1] - 0.015, rig.leg[s].ball[2] * 0.7]))
        return [
          cord((at) => [[side * 0.075, hub[1], hub[2]], add(gripOf(rig, at, s).p, [0, -0.02, 0])], 2, 0.013, FRAME, 0.35),
          cord((at) => [[side * 0.05, c[1], c[2]], [side * 0.075, pedal(at)[1], pedal(at)[2]]], 2, 0.012, IRON, 0.3),
          rigid(block(0.1, 0.022, 0.1, IRON, 0.2, 0.006), (at) => ({ p: pedal(at) })),
        ]
      }),
      ...KINDS.handle(rig, poses, []),
    ]
  },
}

/** The pieces of a move's equipment, given the body in each of its poses. */
export function gearOf(rig: Rig, poses: Placed[], specs: GearSpec[]): Piece[] {
  return specs.flatMap(([kind, ...params]) => {
    const make = KINDS[kind]
    if (!make) throw new Error(`gear: no ${kind}`)
    return make(rig, poses, params)
  })
}
export const GEAR_KINDS = Object.keys(KINDS)
