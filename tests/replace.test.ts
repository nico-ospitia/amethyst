import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gearOf } from '../src/lib/body-state'
import { ES } from '../src/lib/es'
import { library } from '../src/lib/exercises'
import { muscleShare } from '../src/lib/muscles'
import { linesOf } from '../src/lib/plan'
import { replaceEntry, replaceItem, similar } from '../src/lib/replace'
import { TEMPLATES } from '../src/lib/templates'
import type { Entry, Exercise, RoutineItem } from '../src/lib/types'

const lib = (JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }).ex
const get = (id: string) => lib.find((e) => e.id === id)!
library.value = lib
const ids = (l: Exercise[]) => l.map((x) => x.id)

describe('what is suggested to replace an exercise', () => {
  it('works its muscles, first with the same equipment and then with any other', () => {
    const { same, other } = similar(get('BARBELL_BENCH_PRESS'), lib)
    expect(ids(same)).toContain('INCLINE_BARBELL_BENCH_PRESS')
    expect(ids(other).slice(0, 3)).toContain('DUMBBELL_BENCH_PRESS')
    for (const t of TEMPLATES)
      for (const { line } of linesOf(t)) {
        const ex = get(line[0])
        const r = similar(ex, lib)
        expect(r.same.length + r.other.length, ex.id).toBeGreaterThanOrEqual(2)
        const main = [...muscleShare(ex)].filter(([, v]) => v >= 1).map(([m]) => m)
        for (const x of [...r.same, ...r.other]) {
          expect(x.id).not.toBe(ex.id)
          expect(main.some((m) => muscleShare(x).get(m) === 1), `${ex.id} for ${x.id}`).toBe(true)
        }
        const mine = (x: Exercise) => gearOf(x).some((q) => gearOf(ex).includes(q))
        expect(r.same.every(mine) && !r.other.some(mine), ex.id).toBe(true)
      }
  })

  it('leaves out what is already there, and what I have no equipment for', () => {
    const skip = new Set(['INCLINE_BARBELL_BENCH_PRESS', 'DUMBBELL_BENCH_PRESS'])
    const r = similar(get('BARBELL_BENCH_PRESS'), lib, { skip })
    expect([...ids(r.same), ...ids(r.other)].filter((id) => skip.has(id))).toEqual([])
    const home = similar(get('BARBELL_BENCH_PRESS'), lib, { equipment: ['dumbbell'] })
    expect(home.same).toEqual([])
    expect(home.other.length).toBeGreaterThan(2)
    for (const x of home.other) expect(gearOf(x).some((q) => q === 'dumbbell' || q === 'bodyweight'), x.id).toBe(true)
  })

  it('puts first the ones I do', () => {
    const rare = 'f:Barbell_Guillotine_Bench_Press'
    const ex = get('BARBELL_BENCH_PRESS')
    expect(ids(similar(ex, lib).same)).not.toContain(rare)
    expect(ids(similar(ex, lib, { used: new Map([[rare, 3]]) }).same)[0]).toBe(rare)
  })

  it('never changes a lift for a stretch or a run, nor the other way round', () => {
    for (const ex of lib) {
      const { same, other } = similar(ex, lib)
      for (const x of [...same, ...other]) if ([x.c, ex.c].some((c) => c === 'stretching' || c === 'cardio')) expect(x.c, `${ex.id}: ${x.id}`).toBe(ex.c)
    }
  })
})

describe('the sets of an exercise that is replaced', () => {
  const entry = (o: Partial<Entry> = {}): Entry => ({
    id: 'a',
    ex: 'BARBELL_BENCH_PRESS',
    ss: 'g',
    target: '8–12',
    rest: 120,
    note: 'slow on the way down',
    sets: [
      { id: '1', type: 'w', w: 40, r: 10, done: true, at: 5 },
      { id: '2', type: 'n', w: 80, r: 8, rpe: 8, note: 'heavy', done: true, at: 6 },
      { id: '3', type: 'n', w: 80, done: false },
      { id: '4', type: 'f', done: false },
    ],
    ...o,
  })

  it('stay as they are, with the goal, the rest, the note and the superset', () => {
    const l = [entry()]
    expect(replaceEntry(l, 'a', 'INCLINE_BARBELL_BENCH_PRESS')).toBe('a')
    expect(l).toEqual([{ ...entry(), ex: 'INCLINE_BARBELL_BENCH_PRESS' }])
  })

  it('count the same: a weight for one dumbbell, or for both, goes on being that', () => {
    const l = [entry()]
    // nothing to go by: as it was logged last time
    replaceEntry(l, 'a', 'DUMBBELL_BENCH_PRESS', { both: true })
    expect(l[0].both).toBe(true)
    replaceEntry(l, 'a', 'DUMBBELL_FLYE')
    expect(l[0].both).toBe(true)
    replaceEntry(l, 'a', 'BARBELL_BENCH_PRESS')
    expect('both' in l[0]).toBe(false)
    const one = [entry({ ex: 'DUMBBELL_BENCH_PRESS' })]
    replaceEntry(one, 'a', 'DUMBBELL_FLYE', { both: true })
    expect('both' in one[0]).toBe(false)
    const none = [entry({ ex: 'DUMBBELL_BENCH_PRESS', sets: [{ id: '1', type: 'n', done: false }] })]
    replaceEntry(none, 'a', 'DUMBBELL_FLYE', { both: true })
    expect(none[0].both).toBe(true)
    // and so does the unit
    const lb = [entry({ unit: 'lb' })]
    replaceEntry(lb, 'a', 'DUMBBELL_FLYE')
    expect(lb[0].unit).toBe('lb')
    lb[0].sets = [{ id: '1', type: 'n', done: false }]
    replaceEntry(lb, 'a', 'BARBELL_BENCH_PRESS')
    expect('unit' in lb[0]).toBe(false)
    replaceEntry(lb, 'a', 'DUMBBELL_FLYE', { unit: 'lb' })
    expect(lb[0].unit).toBe('lb')
  })

  it('keep what still means something when it is measured another way', () => {
    // added weight isn't the weight of the bar
    const push = [entry()]
    replaceEntry(push, 'a', 'PUSH_UP_GENERIC')
    expect(push[0].sets.map((x) => [x.type, x.w, x.r, x.done, x.rpe])).toEqual([
      ['w', undefined, 10, true, undefined],
      ['n', undefined, 8, true, 8],
      ['n', undefined, undefined, false, undefined],
      ['f', undefined, undefined, false, undefined],
    ])
    expect(push[0].target).toBe('8–12')
    // reps aren't seconds: the sets are still there, to be done
    const plank = [entry()]
    replaceEntry(plank, 'a', 'PLANK_GENERIC')
    expect(plank[0].sets).toEqual([
      { id: '1', type: 'w', done: false },
      { id: '2', type: 'n', note: 'heavy', done: false },
      { id: '3', type: 'n', done: false },
      { id: '4', type: 'f', done: false },
    ])
    expect('target' in plank[0]).toBe(false)
    expect(plank[0].rest).toBe(120)
  })

  it('can stay where they were if they are done, and only the rest go to the new one', () => {
    const l = [entry(), entry({ id: 'b', ex: 'DUMBBELL_ROW' })]
    const now = replaceEntry(l, 'a', 'DUMBBELL_BENCH_PRESS', { left: true })
    expect(l.map((e) => [e.ex, e.sets.map((x) => x.id).join(''), e.ss])).toEqual([
      ['BARBELL_BENCH_PRESS', '12', 'g'],
      ['DUMBBELL_BENCH_PRESS', '34', 'g'],
      ['DUMBBELL_ROW', '1234', 'g'],
    ])
    // what was written about the first one stays there
    expect(l.map((e) => e.note ?? '')).toEqual([entry().note, '', entry().note])
    expect(l[1].id).toBe(now)
    expect(new Set(l.map((e) => e.id)).size).toBe(3)
    expect(replaceEntry(l, 'gone', 'DUMBBELL_FLYE')).toBeUndefined()
  })

  it('in a routine too; a note of the library goes with its exercise, mine stays', () => {
    const item = (o: Partial<RoutineItem> = {}): RoutineItem => ({ id: 'i', ex: 'INVERTED_ROW', sets: 3, reps: '8–12', rest: 90, ss: 'g', ...o })
    const theirs = TEMPLATES.flatMap(linesOf).find((x) => x.line[0] === 'INVERTED_ROW' && x.line[4])!.line[4]!
    for (const note of [theirs, ES[theirs]]) {
      const it = item({ note })
      replaceItem(it, 'DUMBBELL_ROW')
      expect(it).toEqual(item({ ex: 'DUMBBELL_ROW' }))
    }
    const mine = item({ note: 'feet up' })
    replaceItem(mine, 'PLANK_GENERIC')
    expect(mine).toEqual({ id: 'i', ex: 'PLANK_GENERIC', sets: 3, rest: 90, ss: 'g', note: 'feet up' })
  })
})
