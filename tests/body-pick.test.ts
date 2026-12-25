import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Camera, hitMesh, hitPoint, muscleLevels, pickMuscle, project, rayAt } from '../src/lib/body-pick'
import { bounds, deform, parseBody, regionScales, type Sex, stateScales, type Vec3 } from '../src/lib/body3d'

const meta = JSON.parse(readFileSync(new URL('../public/data/body.json', import.meta.url), 'utf8'))
const bin = readFileSync(new URL('../public/data/body.bin', import.meta.url))
const body = parseBody(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength))

const rested = stateScales({ pump: new Map(), idle: new Map() })
/** Looking at the body from `angle` (0 = its front), as the app does. */
function camera(pos: Float32Array, angle: number): Camera {
  const height = bounds(pos).max[1]
  const dist = (height * 0.62) / Math.tan(0.244)
  const target: Vec3 = [0, height / 2, 0]
  return { eye: [Math.sin(angle) * dist, target[1] + dist * 0.12, Math.cos(angle) * dist], target, fov: 0.488, aspect: 0.8 }
}
/** The muscle a finger finds on a point of the body: its height (0 floor – 1 top of the head) and how far to the side (m). */
function touch(sex: Sex, angle: number, height: number, side: number) {
  const pos = deform(body, sex, rested)
  const cam = camera(pos, angle)
  const [x, y] = project(cam, [Math.cos(angle) * side, bounds(pos).max[1] * height, -Math.sin(angle) * side])
  return pickMuscle(body, sex, pos, cam, x * 320, y * 400, 320, 400)?.muscle ?? null
}

describe('what a finger touches on the 3D body', () => {
  it('sends its ray where the point is drawn', () => {
    const cam: Camera = { eye: [1, 2, 5], target: [0, 1, 0], fov: 0.5, aspect: 0.7 }
    for (const p of [
      [0, 1, 0],
      [0.3, 1.4, 0.2],
      [-0.4, 0.2, -0.5],
    ] as Vec3[]) {
      const [x, y] = project(cam, p)
      const d = rayAt(cam, x, y)
      const to = [p[0] - cam.eye[0], p[1] - cam.eye[1], p[2] - cam.eye[2]]
      const l = Math.hypot(...to)
      expect(d.map((v) => +v.toFixed(5))).toEqual(to.map((v) => +(v / l).toFixed(5)))
    }
    expect(project(cam, [0, 1, 0]).map((v) => +v.toFixed(6))).toEqual([0.5, 0.5])
  })

  it('finds the nearest of two triangles, and its point after the shape changes', () => {
    const pos = new Float32Array([-1, -1, 0, 1, -1, 0, 0, 1, 0, -1, -1, -2, 1, -1, -2, 0, 1, -2])
    const tris = new Uint16Array([3, 4, 5, 0, 1, 2])
    const hit = hitMesh(pos, tris, [0, 0, 5], [0, 0, -1])!
    expect(hit.tri).toBe(3)
    expect(hit.t).toBeCloseTo(5)
    expect(hitPoint(pos, tris, hit)[2]).toBeCloseTo(0)
    for (let i = 0; i < 3; i++) pos[i * 3 + 2] = 1
    expect(hitPoint(pos, tris, hit)[2]).toBeCloseTo(1)
    expect(hitMesh(pos, tris, [3, 0, 5], [0, 0, -1])).toBeNull()
  })

  it('names the muscles of a man and a woman, front and back', () => {
    for (const sex of ['m', 'f'] as const) {
      expect(touch(sex, 0, 0.745, 0.06)).toBe('chest')
      expect(touch(sex, 0, 0.62, 0)).toBe('abdominals')
      expect(touch(sex, 0, 0.4, 0.1)).toBe('quadriceps')
      expect(touch(sex, Math.PI, 0.5, 0.07)).toBe('glutes')
      expect(touch(sex, Math.PI, 0.38, 0.1)).toBe('hamstrings')
      expect(touch(sex, Math.PI, 0.22, 0.12)).toBe('calves')
      expect(touch(sex, Math.PI, 0.72, 0.1)).toBe('lats')
    }
  })

  it('is nothing on the head or next to the body', () => {
    expect(touch('m', 0, 0.95, 0)).toBeNull()
    expect(touch('m', 0, 0.9, 0.5)).toBeNull()
  })

  it('works on a body grown by a workout too', () => {
    const pos = deform(body, 'm', regionScales(new Map([['chest', 6], ['triceps', 3]])))
    const cam = camera(pos, 0)
    const got = pickMuscle(body, 'm', pos, cam, 160, 400 * project(cam, [0, bounds(pos).max[1] * 0.75, 0])[1], 320, 400)
    expect(got?.muscle).toBe('chest')
  })

  it('lights up only that muscle', () => {
    const lit = muscleLevels(body, 'm', 'biceps')
    const pos = body.pos.m
    let front = 0
    for (let v = 0; v < body.vertices; v++) if (lit[v] > 0.8) front++
    expect(front).toBeGreaterThan(50)
    // nothing below the waist, and both arms
    const xs = [...lit.keys()].filter((v) => lit[v] > 0.5).map((v) => pos[v * 3])
    expect(Math.min(...xs)).toBeLessThan(-0.15)
    expect(Math.max(...xs)).toBeGreaterThan(0.15)
  })
})
