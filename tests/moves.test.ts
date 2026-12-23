import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseBody } from '../src/lib/body3d'
import type { Mesh } from '../src/lib/body-gl'
import { GEAR_KINDS } from '../src/lib/gear'
import { library } from '../src/lib/exercises'
import { moveOf } from '../src/lib/moves'
import { pairOf } from '../src/lib/pairs'
import { lowest, midway, place, type Placed, rigOf, rotate, type V3 } from '../src/lib/pose'
import { frameUp, type Move, reelOf, STEPS } from '../src/lib/reel'
import { tempoOf } from '../src/lib/tempo'
import type { Exercise } from '../src/lib/types'

const file = (name: string) => readFileSync(new URL(`../public/data/${name}`, import.meta.url))
const bin = file('body.bin')
const body = parseBody(JSON.parse(file('body.json').toString()), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength))
const moves = JSON.parse(file('poses.json').toString()) as Record<string, Move>
const exercises = (JSON.parse(file('exercises.json').toString()) as { ex: Exercise[] }).ex

/** The poses of a move one after the other, with the first one again at the end of a loop. */
function keysOf(rig: ReturnType<typeof rigOf>, move: Move): Placed[] {
  const keys: Placed[] = []
  for (const p of move.p) keys.push(place(rig, p, keys[keys.length - 1] ?? null))
  return move.loop ? [...keys, keys[0]] : keys
}
const far = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

describe('the moves of the exercises without a photo', () => {
  it('are there for each of them, and for no other', () => {
    expect(Object.keys(moves).sort()).toEqual(exercises.filter((e) => !e.img).map((e) => e.id).sort())
    for (const [id, m] of Object.entries(moves)) {
      expect(m.p.length, id).toBeGreaterThan(1)
      if (Array.isArray(m.t)) expect(m.t.length, id).toBe(m.p.length - (m.loop ? 0 : 1))
      if (m.still !== undefined) expect(m.still, id).toBeLessThanOrEqual(m.p.length)
      for (const [kind] of m.g ?? []) expect(GEAR_KINDS, id).toContain(kind)
    }
  })

  it('hold what their data says: that equipment, and one weight or two', () => {
    const weights = ['barbell', 'dumbbell', 'kettlebell', 'plate', 'cable']
    for (const ex of exercises) {
      const held = (moves[ex.id]?.g ?? []).filter(([kind]) => weights.includes(kind as string))
      // a "generic" one lists nothing: it's done with anything
      if (ex.eq.length) for (const [kind] of held) expect(ex.eq, ex.id).toContain(kind)
      if (moves[ex.id] && ex.eq.some((q) => weights.includes(q))) expect(moves[ex.id].g?.length, ex.id).toBeGreaterThan(0)
      // with a barbell or a plate among the options, what's logged is all the weight
      if (!held.length || ex.eq.some((q) => q !== 'dumbbell' && q !== 'kettlebell')) continue
      const two = held.length > 1 || held.some(([kind, which]) => which === (kind === 'dumbbell' ? 'both' : 'two'))
      expect(!!pairOf(ex), ex.id).toBe(two)
    }
  })

  it('also show how yours are done, when what they are based on has no photo', () => {
    library.value = exercises
    const yours = (st: string, img?: string): Exercise => ({ ...exercises[0], id: 'c:1', custom: true, sx: 0, st, img })
    expect(moveOf(exercises.find((e) => e.id === 'BURPEE')!)).toBe('BURPEE')
    expect(moveOf(yours('Burpee'))).toBe('BURPEE')
    expect(moveOf(yours('Burpee', 'Some_Photo'))).toBeUndefined()
    expect(moveOf(exercises.find((e) => e.img)!)).toBeUndefined()
    expect(moveOf({ ...exercises[0], id: '?', img: undefined })).toBeUndefined()
  })
})

describe.each(['m', 'f'] as const)('the body (%s) in every pose', (sex) => {
  const rig = rigOf(body, sex)
  const placed = new Map<string, Placed[]>()
  const all = () => {
    if (!placed.size) for (const [id, m] of Object.entries(moves)) placed.set(id, keysOf(rig, m))
    return placed
  }

  it('touches what it should, and stays over the floor', { timeout: 60_000 }, () => {
    const wrong: string[] = []
    for (const [id, keys] of all())
      keys.forEach((k, i) => {
        // hands, feet, knees… where the pose puts them (a few long reaches stay 2 cm away)
        if (!(k.off < 0.025)) wrong.push(`${id} ${i}: off by ${k.off}`)
        for (const p of [...k.j, ...k.q]) if (!p.every(Number.isFinite)) wrong.push(`${id} ${i}: not a number`)
        // the parts it lies on are pressed flat
        body.regions.forEach((r, part) => {
          const y = lowest(rig, k, part)
          if (!(y > (/^(hand|foot)/.test(r.name) ? -0.06 : -0.085))) wrong.push(`${id} ${i}: ${r.name} at ${y}`)
        })
      })
    expect(wrong).toEqual([])
  })

  it('starts and ends each step exactly on its poses, and keeps its feet where they are', { timeout: 60_000 }, () => {
    const wrong: string[] = []
    const { part } = rig
    for (const [id, keys] of all())
      for (let k = 0; k + 1 < keys.length; k++) {
        const { lift } = moves[id]
        const [a, b] = [keys[k], keys[k + 1]]
        for (const [key, u] of [
          [a, 0],
          [b, 1],
        ] as const) {
          const at = midway(rig, a, b, u, lift)
          const d = Math.max(...at.j.map((p, i) => far(p, key.j[i])))
          if (!(d < 0.07)) wrong.push(`${id} ${k} at ${u}: ${d}`)
        }
        // a foot that is on the floor, in the same place, in both poses stays there on the way
        const half = midway(rig, a, b, 0.5, lift)
        for (const side of ['L', 'R']) {
          const foot = part.get(`foot.${side}`)!
          const toes = (p: Placed) => {
            const v = rotate(p.q[foot], [0, 0, 0.1])
            return p.j[foot].map((c, i) => c + v[i]) as V3
          }
          const flat = (p: Placed) => p.j[foot][1] < 0.1 && Math.abs(lowest(rig, p, foot)) < 0.01
          if (flat(a) && flat(b) && far(a.j[foot], b.j[foot]) < 0.005 && far(toes(a), toes(b)) < 0.005 && far(half.j[foot], a.j[foot]) > 0.012)
            wrong.push(`${id} ${k}: foot.${side} slides ${far(half.j[foot], a.j[foot])}`)
        }
      }
    expect(wrong).toEqual([])
  })
})

describe('drawing a move', () => {
  const nv = body.vertices
  const mesh = {
    body,
    look: { sex: 'm', outfitColor: '#3a1fb0' },
    color: new Float32Array(nv * 3),
    wear: new Float32Array(nv * 4),
    hair: new Float32Array(nv * 4),
    join: 0,
  } as unknown as Mesh

  it('ends a loop where it began, with everything that goes from hand to hand', { timeout: 60_000 }, () => {
    const wrong: string[] = []
    for (const [id, move] of Object.entries(moves)) {
      if (!move.loop) continue
      const reel = reelOf(mesh, move)
      const [first, last] = [reel.frame(0).pos, reel.frame(reel.end).pos]
      let most = 0
      for (let i = 0; i < first.length; i++) most = Math.max(most, Math.abs(first[i] - last[i]))
      if (!(most < 0.01)) wrong.push(`${id}: ${most.toFixed(3)}`)
    }
    expect(wrong).toEqual([])
  })

  it('has all of it in the picture from any side', () => {
    const reel = reelOf(mesh, moves.BURPEE_OVER_THE_BAR)
    expect(reel.vertices).toBeGreaterThan(nv)
    expect(reel.vertices).toBeLessThan(65536)
    expect(Math.max(...reel.tris)).toBe(reel.vertices - 1)
    const poses = Array.from({ length: reel.last * 3 + 1 }, (_, i) => i / 3)
    const view = frameUp(reel, poses, 4 / 3)
    for (const angle of [0, 1, 2.5, 4]) {
      const v = view(angle)
      const z = [Math.sin(angle) * Math.cos(v.up), Math.sin(v.up), Math.cos(angle) * Math.cos(v.up)]
      const x = [Math.cos(angle), 0, -Math.sin(angle)]
      const y = [z[1] * x[2], z[2] * x[0] - z[0] * x[2], -z[1] * x[0]]
      const dot = (p: number[], q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]
      let most = 0
      for (const p of poses) {
        const { pos } = reel.frame(Math.round(p * STEPS))
        for (let i = 0; i < pos.length; i += 3 * 7) {
          const d = [0, 1, 2].map((k) => pos[i + k] - v.target[k])
          const depth = (v.dist - dot(d, z)) * Math.tan((13 * Math.PI) / 180)
          most = Math.max(most, Math.abs(dot(d, x)) / depth / (4 / 3), Math.abs(dot(d, y)) / depth)
        }
      }
      // near the edges, not over them
      expect(most).toBeLessThan(1)
      expect(most).toBeGreaterThan(0.85)
    }
  })

  it('frames only the part that matters when the move says so', () => {
    const near = frameUp(reelOf(mesh, moves.NECK_TILTS), [0], 4 / 3)(0)
    const whole = frameUp(reelOf(mesh, { ...moves.NECK_TILTS, crop: undefined }), [0], 4 / 3)(0)
    expect(near.dist).toBeLessThan(whole.dist * 0.7)
    expect(near.target[1]).toBeGreaterThan(whole.target[1])
  })
})

describe('the pace of a move', () => {
  /** poses of a single joint along a line */
  const line = (...x: number[]) => x.map((v) => ({ j: [[v, 0, 0]] as V3[] }))
  const speed = (at: (s: number) => number, s: number) => (at(s + 1e-4) - at(s - 1e-4)) / 2e-4

  it('goes there and back, and stops a moment at each end', () => {
    const { at, length } = tempoOf({ t: 1 }, line(0, 1))
    expect(length).toBeCloseTo(2.6)
    expect(at(0)).toBe(0)
    expect(at(0.2)).toBe(0)
    expect(at(0.8)).toBeCloseTo(0.5)
    expect(at(1.4)).toBe(1)
    expect(at(2.1)).toBeCloseTo(0.5)
    expect(at(length + 0.8)).toBeCloseTo(0.5)
    expect(speed(at, 0.301)).toBeLessThan(0.05)
  })

  it('goes through a pose without stopping, unless it turns back there', () => {
    const on = tempoOf({ t: 1 }, line(0, 1, 2))
    expect(on.at(1.3)).toBeCloseTo(1)
    expect(speed(on.at, 1.3)).toBeCloseTo(1, 1)
    const turn = tempoOf({ t: 1 }, line(0, 1, 0.2))
    expect(speed(turn.at, 1.3)).toBeCloseTo(0, 2)
    // the second step is twice as long and takes the same time: the joints keep their speed through the pose
    const uneven = tempoOf({ t: 1 }, line(0, 1, 3))
    expect(speed(uneven.at, 1.2999)).toBeCloseTo(2 * speed(uneven.at, 1.3002), 1)
  })

  it('never goes backwards on the way, whatever the times are', () => {
    const { at } = tempoOf({ t: [0.3, 1.2, 0.4] }, line(0, 1, 1.4, 3))
    for (let s = 0.1, was = 0; s < 1.9; s += 0.01) {
      expect(at(s)).toBeGreaterThanOrEqual(was - 1e-9)
      was = at(s)
    }
  })

  it('goes around without a stop, and holds what is held', () => {
    // four corners of a square: it turns 90° at each, so it stops there
    const ring = [0, 1, 2, 3, 4].map((i) => ({ j: [[Math.cos((i * Math.PI) / 2), Math.sin((i * Math.PI) / 2), 0]] as V3[] }))
    expect(tempoOf({ loop: 1, t: 1 }, ring).length).toBeCloseTo(4.3)
    // eight points of a circle: it slows down at them, but goes on
    const round = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ j: [[Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4), 0]] as V3[] }))
    const { at, length } = tempoOf({ loop: 1, t: 1 }, round)
    expect(length).toBeLessThan(8.1)
    expect(speed(at, length - 1)).toBeGreaterThan(0.6)
    const hold = tempoOf({ hold: 1 }, line(0, 1))
    expect([1.4, 2.5, 3.8].map((s) => hold.at(s))).toEqual([1, 1, 1])
    expect(hold.at(hold.length - 0.1)).toBe(0)
  })
})
