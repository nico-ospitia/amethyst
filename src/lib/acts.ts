/*
 * The reactions of Friends as the avatar of whoever reacts acts them out: poses of the 3D body like the ones of the
 * exercises (moves.ts), with a bigger head, an exaggerated build and things around it (mimic.ts). stickers.ts turns each
 * one into a short loop of pictures.
 *
 * `beats` is the script: which pose it goes to (their numbers, with decimals for the way between two) and in how many
 * seconds. The same pose again is a pause. When the last one isn't the first pose, the loop cuts.
 */

import type { Look } from './avatar'
import { evenWork, regionScales, type Scale } from './body3d'
import type { ReactionKind } from './friend-data'
import { hex } from './gear'
import * as m from './mimic'
import { gripOf, type Placed, type Pose, type Rig, rotate, turnBy, type V3 } from './pose'
import type { Extra, Move, View } from './reel'

const { mix, rise } = m

type Ease = 'in' | 'out' | 'even'
export type Beat = [to: number, seconds: number, how?: Ease]

/** Where it's seen from: what the middle of the picture looks at, how many metres fit in it, and from what side (degrees). */
interface See {
  x?: number
  y: number
  z?: number
  high: number
  side?: number
  up?: number
}
export interface Act {
  move: Move
  beats: Beat[]
  see: See | ((when: number) => See)
  /** the moment that says it best: all there is when nothing should move */
  still: number
  extra(look: Look): Extra
}

// ------------------------------------------------------------------ builds
/** A strong body with a head somewhat too big: `more` are the parts that are out of proportion. */
function build(amount: number, more: Record<string, number> = {}, head = 1.24): Record<string, Scale> {
  const out = regionScales(evenWork(), amount)
  out.head = { radial: head, axial: head }
  for (const [part, radial] of Object.entries(more)) out[part] = { radial, axial: (out[part] ?? out[part.split('.')[0]]).axial }
  return out
}

const flip = (p: Pose): Pose => {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(p)) {
    const side = /^(leg|knee|spin|foot|sole|step|stay|toe|heel|toes|kneel|lie|arm|elbow|rot|fore|low|grip|wrist|palm|fingers|prop|hand|hold|elbows|knees|shrug|reach)([LR])$/.exec(k)
    if (side) out[side[1] + (side[2] === 'L' ? 'R' : 'L')] = v
    else if (['roll', 'turn', 'over', 'side', 'twist', 'tilt', 'look', 'x'].includes(k)) out[k] = -(v as number)
    else out[k] = v
  }
  return out as Pose
}

/** Everything that goes on a face: its mouth, eyes and eyebrows. Each says how much at each moment. */
interface Mimic {
  mouth?: (when: number) => number
  tongue?: (when: number) => number
  brows?: (when: number) => number
  high?: (when: number) => number
  eyes?: (when: number) => number
  white?: string
  iris?: string
  gaze?: (when: number) => [number, number]
  dead?: (when: number) => number
  shut?: (when: number) => number
  happy?: boolean
  /** the eyes that are shut have lids */
  lids?: boolean
  smile?: (when: number) => number
}
const nil = () => 0

/** The extra of an act with this face, and what else it has. */
export function acted(look: Look, scales: Record<string, Scale>, face: Mimic, more: Partial<Extra> & { things?: (rig: Rig, f: m.Features) => ReturnType<NonNullable<Extra['props']>> } = {}): Extra {
  let f: m.Features | null = null
  const of = (rig: Rig) => (f ??= m.featuresOf(rig))
  const { things, paint, ...rest } = more
  return {
    scales,
    ...rest,
    face: (rig, at, pos, when) => {
      m.openMouth(rig, of(rig), at, pos, face.mouth?.(when) ?? 0)
      if (face.smile) m.smile(rig, of(rig), at, pos, face.smile(when))
    },
    props: (rig) => {
      const f = of(rig)
      return [
        ...m.brows(rig, f, look.hair === 'none' ? '#4a3328' : look.hairColor, face.brows ?? nil, face.high),
        ...(face.mouth || face.tongue ? m.insideMouth(rig, f, face.mouth ?? nil, face.tongue) : []),
        ...(face.eyes ? m.popEyes(rig, f, face.eyes, face.white, face.gaze, face.iris) : []),
        ...(face.dead ? m.deadEyes(rig, f, face.dead) : []),
        ...(face.shut ? m.shutEyes(rig, f, face.shut, face.happy, undefined, face.lids ? look.skinColor : undefined) : []),
        ...(things?.(rig, f) ?? []),
      ]
    },
    paint: (rig, color) => {
      for (const v of m.jawOf(rig.body).inside) color.set([0.33, 0.07, 0.1], v * 3)
      paint?.(rig, color)
    },
  }
}

/** Tints a part of the skin: a red or a green face. */
function tint(part: string, color: string, much: number) {
  const c = hex(color)
  return (rig: Rig, out: Float32Array) => {
    const i = rig.part.get(part)!
    const { regionIdx, regionW, material, core, vertices } = rig.body
    for (let v = 0; v < (core ?? vertices); v++) {
      if (material[v] === 3 || material[v] === 4) continue
      let w = 0
      for (let k = 0; k < 4; k++) if (regionIdx[v * 4 + k] === i) w += regionW[v * 4 + k] / 255
      for (let k = 0; k < 3; k++) out[v * 3 + k] += (c[k] - out[v * 3 + k]) * w * much
    }
  }
}

/** Colours what's near a point of the body at rest: all of it up to `near`, nothing from `far` on. */
function spot(rig: Rig, out: Float32Array, color: string, at: V3, near: number, far: number, much: number) {
  const c = hex(color)
  for (let v = 0; v < (rig.body.core ?? rig.body.vertices); v++) {
    if (rig.body.material[v] === 3 || rig.body.material[v] === 4) continue
    const w = much * (1 - rise(near, far, Math.hypot(rig.open[v * 3] - at[0], rig.open[v * 3 + 1] - at[1], rig.open[v * 3 + 2] - at[2])))
    if (w > 0) for (let k = 0; k < 3; k++) out[v * 3 + k] += (c[k] - out[v * 3 + k]) * w
  }
}
const blackEye = (rig: Rig, out: Float32Array) => {
  const f = m.featuresOf(rig)
  spot(rig, out, '#4b2a63', plus(f.eye.L, [0, -0.12 * f.e, 0]), 0.45 * f.e, 1.05 * f.e, 0.75)
}

const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
/** Where a place of the head at rest is now. */
const headAt = (rig: Rig, f: m.Features, at: Placed, p: V3): V3 => plus(at.j[f.head], rotate(at.q[f.head], minus(p, rig.joint[f.head])))

const each = (pos: Float32Array, from: number, to: number, change: (p: V3) => V3) => {
  for (let v = from; v < to; v++) pos.set(change([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]), v * 3)
}
/** A shake that never repeats the same way twice in a row. */
const jolt = (when: number, much: number): V3 => {
  const n = Math.round(when * 9)
  const r = (k: number) => ((Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1) * much
  return [r(1), r(2), r(3)]
}

// ------------------------------------------------------------------ the reactions
const beat: Pose = { step: [0.32, 0], toe: 28, knee: 56, lean: 20, bend: 20, nod: -34, handL: ['sternum', 0.07, 0.06, 0.06], elbowsL: [84, 84], armR: [82, 74], elbowR: 74, rotR: 40 }
const roar: Pose = { step: [0.32, 0], toe: 28, knee: 40, lean: 2, bend: -14, nod: -26, arm: [96, 88], elbow: 84, rot: 74 }

const flex: Pose = { step: [0.17, 0], toe: 14, knee: 6, arm: [90, 90], elbow: 116, rot: 90 }

const down: Pose = { lean: -90, rest: [['chest', 0], ['pelvis', 0]], turn: 90, leg: [8, 90], knee: 4, lie: 0, foot: 26, armL: [40, 90], elbowL: 12, lowL: 0, armR: [168, 60, 1], elbowR: 10, look: 30 }
const waving: Pose = { ...down, armR: [160, -40, 1], elbowR: 24 }

const press: Pose = { step: [0.22, 0], toe: 16, knee: 16, bar: [176, 0, 1], wide: 0.5, nod: -8, elbows: [70, 90] }

const eating: Pose = { step: [0.16, 0], knee: 6, armL: [14, 80], elbowL: 40, elbowsR: [46, 70] }

const hurt: Pose = { step: [0.15, 0], toe: 10, handR: ['back', -0.03, -0.02, -0.03], elbowsR: [60, 140], handL: ['thigh', 0, -0.05, 0.03], elbowsL: [50, 70] }

const sick: Pose = { step: [0.2, 0], toe: 14, hand: ['knee', 0, 0.09, 0.02], elbows: [40, 60] }

const angry: Pose = { step: [0.2, 0], knee: 22, lean: 14, bend: 12, nod: -28, arm: [40, 74], elbow: 112, rot: 14 }

export const ACTS: Record<ReactionKind, Act> = {
  gorilla: {
    move: { p: [beat, flip(beat), roar], fists: 1 },
    beats: [[1, 0.17], [0, 0.17], [1, 0.17], [0, 0.17], [1, 0.17], [2, 0.26, 'out'], [2, 0.6], [0, 0.24]],
    see: { y: 0.98, high: 1.78, side: 12, up: 4 },
    still: 2,
    extra: (look) =>
      acted(look, build(0.6, { chest: 1.85, shoulder: 1.95, upperarm: 1.95, forearm: 2.1, hand: 1.6, thigh: 1.1, calf: 1 }), {
        mouth: (w) => 0.4 + 1.1 * rise(1.4, 2, w),
        brows: () => 1,
      }),
  },
  chicken: {
    move: {
      p: [
        { ...eating, handR: ['chin', 0.14, -0.27, 0.27], nod: 2, look: -8 },
        { ...eating, handR: ['chin', 0.05, -0.2, 0.2], nod: 14, look: -4, bend: 6 },
        { ...eating, handR: ['chin', 0.15, -0.24, 0.3], nod: -12, look: 16, tilt: 12, bend: -2 },
        { ...eating, handR: ['chin', 0.15, -0.24, 0.3], nod: 0, look: 6, tilt: 4 },
      ],
      fists: 1,
    },
    beats: [[0, 0.14], [1, 0.26, 'in'], [2, 0.2, 'out'], [3, 0.9, 'even'], [3, 0.2]],
    see: { y: 1.46, high: 0.92, side: -24, up: 2 },
    still: 1,
    extra: (look) =>
      acted(
        look,
        build(0.6),
        {
          // it opens, bites, and chews
          mouth: (w) => (w < 1 ? 1.2 * rise(0, 0.7, w) * (1 - 0.8 * rise(0.8, 1, w)) : 0.16 + 0.26 * Math.sin(w * 26) * rise(2, 2.1, w)),
          brows: () => 0.3,
          high: (w) => rise(2, 2.4, w),
          shut: (w) => rise(1.9, 2.1, w),
          eyes: (w) => 0.5 * (1 - rise(1.8, 2, w)),
          happy: true,
        },
        {
          things: (rig, f) => {
            const to = (at: Placed): V3 => minus(headAt(rig, f, at, f.lips), gripOf(rig, at, 'R').p)
            return [
              ...([0, 1] as const).map((stage) => m.moving(m.chickenLeg(stage), (at, w) => ({ p: gripOf(rig, at, 'R').p, q: m.toward(to(at)), k: (stage === 0) === w < 1 ? 1 : 0 }))),
              ...m.crumbs(rig, f, (w) => rise(0.95, 2.6, w)),
            ]
          },
        },
      ),
  },
  legday: {
    move: {
      p: [flex, { ...flex, knee: 26, roll: 3, nod: 36, knees: [90, -20] }, { ...flex, knee: 14, roll: -3, nod: 36, knees: [90, 20] }, { ...flex, knee: 28, roll: 2, nod: 36, knees: [90, -20] }],
      fists: 1,
    },
    beats: [[0, 0.5], [1, 0.3], [2, 0.13], [3, 0.13], [2, 0.13], [1, 0.13], [2, 0.13], [3, 0.13], [2, 0.13], [1, 0.13], [0, 0.3]],
    see: { y: 0.96, high: 1.92, side: 8, up: 3 },
    still: 1,
    extra: (look) =>
      acted(
        look,
        build(0.62, { chest: 2.0, shoulder: 2.0, upperarm: 2.0, forearm: 1.7, abs: 1.2, pelvis: 0.72, thigh: 0.34, calf: 0.3, foot: 0.8 }),
        { brows: (w) => 0.6 - 1.6 * rise(0.2, 1, w), mouth: (w) => 0.5 * rise(0.3, 1, w), eyes: (w) => 0.7 * rise(0.3, 1, w), gaze: () => [0, -0.6] },
        { things: (rig, f) => m.sweat(rig, f, (w) => w * 0.45, 5, undefined, (w) => rise(0.5, 1, w)) },
      ),
  },
  dead: {
    move: {
      p: [
        { step: [0.12, 0], knee: 4, lean: -4, bend: -10, nod: -20, handR: ['temple', 0.02, 0.06, 0.05], elbowsR: [100, 60], armL: [16, 100], elbowL: 14 },
        { step: [0.12, 0], knee: 2, nod: -4, arm: [10, 90], elbow: 6 },
        { step: [0.12, 0], knee: 2, nod: -4, arm: [10, 90], elbow: 6 },
      ],
      fists: 0,
    },
    beats: [[0, 0.5], [1, 0.16], [1.72, 0.36, 'in'], [2, 0.3, 'even'], [2, 1.1]],
    see: (w) => {
      const u = rise(1, 1.75, w)
      return { y: mix(0.95, 0.15, u), z: mix(-0.1, -1.5, u), high: mix(2.0, 1.2, u), side: mix(66, 84, u), up: mix(5, 50, u) }
    },
    still: 2,
    extra: (look) =>
      acted(
        look,
        build(0.6),
        { mouth: (w) => mix(0.5, 0.3, w), tongue: (w) => rise(1.7, 1.9, w), dead: (w) => rise(0.9, 1.1, w), brows: () => -0.7 },
        {
          centre: [0, -0.95],
          // stiff as a board, and it bounces
          warp: (_, __, pos, from, to, w) => {
            const q = turnBy([1, 0, 0], -90 * rise(1, 1.72, w) + 8 * Math.sin(Math.PI * rise(1.72, 2, w)))
            each(pos, from, to, ([x, y, z]) => {
              const p = rotate(q, [x, y, z + 0.13])
              return [p[0], p[1] + 0.02 * rise(1.3, 1.7, w), p[2] - 0.13]
            })
          },
          things: (_, f) =>
            [m.moving(m.halo(f), (_, w) => ({ p: [0, 0.12 + 0.14 * rise(1.9, 2, w), -2.02], q: turnBy([1, 0, 0], -66), k: 1.5 * rise(1.85, 2, w) }))].map((p) => ({ ...p, stiff: true, scene: true })),
        },
      ),
  },
  ambulance: {
    move: { p: [down, waving, down, waving], fists: 0 },
    // and it doesn't stop
    beats: [[3, 1.6, 'even'], [3, 0.5]],
    see: { x: -0.17, y: 0.52, z: -0.2, high: 1.78, up: 12 },
    still: 1.556,
    extra: (look) =>
      acted(look, build(0.6), { mouth: (w) => 0.7 + 0.3 * Math.sin(w * 8), shut: () => 1, brows: () => -1 }, {
        things: () =>
          m.ambulance((_, w) => ({ p: [mix(-2.15, 1.85, w / 3), 0.03 * Math.abs(Math.sin(w * 12)), -0.72], q: turnBy([0, 0, 1], 1.6 * Math.sin(w * 12)) }), (w) => w * 2.2),
      }),
  },
  egolift: {
    move: { p: [press, { ...press, roll: 3, knee: 24, side: 4 }, { ...press, roll: -3, knee: 18, side: -4 }, press, press, press], fists: 1 },
    beats: [[1, 0.16], [2, 0.18], [1, 0.16], [2, 0.18], [3, 0.12], [4, 0.2, 'in'], [5, 0.3, 'even'], [5, 0.8]],
    see: (w) => ({ x: jolt(w, 0.05 * rise(3.8, 4, w) * (1 - rise(4, 4.6, w)))[0], y: 1.13, high: 2.5, side: 6, up: 5 }),
    still: 5,
    extra: (look) =>
      acted(look, build(0.5), { mouth: (w) => 0.5 + 0.8 * rise(3, 3.5, w), tongue: (w) => rise(3.8, 4, w), eyes: (w) => 0.6 + 0.9 * rise(3, 3.8, w), brows: () => -0.9 }, {
        warp: (_, __, pos, from, to, w) => {
          const s = squash(w)
          each(pos, from, to, ([x, y, z]) => [x * (1 + 0.85 * (1 - s)), y * s, z * (1 + 0.5 * (1 - s))])
        },
        things: (rig, f) => [
          {
            ...m.moving(m.hugeBar(), (at, w) => {
              const [l, r] = (['L', 'R'] as const).map((s) => gripOf(rig, at, s).p)
              const y = ((l[1] + r[1]) / 2) * squash(w)
              return {
                p: [(l[0] + r[0]) / 2, Math.max(0.36, y) + 0.12 * Math.sin(Math.PI * rise(4, 4.7, w)), (l[2] + r[2]) / 2],
                q: turnBy([0, 0, 1], ((Math.atan2(l[1] - r[1], l[0] - r[0]) * 180) / Math.PI) * (1 - rise(3, 4, w))),
              }
            }),
            stiff: true,
          },
          ...m.sweat(rig, f, (w) => w * 0.5, 4, undefined, (w) => 1 - rise(3, 3.4, w)),
        ],
      }),
  },
  melting: {
    move: {
      p: [
        { step: [0.05, 0], knee: 0, hand: ['temple', 0.03, -0.06, 0.05], elbows: [34, 40] },
        { step: [0.05, 0], knee: 0, hand: ['temple', 0.03, -0.07, 0.05], elbows: [28, 40], tilt: 8, nod: 2 },
        { step: [0.05, 0], knee: 0, hand: ['temple', 0.03, -0.08, 0.05], elbows: [22, 40], tilt: 14, nod: 2 },
      ],
      fists: 0,
    },
    beats: [[0, 0.35], [2, 1.7, 'in'], [2, 0.7]],
    see: (w) => ({ y: mix(0.96, 0.84, w / 2), high: mix(1.9, 1.7, w / 2), side: 10, up: 8 }),
    still: 1.667,
    extra: (look) =>
      acted(
        look,
        build(0.5),
        { mouth: (w) => 0.3 + 0.6 * rise(0.3, 1.4, w), brows: () => -1, eyes: (w) => 0.4 + 0.2 * w },
        {
          warp: (rig, at, pos, from, to, w) => {
            const u = w / 2
            const neck = at.j[rig.part.get('head')!][1]
            const top = CONE.high * rig.scale
            const mouth = CONE.r * rig.scale
            each(pos, from, to, ([x, y, z]) => {
              let r = Math.hypot(x, z)
              const [c, s] = r > 1e-4 ? [x / r, z / r] : [1, 0]
              const a = Math.atan2(z, x)
              // what's in the cone stays in it
              if (y < top && r < mouth * 1.1) r = Math.min(r, mouth * (0.05 + (0.95 * y) / top) * 0.88)
              else {
                // the head comes down whole; the rest gives way and spreads
                const h = Math.min(1, Math.max(0, (y - top) / (neck - top)))
                const soft = u * (1 - rise(0.72, 1, h))
                y = top + (neck - top) * (1 - 0.7 * u) * h + Math.max(0, y - neck) * (1 - 0.1 * u) + Math.min(0, y - top) * (1 + 0.5 * u)
                r *= 1 + soft * (0.5 + 0.2 * Math.sin(a * 5 + 1))
                // past the edge it runs down, close to the cone
                const over = r - mouth
                if (over > 0) {
                  const run = over * (0.25 + 1.9 * u + 0.5 * u * Math.sin(a * 4 + 2))
                  r = mouth + over * (1 - 0.72 * u)
                  y -= run
                }
              }
              return [r * c, y, r * s]
            })
          },
          things: (rig) => {
            const [mouth, top] = [CONE.r * rig.scale, CONE.high * rig.scale]
            const drops = Array.from({ length: 11 }, (_, i) => {
              const a = i * 0.571 + 0.2
              const [c, s] = [Math.cos(a), Math.sin(a)]
              const late = ((i * 7) % 5) * 0.14
              const lean = (Math.atan2(mouth * 0.95, top) * 180) / Math.PI
              return m.moving(m.drip(hex(look.skinColor)), (_, w) => {
                const long = (0.2 + 0.42 * Math.abs(Math.sin(i * 5.1))) * rise(0.35 + late, 2, w)
                return { p: [mouth * 1.05 * c, top + 0.02, mouth * 1.05 * s], q: turnBy([s, 0, -c], lean), k: long > 0.03 ? [0.085, long, 0.085] : 0 }
              })
            })
            return [m.moving(m.cone(mouth, top), () => ({ p: [0, 0, 0] })), ...drops].map((p) => ({ ...p, stiff: true }))
          },
        },
      ),
  },
  scream: {
    move: { p: [{ ...angry, knee: 12, lean: 0, bend: -6, nod: 2, elbow: 84 }, angry, { ...angry, arm: [43, 74] }, angry], fists: 1 },
    beats: [[0, 0.25], [1, 0.16, 'out'], [3, 1.2, 'even'], [0, 0.22]],
    see: (w) => {
      const [x, y] = jolt(w, 0.024 * rise(0.6, 1, w))
      return { x, y: 1.41 + y, z: 0.1, high: 0.94, side: 14, up: 2 }
    },
    still: 2,
    extra: (look) =>
      acted(
        look,
        build(0.75, { neck: 1.8, upperarm: 1.75, forearm: 1.7 }, 1.34),
        { mouth: (w) => 1.7 * rise(0.2, 1, w) + 0.12 * Math.sin(w * 30) * rise(0.8, 1, w), tongue: (w) => 0.25 * rise(0.6, 1, w), brows: () => 1.1, shut: (w) => rise(0.4, 0.8, w) },
        { paint: tint('head', '#e0402f', 0.42), things: (rig, f) => m.rays(rig, f, (w) => rise(0.7, 1, w) * (0.8 + 0.35 * Math.sin(w * 26))) },
      ),
  },
  protein: {
    move: {
      p: [
        { step: [0.16, 0], knee: 4, bar: [52, 0, 0.5], wide: 0.1, hands: 'in', nod: 6 },
        { step: [0.16, 0], knee: 8, bar: [112, 0, 0.52], wide: 0.1, hands: 'in', nod: -30, lean: -6, bend: -10, elbows: [60, 70] },
        { step: [0.16, 0], knee: 12, bar: [126, 0, 0.56], wide: 0.1, hands: 'in', nod: -40, lean: -10, bend: -14, elbows: [66, 70] },
        { step: [0.16, 0], knee: 6, bar: [46, 10, 0.54], wide: 0.1, hands: 'in', nod: -2, lean: -6 },
      ],
      fists: 1,
    },
    beats: [[0, 0.3], [1, 0.3], [2, 1.3, 'even'], [3, 0.35], [3, 0.6]],
    see: { z: 0.12, y: 1.33, high: 1.2, side: 50, up: 2 },
    still: 1.333,
    extra: (look) =>
      acted(
        look,
        build(0.55),
        { mouth: (w) => (w < 2.3 ? 0.4 * rise(0.6, 1, w) * (1 - rise(2, 2.3, w)) : 0.75 * rise(2.7, 3, w)), brows: () => 0.3, shut: (w) => rise(0.7, 1, w), happy: true },
        {
          into: [{ ...build(0.55), abs: { radial: 2.4, axial: 1.1 } }, (w) => rise(1, 2, w)],
          things: (rig, f) =>
            m.shaker(
              (w) => 1 - rise(1, 2, w),
              (at, w) => {
                const [l, r] = (['L', 'R'] as const).map((s) => gripOf(rig, at, s).p)
                const mid = l.map((x, k) => (x + r[k]) / 2) as V3
                const lips = headAt(rig, f, at, plus(f.lips, [0, -0.4 * f.e, 0.25 * f.e]))
                // drinking, its mouth is on the lips; if not, it's upright in the hands
                const u = rise(0.55, 1, w) * (1 - rise(2, 2.45, w))
                const away = minus(mid, lips)
                const len = Math.hypot(...away) || 1
                const stands: V3 = [0, -1, 0.12]
                return { p: stands.map((d, k) => mix(mid[k] - d * 0.24, lips[k], u)) as V3, q: m.toward(stands.map((d, k) => mix(d, away[k] / len, u)) as V3) }
              },
            ),
        },
      ),
  },
  natty: {
    move: {
      p: [
        { step: [0.17, 0], toe: 12, knee: 4, arm: [8, 80], elbow: 14, nod: 6 },
        { step: [0.24, 0], toe: 18, knee: 18, lean: 12, bend: 16, nod: -16, bar: [38, 0, 0.62], wide: 0.1, hands: 'in', elbows: [78, 84], shrug: 0.05 },
        { step: [0.24, 0], toe: 18, knee: 22, lean: 14, bend: 20, nod: -20, bar: [36, 0, 0.62], wide: 0.09, hands: 'in', elbows: [80, 84], shrug: 0.07 },
      ],
      fists: 1,
    },
    beats: [[0, 0.5], [1, 0.22, 'out'], [2, 0.8, 'even'], [2, 0.5]],
    see: (w) => {
      const [x, y] = jolt(w, 0.016 * rise(0.9, 1.1, w) * (1 - rise(1.9, 2, w)))
      return { x, y: mix(1.26, 1.33, rise(0, 1, w)) + y, high: mix(1.35, 1.72, rise(0, 1, w)), side: 6, up: 2 }
    },
    still: 1.333,
    extra: (look) =>
      acted(
        look,
        build(0.12),
        { mouth: (w) => 0.8 * rise(0.5, 1, w), brows: (w) => -0.3 + 1.3 * rise(0.4, 0.9, w), eyes: (w) => 1.25 * rise(0.45, 0.95, w), white: '#ff5a4d', iris: '#5e0f12' },
        {
          into: [
            build(1, { chest: 2.15, shoulder: 2.2, upperarm: 2.3, forearm: 2.0, neck: 2.0, thigh: 1.8, hand: 1.2 }),
            (w) => 1.12 * rise(0.25, 0.8, w) - 0.12 * rise(0.8, 1.1, w) + 0.05 * Math.sin(w * 20) * rise(1, 1.1, w),
          ],
          paint: tint('head', '#e0402f', 0.22),
          things: (rig) => {
            const on = (w: number) => rise(0.6, 1, w)
            return (['L', 'R'] as const).flatMap((s) => [
              m.vein(rig, `upperarm.${s}`, `forearm.${s}`, [80, 52, 84, 48, 72], on, 0.011),
              m.vein(rig, `forearm.${s}`, `hand.${s}`, [10, 38, 8, 40, 20], on, 0.01),
              m.vein(rig, `forearm.${s}`, `hand.${s}`, [70, 48, 78, 52, 70], on, 0.008),
            ])
          },
        },
      ),
  },
  horse: {
    move: {
      p: [
        { step: [0.17, 0], toe: 14, knee: 4, armR: [88, 90], elbowR: 66, rotR: 90, armL: [8, 80], elbowL: 12, look: -34, nod: -4, side: 5 },
        { step: [0.17, 0], toe: 14, knee: 4, armR: [94, 90], elbowR: 128, rotR: 90, armL: [8, 80], elbowL: 12, look: -42, nod: -8, side: 8 },
      ],
      fists: 1,
    },
    beats: [[1, 0.32, 'out'], [1, 0.3], [0, 0.28], [1, 0.32, 'out'], [1, 0.3], [0, 0.28]],
    see: { x: -0.19, y: 1.26, high: 1.28, side: -4, up: 2 },
    still: 1,
    extra: (look) =>
      acted(
        look,
        build(0.3, { 'shoulder.R': 2.3, 'upperarm.R': 3.3, 'forearm.R': 2.9, 'hand.R': 1.9 }, 1.3),
        { brows: () => 0.2, high: (w) => w, eyes: () => 0.45, gaze: () => [-0.6, 0.1] },
        {
          things: (rig, f) => [
            m.moving(m.hay(f), (at) => ({ p: headAt(rig, f, at, plus(f.lips, [0.2 * f.e, -0.02 * f.e, 0])), q: at.q[f.head] })),
            m.vein(rig, 'upperarm.R', 'forearm.R', [-62, -96, -58, -92, -70], () => 1, 0.013),
            m.vein(rig, 'forearm.R', 'hand.R', [-60, -30, -66, -34, -50], () => 1, 0.012),
            m.vein(rig, 'forearm.R', 'hand.R', [-100, -78, -108, -84, -96], () => 1, 0.009),
          ],
        },
      ),
  },
  lowerback: {
    move: {
      p: [
        { ...hurt, knee: 34, lean: 34, bend: 46, nod: -30 },
        { ...hurt, knee: 26, lean: 24, bend: 34, nod: -30 },
        { ...hurt, knee: 42, lean: 40, bend: 52, nod: -46, look: 24 },
      ],
      fists: 0,
    },
    beats: [[0, 0.3], [1, 0.7], [2, 0.12, 'in'], [2, 0.7], [0, 0.3]],
    see: { y: 0.86, z: 0.08, high: 1.66, side: 74, up: 4 },
    still: 2,
    extra: (look) =>
      acted(look, build(0.5), { mouth: (w) => 0.3 + 1.2 * rise(1.5, 2, w), brows: () => -1, shut: () => 1 }, {
        things: (rig) => {
          const abs = rig.part.get('abs')!
          return m.pains(
            (at) => ({ p: [at.j[abs][0], at.j[abs][1] + 0.06, at.j[abs][2] - 0.1], out: rotate(at.q[abs], [0, 0.3, -0.95]) }),
            (w) => rise(1.5, 1.95, w),
          )
        },
      }),
  },
  vomit: {
    move: {
      p: [
        { ...sick, knee: 24, lean: 44, bend: 14, nod: -30, look: 12 },
        { ...sick, knee: 34, lean: 48, bend: 30, nod: -46, look: 12 },
        { ...sick, knee: 34, lean: 48, bend: 30, nod: -42, look: 12 },
      ],
      fists: 0,
    },
    beats: [[0, 0.45], [1, 0.2, 'out'], [2, 1.2, 'even'], [0, 0.35]],
    see: { y: 0.72, z: 0.42, high: 1.64, side: 58, up: 9 },
    still: 1.556,
    extra: (look) =>
      acted(look, build(0.55), { mouth: (w) => 1.5 * rise(0.4, 0.9, w), brows: () => -1, shut: () => 1 }, {
        paint: tint('head', '#8fae4a', 0.42),
        things: (rig, f) => m.throwUp(rig, f, (w) => rise(0.5, 1.2, w), (w) => w * 1.6).map((p) => ({ ...p, scene: true })),
      }),
  },
  injured: {
    move: {
      p: [
        { stepL: [0.08, 0], kneeL: 8, legR: [18, 10], kneeR: 26, lean: 12, nod: -8, arm: [14, 70], elbow: 34, grip: 60, roll: 2 },
        { stepL: [0.08, 0], kneeL: 20, legR: [26, 10], kneeR: 22, lean: 18, nod: -4, arm: [16, 60], elbow: 40, grip: 60, roll: -3 },
      ],
      fists: 1,
    },
    beats: [[1, 0.4], [1, 0.15], [0, 0.4], [0, 0.15]],
    see: { y: 0.96, high: 1.92, side: 20, up: 4 },
    still: 0,
    extra: (look) =>
      acted(look, build(0.5), { brows: () => -1, mouth: () => 0.35, eyes: (w) => 0.25 + 0.1 * w }, {
        paint: blackEye,
        things: (rig, f) => {
          const y = (e: number) => (f.mid[1] + e * f.e - rig.joint[f.head][1]) / (3.2 * f.e)
          return [
            m.wrap(rig, 'head', [0, 3.2 * f.e, 0], y(1.15), y(2.6), 0.012, 3, undefined, undefined, 2.9 * f.e),
            m.wrap(rig, 'calf.R', 'foot.R', 0.08, 0.98, 0.022, 7),
            m.wrap(rig, 'thigh.R', 'calf.R', 0.62, 0.97, 0.02, 3),
            m.wrap(rig, 'forearm.L', 'hand.L', 0.12, 0.95, 0.016, 6),
            m.wrap(rig, 'upperarm.R', 'forearm.R', 0.45, 0.75, 0.012, 3),
            ...m.crutch(rig, 'L', () => [0.4, 0.02, 0.2]),
            ...m.crutch(rig, 'R', () => [-0.4, 0.02, 0.2]),
          ]
        },
      }),
  },
}

const CONE = { r: 0.36, high: 0.92 }
/** How flat the bar leaves him. */
function squash(w: number): number {
  return 1 - 0.78 * rise(3.05, 4, w) + 0.07 * Math.sin(Math.PI * 3 * rise(4, 4.8, w)) * (1 - rise(4, 4.8, w))
}

// ------------------------------------------------------------------ the script, as pictures
/** pictures a second */
const FPS = 15
/** Between two poses, 0–1: how far it is at `t`, 0–1, of the way. */
const eased = (t: number, how?: Ease) => (how === 'in' ? t * t : how === 'out' ? 1 - (1 - t) ** 2 : how === 'even' ? t : t * t * (3 - 2 * t))
/** Where a script is after so many seconds, for what plays live. It starts over by itself. */
export function beatAt(beats: Beat[], seconds: number): number {
  let left = seconds % beats.reduce((sum, [, time]) => sum + time, 0)
  let from = 0
  for (const [to, time, how] of beats) {
    if (left < time) return from + (to - from) * eased(left / time, how)
    left -= time
    from = to
  }
  return from
}
/** The nearest frame of the reel (reel.ts, STEPS), so that none has to be blended. */
const step = (w: number) => Math.round(w * 9) / 9
/** Which moments are drawn, each only once; which of them goes after which, and for how long (ms); and the still. */
export interface Plan {
  whens: number[]
  steps: { cell: number; ms: number }[]
  still: number
}
export function planOf(act: Act): Plan {
  const shown = script(act)
  const whens = [...new Set([...shown.map((s) => s.when), step(act.still)])]
  return { whens, steps: shown.map(({ when, ms }) => ({ cell: whens.indexOf(when), ms })), still: whens.indexOf(step(act.still)) }
}
export function script(act: Act): { when: number; ms: number }[] {
  const out: { when: number; ms: number }[] = []
  let from = 0
  const put = (when: number, ms: number) => {
    const last = out[out.length - 1]
    if (last?.when === when) last.ms += ms
    else out.push({ when, ms })
  }
  for (const [to, seconds, how] of act.beats) {
    const n = Math.abs(to - from) < 0.01 ? 1 : Math.max(1, Math.round(seconds * FPS))
    for (let k = 1; k <= n; k++) {
      const t = k / n
      put(step(from + (to - from) * eased(t, how)), (seconds * 1000) / n)
    }
    from = Math.round(to)
  }
  return out
}

/** The camera of a moment. */
export function viewOf(act: Act, scale: number, when: number, fov: number): View {
  const s = typeof act.see === 'function' ? act.see(when) : act.see
  return { angle: ((s.side ?? 0) * Math.PI) / 180, up: ((s.up ?? 4) * Math.PI) / 180, dist: ((s.high * scale) / 2 / Math.tan(fov / 2)), target: [(s.x ?? 0) * scale, s.y * scale, (s.z ?? 0) * scale] }
}
