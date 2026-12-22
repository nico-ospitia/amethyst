import { describe, expect, it } from 'vitest'
import { bestsFor, recordSets, sessionRecords, topSet } from '../src/lib/stats'
import type { Exercise, Session, SetEntry } from '../src/lib/types'

let n = 0
const set = (w: number | undefined, r: number, more: Partial<SetEntry> = {}): SetEntry => ({ id: `s${++n}`, type: 'n', w, r, done: true, ...more })
const session = (id: string, start: number, ex: string, sets: SetEntry[], end: number | undefined = start + 1000): Session => ({ id, name: '', start, end, entries: [{ id: `e-${id}`, ex, sets }] })

const before = session('a', 1000, 'BENCH', [set(80, 8), set(80, 7)])

describe('sessionRecords', () => {
  it('says what the record is, how much, and how much more than before', () => {
    const now = session('b', 5000, 'BENCH', [set(82.5, 8)], undefined)
    const { bests, count } = bestsFor('BENCH', [before, now], 'b')
    const [rec] = [...sessionRecords(now, 'BENCH', 'wr', bests, count > 0).values()]
    expect(rec.kind).toBe('e1rm')
    expect(rec.value).toBeCloseTo(82.5 * (1 + 8 / 30))
    expect(rec.gain).toBeCloseTo(2.5 * (1 + 8 / 30))
  })

  it('counts from the best before this workout, and a later set must beat the first one', () => {
    const sets = [set(85, 8), set(85, 8), set(90, 8)]
    const now = session('b', 5000, 'BENCH', sets, undefined)
    const { bests, count } = bestsFor('BENCH', [before], 'b')
    const recs = sessionRecords(now, 'BENCH', 'wr', bests, count > 0)
    expect([...recs.keys()]).toEqual([sets[0].id, sets[2].id])
    expect(recs.get(sets[2].id)!.gain).toBeCloseTo(10 * (1 + 8 / 30))
  })

  it('leaves out warm-ups, sets not done and an exercise done for the first time', () => {
    const sets = [set(100, 5, { type: 'w' }), set(100, 5, { done: false })]
    const now = session('b', 5000, 'BENCH', sets, undefined)
    const { bests, count } = bestsFor('BENCH', [before], 'b')
    expect(sessionRecords(now, 'BENCH', 'wr', bests, count > 0).size).toBe(0)
    const first = session('c', 5000, 'ROW', [set(60, 8)], undefined)
    const none = bestsFor('ROW', [before], 'c')
    expect(sessionRecords(first, 'ROW', 'wr', none.bests, none.count > 0).size).toBe(0)
  })

  it('agrees with the records shown once the workout is finished', () => {
    const now = session('b', 5000, 'BENCH', [set(80, 8), set(85, 8), set(85, 8), set(70, 12), set(87.5, 6)])
    const { bests, count } = bestsFor('BENCH', [before], 'b')
    const live = sessionRecords(now, 'BENCH', 'wr', bests, count > 0)
    const after = recordSets([before, now], new Map([['BENCH', { id: 'BENCH', t: 'wr' } as Exercise]]))
    expect([...live.keys()]).toEqual([...after.keys()])
    for (const [id, r] of live) expect(after.get(id)![0]).toBe(r.kind)
  })

  it('less help is the record of an assisted exercise', () => {
    const past = session('a', 1000, 'DIP', [set(30, 8)])
    const now = session('b', 5000, 'DIP', [set(25, 8)], undefined)
    const { bests, count } = bestsFor('DIP', [past], 'b')
    const [rec] = [...sessionRecords(now, 'DIP', 'assist', bests, count > 0).values()]
    expect(rec).toMatchObject({ kind: 'assist', value: 25, gain: 5 })
  })
})

describe('topSet', () => {
  it('is the one worth most, leaving out warm-ups and sets not done', () => {
    const best = set(85, 5)
    expect(topSet('wr', [set(120, 3, { type: 'w' }), set(80, 5), best, set(100, 5, { done: false })])).toBe(best)
    // more than 12 reps has no estimated 1RM: the weight decides
    const heavy = set(40, 15)
    expect(topSet('wr', [set(35, 20), heavy])).toBe(heavy)
    expect(topSet('assist', [set(30, 8), set(20, 8)])!.w).toBe(20)
    expect(topSet('reps', [set(undefined, 10), set(undefined, 12)])!.r).toBe(12)
  })

  it('a warm-up when there is nothing else, and nothing without sets done', () => {
    const w = set(40, 10, { type: 'w' })
    expect(topSet('wr', [w])).toBe(w)
    expect(topSet('wr', [set(40, 10, { done: false })])).toBeUndefined()
  })
})
