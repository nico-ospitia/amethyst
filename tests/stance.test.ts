import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type MuscleLooks, parseBody, parseFat, vertexNormals } from '../src/lib/body3d'
import type { Mesh } from '../src/lib/body-gl'
import { MUSCLE_ORDER } from '../src/lib/muscles'
import { type Stance, stanceOf } from '../src/lib/stance'

const file = (name: string) => {
  const b = readFileSync(new URL(`../public/data/${name}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
const meta = JSON.parse(readFileSync(new URL('../public/data/body.json', import.meta.url)).toString())
const body = { ...parseBody(meta, file('body.bin')), fat: parseFat(file('fat.bin'), meta.vertices) }

const all = (k: number) => new Map(MUSCLE_ORDER.map((m) => [m as string, k]))
const BUILDS: [string, MuscleLooks][] = [
  ['as usual', { pump: new Map(), idle: all(0) }],
  ['swollen all over', { pump: all(1), idle: all(0) }],
  ['thin', { pump: new Map(), idle: all(1) }],
  ['fat', { pump: new Map(), idle: all(1), fat: true }],
]

/** The body at that point of a breath and of its way from one leg to the other. */
const at = ({ pos, go }: Stance, breath: number, sway: number) => pos.map((p, i) => p + breath * go.breath[i] + sway * go.sway[i] + sway * sway * go.turn[i])
/** The vertices of these parts of the body. */
const partOf = (kinds: RegExp) => {
  const own = body.regions.map((r) => kinds.test(r.name))
  return Array.from({ length: body.vertices }, (_, v) => v).filter((v) => own[body.regionIdx[v * 4]] && body.regionW[v * 4] > 200)
}

describe.each(['m', 'f'] as const)('the avatar on Home (%s)', (sex) => {
  describe.each(BUILDS)('%s', (_, looks) => {
    const stance = stanceOf({ body, look: { sex, hair: 'short' } } as Mesh, looks)

    it('stays on its feet while it breathes and changes legs', async () => {
      const s = await stance
      const soles = partOf(/^foot/).filter((v) => s.pos[v * 3 + 1] < 0.02)
      expect(soles.length).toBeGreaterThan(100)
      expect(Math.min(...soles.map((v) => s.pos[v * 3 + 1]))).toBeCloseTo(0, 2)
      for (const [breath, sway] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const now = at(s, breath, sway)
        for (const v of soles) expect(Math.hypot(...[0, 1, 2].map((k) => now[v * 3 + k] - s.pos[v * 3 + k]))).toBeLessThan(0.004)
      }
    })

    it('opens up with a breath, and leans to the leg its weight is on', async () => {
      const s = await stance
      const mean = (pos: Float32Array, list: number[], k: number) => list.reduce((sum, v) => sum + pos[v * 3 + k], 0) / list.length
      const [hand, head, hips] = [partOf(/^hand.L/), partOf(/^head/), partOf(/^pelvis/)]
      const [full, empty] = [at(s, 1, 0), at(s, -1, 0)]
      expect(mean(full, hand, 0) - mean(empty, hand, 0)).toBeGreaterThan(0.02)
      expect(mean(empty, head, 2) - mean(full, head, 2)).toBeGreaterThan(0.02)
      const [left, right] = [at(s, 0, 1), at(s, 0, -1)]
      expect(mean(left, hips, 0)).toBeGreaterThan(0.005)
      expect(mean(right, hips, 0)).toBeLessThan(-0.005)
      expect(mean(left, head, 0) - mean(right, head, 0)).toBeGreaterThan(0.05)
    })

    it('keeps its hands out of the hips and the thighs', async () => {
      const s = await stance
      const trunk = partOf(/^(abs|pelvis|thigh)/)
      const hands = partOf(/^hand/).filter((v) => !(v % 4))
      for (const sway of [0, 1, -1]) {
        const now = at(s, 0, sway)
        const out = vertexNormals(now, body.tris)
        for (const h of hands) {
          let near = Infinity
          let past = 0
          for (const v of trunk) {
            const d = [0, 1, 2].map((k) => now[h * 3 + k] - now[v * 3 + k])
            const far = d[0] ** 2 + d[1] ** 2 + d[2] ** 2
            if (far >= near) continue
            near = far
            past = d[0] * out[v * 3] + d[1] * out[v * 3 + 1] + d[2] * out[v * 3 + 2]
          }
          expect(past).toBeGreaterThan(0)
        }
      }
    })
  })
})
