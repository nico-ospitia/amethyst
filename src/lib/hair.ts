import type { Sex } from './body3d'

/*
 * The hairstyles of the 3D body, made by tools/build_hair.py for the MakeHuman man and woman.
 * One small file per style and body (data/hair/<style>-<m|f>.bin), loaded when it's first worn.
 */

/** 'none' = bald. The rest are files in data/hair/. */
export const HAIR_STYLES = ['none', 'buzz', 'crop', 'undercut', 'quiff', 'slick', 'pixie', 'curly', 'afro', 'mohawk', 'bob', 'wavy', 'long', 'braids', 'locs', 'ponytail', 'bun'] as const
export type HairStyle = (typeof HAIR_STYLES)[number]

/** material numbers, after the body's (0 skin, 3 eye, 4 iris) */
export const HAIR = 5
/** the hair tie of the ponytail and the bun, drawn in the outfit's colour */
export const TIE = 6
/** shaved: hair so short that the skin shows through */
export const STUBBLE = 7

export interface HairData {
  vertices: number
  /** rest positions (m), in the same space as the body's */
  pos: Float32Array
  tris: Uint16Array
  /** the two body regions each vertex follows… */
  regionA: Uint8Array
  regionB: Uint8Array
  /** …and how much it follows the first one (0–255; the second gets the rest) */
  weightA: Uint8Array
  /** 0–1: how much light reaches each vertex (dark deep in the hair, bright at the surface) */
  ao: Float32Array
  material: Uint8Array
  /** unit direction of the strands per vertex (x, y, z), for the sheen; null for curls */
  flow: Float32Array | null
}

export interface HairEntry {
  file: string
  vertices: number
  triangles: number
  origin: [number, number, number]
  scale: [number, number, number]
  offsets: Record<string, [number, number]>
}

interface HairIndex {
  v: number
  styles: Record<string, Partial<Record<Sex, HairEntry>>>
}

/** Unpacks the compact file: positions as 16-bit steps of `scale` from `origin`, strand directions as 2 signed bytes. */
export function parseHair(e: HairEntry, buf: ArrayBuffer): HairData {
  const at = (k: string) => e.offsets[k]
  const n = e.vertices
  const q = new Uint16Array(buf, at('pos')[0], n * 3)
  const pos = new Float32Array(n * 3)
  for (let i = 0; i < n * 3; i++) pos[i] = e.origin[i % 3] + q[i] * e.scale[i % 3]
  const bind = new Uint8Array(buf, at('bind')[0], n * 4)
  const regionA = new Uint8Array(n)
  const regionB = new Uint8Array(n)
  const weightA = new Uint8Array(n)
  const ao = new Float32Array(n)
  for (let v = 0; v < n; v++) {
    regionA[v] = bind[v * 4]
    regionB[v] = bind[v * 4 + 1]
    weightA[v] = bind[v * 4 + 2]
    ao[v] = bind[v * 4 + 3] / 255
  }
  let flow: Float32Array | null = null
  if (at('flow')) {
    const oct = new Int8Array(buf, at('flow')[0], n * 2)
    flow = new Float32Array(n * 3)
    for (let v = 0; v < n; v++) {
      // octahedral encoding: back half folded over the front
      let x = oct[v * 2] / 127
      let y = oct[v * 2 + 1] / 127
      const z = 1 - Math.abs(x) - Math.abs(y)
      if (z < 0) {
        const ox = x
        x = (1 - Math.abs(y)) * (ox >= 0 ? 1 : -1)
        y = (1 - Math.abs(ox)) * (y >= 0 ? 1 : -1)
      }
      const l = Math.hypot(x, y, z) || 1
      flow[v * 3] = x / l
      flow[v * 3 + 1] = y / l
      flow[v * 3 + 2] = z / l
    }
  }
  return {
    vertices: n,
    pos,
    tris: new Uint16Array(buf, at('tris')[0], e.triangles * 3),
    regionA,
    regionB,
    weightA,
    ao,
    material: new Uint8Array(buf, at('material')[0], n),
    flow,
  }
}

let index: Promise<HairIndex> | null = null
const files = new Map<string, Promise<HairData>>()

/** The hairstyle for this body, or null for 'none'. Cached; a failed download is tried again next time. */
export function loadHair(style: HairStyle, sex: Sex, base = ''): Promise<HairData | null> {
  if (style === 'none') return Promise.resolve(null)
  const key = `${style}-${sex}`
  let p = files.get(key)
  if (!p) {
    index ??= fetch(`${base}data/hair.json`)
      .then((r) => (r.ok ? (r.json() as Promise<HairIndex>) : Promise.reject(new Error(`hair index ${r.status}`))))
      .catch((e) => {
        index = null
        throw e
      })
    p = index
      .then(async (ix) => {
        const e = ix.styles[style]?.[sex]
        if (!e) throw new Error(`no hairstyle ${key}`)
        const r = await fetch(`${base}data/${e.file}`)
        if (!r.ok) throw new Error(`hair ${r.status}`)
        return parseHair(e, await r.arrayBuffer())
      })
      .catch((e) => {
        files.delete(key)
        throw e
      })
    files.set(key, p)
  }
  return p
}
