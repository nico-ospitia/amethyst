import { type BodyData, MASK_MUSCLES, muscleMasks, type Sex, type Vec3 } from './body3d'

/*
 * What a finger touches on the 3D body: a ray from the camera to the nearest triangle, and the muscle painted there.
 * No WebGL in here: it works on the same vertices the GPU draws.
 */

export interface Camera {
  eye: Vec3
  target: Vec3
  /** vertical, in radians */
  fov: number
  /** width / height */
  aspect: number
}

/** A point on the mesh: a triangle (index of its first corner in `tris`) and how near its second and third corners. */
export interface Hit {
  tri: number
  u: number
  v: number
  /** along the ray */
  t: number
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** Forward, right and up of a camera that stands straight. */
function axes(c: Camera): [Vec3, Vec3, Vec3] {
  const f = norm(sub(c.target, c.eye))
  const r = norm(cross(f, [0, 1, 0]))
  return [f, r, cross(r, f)]
}

/** The ray through a point of the picture, `x` and `y` from 0 to 1 (0,0 = top left). */
export function rayAt(c: Camera, x: number, y: number): Vec3 {
  const [f, r, u] = axes(c)
  const k = Math.tan(c.fov / 2)
  const a = (2 * x - 1) * k * c.aspect
  const b = (1 - 2 * y) * k
  return norm([f[0] + r[0] * a + u[0] * b, f[1] + r[1] * a + u[1] * b, f[2] + r[2] * a + u[2] * b])
}

/** Where a point of the scene is in the picture, from 0 to 1. */
export function project(c: Camera, p: Vec3): [number, number] {
  const [f, r, u] = axes(c)
  const d = sub(p, c.eye)
  const k = Math.max(1e-6, dot(d, f)) * Math.tan(c.fov / 2)
  return [(dot(d, r) / (k * c.aspect) + 1) / 2, (1 - dot(d, u) / k) / 2]
}

/** The first triangle facing it that a ray meets (Möller–Trumbore), with a hair of tolerance so it can't slip between two. */
export function hitMesh(pos: Float32Array, tris: Uint16Array, o: Vec3, d: Vec3): Hit | null {
  let best: Hit | null = null
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i] * 3
    const b = tris[i + 1] * 3
    const c = tris[i + 2] * 3
    const ax = pos[a]
    const ay = pos[a + 1]
    const az = pos[a + 2]
    const e1x = pos[b] - ax
    const e1y = pos[b + 1] - ay
    const e1z = pos[b + 2] - az
    const e2x = pos[c] - ax
    const e2y = pos[c + 1] - ay
    const e2z = pos[c + 2] - az
    const px = d[1] * e2z - d[2] * e2y
    const py = d[2] * e2x - d[0] * e2z
    const pz = d[0] * e2y - d[1] * e2x
    const det = e1x * px + e1y * py + e1z * pz
    if (det < 1e-14) continue
    const sx = o[0] - ax
    const sy = o[1] - ay
    const sz = o[2] - az
    const u = (sx * px + sy * py + sz * pz) / det
    if (u < -1e-5 || u > 1 + 1e-5) continue
    const qx = sy * e1z - sz * e1y
    const qy = sz * e1x - sx * e1z
    const qz = sx * e1y - sy * e1x
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det
    if (v < -1e-5 || u + v > 1 + 1e-5) continue
    const t = (e2x * qx + e2y * qy + e2z * qz) / det
    if (t > 0 && (!best || t < best.t)) best = { tri: i, u, v, t }
  }
  return best
}

/** Where a hit is now, also after the body changed its shape. */
export function hitPoint(pos: Float32Array, tris: Uint16Array, h: Hit): Vec3 {
  const w = 1 - h.u - h.v
  const [a, b, c] = [tris[h.tri] * 3, tris[h.tri + 1] * 3, tris[h.tri + 2] * 3]
  return [0, 1, 2].map((k) => w * pos[a + k] + h.u * pos[b + k] + h.v * pos[c + k]) as Vec3
}

/** How much of each muscle (as MASK_MUSCLES) is at a hit. Nothing on the hair. */
function musclesAt(body: BodyData, sex: Sex, h: Hit, add: (muscle: number, weight: number) => void) {
  const masks = muscleMasks(body, sex)
  const M = MASK_MUSCLES.length
  const core = body.core ?? body.vertices
  const near = [1 - h.u - h.v, h.u, h.v]
  for (let k = 0; k < 3; k++) {
    const v = body.tris[h.tri + k]
    if (v >= core) return
    for (let i = 0; i < M; i++) if (masks[v * M + i]) add(i, masks[v * M + i] * near[k])
  }
}

/** Around the finger, in steps of its reach: the middle, a ring half way and one at the edge. */
const RINGS: [number, number][][] = [
  [[0, 0]],
  Array.from({ length: 6 }, (_, i) => [Math.cos((i * Math.PI) / 3) / 2, Math.sin((i * Math.PI) / 3) / 2]),
  Array.from({ length: 10 }, (_, i) => [Math.cos((i * Math.PI) / 5), Math.sin((i * Math.PI) / 5)]),
]

/**
 * The muscle under a finger at `x`, `y` (px) in a picture of `w` × `h` px. A finger is wide, so when there's no
 * muscle right under it, the ones around it up to `reach` px away count too. Null for the head, the hands, the feet
 * and next to the body.
 */
export function pickMuscle(body: BodyData, sex: Sex, pos: Float32Array, cam: Camera, x: number, y: number, w: number, h: number, reach = 14): { muscle: string; hit: Hit } | null {
  for (const ring of RINGS) {
    const sum = new Map<number, number>()
    const hits: { hit: Hit; own: Map<number, number> }[] = []
    for (const [dx, dy] of ring) {
      const hit = hitMesh(pos, body.tris, cam.eye, rayAt(cam, (x + dx * reach) / w, (y + dy * reach) / h))
      if (!hit) continue
      const own = new Map<number, number>()
      musclesAt(body, sex, hit, (m, k) => own.set(m, (own.get(m) ?? 0) + k))
      for (const [m, k] of own) sum.set(m, (sum.get(m) ?? 0) + k)
      hits.push({ hit, own })
    }
    const [m, k] = [...sum].reduce((a, b) => (b[1] > a[1] ? b : a), [-1, 0])
    if (k < 0.3) continue
    const at = hits.reduce((a, b) => ((b.own.get(m) ?? 0) > (a.own.get(m) ?? 0) ? b : a))
    return { muscle: MASK_MUSCLES[m], hit: at.hit }
  }
  return null
}

/** 0–1 per vertex: how much of it is `muscle` (hair stays 0). */
export function muscleLevels(body: BodyData, sex: Sex, muscle: string): Float32Array {
  const masks = muscleMasks(body, sex)
  const M = MASK_MUSCLES.length
  const i = MASK_MUSCLES.indexOf(muscle)
  const out = new Float32Array(body.vertices)
  if (i >= 0) for (let v = 0; v < (body.core ?? body.vertices); v++) out[v] = masks[v * M + i]
  return out
}

/** Where some muscles are in the picture (0–1). `seen`: none of the body is in front of them. */
export interface Spot {
  x: number
  y: number
  seen: boolean
}

/** How much of the picture a group has to fill to point at what's seen of it. */
const ENOUGH = 0.0004

/**
 * Where a group of muscles is in the picture, at the left and at the right of the body: the middle of what's seen of
 * it, or of all of it when it's on the other side.
 */
export function spotsOf(body: BodyData, sex: Sex, pos: Float32Array, cam: Camera, muscles: string[]): [Spot | null, Spot | null] {
  const masks = muscleMasks(body, sex)
  const M = MASK_MUSCLES.length
  const mine = muscles.map((m) => MASK_MUSCLES.indexOf(m)).filter((i) => i >= 0)
  const core = body.core ?? body.vertices
  const level = (v: number) => (v < core ? mine.reduce((a, i) => a + masks[v * M + i], 0) : 0)
  const at = (v: number): Vec3 => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]
  interface Piece {
    x: number
    y: number
    size: number
    front: boolean
    p: Vec3
  }
  const halves: [Piece[], Piece[]] = [[], []]
  for (let i = 0; i < body.tris.length; i += 3) {
    const [a, b, c] = [body.tris[i], body.tris[i + 1], body.tris[i + 2]]
    if (level(a) + level(b) + level(c) < 1.8) continue
    const [pa, pb, pc] = [at(a), at(b), at(c)]
    const front = dot(cross(sub(pb, pa), sub(pc, pa)), sub(cam.eye, pa)) > 0
    const [qa, qb, qc] = [project(cam, pa), project(cam, pb), project(cam, pc)]
    const size = Math.abs((qb[0] - qa[0]) * (qc[1] - qa[1]) - (qc[0] - qa[0]) * (qb[1] - qa[1])) / 2
    const x = (qa[0] + qb[0] + qc[0]) / 3
    halves[x < 0.5 ? 0 : 1].push({ x, y: (qa[1] + qb[1] + qc[1]) / 3, size, front, p: [0, 1, 2].map((k) => (pa[k] + pb[k] + pc[k]) / 3) as Vec3 })
  }
  const middle = (l: Piece[]) => {
    const all = l.reduce((n, p) => n + p.size, 0) || 1
    return [l.reduce((n, p) => n + p.x * p.size, 0) / all, l.reduce((n, p) => n + p.y * p.size, 0) / all]
  }
  return halves.map((all): Spot | null => {
    if (!all.length) return null
    // the ones that face the camera with nothing in front, looking first where most of them are
    const facing = all.filter((p) => p.front)
    const [fx, fy] = middle(facing)
    const near = facing.sort((p, q) => Math.hypot(p.x - fx, p.y - fy) - Math.hypot(q.x - fx, q.y - fy))
    if (near.reduce((n, p) => n + p.size, 0) > ENOUGH)
      for (let k = 0; k < near.length; k += Math.max(1, Math.floor(near.length / 24))) {
        const p = near[k]
        const d = norm(sub(p.p, cam.eye))
        const hit = hitMesh(pos, body.tris, cam.eye, d)
        if (!hit || hit.t > Math.hypot(...sub(p.p, cam.eye)) - 0.012) return { x: p.x, y: p.y, seen: true }
      }
    const [x, y] = middle(all)
    return { x, y, seen: false }
  }) as [Spot | null, Spot | null]
}
