import { afterEach, describe, expect, it } from 'vitest'
import { library } from '../src/lib/exercises'
import { againstLast, entryTotals, setChange } from '../src/lib/stats'
import type { Entry, Exercise, Session, SetEntry, Tracking } from '../src/lib/types'

let n = 0
const set = (more: Partial<SetEntry>): SetEntry => ({ id: `s${++n}`, type: 'n', done: true, ...more })
const entry = (ex: string, sets: SetEntry[], more: Partial<Entry> = {}): Entry => ({ id: `e${++n}`, ex, sets, ...more })
const session = (start: number, ...entries: Entry[]): Session => ({ id: `w${start}`, name: '', start, end: start + 1000, entries })
const ex = (id: string, t: Tracking = 'wr', eq = 'barbell'): Exercise => ({ id, en: id, es: id, g: '', c: 'strength', eq: [eq], pm: [], sm: [], t, st: '', sx: 0 })
const by = (list: Exercise[]) => new Map(list.map((x) => [x.id, x]))
const change = (t: Tracking, now: Partial<SetEntry>, was: Partial<SetEntry>) => setChange(t, set(now), set(was))

describe('setChange', () => {
  it('goes by the weight, and by the reps when the weight is the same', () => {
    expect(change('wr', { w: 82.5, r: 6 }, { w: 80, r: 8 })).toEqual({ way: 'up', of: 'w', by: 2.5 })
    expect(change('wr', { w: 80, r: 6 }, { w: 80, r: 8 })).toEqual({ way: 'down', of: 'r', by: 2 })
    expect(change('wr', { w: 80, r: 8 }, { w: 80, r: 8 })).toEqual({ way: 'same', of: 'r', by: 0 })
  })

  it('takes as the same what looks the same: pounds are saved in kilos', () => {
    expect(change('wr', { w: 61.23, r: 5 }, { w: 61.2349, r: 5 })?.way).toBe('same')
  })

  it('moves done with the body: no weight is none added, and less help is better', () => {
    expect(change('reps', { w: 5, r: 8 }, { r: 10 })).toEqual({ way: 'up', of: 'w', by: 5 })
    expect(change('reps', { r: 12 }, { r: 10 })).toEqual({ way: 'up', of: 'r', by: 2 })
    expect(change('assist', { w: 20, r: 8 }, { w: 30, r: 8 })).toEqual({ way: 'up', of: 'w', by: 10 })
    expect(change('time', { t: 45 }, { t: 60 })).toEqual({ way: 'down', of: 't', by: 15 })
  })

  it('cardio goes by the distance, then by who takes less; with only times, longer is better', () => {
    expect(change('dist', { d: 5000, t: 1500 }, { d: 4000, t: 1200 })).toEqual({ way: 'up', of: 'd', by: 1000 })
    expect(change('dist', { d: 5000, t: 1440 }, { d: 5000, t: 1500 })).toEqual({ way: 'up', of: 't', by: 60 })
    expect(change('dist', { t: 1440 }, { t: 1500 })).toEqual({ way: 'down', of: 't', by: 60 })
    expect(change('dist', { d: 5000 }, { d: 5000 })?.way).toBe('same')
    expect(change('wdist', { w: 40, d: 50 }, { w: 40, d: 40 })).toEqual({ way: 'up', of: 'd', by: 10 })
  })

  it("doesn't compare a set with a weight and one without", () => {
    expect(change('wr', { w: 80, r: 8 }, { r: 8 })).toBeNull()
    expect(change('dist', { d: 5000 }, { t: 1500 })).toBeNull()
  })
})

describe('againstLast', () => {
  const BENCH = by([ex('BENCH')])

  it('compares with the time before this workout, not with a later one', () => {
    const now = [set({ w: 82.5, r: 8 }), set({ w: 80, r: 8 }), set({ w: 80, r: 6 })]
    const all = [session(3000, entry('BENCH', now)), session(1000, entry('BENCH', [set({ w: 60, r: 8 })])), session(2000, entry('BENCH', [set({ w: 80, r: 8 }), set({ w: 80, r: 8 })])), session(4000, entry('BENCH', [set({ w: 100, r: 8 })]))]
    const got = againstLast(all[0], all, BENCH).get('BENCH')!
    expect(got.date).toBe(2000)
    expect(now.map((x) => got.sets.get(x.id)?.way)).toEqual(['up', 'same', undefined])
    expect(againstLast(all[1], all, BENCH).size).toBe(0)
  })

  it('lines up working sets with working sets and drop sets with drop sets, and leaves warm-ups out', () => {
    const before = session(1000, entry('BENCH', [set({ type: 'w', w: 40, r: 10 }), set({ type: 'w', w: 60, r: 5 }), set({ w: 80, r: 8 }), set({ type: 'd', w: 50, r: 12 })]))
    const now = [set({ type: 'w', w: 60, r: 5 }), set({ w: 85, r: 8 }), set({ type: 'f', w: 85, r: 8 }), set({ type: 'd', w: 55, r: 12 })]
    const got = againstLast(session(2000, entry('BENCH', now)), [before], BENCH).get('BENCH')!.sets
    expect(now.map((x) => got.get(x.id)?.by)).toEqual([undefined, 5, undefined, 5])
  })

  it('an exercise done twice in the workout goes on where it was', () => {
    const before = session(1000, entry('BENCH', [set({ w: 80, r: 8 }), set({ w: 90, r: 5 })]))
    const [a, b] = [set({ w: 85, r: 8 }), set({ w: 92.5, r: 5 })]
    const got = againstLast(session(2000, entry('BENCH', [a]), entry('BENCH', [b])), [before], BENCH).get('BENCH')!.sets
    expect([got.get(a.id)!.by, got.get(b.id)!.by]).toEqual([5, 2.5])
  })

  describe('two dumbbells', () => {
    afterEach(() => void (library.value = []))
    it('compares what was really lifted, in the terms of this workout', () => {
      const press = ex('PRESS', 'wr', 'dumbbell')
      library.value = [press]
      const before = session(1000, entry('PRESS', [set({ w: 50, r: 10 })], { both: true }))
      const [each, both] = [set({ w: 27.5, r: 10 }), set({ w: 55, r: 10 })]
      const at = (e: Entry) => againstLast(session(2000, e), [before], by([press])).get('PRESS')!.sets.get(e.sets[0].id)
      expect(at(entry('PRESS', [each]))).toEqual({ way: 'up', of: 'w', by: 2.5 })
      expect(at(entry('PRESS', [both], { both: true }))).toEqual({ way: 'up', of: 'w', by: 5 })
      expect(entryTotals(entry('PRESS', [each])).volume).toBe(550)
    })
  })
})

it('entryTotals: a warm-up adds volume and reps, but not a set', () => {
  expect(entryTotals(entry('BENCH', [set({ type: 'w', w: 40, r: 10 }), set({ w: 80, r: 8 }), set({ w: 80, r: 8, done: false })]))).toEqual({ sets: 1, reps: 18, volume: 1040, time: 0, dist: 0 })
})
