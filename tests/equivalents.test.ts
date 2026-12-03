import { describe as group, expect, it } from 'vitest'
import { describe, fits, fmtCount, NO_REPEAT, pickEquivalent, THINGS, workoutEquivalents } from '../src/lib/equivalents'
import type { Session } from '../src/lib/types'

const thing = (id: string) => THINGS.find((t) => t.id === id)!

group('volume comparisons', () => {
  it('has many things, tiny ones included, and no deadlift record', () => {
    expect(new Set(THINGS.map((t) => t.id)).size).toBe(THINGS.length)
    expect(THINGS.length).toBeGreaterThanOrEqual(31)
    expect(THINGS.filter((t) => t.tiny).length).toBeGreaterThanOrEqual(3)
    expect(THINGS.every((t) => t.kg > 0 && t.about.length > 10)).toBe(true)
    expect(THINGS.some((t) => /haf|deadlift/i.test(t.id + t.one + t.about))).toBe(false)
  })
  it('does the maths right', () => {
    expect(describe(thing('oscar'), 600).text).toBe('156 Oscar statuettes')
    expect(describe(thing('tictac'), 5000).text).toBe('10.2 million Tic Tacs')
    expect(describe(thing('mosquito'), 5000).text).toBe('2.0 billion mosquitoes')
    expect(describe(thing('pubic'), 5000).text).toBe('16.7 billion pubic hairs')
    expect(describe(thing('harambe'), 950).text).toBe('5 Harambes')
    expect(describe(thing('steinway'), 2000).text).toBe('4.2 Steinway concert grands')
    expect(describe(thing('hubble'), 10_000).text).toBe('82% of the Hubble Space Telescope')
    expect(describe(thing('eiffel'), 500_000).text).toBe('5% of the Eiffel Tower')
    expect(describe(thing('libertybell'), 943).text).toBe('1 Liberty Bell')
    expect(fmtCount(4065.04)).toBe('4,065')
  })
  it('only uses comparisons that read well', () => {
    expect(fits(thing('tictac'), 0.4)).toBe(false) // 816 Tic Tacs: too few for a tiny thing
    expect(fits(thing('tictac'), 600)).toBe(true)
    expect(fits(thing('banana'), 1000)).toBe(false) // 8,475 bananas: too many
    expect(fits(thing('coffee'), 50)).toBe(false) // less than one sack
    expect(fits(thing('perseverance'), 600)).toBe(true) // 59% of the rover
    expect(fits(thing('eiffel'), 50_000)).toBe(false) // 0.5% of the tower
    for (const kg of [40, 600, 2000, 5000, 12_000, 60_000, 2_000_000]) expect(THINGS.filter((t) => fits(t, kg)).length, `${kg} kg`).toBeGreaterThanOrEqual(8)
  })
  it('picks the same thing for the same workout, nothing for no volume', () => {
    expect(pickEquivalent(5000, 'abc')!.thing.id).toBe(pickEquivalent(5000, 'abc')!.thing.id)
    expect(pickEquivalent(0, 'abc')).toBeNull()
  })
  it(`never repeats a comparison within ${NO_REPEAT + 1} workouts in a row`, () => {
    const sessions: Session[] = Array.from({ length: 40 }, (_, i) => ({
      id: `s${i}`,
      name: 'Push',
      start: i * 1000,
      end: i * 1000 + 500,
      entries: [{ id: `e${i}`, ex: 'BARBELL_BENCH_PRESS', sets: [{ id: `x${i}`, type: 'n', w: 100, r: 10, done: true }] }],
    }))
    const picks = workoutEquivalents(sessions)
    expect(picks.size).toBe(40)
    const ids = sessions.map((s) => picks.get(s.id)!.thing.id)
    for (let i = 0; i + NO_REPEAT < ids.length; i++) expect(new Set(ids.slice(i, i + NO_REPEAT + 1)).size).toBe(NO_REPEAT + 1)
    expect(new Set(ids).size).toBeGreaterThan(15)
  })
})
