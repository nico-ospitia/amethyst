import { fatShift } from './body-fat'
import type { Mesh } from './body-gl'
import { looksKey, type MuscleLooks, stateScales, vertexNormals } from './body3d'
import { place, type Pose, rigOf, skin } from './pose'

/*
 * How the avatar stands on Home: like somebody alive. It breathes, and its weight goes from one leg to the other and
 * back. The body is worked out once, still and at both ends of each, and how far every point goes is all the graphics
 * chip needs to move it (body-gl.ts), so the battery hardly notices.
 */

/**
 * `arms`: how far they hang from the body (degrees). `hips`: from its middle to the top of each leg (metres); the feet
 * go right under them, or they'd go the other way. `breath` and `sway` go from −1 to 1.
 */
const standing = (arms: number, hips: number, breath: number, sway: number): Pose => ({
  step: [hips + 0.018, 0],
  toe: 16,
  kneeL: 8.5 - 45 * hips * sway,
  kneeR: 8.5 + 45 * hips * sway,
  x: 0.03 * sway,
  bend: -4 - 2.4 * breath,
  side: 4 * sway,
  shrug: 0.009 * breath,
  nod: -4 - 1.5 * breath,
  tilt: 4 * sway,
  look: 11 * sway,
  arm: [arms + 1.2 * breath, 86],
  elbow: 32 - 2.5 * breath,
  rot: -14,
  grip: 14,
})
/** As far as the arms go to let a wide body through. */
const ARMS = 24
const WIDEST = 52

type Points = Float32Array<ArrayBuffer>
/** The body standing still, and how far each point of it goes with a breath and with its weight on the left leg. */
export interface Stance {
  pos: Points
  /** `turn` goes with the square of the sway: the head goes around, not straight */
  go: Record<'breath' | 'sway' | 'turn' | 'breathNormal' | 'swayNormal', Points>
}

/** Air between the hands and the hips, and the side of the squares the hips are measured in (metres). */
const AIR = 0.012
const CELL = 0.03

/** How many degrees more the left arm has to open not to go into the hips or the thigh. */
function tooClose({ regionIdx, regionW, regions, core, vertices }: Mesh['body'], pos: Points, shoulder: number): number {
  const arm = regions.map((r) => /^(forearm|hand)\.L$/.test(r.name))
  const trunk = regions.map((r) => /^(abs|pelvis|thigh\.L)$/.test(r.name))
  const square = (v: number) => Math.floor(pos[v * 3 + 1] / CELL) * 1000 + Math.floor(pos[v * 3 + 2] / CELL)
  const side = new Map<number, number>()
  for (let v = 0; v < (core ?? vertices); v++)
    if (trunk[regionIdx[v * 4]])
      for (const up of [-1000, 0, 1000]) for (const on of [-1, 0, 1]) side.set(square(v) + up + on, Math.max(side.get(square(v) + up + on) ?? -1, pos[v * 3]))
  let more = 0
  for (let v = 0; v < (core ?? vertices); v++)
    if (arm[regionIdx[v * 4]] && regionW[v * 4] > 127) more = Math.max(more, ((side.get(square(v)) ?? -1) + AIR - pos[v * 3]) / (shoulder - pos[v * 3 + 1]))
  return (more * 180) / Math.PI
}

let last: { key: string; stance: Promise<Stance> } | null = null

/** The last one is kept: Home's picture and the body that takes its place stand the same. */
export function stanceOf(mesh: Mesh, looks: MuscleLooks): Promise<Stance> {
  const key = [mesh.look.sex, mesh.look.hair, mesh.body.vertices, looksKey(looks)].join()
  if (last?.key !== key) last = { key, stance: workOut(mesh, looks) }
  return last.stance
}

/** It takes a while, so it lets the page do something else in between. */
async function workOut({ body, look }: Mesh, looks: MuscleLooks): Promise<Stance> {
  const pause = () => new Promise((r) => setTimeout(r))
  const rig = rigOf(body, look.sex, stateScales(looks), looks.fat ? fatShift(body, look.sex, looks.idle) : null)
  // the hands, half closed
  const loose = { ...rig, fists: rig.open.map((p, i) => (p + rig.fists[i]) / 2) }
  const hips = rig.joint[rig.leg.L.top][0] / rig.scale
  let arms = ARMS
  const shape = async (breath: number, sway: number) => {
    await pause()
    const at = place(rig, standing(arms, hips, breath, sway))
    const pos: Points = new Float32Array(body.vertices * 3)
    skin(loose, at, true, pos)
    return { pos, more: tooClose(body, pos, at.j[rig.arm.L.top][1]) }
  }
  const sides = async () => [await shape(0, 0), await shape(0, 1), await shape(0, -1)]
  let all = await sides()
  for (let i = 0; i < 2; i++) {
    const more = Math.max(...all.map((s) => s.more))
    if (more < 0.5 || arms === WIDEST) break
    arms = Math.min(WIDEST, arms + more)
    all = await sides()
  }
  const [still, left, right, full, empty] = [...all, await shape(1, 0), await shape(-1, 0)].map((s) => s.pos)
  await pause()
  const half = (a: Points, b: Points): Points => a.map((v, i) => (v - b[i]) / 2)
  const normals = (pos: Points) => vertexNormals(pos, body.tris) as Points
  return {
    pos: still,
    go: {
      breath: half(full, empty),
      sway: half(left, right),
      turn: still.map((p, i) => (left[i] + right[i]) / 2 - p),
      breathNormal: half(normals(full), normals(empty)),
      swayNormal: half(normals(left), normals(right)),
    },
  }
}
