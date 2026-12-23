import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { defaultAvatar } from '../src/lib/avatar'
import { parseBody } from '../src/lib/body3d'
import type { Mesh } from '../src/lib/body-gl'
import type { V3 } from '../src/lib/pose'
import { frameUp, STEPS } from '../src/lib/reel'
import { spotsOf, TEAM, TEAM_POSES, teamAt, teamOf } from '../src/lib/team'

const file = (name: string) => readFileSync(new URL(`../public/data/${name}`, import.meta.url))
const bin = file('body.bin')
const body = parseBody(JSON.parse(file('body.json').toString()), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength))
const nv = body.vertices
const mesh = (sex: 'm' | 'f') =>
  ({ body, look: { sex, ...defaultAvatar(sex) }, color: new Float32Array(nv * 3), wear: new Float32Array(nv * 4), hair: new Float32Array(nv * 4), join: 0 }) as unknown as Mesh
const people = (n: number) => Array.from({ length: n }, (_, i) => mesh(i % 2 ? 'f' : 'm'))
const PUSH = new Map([['chest', 4], ['triceps', 3], ['shoulders', 3]])
const LEGS = new Map([['quadriceps', 4], ['glutes', 3], ['calves', 2]])

describe('everybody who trained together', () => {
  it('stand with whoever trained in the middle, and in two rows when they are many', () => {
    expect(spotsOf(1)).toEqual([{ row: 0, i: 0, L: undefined, R: undefined }])
    expect(spotsOf(3)[0]).toEqual({ row: 0, i: 1, L: 1, R: 2 })
    for (let n = 2; n <= TEAM; n++) {
      const all = spotsOf(n)
      expect(all).toHaveLength(n)
      // whoever is at somebody's left has them at their right
      all.forEach((s, k) => {
        if (s.L !== undefined) expect(all[s.L].R, `${n}`).toBe(k)
        if (s.R !== undefined) expect(all[s.R].L, `${n}`).toBe(k)
      })
      expect(all.filter((s) => s.row === 0).length).toBe(n <= 3 ? n : Math.ceil(n / 2))
    }
  })

  it.each([
    ['push', PUSH],
    ['legs', LEGS],
    ['no muscles', new Map<string, number>()],
  ])('have an arm over whoever is next to them, whatever they trained (%s)', { timeout: 60_000 }, (_, work) => {
    const team = teamOf(people(3), work)
    const spots = spotsOf(3)
    const wrong: string[] = []
    team.forEach(({ reel, at }, n) => {
      const { rig, keys } = reel
      keys.forEach((k, pose) => {
        if (!(k.off < 0.01)) wrong.push(`${n} ${pose}: off by ${k.off}`)
        for (const side of ['L', 'R'] as const) {
          const who = spots[n][side]
          if (who === undefined) continue
          const wrist = k.j[rig.arm[side].end].map((v, c) => v + at[c]) as V3
          const their = team[who]
          const [from, to] = (['L', 'R'] as const).map((s) => their.reel.keys[pose].j[their.reel.rig.arm[s].top].map((v, c) => v + their.at[c]) as V3)
          // over one shoulder or the other, or between them: the wrist can be a hand away
          if (wrist[0] > Math.max(from[0], to[0]) + 0.17 || wrist[0] < Math.min(from[0], to[0]) - 0.17) wrong.push(`${n} ${pose} ${side}: the hand is at ${wrist[0].toFixed(2)}, not between ${from[0].toFixed(2)} and ${to[0].toFixed(2)}`)
          const high = wrist[1] - Math.max(from[1], to[1])
          if (!(high > -0.03 && high < 0.2)) wrong.push(`${n} ${pose} ${side}: the hand is ${high.toFixed(2)} over the shoulders`)
        }
      })
      for (const pose of TEAM_POSES) if (!reel.frame(pose * STEPS).pos.every(Number.isFinite)) wrong.push(`${n} ${pose}: not a number`)
    })
    expect(wrong).toEqual([])
  })

  it('jump off the floor together, and grow for the video', { timeout: 60_000 }, () => {
    const team = teamOf(people(2), PUSH, true)
    const low = (pose: number) =>
      team.map(({ reel }) => {
        const { pos } = reel.frame(pose * STEPS)
        let min = Infinity
        for (let v = 0; v < nv; v++) min = Math.min(min, pos[v * 3 + 1])
        return min
      })
    for (const y of low(0)) expect(Math.abs(y)).toBeLessThan(0.02)
    for (const y of low(2)) expect(y).toBeGreaterThan(0.1)
    const wide = (pose: number) => frameUp(team, [pose], 1)(0).dist
    // thin and with the arms down, before it all
    expect(wide(5)).toBeLessThan(wide(4) * 0.95)
    expect(wide(4)).toBeCloseTo(wide(0), 2)
  })

  it('start and end each round showing off', () => {
    expect(teamAt(0)).toBe(0)
    expect(teamAt(2.5)).toBeCloseTo(0, 6)
    const poses = Array.from({ length: 200 }, (_, i) => teamAt(i / 50))
    expect(Math.max(...poses)).toBeGreaterThan(2.9)
    expect(poses.every((p) => p >= 0 && p <= 3)).toBe(true)
  })
})
