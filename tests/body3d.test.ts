import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bounds, deform, parseBody, regionLevels, regionScales, regionTransforms, vertexNormals } from '../src/lib/body3d'

const meta = JSON.parse(readFileSync(new URL('../public/data/body.json', import.meta.url), 'utf8'))
const bin = readFileSync(new URL('../public/data/body.bin', import.meta.url))
const body = parseBody(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength))
const region = (name: string) => body.regions.findIndex((r) => r.name === name)

/** Vertices that mostly belong to a region. */
function coreOf(name: string): number[] {
  const r = region(name)
  const out: number[] = []
  for (let v = 0; v < body.vertices; v++) if (body.regionIdx[v * 4] === r && body.regionW[v * 4] > 200) out.push(v)
  return out
}
const extent = (pos: Float32Array, vs: number[], axis: number) => {
  let lo = Infinity
  let hi = -Infinity
  for (const v of vs) {
    lo = Math.min(lo, pos[v * 3 + axis])
    hi = Math.max(hi, pos[v * 3 + axis])
  }
  return hi - lo
}

describe('3D body data', () => {
  it('is a whole, weighted mesh for a man and a woman', () => {
    expect(body.vertices).toBeGreaterThan(10000)
    expect(body.pos.m.length).toBe(body.vertices * 3)
    expect(body.pos.f.length).toBe(body.vertices * 3)
    expect(Math.max(...body.tris)).toBeLessThan(body.vertices)
    for (let v = 0; v < body.vertices; v++) {
      expect(body.regionW[v * 4] + body.regionW[v * 4 + 1] + body.regionW[v * 4 + 2] + body.regionW[v * 4 + 3]).toBe(255)
      for (let k = 0; k < 4; k++) expect(body.regionIdx[v * 4 + k]).toBeLessThan(body.regions.length)
    }
    // parents come before their children
    body.regions.forEach((r, i) => r.parent && expect(region(r.parent)).toBeLessThan(i))
    const h = bounds(body.pos.m)
    expect(h.max[1] - h.min[1]).toBeGreaterThan(1.6)
    expect(h.max[1] - h.min[1]).toBeLessThan(1.95)
  })
})

describe('bulking up', () => {
  const bench = new Map([
    ['chest', 4],
    ['front delts', 2],
    ['triceps', 2],
  ])
  it('turns sets into sizes: trained parts grow, the rest shrinks, the head gets small', () => {
    const lv = regionLevels(bench)
    expect(lv.chest).toBe(1)
    expect(lv.thigh).toBe(0)
    const s = regionScales(bench)
    expect(s.chest.radial).toBeGreaterThan(1.8)
    expect(s.upperarm.radial).toBeGreaterThan(1.1)
    expect(s.thigh.radial).toBeLessThan(0.7)
    expect(s.head.radial).toBeLessThan(1)
    expect(regionScales(new Map()).chest.radial).toBeLessThan(0.7)
  })
  it('deforms the mesh: a huge chest, skinny legs, still standing on the floor', () => {
    const nothing = deform(body, 'm', regionScales(new Map()))
    const legDay = deform(body, 'm', regionScales(new Map([['quadriceps', 1]])))
    const benchBody = deform(body, 'm', regionScales(bench))
    const chest = coreOf('chest')
    const thigh = coreOf('thigh.L')
    expect(extent(benchBody, chest, 0)).toBeGreaterThan(extent(nothing, chest, 0) * 2)
    expect(extent(benchBody, thigh, 0)).toBeLessThan(extent(legDay, thigh, 0) * 0.5)
    expect(bounds(benchBody).min[1]).toBeCloseTo(0, 5)
    // limbs stay attached: the elbow of the arm and the forearm meet
    const ms = regionTransforms(body, 'm', regionScales(bench))
    const ua = body.regions[region('upperarm.L')].m
    const fa = body.regions[region('forearm.L')].m
    const apply = (m: (typeof ms)[0], p: number[]) => [0, 1, 2].map((i) => m.a[i * 3] * p[0] + m.a[i * 3 + 1] * p[1] + m.a[i * 3 + 2] * p[2] + m.t[i])
    const e1 = apply(ms[region('upperarm.L')], fa.head)
    const e2 = apply(ms[region('forearm.L')], fa.head)
    expect(Math.hypot(e1[0] - e2[0], e1[1] - e2[1], e1[2] - e2[2])).toBeLessThan(1e-6)
    expect(ua.radius).toBeGreaterThan(0.02)
  })
  it('normals have unit length', () => {
    const n = vertexNormals(body.pos.f, body.tris)
    for (let i = 0; i < 300; i += 3) expect(Math.hypot(n[i], n[i + 1], n[i + 2])).toBeCloseTo(1, 4)
  })
})
