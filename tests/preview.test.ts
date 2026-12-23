import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { library } from '../src/lib/exercises'
import { FOCUS_GROUPS, gearFor, gearName, levelOf, mainGroups, routineOf, routineWork } from '../src/lib/plan'
import { settings } from '../src/lib/state'
import { type Place, templateOf, TEMPLATES } from '../src/lib/templates'
import type { Exercise, RoutineItem } from '../src/lib/types'

const lib = (JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }).ex
library.value = lib

const routine = (...ids: string[]) => ({ items: ids.map((ex, i): RoutineItem => ({ id: String(i), ex, sets: 3 })) })
const gear = (...ids: string[]) => gearFor(routine(...ids))
const of = (id: string) => routineOf(templateOf(id)!)

afterEach(() => {
  settings.value = { ...settings.value, lang: 'en', equipment: undefined }
})

describe('what a routine needs', () => {
  it('has the bench, the rack… besides the weights', () => {
    expect(gear('BARBELL_BENCH_PRESS')).toEqual(['barbell', 'bench', 'rack'])
    expect(gear('PUSH_UP_GENERIC')).toEqual([])
    // listed with the pull-up bar, but done on the parallel ones
    expect(gear('CHEST_DIP')).toEqual(['parallel bars'])
  })

  it('is as little as will do', () => {
    // an adjustable bench lies flat too
    expect(gear('DUMBBELL_FLYE')).toEqual(['dumbbell', 'bench'])
    expect(gear('DUMBBELL_FLYE', 'INCLINE_DUMBBELL_BENCH_PRESS')).toEqual(['dumbbell', 'incline bench'])
    // the feet go on the bench that's there, with no need of a box
    expect(gear('DECLINE_PUSH_UP', 'DUMBBELL_ROW')).toEqual(['dumbbell', 'bench'])
  })

  it('is what I have, when any of several would do', () => {
    const either = lib.find((e) => e.eq.join() === 'dumbbell,kettlebell' && !e.nd)!
    expect(gear(either.id)).toEqual(['dumbbell'])
    settings.value = { ...settings.value, equipment: ['kettlebell'] }
    expect(gear(either.id)).toEqual(['kettlebell'])
  })

  it('at home is only what there is in a house, and in each place nothing of the next', () => {
    const allowed: Record<Place, string[]> = {
      home: ['chair', 'table', 'sofa', 'step', 'towel', 'wall', 'door'],
      basic: ['dumbbell', 'barbell', 'plate', 'kettlebell', 'bench', 'incline bench', 'rack', 'pull-up bar', 'box'],
      gym: ['dumbbell', 'barbell', 'ez bar', 'trap bar', 'plate', 'bench', 'incline bench', 'preacher bench', 'rack', 'pull-up bar', 'parallel bars', 'cable', 'machine', 'smith machine', 'box', 'ab wheel'],
    }
    for (const t of TEMPLATES) expect(gearFor(routineOf(t)).filter((x) => !allowed[t.place].includes(x)), t.id).toEqual([])
    expect(gearFor(of('home-core-1'))).toEqual([])
    expect(gearFor(of('basic-push-2'))).toEqual(['dumbbell', 'barbell', 'incline bench', 'rack'])
  })

  it('has a name in both languages, whatever the exercise', () => {
    const all = new Set(lib.flatMap((e) => [...gear(e.id), ...(e.nd ?? []).flatMap((x) => x.split('|'))]))
    expect(all.size).toBeGreaterThan(25)
    for (const lang of ['en', 'es'] as const) {
      settings.value = { ...settings.value, lang }
      const names = [...all].map(gearName)
      expect(names.filter((n) => !/^\p{Lu}/u.test(n))).toEqual([])
      expect(new Set(names).size).toBe(names.length)
    }
  })
})

describe('the level of a routine', () => {
  it('is the one it has in the library, until half of it is something else', () => {
    const r = of('gym-legs-1')
    expect(levelOf(r)).toBe(1)
    // the same with twice the sets is still the same routine
    const harder = { ...r, items: r.items.map((it) => ({ ...it, sets: it.sets * 2 })) }
    expect(levelOf(harder)).toBe(1)
    const other = { ...harder, items: [...harder.items.slice(0, 2), ...of('gym-push-3').items] }
    expect(levelOf(other)).toBe(3)
    expect(levelOf({ ...r, from: 'one that is gone' })).toBe(1)
  })

  it('otherwise comes from its sets and its hardest exercise, and nearly always agrees with the library', () => {
    const agree = TEMPLATES.filter((t) => levelOf({ items: routineOf(t).items }) === t.level)
    expect(agree.length).toBeGreaterThanOrEqual(40)
    expect(levelOf({ items: [] })).toBe(1)
  })
})

describe('the muscles of a routine', () => {
  it('are the groups that get the most sets', () => {
    expect(mainGroups(routine('BARBELL_BENCH_PRESS'))).toEqual(['chest', 'shoulders', 'triceps'])
    expect(mainGroups(routine('CRUNCH', 'LAT_PULLDOWN', 'CABLE_ROW')).sort()).toEqual(['abs', 'back', 'biceps', 'shoulders'])
    expect(mainGroups({ items: [] })).toEqual([])
  })

  it('in the library go with its focus, and all of them get their sets', () => {
    for (const t of TEMPLATES) {
      const r = routineOf(t)
      expect(mainGroups(r)).toEqual(FOCUS_GROUPS[t.focus])
      // worked out from its exercises, the first ones are the same
      expect(FOCUS_GROUPS[t.focus], t.id).toContain(mainGroups({ items: r.items })[0])
    }
  })

  it('add up 1 for each set of a main muscle and half for the others', () => {
    const work = routineWork(routine('BARBELL_BENCH_PRESS', 'CHAIR_DIPS').items)
    expect(work.get('chest')).toBe(4.5)
    expect(work.get('triceps')).toBe(4.5)
  })
})
