/*
 * The 3D body of the "muscles worked" figure: a MakeHuman man or woman (CC0, built by
 * tools/build_body.py) whose body parts grow with the sets they got and shrink when untrained.
 * Each region (chest, upper arm, thigh…) is scaled around its own axis — thicker, and a bit
 * longer — and moved to where its parent region put its joint, like a skeleton.
 */

import type { HairData } from './hair'
import { MUSCLE_ORDER } from './muscles'
import { calm } from './splash'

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
  /** how far each vertex goes (m) when its part of the body gets fat (body-fat.ts) */
  fat?: Record<Sex, Float32Array>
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

/** Unpacks fat.bin (tools/build_fat.py): only the vertices that move are in it. */
export function parseFat(buf: ArrayBuffer, vertices: number): Record<Sex, Float32Array> {
  const top = new DataView(buf)
  let at = 16
  const next = (i: number) => {
    const n = top.getUint32(i * 8, true)
    const step = top.getFloat32(i * 8 + 4, true)
    const which = new Uint16Array(buf, at, n)
    const far = new Int16Array(buf, at + n * 2, n * 3)
    at += n * 8
    const out = new Float32Array(vertices * 3)
    for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) out[which[v] * 3 + k] = far[v * 3 + k] * step
    return out
  }
  return { m: next(0), f: next(1) }
}

let loading: Promise<BodyData> | null = null
export function loadBody(base = ''): Promise<BodyData> {
  const get = (file: string) => fetch(`${base}data/${file}`)
  loading ??= Promise.all([get('body.json').then((r) => r.json()), get('body.bin').then((r) => r.arrayBuffer()), get('fat.bin').then((r) => r.arrayBuffer()), calm])
    .then(([meta, buf, fat]) => ({ ...parseBody(meta as Meta, buf), fat: parseFat(fat, (meta as Meta).vertices) }))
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
const grow = (l: number): Scale => ({ radial: 0.62 + 1.3 * Math.pow(l, 0.85), axial: 0.86 + 0.3 * l })

export function regionScales(work: Map<string, number>, amount = 1): Record<string, Scale> {
  const lv = regionLevels(work)
  if (amount !== 1) for (const k in lv) lv[k] *= amount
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

export const kindOf = (region: string) => region.split('.')[0]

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

// ------------------------------------------------------------------ how each muscle is doing now (body-state.ts)
/** The avatar's usual build: an evenly trained body at this regionScales `amount`, as in its previews. */
export const NORMAL_BUILD = 0.3

/** How the muscles look now: pumped 0–1 while they recover (red and swollen), idle 0–1 after long without training. */
export interface MuscleLooks {
  pump: Map<string, number>
  /** only the muscles it shows on (a missing one doesn't count toward its body part) */
  idle: Map<string, number>
  /** the idle ones get fat (body-fat.ts) instead of thin */
  fat?: boolean
}
/** A short key that changes when the looks do. */
export const looksKey = (l?: MuscleLooks) =>
  l ? [...l.pump, ...[...l.idle].map(([m, v]) => [`${l.fat ? '+' : '-'}${m}`, v] as const)].map(([m, v]) => `${m}:${v.toFixed(2)}`).join() : ''

/** How much thicker a fully pumped part gets, and how much thinner a fully idle one. */
const PUMP = 0.42
const THIN = 0.45

/** 0–1 for each kind of region: how idle the muscles that feed it are, all together. */
export function idleParts(idle: Map<string, number>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [kind, feeds] of Object.entries(FEEDS)) {
    const own = Object.entries(feeds).filter(([m, f]) => idle.has(m) && f >= 0.5)
    const n = own.reduce((a, [, f]) => a + f, 0)
    out[kind] = n && own.reduce((a, [m, f]) => a + idle.get(m)! * f, 0) / n
  }
  return out
}

/**
 * The body as its muscles are now: the usual build, swollen where muscles recover and thin (on purpose, too thin)
 * where they went untrained for long. Only the thickness changes: limbs keep their length.
 */
export function stateScales(looks: MuscleLooks): Record<string, Scale> {
  const out = regionScales(evenWork(), NORMAL_BUILD)
  const idle = idleParts(looks.idle)
  for (const [kind, feeds] of Object.entries(FEEDS)) {
    const pump = Math.max(...Object.entries(feeds).map(([m, f]) => (looks.pump.get(m) ?? 0) * f))
    const thin = looks.fat ? 0 : idle[kind] * (1 - pump)
    out[kind] = { radial: out[kind].radial * (1 + PUMP * pump) * (1 - THIN * thin), axial: out[kind].axial }
  }
  return out
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** The muscles painted on the body, in this order in muscleMasks. */
export const MASK_MUSCLES: readonly string[] = MUSCLE_ORDER

/**
 * Where each muscle is on a body part, from a point's place on it: `t` along the part (0 at its top joint, 1 at the
 * next one), `f` facing front (1) or back (−1), `o` facing outward (1, away from the body) or inward (−1), `u` facing
 * up, and `x` its distance from the body's midline in part radii (torso). Weights of one point add up to 1 or less.
 */
function musclesAt(kind: string, t: number, f: number, o: number, u: number, x: number, put: (m: string, w: number) => void) {
  const delts = (w: number) => {
    const front = smooth(0.25, 0.75, f)
    const rear = smooth(-0.25, -0.75, f)
    put('front delts', w * front)
    put('rear delts', w * rear)
    put('side delts', w * Math.max(0, 1 - front - rear))
  }
  switch (kind) {
    case 'chest': {
      const front = smooth(-0.2, 0.35, f)
      const back = smooth(-0.05, -0.45, f)
      const side = Math.max(0, 1 - front - back)
      const high = smooth(0.28, 0.42, t)
      put('chest', front * high * (1 - smooth(0.86, 0.97, t)))
      put('abdominals', front * (1 - high))
      const top = smooth(0.66, 0.84, t)
      put('traps', (back + side * 0.6) * top)
      const centre = (1 - smooth(0.3, 0.55, x)) * smooth(0.3, 0.5, t)
      put('middle back', back * (1 - top) * centre)
      put('lats', (back * (1 - centre) + side) * (1 - top))
      break
    }
    case 'abs': {
      const front = smooth(-0.2, 0.35, f)
      const back = smooth(-0.05, -0.45, f)
      const centre = 1 - smooth(0.3, 0.55, x)
      put('abdominals', front * centre)
      put('obliques', Math.max(0, 1 - back - front * centre))
      put('lower back', back)
      break
    }
    case 'pelvis': {
      const front = smooth(-0.1, 0.4, f)
      const back = smooth(0.1, -0.35, f)
      const side = Math.max(0, 1 - front - back)
      const groin = 1 - smooth(-1.4, -0.6, t)
      put('glutes', back + side * 0.4)
      put('abductors', side * 0.6)
      put('hip flexors', front * (1 - groin))
      put('adductors', front * groin)
      break
    }
    case 'neck': {
      const back = smooth(0.1, -0.4, f)
      put('traps', back)
      put('neck', 1 - back)
      break
    }
    case 'shoulder': {
      // from the base of the neck (traps, the top of the chest) out to the shoulder cap (delts)
      const cap = smooth(0.45, 0.75, t)
      const top = smooth(-0.2, 0.35, u - 0.6 * f)
      put('traps', (1 - cap) * top)
      put('chest', (1 - cap) * (1 - top))
      delts(cap)
      break
    }
    case 'upperarm': {
      const delt = 1 - smooth(0.2, 0.4, t)
      delts(delt)
      const bi = smooth(-0.3, 0.3, f)
      put('biceps', (1 - delt) * bi)
      put('triceps', (1 - delt) * (1 - bi))
      break
    }
    case 'forearm':
      put('forearms', 1 - smooth(0.85, 1.05, t))
      break
    case 'thigh': {
      const front = smooth(-0.25, 0.25, f)
      const butt = (1 - front) * (1 - smooth(0.1, 0.26, t))
      const inner = smooth(-0.35, -0.75, o) * (1 - smooth(0.55, 0.85, t)) * (1 - butt)
      const outer = smooth(0.45, 0.85, o) * (1 - smooth(0.1, 0.3, t)) * (1 - butt) * 0.8
      const rest = Math.max(0, 1 - butt - inner - outer)
      put('glutes', butt)
      put('adductors', inner)
      put('abductors', outer)
      put('quadriceps', rest * front * (1 - smooth(0.9, 1.05, t)))
      put('hamstrings', rest * (1 - front) * (1 - smooth(0.85, 1.0, t)))
      break
    }
    case 'calf': {
      const front = smooth(-0.05, 0.4, f)
      put('shins', front * (1 - smooth(0.8, 0.95, t)))
      put('calves', (1 - front) * (1 - smooth(0.75, 0.92, t)))
      break
    }
  }
}

const maskCache = new WeakMap<Region[], Partial<Record<Sex, Float32Array>>>()

/**
 * Per vertex of the body (not its hair): how much of it is each of MASK_MUSCLES, from where it sits on its body
 * parts in the rest pose. Computed once per body and sex.
 */
export function muscleMasks(body: BodyData, sex: Sex): Float32Array {
  const cached = maskCache.get(body.regions)?.[sex]
  if (cached) return cached
  const M = MASK_MUSCLES.length
  const index = new Map(MASK_MUSCLES.map((m, i) => [m, i]))
  const core = body.core ?? body.vertices
  const out = new Float32Array(core * M)
  const pos = body.pos[sex]
  const frames = body.regions.map((r) => {
    const g = r[sex]
    const d = sub(g.tail, g.head)
    const len = Math.hypot(...d) || 1
    const a: Vec3 = [d[0] / len, d[1] / len, d[2] / len]
    // a world direction made perpendicular to the part's axis (null when it runs along it)
    const across = (w: Vec3): Vec3 | null => {
      const k = w[0] * a[0] + w[1] * a[1] + w[2] * a[2]
      const p: Vec3 = [w[0] - k * a[0], w[1] - k * a[1], w[2] - k * a[2]]
      const l = Math.hypot(...p)
      return l < 0.3 ? null : [p[0] / l, p[1] / l, p[2] / l]
    }
    const side = Math.abs(g.centroid[0]) > 0.02 ? Math.sign(g.centroid[0]) : 0
    return { kind: kindOf(r.name), g, a, len, front: across([0, 0, 1]), out: side ? across([side, 0, 0]) : null, up: across([0, 1, 0]) }
  })
  let at = 0
  let share = 0
  const put = (m: string, w: number) => {
    if (w > 0) out[at + index.get(m)!] += w * share
  }
  for (let v = 0; v < core; v++) {
    const px = pos[v * 3]
    const py = pos[v * 3 + 1]
    const pz = pos[v * 3 + 2]
    at = v * M
    for (let k = 0; k < 4; k++) {
      // each part's muscles weighed by how much the vertex belongs to it
      share = body.regionW[v * 4 + k] / 255
      if (!share) continue
      const fr = frames[body.regionIdx[v * 4 + k]]
      const { g, a } = fr
      const t = ((px - g.head[0]) * a[0] + (py - g.head[1]) * a[1] + (pz - g.head[2]) * a[2]) / fr.len
      // the point seen from the part's axis
      let dx = px - g.centroid[0]
      let dy = py - g.centroid[1]
      let dz = pz - g.centroid[2]
      const along = dx * a[0] + dy * a[1] + dz * a[2]
      dx -= along * a[0]
      dy -= along * a[1]
      dz -= along * a[2]
      const r = Math.hypot(dx, dy, dz) || 1
      const dir = (d: Vec3 | null) => (d ? (dx * d[0] + dy * d[1] + dz * d[2]) / r : 0)
      const o = fr.out ? dir(fr.out) : Math.abs(dx) / r
      musclesAt(fr.kind, t, dir(fr.front), o, dir(fr.up), Math.abs(px - g.centroid[0]) / g.radius, put)
    }
  }
  const entry = maskCache.get(body.regions) ?? {}
  entry[sex] = out
  maskCache.set(body.regions, entry)
  return out
}

/** 0–1 per vertex: how red it shows, from how pumped its muscles are (hair stays 0). */
export function pumpLevels(body: BodyData, sex: Sex, pump: Map<string, number>): Float32Array {
  const masks = muscleMasks(body, sex)
  const M = MASK_MUSCLES.length
  const p = MASK_MUSCLES.map((m) => pump.get(m) ?? 0)
  const out = new Float32Array(body.vertices)
  const core = body.core ?? body.vertices
  for (let v = 0; v < core; v++) {
    let g = 0
    for (let i = 0; i < M; i++) g += masks[v * M + i] * p[i]
    out[v] = Math.min(1, g)
  }
  return out
}

// ------------------------------------------------------------------ deformation
export type Affine = { a: number[]; t: Vec3 } // 3×3 row-major + translation

export const apply = (m: Affine, x: number, y: number, z: number): Vec3 => [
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
 * broad shoulders), and big arms and thighs move outward so they don't sink into the body. The scales go by kind of
 * region, or by the name of one (`upperarm.R`).
 */
export function regionTransforms(body: BodyData, sex: Sex, scales: Record<string, Scale>): Affine[] {
  const byName = new Map<string, number>()
  body.regions.forEach((r, i) => byName.set(r.name, i))
  const out: Affine[] = []
  for (const r of body.regions) {
    const g = r[sex]
    const s = scales[r.name] ?? scales[kindOf(r.name)] ?? { radial: 1, axial: 1 }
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

/** Every vertex moved by its body parts, each as much as it weighs on it. */
export function blend(body: BodyData, sex: Sex, parts: Affine[], out = new Float32Array(body.vertices * 3)): Float32Array {
  const src = body.pos[sex]
  const ri = body.regionIdx
  const rw = body.regionW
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
      const m = parts[ri[v * 4 + k]]
      const a = m.a
      ox += w * (a[0] * x + a[1] * y + a[2] * z + m.t[0])
      oy += w * (a[3] * x + a[4] * y + a[5] * z + m.t[1])
      oz += w * (a[6] * x + a[7] * y + a[8] * z + m.t[2])
    }
    out[v * 3] = ox / 255
    out[v * 3 + 1] = oy / 255
    out[v * 3 + 2] = oz / 255
  }
  return out
}

/** Deformed vertex positions, each moved by its `shift` too (body-fat.ts), standing on y = 0 and centred on x = z = 0. */
export function deform(body: BodyData, sex: Sex, scales: Record<string, Scale>, out = new Float32Array(body.vertices * 3), shift?: Float32Array | null): Float32Array {
  blend(body, sex, regionTransforms(body, sex, scales), out)
  if (shift) for (let i = 0; i < out.length; i++) out[i] += shift[i]
  const { min, max } = bounds(out.subarray(0, (body.core ?? body.vertices) * 3))
  const cx = (min[0] + max[0]) / 2
  const cz = (min[2] + max[2]) / 2
  for (let v = 0; v < body.vertices; v++) {
    out[v * 3] -= cx
    out[v * 3 + 1] -= min[1]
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
