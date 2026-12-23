/*
 * “Trained together”: the avatars of everybody who was at a workout, in one scene. Arm in arm, they jump all at once and
 * then stop to show off, with a biceps that swells on whoever has an arm free. They all have the muscles of the workout,
 * because it was the same one. The summary plays it (components/team.tsx); the picture to share is the moment they show
 * off, and the video, how they grow, jump and get there.
 */

import { acted, type Beat, beatAt } from './acts'
import type { Look } from './avatar'
import { evenWork, NORMAL_BUILD, regionScales, type Scale, vertexLevels } from './body3d'
import { buildMesh, type Mesh } from './body-gl'
import { rise } from './mimic'
import { type Dir, place, type Placed, type Pose, type Rig, rigOf, type Side, type V3 } from './pose'
import { FOV, frameUp, type Move, reelOf, stageOn, type Stand, type View } from './reel'

/** How many fit in the picture: whose workout it is and the first ones who were there. */
export const TEAM = 7
/** The most in one row; the second one stands behind, on something. */
const ROW = 3
const BEHIND = 0.42
const HIGHER = 0.46
/** How high they jump (metres). */
const JUMP = 0.18

/** The poses: showing off, down to jump, in the air, and landing. */
const SHOW = 0
const DOWN = 1
const AIR = 2
const LAND = 3
const BODY: Pose[] = [
  { step: [0.13, 0], toe: 14, knee: 5, nod: -5 },
  { step: [0.13, 0], toe: 14, knee: 44, lean: 12, nod: -10 },
  { step: [0.1, 0], toe: 8, knee: 8, heel: 50, lean: -2, nod: -14 },
  { step: [0.13, 0], toe: 14, knee: 40, lean: 10, nod: -8 },
]
/** The arm that isn't around anybody, in each. */
const FREE: { arm: Dir; elbow: number; rot: number }[] = [
  { arm: [96, 88], elbow: 122, rot: 90 },
  { arm: [66, 70], elbow: 104, rot: 60 },
  { arm: [116, 86], elbow: 100, rot: 88 },
  { arm: [66, 70], elbow: 104, rot: 60 },
]
const BEATS: Beat[] = [
  [DOWN, 0.24],
  [AIR, 0.24, 'out'],
  [LAND, 0.24, 'in'],
  [AIR, 0.24, 'out'],
  [LAND, 0.24, 'in'],
  [AIR, 0.24, 'out'],
  [LAND, 0.24, 'in'],
  [SHOW, 0.3, 'out'],
  [SHOW, 1.5],
]
/** The pose it's at after so many seconds; it starts over by itself. */
export const teamAt = (seconds: number): number => beatAt(BEATS, seconds)
/** The poses that have to fit in the picture. */
export const TEAM_POSES = [SHOW, DOWN, AIR, LAND]

/** For the video, two more: showing off again, and before it all, each one on their own and still to grow. */
const GROWN = 4
const THIN = 5
const ALONE: Pose = { step: [0.11, 0], toe: 12, arm: [13, 88], elbow: 14 }

interface Spot {
  /** which row, and which one of it from the right of the picture to the left */
  row: number
  i: number
  /** who is at its left and at its right, by their number */
  L?: number
  R?: number
}
/** Who goes where: the first one in the middle of the front row, the next ones at its sides, and the rest behind. */
export function spotsOf(many: number): Spot[] {
  const front = many <= ROW ? many : Math.ceil(many / 2)
  const out: Spot[] = []
  for (const [row, n] of [front, many - front].entries()) {
    const from = out.length
    const middle = (n - 1) / 2
    // from the middle outwards
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle) || b - a)
    const at = (i: number) => (order.includes(i) ? from + order.indexOf(i) : undefined)
    for (const i of order) out.push({ row, i, L: at(i + 1), R: at(i - 1) })
  }
  return out
}

const RAD = Math.PI / 180
const SIDES = ['L', 'R'] as const
const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const plus = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V3): V3 => plus([0, 0, 0], a, 1 / (Math.hypot(...a) || 1))
/** A way, as poses write it: measured in the room. */
const written = (v: V3, side: Side): Dir => [Math.acos(-v[1]) / RAD, Math.atan2(side === 'L' ? v[0] : -v[0], v[2]) / RAD, 1]

/** How far the trunk goes to the side at its widest. */
const halfOf = (rig: Rig) => Math.max(...['chest', 'shoulder.L', 'abs', 'pelvis', 'thigh.L'].flatMap((part) => rig.points[rig.part.get(part)!].map((p) => p[0])))
/** How much shoulder there is over its joint. */
function over(rig: Rig): number {
  const { body, open } = rig
  const [x, y] = rig.joint[rig.arm.L.top]
  const head = ['head', 'neck'].map((part) => rig.part.get(part))
  let top = 0
  for (let v = 0; v < (body.core ?? body.vertices); v++) if (Math.abs(open[v * 3] - x) < 0.03 && !head.includes(body.regionIdx[v * 4])) top = Math.max(top, open[v * 3 + 1] - y)
  return top
}

/** An arm that goes behind the neck of whoever is at that side, to their other shoulder or as far as it reaches. */
function around(rig: Rig, me: Placed, side: Side, their: Rig, them: Placed, away: V3): Pose {
  const { upper, lower, top } = rig.arm[side]
  const s = side === 'L' ? 1 : -1
  const from = me.j[top]
  const reach = (upper + lower) * 0.93
  const [near, other] = [side === 'L' ? 'R' : 'L', side].map((k) => plus(them.j[their.arm[k as Side].top], away))
  const high = over(their) + 0.025
  let to = near
  for (let t = 0; t <= 1; t += 0.05) {
    // over one shoulder, behind the neck, and down on the other
    const p = plus(plus(near, minus(other, near), t), [-0.07 * s * t, high, -0.02 - 0.05 * Math.sin(Math.PI * t)])
    if (t && Math.hypot(...minus(p, from)) > reach) break
    to = p
  }
  const way = unit(minus(to, from))
  const long = Math.min(Math.hypot(...minus(to, from)), reach)
  // the elbow goes back and a little up
  const out = unit(plus([0, 0.25, -1], way, -dot([0, 0.25, -1], way)))
  const along = (upper ** 2 - lower ** 2 + long ** 2) / (2 * long)
  const elbow = plus(plus(from, way, along), out, Math.sqrt(Math.max(0, upper ** 2 - along ** 2)))
  const wrist = plus(from, way, long)
  return {
    [`arm${side}`]: written(unit(minus(elbow, from)), side),
    [`fore${side}`]: written(unit(minus(wrist, elbow)), side),
    [`grip${side}`]: 60,
    [`wrist${side}`]: 38,
  } as Pose
}

/** Everybody in their place, whose workout it is first. `grow`: with the poses of the video. */
export function teamOf(meshes: Mesh[], work: Map<string, number>, grow = false): Stand[] {
  const spots = spotsOf(meshes.length)
  // without muscles (a run, say), the usual build
  const build = (amount?: number) => (work.size ? regionScales(work, amount) : regionScales(evenWork(), amount ?? NORMAL_BUILD))
  const scales = meshes.map(() => build())
  const rigs = meshes.map((mesh, n) => rigOf(mesh.body, mesh.look.sex, scales[n]))
  const half = rigs.map(halfOf)
  // shoulder to shoulder, each row in the middle of the picture
  const x: number[] = []
  for (const row of [0, 1]) {
    const all = spots.flatMap((s, n) => (s.row === row ? [n] : [])).sort((a, b) => spots[a].i - spots[b].i)
    let at = 0
    for (const [k, n] of all.entries()) x[n] = at += k ? Math.max(0.5, (half[all[k - 1]] + half[n]) * 0.88) : 0
    for (const n of all) x[n] -= at / 2
  }
  const at = spots.map(({ row }, n): V3 => [x[n], row * HIGHER, -row * BEHIND])
  // lifting an arm lifts its shoulder, where somebody else's arm goes: it settles in a few rounds
  let poses = rigs.map(() => BODY.map((p): Pose => ({ ...p, arm: [95, 100] })))
  for (let round = 0; round < 4; round++) {
    const placed = rigs.map((rig, n) => poses[n].map((p) => place(rig, p)))
    poses = spots.map((spot, n) =>
      BODY.map((body, k) => {
        const arms = SIDES.map((side): Pose => {
          const who = spot[side]
          if (who !== undefined) return around(rigs[n], placed[n][k], side, rigs[who], placed[who][k], minus(at[who], at[n]))
          const { arm, elbow, rot } = FREE[k]
          return { [`arm${side}`]: arm, [`elbow${side}`]: elbow, [`rot${side}`]: rot } as Pose
        })
        // whoever is at the end leans the head toward the others
        const tilt = (spot.L === undefined) === (spot.R === undefined) ? 0 : spot.L === undefined ? -7 : 7
        return { ...body, ...arms[0], ...arms[1], tilt }
      }),
    )
  }
  return meshes.map((mesh, n) => {
    const free = SIDES.filter((side) => spots[n][side] === undefined)
    const move: Move = { p: grow ? [...poses[n], poses[n][SHOW], ALONE] : poses[n], fists: free.length === 2 ? 1 : (free[0] ?? 0) }
    const pumped: Record<string, Scale> = { ...scales[n] }
    for (const side of free) pumped[`upperarm.${side}`] = { radial: scales[n].upperarm.radial * 1.3, axial: scales[n].upperarm.axial }
    const fun = (w: number) => 1 - rise(GROWN, GROWN + 0.6, w)
    const act = acted(
      mesh.look,
      grow ? pumped : scales[n],
      {
        mouth: (w) => (0.5 + 0.3 * rise(DOWN, AIR, w) * (1 - rise(AIR, LAND, w))) * fun(w),
        smile: fun,
        brows: (w) => -0.15 * fun(w),
        high: (w) => 0.5 * fun(w),
        shut: fun,
        happy: true,
        lids: true,
      },
      {
        into: grow ? [build(0), (w) => rise(GROWN, THIN, w)] : [pumped, (w) => 1 - rise(SHOW, 0.7, w)],
        warp: (_, __, pos, from, to, w) => {
          const up = JUMP * Math.max(0, 1 - (w - AIR) ** 2)
          if (up) for (let v = from; v < to; v++) pos[v * 3 + 1] += up
        },
        glow: vertexLevels(mesh.body, work),
      },
    )
    return { reel: reelOf(mesh, move, act), at: at[n] }
  })
}

/** The avatars, ready to pose. The ones that don't fit are left out. */
export const meshesOf = (looks: Look[]): Promise<Mesh[]> => Promise.all(looks.slice(0, TEAM).map(buildMesh))

/**
 * Where to draw them for the card to share, in a box of w × h. The canvas goes `below` under it (px), for the shadows on
 * the floor: they'd be cut otherwise.
 */
function canvasOf(w: number, h: number, below: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h + below
  const stage = stageOn(canvas, true)
  const lower = (view: View): View => {
    const [x, y, z] = view.target
    return { ...view, dist: view.dist * (1 + below / h), target: [x, y - (below / h) * view.dist * Math.tan(FOV / 2), z] }
  }
  return stage && { canvas, stage, lower }
}
/** How much of the width they take, at most. */
const WIDE = 0.93

/** The picture for the card to share (null if this phone can't draw it). Whoever draws it frees its WebGL context. */
export async function teamPicture(looks: Look[], work: Map<string, number>, w: number, h: number, below: number): Promise<HTMLCanvasElement | null> {
  const team = teamOf(await meshesOf(looks), work)
  const on = canvasOf(w, h, below)
  if (!on) return null
  on.stage.draw(team, SHOW, on.lower(frameUp(team, [SHOW], (w * WIDE) / h)(0)))
  return on.stage.gl.isContextLost() ? null : on.canvas
}

const mixed = (a: View, b: View, u: number): View => ({ ...b, dist: a.dist + (b.dist - a.dist) * u, target: a.target.map((v, k) => v + (b.target[k] - v) * u) as V3 })
/** When they start to jump, twice, in seconds: after growing, and in time to end on the picture. */
const JUMPS = [2.5, 5.2]
/**
 * The group frame by frame, for the share video: they grow, each one on their own, and put their arms around each other;
 * then they jump, twice, and end as in the picture. `grown` goes from 0 to 1, `glow` lights up what's worked.
 */
export async function teamAnimator(looks: Look[], work: Map<string, number>, w: number, h: number, below: number, seconds: number) {
  const team = teamOf(await meshesOf(looks), work, true)
  const on = canvasOf(w, h, below)
  if (!on) return null
  const all = frameUp(team, TEAM_POSES, (w * WIDE) / h)
  const last = frameUp(team, [SHOW], (w * WIDE) / h)
  return {
    frame(t: number, grown: number, glow: number): HTMLCanvasElement {
      const from = JUMPS.findLast((at) => t >= at)
      const pose = from === undefined ? THIN + (GROWN - THIN) * Math.min(1, grown) : teamAt(Math.min(t - from, 3))
      // from one side to the other, and in front again at the end
      const angle = 0.38 * Math.sin((2 * Math.PI * t) / seconds)
      on.stage.draw(team, pose, on.lower(mixed(all(angle), last(angle), rise(seconds - 1.2, seconds - 0.3, t))), glow)
      return on.canvas
    },
    dispose() {
      on.stage.dispose()
    },
  }
}
