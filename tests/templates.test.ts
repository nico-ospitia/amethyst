import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { doable } from '../src/lib/body-state'
import { initStorage } from '../src/lib/db'
import { library } from '../src/lib/exercises'
import { uiLang } from '../src/lib/i18n'
import { muscleShare } from '../src/lib/muscles'
import { copyOf, goalText, linesOf, planMinutes, readGoal, routineMinutes, routineOf, takeCopy } from '../src/lib/plan'
import { activeSession, routines, saveRoutine, sessions, updateSettings } from '../src/lib/state'
import { type Focus, FOCUSES, LEVELS, type Line, type Place, PLACES, templateId, templateOf, TEMPLATES } from '../src/lib/templates'
import type { Exercise, Routine, Session } from '../src/lib/types'
import { fillWorkout, fixSupersets, moveItem, startWorkout, ungroup } from '../src/lib/workout'

const lib = (JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }).ex
const get = (id: string) => lib.find((e) => e.id === id)!
library.value = lib

const lines = (id: string): Line[] => linesOf(templateOf(id)!).map((x) => x.line)
const work = (id: string) => {
  const m = new Map<string, number>()
  for (const [ex, sets] of lines(id)) for (const [k, v] of muscleShare(get(ex))) m.set(k, (m.get(k) ?? 0) + v * sets)
  return m
}
const sets = (id: string) => lines(id).reduce((n, l) => n + l[1], 0)
const each = PLACES.flatMap((p) => FOCUSES.map((f) => [p, f] as const))

beforeAll(async () => {
  await initStorage()
})
beforeEach(() => {
  routines.value = []
  sessions.value = []
})
afterEach(async () => {
  uiLang.value = 'en'
  await updateSettings({ lang: 'en', units: 'metric', restSecs: 90 })
})

describe('the library of routines', () => {
  it('has 45, one for each place, focus and level, all different', () => {
    expect(TEMPLATES.length).toBe(45)
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(45)
    expect(new Set(TEMPLATES.map((t) => lines(t.id).map((l) => l[0]).sort().join())).size).toBe(45)
    // and no two of them share more than half of their exercises
    for (const a of TEMPLATES)
      for (const b of TEMPLATES) {
        if (a.id >= b.id) continue
        const [x, y] = [a, b].map((t) => new Set(lines(t.id).map((l) => l[0])))
        const same = [...x].filter((e) => y.has(e)).length
        expect(same / Math.min(x.size, y.size), `${a.id} and ${b.id}`).toBeLessThanOrEqual(0.5)
      }
  })

  it('uses only exercises of the app, each once, with a goal in what they are measured in', () => {
    for (const t of TEMPLATES) {
      const ids = lines(t.id).map((l) => l[0])
      expect(new Set(ids).size, t.id).toBe(ids.length)
      for (const [id, n, goal, rest] of lines(t.id)) {
        const ex = get(id)
        expect(ex, `${t.id}: ${id}`).toBeTruthy()
        const unit = ex.t === 'time' ? 's' : ex.t === 'wdist' ? 'm' : ''
        expect(goal, `${t.id}: ${id}`).toMatch(new RegExp(`^\\d+-\\d+${unit}(/side)?$`))
        expect(n >= 2 && n <= 5 && rest >= 0 && rest <= 180, `${t.id}: ${id}`).toBe(true)
      }
    }
  })

  it('asks only for what there is in each place', () => {
    const have: Record<Place, string[] | undefined> = { home: [], basic: ['dumbbell', 'barbell', 'plate', 'pull-up bar'], gym: undefined }
    for (const t of TEMPLATES)
      for (const [id] of lines(t.id)) {
        expect(doable(get(id), have[t.place]), `${t.id}: ${id}`).toBe(true)
        // to start, nothing to hang from
        if (t.place === 'basic' && t.level === 1) expect(doable(get(id), ['dumbbell']), `${t.id}: ${id}`).toBe(true)
      }
    // and to start at the gym, its machines
    const machine = (id: string) => get(id).eq.some((q) => ['machine', 'cable', 'smith machine'].includes(q)) || id === 'BACK_EXTENSION'
    for (const f of FOCUSES) expect(lines(templateId('gym', f, 1)).filter((l) => !machine(l[0])).length, f).toBeLessThanOrEqual(1)
  })

  it('works every muscle of its focus, and none of them too much', () => {
    const goal: Record<Focus, string[][]> = {
      legs: [['quadriceps'], ['glutes'], ['hamstrings'], ['calves']],
      push: [['chest'], ['front delts'], ['side delts'], ['triceps']],
      pull: [['lats'], ['middle back'], ['rear delts'], ['biceps']],
      full: [['quadriceps'], ['glutes', 'hamstrings'], ['chest'], ['lats', 'middle back'], ['front delts']],
      core: [['abdominals'], ['obliques'], ['lower back']],
    }
    for (const t of TEMPLATES) {
      const w = work(t.id)
      for (const any of goal[t.focus]) expect(Math.max(...any.map((m) => w.get(m) ?? 0)), `${t.id}: ${any.join()}`).toBeGreaterThanOrEqual(1)
      expect(Math.max(...w.values()), `${t.id}: ${[...w].sort((a, b) => b[1] - a[1])[0]}`).toBeLessThanOrEqual(12)
    }
  })

  it('leaves for the end the exercises with a single joint', () => {
    for (const t of TEMPLATES) {
      if (t.focus === 'core') continue
      const all = lines(t.id).map((l) => get(l[0]))
      all.forEach((a, i) => {
        if (a.mech !== 'isolation') return
        const after = all.slice(i + 1).find((b) => b.mech === 'compound' && b.pm[0] === a.pm[0])
        expect(after?.id, `${t.id}: ${a.id} goes before`).toBeUndefined()
      })
    }
  })

  it('asks for more in each level: more sets, more time and more rest for the first exercises', () => {
    for (const [p, f] of each) {
      const ids = LEVELS.map((l) => templateId(p, f, l))
      const [s1, s2, s3] = ids.map(sets)
      expect(s1 < s2 && s2 < s3, `${p} ${f}: ${s1}, ${s2}, ${s3} sets`).toBe(true)
      const [m1, m2, m3] = ids.map((id) => planMinutes(routineOf(templateOf(id)!).items))
      expect(m1 < m2 && m2 < m3 && m1 >= 18 && m3 <= 66, `${p} ${f}: ${m1}, ${m2}, ${m3} min`).toBe(true)
      const [r1, r2, r3] = ids.map((id) => Math.max(...lines(id).map((l) => l[3])))
      expect(r1 <= r2 && r2 < r3, `${p} ${f}: ${r1}, ${r2}, ${r3} s of rest`).toBe(true)
    }
  })

  it('starts with what is easy to learn, and keeps the supersets for the last level', () => {
    for (const t of TEMPLATES) {
      if (t.level === 1) for (const [id] of lines(t.id)) expect(get(id).lvl, `${t.id}: ${id}`).not.toBe('expert')
      const linked = linesOf(t).filter((x) => x.group != null)
      if (t.level < 3) expect(linked.length, t.id).toBe(0)
      // straight on inside a superset; the rest comes after its last exercise
      linesOf(t).forEach(({ line, group }, i, all) => expect(line[3] === 0, `${t.id}: ${line[0]}`).toBe(group != null && all[i + 1]?.group === group))
    }
  })
})

describe('goals', () => {
  it('are shown in the language and the units of the app', async () => {
    expect(goalText(['BARBELL_SQUAT', 3, '6-10', 90])).toBe('6–10')
    expect(goalText(['PLANK_GENERIC', 3, '20-40s', 60])).toBe('20–40 s')
    expect(goalText(['SUITCASE_CARRY', 3, '20-30m/side', 60])).toBe('20–30 m each side')
    await updateSettings({ units: 'imperial' })
    expect(goalText(['SUITCASE_CARRY', 3, '20-30m/side', 60])).toBe('20–30 yd each side')
    uiLang.value = 'es'
    expect(goalText(['DUMBBELL_ROW', 3, '8-12/side', 60])).toBe('8–12 por lado')
  })

  it('are read however they were written', () => {
    expect(readGoal('8-12', 'wr')).toEqual({ lo: 8, hi: 12, of: 'r', side: false })
    expect(readGoal('8–12 por lado', 'wr')).toEqual({ lo: 8, hi: 12, of: 'r', side: true })
    expect(readGoal('10', 'reps')).toEqual({ lo: 10, hi: 10, of: 'r', side: false })
    expect(readGoal('1:30', 'time')).toEqual({ lo: 90, hi: 90, of: 's', side: false })
    expect(readGoal('20–30 m each side', 'wdist')).toEqual({ lo: 20, hi: 30, of: 'm', side: true })
    expect(readGoal('to failure', 'wr')).toBeNull()
    expect(readGoal(undefined, 'wr')).toBeNull()
  })
})

describe('a copy of a routine of the library', () => {
  const push = templateOf('gym-push-3')!

  it('has its exercises, sets, goals, rests, notes and supersets', () => {
    const r = routineOf(push)
    expect(r.name).toBe('Chest, shoulders, triceps')
    expect(r.from).toBe('gym-push-3')
    expect(r.items.map((x) => x.ex)).toEqual(lines(push.id).map((l) => l[0]))
    expect(r.items[0]).toMatchObject({ ex: 'BARBELL_BENCH_PRESS', sets: 4, reps: '3–5', rest: 180 })
    const [fly, triceps] = r.items.slice(-2)
    expect(fly.ss).toBeTruthy()
    expect(triceps.ss).toBe(fly.ss)
    expect([fly.rest, triceps.rest]).toEqual([0, 75])
    uiLang.value = 'es'
    expect(routineOf(templateOf('home-push-3')!)).toMatchObject({ name: 'Pecho, hombros, tríceps' })
    expect(routineOf(templateOf('home-push-3')!).items[1].note).toMatch(/^¿Muy difícil\?/)
  })

  it('is mine: changing it never changes the routine it came from', async () => {
    const before = JSON.stringify(TEMPLATES)
    const mine = await takeCopy(push)
    mine.items[0].sets = 9
    mine.items.pop()
    await saveRoutine(mine)
    expect(JSON.stringify(TEMPLATES)).toBe(before)
    expect(routineOf(push).items[0].sets).toBe(4)
  })

  it('is made once: again only when I changed the one I had', async () => {
    const mine = await takeCopy(push)
    expect(routines.value.length).toBe(1)
    expect(copyOf(push)?.id).toBe(mine.id)
    // in another language it's the same routine
    uiLang.value = 'es'
    expect((await takeCopy(push)).id).toBe(mine.id)
    uiLang.value = 'en'
    const changed: Routine = structuredClone(mine)
    changed.items[1].sets++
    await saveRoutine(changed)
    expect(copyOf(push)).toBeUndefined()
    const other = await takeCopy(push)
    expect(other.id).not.toBe(mine.id)
    expect(routines.value.map((r) => r.name)).toEqual(['Chest, shoulders, triceps', 'Chest, shoulders, triceps (2)'])
  })

  it('gives the workout its goals and its rests', async () => {
    const s = startWorkout({ routine: await takeCopy(push) })
    expect(s.entries[0]).toMatchObject({ ex: 'BARBELL_BENCH_PRESS', target: '3–5', rest: 180 })
    expect(s.entries[0].sets.length).toBe(4)
    expect(s.entries.slice(-2).map((e) => e.rest)).toEqual([0, 75])
  })

  it('fills a workout just started, which keeps a name written by hand', async () => {
    const mine = await takeCopy(push)
    const s = startWorkout()
    fillWorkout(s.id, mine)
    expect(activeSession.value).toMatchObject({ id: s.id, start: s.start, name: 'Chest, shoulders, triceps', routineId: mine.id })
    expect(activeSession.value!.entries.length).toBe(mine.items.length)
    sessions.value = []
    const named = { ...startWorkout(), name: 'With Eva', tags: ['Trainer'] }
    sessions.value = [named]
    fillWorkout(named.id, { ...mine, tags: ['Push', 'Trainer'] })
    expect(activeSession.value).toMatchObject({ name: 'With Eva', tags: ['Trainer', 'Push'] })
  })
})

describe('the rest of each exercise', () => {
  const list = () => [
    { id: 'a', rest: 120 },
    { id: 'b', ss: 'x', rest: 0 },
    { id: 'c', ss: 'x', rest: 75 },
  ]
  const now = (l: { id: string; rest?: number }[]) => l.map((x) => `${x.id}${x.rest ?? '-'}`).join(' ')

  it('goes after the last exercise of the superset, whichever it is', () => {
    const l = list()
    moveItem(l, 1, 2)
    expect(now(l)).toBe('a120 c0 b75')
  })

  it('is as in Settings for the one left alone', () => {
    const l = list()
    ungroup(l, 1)
    expect(now(l)).toBe('a120 b- c75')
    const m = list().slice(0, 2)
    fixSupersets(m)
    expect(now(m)).toBe('a120 b-')
  })
})

describe('how long a routine takes', () => {
  const item = (o: object) => ({ id: 'i', ex: 'BARBELL_SQUAT', sets: 3, reps: '10', rest: 90, ...o })

  it('adds up its sets, their rests and a minute to get each exercise ready', () => {
    // 3 × (35 s + 90 s) + 60 s
    expect(planMinutes([item({})])).toBeCloseTo(435 / 60)
    expect(planMinutes([item({ reps: '10 each side' })])).toBeCloseTo(540 / 60)
    expect(planMinutes([item({ ex: 'PLANK_GENERIC', reps: '30 s' })])).toBeCloseTo(420 / 60)
    // in a superset one rests once per round
    expect(planMinutes([item({ ss: 'x', rest: undefined }), item({ ss: 'x', rest: undefined })])).toBeCloseTo((2 * (3 * 35 + 60) + 3 * 90) / 60)
  })

  it('is what it took the last times, once there are two', () => {
    const r = { id: 'r', items: [item({})] }
    const done = (min: number, i: number): Session => ({ id: `s${i}`, name: '', start: i * 1e8, end: i * 1e8 + min * 60_000, entries: [], routineId: 'r' })
    expect(routineMinutes(r)).toBe(5)
    sessions.value = [done(50, 1)]
    expect(routineMinutes(r)).toBe(5)
    sessions.value = [50, 52, 300].map(done)
    expect(routineMinutes(r)).toBe(50)
  })
})
