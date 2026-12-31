/*
 * The 3D body in any position, for the exercises without photos (moves.ts). A pose says how the trunk leans and
 * bends and, for each arm and leg, either where it points or what it holds on to: the floor, a bar, the hip…
 * `settle` finds where the whole body has to be for that — hands and feet stay where they're planted, the back
 * rests on the bench, the weight falls over the feet — and `skin` bends the mesh to it.
 *
 * Room: metres, y up, the body looks toward +z and its left is +x. Lengths in the poses are for a man of the usual
 * build; they shrink with the legs of the body that wears them.
 */

import { type Affine, apply, blend, type BodyData, evenWork, NORMAL_BUILD, regionScales, regionTransforms, type Scale, type Sex, type Vec3 } from './body3d'

export type V3 = Vec3
export type Quat = [number, number, number, number]
/**
 * A direction for an arm or a leg: degrees from hanging straight down (0) to straight up (180), and in which plane:
 * 0 forward, 90 out to its own side, 180 back, −90 across the body. Third, 1: measured in the room, not on the trunk.
 */
export type Dir = [number, number?, number?]
export type Side = 'L' | 'R'
const SIDES: readonly Side[] = ['L', 'R']

/** What can be said of each side on its own (with L or R after the name) or of both at once. */
interface Limb {
  /** thigh, seen from the hips */
  leg: Dir
  /** bend of the knee; of a planted leg too, which decides how low the body goes. null: whatever it takes */
  knee: number | null
  /** the thigh turned on itself, outward */
  spin: number
  /** pointed toes (+) or pulled up (−) */
  foot: number
  /** planted on something this high (0 the floor), below where `leg` and `knee` put it */
  sole: number
  /** where it's planted: x to its side, z, and how high */
  step: [number, number, number?]
  /** planted where it was in the pose before, moved by x (to its side), z, y */
  stay: 1 | 0 | [number, number, number?]
  /** turned out */
  toe: number
  /** heel raised, on the ball of the foot, or toes raised, on the heel */
  heel: number
  toes: number
  /** on the knee and the shin: 0 the top of the foot on the floor, 1 the toes tucked; and on something this high */
  kneel: number | [number, number]
  /** the leg lies on something this high */
  lie: number
  /** upper arm, seen from the chest */
  arm: Dir
  elbow: number | null
  /** the upper arm turned on itself, outward */
  rot: number
  /** the forearm, instead of `elbow` and `rot` */
  fore: Dir
  /** the arm lies on something this high */
  low: number
  /** palm: 0 facing the body, 90 facing the way the elbow bends, −90 away from it */
  grip: number
  /** the hand bent toward the palm (+) or back (−) */
  wrist: number
  /** the palm flat on something this high, or on a wall */
  palm: number | 'wall'
  /** where the fingers point on it: 0 forward, + outward */
  fingers: number
  /** on the forearm: how high what's under it is */
  prop: number
  /** the hand on a part of the body (SPOTS), moved by x (outward), y, z */
  hand: [string, number?, number?, number?]
  /** hands stay where they were in the pose before, or moved by x (to its side), z, y */
  hold: 1 | 0 | [number, number, number?]
  /** which way the elbow points when the hand decides (seen from the chest) */
  elbows: Dir
  /** which way the knee points when the foot decides */
  knees: Dir
  /** shoulder raised, and moved forward */
  shrug: number
  reach: number
}
type Sided<T> = { [K in keyof T as K extends string ? K | `${K}L` | `${K}R` : never]?: T[K] }

export interface Pose extends Sided<Limb> {
  /** where the hips are, more or less */
  x?: number
  y?: number
  z?: number
  /** the trunk leans forward: 0 upright, 90 face down, −90 on the back; to its left; turned to its left */
  lean?: number
  roll?: number
  turn?: number
  /** rolled over on its own long axis, to its left */
  over?: number
  /** the spine: bent forward (+) or arched, to the left, twisted to the left */
  bend?: number
  side?: number
  twist?: number
  /** the head: down, to the left shoulder, looking left */
  nod?: number
  tilt?: number
  look?: number
  /** both hands on one thing: where its middle is seen from the shoulders (a direction, and how far: 1 arms straight) */
  bar?: [number, number, number, number?]
  /** or on a part of the body, moved by y and z */
  barat?: [string, number?, number?]
  /** half the width of the grip */
  wide?: number
  /** palms on it: over, under or facing each other */
  hands?: 'over' | 'under' | 'in'
  /** parts of the body that lie on something, and how high it is */
  rest?: [string, number][]
  /** 0: don't look for balance over the feet */
  poise?: number
  /** the hands are on what they held in the pose before, and the whole body goes with them */
  keep?: 1
}

// ------------------------------------------------------------------ small maths
const RAD = Math.PI / 180
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const along = (a: V3, d: V3, k: number): V3 => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const size = (a: V3) => Math.hypot(a[0], a[1], a[2])
const unit = (a: V3): V3 => mul(a, 1 / (size(a) || 1))
const lerp = (a: number, b: number, u: number) => a + (b - a) * u
const mix3 = (a: V3, b: V3, u: number): V3 => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** The part of `v` across `axis`, or of `other` when there's hardly any. */
function across(v: V3, axis: V3, other: V3 = [0, 0, 1]): V3 {
  const p = along(v, axis, -dot(v, axis))
  if (size(p) > 1e-3) return unit(p)
  const q = along(other, axis, -dot(other, axis))
  return size(q) > 1e-3 ? unit(q) : unit(cross(axis, [1, 0, 0]))
}

export const turnBy = (axis: V3, degrees: number): Quat => {
  const s = Math.sin((degrees * RAD) / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos((degrees * RAD) / 2)]
}
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
const back = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]]
export function rotate(q: Quat, v: V3): V3 {
  const u: V3 = [q[0], q[1], q[2]]
  const t = mul(cross(u, v), 2)
  return add(along(v, t, q[3]), cross(u, t))
}
const X: V3 = [1, 0, 0]
const Y: V3 = [0, 1, 0]
const Z: V3 = [0, 0, 1]
const STILL: Quat = [0, 0, 0, 1]
const qx = (d: number) => turnBy(X, d)
const qy = (d: number) => turnBy(Y, d)
const qz = (d: number) => turnBy(Z, d)

function slerp(a: Quat, b: Quat, u: number): Quat {
  let c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const s = c < 0 ? -1 : 1
  c = Math.min(1, Math.abs(c))
  const t = Math.acos(c)
  const [p, q] = t < 1e-4 ? [1 - u, u] : [Math.sin((1 - u) * t) / Math.sin(t), Math.sin(u * t) / Math.sin(t)]
  const r = [0, 1, 2, 3].map((i) => a[i] * p + s * b[i] * q)
  const l = Math.hypot(...r)
  return r.map((v) => v / l) as Quat
}

/** Three directions at right angles: across, along (`long`) and out of the front. */
type Frame = [V3, V3, V3]
function frame(long: V3, front: V3): Frame {
  const y = unit(long)
  const z = across(front, y)
  return [cross(y, z), y, z]
}
/** The outline's steps (metres), and how far below the chest's joint it starts. */
const SLICE = 0.02
const BELOW = 0.6

/** The turn that takes one frame to the other. */
function turnOf(from: Frame, to: Frame): Quat {
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => to[0][i] * from[0][j] + to[1][i] * from[1][j] + to[2][i] * from[2][j]))
  const t = m[0][0] + m[1][1] + m[2][2]
  let q: number[]
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2
    q = [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4]
  } else {
    const i = m[0][0] > m[1][1] && m[0][0] > m[2][2] ? 0 : m[1][1] > m[2][2] ? 1 : 2
    const j = (i + 1) % 3
    const k = (i + 2) % 3
    const s = Math.sqrt(1 + m[i][i] - m[j][j] - m[k][k]) * 2
    q = [0, 0, 0, (m[k][j] - m[j][k]) / s]
    q[i] = s / 4
    q[j] = (m[j][i] + m[i][j]) / s
    q[k] = (m[k][i] + m[i][k]) / s
  }
  const l = Math.hypot(...q)
  return q.map((v) => v / l) as Quat
}

// ------------------------------------------------------------------ the skeleton of a body
/** A leg or an arm at rest: its region numbers, its two lengths and the frames of its parts. */
interface Chain {
  /** 1 on the left, −1 on the right */
  s: number
  top: number
  mid: number
  end: number
  upper: number
  lower: number
  frames: [Frame, Frame, Frame]
}
interface Arm extends Chain {
  collar: number
  /** how turned in the forearm is at rest */
  pron: number
  /** middle of a closed hand from the wrist, and the way a bar runs through it (toward the thumb) */
  grip: V3
  thumb: V3
  hand: number
}
interface Leg extends Chain {
  /** ball and heel of the foot from the ankle, on the sole */
  ball: V3
  heel: V3
  /** the vertices past the ball, and how much each one goes with the toes when they bend */
  toes: { v: number; w: number }[]
}

export interface Rig {
  body: BodyData
  sex: Sex
  /** how long its legs are next to the ones the poses were written for */
  scale: number
  /** the mesh at rest, with the usual build: hands open and closed */
  open: Float32Array
  fists: Float32Array
  joint: V3[]
  arm: Record<Side, Arm>
  leg: Record<Side, Leg>
  part: Map<string, number>
  parent: number[]
  /** the outermost points of each part, to know when it touches something */
  points: V3[][]
  spots: Record<string, Spot>
  /** how far out the trunk and the head are at each height (SLICE), in front and behind, from the chest's joint */
  outline: { front: number[]; behind: number[] }
}

/** How far the front of the trunk is from the chest's joint, between these two heights over the joint. */
export const chestFront = (rig: Rig, low: number, high: number) =>
  Math.max(...rig.outline.front.slice(Math.floor((low + BELOW) / SLICE), Math.floor((high + BELOW) / SLICE) + 1))

/** The legs (hip to sole) of the man the poses are written for. */
const LEGS = 0.87

/** Places for a hand: a part of the body, where along it (0 at its joint, 1 at the next) and which side of it. */
const SPOTS: Record<string, [part: string, t: number, dir: V3]> = {
  hip: ['pelvis', 0.9, [1, 0.1, 0.25]],
  waist: ['abs', 0.4, [1, 0, 0.2]],
  belly: ['abs', 0.45, [0.25, 0, 1]],
  chest: ['chest', 0.62, [0.45, 0, 1]],
  collar: ['chest', 0.86, [0.5, 0.2, 1]],
  sternum: ['chest', 0.6, [0, 0, 1]],
  low: ['pelvis', 0.4, [0.2, 0, 1]],
  back: ['abs', 0.4, [0.3, 0, -1]],
  bum: ['pelvis', 0, [0.6, -0.2, -1]],
  nape: ['head', 0.45, [0.35, 0.1, -1]],
  temple: ['head', 0.5, [1, 0, 0.15]],
  chin: ['head', 0.05, [0.3, -0.3, 1]],
  shoulder: ['shoulder', 0.95, [0.1, 0.5, 1]],
  elbow: ['upperarm', 0.95, [0.3, 0, 1]],
  thigh: ['thigh', 0.5, [0.1, 0, 1]],
  knee: ['thigh', 0.97, [0.1, 0, 1]],
  under: ['thigh', 0.75, [0, 0, -1]],
  shin: ['calf', 0.5, [0.1, 0, 1]],
  calf: ['calf', 0.35, [0, 0, -1]],
  achilles: ['calf', 0.86, [0, 0, -1]],
  ankle: ['calf', 0.95, [0.2, 0, 1]],
  toes: ['foot', 0.75, [0, 1, 0.2]],
  sole: ['foot', 0.6, [0, -1, 0]],
  traps: ['chest', 0.97, [0, 0.35, -1]],
}
interface Spot {
  part: number
  /** on the skin, at rest, and the way out of it */
  at: V3
  out: V3
}

const rigs = new WeakMap<object, Partial<Record<Sex, Rig>>>()

/** `scales`: for a body of another build than the usual. `shift`: how far each vertex goes from there (body-fat.ts). */
export function rigOf(body: BodyData, sex: Sex, scales?: Record<string, Scale>, shift?: Float32Array | null): Rig {
  const known = rigs.get(scales ?? body.pos)?.[sex]
  if (known && (!scales || known.body === body)) return known
  const parts = regionTransforms(body, sex, scales ?? regionScales(evenWork(), NORMAL_BUILD))
  const part = new Map(body.regions.map((r, i) => [r.name, i]))
  const at = (name: string) => part.get(name)!
  const joint = body.regions.map((r, i) => apply(parts[i], ...r[sex].head))
  const tip = body.regions.map((r, i) => apply(parts[i], ...r[sex].tail))
  const open = blend(body, sex, parts as Affine[])
  if (shift) for (let i = 0; i < open.length; i++) open[i] += shift[i]
  const core = body.core ?? body.vertices
  const own: number[][] = body.regions.map(() => [])
  for (let v = 0; v < core; v++) if (body.regionW[v * 4] > 140) own[body.regionIdx[v * 4]].push(v)
  const pt = (v: number): V3 => [open[v * 3], open[v * 3 + 1], open[v * 3 + 2]]

  const arm = {} as Record<Side, Arm>
  const leg = {} as Record<Side, Leg>
  for (const side of SIDES) {
    const s = side === 'L' ? 1 : -1
    const [a, b, c] = [at(`upperarm.${side}`), at(`forearm.${side}`), at(`hand.${side}`)]
    const U = unit(sub(joint[b], joint[a]))
    const F = unit(sub(joint[c], joint[b]))
    const H = unit(sub(tip[c], joint[c]))
    const hinge = unit(cross(U, F))
    const [fu, ff] = [cross(hinge, U), cross(hinge, F)]
    // the palm: across the hand's flattest direction, looking at the body
    const palm = across([-0.61 * s, -0.66, -0.44], H)
    const thumb = mul(unit(cross(H, palm)), -s)
    const inward = mul(cross(F, ff), s)
    const len = size(sub(tip[c], joint[c]))
    let flat = 0
    for (const v of own[c]) {
      const p = sub(pt(v), joint[c])
      if (dot(p, H) < len * 0.5) flat = Math.max(flat, dot(p, palm))
    }
    arm[side] = {
      s,
      collar: at(`shoulder.${side}`),
      top: a,
      mid: b,
      end: c,
      upper: size(sub(joint[b], joint[a])),
      lower: size(sub(joint[c], joint[b])),
      frames: [frame(U, fu), frame(F, ff), frame(H, palm)],
      pron: Math.atan2(dot(across(palm, F), ff), dot(across(palm, F), inward)) / RAD,
      grip: add(mul(H, len * 0.46), mul(palm, len * 0.13)),
      thumb,
      hand: flat,
    }
    const [t, k, f] = [at(`thigh.${side}`), at(`calf.${side}`), at(`foot.${side}`)]
    const T = unit(sub(joint[k], joint[t]))
    const S = unit(sub(joint[f], joint[k]))
    const toe = unit([tip[f][0] - joint[f][0], 0, tip[f][2] - joint[f][2]])
    let floor = Infinity
    let heel = Infinity
    for (const v of own[f]) {
      const p = sub(pt(v), joint[f])
      floor = Math.min(floor, p[1])
      heel = Math.min(heel, dot(p, toe))
    }
    const reach = Math.hypot(tip[f][0] - joint[f][0], tip[f][2] - joint[f][2])
    leg[side] = {
      s,
      top: t,
      mid: k,
      end: f,
      upper: size(sub(joint[k], joint[t])),
      lower: size(sub(joint[f], joint[k])),
      frames: [frame(T, Z), frame(S, Z), frame(toe, Y)],
      ball: along([0, floor, 0], toe, reach * 0.7),
      heel: along([0, floor, 0], toe, heel * 0.6),
      toes: own[f].map((v) => ({ v, w: smooth(-0.012, 0.022, dot(sub(pt(v), joint[f]), toe) - reach * 0.7) })).filter((t) => t.w > 0),
    }
  }

  const points = own.map((list) => {
    const out: V3[] = []
    // the farthest point in each of 60 directions spread over a sphere
    for (let i = 0; i < 60; i++) {
      const y = 1 - (2 * i + 1) / 60
      const r = Math.sqrt(1 - y * y)
      const d: V3 = [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r]
      let far = -Infinity
      let best = -1
      for (const v of list) {
        const k = open[v * 3] * d[0] + open[v * 3 + 1] * d[1] + open[v * 3 + 2] * d[2]
        if (k > far) {
          far = k
          best = v
        }
      }
      if (best >= 0) out.push(pt(best))
    }
    return out
  })

  const spots: Record<string, Spot> = {}
  for (const [name, [where, t, dir]] of Object.entries(SPOTS))
    for (const side of SIDES) {
      const i = part.get(where) ?? at(`${where}.${side}`)
      const s = side === 'L' ? 1 : -1
      const from = mix3(joint[i], tip[i], t)
      const d = unit([dir[0] * s, dir[1], dir[2]])
      // where a line from the middle of the part comes out
      let best: V3 = from
      let score = -Infinity
      for (const v of own[i]) {
        const p = sub(pt(v), from)
        const out = dot(p, d)
        const off = size(along(p, d, -out))
        if (out > 0 && out - off * 3 > score) {
          score = out - off * 3
          best = pt(v)
        }
      }
      spots[name + side] = { part: i, at: best, out: d }
    }

  const outline = { front: Array<number>(65).fill(-1), behind: Array<number>(65).fill(1) }
  body.regions.forEach((r, i) => {
    if (r.name.includes('.')) return
    for (const v of own[i]) {
      const p = sub(pt(v), joint[at('chest')])
      const k = Math.floor((p[1] + BELOW) / SLICE)
      if (Math.abs(p[0]) > 0.16 || k < 0 || k > 64) continue
      outline.front[k] = Math.max(outline.front[k], p[2])
      outline.behind[k] = Math.min(outline.behind[k], p[2])
    }
  })

  const rig: Rig = {
    body,
    sex,
    scale: (leg.L.upper + leg.L.lower - leg.L.ball[1]) / LEGS,
    open,
    fists: open,
    joint,
    arm,
    leg,
    part,
    parent: body.regions.map((r) => (r.parent == null ? -1 : at(r.parent))),
    points,
    spots,
    outline,
  }
  rig.fists = closeHands(rig, own)
  rigs.set(scales ?? body.pos, { ...rigs.get(scales ?? body.pos), [sex]: rig })
  return rig
}

/** The mesh at rest with the fingers rolled around a bar and the thumb over them. */
function closeHands(rig: Rig, own: number[][]): Float32Array {
  const out = rig.open.slice()
  const w = rig.body.regionW
  const ri = rig.body.regionIdx
  for (const side of SIDES) {
    const a = rig.arm[side]
    const wrist = rig.joint[a.end]
    const [, H, palm] = a.frames[2]
    const len = size(a.grip) / Math.hypot(0.46, 0.13)
    const knuckle = 0.46 * len
    const bar = 0.13 * len
    const verts = new Set(own[a.end])
    for (let v = 0; v < (rig.body.core ?? rig.body.vertices); v++) if (ri[v * 4] === a.end && w[v * 4] > 100) verts.add(v)
    for (const v of verts) {
      const p = sub([rig.open[v * 3], rig.open[v * 3 + 1], rig.open[v * 3 + 2]], wrist)
      let t = dot(p, H)
      let n = dot(p, palm)
      let k = dot(p, a.thumb)
      // the thumb folds over the palm
      const out3 = k - 0.24 * len
      if (out3 > 0 && t < 0.72 * len) {
        const u = clamp((t / len - 0.1) / 0.2, 0, 1)
        k -= out3 * 0.72 * u
        n += out3 * 0.95 * u
        t += out3 * 0.25 * u
      } else if (t > knuckle) {
        // the fingers go around the bar
        const r = Math.max(0.05 * len, bar - n)
        const turn = Math.min((t - knuckle) / (bar + 0.05 * len), 3.7)
        t = knuckle + r * Math.sin(turn)
        n = bar - r * Math.cos(turn)
        k *= 1 - 0.1 * Math.min(1, turn)
      }
      const q = add(wrist, add(add(mul(H, t), mul(palm, n)), mul(a.thumb, k)))
      out[v * 3] = q[0]
      out[v * 3 + 1] = q[1]
      out[v * 3 + 2] = q[2]
    }
  }
  return out
}

// ------------------------------------------------------------------ what a pose asks of each limb
/** How a knee or an elbow goes from one side to another: where the limb's end and the joint were, seen from the trunk. */
interface Swing {
  from: [end: V3, joint: V3]
  to: [end: V3, joint: V3]
  u: number
}
/** How each part of a limb is turned: upper, lower, and the hand or foot. */
type Turns = [Quat, Quat, Quat]
/** What the angles of a free limb leave out, at each end of its way: it starts and ends exactly in its pose. */
interface Mend {
  from: Turns
  to: Turns
  u: number
  /** how far into the floor its end already was there */
  deep: number
  /** how much its first bone has turned by now, when it swings past the trunk */
  way?: Quat
}
/** How high the knee and the ankle, or the elbow and the wrist, are on what the limb lies on. */
type Lie = [mid: number, end: number]
interface LooseLeg {
  dir: Dir
  knee: number
  spin: number
}
interface LooseArm {
  dir: Dir
  elbow: number
  rot: number
  flat: number | 'wall'
  fingers: number
}
type LegAsk =
  | { on: 'free'; dir: Dir; knee: number; spin: number; foot: number; lie?: Lie; mend?: Mend }
  /** planted: the ankle if the foot were flat, and how the foot is raised from there. `loose`: only its height is known yet */
  | { on: 'foot'; at: V3; yaw: number; heel: number; toes: number; knee: number | null; knees?: Dir; swing?: Swing; loose?: LooseLeg }
  | { on: 'knee'; at: V3; yaw: number; tuck: number; loose?: LooseLeg }
  /** on its way from the knee to the foot, or back: the ankle is here and the foot turned like this */
  | { on: 'ankle'; at: V3; foot: Quat; swing: Swing }

type ArmAsk =
  | { on: 'free'; dir: Dir; elbow: number; rot: number; fore?: Dir; grip: number; wrist: number; lie?: Lie; mend?: Mend }
  /** the wrist is here and the hand turned like this */
  | { on: 'hand'; at: V3; hand: Quat; elbow: number | null; elbows: Dir; swing?: Swing; loose?: LooseArm }
  | { on: 'elbow'; at: V3; yaw: number; flat: number; loose?: LooseArm }
  | { on: 'spot'; spot: string; by: V3; elbows: Dir; swing?: Swing }
  | { on: 'bar'; elbows: Dir; swing?: Swing }

interface BarAsk {
  /** from the shoulders */
  polar?: [number, number, number, number]
  spot?: [string, number, number]
  /** from the chest, once it's known: how two different kinds are mixed */
  local?: V3
  wide: number
  hands: 'over' | 'under' | 'in'
}

interface Ask {
  /** the hips: where and how they're turned, more or less */
  p: V3
  q: Quat
  /** the trunk as the pose wrote it: the next one that says the same keeps it as it ended up */
  said: string
  spine: [bend: number, side: number, twist: number]
  head: [nod: number, tilt: number, look: number]
  collar: Record<Side, [shrug: number, reach: number]>
  leg: Record<Side, LegAsk>
  arm: Record<Side, ArmAsk>
  bar?: BarAsk
  rest: [string, number][]
  /** look for balance, from side to side and back and forth */
  poise: [boolean, boolean]
  keep?: boolean
  /** how bent the toes are, on the way between two poses */
  toes?: Record<Side, number>
}

/** A body in its place: how each part is turned and where its joint is. */
export interface Placed {
  q: Quat[]
  j: V3[]
  /** what it asked for, now with every hand and foot in its place */
  ask: Ask
  /** how bent the toes are, in degrees: they stay flat when the heel is up */
  toes: Record<Side, number>
  /** how far it is from what it was asked, in metres (tests) */
  off: number
}

const ELBOWS: Dir = [50, 130]

function pick<K extends keyof Limb>(p: Pose, key: K, side: Side): Limb[K] | undefined {
  const own = (p as Record<string, unknown>)[key + side]
  return (own !== undefined ? own : (p as Record<string, unknown>)[key]) as Limb[K] | undefined
}

/** What a pose asks, given the pose before it (for what stays where it was). */
function read(rig: Rig, p: Pose, last: Placed | null): Ask {
  const k = rig.scale
  const leg = {} as Record<Side, LegAsk>
  const arm = {} as Record<Side, ArmAsk>
  const turn = p.turn ?? 0
  let planted = false
  let held = false
  for (const side of SIDES) {
    const get = <K extends keyof Limb>(key: K) => pick(p, key, side)
    const s = side === 'L' ? 1 : -1
    // ---- the leg
    const dir = get('leg') ?? [0, 0]
    const knee = get('knee')
    const spin = get('spin') ?? 0
    const free = { dir, knee: knee ?? 0, spin }
    const yaw = turn + s * (get('toe') ?? 0)
    const foot = { yaw, heel: get('heel') ?? 0, toes: get('toes') ?? 0, knee: knee === undefined ? null : knee, knees: get('knees') }
    const stay = get('stay')
    const step = get('step')
    const sole = get('sole')
    const ankle = -rig.leg[side].ball[1]
    const before = last?.ask.leg[side]
    if (stay && before && before.on !== 'free' && before.on !== 'ankle') {
      const by = Array.isArray(stay) ? stay : [0, 0, 0]
      const at = add(before.at, [by[0] * s * k, (by[2] ?? 0) * k, by[1] * k])
      leg[side] = before.on === 'knee' ? { on: 'knee', at, yaw: before.yaw, tuck: before.tuck } : { on: 'foot', at, ...foot, yaw: get('toe') === undefined ? before.yaw : yaw }
      planted = true
    } else if (step) {
      leg[side] = { on: 'foot', at: [step[0] * s * k, (step[2] ?? 0) * k + ankle, step[1] * k], ...foot }
      planted = true
    } else if (sole !== undefined) {
      leg[side] = { on: 'foot', at: [0, sole * k + ankle, 0], ...foot, loose: free }
      planted = true
    } else if (get('kneel') !== undefined) {
      const kneel = get('kneel')!
      const [tuck, high] = Array.isArray(kneel) ? kneel : [kneel, 0]
      leg[side] = { on: 'knee', at: [0, high * k, 0], yaw, tuck, loose: free }
      planted = true
    } else {
      const lie = get('lie')
      leg[side] = { on: 'free', ...free, foot: get('foot') ?? 0, lie: lie === undefined ? undefined : [lie * k + LYING + 0.02, lie * k + LYING] }
    }
    // ---- the arm
    const up = get('arm') ?? [6, 80]
    const elbow = get('elbow')
    const elbows = get('elbows') ?? ELBOWS
    const palm = get('palm')
    const hold = get('hold')
    const was = last?.ask.arm[side]
    const spot = get('hand')
    const loose = { dir: up, elbow: elbow ?? 0, rot: get('rot') ?? 0, flat: 0, fingers: turn + s * (get('fingers') ?? 0) }
    if (hold && last && was) {
      const by = Array.isArray(hold) ? hold : [0, 0, 0]
      const shift: V3 = [by[0] * s * k, (by[2] ?? 0) * k, by[1] * k]
      if (was.on === 'elbow') arm[side] = { ...was, at: add(was.at, shift) }
      else arm[side] = { on: 'hand', at: add(last.j[rig.arm[side].end], shift), hand: last.q[rig.arm[side].end], elbow: elbow === undefined ? null : elbow, elbows }
      held = true
    } else if (palm !== undefined) {
      arm[side] = {
        on: 'hand',
        at: [0, 0, 0],
        hand: STILL,
        elbow: elbow === undefined ? null : elbow,
        elbows,
        loose: { ...loose, flat: palm === 'wall' ? palm : palm * k },
      }
      held = held || palm !== 'wall'
    } else if (get('prop') !== undefined) {
      arm[side] = { on: 'elbow', at: [0, 0, 0], yaw: loose.fingers, flat: get('prop')! * k, loose }
      held = true
    } else if (spot) {
      arm[side] = { on: 'spot', spot: spotOf(spot[0], side), by: [(spot[1] ?? 0) * s, spot[2] ?? 0, spot[3] ?? 0], elbows }
    } else if (p.bar || p.barat) arm[side] = { on: 'bar', elbows }
    else {
      const low = get('low')
      arm[side] = {
        on: 'free',
        dir: up,
        elbow: elbow ?? 0,
        rot: get('rot') ?? 0,
        fore: get('fore'),
        grip: get('grip') ?? 0,
        wrist: get('wrist') ?? 0,
        lie: low === undefined ? undefined : [low * k + ELBOW, low * k + WRIST],
      }
    }
  }
  const lean = p.lean ?? 0
  const said = [lean, p.roll ?? 0, turn, p.over ?? 0].join()
  const q = last?.ask.said === said ? last.ask.q : qmul(qmul(qy(turn), qz(-(p.roll ?? 0))), qmul(qx(lean), qy(p.over ?? 0)))
  const tall = rig.leg.L.upper + rig.leg.L.lower
  const guess = last ? last.ask.p : ([0, tall, 0] as V3)
  const poise = p.poise !== 0 && !p.rest?.length && (planted ? !held : held)
  return {
    p: [p.x !== undefined ? p.x * k : last && !poise ? guess[0] : 0, p.y !== undefined ? p.y * k : guess[1], p.z !== undefined ? p.z * k : guess[2]],
    q,
    said,
    spine: [p.bend ?? 0, p.side ?? 0, p.twist ?? 0],
    head: [p.nod ?? 0, p.tilt ?? 0, p.look ?? 0],
    collar: { L: [pick(p, 'shrug', 'L') ?? 0, pick(p, 'reach', 'L') ?? 0], R: [pick(p, 'shrug', 'R') ?? 0, pick(p, 'reach', 'R') ?? 0] },
    leg,
    arm,
    bar:
      p.bar || p.barat
        ? {
            polar: p.bar ? [p.bar[0], p.bar[1], p.bar[2], p.bar[3] ?? 0] : undefined,
            spot: p.barat ? [p.barat[0], p.barat[1] ?? 0, p.barat[2] ?? 0] : undefined,
            wide: (p.wide ?? 0.24) * k,
            hands: p.hands ?? 'over',
          }
        : undefined,
    rest: (p.rest ?? []).map(([part, h]) => [part, h * k]),
    poise: [poise && p.x === undefined, poise && p.z === undefined],
    keep: !!p.keep && !!last,
  }
}

/** `xknee` is the knee of the other side. */
function spotOf(name: string, side: Side): string {
  return name[0] === 'x' ? name.slice(1) + (side === 'L' ? 'R' : 'L') : name + side
}

// ------------------------------------------------------------------ the body, given where the hips are
const dirOf = (d: Dir, s: number): V3 => {
  const [e, p] = [d[0] * RAD, (d[1] ?? 0) * RAD]
  return [Math.sin(e) * Math.sin(p) * s, -Math.cos(e), Math.sin(e) * Math.cos(p)]
}
/** Where the front of a limb looks after lifting it that way from hanging, without turning it on itself. */
const frontOf = (d: Dir, s: number): V3 => {
  const p = (d[1] ?? 0) * RAD
  return rotate(turnBy([-Math.cos(p), 0, Math.sin(p) * s], d[0]), Z)
}

/** The front of the upper arm and of the forearm: where the elbow would go on bending to, also past a right angle. */
function fronts(U: V3, F: V3, front: V3): [V3, V3] {
  const fu = across(front, U)
  return [fu, across(add(mul(fu, dot(U, F)), mul(U, -dot(fu, F))), F, fu)]
}
/** The smallest turn that takes one direction to another. */
function arc(a: V3, b: V3): Quat {
  const axis = cross(a, b)
  const s = size(axis)
  return s < 1e-9 ? STILL : turnBy(mul(axis, 1 / s), Math.atan2(s, dot(a, b)) / RAD)
}
const seen = (d: Dir, v: V3, from: Quat): V3 => (d[2] ? v : rotate(from, v))

/** A free leg from its angles, given how the hips are turned. */
function legAs(l: Leg, a: { dir: Dir; knee: number; spin: number; foot: number }, hips: Quat): Turns {
  const T = seen(a.dir, dirOf(a.dir, l.s), hips)
  let front = seen(a.dir, frontOf(a.dir, l.s), hips)
  if (a.spin) front = rotate(turnBy(T, -l.s * a.spin), front)
  const [c, s] = [Math.cos(a.knee * RAD), Math.sin(a.knee * RAD)]
  const S = add(mul(T, c), mul(front, -s))
  const up = add(mul(front, c), mul(T, s))
  const [ct, st] = [Math.cos(a.foot * RAD), Math.sin(a.foot * RAD)]
  const toe = add(mul(up, ct), mul(S, st))
  return [turnOf(l.frames[0], frame(T, front)), turnOf(l.frames[1], frame(S, up)), turnOf(l.frames[2], frame(toe, add(mul(S, -ct), mul(up, st))))]
}

/** An arm from the way of its two bones and the front of the elbow. The hand: turned like `q`, or by its angles. */
function armBy(a: Arm, U: V3, F: V3, front: V3, hand: { q?: Quat; grip?: number; wrist?: number }): Turns {
  const [fu, ff] = fronts(U, F, front)
  const inward = mul(cross(F, ff), a.s)
  let g = hand.grip ?? 0
  let end = hand.q
  if (end) {
    const palm = across(rotate(end, a.frames[2][2]), F, ff)
    g = Math.atan2(dot(palm, ff), dot(palm, inward)) / RAD
    if (g > 130) g -= 360
  } else {
    const palm = add(mul(inward, Math.cos(g * RAD)), mul(ff, Math.sin(g * RAD)))
    const w = (hand.wrist ?? 0) * RAD
    end = turnOf(a.frames[2], frame(add(mul(F, Math.cos(w)), mul(palm, Math.sin(w))), add(mul(palm, Math.cos(w)), mul(F, -Math.sin(w)))))
  }
  // the forearm takes half of the hand's turn
  return [turnOf(a.frames[0], frame(U, fu)), qmul(turnBy(F, (-a.s * (g - a.pron)) / 2), turnOf(a.frames[1], frame(F, ff))), end]
}

/** The two bones of an arm from its angles, given how the chest is turned. */
function armWay(a: Arm, d: { dir: Dir; elbow: number; rot: number; fore?: Dir }, chest: Quat): { U: V3; F: V3; front: V3 } {
  const U = seen(d.dir, dirOf(d.dir, a.s), chest)
  let front = seen(d.dir, frontOf(d.dir, a.s), chest)
  if (d.rot) front = rotate(turnBy(U, -a.s * d.rot), front)
  if (!d.fore) {
    const e = d.elbow * RAD
    return { U, F: add(mul(U, Math.cos(e)), mul(across(front, U), Math.sin(e))), front }
  }
  const F = seen(d.fore, dirOf(d.fore, a.s), chest)
  const p = along(F, U, -dot(F, U))
  // nearly straight: keep the elbow facing where it was
  const k = smooth(0.02, 0.25, size(p))
  return { U, F, front: across(add(mul(front, 1 - k), mul(size(p) > 1e-4 ? unit(p) : front, k)), U) }
}
/** A free arm from its angles. */
function armAs(a: Arm, d: Extract<ArmAsk, { on: 'free' }>, chest: Quat): Turns {
  const { U, F, front } = armWay(a, d, chest)
  return armBy(a, U, F, front, d)
}

/** Each part seen from the one before it, and back. */
const chained = ([a, b, c]: Turns): Turns => [a, qmul(back(a), b), qmul(back(b), c)]
const unchained = ([a, b, c]: Turns): Turns => [a, qmul(a, b), qmul(qmul(a, b), c)]
/** What has to be added to `from` to get `to`. */
function missing(from: Turns, to: Turns): Turns {
  const [f, t] = [chained(from), chained(to)]
  return f.map((q, i) => qmul(back(q), t[i])) as Turns
}
function mended(q: Turns, m: Mend): Turns {
  return unchained(
    chained(q).map((v, i) => (m.way && !i ? qmul(qmul(v, m.from[0]), m.way) : qmul(qmul(v, slerp(STILL, m.from[i], 1 - m.u)), slerp(STILL, m.to[i], m.u)))) as Turns,
  )
}

/** The joint between two bones that go from `a` toward `to`, bending toward `hint`, and no lower than `above`. */
function bend(a: V3, to: V3, upper: number, lower: number, hint: V3, above = -9): { mid: V3; end: V3; out: V3; gap: number } {
  const d = sub(to, a)
  const dist = size(d) || 1e-6
  const u = mul(d, 1 / dist)
  const far = clamp(dist, Math.abs(upper - lower) + 0.01, upper + lower - 1e-4)
  let out = across(hint, u)
  const x = (upper * upper - lower * lower + far * far) / (2 * far)
  const foot = along(a, u, x)
  const high = Math.sqrt(Math.max(0, upper * upper - x * x))
  const need = (above - foot[1]) / (high || 1e-6)
  if (out[1] < need) {
    // around the line between its ends, as little as it takes
    const side = cross(u, out)
    const top = Math.atan2(side[1], out[1])
    const off = Math.acos(clamp(need / (Math.hypot(out[1], side[1]) || 1e-6), -1, 1))
    const t = top > 0 ? top - off : top + off
    out = add(mul(out, Math.cos(t)), mul(side, Math.sin(t)))
  }
  return { mid: along(foot, out, high), end: along(a, u, far), out, gap: dist - far }
}
/** Where the joint looks when the limb's end is toward `d`, part of the way of its swing. */
function swung({ from, to, u }: Swing, d: V3): V3 {
  // each end's own way, carried along with the limb
  const carry = ([end, out]: [V3, V3]) => {
    const axis = cross(end, d)
    const s = size(axis)
    return across(s < 1e-6 ? out : rotate(turnBy(mul(axis, 1 / s), Math.atan2(s, dot(end, d)) / RAD), out), d)
  }
  const [a, b] = [carry(from), carry(to)]
  return rotate(turnBy(d, (Math.atan2(dot(cross(a, b), d), dot(a, b)) / RAD) * u), a)
}
/** How far apart the ends of two bones are at this bend. */
const span = (upper: number, lower: number, angle: number) => Math.sqrt(upper * upper + lower * lower + 2 * upper * lower * Math.cos(angle * RAD))

/** How high the wrist is with the palm on something, the knee on the floor, and so on. */
const KNEE = 0.052
const SHIN = 0.05
const TUCK = 0.115
const ELBOW = 0.036
const WRIST = 0.032
const LYING = 0.045
/** How far toes bend back. */
const MOST_TOES = 72
/** Hips lower than this: the body is lying or sitting, and the floor carries its legs. */
const LOW = 0.3
/** How much the trunk gives when it lies on something. */
const SOFT = 0.03

/** Turned flat hand: palm along −normal, fingers toward `yaw` (on a wall, up). */
function flatHand(rig: Rig, side: Side, flat: number | 'wall', fingers: number, facing: Quat): Quat {
  const a = rig.arm[side]
  const wall = flat === 'wall'
  const long: V3 = wall ? rotate(qmul(facing, qz(-fingers)), Y) : [Math.sin(fingers * RAD), 0, Math.cos(fingers * RAD)]
  return turnOf(a.frames[2], frame(long, wall ? rotate(facing, Z) : [0, -1, 0]))
}

/** The foot of a planted leg: how it's turned and where the ankle is. */
function footOf(leg: Leg, f: Extract<LegAsk, { on: 'foot' }>): { q: Quat; ankle: V3 } {
  const flat = turnOf(leg.frames[2], frame([Math.sin(f.yaw * RAD), 0, Math.cos(f.yaw * RAD)], Y))
  const side = rotate(qy(f.yaw), X)
  const [tilt, pivot] = f.heel ? [f.heel, leg.ball] : [-f.toes, leg.heel]
  const q = qmul(turnBy(side, tilt), flat)
  const p = add(f.at, rotate(flat, pivot))
  return { q, ankle: sub(p, rotate(q, pivot)) }
}

interface Built {
  q: Quat[]
  j: V3[]
  /** what each contact is missing */
  gaps: number[]
}

function build(rig: Rig, ask: Ask, at: V3, turn: Quat): Built {
  const n = rig.joint.length
  const q: Quat[] = new Array(n).fill(STILL)
  const j: V3[] = new Array(n).fill(at)
  const gaps: number[] = []
  const put = (part: number, parent: number, turned: Quat) => {
    q[part] = turned
    j[part] = parent < 0 ? at : add(j[parent], rotate(q[parent], sub(rig.joint[part], rig.joint[parent])))
  }
  const id = (name: string) => rig.part.get(name)!
  const [bendBy, sideBy, twistBy] = ask.spine
  const [nod, tilt, look] = ask.head
  const share = (b: number, s: number, t: number): Quat => qmul(qmul(qy(t), qz(-s)), qx(b))
  put(id('pelvis'), -1, turn)
  put(id('abs'), id('pelvis'), qmul(turn, share(bendBy * 0.5, sideBy * 0.5, twistBy * 0.4)))
  put(id('chest'), id('abs'), qmul(q[id('abs')], share(bendBy * 0.5, sideBy * 0.5, twistBy * 0.6)))
  const chest = id('chest')
  const [neck, head] = [id('neck'), id('head')]
  put(neck, chest, qmul(q[chest], share(nod * 0.5, tilt * 0.5, look * 0.4)))
  put(head, neck, qmul(q[neck], share(nod * 0.5, tilt * 0.5, look * 0.6)))
  for (let i = 0; i < 3 && j[head][1] < 0.3; i++) {
    // the floor lifts it
    const deep = -lowest(rig, { q, j }, head)
    if (deep < 0.004) break
    const way = add(sub(j[head], j[neck]), rotate(q[head], [0, 0.1, 0]))
    const axis = cross(way, Y)
    const up = turnBy(unit(axis), Math.min(deep / Math.max(0.08, size(axis)), 0.5) / RAD / 2)
    put(neck, chest, qmul(up, q[neck]))
    put(head, neck, qmul(up, qmul(up, q[head])))
  }
  const yawed = qy(Math.atan2(rotate(turn, Z)[0], rotate(turn, Z)[2]) / RAD)
  const room = rotate(turn, Z)
  const facing = Math.hypot(room[0], room[2]) > 0.3 ? yawed : STILL
  /** Turns a bone from one direction to another, and all that hangs from it. */
  const aim = (parts: number[], from: V3, to: V3) => {
    const r = arc(from, to)
    for (const i of parts) q[i] = qmul(r, q[i])
  }

  // ---- legs
  for (const side of SIDES) {
    const l = rig.leg[side]
    const a = ask.leg[side]
    const pelvis = id('pelvis')
    put(l.top, pelvis, STILL)
    const hip = j[l.top]
    if (a.on === 'free') {
      const ends = [l.mid, l.end]
      let turns = legAs(l, a, turn)
      if (a.mend) turns = mended(turns, a.mend)
      ;[q[l.top], q[l.mid], q[l.end]] = turns
      const T = () => rotate(q[l.top], l.frames[0][1])
      const S = () => rotate(q[l.mid], l.frames[1][1])
      const joints = () => {
        j[l.mid] = along(hip, T(), l.upper)
        j[l.end] = along(j[l.mid], S(), l.lower)
      }
      joints()
      if (a.lie || hip[1] < LOW) {
        // down to what it lies on, or carried by the floor: first the knee and then the ankle
        const [knee, ankle] = a.lie ?? [LYING + 0.02, LYING]
        const to = a.lie ? lay : stop
        const t = T()
        aim([l.top, ...ends], t, to(hip, t, l.upper, knee))
        joints()
        const d = S()
        aim(ends, d, to(j[l.mid], d, l.lower, ankle))
        joints()
        continue
      }
      let up = 0
      for (let i = 0; i < 8 && j[l.end][1] < 0.25; i++) {
        // standing: the toes come up, and then the knee bends, as when one walks
        const deep = -lowest(rig, { q, j, toes: ask.toes }, l.end) - (a.mend?.deep ?? 0)
        if (deep < 0.003) break
        if (!i) {
          const down = Math.max(0, Math.asin(clamp(-rotate(q[l.end], l.frames[2][1])[1], -1, 1)) / RAD)
          q[l.end] = qmul(turnBy(unit(cross(S(), rotate(q[l.mid], l.frames[1][2]))), Math.min(35, deep / 0.15 / RAD, down)), q[l.end])
          turns = [q[l.top], q[l.mid], q[l.end]]
          continue
        }
        up += deep
        ;[q[l.top], q[l.mid], q[l.end]] = turns
        joints()
        const r = bend(hip, along(j[l.end], Y, up), l.upper, l.lower, rotate(q[l.top], l.frames[0][2]))
        aim([l.top, ...ends], T(), unit(sub(r.mid, hip)))
        aim(ends, S(), unit(sub(r.end, r.mid)))
        joints()
      }
      continue
    }
    const loose = a.on === 'ankle' ? undefined : a.loose
    let T: V3 = [0, -1, 0]
    let S: V3 = T
    let front: V3 = Z
    if (loose) {
      T = seen(loose.dir, dirOf(loose.dir, l.s), turn)
      front = seen(loose.dir, frontOf(loose.dir, l.s), turn)
      if (loose.spin) front = rotate(turnBy(T, -l.s * loose.spin), front)
      const knee = a.on === 'knee' ? 90 : loose.knee
      S = add(mul(T, Math.cos(knee * RAD)), mul(front, -Math.sin(knee * RAD)))
    }
    if (a.on === 'foot' || a.on === 'ankle') {
      const { q: turned, ankle } = a.on === 'foot' ? footOf(l, a) : { q: a.foot, ankle: a.at }
      let to = ankle
      if (a.on === 'ankle') gaps.push(Math.max(0, size(sub(ankle, hip)) - (l.upper + l.lower) * 0.9985))
      else if (a.loose) {
        // only its height is known: straight under (or over) where the leg points
        const end = along(along(hip, T, l.upper), S, l.lower)
        gaps.push(end[1] - ankle[1])
        to = end
      } else if (a.knee != null) gaps.push(size(sub(ankle, hip)) - span(l.upper, l.lower, a.knee))
      else gaps.push(Math.max(0, size(sub(ankle, hip)) - (l.upper + l.lower) * 0.9985))
      const toe = rotate(turned, l.frames[2][1])
      const up = rotate(turned, l.frames[2][2])
      const hint = a.swing
        ? rotate(turn, swung(a.swing, rotate(back(turn), unit(sub(to, hip)))))
        : a.on === 'foot' && a.knees
          ? seen(a.knees, dirOf(a.knees, l.s), turn)
          : add(mul(toe, 0.6), mul(up, 0.8))
      const r = bend(hip, to, l.upper, l.lower, loose ? front : hint, KNEE)
      T = unit(sub(r.mid, hip))
      S = unit(sub(r.end, r.mid))
      q[l.top] = turnOf(l.frames[0], frame(T, across(r.out, T)))
      j[l.mid] = r.mid
      q[l.mid] = turnOf(l.frames[1], frame(S, across(r.out, S)))
      j[l.end] = r.end
      q[l.end] = turned
      continue
    }
    // on the knee
    const knee: V3 = a.loose ? along(hip, T, l.upper) : a.at
    gaps.push(a.loose ? knee[1] - KNEE - a.at[1] : size(sub(knee, hip)) - l.upper)
    T = unit(sub(knee, hip))
    const low = a.tuck > 0.5 ? TUCK : SHIN
    const base = a.loose ? a.at[1] : a.at[1] - KNEE
    const behind: V3 = [-Math.sin(a.yaw * RAD), 0, -Math.cos(a.yaw * RAD)]
    const slope = clamp((base + low - knee[1]) / l.lower, -1, 1)
    S = add(mul(behind, Math.sqrt(1 - slope * slope)), [0, slope, 0])
    front = across([0, -1, 0], S)
    j[l.mid] = along(hip, T, l.upper)
    q[l.top] = turnOf(l.frames[0], frame(T, across(mul(S, -1), T, front)))
    q[l.mid] = turnOf(l.frames[1], frame(S, front))
    j[l.end] = along(j[l.mid], S, l.lower)
    const toe: V3 = a.tuck > 0.5 ? add(mul(behind, -0.35), [0, -0.94, 0]) : add(mul(behind, 0.98), [0, -0.17, 0])
    q[l.end] = turnOf(l.frames[2], frame(toe, a.tuck > 0.5 ? mul(behind, -1) : [0, -1, 0]))
  }

  // ---- arms
  const spotAt = (name: string, by: V3): { p: V3; out: V3 } => {
    const s = rig.spots[name]
    const p = add(j[s.part], rotate(q[s.part], sub(s.at, rig.joint[s.part])))
    return { p: add(p, rotate(q[s.part], by)), out: rotate(q[s.part], s.out) }
  }
  /** The collarbone goes along with the arm: up when it's raised, forward when it reaches. */
  const collar = (side: Side, d: V3): void => {
    const a = rig.arm[side]
    const local = rotate(back(q[chest]), d)
    const e = Math.acos(clamp(-local[1], -1, 1)) / RAD
    const flat = Math.hypot(local[0], local[2]) || 1
    const [shrug, reach] = ask.collar[side]
    const lift = shrug + 32 * smooth(60, 185, e) - 5 * (1 - smooth(0, 40, e))
    const fwd = reach + 14 * Math.sin(e * RAD) * (local[2] / flat)
    put(a.collar, chest, qmul(q[chest], qmul(qy(-a.s * fwd), qz(a.s * lift))))
    j[a.top] = add(j[a.collar], rotate(q[a.collar], sub(rig.joint[a.top], rig.joint[a.collar])))
  }
  /** Puts an arm: the way of its two bones, the front of the elbow, and the hand. */
  const lay3 = (side: Side, U: V3, F: V3, front: V3, hand: { q?: Quat; grip?: number; wrist?: number }) => {
    const a = rig.arm[side]
    ;[q[a.top], q[a.mid], q[a.end]] = armBy(a, U, F, front, hand)
    j[a.mid] = along(j[a.top], U, a.upper)
    j[a.end] = along(j[a.mid], F, a.lower)
  }
  /** An arm that has to end with the wrist at `to`. */
  const reachFor = (side: Side, to: V3, how: { elbows: Dir; swing?: Swing }, hand: (F: V3) => { q?: Quat; grip?: number }, wristFrom?: (F: V3) => V3): number => {
    const a = rig.arm[side]
    const hint = (end: V3) => (how.swing ? rotate(q[chest], swung(how.swing, rotate(back(q[chest]), unit(sub(end, j[a.top]))))) : seen(how.elbows, dirOf(how.elbows, a.s), q[chest]))
    let gap = 0
    let F: V3 = unit(sub(to, j[chest]))
    let upper: V3 = F
    collar(side, F)
    const rounds = wristFrom ? 7 : 4
    for (let i = 0; i < rounds; i++) {
      const target = wristFrom ? wristFrom(F) : to
      const r = bend(j[a.top], target, a.upper, a.lower, hint(target), ELBOW)
      const U = unit(sub(r.mid, j[a.top]))
      const next = unit(sub(r.end, r.mid))
      gap = r.gap
      if (i === rounds - 1) lay3(side, U, next, mul(r.out, -1), hand(next))
      else {
        // where the wrist goes depends on the forearm, and the other way round: half way each time, so that it settles
        F = i ? unit(add(F, next)) : next
        upper = i ? unit(add(upper, U)) : U
        collar(side, upper)
      }
    }
    return gap
  }

  const bar = ask.bar
  if (bar && (ask.arm.L.on === 'bar' || ask.arm.R.on === 'bar')) {
    const middle = barAt(rig, ask, { q, j })
    const line = rotate(q[chest], X)
    for (const side of SIDES) {
      const a = rig.arm[side]
      const asked = ask.arm[side]
      if (asked.on !== 'bar') continue
      const grip = along(middle, line, a.s * bar.wide)
      // the hand across the bar: its palm over it, under it, or facing the other hand
      const turned = (F: V3): Quat => {
        const long = across(F, line)
        if (bar.hands === 'in') return turnOf(a.frames[2], frame(long, mul(line, -a.s)))
        // over it, the thumbs look at each other; under it, away
        return turnOf(a.frames[2], frame(long, mul(cross(long, line), bar.hands === 'under' ? 1 : -1)))
      }
      gaps.push(Math.max(0, reachFor(side, grip, asked, (F) => ({ q: turned(F) }), (F) => sub(grip, rotate(turned(F), a.grip)))))
    }
  }
  // a hand on the other shoulder waits until that one is in its place; with the arms crossed, a second time settles both
  const waits = (side: Side): boolean => {
    const asked = ask.arm[side]
    const other = rig.arm[side === 'L' ? 'R' : 'L']
    return asked.on === 'spot' && [other.collar, other.top, other.mid, other.end].includes(rig.spots[asked.spot].part)
  }
  const order: Side[] = !waits('L') ? ['L', 'R'] : !waits('R') ? ['R', 'L'] : ['L', 'R', 'L', 'R']
  if (order.length > 2) for (const side of SIDES) collar(side, rotate(q[chest], [0, -1, 0]))
  for (const side of order) {
    const a = rig.arm[side]
    const asked = ask.arm[side]
    if (asked.on === 'bar') continue
    if (asked.on === 'free') {
      let turns = armAs(a, asked, q[chest])
      if (asked.mend) turns = mended(turns, asked.mend)
      ;[q[a.top], q[a.mid], q[a.end]] = turns
      const ends = [a.mid, a.end]
      const U = () => rotate(q[a.top], a.frames[0][1])
      const F = () => rotate(q[a.mid], a.frames[1][1])
      const joints = () => {
        j[a.mid] = along(j[a.top], U(), a.upper)
        j[a.end] = along(j[a.mid], F(), a.lower)
      }
      collar(side, U())
      ;[q[a.top], q[a.mid], q[a.end]] = turns
      joints()
      // the shoulder goes with the arm as it lies, not as it was asked
      for (let i = 0; asked.lie && i < 4; i++) {
        if (i) {
          const was = [q[a.top], q[a.mid], q[a.end]]
          collar(side, U())
          ;[q[a.top], q[a.mid], q[a.end]] = was
          joints()
        }
        const u = U()
        aim([a.top, ...ends], u, lay(j[a.top], u, a.upper, asked.lie[0]))
        joints()
        const f = F()
        aim(ends, f, lay(j[a.mid], f, a.lower, asked.lie[1]))
        joints()
      }
      if (asked.lie) {
        // the elbow only bends one way: the upper arm turns until that's the way it's bent
        const p = along(F(), U(), -dot(F(), U()))
        const k = smooth(0.1, 0.35, size(p))
        if (k) [q[a.top], q[a.mid]] = armBy(a, U(), F(), across(add(mul(rotate(q[a.top], a.frames[0][2]), 1 - k), mul(unit(p), k)), U()), { q: q[a.end] })
        joints()
        turns = [q[a.top], q[a.mid], q[a.end]]
      }
      let up = 0
      for (let i = 0; i < 8 && Math.min(j[a.mid][1], j[a.end][1]) < 0.25; i++) {
        // the hand slides over the floor instead of going into it, with the elbow over it too
        const deep = Math.max(0, -lowest(rig, { q, j }, a.end) - (asked.mend?.deep ?? 0))
        if (deep < 0.003 && j[a.mid][1] > ELBOW - 0.003) break
        up += deep
        ;[q[a.top], q[a.mid], q[a.end]] = turns
        joints()
        const straight = sub(j[a.end], j[a.top])
        const out = along(sub(j[a.mid], j[a.top]), straight, -dot(sub(j[a.mid], j[a.top]), straight) / dot(straight, straight))
        const r = bend(j[a.top], along(j[a.end], Y, up), a.upper, a.lower, size(out) > 0.02 ? out : mul(rotate(q[a.top], a.frames[0][2]), -1), ELBOW)
        aim([a.top, ...ends], U(), unit(sub(r.mid, j[a.top])))
        aim(ends, F(), unit(sub(r.end, r.mid)))
        joints()
      }
      continue
    }
    if ((asked.on === 'hand' || asked.on === 'elbow') && asked.loose) {
      const d = asked.loose
      const { U, F, front } = armWay(a, asked.on === 'elbow' ? { ...d, rot: 0 } : d, q[chest])
      collar(side, U)
      if (asked.on === 'elbow') {
        const elbow = along(j[a.top], U, a.upper)
        gaps.push(elbow[1] - ELBOW - asked.flat)
        onForearm(side, U, asked)
        continue
      }
      const { flat, fingers } = d
      const wrist = along(along(j[a.top], U, a.upper), F, a.lower)
      if (flat !== 'wall') gaps.push(wrist[1] - WRIST - flat)
      lay3(side, U, F, front, { q: flatHand(rig, side, flat, fingers, facing) })
      continue
    }
    if (asked.on === 'hand') {
      const gap = reachFor(side, asked.at, asked, () => ({ q: asked.hand }))
      const dist = size(sub(asked.at, j[a.top]))
      gaps.push(asked.elbow != null ? dist - span(a.upper, a.lower, asked.elbow) : Math.max(0, gap))
      continue
    }
    if (asked.on === 'elbow') {
      let d = sub(asked.at, j[chest])
      for (let i = 0; i < 5; i++) {
        collar(side, unit(d))
        d = sub(asked.at, j[a.top])
      }
      gaps.push(size(d) - a.upper)
      onForearm(side, unit(d), asked)
      continue
    }
    const { p, out } = spotAt(asked.spot, asked.by)
    // the palm on it, fingers going on from the forearm
    reachFor(
      side,
      p,
      asked,
      (F) => ({ q: turnOf(a.frames[2], frame(across(F, out), mul(out, -1))) }),
      (F) => add(along(p, out, a.hand + 0.004), mul(across(F, out), -size(a.grip) * 0.9)),
    )
  }
  function onForearm(side: Side, U: V3, asked: Extract<ArmAsk, { on: 'elbow' }>) {
    const a = rig.arm[side]
    const F: V3 = unit([Math.sin(asked.yaw * RAD), (WRIST - ELBOW) / a.lower, Math.cos(asked.yaw * RAD)])
    const long: V3 = [F[0], 0, F[2]]
    lay3(side, U, F, across(F, U), { q: turnOf(a.frames[2], frame(long, [0, -1, 0])) })
  }

  for (const [name, h] of ask.rest) {
    const i = rig.part.get(name)
    if (i !== undefined) gaps.push(lowest(rig, { q, j }, i) - h)
    else for (const side of SIDES) gaps.push(lowest(rig, { q, j }, id(`${name}.${side}`)) - h)
  }
  // the trunk doesn't sink into the floor
  for (const name of ['pelvis', 'abs', 'chest']) if (!ask.rest.some(([part]) => part === name)) gaps.push(Math.min(0, lowest(rig, { q, j }, id(name)) + SOFT))
  return { q, j, gaps }
}

/** The same direction, unless it ends below `h`: then the nearest one that ends there. */
const stop = (a: V3, d: V3, l: number, h: number): V3 => (a[1] + d[1] * l < h ? lay(a, d, l, h) : d)

/** The direction nearest to `d` that ends at height `h`, for a bone of length `l` from `a`. */
function lay(a: V3, d: V3, l: number, h: number): V3 {
  const y = clamp((h - a[1]) / l, -0.98, 0.98)
  const flat = Math.hypot(d[0], d[2]) || 1
  const k = Math.sqrt(1 - y * y) / flat
  return [d[0] * k, y, d[2] * k]
}

/** How high the lowest point of a part is. */
export function lowest(rig: Rig, at: { q: Quat[]; j: V3[]; toes?: Record<Side, number> }, part: number): number {
  let low = Infinity
  const side = SIDES.find((s) => rig.leg[s].end === part)
  const bent = side && at.toes?.[side]
  for (const p of rig.points[part]) {
    const from = sub(p, rig.joint[part])
    low = Math.min(low, rotate(at.q[part], bent ? onToes(rig.leg[side], from, bent) : from)[1])
  }
  return low + at.j[part][1]
}
/** The joint of the toes, a little over the sole. */
const KNUCKLE = 0.012
/** A point of the foot, from the ankle, with the toes bent. */
function onToes(l: Leg, p: V3, bent: number): V3 {
  const w = smooth(-0.012, 0.022, dot(sub(p, l.ball), l.frames[2][1]))
  const from = along(l.ball, Y, KNUCKLE)
  return w ? add(from, rotate(turnBy(l.frames[2][0], bent * w), sub(p, from))) : p
}

/** The middle of what both hands hold. */
function barAt(rig: Rig, ask: Ask, at: { q: Quat[]; j: V3[] }): V3 {
  const bar = ask.bar!
  const chest = rig.part.get('chest')!
  if (bar.local) return add(at.j[chest], rotate(at.q[chest], bar.local))
  if (bar.spot) {
    const [name, y, z] = bar.spot
    const [l, r] = SIDES.map((side) => {
      const s = rig.spots[name + side]
      return add(at.j[s.part], rotate(at.q[s.part], add(sub(s.at, rig.joint[s.part]), [0, y, z])))
    })
    return mix3(l, r, 0.5)
  }
  const [e, p, far] = bar.polar!
  const a = rig.arm.L
  // the shoulders' middle, as they'd be with the arms that way
  const d = dirOf([e, p], 1)
  const room = !!bar.polar![3]
  const dir = room ? d : rotate(at.q[chest], d)
  const local = room ? rotate(back(at.q[chest]), d) : d
  const raised = Math.acos(clamp(-local[1], -1, 1)) / RAD
  const lift = 32 * smooth(60, 185, raised) - 5 * (1 - smooth(0, 40, raised))
  const fwd = 14 * Math.sin(raised * RAD) * (local[2] / (Math.hypot(local[0], local[2]) || 1))
  const from = (side: Side): V3 => {
    const k = rig.arm[side]
    const turn = qmul(at.q[chest], qmul(qy(-k.s * fwd), qz(k.s * lift)))
    return add(add(at.j[chest], rotate(at.q[chest], sub(rig.joint[k.collar], rig.joint[chest]))), rotate(turn, sub(rig.joint[k.top], rig.joint[k.collar])))
  }
  const [l, r] = [from('L'), from('R')]
  const half = size(sub(l, r)) / 2
  const arm = a.upper + a.lower + size(a.grip) * 0.93
  const full = Math.sqrt(Math.max(0.01, arm * arm - (bar.wide - half) ** 2)) * 0.995
  return along(mix3(l, r, 0.5), dir, full * far)
}

// ------------------------------------------------------------------ where the hips have to be
/** Share of the body's weight of each part, and where along it its middle is. */
const WEIGHT: [string, number][] = [
  ['pelvis', 0.14],
  ['abs', 0.14],
  ['chest', 0.2],
  ['head', 0.08],
  ['upperarm', 0.028],
  ['forearm', 0.022],
  ['thigh', 0.1],
  ['calf', 0.0465],
  ['foot', 0.0145],
]

function heft(rig: Rig, at: Built): V3 {
  let sum: V3 = [0, 0, 0]
  const id = (name: string) => rig.part.get(name)
  const next: Record<string, string> = { pelvis: 'abs', abs: 'chest', chest: 'neck', head: 'head', upperarm: 'forearm', forearm: 'hand', thigh: 'calf', calf: 'foot', foot: 'foot' }
  for (const [name, w] of WEIGHT)
    for (const side of id(name) === undefined ? ['.L', '.R'] : ['']) {
      const a = at.j[id(name + side)!]
      const b = at.j[id(next[name] + side)!]
      sum = along(sum, mix3(a, b, name === 'head' ? 0 : 0.48), w)
    }
  return sum
}

/** The middle of what the body stands on (or hangs from). */
function under(rig: Rig, ask: Ask, at: Built): V3 | null {
  const list: V3[] = []
  for (const side of SIDES) {
    const l = ask.leg[side]
    const k = rig.leg[side]
    if (l.on === 'foot') list.push(Math.abs(l.heel) > 15 ? add(at.j[k.end], rotate(at.q[k.end], k.ball)) : add(at.j[k.end], rotate(at.q[k.end], mul(k.ball, 0.42))))
    else if (l.on === 'knee') list.push(mix3(at.j[k.mid], at.j[k.end], 0.45))
  }
  if (!list.length) for (const side of SIDES) if (ask.arm[side].on === 'hand') list.push(at.j[rig.arm[side].end])
  if (!list.length) return null
  return mul(list.reduce(add), 1 / list.length)
}

/** Solves the small system A x = b (its matrix is symmetric and never singular). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length
  for (let i = 0; i < n; i++) {
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i]
      if (!f) continue
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]
      b[r] -= f * b[i]
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]
    b[i] /= A[i][i]
  }
  return b
}

const HOLD = 1
const POISE = 0.25
/** how much it minds moving (x, y, z) and turning (about x, y, z) away from where the pose says */
const STRAY = [0.12, 0.03, 0.03, 0.16, 0.3, 0.3]

/** Finds where the hips have to be for what's asked, by small corrections (Gauss–Newton), and puts the body there. */
function settle(rig: Rig, ask: Ask, rounds: number): Placed {
  let p = ask.p
  let q = ask.q
  const rest = (at: V3, turn: Quat): number[] => {
    const b = build(rig, ask, at, turn)
    const out = b.gaps.map((g) => g * HOLD)
    if (ask.poise[0] || ask.poise[1]) {
      const on = under(rig, ask, b)
      if (on) {
        const c = heft(rig, b)
        if (ask.poise[0]) out.push((c[0] - on[0]) * POISE)
        if (ask.poise[1]) out.push((c[2] - on[2]) * POISE)
      }
    }
    return out
  }
  const moved = (x: number[]): [V3, Quat] => {
    const l = Math.hypot(x[3], x[4], x[5])
    const spin = l > 1e-9 ? turnBy([x[3] / l, x[4] / l, x[5] / l], l / RAD) : STILL
    return [add(p, [x[0], x[1], x[2]]), qmul(spin, q)]
  }
  for (let round = 0; round < rounds; round++) {
    let x = [0, 0, 0, 0, 0, 0]
    let base = rest(p, q)
    const worth = (gaps: number[], y: number[]) => gaps.reduce((s, v) => s + v * v, 0) + y.reduce((s, v, i) => s + (STRAY[i] * v) ** 2, 0)
    for (let it = 0; it < 5 && base.length; it++) {
      const J = x.map((_, i) => {
        const y = x.slice()
        y[i] += 1e-4
        return rest(...moved(y)).map((v, k) => (v - base[k]) / 1e-4)
      })
      const A = x.map((_, i) => x.map((_, k) => J[i].reduce((s, v, r) => s + v * J[k][r], 0) + (i === k ? STRAY[i] ** 2 : 0)))
      const b = x.map((v, i) => -J[i].reduce((s, v2, r) => s + v2 * base[r], 0) - STRAY[i] ** 2 * v)
      const step = solve(A, b).map((d) => clamp(d, -0.35, 0.35))
      // a step that only makes it worse is too long: half of it, and half again
      const was = worth(base, x)
      let k = 1
      let y = x.map((v, i) => v + step[i])
      let next = rest(...moved(y))
      while (k > 0.1 && worth(next, y) > was) {
        k /= 2
        y = x.map((v, i) => v + step[i] * k)
        next = rest(...moved(y))
      }
      x = y
      base = next
      if (Math.max(...step.map(Math.abs)) * k < 1e-5) break
    }
    ;[p, q] = moved(x)
  }
  const b = build(rig, ask, p, q)
  return { q: b.q, j: b.j, toes: ask.toes ?? toesOf(ask), ask: pinned(rig, { ...ask, p, q }, b), off: b.gaps.reduce((m, g) => Math.max(m, Math.abs(g)), 0) }
}

/** The toes stay on the floor under a raised heel, and under the foot of someone kneeling with them tucked. */
function toesOf(ask: Ask): Record<Side, number> {
  const [L, R] = SIDES.map((side) => {
    const l = ask.leg[side]
    return l.on === 'foot' ? clamp(l.heel, 0, MOST_TOES) : l.on === 'knee' && l.tuck > 0.5 ? MOST_TOES : 0
  })
  return { L, R }
}

/** The same request with every hand, foot and knee now fixed where it ended up. */
function pinned(rig: Rig, ask: Ask, b: Built): Ask {
  const leg = { ...ask.leg }
  const arm = { ...ask.arm }
  for (const side of SIDES) {
    const l = leg[side]
    const k = rig.leg[side]
    if (l.on === 'foot' && l.loose) {
      const { ankle } = footOf(k, l)
      const shift = sub(b.j[k.end], ankle)
      leg[side] = { ...l, at: add(l.at, [shift[0], 0, shift[2]]), loose: undefined }
    } else if (l.on === 'knee' && l.loose) leg[side] = { ...l, at: [b.j[k.mid][0], KNEE + l.at[1], b.j[k.mid][2]], loose: undefined }
    const a = arm[side]
    const c = rig.arm[side]
    if (a.on === 'hand' && a.loose) arm[side] = { ...a, at: a.loose.flat === 'wall' ? b.j[c.end] : [b.j[c.end][0], a.loose.flat + WRIST, b.j[c.end][2]], hand: b.q[c.end], loose: undefined }
    else if (a.on === 'elbow' && a.loose) arm[side] = { ...a, at: [b.j[c.mid][0], a.flat + ELBOW, b.j[c.mid][2]], loose: undefined }
  }
  return { ...ask, leg, arm }
}

/** The same body moved until the middle of its hands is where the other's is. */
function follow(rig: Rig, at: Placed, to: Placed): Placed {
  const hands = (b: Placed) => mix3(gripOf(rig, b, 'L').p, gripOf(rig, b, 'R').p, 0.5)
  const d = sub(hands(to), hands(at))
  return { ...at, j: at.j.map((v) => add(v, d)), ask: { ...at.ask, p: add(at.ask.p, d) } }
}

/**
 * A pose told without saying where it is, put where the hands, feet and knees that were already down stay in their
 * place. If they'd have to go to different places, they do: it's a step.
 */
function steady(at: Placed, last: Placed): Placed {
  const down = (k: LegAsk | ArmAsk) => (k.on === 'foot' || k.on === 'knee' || k.on === 'hand' || k.on === 'elbow' ? k.at : null)
  const moved: V3[] = []
  for (const side of SIDES)
    for (const limb of ['leg', 'arm'] as const) {
      const [p, q] = [last.ask[limb][side], at.ask[limb][side]]
      const [a, b] = [down(p), down(q)]
      if (a && b && p.on === q.on) moved.push([a[0] - b[0], 0, a[2] - b[2]])
    }
  if (!moved.length) return at
  const d = mul(moved.reduce(add), 1 / moved.length)
  if (size(d) < 0.001 || moved.some((m) => size(sub(m, d)) > 0.03)) return at
  const along = <T extends LegAsk | ArmAsk>(k: T): T => (down(k) ? { ...k, at: add(down(k)!, d) } : k)
  const both = <T extends LegAsk | ArmAsk>(k: Record<Side, T>): Record<Side, T> => ({ L: along(k.L), R: along(k.R) })
  return { ...at, j: at.j.map((v) => add(v, d)), ask: { ...at.ask, p: add(at.ask.p, d), leg: both(at.ask.leg), arm: both(at.ask.arm) } }
}

/** A pose on this body. `last`: the pose before it, for the hands and feet that stay where they were. */
export function place(rig: Rig, pose: Pose, last: Placed | null = null): Placed {
  const at = settle(rig, read(rig, pose, last), 4)
  if (!last) return at
  if (at.ask.keep) return follow(rig, at, last)
  const said = pose.x !== undefined || pose.z !== undefined || pose.rest?.length || pose.step || pose.stepL || pose.stepR
  return said ? at : steady(at, last)
}

// ------------------------------------------------------------------ between two poses
/** From one angle to another by the short way. */
function turning(a: number, b: number, u: number): number {
  let d = (b - a) % 360
  if (d > 180) d -= 360
  if (d < -180) d += 360
  return a + d * u
}
/**
 * From one way to another. A limb that hangs, or points straight up, has hardly any plane of its own: it takes the
 * other's. Legs that go from one to the other take the way in front.
 */
function mixDir(a: Dir, b: Dir, u: number, legs = false): Dir {
  const own = (d: Dir) => smooth(6, 26, Math.min(Math.abs(d[0]), 180 - Math.abs(d[0])))
  const [pa, pb] = [a[1] ?? (Math.abs(a[0]) > 4 ? 0 : (b[1] ?? 0)), b[1] ?? (Math.abs(b[0]) > 4 ? 0 : (a[1] ?? 0))]
  const more = own(a) - own(b)
  const front = legs && a[0] > 90 !== b[0] > 90 ? (1 - own(a)) * (1 - own(b)) : 0
  const from = turning(turning(pb, pa, clamp(1 + more, 0, 1)), 0, front)
  const to = turning(turning(pa, pb, clamp(1 - more, 0, 1)), 0, front)
  return [lerp(a[0], b[0], u), turning(from, to, u), a[2]]
}

/** The same for what's held overhead: straight from one place to the other, over the head and not around it. */
function over(a: Dir, b: Dir, u: number): Dir {
  const flat = (d: Dir) => [(180 - d[0]) * Math.cos(d[1]! * RAD), (180 - d[0]) * Math.sin(d[1]! * RAD)]
  const [p, q] = [flat(a), flat(b)]
  const [x, y] = [lerp(p[0], q[0], u), lerp(p[1], q[1], u)]
  return [180 - Math.hypot(x, y), Math.atan2(y, x) / RAD]
}

/** Both near straight up, or near hanging, but to different sides: it goes straight from one to the other, not around. */
const opposed = (a: Dir, b: Dir) => (a[0] > 130) === (b[0] > 130) && (a[0] > 130 || (a[0] < 45 && b[0] < 45)) && Math.abs(turning(a[1] ?? b[1] ?? 0, b[1] ?? a[1] ?? 0, 1) - (a[1] ?? b[1] ?? 0)) > 60

/** One in front and the other behind. */
function passes(a: Dir, b: Dir): boolean {
  const [p, q] = [a, b].map((d) => Math.abs(turning(0, d[1] ?? 0, 1)))
  return Math.max(p, q) > 120 && Math.min(p, q) < 60
}
/**
 * A limb that goes from the front to the back swings past the trunk, or over the head, and doesn't open to the side:
 * how much its first bone has turned, seen from itself, part of the way from `a` to `b` (seen from the trunk).
 */
function sweep(c: Chain, a: Quat, b: Quat, u: number): Quat {
  const [from, to] = [rotate(a, c.frames[0][1]), rotate(b, c.frames[0][1])]
  // around the line between both shoulders, or hips: 0° hangs, 90° is in front and 180° up. It never goes by the back
  const angles = (v: V3) => {
    const t = Math.atan2(v[2], -v[1]) / RAD
    return [t < -120 ? t + 360 : t, Math.asin(clamp(v[0], -1, 1)) / RAD]
  }
  const [p, q] = [angles(from), angles(to)]
  const at = (v: number): V3 => {
    const [t, o] = [lerp(p[0], q[0], v) * RAD, lerp(p[1], q[1], v) * RAD]
    return [Math.sin(o), -Math.cos(o) * Math.cos(t), Math.cos(o) * Math.sin(t)]
  }
  // carried along without turning on itself…
  const carried = (v: number): Quat => {
    let [turned, last] = [a, from]
    for (let i = 1, w = 0; w < v; i++) {
      w = Math.min(v, i / 12)
      const next = at(w)
      turned = qmul(arc(last, next), turned)
      last = next
    }
    return turned
  }
  // …and little by little what it lacks at the end
  const [f, g] = [rotate(carried(1), c.frames[0][2]), rotate(b, c.frames[0][2])]
  const spin = Math.atan2(dot(cross(f, g), to), dot(f, g)) / RAD
  return qmul(back(a), qmul(turnBy(at(u), spin * u), carried(u)))
}

/** How a limb that's planted, or measured otherwise, would be written with angles seen from the trunk. */
function anglesOf(rig: Rig, at: Placed, side: Side, limb: 'arm' | 'leg'): { dir: Dir; bend: number; turn: number } {
  const c = rig[limb][side]
  const base = at.q[rig.part.get(limb === 'arm' ? 'chest' : 'pelvis')!]
  const local = (v: V3) => rotate(back(base), v)
  const U = local(rotate(at.q[c.top], c.frames[0][1]))
  const front = local(rotate(at.q[c.top], c.frames[0][2]))
  const F = local(rotate(at.q[c.mid], c.frames[1][1]))
  const dir: Dir = [Math.acos(clamp(-U[1], -1, 1)) / RAD, Math.atan2(U[0] * c.s, U[2]) / RAD]
  const plain = frontOf(dir, c.s)
  const turn = (Math.atan2(dot(cross(plain, front), U), dot(plain, front)) / RAD) * -c.s
  if (dir[0] < 4) dir[1] = undefined
  return { dir, bend: Math.acos(clamp(dot(U, F), -1, 1)) / RAD, turn }
}

function freeLeg(rig: Rig, at: Placed, side: Side): Extract<LegAsk, { on: 'free' }> {
  const a = at.ask.leg[side]
  if (a.on === 'free' && !a.dir[2] && a.lie === undefined) return a
  const { dir, bend: knee, turn } = anglesOf(rig, at, side, 'leg')
  const c = rig.leg[side]
  const S = rotate(at.q[c.mid], c.frames[1][1])
  const up = rotate(at.q[c.mid], c.frames[1][2])
  const toe = rotate(at.q[c.end], c.frames[2][1])
  return { on: 'free', dir, knee, spin: turn, foot: Math.atan2(dot(toe, S), dot(toe, up)) / RAD }
}
function freeArm(rig: Rig, at: Placed, side: Side): Extract<ArmAsk, { on: 'free' }> {
  const a = at.ask.arm[side]
  if (a.on === 'free' && !a.dir[2] && !a.fore && a.lie === undefined) return a
  const { dir, bend: elbow, turn } = anglesOf(rig, at, side, 'arm')
  const c = rig.arm[side]
  const F = unit(sub(at.j[c.end], at.j[c.mid]))
  const U = unit(sub(at.j[c.mid], at.j[c.top]))
  const [, ff] = fronts(U, F, rotate(at.q[c.top], c.frames[0][2]))
  const inward = mul(cross(F, ff), c.s)
  const long = rotate(at.q[c.end], c.frames[2][1])
  const palm = across(rotate(at.q[c.end], c.frames[2][2]), F, ff)
  return { on: 'free', dir, elbow, rot: turn, grip: Math.atan2(dot(palm, ff), dot(palm, inward)) / RAD, wrist: Math.atan2(dot(long, palm), dot(long, F)) / RAD }
}
const turnsOf = (at: Placed, c: Chain): Turns => [at.q[c.top], at.q[c.mid], at.q[c.end]]

/**
 * What both hands hold on its way from `a` to `b` (seen from the chest): it goes around the head and the trunk, in front
 * or behind, instead of through them.
 */
function around(rig: Rig, a: V3, b: V3, u: number): V3 {
  const p = mix3(a, b, u)
  const { front, behind } = rig.outline
  const low = a[1] < b[1] ? a : b
  const row = (y: number) => clamp(Math.floor((y + BELOW) / SLICE), 0, front.length - 1)
  const before = low[2] > (front[row(low[1])] + behind[row(low[1])]) / 2
  // the bar and what's just above and below it
  const at = row(p[1])
  let need = p[2]
  for (let k = at - 1; k <= at + 1; k++) {
    if (k < 0 || k >= front.length || front[k] < behind[k]) continue
    need = before ? Math.max(need, front[k] + 0.022) : Math.min(need, behind[k] - 0.022)
  }
  return [p[0], p[1], lerp(p[2], need, smooth(0, 0.2, u) * smooth(0, 0.2, 1 - u))]
}

/** Where the end of a limb is and where its joint looks, seen from the trunk. */
function bentAs(rig: Rig, at: Placed, side: Side, limb: 'arm' | 'leg'): [V3, V3] {
  const c = rig[limb][side]
  const base = back(at.q[rig.part.get(limb === 'arm' ? 'chest' : 'pelvis')!])
  const end = unit(sub(at.j[c.end], at.j[c.top]))
  // a straight one has no way of its own: the way it would bend
  const plain = mul(rotate(at.q[c.top], c.frames[0][2]), limb === 'arm' ? -1 : 1)
  const out = along(sub(at.j[c.mid], at.j[c.top]), end, -dot(sub(at.j[c.mid], at.j[c.top]), end))
  return [rotate(base, end), rotate(base, across(size(out) > 0.02 ? out : plain, end))]
}

/** What to ask part of the way between two poses. `lift`: how high a foot that moves is picked up. */
function between(rig: Rig, a: Placed, b: Placed, u: number, lift: number): Ask {
  const [A, B] = [a.ask, b.ask]
  const arc = 4 * u * (1 - u)
  /** a limb that lies on something in both: as high as it was */
  const lying = (c: Chain, p?: Lie, q?: Lie): Lie | undefined => (p && q ? [lerp(a.j[c.mid][1], b.j[c.mid][1], u), lerp(a.j[c.end][1], b.j[c.end][1], u)] : undefined)
  const deep = (c: Chain) => lerp(Math.max(0, -lowest(rig, a, c.end)), Math.max(0, -lowest(rig, b, c.end)), u)
  /** a free limb that goes from the front to the back */
  const past = (c: Chain, f: Dir, g: Dir, base: 'chest' | 'pelvis') => {
    if (opposed(f, g) || !passes(f, g)) return undefined
    const own = (at: Placed) => (f[2] ? at.q[c.top] : qmul(back(at.q[rig.part.get(base)!]), at.q[c.top]))
    return sweep(c, own(a), own(b), u)
  }
  const leg = {} as Record<Side, LegAsk>
  const arm = {} as Record<Side, ArmAsk>
  for (const side of SIDES) {
    const [p, q] = [A.leg[side], B.leg[side]]
    if (p.on === 'foot' && q.on === 'foot') {
      const at = mix3(p.at, q.at, u)
      const far = Math.hypot(p.at[0] - q.at[0], p.at[2] - q.at[2])
      if (far > 0.04) at[1] += lift * arc * clamp(far / 0.4, 0.3, 1)
      leg[side] = {
        on: 'foot',
        at,
        yaw: lerp(p.yaw, q.yaw, u),
        heel: lerp(p.heel, q.heel, u),
        toes: lerp(p.toes, q.toes, u),
        // the hips go straight from one place to the other, and the knees bend as much as that takes
        knee: null,
        swing: { from: bentAs(rig, a, side, 'leg'), to: bentAs(rig, b, side, 'leg'), u },
      }
    } else if (p.on !== q.on && p.on !== 'free' && q.on !== 'free') {
      const c = rig.leg[side]
      leg[side] = {
        on: 'ankle',
        at: mix3(a.j[c.end], b.j[c.end], u),
        foot: slerp(a.q[c.end], b.q[c.end], u),
        swing: { from: bentAs(rig, a, side, 'leg'), to: bentAs(rig, b, side, 'leg'), u },
      }
    } else if (p.on === 'knee' && q.on === 'knee') leg[side] = { ...p, at: mix3(p.at, q.at, u), yaw: lerp(p.yaw, q.yaw, u), tuck: u < 0.5 ? p.tuck : q.tuck }
    else {
      const same = p.on === 'free' && q.on === 'free' && !!p.dir[2] === !!q.dir[2] && (p.lie === undefined) === (q.lie === undefined)
      const [f, g] = same ? [p, q] : [freeLeg(rig, a, side), freeLeg(rig, b, side)]
      const c = rig.leg[side]
      const way = past(c, f.dir, g.dir, 'pelvis')
      const mix = (v: number) =>
        way || opposed(f.dir, g.dir) ? f : { dir: mixDir(f.dir, g.dir, v, true), knee: lerp(f.knee, g.knee, v), spin: turning(f.spin, g.spin, v), foot: lerp(f.foot, g.foot, v) }
      const end = (v: 0 | 1, at: Placed) => missing(legAs(c, mix(v), at.q[rig.part.get('pelvis')!]), turnsOf(at, c))
      leg[side] = { on: 'free', ...mix(u), lie: lying(c, f.lie, g.lie), mend: { from: end(0, a), to: end(1, b), u, deep: deep(c), way } }
    }
    const here = (at: Placed): ArmAsk => {
      const k = at.ask.arm[side]
      const other = (at === a ? B : A).arm[side]
      // on something that stays in its place in the other pose: it's in its place here too
      return other.on === 'hand' && (k.on === 'bar' || k.on === 'spot') ? { on: 'hand', at: at.j[rig.arm[side].end], hand: at.q[rig.arm[side].end], elbow: null, elbows: k.elbows } : k
    }
    const [r, s] = [here(a), here(b)]
    const swing: Swing = { from: bentAs(rig, a, side, 'arm'), to: bentAs(rig, b, side, 'arm'), u }
    if (r.on === 'hand' && s.on === 'hand') {
      const at = mix3(r.at, s.at, u)
      const far = Math.hypot(r.at[0] - s.at[0], r.at[2] - s.at[2])
      if (far > 0.04) at[1] += lift * 0.7 * arc * clamp(far / 0.4, 0.3, 1)
      arm[side] = { on: 'hand', at, hand: slerp(r.hand, s.hand, u), elbow: null, elbows: r.elbows, swing }
    } else if (r.on === 'elbow' && s.on === 'elbow') arm[side] = { ...r, at: mix3(r.at, s.at, u), yaw: lerp(r.yaw, s.yaw, u) }
    else if (r.on === 'bar' && s.on === 'bar') arm[side] = { on: 'bar', elbows: r.elbows, swing }
    else if (r.on === 'spot' && s.on === 'spot' && r.spot === s.spot) arm[side] = { ...r, by: mix3(r.by, s.by, u), swing }
    else {
      const same = r.on === 'free' && s.on === 'free' && !!r.dir[2] === !!s.dir[2] && !!r.fore === !!s.fore && !!r.fore?.[2] === !!s.fore?.[2] && (r.lie === undefined) === (s.lie === undefined)
      const [f, g] = same ? [r, s] : [freeArm(rig, a, side), freeArm(rig, b, side)]
      const c = rig.arm[side]
      const way = past(c, f.dir, g.dir, 'chest')
      const mix = (v: number): Extract<ArmAsk, { on: 'free' }> =>
        way || opposed(f.dir, g.dir)
          ? f
          : {
              on: 'free',
              dir: mixDir(f.dir, g.dir, v),
              elbow: lerp(f.elbow, g.elbow, v),
              rot: turning(f.rot, g.rot, v),
              fore: f.fore && g.fore ? mixDir(f.fore, g.fore, v) : undefined,
              grip: turning(f.grip, g.grip, v),
              wrist: lerp(f.wrist, g.wrist, v),
            }
      const end = (v: 0 | 1, at: Placed) => missing(armAs(c, mix(v), at.q[rig.part.get('chest')!]), turnsOf(at, c))
      arm[side] = { ...mix(u), lie: lying(c, f.lie, g.lie), mend: { from: end(0, a), to: end(1, b), u, deep: deep(c), way } }
    }
  }
  let bar: BarAsk | undefined
  if (A.bar && B.bar) {
    const polar = A.bar.polar && B.bar.polar && A.bar.polar[3] === B.bar.polar[3]
    const chest = rig.part.get('chest')!
    const local = (at: Placed) => rotate(back(at.q[chest]), sub(barAt(rig, at.ask, at), at.j[chest]))
    bar = { wide: lerp(A.bar.wide, B.bar.wide, u), hands: A.bar.hands }
    if (polar) {
      const [d, e]: Dir[] = [A, B].map((at) => [at.bar!.polar![0], at.bar!.polar![1]])
      const way = d[0] > 130 && e[0] > 130 ? over(d, e, u) : mixDir(d, e, u)
      bar.polar = [way[0], way[1]!, lerp(A.bar.polar![2], B.bar.polar![2], u), A.bar.polar![3]]
    } else bar.local = around(rig, local(a), local(b), u)
  }
  const numbers = <T extends number[]>(p: T, q: T) => p.map((v, i) => lerp(v, q[i], u)) as T
  // both feet jump to another place: the hips go up a little, and with the hands staying on the floor they pike over them
  // as much as the thighs take to swing under
  const hop = Math.min(...SIDES.map((side) => (A.leg[side].on === 'foot' && B.leg[side].on === 'foot' ? size(sub(A.leg[side].at, B.leg[side].at)) : 0)))
  const onHands = SIDES.every((side) => {
    const [p, q] = [A.arm[side], B.arm[side]]
    return p.on === 'hand' && q.on === 'hand' && size(sub(p.at, q.at)) < 0.04
  })
  const room = Math.max(...SIDES.map((side) => rig.leg[side].upper + KNEE + 0.02 - (a.j[rig.leg[side].top][1] + b.j[rig.leg[side].top][1]) / 2))
  const rise = Math.max(lift, onHands ? Math.min(room, 0.3) : 0) * arc * clamp(hop / 0.5, 0, 1)
  const trunk = size(sub(a.j[rig.arm.L.top], a.j[rig.leg.L.top]))
  const q = slerp(A.q, B.q, u)
  return {
    p: add(mix3(A.p, B.p, u), [0, rise, 0]),
    q: onHands ? qmul(turnBy(rotate(q, X), Math.atan(rise / trunk) / RAD), q) : q,
    said: '',
    spine: numbers(A.spine, B.spine),
    head: numbers(A.head, B.head),
    collar: { L: numbers(A.collar.L, B.collar.L), R: numbers(A.collar.R, B.collar.R) },
    leg,
    arm,
    bar,
    rest: A.rest.flatMap(([part, h]) => B.rest.filter(([other]) => other === part).map(([, k]): [string, number] => [part, lerp(h, k, u)])),
    poise: [false, false],
    toes: { L: lerp(a.toes.L, b.toes.L, u), R: lerp(a.toes.R, b.toes.R, u) },
  }
}

/** The body part of the way (0–1) from one pose to the next. */
export function midway(rig: Rig, a: Placed, b: Placed, u: number, lift = 0.12): Placed {
  if (u <= 0) return a
  if (u >= 1) return b
  const at = settle(rig, between(rig, a, b, u, lift), 2)
  return b.ask.keep ? follow(rig, at, a) : at
}

// ------------------------------------------------------------------ the skin
/**
 * The mesh bent to a placed body (dual quaternions, which keep the limbs' thickness where they bend and twist).
 * `fists`: hands closed around something, or only that one.
 */
export function skin(rig: Rig, at: Placed, fists: boolean | Side, out: Float32Array): void {
  const hands = { L: fists === true || fists === 'L' ? rig.fists : rig.open, R: fists === true || fists === 'R' ? rig.fists : rig.open }
  const { regionIdx: ri, regionW: rw, vertices } = rig.body
  const n = at.q.length
  const dq = new Float64Array(n * 8)
  for (let i = 0; i < n; i++) {
    const q = at.q[i]
    const t = sub(at.j[i], rotate(q, rig.joint[i]))
    const d = qmul([t[0] / 2, t[1] / 2, t[2] / 2, 0], q)
    for (let k = 0; k < 4; k++) {
      dq[i * 8 + k] = q[k]
      dq[i * 8 + 4 + k] = d[k]
    }
  }
  for (let v = 0; v < vertices; v++) {
    const first = ri[v * 4] * 8
    let x = 0
    let y = 0
    let z = 0
    let w = 0
    let dx = 0
    let dy = 0
    let dz = 0
    let dw = 0
    for (let k = 0; k < 4; k++) {
      let f = rw[v * 4 + k]
      if (!f) continue
      const o = ri[v * 4 + k] * 8
      if (k && dq[o] * dq[first] + dq[o + 1] * dq[first + 1] + dq[o + 2] * dq[first + 2] + dq[o + 3] * dq[first + 3] < 0) f = -f
      x += dq[o] * f
      y += dq[o + 1] * f
      z += dq[o + 2] * f
      w += dq[o + 3] * f
      dx += dq[o + 4] * f
      dy += dq[o + 5] * f
      dz += dq[o + 6] * f
      dw += dq[o + 7] * f
    }
    const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w)
    x *= l
    y *= l
    z *= l
    w *= l
    dx *= l
    dy *= l
    dz *= l
    dw *= l
    // at rest, its left is on the positive side
    const src = rig.open[v * 3] > 0 ? hands.L : hands.R
    const px = src[v * 3]
    const py = src[v * 3 + 1]
    const pz = src[v * 3 + 2]
    const cx = y * pz - z * py + w * px
    const cy = z * px - x * pz + w * py
    const cz = x * py - y * px + w * pz
    out[v * 3] = px + 2 * (y * cz - z * cy + w * dx - dw * x + y * dz - z * dy)
    out[v * 3 + 1] = py + 2 * (z * cx - x * cz + w * dy - dw * y + z * dx - x * dz)
    out[v * 3 + 2] = pz + 2 * (x * cy - y * cx + w * dz - dw * z + x * dy - y * dx)
  }
  for (const side of SIDES) {
    const l = rig.leg[side]
    const bent = at.toes[side]
    if (bent < 1) continue
    const axis = rotate(at.q[l.end], l.frames[2][0])
    const from = add(at.j[l.end], rotate(at.q[l.end], along(l.ball, Y, KNUCKLE)))
    for (const { v, w } of l.toes) {
      const p = add(from, rotate(turnBy(axis, bent * w), sub([out[v * 3], out[v * 3 + 1], out[v * 3 + 2]], from)))
      out.set(p, v * 3)
    }
  }
}

/** Where a closed hand holds something, and the way a bar runs through it (toward the thumb). */
export function gripOf(rig: Rig, at: { q: Quat[]; j: V3[] }, side: Side): { p: V3; axis: V3; palm: V3; long: V3 } {
  const a = rig.arm[side]
  const q = at.q[a.end]
  return { p: add(at.j[a.end], rotate(q, a.grip)), axis: rotate(q, a.thumb), palm: rotate(q, a.frames[2][2]), long: rotate(q, a.frames[2][1]) }
}
