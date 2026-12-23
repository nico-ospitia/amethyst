import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACTS, planOf, script, viewOf } from '../src/lib/acts'
import { defaultAvatar } from '../src/lib/avatar'
import { parseBody } from '../src/lib/body3d'
import type { Mesh } from '../src/lib/body-gl'
import { REACTION_KINDS } from '../src/lib/friend-data'
import { featuresOf, jawOf, openMouth } from '../src/lib/mimic'
import { place, rigOf, skin } from '../src/lib/pose'
import { FOV, reelOf, STEPS } from '../src/lib/reel'

const file = (name: string) => readFileSync(new URL(`../public/data/${name}`, import.meta.url))
const bin = file('body.bin')
const body = parseBody(JSON.parse(file('body.json').toString()), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength))
const nv = body.vertices
/** a vertex of the upper lip */
const LIP = 520

describe('the reactions as an avatar acts them out', () => {
  it('are all there, short, and each picture is drawn once', () => {
    expect(Object.keys(ACTS).sort()).toEqual([...REACTION_KINDS].sort())
    for (const kind of REACTION_KINDS) {
      const act = ACTS[kind]
      const { whens, steps, still } = planOf(act)
      expect(new Set(whens).size, kind).toBe(whens.length)
      // up to 5 × 5 pictures on a sheet
      expect(whens.length, kind).toBeLessThanOrEqual(25)
      for (const w of whens) {
        expect(w * STEPS, kind).toBeCloseTo(Math.round(w * STEPS), 6)
        expect(w, kind).toBeLessThanOrEqual(act.move.p.length - 1)
      }
      expect(still, kind).toBeGreaterThanOrEqual(0)
      const time = steps.reduce((n, s) => n + s.ms, 0)
      expect(time, kind).toBeCloseTo(script(act).reduce((n, s) => n + s.ms, 0), 6)
      expect(time, kind).toBeGreaterThan(1000)
      expect(time, kind).toBeLessThan(4000)
    }
  })

  it.each(['m', 'f'] as const)('have the body (%s) and its things in the picture, all of them numbers', { timeout: 60_000 }, (sex) => {
    const mesh = { body, look: { sex, outfitColor: '#3a1fb0' }, color: new Float32Array(nv * 3), wear: new Float32Array(nv * 4), hair: new Float32Array(nv * 4), join: 0 } as unknown as Mesh
    const wrong: string[] = []
    for (const kind of REACTION_KINDS) {
      const act = ACTS[kind]
      const reel = reelOf(mesh, act.move, act.extra({ sex, ...defaultAvatar(sex) }))
      if (!(reel.vertices > nv && reel.vertices < 65536)) wrong.push(`${kind}: ${reel.vertices} vertices`)
      reel.keys.forEach((k, i) => k.off < 0.05 || wrong.push(`${kind} ${i}: off by ${k.off}`))
      const { whens } = planOf(act)
      for (const w of [whens[0], act.still, act.move.p.length - 1]) {
        const { pos } = reel.frame(Math.round(w * STEPS))
        if (!pos.every(Number.isFinite)) wrong.push(`${kind} ${w}: not a number`)
        const v = viewOf(act, reel.rig.scale, w, FOV)
        if (![v.angle, v.up, v.dist, ...v.target].every(Number.isFinite)) wrong.push(`${kind} ${w}: no camera`)
        // the face is in the picture
        const lip = [0, 1, 2].map((c) => pos[LIP * 3 + c] - v.target[c])
        const right = lip[0] * Math.cos(v.angle) - lip[2] * Math.sin(v.angle)
        const up = lip[1] * Math.cos(v.up) - (lip[0] * Math.sin(v.angle) + lip[2] * Math.cos(v.angle)) * Math.sin(v.up)
        const half = v.dist * Math.tan(FOV / 2)
        if (!(Math.abs(right) < half * 0.95 && Math.abs(up) < half * 0.95)) wrong.push(`${kind} ${w}: no face (${(right / half).toFixed(2)}, ${(up / half).toFixed(2)})`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('open a mouth: the lower lip and the chin go down, the rest of the face stays', () => {
    const rig = rigOf(body, 'm')
    const at = place(rig, {})
    const [shut, open] = [new Float32Array(nv * 3), new Float32Array(nv * 3)]
    skin(rig, at, 0, shut)
    skin(rig, at, 0, open)
    openMouth(rig, featuresOf(rig), at, open, 1)
    const { moves, inside } = jawOf(body)
    expect(moves.length).toBeGreaterThan(300)
    expect(inside.length).toBeGreaterThan(100)
    const by = (v: number) => shut[v * 3 + 1] - open[v * 3 + 1]
    const most = Math.max(...moves.map(([v]) => by(v)))
    expect(most).toBeGreaterThan(0.02)
    expect(most).toBeLessThan(0.08)
    const moved = new Set(moves.map(([v]) => v))
    for (let v = 0; v < nv; v++) if (!moved.has(v)) expect(by(v)).toBe(0)
  })
})
