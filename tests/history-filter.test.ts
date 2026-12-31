import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { initStorage, getKV, shelf } from '../src/lib/db'
import { choices, matches, pastOf, toggled } from '../src/lib/history-filter'
import { fromBehind } from '../src/lib/stills'
import { NO_FILTER } from '../src/lib/tags'
import { sessionDose } from '../src/lib/body-state'
import { recordSets } from '../src/lib/stats'
import type { Exercise, Session, SetEntry } from '../src/lib/types'

const lib = JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }
const exById = new Map(lib.ex.map((e) => [e.id, e]))

const DAY = 86_400_000
let n = 0
const set = (w: number, over: Partial<SetEntry> = {}): SetEntry => ({ id: `s${n++}`, type: 'n', w, r: 8, done: true, ...over })
const past = (day: number, name: string, ex: [string, SetEntry[]][], tags?: string[]): Session => ({
  id: `w${day}`,
  name,
  start: day * DAY,
  end: day * DAY + 45 * 60_000,
  tags,
  entries: ex.map(([id, sets], i) => ({ id: `e${day}-${i}`, ex: id, sets })),
})

const sessions = [
  past(1, 'Legs', [['BARBELL_SQUAT', [set(60), set(80), set(80)]]], ['Ana']),
  past(2, 'Back', [['LAT_PULLDOWN', [set(50), set(50)]], ['BARBELL_BENCH_PRESS', [set(40, { type: 'w' })]]], ['ana', 'Hotel gym']),
  past(3, 'legs', [['BARBELL_SQUAT', [set(90)]]]),
  past(4, 'Chest', [['BARBELL_BENCH_PRESS', [set(60), set(60, { done: false })]]], ['Hotel gym']),
]
const records = recordSets(sessions, exById)
const all = sessions.map((s) => pastOf(s, exById, records))
const found = (f: Partial<typeof NO_FILTER>) => all.filter((p) => matches(p, { ...NO_FILTER, ...f })).map((p) => p.s.start / DAY)

describe('what History shows and is filtered by', () => {
  it('knows what each workout was for, its volume, how long it took and its records', () => {
    expect(all.map((p) => p.muscles.includes('back'))).toEqual([false, true, false, false])
    // a warm-up isn't work, nor is a set that wasn't done
    expect(all[1].muscles).not.toContain('chest')
    expect(all[3].muscles).toContain('chest')
    expect(all[3].volume).toBe(480)
    expect(all[0].duration).toBe(45 * 60_000)
    expect(all.map((p) => p.records > 0)).toEqual([false, false, true, false])
  })

  it('finds what has any of the ones picked of a thing, and every thing', () => {
    expect(found({})).toEqual([1, 2, 3, 4])
    expect(found({ names: ['Legs'] })).toEqual([1, 3])
    expect(found({ names: ['Legs', 'Chest'] })).toEqual([1, 3, 4])
    expect(found({ tags: ['Ana'] })).toEqual([1, 2])
    expect(found({ tags: ['Ana', 'Hotel gym'] })).toEqual([1, 2, 4])
    expect(found({ tags: ['Ana', 'Hotel gym'], mode: 'all' })).toEqual([2])
    expect(found({ muscles: ['chest', 'back'] })).toEqual([2, 4])
    expect(found({ names: ['Legs'], tags: ['Ana'] })).toEqual([1])
    expect(found({ records: true })).toEqual([3])
    expect(found({ records: true, tags: ['Ana'] })).toEqual([])
  })

  it('offers what there is, whatever its spelling, and the most used first', () => {
    const there = choices(all)
    expect(there.names).toEqual([{ value: 'Legs', n: 2 }, { value: 'Back', n: 1 }, { value: 'Chest', n: 1 }])
    expect(there.tags).toEqual([{ value: 'Ana', n: 2 }, { value: 'Hotel gym', n: 2 }])
    // muscles, always in the same order
    const keys = there.muscles.map((m) => m.value)
    expect(keys.indexOf('chest')).toBe(0)
    expect(keys.indexOf('back')).toBeLessThan(keys.indexOf('quads'))
    expect(toggled(toggled(['Ana'], 'ANA'), 'Leo')).toEqual(['Leo'])
  })
})

describe('the body as a workout left it', () => {
  const side = (ex: string[]) => fromBehind(sessionDose(past(9, 'x', ex.map((id) => [id, [set(50), set(50), set(50)]])), exById))

  it('is seen from behind when that is where the work was', () => {
    expect(side(['LAT_PULLDOWN', 'BARBELL_BICEPS_CURL'])).toBe(true)
    expect(side(['BARBELL_DEADLIFT'])).toBe(true)
    expect(side(['BARBELL_BENCH_PRESS'])).toBe(false)
    expect(side(['BARBELL_BICEPS_CURL'])).toBe(false)
    expect(side(['BARBELL_BENCH_PRESS', 'LAT_PULLDOWN', 'BARBELL_SQUAT'])).toBe(false)
  })

  it('its picture is kept with the last ones seen', async () => {
    await initStorage()
    const three = shelf('three', 3, (id) => `pic:${id}`)
    for (const id of ['a', 'b', 'c']) await three.add(id, id)
    expect(await three.take('a')).toBe('a')
    await three.add('d', 'd')
    expect([await getKV('pic:a'), await getKV('pic:b'), await getKV('pic:c'), await getKV('pic:d')]).toEqual(['a', undefined, 'c', 'd'])
    expect(await three.take('b')).toBeUndefined()
  })
})
