/*
 * What the avatar needs to act (acts.ts): a mouth that opens, eyes that pop out, eyebrows, and the things around it
 * (a chicken leg, an ambulance…), in simple shapes like the equipment (gear.ts).
 *
 * The face is measured in `e`, half the distance between the eyes, so it works for both bodies and any size of head.
 */

import type { BodyData } from './body3d'
import { ball, block, facing, hex, join, lathe, type Piece, rigid, ring, type Shape, tube } from './gear'
import { gripOf, type Placed, qmul, type Quat, type Rig, rotate, turnBy, type V3 } from './pose'

type Side = 'L' | 'R'
const SIDES = ['L', 'R'] as const
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const size = (a: V3) => Math.hypot(a[0], a[1], a[2])
const unit = (a: V3): V3 => mul(a, 1 / (size(a) || 1))
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const X: V3 = [1, 0, 0]
export const mix = (a: number, b: number, u: number) => a + (b - a) * u
/** 0 before `a`, 1 after `b`, smooth in between. */
export const rise = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// ------------------------------------------------------------------ the face
/*
 * The mouth in the mesh (body.bin): its lining is a tube that goes in from between the lips, as rings of vertices, these
 * on the right side of the face and their mirror on the left. In the middle of the face, the first ring has the edge of
 * the upper lip and that of the lower one.
 */
const LINING = [524, 710] as const
const UPPER_LIP = 520
const LOWER_LIP = 523

export interface Features {
  e: number
  /** at rest: between the eyes, the eyes, between the lips and where the jaw turns */
  mid: V3
  eye: Record<Side, V3>
  lips: V3
  hinge: V3
  head: number
}

export function featuresOf(rig: Rig): Features {
  const { material } = rig.body
  const at = (v: number): V3 => [rig.open[v * 3], rig.open[v * 3 + 1], rig.open[v * 3 + 2]]
  const eye = {} as Record<Side, V3>
  for (const s of SIDES) {
    let n = 0
    let sum: V3 = [0, 0, 0]
    for (let v = 0; v < (rig.body.core ?? rig.body.vertices); v++) {
      if (material[v] !== 4 || at(v)[0] > 0 !== (s === 'L')) continue
      sum = add(sum, at(v))
      n++
    }
    eye[s] = mul(sum, 1 / n)
  }
  const e = (eye.L[0] - eye.R[0]) / 2
  const mid = mul(add(eye.L, eye.R), 0.5)
  return { e, mid, eye, lips: mul(add(at(UPPER_LIP), at(LOWER_LIP)), 0.5), hinge: add(mid, [0, -0.9 * e, -2.7 * e]), head: rig.part.get('head')! }
}

/** From a place at rest to where the head has it now. */
const onHead = (rig: Rig, f: Features) => (at: Placed, p: V3): V3 => add(at.j[f.head], rotate(at.q[f.head], sub(p, rig.joint[f.head])))

interface Jaw {
  /** vertices and how much they go with the jaw */
  moves: [v: number, w: number][]
  /** the lining of the mouth, that has its own colour */
  inside: number[]
}
const jaws = new WeakMap<Uint8Array, Jaw>()
/**
 * What moves when the mouth opens. On the lips it goes by which one a vertex is nearer to, along the skin; from there it
 * spreads over the mesh down to the chin (all of it) and up to the nose (nothing), so it's sharp between the lips and
 * smooth on the cheeks.
 */
export function jawOf(body: BodyData): Jaw {
  const known = jaws.get(body.regionW)
  if (known) return known
  const core = body.core ?? body.vertices
  const head = body.regions.findIndex((r) => r.name === 'head')
  const onIt = new Float32Array(core)
  for (let v = 0; v < core; v++) for (let k = 0; k < 4; k++) if (body.regionIdx[v * 4 + k] === head) onIt[v] += body.regionW[v * 4 + k] / 255
  const near = new Map<number, number[]>()
  const link = (v: number, u: number) => {
    const all = near.get(v)
    if (!all) near.set(v, [u])
    else if (!all.includes(u)) all.push(u)
  }
  for (let i = 0; i < body.tris.length; i += 3) {
    const t = [body.tris[i], body.tris[i + 1], body.tris[i + 2]]
    if (t.some((v) => v >= core || onIt[v] < 0.2)) continue
    for (const v of t) for (const u of t) if (u !== v) link(v, u)
  }
  // the man's face, whose vertices are the woman's too; from between the lips
  const pos = body.pos.m
  const from = [0, pos[UPPER_LIP * 3 + 1], pos[UPPER_LIP * 3 + 2]]
  const at = (v: number): V3 => [pos[v * 3], pos[v * 3 + 1] - from[1], pos[v * 3 + 2] - from[2]]
  const far = (start: number) => {
    const out = new Map([[start, 0]])
    let edge = [start]
    while (edge.length) {
      const next = new Set<number>()
      for (const v of edge)
        for (const u of near.get(v)!) {
          const d = out.get(v)! + size(sub(at(u), at(v)))
          if (d < 0.09 && d < (out.get(u) ?? Infinity) - 1e-7) {
            out.set(u, d)
            next.add(u)
          }
        }
      edge = [...next]
    }
    return out
  }
  const [up, low] = [far(UPPER_LIP), far(LOWER_LIP)]
  const right = Array.from({ length: LINING[1] - LINING[0] + 1 }, (_, i) => LINING[0] + i)
  const mirror = new Map([...near.keys()].filter((v) => at(v)[0] > 1e-4).map((v) => [at(v).map((x) => Math.round(x * 5e3)).join(), v]))
  const inside = new Set(right)
  for (const v of right) {
    const [x, y, z] = at(v)
    // rounding can fall on either side
    for (const d of [0, 1, -1]) {
      const u = mirror.get([Math.round(-x * 5e3) + d, Math.round(y * 5e3), Math.round(z * 5e3)].join())
      if (u !== undefined) inside.add(u)
    }
  }
  const w = new Map<number, number>()
  const free: number[] = []
  for (const v of near.keys()) {
    const [x, y, z] = at(v)
    const lips = inside.has(v) || (Math.abs(x) < 0.026 && y > -0.0085 && y < 0.0095 && z > -0.018)
    if (lips) {
      const [a, b] = [up.get(v) ?? 1, low.get(v) ?? 1]
      w.set(v, rise(0.36, 0.64, a / (a + b)))
    } else if (y > 0.026 || z < -0.1 || onIt[v] < 0.5) w.set(v, 0)
    else if (Math.abs(x) < 0.012 && y < -0.01 && y > -0.036 && z > -0.03) w.set(v, 1)
    else {
      w.set(v, y < 0 ? 0.6 : 0.1)
      free.push(v)
    }
  }
  for (let round = 0; round < 160; round++)
    for (const v of free) {
      const all = near.get(v)!
      let sum = 0
      for (const u of all) sum += w.get(u)!
      // a bit past the average: it settles sooner
      w.set(v, w.get(v)! * -0.6 + (1.6 * sum) / all.length)
    }
  const out = { moves: [...w].filter(([, x]) => x > 0.004), inside: [...inside] }
  jaws.set(body.regionW, out)
  return out
}

const corners = new WeakMap<Rig, [v: number, side: number, w: number][]>()
/** Pulls the corners of the mouth out and up, 0–1: a smile, better with the mouth open. */
export function smile(rig: Rig, f: Features, at: Placed, pos: Float32Array, much: number) {
  let near = corners.get(rig)
  if (!near) {
    near = []
    const { e } = f
    for (const [v] of jawOf(rig.body).moves) {
      const side = rig.open[v * 3] > 0 ? 1 : -1
      const d = Math.hypot(rig.open[v * 3] - f.lips[0] - side * 0.82 * e, rig.open[v * 3 + 1] - f.lips[1], rig.open[v * 3 + 2] - f.lips[2] + 0.25 * e)
      const w = 1 - rise(0.1 * e, 1.15 * e, d)
      if (w > 0) near.push([v, side, w])
    }
    corners.set(rig, near)
  }
  const q = at.q[f.head]
  const ways = [-1, 1].map((side) => rotate(q, [side * 0.2 * f.e * much, 0.42 * f.e * much, -0.1 * f.e * much]))
  for (const [v, side, w] of near) {
    const by = ways[side > 0 ? 1 : 0]
    for (let k = 0; k < 3; k++) pos[v * 3 + k] += by[k] * w
  }
}

/** Opens the mouth of a body in its pose: 1 is as far as a jaw goes, and it can go further. */
export function openMouth(rig: Rig, f: Features, at: Placed, pos: Float32Array, much: number) {
  if (much < 0.02) return
  const hinge = onHead(rig, f)(at, f.hinge)
  const axis = rotate(at.q[f.head], X)
  // it turns and it also slides down and forward, so the chin doesn't sink into the neck
  const slide = rotate(at.q[f.head], [0, -0.42 * f.e * much, 0.2 * f.e * much])
  for (const [v, w] of jawOf(rig.body).moves) {
    const p: V3 = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]
    pos.set(add(add(hinge, rotate(turnBy(axis, JAW * much * w), sub(p, hinge))), mul(slide, w)), v * 3)
  }
}
/** degrees the jaw turns */
const JAW = 27

// ------------------------------------------------------------------ shapes that move
/** Turned so that its x goes this way. */
export const toward = (way: V3): Quat => facing(way)
export interface Where {
  p: V3
  q?: Quat
  /** its size, or one for each axis; 0: it isn't there */
  k?: number | V3
}
/** A shape that goes along with something and can change its size. */
export function moving(shape: Shape, where: (at: Placed, when: number) => Where): Piece {
  return {
    count: shape.at.length,
    tris: shape.tris,
    paint: shape.paint,
    put(at, out, start, when) {
      const { p, q, k = 1 } = where(at, when)
      const by: V3 = typeof k === 'number' ? [k, k, k] : k
      shape.at.forEach((v, i) => {
        const s: V3 = [v[0] * by[0], v[1] * by[1], v[2] * by[2]]
        out.set(add(p, q ? rotate(q, s) : s), (start + i) * 3)
      })
    },
  }
}
/** Something on the head: `p` is its place at rest. */
const worn = (rig: Rig, f: Features, shape: Shape, where: (when: number, at: Placed) => Where): Piece => {
  const to = onHead(rig, f)
  return moving(shape, (at, when) => {
    const { p, q, k } = where(when, at)
    return { p: to(at, p), q: q ? qmul(at.q[f.head], q) : at.q[f.head], k }
  })
}

/** A tube whose thickness changes along it and with time. */
export function hose(count: number, color: V3, gloss: number, at: (a: Placed, when: number, out: Float32Array) => { p: V3; r: number }[], sides = 8): Piece {
  let now: { p: V3; r: number }[] = []
  let ring = 0
  // `cord` draws its rings one after the other: each point asks for the next radius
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
    paint: Array.from({ length: caps + 2 }, () => [...color, gloss]).flat(),
    put(a, out, start, when) {
      now = at(a, when, out)
      let u: V3 = [0, 0, 0]
      for (ring = 0; ring < count; ring++) {
        const { p, r } = now[ring]
        const d = unit(sub(now[Math.min(ring + 1, count - 1)].p, now[Math.max(ring - 1, 0)].p))
        const from: V3 = size(u) ? u : Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
        u = unit(sub(from, mul(d, dot(from, d))))
        const v = cross(d, u)
        for (let i = 0; i < sides; i++) {
          const g = (i / sides) * Math.PI * 2
          out.set(add(p, add(mul(u, r * Math.cos(g)), mul(v, r * Math.sin(g)))), (start + ring * sides + i) * 3)
        }
      }
      out.set(now[0].p, (start + caps) * 3)
      out.set(now[count - 1].p, (start + caps + 1) * 3)
    },
  }
}

/** A flat figure with some thickness, drawn on x and y; every corner has to be seen from its middle. */
export function flat(points: [number, number][], thick: number, color: V3, gloss = 0.2, middle: [number, number] = [0, 0]): Shape {
  const n = points.length
  const at: V3[] = []
  const tris: number[] = []
  for (const z of [thick / 2, -thick / 2]) at.push(...points.map(([x, y]): V3 => [x, y, z]), [middle[0], middle[1], z * 1.6])
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    tris.push(n, i, j, n + 1 + n, n + 1 + j, n + 1 + i)
    // the edge has its own vertices, to be sharp
    const e = at.length
    at.push(at[i], at[j], at[n + 1 + i], at[n + 1 + j])
    tris.push(e, e + 2, e + 1, e + 1, e + 2, e + 3)
  }
  return { at, tris, paint: at.flatMap(() => [...color, gloss]) }
}
const star = (r: number, color: V3) => flat(Array.from({ length: 10 }, (_, i): [number, number] => [Math.sin((i * Math.PI) / 5) * r * (i % 2 ? 0.45 : 1), Math.cos((i * Math.PI) / 5) * r * (i % 2 ? 0.45 : 1)]), r * 0.35, color, 0.5)
const bolt = (r: number, color: V3): Shape =>
  join(
    [flat([[-0.1, 1], [0.42, 1], [0.12, 0.16], [-0.42, 0.16]].map(([x, y]): [number, number] => [x * r, y * r]), r * 0.22, color, 0.3, [0.02 * r, 0.58 * r])],
    [flat([[-0.12, 0.28], [0.46, 0.28], [-0.2, -1]].map(([x, y]): [number, number] => [x * r, y * r]), r * 0.22, color, 0.3, [0.04 * r, -0.1 * r])],
  )
const stretched = (s: Shape, k: V3): Shape => ({ ...s, at: s.at.map((v): V3 => [v[0] * k[0], v[1] * k[1], v[2] * k[2]]) })

// ------------------------------------------------------------------ on the face
/** How far forward the skin of the head is at some x and y, at rest. */
function faceAt(rig: Rig, f: Features, x: number, y: number): number {
  let best = 1
  let z = f.mid[2]
  for (let v = 0; v < (rig.body.core ?? rig.body.vertices); v++) {
    if (rig.open[v * 3 + 2] < f.mid[2] - f.e) continue
    const d = Math.hypot(rig.open[v * 3] - x, rig.open[v * 3 + 1] - y)
    if (d < best) {
      best = d
      z = rig.open[v * 3 + 2]
    }
  }
  return z
}

type Track = (when: number) => number

/** Eyes that pop out: how much (0: the ones of the body), their white, and where they look (x, y from −1 to 1). */
export function popEyes(rig: Rig, f: Features, much: Track, white = '#fbf7f0', look: (when: number) => [number, number] = () => [0, 0], iris = '#3b2a22'): Piece[] {
  const r = 0.5 * f.e
  const one = join([ball(r, hex(white), 0.35)], [stretched(ball(r * 0.52, hex(iris), 0.5), [1, 1, 0.4]), [0, 0, r * 0.82]], [stretched(ball(r * 0.27, hex('#120c0c'), 0.7), [1, 1, 0.4]), [0, 0, r * 0.99]])
  return SIDES.map((s) =>
    worn(rig, f, one, (when) => {
      const k = much(when)
      const [x, y] = look(when)
      return { p: add(f.eye[s], [0, 0, (0.34 * k - 0.4) * f.e]), q: qmul(turnBy([0, 1, 0], x * 32), turnBy([1, 0, 0], -y * 28)), k: k > 0.03 ? 0.75 + 0.45 * k : 0 }
    }),
  )
}
/** A cross on each eye. */
export function deadEyes(rig: Rig, f: Features, on: Track, color = '#1d1420'): Piece[] {
  const r = 0.4 * f.e
  const x = join(...[-1, 1].map((k): [Shape] => [tube([[-r, -r * k, 0], [0, 0, 0.08 * f.e], [r, r * k, 0]], 0.09 * f.e, hex(color), 0.3)]))
  return SIDES.map((s) => worn(rig, f, x, (when) => ({ p: add(f.eye[s], [0, 0, 0.16 * f.e]), k: on(when) })))
}
/** Closed eyes: a curved line, up (happy) or down. `lids`: the skin, to cover the eye too, for what's seen from near. */
export function shutEyes(rig: Rig, f: Features, on: Track, up = false, color = '#2a1b1c', lids?: string): Piece[] {
  const r = 0.46 * f.e
  const line = tube(
    Array.from({ length: 7 }, (_, i): V3 => {
      const x = (i / 3 - 1) * r
      return [x, (up ? 1 : -1) * 0.5 * (r - (x * x) / r) - (up ? 0.1 : -0.1) * f.e, 0.05 * f.e * (1 - (x * x) / (r * r))]
    }),
    0.075 * f.e,
    hex(color),
    0.2,
  )
  const lid = lids && ball(0.47 * f.e, hex(lids), 0.1)
  return SIDES.flatMap((s) => [
    ...(lid ? [worn(rig, f, lid, (when) => ({ p: add(f.eye[s], [0, 0, -0.37 * f.e]), k: on(when) }))] : []),
    worn(rig, f, line, (when) => ({ p: add(f.eye[s], [0, 0, 0.13 * f.e]), k: on(when) })),
  ])
}
/** Eyebrows: 1 furious, −1 suffering. */
export function brows(rig: Rig, f: Features, color: string, mood: Track, high: Track = () => 0): Piece[] {
  const c = hex(color).map((x) => x * 0.72 + 0.03) as V3
  const half = 0.52 * f.e
  return SIDES.map((s) => {
    const k = s === 'L' ? 1 : -1
    const y = f.eye[s][1] + 0.72 * f.e
    const [a, b, d] = [-half, 0, half].map((x) => faceAt(rig, f, f.eye[s][0] + x, y))
    const line = tube([[-half, 0, a - b], [-half * 0.4, 0.05 * f.e, (a - b) * 0.3], [half * 0.4, 0.05 * f.e, (d - b) * 0.3], [half, 0, d - b]], 0.12 * f.e, c, 0.05)
    return worn(rig, f, line, (when) => ({ p: [f.eye[s][0], y + high(when) * 0.35 * f.e, b + 0.02 * f.e], q: turnBy([0, 0, 1], k * 24 * mood(when)), k: [1, 1, 0.7] }))
  })
}
/** Teeth and tongue, for a mouth that opens so much. */
export function insideMouth(rig: Rig, f: Features, much: Track, tongue: Track = () => 0): Piece[] {
  const { e } = f
  const row = (r: number, wide: number) => tube(Array.from({ length: 9 }, (_, i): V3 => [(i / 4 - 1) * wide * e, 0, -0.5 * wide * e * (i / 4 - 1) ** 2]), r * e, hex('#fbfaf5'), 0.5)
  const jaw = (when: number, p: V3): { p: V3; q: Quat } => {
    const q = turnBy(X, JAW * much(when))
    return { p: add(add(f.hinge, rotate(q, sub(p, f.hinge))), [0, -0.42 * e * much(when), 0.2 * e * much(when)]), q }
  }
  return [
    worn(rig, f, row(0.13, 0.5), (when) => ({ p: add(f.lips, [0, 0.1 * e, -0.2 * e]), k: rise(0.12, 0.3, much(when)) })),
    worn(rig, f, row(0.1, 0.42), (when) => ({ ...jaw(when, add(f.lips, [0, -0.12 * e, -0.26 * e])), k: rise(0.25, 0.5, much(when)) })),
    worn(rig, f, stretched(ball(e * 0.5, hex('#d9606b'), 0.35), [0.72, 0.32, 1]), (when) => {
      const out = tongue(when)
      const { p, q } = jaw(when, add(f.lips, [0, -0.3 * e - 0.12 * out * e, (-0.62 + 0.75 * out) * e]))
      return { p, q: qmul(q, turnBy(X, 34 * out)), k: much(when) > 0.15 || out > 0.05 ? [1, 1, 1 + 0.35 * out] : 0 }
    }),
  ]
}
/** Drops that jump out of the head, one after the other. */
export function sweat(rig: Rig, f: Features, turns: Track, many = 5, color = '#6fc3ff', on: Track = () => 1): Piece[] {
  const drop = lathe([[-0.3, 0.001], [-0.24, 0.13], [-0.1, 0.22], [0.06, 0.2], [0.3, 0.09], [0.55, 0.001]].map(([x, r]): [number, number] => [x * f.e, r * f.e]), hex(color), 0.8, 10, true)
  return Array.from({ length: many }, (_, i) => {
    const a = ((i + 0.5) / many - 0.5) * 2.7
    return worn(rig, f, drop, (when) => {
      const u = (((turns(when) + i * 0.41) % 1) + 1) % 1
      const far = (2.1 + 1.7 * u) * f.e
      const p = add(f.mid, [Math.sin(a) * far, 0.9 * f.e + Math.cos(a) * far - 1.7 * u * u * f.e, -0.7 * f.e])
      return { p, q: turnBy([0, 0, 1], 90 - (a * 180) / Math.PI + 180), k: on(when) * (u < 0.12 ? u / 0.12 : 1 - rise(0.75, 1, u)) }
    })
  })
}

// ------------------------------------------------------------------ on the body
/** A sleeve that wraps a part of the body from `a` to `b` of the way to the next one: a bandage or a plaster cast. */
export function wrap(rig: Rig, part: string, next: string | V3, a: number, b: number, thick: number, rings: number, light = '#f7f4ec', dark = '#d8d1c3', limit = 9): Piece {
  const i = rig.part.get(part)!
  const from = rig.joint[i]
  const to = typeof next === 'string' ? sub(rig.joint[rig.part.get(next)!], from) : next
  const d = unit(to)
  const long = size(to)
  const u = unit(sub(Math.abs(d[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], mul(d, Math.abs(d[1]) > 0.9 ? d[2] : d[1])))
  const v = cross(d, u)
  const N = 22
  // how far out the body is at each height and in each direction
  const out = Array.from({ length: rings }, () => new Float32Array(N))
  const { regionIdx, regionW, vertices } = rig.body
  for (let x = 0; x < vertices; x++) {
    if (regionIdx[x * 4] !== i || regionW[x * 4] < 120) continue
    const p = sub([rig.open[x * 3], rig.open[x * 3 + 1], rig.open[x * 3 + 2]], from)
    const k = Math.round(((dot(p, d) / long - a) / (b - a)) * (rings - 1))
    const [pu, pv] = [dot(p, u), dot(p, v)]
    const r = Math.min(limit, Math.hypot(pu, pv))
    const g = Math.round(((Math.atan2(pv, pu) / (Math.PI * 2) + 1) % 1) * N) % N
    for (let near = -1; near <= 1; near++) if (out[k + near]) out[k + near][g] = Math.max(out[k + near][g], r)
  }
  for (const ring of out) {
    const most = Math.max(...ring)
    for (let g = 0; g < N; g++) if (!ring[g]) ring[g] = ring[(g + N - 1) % N] || ring[(g + 1) % N] || most * 0.9
    const soft = ring.map((_, g) => Math.max(ring[g], (ring[(g + N - 1) % N] + ring[g] + ring[(g + 1) % N]) / 3))
    ring.set(soft)
  }
  const at: V3[] = []
  const tris: number[] = []
  const paint: number[] = []
  const color = [hex(light), hex(dark)]
  const ringAt = (k: number, more: number, c: V3) => {
    const first = at.length
    for (let g = 0; g < N; g++) {
      const t = (g / N) * Math.PI * 2
      const r = out[k][g] + more
      at.push(add(mul(d, long * mix(a, b, k / (rings - 1))), add(mul(u, r * Math.cos(t)), mul(v, r * Math.sin(t)))))
      paint.push(...c, 0.05)
    }
    return first
  }
  // each turn of the bandage is a step: thicker at its start
  let last = ringAt(0, 0, color[1])
  const join2 = (next: number) => {
    for (let g = 0; g < N; g++) {
      const h = (g + 1) % N
      tris.push(last + g, next + g, next + h, last + g, next + h, last + h)
    }
    last = next
  }
  for (let k = 0; k < rings; k++) {
    if (k) join2(ringAt(k, thick * 0.72, color[1]))
    join2(ringAt(k, thick, color[0]))
  }
  join2(ringAt(rings - 1, 0, color[1]))
  return rigid({ at, tris, paint }, (now) => ({ p: now.j[i], q: now.q[i] }))
}

/** Between b and c, coming from a and going to d. */
const curve = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
/** A swollen vein along the skin of an arm or a leg: `turn` says on which side of it (0 the front, 90 outward). */
export function vein(rig: Rig, part: string, next: string, turns: number[], how: Track, thick = 0.0065, color = '#5b56a8'): Piece {
  const i = rig.part.get(part)!
  const from = rig.joint[i]
  const to = sub(rig.joint[rig.part.get(next)!], from)
  const d = unit(to)
  const side = from[0] < 0 ? -1 : 1
  const f = unit(sub([0, 0, 1], mul(d, d[2])))
  const o = mul(cross(f, d), side)
  const { regionIdx, regionW, core, vertices } = rig.body
  const own: number[] = []
  for (let v = 0; v < (core ?? vertices); v++) if (regionIdx[v * 4] === i && regionW[v * 4] > 110) own.push(v)
  const pt = (v: number): V3 => [rig.open[v * 3], rig.open[v * 3 + 1], rig.open[v * 3 + 2]]
  const path = turns.map((deg, k) => {
    const t = mix(0.16, 0.94, k / (turns.length - 1))
    const a = (deg * Math.PI) / 180
    const way = add(mul(f, Math.cos(a)), mul(o, Math.sin(a)))
    let best = own[0]
    let score = -Infinity
    for (const v of own) {
      const p = sub(pt(v), add(from, mul(to, t)))
      const r = dot(p, way)
      const off = size(sub(p, mul(way, r)))
      if (r > 0 && r - off * 3 > score) {
        score = r - off * 3
        best = v
      }
    }
    return best
  })
  return hose(path.length * 3 - 2, hex(color), 0.35, (at, when, out) => {
    const much = how(when)
    const mid = add(at.j[i], rotate(at.q[i], mul(to, 0.5)))
    const axis = rotate(at.q[i], d)
    const points = path.map((v): V3 => {
      const p: V3 = [out[v * 3], out[v * 3 + 1], out[v * 3 + 2]]
      const from = sub(p, mid)
      const away = unit(sub(from, mul(axis, dot(from, axis))))
      return add(p, mul(away, thick * (much > 0.02 ? 0.35 : -4)))
    })
    return Array.from({ length: path.length * 3 - 2 }, (_, k) => {
      const [a, u] = [Math.floor(k / 3), (k % 3) / 3]
      const near = [a - 1, a, a + 1, a + 2].map((n) => points[Math.max(0, Math.min(points.length - 1, n))])
      const p = [0, 1, 2].map((c) => curve(near[0][c], near[1][c], near[2][c], near[3][c], u)) as V3
      return { p, r: thick * much * (k === 0 || k === path.length * 3 - 3 ? 0.4 : 1) }
    })
  }, 6)
}

// ------------------------------------------------------------------ things
const SKIN_OF_CHICKEN = hex('#c2702a')
const BONE = hex('#f6ecd9')
/** A chicken leg along x, held at the origin by its bone: whole, bitten, and almost nothing. */
export function chickenLeg(stage: 0 | 1 | 2): Shape {
  const bone = join([lathe([[-0.13, 0.001], [-0.12, 0.018], [0.06, 0.016], [0.2, 0.02]], BONE, 0.4, 12, true)], [ball(0.026, BONE, 0.4), [-0.135, 0, 0.018]], [ball(0.026, BONE, 0.4), [-0.135, 0, -0.018]])
  const meat = (profile: [number, number][], color: V3) => lathe(profile, color, 0.55, 20, true)
  if (stage === 0) return join([bone], [meat([[0.03, 0.001], [0.035, 0.026], [0.08, 0.05], [0.14, 0.088], [0.2, 0.104], [0.26, 0.098], [0.305, 0.068], [0.325, 0.03], [0.33, 0.001]], SKIN_OF_CHICKEN)])
  const bite = hex('#f3d9b0')
  if (stage === 1)
    return join(
      [bone],
      [meat([[0.03, 0.001], [0.035, 0.026], [0.08, 0.05], [0.14, 0.086], [0.19, 0.098], [0.2, 0.001]], SKIN_OF_CHICKEN)],
      [meat([[0.19, 0.093], [0.2, 0.09], [0.215, 0.07], [0.222, 0.045], [0.21, 0.001]], bite)],
      [ball(0.024, BONE, 0.4), [0.235, 0.012, 0]],
    )
  return join([bone], [meat([[0.03, 0.001], [0.036, 0.026], [0.07, 0.038], [0.09, 0.03], [0.1, 0.001]], bite)], [ball(0.028, BONE, 0.4), [0.21, 0, 0.016]], [ball(0.028, BONE, 0.4), [0.21, 0, -0.016]])
}

/** A shaker along x, with its mouth at the origin: `level` is how full it is. */
export function shaker(full: Track, where: (at: Placed, when: number) => Where, drink = '#f08fb4'): Piece[] {
  const [long, wide] = [0.42, 0.098]
  const cup = (color: string, gloss: number, r = 1) => lathe([[0, 0.001], [0, wide * 0.86 * r], [1, wide * r], [1, 0.001]], hex(color), gloss, 28)
  const lid = join(
    [lathe([[-0.01, 0.001], [-0.01, wide * 1.08], [0.05, wide * 1.1], [0.05, 0.001]], hex('#4a28c9'), 0.5, 28)],
    [lathe([[-0.055, 0.001], [-0.055, 0.034], [-0.01, 0.042]], hex('#4a28c9'), 0.5, 16), [0, 0.03, 0]],
  )
  const base = lathe([[long - 0.012, 0.001], [long - 0.012, wide * 0.93], [long + 0.012, wide * 0.9], [long + 0.012, 0.001]], hex('#4a28c9'), 0.5, 28)
  // lines of the measure on its side
  const lines = join(...[0.12, 0.18, 0.24, 0.3, 0.36].map((x, i): [Shape, V3] => [block(0.006, i % 2 ? 0.05 : 0.08, 0.006, hex('#ffffff'), 0.2, 0.001), [x, 0, wide * 0.985]]))
  const along = (from: Track, to: Track) => (at: Placed, when: number): Where => {
    const { p, q, k = 1 } = where(at, when)
    const s = k as number
    const [a, b] = [from(when) * long, to(when) * long]
    return { p: add(p, rotate(q!, [a * s, 0, 0])), q, k: [Math.max(1e-3, b - a) * s, s, s] }
  }
  return [
    moving(lid, where),
    moving(base, where),
    moving(lines, where),
    // the drink stays by the mouth, and what's behind is empty
    moving(cup(drink, 0.6), along(() => 0.1, (w) => 0.1 + 0.88 * full(w))),
    moving(cup('#e4def5', 0.8, 0.97), along((w) => 0.1 + 0.88 * full(w), () => 0.985)),
  ]
}

/** An ambulance that looks toward +x, 1.5 m long, on the floor. `flash`: whose turn it is, of its two lights. */
export function ambulance(where: (at: Placed, when: number) => Where, flash: Track): Piece[] {
  const white = hex('#fbfbfd')
  const red = hex('#e5332f')
  const glass = hex('#27324a')
  const box = (w: number, h: number, d: number, c: V3, x: number, y: number, z: number, q?: Quat, gloss = 0.25, edge = 0.03): [Shape, V3, Quat?] => [block(w, h, d, c, gloss, edge), [x, y, z], q]
  const sides = [-1, 1].flatMap((s): [Shape, V3, Quat?][] => [
    box(1.42, 0.075, 0.02, red, -0.02, 0.36, s * 0.325, undefined, 0.3, 0.004),
    box(0.075, 0.24, 0.02, red, -0.4, 0.66, s * 0.325, undefined, 0.3, 0.004),
    box(0.24, 0.075, 0.021, red, -0.4, 0.66, s * 0.325, undefined, 0.3, 0.004),
    box(0.3, 0.19, 0.02, glass, 0.32, 0.66, s * 0.31, undefined, 0.8, 0.02),
    box(0.17, 0.19, 0.02, glass, -0.05, 0.68, s * 0.325, undefined, 0.8, 0.02),
  ])
  const body = join(
    box(1.02, 0.72, 0.64, white, -0.27, 0.58, 0),
    box(0.46, 0.6, 0.62, white, 0.36, 0.52, 0),
    box(0.3, 0.3, 0.62, white, 0.62, 0.36, 0),
    box(0.02, 0.26, 0.54, glass, 0.6, 0.66, 0, turnBy([0, 0, 1], 24), 0.8, 0.02),
    box(1.5, 0.07, 0.6, hex('#3a3848'), -0.01, 0.2, 0),
    ...[-1, 1].map((s): [Shape, V3, Quat?] => [ball(0.045, hex('#ffe9a3'), 0.9), [0.77, 0.36, s * 0.2]]),
    ...sides,
  )
  const wheel = join(
    [lathe([[-0.05, 0.001], [-0.05, 0.13], [-0.03, 0.15], [0.03, 0.15], [0.05, 0.13], [0.05, 0.001]], hex('#23212b'), 0.2, 24)],
    [lathe([[-0.056, 0.001], [-0.056, 0.07], [0.056, 0.07], [0.056, 0.001]], hex('#c9c8d6'), 0.6, 8)],
  )
  const on = (p: V3, q?: Quat, k: Where['k'] = 1) => (at: Placed, when: number): Where => {
    const w = where(at, when)
    const s = (w.k ?? 1) as number
    return { p: add(w.p, w.q ? rotate(w.q, mul(p, s)) : mul(p, s)), q: w.q ? (q ? qmul(w.q, q) : w.q) : q, k: typeof k === 'number' ? k * s : (k.map((x) => x * s) as V3) }
  }
  const light = (s: number, color: string, mine: Track) => {
    const c = hex(color)
    // lit, it's bigger and has rays
    const rays = join([ball(0.08, c, 0.9)], ...Array.from({ length: 7 }, (_, i): [Shape, V3, Quat] => {
      const a = (i / 6) * 180
      return [block(0.13, 0.026, 0.026, c, 0.9, 0.006), rotate(turnBy([0, 0, 1], a), [0.2, 0, 0]), turnBy([0, 0, 1], a)]
    }))
    return [moving(ball(0.075, c, 0.9), on([0.02 + s * 0.13, 0.97, 0])), moving(rays, (at, when) => ({ ...on([0.02 + s * 0.13, 0.99, 0.02])(at, when), k: mine(when) }))]
  }
  return [
    moving(body, where),
    ...[-0.46, 0.46].flatMap((x) => [-1, 1].map((z) => moving(wheel, on([x, 0.15, z * 0.29], turnBy([0, 1, 0], 90))))),
    ...light(-1, '#ff3b30', (w) => (flash(w) % 1 < 0.5 ? 1 : 0)),
    ...light(1, '#2f7bff', (w) => (flash(w) % 1 < 0.5 ? 0 : 1)),
  ].map((p) => ({ ...p, scene: true, stiff: true }))
}

/** The bar of somebody who counts too much on himself: along x, with plates bigger than he is wide. */
export function hugeBar(): Shape {
  const plate = (r: number, half: number, x: number, color: string): [Shape] => [
    lathe([[x - half, 0.02], [x - half, r * 0.95], [x - half * 0.5, r], [x + half * 0.5, r], [x + half, r * 0.95], [x + half, 0.02]], hex(color), 0.3, 36),
  ]
  return join(
    [lathe([[-1.04, 0.001], [-1.04, 0.021], [1.04, 0.021], [1.04, 0.001]], hex('#c3c2d2'), 0.7, 12)],
    ...[-1, 1].flatMap((s) => [plate(0.36, 0.045, s * 0.68, '#d7263d'), plate(0.36, 0.045, s * 0.78, '#2456d6'), plate(0.36, 0.045, s * 0.88, '#f2b01e'), plate(0.2, 0.03, s * 0.96, '#23212b')]),
  )
}

/** A waffle cone that stands on its tip: its mouth is `r` wide at height `high`. */
export function cone(r: number, high: number): Shape {
  const sides = 28
  const rows = 15
  const [light, dark] = [hex('#eab766'), hex('#b9762c')]
  const at: V3[] = []
  const tris: number[] = []
  const paint: number[] = []
  for (let k = 0; k <= rows; k++)
    for (let i = 0; i < sides; i++) {
      const a = ((i + (k % 2) / 2) / sides) * Math.PI * 2
      const t = k / rows
      // the rim is thicker
      const w = r * (0.05 + 0.95 * t) * (k >= rows - 1 ? 1.05 : 1)
      at.push([w * Math.cos(a), high * t, w * Math.sin(a)])
      paint.push(...(i % 3 === (k >> 1) % 3 || i % 3 === (300 - (k >> 1)) % 3 ? dark : light), 0.08)
    }
  for (let k = 0; k < rows; k++)
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      const [a, b] = [k * sides, (k + 1) * sides]
      tris.push(a + i, b + i, b + j, a + i, b + j, a + j)
    }
  return { at, tris, paint }
}

/** A drop that runs down: its top is at the origin and it hangs 1 long. */
export const drip = (color: V3): Shape => {
  const s = lathe([[0, 0.001], [0.02, 0.5], [0.35, 0.42], [0.62, 0.62], [0.82, 0.7], [0.95, 0.45], [1, 0.001]], color, 0.5, 14, true)
  return { ...s, at: s.at.map(([x, y, z]): V3 => [y, -x, z]) }
}

/** A crutch from under the arm to the floor. */
export function crutch(rig: Rig, side: Side, foot: (at: Placed, when: number) => V3): Piece[] {
  const wood = hex('#c89b62')
  const arm = rig.part.get(`upperarm.${side}`)!
  const s = side === 'L' ? 1 : -1
  const top = (at: Placed): V3 => add(at.j[arm], [s * 0.03, -0.15, 0.02])
  const line = (out: number, to: number) => (at: Placed, when: number) => {
    const [a, b] = [top(at), foot(at, when)]
    const d = unit(sub(b, a))
    const wide = unit(cross(d, [1, 0, 0]))
    const far = size(sub(b, a))
    const on = (t: number, w: number): V3 => add(add(a, mul(d, far * t)), mul(wide, w))
    return [on(0, out), on(0.1, out * 1.25), on(0.5, out * 1.1), on(to, 0), on(1, 0)]
  }
  return [
    hose(5, wood, 0.25, (at, when) => line(0.055, 0.72)(at, when).map((p) => ({ p, r: 0.014 }))),
    hose(5, wood, 0.25, (at, when) => line(-0.055, 0.72)(at, when).map((p) => ({ p, r: 0.014 }))),
    moving(block(0.045, 0.05, 0.19, hex('#3b3550'), 0.1, 0.02), (at) => ({ p: top(at) })),
    moving(block(0.03, 0.03, 0.15, hex('#3b3550'), 0.1, 0.012), (at) => ({ p: gripOf(rig, at, side).p })),
    moving(ball(0.03, hex('#2a2733'), 0.1), (at, when) => ({ p: foot(at, when) })),
  ]
}

/** What comes out of the mouth and where it lands. `on` 0–1, `run` keeps it moving. */
export function throwUp(rig: Rig, f: Features, on: Track, run: Track, color = '#9dc63b'): Piece[] {
  const N = 16
  const to = onHead(rig, f)
  const path = (at: Placed, u: number): V3 => {
    const from = to(at, add(f.lips, [0, -0.3 * f.e, 0.1 * f.e]))
    const way = mul(unit(rotate(at.q[f.head], [0, -0.1, 1])), 0.62)
    // thrown, and it falls to the floor
    const time = Math.sqrt((2 * Math.max(0.05, from[1])) / 9.8) * 1.1 * u
    return [from[0] + way[0] * 1.3 * time, Math.max(0.01, from[1] + way[1] * 1.3 * time - 4.9 * time * time), from[2] + way[2] * 1.3 * time]
  }
  const c = hex(color)
  const bits = ['#e0913a', '#c7dd6b', '#d95f3c', '#c7dd6b', '#e0913a', '#86ad2c']
  return [
    hose(N, c, 0.6, (at, when) =>
      Array.from({ length: N }, (_, i) => {
        const u = (i / (N - 1)) * on(when)
        const wobble = 1 + 0.12 * Math.sin(i * 1.3 - run(when) * 11) + 0.09 * Math.sin(i * 2.9 - run(when) * 17)
        return { p: path(at, u), r: on(when) > 0.03 ? f.e * (0.5 + 0.55 * u * u) * wobble : 1e-4 }
      }),
    ),
    ...bits.map((b, i) =>
      moving(ball(0.024, hex(b), 0.4), (at, when) => {
        const u = (((i / bits.length + run(when) * 0.9) % 1) + 1) % 1
        return { p: add(path(at, u * on(when)), [Math.sin(i * 2.4) * 0.05, 0.01, Math.cos(i * 2.4) * 0.05]), k: on(when) > 0.4 ? 1 : 0 }
      }),
    ),
    moving(stretched(ball(0.25, c, 0.6), [1.25, 0.1, 0.9]), (at, when) => ({ p: [path(at, 1)[0], 0.004, path(at, 1)[2]], k: rise(0.6, 1, on(when)) })),
  ]
}

/** Crumbs that jump from the mouth: `turn` goes from 0 to 1 once. */
export function crumbs(rig: Rig, f: Features, turn: Track, color = '#c2702a'): Piece[] {
  return Array.from({ length: 7 }, (_, i) => {
    const way: V3 = [Math.sin(i * 2.3) * 1.6, 0.6 + 0.7 * Math.sin(i * 4.1) ** 2, 1 + 0.5 * Math.cos(i * 3.1)]
    return worn(rig, f, ball(0.13 * f.e, hex(i % 3 ? color : '#f3d9b0'), 0.3), (when) => {
      const u = turn(when)
      return { p: add(f.lips, [way[0] * 1.7 * u * f.e, (way[1] * 2.4 * u - 5.5 * u * u) * f.e, (0.3 + way[2] * 1.5 * u) * f.e]), k: u > 0.02 && u < 0.98 ? 1 : 0 }
    })
  })
}

/** Short lines around the head of somebody who screams. */
export function rays(rig: Rig, f: Features, on: Track, color = '#8b5cff'): Piece[] {
  const line = stretched(lathe([[0, 0.001], [0.1, 0.13], [0.8, 0.09], [1, 0.001]], hex(color), 0.4, 8, true), [1, 1, 1])
  return Array.from({ length: 11 }, (_, i) => {
    const a = -28 + i * 23.6
    return worn(rig, f, line, (when) => {
      const k = on(when)
      const far = (3.3 + 0.35 * (i % 2) + 0.35 * k) * f.e
      const way: V3 = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), 0]
      return { p: add(add(f.mid, [0, 0.2 * f.e, -1.2 * f.e]), mul(way, far)), q: turnBy([0, 0, 1], a), k: k > 0.04 ? [(i % 2 ? 1 : 1.5) * f.e * k, 1.7 * f.e, 1.7 * f.e] : 0 }
    })
  })
}

/** Rings of sound that leave the mouth. */
export function shouts(rig: Rig, f: Features, turns: Track, on: Track, color = '#8b5cff'): Piece[] {
  const to = onHead(rig, f)
  return [0, 1, 2].map((i) =>
    hose(17, hex(color), 0.4, (at, when) => {
      const u = (((turns(when) + i / 3) % 1) + 1) % 1
      const middle = to(at, add(f.lips, [0, -0.5 * f.e, (1.2 + 3.4 * u) * f.e]))
      const r = (1.5 + 4.2 * u) * f.e
      const [x, y] = [rotate(at.q[f.head], X), rotate(at.q[f.head], [0, 1, 0])]
      return Array.from({ length: 17 }, (_, k) => {
        const a = (k / 16) * Math.PI * 2
        return { p: add(middle, add(mul(x, r * Math.cos(a)), mul(y, r * Math.sin(a)))), r: on(when) * f.e * 0.2 * Math.sin(Math.PI * Math.min(1, u * 1.05)) + 1e-4 }
      })
    }),
  )
}

/** Bolts of pain around a point. */
export function pains(place: (at: Placed) => { p: V3; out: V3 }, on: Track, color = '#ff3b30', big = 0.17): Piece[] {
  return [-62, 0, 62].map((deg, i) =>
    moving(bolt(big, hex(color)), (at, when) => {
      const { p, out } = place(at)
      // on the plane of the side view: out of the body, fanned
      const way = rotate(turnBy(X, deg), out)
      const k = on(when)
      return { p: add(p, mul(way, big * (1.05 + 0.45 * k))), q: facing(cross(way, X), mul(way, -1)), k: k * (i === 1 ? 1.15 : 0.9) }
    }),
  )
}

/** Stars that go around over the head. */
export function dizzy(rig: Rig, f: Features, turns: Track, on: Track, color = '#ffc93c'): Piece[] {
  const to = onHead(rig, f)
  return [0, 1, 2, 3].map((i) =>
    moving(star(0.36 * f.e * 1.4, hex(color)), (at, when) => {
      const a = (turns(when) + i / 4) * Math.PI * 2
      return { p: to(at, add(f.mid, [Math.cos(a) * 2.6 * f.e, 3.6 * f.e, Math.sin(a) * 2.6 * f.e - f.e])), q: turnBy([0, 1, 0], (turns(when) * 720 + i * 40) % 360), k: on(when) }
    }),
  )
}

export const halo = (f: Features): Shape => {
  const r = ring(1.35 * f.e, 0.17 * f.e, hex('#ffd34d'), 0.9)
  return { ...r, at: r.at.map(([x, y, z]): V3 => [y, x, z]) }
}
/** Stalks of hay in the mouth. */
export const hay = (f: Features): Shape =>
  join(
    ...[
      [3.6, -1.1, 1.0],
      [3.3, 0.5, 1.5],
      [4.0, -0.3, 1.9],
    ].flatMap(([x, y, z]): [Shape, V3?, Quat?][] => [
      [tube([[-0.2 * f.e, 0, -0.3 * f.e], [x * 0.5 * f.e, y * 0.35 * f.e, z * 0.55 * f.e], [x * f.e, y * f.e, z * 0.8 * f.e]], 0.13 * f.e, hex('#e3b84a'), 0.15)],
      [stretched(ball(0.3 * f.e, hex('#c99a2e'), 0.1), [2.1, 0.75, 0.75]), [x * f.e, y * f.e, z * 0.8 * f.e], turnBy([0, 0, 1], (Math.atan2(y, x) * 180) / Math.PI)],
    ]),
  )
