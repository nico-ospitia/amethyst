import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Camera, spotsOf } from '../src/lib/body-pick'
import { bounds, deform, parseBody, stateScales } from '../src/lib/body3d'
import type { GroupState } from '../src/lib/body-state'
import { place, resting } from '../src/lib/callouts'

const meta = JSON.parse(readFileSync(new URL('../public/data/body.json', import.meta.url), 'utf8'))
const bin = readFileSync(new URL('../public/data/body.bin', import.meta.url))
const body = parseBody(meta, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength))

const group = (key: string, hoursLeft: number, minor = false): GroupState => ({ key, minor, hoursLeft, status: hoursLeft ? 'recovering' : 'ready', days: 1, ago: 1, never: false, sets14: 0 })

describe('what the avatar on Home says when it is tapped', () => {
  it('is what is recovering, with arms and legs as one, longest first', () => {
    const all = [group('chest', 20), group('back', 0), group('biceps', 30), group('triceps', 44), group('quads', 10), group('neck', 50, true)]
    expect(resting(all).map((r) => [r.key, r.hours])).toEqual([
      ['arms', 44],
      ['chest', 20],
      ['quads', 10],
    ])
    const legs = resting([group('quads', 10), group('hamstrings', 12), group('glutes', 8), group('calves', 0)])
    expect(legs).toHaveLength(1)
    expect(legs[0]).toMatchObject({ key: 'legs', hours: 12 })
    expect(legs[0].muscles).toContain('glutes')
    expect(resting([group('chest', 0)])).toEqual([])
  })

  it('never has more than six labels, each with its own place and no crossed lines', () => {
    const keys = ['chest', 'back', 'shoulders', 'biceps', 'abs', 'quads', 'calves', 'glutes']
    expect(resting(keys.map((k, i) => group(k, 10 + i))).length).toBeLessThanOrEqual(6)
    const spots = [0.3, 0.33, 0.27, 0.36, 0.42, 0.62].map((y, i) => [
      { x: 0.32 + i * 0.02, y, seen: true },
      { x: 0.66 - i * 0.02, y, seen: true },
    ]) as Parameters<typeof place>[0][number]['spots'][]
    for (const h of [180, 200, 260, 312, 340]) {
      const w = h * 0.75
      const out = place(keys.slice(0, 6).map((key, i) => ({ key, spots: spots[i] })), w, h, 20)
      expect(out.length).toBeGreaterThanOrEqual(4)
      expect(new Set(out.map((p) => `${p.side} ${p.y}`)).size).toBe(out.length)
      for (const p of out) {
        expect(p.y - 17).toBeGreaterThanOrEqual(0)
        expect(p.y + 17).toBeLessThanOrEqual(h)
      }
    }
    // two next to each other, as the chest and the shoulders are
    const two = place(
      [
        { key: 'shoulders', spots: [{ x: 0.35, y: 0.27, seen: true }, null] },
        { key: 'chest', spots: [{ x: 0.44, y: 0.29, seen: true }, null] },
      ],
      234,
      312,
      12,
    )
    expect(two).toHaveLength(2)
    expect(two[0].side === two[1].side && two[0].y === two[1].y).toBe(false)
  })

  it('still says it when nobody knows where the muscles are', () => {
    const out = place([{ key: 'chest', spots: null }, { key: 'back', spots: null }], 200, 300)
    expect(out.map((p) => p.to)).toEqual([null, null])
  })

  it('points at the muscles in the picture, and knows when they are on the other side', () => {
    const pos = deform(body, 'm', stateScales({ pump: new Map(), idle: new Map() }))
    const height = bounds(pos).max[1]
    const look = (angle: number): Camera => {
      const dist = (height * 0.62) / Math.tan(0.244)
      return { eye: [Math.sin(angle) * dist, height * 0.62, Math.cos(angle) * dist], target: [0, height / 2, 0], fov: 0.488, aspect: 0.75 }
    }
    const chest = spotsOf(body, 'm', pos, look(0), ['chest'])
    for (const [side, s] of chest.entries()) {
      expect(s!.seen).toBe(true)
      expect(s!.y).toBeGreaterThan(0.2)
      expect(s!.y).toBeLessThan(0.36)
      expect(side ? s!.x > 0.5 : s!.x < 0.5).toBe(true)
    }
    expect(spotsOf(body, 'm', pos, look(Math.PI), ['chest']).map((s) => s?.seen)).toEqual([false, false])
    expect(spotsOf(body, 'm', pos, look(Math.PI), ['glutes']).map((s) => s?.seen)).toEqual([true, true])
    const [l, r] = spotsOf(body, 'm', pos, look(0), ['quadriceps'])
    expect(l!.y).toBeGreaterThan(0.5)
    expect(Math.abs(l!.y - r!.y)).toBeLessThan(0.05)
  })
})
