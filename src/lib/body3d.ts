/*
 * The 3D body of the "muscles worked" figure: a MakeHuman man or woman (CC0, built by
 * tools/build_body.py) whose body parts grow with the sets they got and shrink when untrained.
 * Each region (chest, upper arm, thigh…) is scaled around its own axis — thicker, and a bit
 * longer — and moved to where its parent region put its joint, like a skeleton.
 */

import type { HairData } from './hair'

export type Vec3 = [number, number, number]
export type Sex = 'm' | 'f'

interface RegionGeo {
  head: Vec3
  tail: Vec3
  centroid: Vec3
  radius: number
}
export interface Region {
  name: string
  parent: string | null
  m: RegionGeo
  f: RegionGeo
}

export interface BodyData {
  vertices: number
  triangles: number
  pos: Record<Sex, Float32Array>
  tris: Uint16Array
  /** 4 region indices + 4 weights (0–255) per vertex */
  regionIdx: Uint8Array
  regionW: Uint8Array
  /** 0 skin, 3 eye, 4 iris */
  material: Uint8Array
  /** bit 1: may wear shorts, bit 2: may wear the sports top */
  cloth: Uint8Array
  /** rest heights (m) where the shorts and the top start and end */
  clothes: Record<Sex, { shorts: [number, number]; top: [number, number] }>
  regions: Region[]
  /**
   * With a hairstyle (withHair): the first `core` vertices are the body, the hair comes after them.
   * Only the body decides where it stands and its centre, so long hair doesn't move it off the turntable's axis.
   */
  core?: number
  hair?: HairData
}

interface Meta {
  vertices: number
  triangles: number
  offsets: Record<string, [number, number]>
  regions: Region[]
  clothes: BodyData['clothes']
}

export function parseBody(meta: Meta, buf: ArrayBuffer): BodyData {
  const at = (k: string) => meta.offsets[k]
  const f32 = (k: string) => new Float32Array(buf, at(k)[0], at(k)[1] / 4)
  const u8 = (k: string) => new Uint8Array(buf, at(k)[0], at(k)[1])
  return {
    vertices: meta.vertices,
    triangles: meta.triangles,
    pos: { m: f32('posM'), f: f32('posF') },
    tris: new Uint16Array(buf, at('tris')[0], at('tris')[1] / 2),
    regionIdx: u8('regions'),
    regionW: u8('weights'),
    material: u8('material'),
    cloth: u8('cloth'),
    clothes: meta.clothes,
    regions: meta.regions,
  }
}

let loading: Promise<BodyData> | null = null
export function loadBody(base = ''): Promise<BodyData> {
  loading ??= Promise.all([fetch(`${base}data/body.json`).then((r) => r.json()), fetch(`${base}data/body.bin`).then((r) => r.arrayBuffer())])
    .then(([meta, buf]) => parseBody(meta as Meta, buf))
    .catch((e) => {
      loading = null
      throw e
    })
  return loading
}

/**
 * The body of `sex` with a hairstyle, as one mesh: the hair is appended after the body's vertices and follows
 * the same regions (head, neck, chest), so it grows and moves with them. Use it with `sex` only: both entries
 * of `pos` are that body.
 */
export function withHair(body: BodyData, sex: Sex, hair: HairData | null): BodyData {
  if (!hair) return body
  const nb = body.vertices
  const n = nb + hair.vertices
  const pos = new Float32Array(n * 3)
  pos.set(body.pos[sex])
  pos.set(hair.pos, nb * 3)
  const tris = new Uint16Array(body.tris.length + hair.tris.length)
  tris.set(body.tris)
  for (let i = 0; i < hair.tris.length; i++) tris[body.tris.length + i] = hair.tris[i] + nb
  const regionIdx = new Uint8Array(n * 4)
  const regionW = new Uint8Array(n * 4)
  regionIdx.set(body.regionIdx)
  regionW.set(body.regionW)
  for (let v = 0; v < hair.vertices; v++) {
    const o = (nb + v) * 4
    regionIdx[o] = hair.regionA[v]
    regionIdx[o + 1] = hair.regionB[v]
    regionW[o] = hair.weightA[v]
    regionW[o + 1] = 255 - hair.weightA[v]
  }
  const material = new Uint8Array(n)
  material.set(body.material)
  material.set(hair.material, nb)
  const cloth = new Uint8Array(n)
  cloth.set(body.cloth)
  return { ...body, vertices: n, triangles: tris.length / 3, pos: { m: pos, f: pos }, tris, regionIdx, regionW, material, cloth, core: nb, hair }
}

// ------------------------------------------------------------------ how big each part gets
/** Muscle → how much it feeds each region (the biggest contribution wins). */
const FEEDS: Record<string, Record<string, number>> = {
  chest: { chest: 1, lats: 1, 'middle back': 0.9, traps: 0.6, 'front delts': 0.35, 'rear delts': 0.35 },
  abs: { abdominals: 1, obliques: 1, 'lower back': 1, 'hip flexors': 0.5 },
  pelvis: { glutes: 1, abductors: 0.8, 'hip flexors': 0.7, adductors: 0.6 },
  neck: { neck: 1, traps: 0.9 },
  shoulder: { 'front delts': 1, 'side delts': 1, 'rear delts': 1, traps: 0.5 },
  upperarm: { biceps: 1, triceps: 1 },
  forearm: { forearms: 1, biceps: 0.25 },
  thigh: { quadriceps: 1, hamstrings: 1, adductors: 0.8, abductors: 0.5, glutes: 0.3 },
  calf: { calves: 1, shins: 1 },
}

export interface Scale {
  /** thickness */
  radial: number
  /** length */
  axial: number
}

/** 0–1 for each region kind, from sets per muscle (relative to the most worked muscle). */
export function regionLevels(work: Map<string, number>): Record<string, number> {
  const max = Math.max(0, ...work.values())
  const out: Record<string, number> = {}
  for (const [kind, feeds] of Object.entries(FEEDS)) {
    let v = 0
    for (const [m, f] of Object.entries(feeds)) v = Math.max(v, max ? ((work.get(m) ?? 0) / max) * f : 0)
    out[kind] = v
  }
  return out
}

/**
 * Untrained parts shrink, the most trained parts get huge, and the head gets smaller as the body grows.
 * `amount` (0–1) grows it part of the way, from untrained (0) to the full workout (1), for the share video.
 */
export function regionScales(work: Map<string, number>, amount = 1): Record<string, Scale> {
  const lv = regionLevels(work)
  if (amount !== 1) for (const k in lv) lv[k] *= amount
  const grow = (l: number): Scale => ({ radial: 0.62 + 1.3 * Math.pow(l, 0.85), axial: 0.86 + 0.3 * l })
  const kinds = ['chest', 'abs', 'pelvis', 'shoulder', 'upperarm', 'forearm', 'thigh', 'calf']
  const mean = kinds.reduce((a, k) => a + lv[k], 0) / kinds.length
  const head = 1.06 - 0.36 * mean
  const out: Record<string, Scale> = {
    head: { radial: head, axial: head },
    neck: grow(lv.neck * 0.8 + mean * 0.2),
  }
  for (const k of kinds) out[k] = grow(lv[k])
  out.hand = { radial: 0.88 + 0.3 * lv.forearm, axial: 0.92 + 0.12 * lv.forearm }
  out.foot = { radial: 0.92 + 0.2 * lv.calf, axial: 0.95 + 0.1 * lv.calf }
  return out
}

const kindOf = (region: string) => region.split('.')[0]

/** Every muscle worked the same: an evenly trained body (with regionScales' `amount`), for previews of the avatar. */
export const evenWork = (): Map<string, number> => new Map(Object.values(FEEDS).flatMap((f) => Object.keys(f).map((m) => [m, 1] as [string, number])))

/** 0–1 per vertex: how worked the parts under it are (regionLevels), for the muscles that light up in the video. */
export function vertexLevels(body: BodyData, work: Map<string, number>): Float32Array {
  const lv = regionLevels(work)
  const byRegion = body.regions.map((r) => lv[kindOf(r.name)] ?? 0)
  const out = new Float32Array(body.vertices)
  for (let v = 0; v < body.vertices; v++) {
    let g = 0
    for (let k = 0; k < 4; k++) g += (body.regionW[v * 4 + k] / 255) * byRegion[body.regionIdx[v * 4 + k]]
    out[v] = g
  }
  return out
}

// ------------------------------------------------------------------ deformation
type Affine = { a: number[]; t: Vec3 } // 3×3 row-major + translation

const apply = (m: Affine, x: number, y: number, z: number): Vec3 => [
  m.a[0] * x + m.a[1] * y + m.a[2] * z + m.t[0],
  m.a[3] * x + m.a[4] * y + m.a[5] * z + m.t[1],
  m.a[6] * x + m.a[7] * y + m.a[8] * z + m.t[2],
]

function mul3(p: number[], q: number[]): number[] {
  const r = new Array(9).fill(0)
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += p[i * 3 + k] * q[k * 3 + j]
  return r
}

/**
 * Scale `axial` along the axis, `wide` across it sideways (x) and `deep` across it front to back.
 * A symmetric 3×3: Σ factor · direction · directionᵀ.
 */
function scaleMatrix(axis: Vec3, axial: number, wide: number, deep: number): number[] {
  // sideways direction: world x made perpendicular to the axis
  let l = [1 - axis[0] * axis[0], -axis[0] * axis[1], -axis[0] * axis[2]]
  if (Math.hypot(l[0], l[1], l[2]) < 1e-3) l = [-axis[1] * axis[0], 1 - axis[1] * axis[1], -axis[1] * axis[2]]
  const ll = Math.hypot(l[0], l[1], l[2])
  l = [l[0] / ll, l[1] / ll, l[2] / ll]
  const e = [axis[1] * l[2] - axis[2] * l[1], axis[2] * l[0] - axis[0] * l[2], axis[0] * l[1] - axis[1] * l[0]]
  const m = new Array(9).fill(0)
  for (const [f, d] of [
    [axial, axis],
    [wide, l],
    [deep, e],
  ] as [number, number[]][])
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] += f * d[i] * d[j]
  return m
}

/** The torso grows more in width than in depth, so a big chest looks broad instead of round. */
const DEPTH: Record<string, number> = { chest: 0.55, abs: 0.6, pelvis: 0.75, neck: 0.8 }

/**
 * Where every region ends up: each region is scaled around its centroid, then moved so its head joint
 * sits where the parent region put it. The shoulders also take the chest's scaling (a huge chest means
 * broad shoulders), and big arms and thighs move outward so they don't sink into the body.
 */
export function regionTransforms(body: BodyData, sex: Sex, scales: Record<string, Scale>): Affine[] {
  const byName = new Map<string, number>()
  body.regions.forEach((r, i) => byName.set(r.name, i))
  const out: Affine[] = []
  for (const r of body.regions) {
    const g = r[sex]
    const s = scales[kindOf(r.name)] ?? { radial: 1, axial: 1 }
    const d = sub(g.tail, g.head)
    const len = Math.hypot(...d) || 1
    const axis: Vec3 = [d[0] / len, d[1] / len, d[2] / len]
    const depth = 1 + (s.radial - 1) * (DEPTH[kindOf(r.name)] ?? 1)
    const S = scaleMatrix(axis, s.axial, s.radial, depth)
    const c = g.centroid
    // local scaling around the centroid: x → S(x − c) + c
    const sc = apply({ a: S, t: [0, 0, 0] }, c[0], c[1], c[2])
    let m: Affine = { a: S, t: [c[0] - sc[0], c[1] - sc[1], c[2] - sc[2]] }
    const p = r.parent != null ? out[byName.get(r.parent)!] : null
    if (p && kindOf(r.name) === 'shoulder') {
      // inherit the chest: M = P ∘ L
      const a = mul3(p.a, m.a)
      const t = apply(p, m.t[0], m.t[1], m.t[2])
      m = { a, t }
    } else if (p) {
      const want = apply(p, ...g.head)
      if (kindOf(r.name) === 'upperarm' || kindOf(r.name) === 'thigh') {
        const side = Math.sign(g.head[0]) || 1
        want[0] += side * (s.radial - 1) * g.radius * 0.9
      }
      const now = apply(m, ...g.head)
      m = { a: m.a, t: [m.t[0] + want[0] - now[0], m.t[1] + want[1] - now[1], m.t[2] + want[2] - now[2]] }
    }
    out.push(m)
  }
  return out
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

/** Deformed vertex positions, standing on y = 0 and centred on x = z = 0. */
export function deform(body: BodyData, sex: Sex, scales: Record<string, Scale>, out = new Float32Array(body.vertices * 3)): Float32Array {
  const ms = regionTransforms(body, sex, scales)
  const src = body.pos[sex]
  const ri = body.regionIdx
  const rw = body.regionW
  let minY = Infinity
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  const core = body.core ?? body.vertices
  for (let v = 0; v < body.vertices; v++) {
    const x = src[v * 3]
    const y = src[v * 3 + 1]
    const z = src[v * 3 + 2]
    let ox = 0
    let oy = 0
    let oz = 0
    for (let k = 0; k < 4; k++) {
      const w = rw[v * 4 + k]
      if (!w) continue
      const m = ms[ri[v * 4 + k]]
      const a = m.a
      ox += w * (a[0] * x + a[1] * y + a[2] * z + m.t[0])
      oy += w * (a[3] * x + a[4] * y + a[5] * z + m.t[1])
      oz += w * (a[6] * x + a[7] * y + a[8] * z + m.t[2])
    }
    ox /= 255
    oy /= 255
    oz /= 255
    out[v * 3] = ox
    out[v * 3 + 1] = oy
    out[v * 3 + 2] = oz
    if (v >= core) continue
    if (oy < minY) minY = oy
    if (ox < minX) minX = ox
    if (ox > maxX) maxX = ox
    if (oz < minZ) minZ = oz
    if (oz > maxZ) maxZ = oz
  }
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  for (let v = 0; v < body.vertices; v++) {
    out[v * 3] -= cx
    out[v * 3 + 1] -= minY
    out[v * 3 + 2] -= cz
  }
  return out
}

/** Smooth vertex normals from the triangles. */
export function vertexNormals(pos: Float32Array, tris: Uint16Array, out = new Float32Array(pos.length)): Float32Array {
  out.fill(0)
  for (let i = 0; i < tris.length; i += 3) {
    const a = tris[i] * 3
    const b = tris[i + 1] * 3
    const c = tris[i + 2] * 3
    const e1x = pos[b] - pos[a]
    const e1y = pos[b + 1] - pos[a + 1]
    const e1z = pos[b + 2] - pos[a + 2]
    const e2x = pos[c] - pos[a]
    const e2y = pos[c + 1] - pos[a + 1]
    const e2z = pos[c + 2] - pos[a + 2]
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x
    for (const p of [a, b, c]) {
      out[p] += nx
      out[p + 1] += ny
      out[p + 2] += nz
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1
    out[i] /= l
    out[i + 1] /= l
    out[i + 2] /= l
  }
  return out
}

/** Height of the deformed body (for framing). */
export function bounds(pos: Float32Array): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pos.length; i += 3)
    for (let k = 0; k < 3; k++) {
      if (pos[i + k] < min[k]) min[k] = pos[i + k]
      if (pos[i + k] > max[k]) max[k] = pos[i + k]
    }
  return { min, max }
}
