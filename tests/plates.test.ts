import { describe, expect, it } from 'vitest'
import { DEFAULT_SETUP, loadedTotal, solvePlates } from '../src/lib/plates'

const kg = DEFAULT_SETUP.kg
const lb = DEFAULT_SETUP.lb

describe('plate calculator', () => {
  it('loads an exact weight with the fewest plates, heaviest first', () => {
    expect(solvePlates(102.5, kg)).toMatchObject({ side: [25, 15, 1.25], total: 102.5, exact: true })
    expect(solvePlates(140, kg).side).toEqual([25, 25, 10])
    expect(solvePlates(225, lb)).toMatchObject({ side: [45, 45], exact: true })
  })
  it('offers the closest weights when the target cannot be made', () => {
    expect(solvePlates(101, kg)).toMatchObject({ exact: false, below: 100, above: 102.5 })
  })
  it('handles the empty bar and lighter targets', () => {
    expect(solvePlates(20, kg)).toMatchObject({ side: [], exact: true, tooLight: false })
    expect(solvePlates(15, kg)).toMatchObject({ side: [], tooLight: true })
  })
  it('works when the gym lacks plates a greedy pick would need', () => {
    // 80 kg with only 25/20/15: 25 + 5 is impossible, 15 + 15 works
    expect(solvePlates(80, { bar: 20, plates: [25, 20, 15], collar: 0 }).side).toEqual([15, 15])
  })
  it('counts collars on both sides', () => {
    expect(solvePlates(100, { ...kg, collar: 2.5 })).toMatchObject({ side: [25, 10, 2.5], exact: true })
  })
  it('totals a loaded bar from one side', () => {
    expect(loadedTotal([20, 20], kg)).toBe(100)
    expect(loadedTotal([45, 25, 10], lb)).toBe(205)
  })
})
