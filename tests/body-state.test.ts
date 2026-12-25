import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  alternative,
  BODY_GROUPS,
  bodyState,
  DAY,
  doable,
  effort,
  EQUIPMENT_PRESETS,
  groupShare,
  groupStates,
  recommend,
  STAPLES,
  stateIn,
} from '../src/lib/body-state'
import { MUSCLE_CHIPS } from '../src/lib/exercises'
import type { Exercise, Session, SetEntry } from '../src/lib/types'

const data = JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }
const all = data.ex
const exById = new Map(all.map((e) => [e.id, e]))
const HOUR = 3_600_000
const NOW = Date.UTC(2026, 11, 12, 18)

let n = 0
const set = (over: Partial<SetEntry> = {}): SetEntry => ({ id: `s${n++}`, type: 'n', w: 60, r: 8, done: true, ...over })
const sets = (k: number, over: Partial<SetEntry> = {}) => Array.from({ length: k }, () => set(over))
/** A workout that ended `hoursAgo` before NOW (an hour long), or one still going when `hoursAgo` is null. */
const workout = (hoursAgo: number | null, items: [string, SetEntry[]][]): Session => {
  const end = hoursAgo == null ? undefined : NOW - hoursAgo * HOUR
  return {
    id: `w${n++}`,
    name: 'Workout',
    start: (end ?? NOW) - HOUR,
    end,
    entries: items.map(([ex, s]) => ({ id: `e${n++}`, ex, sets: s })),
  } as Session
}
const muscle = (sessions: Session[], m: string, now = NOW) => bodyState(sessions, exById, now).muscles.get(m)!
const groups = (sessions: Session[], now = NOW) => groupStates(bodyState(sessions, exById, now), sessions, exById)
const group = (sessions: Session[], key: string) => groups(sessions).find((g) => g.key === key)!

describe('the body in the next days', () => {
  const list = [
    workout(5, [['BARBELL_BENCH_PRESS', sets(5)]]),
    workout(30, [['BARBELL_BACK_SQUAT', sets(6, { type: 'f' })]]),
    workout(24 * 9, [['BARBELL_DEADLIFT', sets(4)]]),
  ]
  it('is what the same maths gives later on, if you only rest', () => {
    const now = bodyState(list, exById, NOW)
    for (const h of [0, 1, 20, 47, 72]) {
      const then = bodyState(list, exById, NOW + h * HOUR)
      const ahead = stateIn(now, h)
      expect(ahead.now).toBe(then.now)
      for (const [m, s] of then.muscles) {
        const a = ahead.muscles.get(m)!
        for (const k of ['fatigue', 'hoursLeft', 'pump', 'days', 'idle'] as const) expect(a[k], `${m} ${k} +${h} h`).toBeCloseTo(s[k], 6)
        expect(a.last).toBe(s.last)
      }
    }
  })
  it('takes the red off each muscle at the time it said', () => {
    const now = bodyState(list, exById, NOW)
    const left = now.muscles.get('chest')!.hoursLeft
    expect(left).toBeGreaterThan(24)
    expect(stateIn(now, left - 0.5).muscles.get('chest')!.pump).toBeGreaterThan(0)
    expect(stateIn(now, left + 0.5).muscles.get('chest')!.pump).toBe(0)
  })
  it('lets the workout in progress start resting now', () => {
    const now = bodyState([workout(null, [['BARBELL_BENCH_PRESS', sets(4)]])], exById, NOW)
    expect(now.muscles.get('chest')!.hoursLeft).toBeGreaterThan(40)
    expect(stateIn(now, 60).muscles.get('chest')!.hoursLeft).toBe(0)
  })
  it('keeps every muscle at its size with the switch off', () => {
    const now = bodyState(list, exById, NOW, { idle: false })
    expect([...stateIn(now, 72, { idle: false }).muscles.values()].every((s) => s.idle === 0)).toBe(true)
  })
})

describe('recovery', () => {
  it('counts harder sets more and easy ones less', () => {
    expect(effort(set())).toBe(1)
    expect(effort(set({ type: 'f' }))).toBe(1.8)
    expect(effort(set({ type: 'd' }))).toBe(1.4)
    expect(effort(set({ rpe: 10 }))).toBe(1.8)
    expect(effort(set({ rpe: 9 }))).toBe(1.4)
    expect(effort(set({ rpe: 6 }))).toBe(0.7)
    expect(effort(set({ type: 'f', rpe: 6 }))).toBe(1.8)
  })

  it('puts a usual session at ~2 days, a long one at ~3 and a single set under one', () => {
    // bench press: chest primary; 4 sets just finished
    const four = muscle([workout(0, [['BARBELL_BENCH_PRESS', sets(4)]])], 'chest')
    expect(four.hoursLeft).toBeGreaterThan(46)
    expect(four.hoursLeft).toBeLessThan(54)
    expect(four.pump).toBeCloseTo(1, 5)
    const twelve = muscle([workout(0, [['BARBELL_BENCH_PRESS', sets(12)]])], 'chest')
    expect(twelve.hoursLeft).toBeGreaterThan(70)
    expect(twelve.hoursLeft).toBeLessThan(80)
    const one = muscle([workout(0, [['BARBELL_BENCH_PRESS', sets(1)]])], 'chest')
    expect(one.hoursLeft).toBeGreaterThan(12)
    expect(one.hoursLeft).toBeLessThan(24)
    expect(one.pump).toBeLessThan(0.5)
  })

  it('takes longer after sets to failure', () => {
    const easy = muscle([workout(0, [['BARBELL_BENCH_PRESS', sets(4, { rpe: 7 })]])], 'chest')
    const hard = muscle([workout(0, [['BARBELL_BENCH_PRESS', sets(4, { type: 'f' })]])], 'chest')
    expect(hard.hoursLeft - easy.hoursLeft).toBeGreaterThan(12)
  })

  it('counts secondary muscles half and leaves out warm-ups and unfinished sets', () => {
    const s = [workout(0, [['BARBELL_BENCH_PRESS', sets(4)]])]
    expect(muscle(s, 'triceps').fatigue).toBeCloseTo(2, 5)
    expect(muscle(s, 'triceps').hoursLeft).toBeLessThan(muscle(s, 'chest').hoursLeft)
    expect(muscle(s, 'biceps').hoursLeft).toBe(0)
    const warm = [workout(0, [['BARBELL_BENCH_PRESS', [...sets(3, { type: 'w' }), ...sets(2, { done: false })]]])]
    expect(muscle(warm, 'chest').fatigue).toBe(0)
  })

  it('fades with time: red at first, ready after a couple of days', () => {
    const s = [workout(0, [['BARBELL_BENCH_PRESS', sets(4)]])]
    const at = (h: number) => muscle(s, 'chest', NOW + h * HOUR)
    expect(at(12).pump).toBeGreaterThan(at(36).pump)
    expect(at(12).hoursLeft).toBeCloseTo(at(0).hoursLeft - 12, 5)
    expect(at(60).hoursLeft).toBe(0)
    expect(at(60).pump).toBe(0)
  })

  it('counts the workout in progress as of now', () => {
    const live = workout(null, [['BARBELL_SQUAT', sets(3)]])
    expect(muscle([live], 'quadriceps').hoursLeft).toBeGreaterThan(40)
  })
})

describe('muscles left alone', () => {
  const legDay = (daysAgo: number) => workout(daysAgo * 24, [['BARBELL_SQUAT', sets(4)], ['BARBELL_BENCH_PRESS', sets(4)]])

  it('show after a week without training, and as much as they will after four', () => {
    const now = (days: number) => bodyState([legDay(days)], exById, NOW).muscles
    expect(now(6).get('chest')!.idle).toBe(0)
    expect(now(7).get('chest')!.idle).toBe(0)
    expect(now(17.5).get('chest')!.idle).toBeCloseTo(0.75, 5)
    expect(now(28).get('chest')!.idle).toBe(1)
    expect(now(60).get('chest')!.idle).toBe(1)
  })

  it('count from the first workout if they were never trained', () => {
    const m = bodyState([legDay(10)], exById, NOW).muscles.get('biceps')!
    expect(m.last).toBeNull()
    expect(m.days).toBeCloseTo(10 + 1 / 24, 3)
    expect(m.idle).toBeGreaterThan(0)
  })

  it('need at least one hard set: a half set as a secondary muscle is not training them', () => {
    // one set of bench press: triceps get ½
    const s = [workout(10 * 24, [['BARBELL_BENCH_PRESS', sets(1)]])]
    expect(bodyState(s, exById, NOW).muscles.get('triceps')!.last).toBeNull()
  })

  it('show in no small muscle, nor in any with the switch off or before the first workout', () => {
    const s = [legDay(20)]
    expect(bodyState(s, exById, NOW).muscles.get('neck')!.idle).toBe(0)
    expect(bodyState(s, exById, NOW).muscles.get('shins')!.idle).toBe(0)
    expect(bodyState(s, exById, NOW, { idle: false }).muscles.get('chest')!.idle).toBe(0)
    const empty = bodyState([], exById, NOW)
    expect(empty.first).toBeNull()
    for (const m of empty.muscles.values()) expect(m.idle).toBe(0)
  })
})

describe('muscle groups', () => {
  it('uses the labels of the exercise browser', () => {
    const chips = new Set(MUSCLE_CHIPS.map((c) => c.key))
    for (const g of BODY_GROUPS) expect(chips.has(g.key), g.key).toBe(true)
  })

  it('says what is recovering, ready, or due', () => {
    const s = [workout(20, [['BARBELL_BENCH_PRESS', sets(4)]]), workout(10 * 24, [['BARBELL_SQUAT', sets(4)]])]
    expect(group(s, 'chest').status).toBe('recovering')
    expect(group(s, 'quads').status).toBe('due')
    expect(group(s, 'quads').days).toBeCloseTo(10, 1)
    expect(group(s, 'biceps').status).toBe('due')
    expect(group(s, 'biceps').never).toBe(true)
    expect(group(s, 'chest').sets14).toBe(4)
    // the small ones are never due
    expect(group(s, 'neck').status).toBe('ready')
  })

  it('counts days as on a calendar: last evening is yesterday, a week ago is due', () => {
    // local times, so it holds in any time zone
    const now = new Date(2026, 11, 12, 7).getTime()
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime()
    const done = (end: number, ex: string): Session => ({ id: `w${n++}`, name: 'W', start: end - HOUR, end, entries: [{ id: `e${n++}`, ex, sets: sets(2) }] }) as Session
    const s = [done(at(11, 21), 'BARBELL_BICEPS_CURL'), done(at(5, 20), 'BARBELL_SQUAT'), done(at(6, 9), 'BARBELL_BENCH_PRESS')]
    const gs = groupStates(bodyState(s, exById, now), s, exById)
    const g = (k: string) => gs.find((x) => x.key === k)!
    expect(g('biceps').days).toBeLessThan(0.5)
    expect(g('biceps').ago).toBe(1)
    // 6.5 days by the clock, 7 by the calendar
    expect(g('quads').days).toBeLessThan(7)
    expect(g('quads').ago).toBe(7)
    expect(g('quads').status).toBe('due')
    expect(g('chest').ago).toBe(6)
    expect(g('chest').status).toBe('ready')
  })

  it('is ready everywhere with no workouts', () => {
    for (const g of groups([])) expect(g.status).toBe('ready')
  })
})

describe('recommendations', () => {
  const pushYesterday = [workout(20, [['BARBELL_BENCH_PRESS', sets(4)], ['CABLE_TRICEPS_PUSHDOWN', sets(3)], ['SEATED_DUMBBELL_SHOULDER_PRESS', sets(3)]])]

  it('has every staple in the data, as a strength exercise', () => {
    for (const id of STAPLES) {
      const ex = exById.get(id)
      expect(ex, id).toBeTruthy()
      expect(['strength', 'powerlifting'], id).toContain(ex!.c)
    }
  })

  it('never suggests an exercise whose main muscles are still recovering', () => {
    const gs = groups(pushYesterday)
    const recovering = new Set(gs.filter((g) => g.status === 'recovering').map((g) => g.key))
    expect([...recovering].sort()).toEqual(['chest', 'shoulders', 'traps', 'triceps'])
    for (const equipment of EQUIPMENT_PRESETS.map((p) => p.equipment)) {
      const recs = recommend(gs, all, { equipment })
      expect(recs.length).toBe(5)
      for (const ex of recs) for (const [g, v] of groupShare(ex)) if (v >= 1) expect(recovering.has(g), `${ex.en} ${g}`).toBe(false)
    }
  })

  it('puts exercises that train several needed groups first', () => {
    const recs = recommend(groups(pushYesterday), all)
    const primaries = (ex: Exercise) => [...groupShare(ex)].filter(([, v]) => v >= 1).length
    expect(primaries(recs[0])).toBeGreaterThanOrEqual(2)
    expect(primaries(recs[0])).toBeGreaterThanOrEqual(primaries(recs[recs.length - 1]))
  })

  it('goes for the muscles left alone longest', () => {
    const s = [workout(30, [['BARBELL_SQUAT', sets(5)], ['f:Lying_Leg_Curls', sets(3)]]), workout(12 * 24, [['PULL_UP_GENERIC', sets(4)], ['BENT_OVER_BARBELL_ROW', sets(4)]])]
    const recs = recommend(groups(s), all)
    const trains = (key: string) => recs.some((ex) => (groupShare(ex).get(key) ?? 0) >= 1)
    expect(trains('back')).toBe(true)
    expect(trains('quads')).toBe(false)
  })

  it('only suggests what can be done with the equipment at hand', () => {
    const gs = groups(pushYesterday)
    for (const preset of EQUIPMENT_PRESETS.filter((p) => p.equipment)) {
      for (const ex of recommend(gs, all, { equipment: preset.equipment, count: 12 })) {
        expect(doable(ex, preset.equipment)).toBe(true)
        if (!preset.equipment!.length) expect(ex.eq).toEqual(['bodyweight'])
      }
    }
    // a chin-up needs a bar even if the data calls it bodyweight
    expect(doable(exById.get('f:Chin-Up')!, [])).toBe(false)
    expect(doable(exById.get('f:Chin-Up')!, ['pull-up bar'])).toBe(true)
    // and moves done with a weight, though their name doesn't say so, need it
    for (const id of ['BENT_OVER_ROW', 'SEAL_ROW', 'WRIST_ROLLER', 'THRUSTER', 'DEVIL_PRESS', 'PLANK_PULL_THROUGH']) expect(doable(exById.get(id)!, []), id).toBe(false)
    expect(doable(exById.get('BENT_OVER_ROW')!, ['dumbbell'])).toBe(true)
    expect(doable(exById.get('INVERTED_ROW')!, [])).toBe(true)
  })

  it('prefers the exercises the person already does', () => {
    const gs = groups(pushYesterday)
    const used = new Map([['SUMO_DEADLIFT', 6]])
    expect(recommend(gs, all).map((e) => e.id)).not.toContain('SUMO_DEADLIFT')
    expect(recommend(gs, all, { used }).map((e) => e.id)).toContain('SUMO_DEADLIFT')
  })

  it('swaps one for another exercise for the same muscles', () => {
    const gs = groups(pushYesterday)
    const recs = recommend(gs, all)
    const shown = new Set(recs.map((e) => e.id))
    for (const ex of recs) {
      const alt = alternative(ex, gs, all, shown)!
      expect(alt, ex.en).toBeTruthy()
      expect(shown.has(alt.id)).toBe(false)
      const main = [...groupShare(ex)].filter(([, v]) => v >= 1).map(([g]) => g)
      expect(main.some((g) => (groupShare(alt).get(g) ?? 0) >= 1), `${ex.en} → ${alt.en}`).toBe(true)
    }
  })

  it('suggests a full-body start with no workouts yet', () => {
    const recs = recommend(groups([]), all)
    expect(recs.length).toBe(5)
    const covered = new Set(recs.flatMap((ex) => [...groupShare(ex)].filter(([, v]) => v >= 1).map(([g]) => g)))
    expect(covered.size).toBeGreaterThanOrEqual(6)
  })

  it('leaves out what the workout already has, and the muscles it covers', () => {
    const gs = groups(pushYesterday)
    const squat = exById.get('BARBELL_SQUAT')!
    const recs = recommend(gs, all, { have: [squat] })
    expect(recs.map((e) => e.id)).not.toContain('BARBELL_SQUAT')
    // not another squat, and the first pick goes for something else than the quads
    expect(recs.some((e) => e.g === squat.g && (groupShare(e).get('quads') ?? 0) >= 1)).toBe(false)
    expect(groupShare(recs[0]).get('quads') ?? 0).toBeLessThan(1)
  })

  it('skips what was swapped away', () => {
    const gs = groups(pushYesterday)
    const first = recommend(gs, all)[0]
    expect(recommend(gs, all, { skip: new Set([first.id]) }).map((e) => e.id)).not.toContain(first.id)
  })

  it('stays within a day of compute for the whole library', () => {
    const t = performance.now()
    for (let i = 0; i < 5; i++) recommend(groups(pushYesterday), all)
    expect((performance.now() - t) / 5).toBeLessThan(100)
  })
})

it('DAY is a day', () => expect(DAY).toBe(24 * HOUR))
