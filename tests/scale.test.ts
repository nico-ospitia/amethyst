import { describe, expect, it } from 'vitest'
import { describe as compare, textAt, THINGS } from '../src/lib/equivalents'
import { LEAN, Scale } from '../src/lib/scale'

const thing = (id: string) => THINGS.find((t) => t.id === id)!

describe('the scale', () => {
  it('comes level as the things land, whatever their number', () => {
    for (const s of [new Scale(1), new Scale(2), new Scale(7), new Scale(24), new Scale(1, true)]) {
      expect(s.swing(0)).toBe(-LEAN)
      expect(s.end).toBeLessThan(3)
      let far = 0
      for (let t = 0; t < s.end - 0.02; t += 1 / 60) {
        const a = s.swing(t)
        expect(Math.abs(a)).toBeLessThan(LEAN + 1)
        if (t > s.end - 0.25) far = Math.max(far, Math.abs(a))
      }
      // still enough not to be seen stopping
      expect(far).toBeLessThan(0.7)
      expect(s.swing(s.end)).toBe(0)
    }
  })

  it('drops them one after another, and they stay where they land', () => {
    const s = new Scale(5)
    expect(s.height(0, 0)).toBeNull()
    expect(s.height(4, s.lands[3])).toBeGreaterThan(0)
    for (let i = 0; i < 5; i++) {
      expect(s.height(i, s.lands[i])).toBeCloseTo(0, 5)
      expect(s.height(i, s.end)).toBe(0)
    }
    expect(s.lands).toEqual([...s.lands].sort((a, b) => a - b))
  })

  it('counts up to the text of the comparison', () => {
    const sacks = compare(thing('coffee'), 2940)
    const s = new Scale(21)
    expect(textAt(sacks, s.count(0))).toBe('1 sack of Colombian coffee')
    expect(textAt(sacks, 0.5)).toBe('21 sacks of Colombian coffee')
    expect(textAt(sacks, s.count(s.end))).toBe(sacks.text)
    const rover = compare(thing('perseverance'), 605)
    expect(textAt(rover, 0)).toBe('0% of the Perseverance Mars rover')
    expect(textAt(rover, 1)).toBe('59% of the Perseverance Mars rover')
    const mints = compare(thing('tictac'), 5000)
    expect(textAt(mints, 0.01)).toBe('102,041 Tic Tacs')
    expect(textAt(mints, 1)).toBe('10.2 million Tic Tacs')
  })
})
