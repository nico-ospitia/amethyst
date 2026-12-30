import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EMPTY_FILTERS, library, search } from '../src/lib/exercises'
import { loadFactor, pairOf } from '../src/lib/pairs'
import { e1rm, exerciseHistory, lastPerformance, recordSets, recordsBeaten, emptyBests, sessionTotals, weekStreak } from '../src/lib/stats'
import { stravaExport } from '../src/lib/strava'
import { stravaDescription } from '../src/lib/strava-description'
import { uiLang } from '../src/lib/i18n'
import type { Exercise, Session } from '../src/lib/types'
import { fmtDuration, loggedIn, parseDuration, parseNum, toKg, fmtWeight } from '../src/lib/units'
import { sessions } from '../src/lib/state'
import { moveItem, newEntry, routineFromSession } from '../src/lib/workout'

const data = JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }
const lib = data.ex
const byId = new Map(lib.map((e) => [e.id, e]))
const get = (id: string) => byId.get(id)!
const top = (q: string, lang: 'en' | 'es' = 'en') => search(lib, q, EMPTY_FILTERS, lang, new Map()).slice(0, 5).map((e) => e.en)

describe('exercise database', () => {
  it('contains every Strava exercise plus extra ones, all with Spanish names', () => {
    expect(lib.filter((e) => e.sx).length).toBe(656)
    expect(lib.length).toBeGreaterThan(1200)
    expect(lib.every((e) => e.es && e.en && e.st)).toBe(true)
  })
  it('ids are unique', () => {
    expect(new Set(lib.map((e) => e.id)).size).toBe(lib.length)
  })
})

describe('search', () => {
  it('finds exercises from Spanish words', () => {
    expect(top('press banca')).toContain('Barbell Bench Press')
    expect(top('jalón al pecho')[0]).toBe('Lat Pulldown')
    expect(top('remo mancuerna')).toContain('Dumbbell Row')
    expect(top('sentadilla búlgara', 'es').some((n) => /Bulgarian/.test(n))).toBe(true)
  })
  it('handles gym slang and synonyms in both languages', () => {
    expect(top('lagartijas')).toContain('Push Up')
    expect(top('pesa rusa swing')).toContain('Kettlebell Swing')
    expect(top('db curl')).toContain('Standing Dumbbell Biceps Curl')
    expect(top('rdl')).toContain('Romanian Deadlifts')
  })
  it('ignores accents and case', () => {
    expect(top('ELEVACION LATERAL')).toContain('Lateral Raise')
  })
  it('filters by muscle and equipment', () => {
    const res = search(lib, '', { ...EMPTY_FILTERS, muscles: ['back'], equipment: ['cable'] }, 'en', new Map())
    expect(res.map((e) => e.id)).toContain('LAT_PULLDOWN')
    expect(res.every((e) => e.eq.includes('cable'))).toBe(true)
  })
})

const set = (w: number | undefined, r: number | undefined, type: 'n' | 'w' = 'n') => ({ id: Math.random().toString(36).slice(2), type, w, r, done: true })

describe('Strava export', () => {
  const session: Session = {
    id: 's1',
    name: 'Test',
    start: Date.now() - 3600_000,
    end: Date.now(),
    entries: [
      { id: 'e1', ex: 'BARBELL_BENCH_PRESS', sets: [set(40, 10, 'w'), set(60, 8), set(62.5, 6)] },
      { id: 'e2', ex: 'PULL_UP_GENERIC', sets: [set(undefined, 10), set(10, 6)] },
      { id: 'e3', ex: 'f:Barbell_Guillotine_Bench_Press', sets: [set(50, 10)] },
      { id: 'e4', ex: 'PLANK_GENERIC', sets: [{ id: 'p', type: 'n', t: 75, done: true }] },
    ],
  }
  it('writes Strava names, one line per set, without warm-ups', () => {
    const { text, mapped } = stravaExport(session, get, { units: 'metric', warmups: false })
    expect(text).toBe(
      [
        'Barbell Bench Press\nSet 1: 8 reps, 60 kg\nSet 2: 6 reps, 62.5 kg',
        'Pull Up\nSet 1: 10 reps, bodyweight\nSet 2: 6 reps, +10 kg',
        'Barbell Bench Press\nSet 1: 10 reps, 50 kg',
        'Plank\nSet 1: 1:15',
      ].join('\n\n'),
    )
    expect(mapped).toEqual([{ name: 'Barbell Guillotine Bench Press', strava: 'Barbell Bench Press' }])
  })
  it('adds notes only when asked', () => {
    const noted: Session = {
      ...session,
      entries: [{ id: 'n1', ex: 'BARBELL_BENCH_PRESS', note: 'Tempo 3-1-1', sets: [set(60, 8), { ...set(50, 10), type: 'd', note: '60 → 50' }] }],
    }
    expect(stravaExport(noted, get, { units: 'metric', warmups: false }).text).toBe('Barbell Bench Press\nSet 1: 8 reps, 60 kg\nSet 2: 10 reps, 50 kg')
    expect(stravaExport(noted, get, { units: 'metric', warmups: false, notes: true }).text).toBe(
      'Barbell Bench Press (Tempo 3-1-1)\nSet 1: 8 reps, 60 kg\nSet 2: 10 reps, 50 kg (60 → 50)',
    )
  })
  it('converts to pounds and can include warm-ups', () => {
    const { text } = stravaExport(session, get, { units: 'imperial', warmups: true })
    expect(text.split('\n').slice(0, 2)).toEqual(['Barbell Bench Press', 'Set 1: 10 reps, 88.2 lb'])
  })
})

describe('records and stats', () => {
  it('estimates 1RM with Epley up to 12 reps', () => {
    expect(e1rm(100, 1)).toBe(100)
    expect(Math.round(e1rm(100, 10))).toBe(133)
    expect(e1rm(100, 15)).toBe(0)
  })
  it('flags records only against earlier history', () => {
    const prior = emptyBests()
    prior.e1rm = 80
    prior.weight = 70
    prior.volume = 560
    expect(recordsBeaten('wr', set(72.5, 8), prior, true)).toEqual(['e1rm', 'weight', 'volume'])
    expect(recordsBeaten('wr', set(72.5, 8), emptyBests(), false)).toEqual([])
    expect(recordsBeaten('wr', set(72.5, 8, 'w'), prior, true)).toEqual([])
  })
  it('counts warm-ups toward volume and reps, but not as sets or records', () => {
    const s: Session = {
      id: 'w1',
      name: '',
      start: 0,
      end: 1,
      entries: [{ id: 'e', ex: 'BARBELL_BENCH_PRESS', sets: [set(40, 10, 'w'), set(60, 8), set(62.5, 6), { ...set(70, 5), done: false }] }],
    }
    expect(sessionTotals(s)).toMatchObject({ exercises: 1, sets: 2, reps: 24, volume: 400 + 480 + 375 })
    const [h] = exerciseHistory('BARBELL_BENCH_PRESS', [s])
    expect(h.sets.length).toBe(2)
    expect(h.volume).toBe(1255)
    expect(h.reps).toBe(24)
    // the warm-up's 10 reps are not the most reps in a set
    expect(h.best.reps).toBe(8)
    expect(h.best.weight).toBe(62.5)
  })
  it('replays history to find record sets', () => {
    const day = 86_400_000
    const mk = (i: number, w: number): Session => ({ id: `s${i}`, name: '', start: i * day, end: i * day + 1, entries: [{ id: `e${i}`, ex: 'BARBELL_BENCH_PRESS', sets: [{ ...set(w, 5), id: `x${i}` }] }] })
    const recs = recordSets([mk(1, 60), mk(2, 65), mk(3, 62), mk(4, 70)], byId)
    expect([...recs.keys()].sort()).toEqual(['x2', 'x4'])
  })
  it('counts the week streak', () => {
    const now = new Date(2026, 10, 26).getTime() // Thursday
    const w = (d: number): Session => ({ id: String(d), name: '', start: now - d * 86_400_000, end: 1, entries: [] })
    expect(weekStreak([w(0), w(7), w(14), w(28)], 1, now)).toBe(3)
  })
})

describe('dragging an exercise to another place', () => {
  /** 'a b:1 c:1' → three exercises, the last two in a superset; written the same way after moving */
  const after = (list: string, from: number, to: number) => {
    const items = list.split(' ').map((x) => ({ id: x.split(':')[0], ss: x.split(':')[1] as string | undefined }))
    moveItem(items, from, to)
    return items.map((x) => (x.ss ? `${x.id}:${x.ss}` : x.id)).join(' ')
  }

  it('puts it where it was dropped', () => {
    expect(after('a b c d', 0, 2)).toBe('b c a d')
    expect(after('a b c d', 3, 0)).toBe('d a b c')
    expect(after('a b c d', 1, 1)).toBe('a b c d')
    expect(after('a b', 0, 5)).toBe('a b')
  })

  it('joins a superset only when dropped inside it', () => {
    expect(after('a b:1 c:1', 0, 1)).toBe('b:1 a:1 c:1')
    expect(after('a b:1 c:1', 0, 2)).toBe('b:1 c:1 a')
    expect(after('a:1 b:1 c', 2, 0)).toBe('c a:1 b:1')
  })

  it('changes the order inside its superset, and leaves it when taken away', () => {
    expect(after('a:1 b:1 c:1 d', 0, 2)).toBe('b:1 c:1 a:1 d')
    expect(after('a:1 b:1 c:1 d', 0, 3)).toBe('b:1 c:1 d a')
    // the one left alone is no longer a superset
    expect(after('a:1 b:1 c', 0, 2)).toBe('b c a')
    // from one superset to another
    expect(after('a:1 b:1 c:1 d:2 e:2', 0, 3)).toBe('b:1 c:1 d:2 a:2 e:2')
  })
})

describe('a routine from a workout', () => {
  const set = (type: 'n' | 'w' | 'd', i: number) => ({ id: `s${i}`, type, w: 20, r: 8, done: true })
  const workout: Session = {
    id: 'w',
    name: 'Push day',
    start: 1,
    end: 2,
    tags: ['Personal trainer'],
    note: 'felt heavy',
    entries: [
      { id: '1', ex: 'BARBELL_BENCH_PRESS', note: 'slow', sets: [set('w', 1), set('n', 2), set('n', 3), set('d', 4)] },
      { id: '2', ex: 'LATERAL_RAISE', ss: 'x', sets: [set('n', 5), set('n', 6)] },
      { id: '3', ex: 'PUSH_UP', ss: 'x', sets: [set('n', 7), set('n', 8)] },
      { id: '4', ex: 'PLANK', sets: [set('w', 9)] },
    ],
  }

  it('has its exercises in order, with the sets that counted and its supersets', () => {
    const r = routineFromSession(workout, 'Push')
    expect(r.name).toBe('Push')
    expect(r.items.map((x) => `${x.ex} ${x.sets}`)).toEqual(['BARBELL_BENCH_PRESS 3', 'LATERAL_RAISE 2', 'PUSH_UP 2', 'PLANK 1'])
    const [a, b, c, d] = r.items
    expect(b.ss).toBeTruthy()
    expect(c.ss).toBe(b.ss)
    expect(a.ss ?? d.ss).toBeUndefined()
    // a group of its own: changing one never touches the other
    expect(b.ss).not.toBe('x')
  })
  it('leaves what was about that day in the workout: its notes and tags', () => {
    expect(JSON.stringify(routineFromSession(workout, 'Push'))).not.toMatch(/slow|heavy|trainer/)
  })
})

describe('two dumbbells: weight per dumbbell or for both', () => {
  it('knows which exercises use a weight in each hand', () => {
    const two = new Set(lib.filter((e) => pairOf(e)).map((e) => e.en))
    for (const n of [
      'Dumbbell Bench Press',
      'Lateral Raise',
      'Standing Dumbbell Biceps Curl',
      'Bent over Dumbbell Row',
      'Dumbbell Thrusters',
      "Farmer's Walk",
      'Renegade Row',
      'Single Leg Double Dumbbell Romanian Deadlifts',
      'Double Kettlebell Jerk',
      'Two-Arm Kettlebell Row',
      'Alternating Kettlebell Press',
      'Kettlebell Front Racked Squat',
      'Reverse Flyes With External Rotation',
      'Double Arm Snatch',
      'Gorilla Row',
      'Devil Press',
      'Crunch and Press',
      'Incline W Raise',
      'Floor Seated Double Arm Shoulder Press',
      'Weighted Toe Taps',
    ])
      expect(two.has(n), n).toBe(true)
    for (const n of [
      'Barbell Bench Press',
      'Dumbbell Row',
      'Goblet Squat',
      'Concentration Curl',
      'Dumbbell Pullover',
      'Overhead Dumbbell Triceps Extension',
      'Single Arm Dumbbell Bench Press',
      'Single Leg Dumbbell Romanian Deadlifts',
      'Dumbbell Hip Thrust',
      'Suitcase Carry',
      'Overhead Carry',
      'Drag Curl',
      'Kettlebell Swing',
      'Kettlebell Deadlift',
      'One-Arm Kettlebell Row',
      'Turkish Get Up',
      'External Rotation',
      'Single Arm Snatch',
      'Floor Seated Single Arm Shoulder Press',
      'Lunge and Press',
      'Lopsided Squat',
      'Step Out Swing',
      'Side Bend',
      'Single Leg Straight Leg Deadlift',
      'Romanian Deadlifts',
      'Seal Row',
      'Chest Press',
    ])
      expect(two.has(n), n).toBe(false)
    expect(pairOf(get('DUMBBELL_BENCH_PRESS'))).toBe('dumbbell')
    expect(pairOf(get('f:Two-Arm_Kettlebell_Row'))).toBe('kettlebell')
    // done with either: named after the one its tutorials use
    expect(pairOf(get('GORILLA_ROW'))).toBe('kettlebell')
    expect(pairOf(get('FARMERS_WALK'))).toBe('dumbbell')
    expect(two.size).toBeGreaterThan(110)
  })

  it('an exercise logged in pounds is logged in them the next time, and its weights are always kilos', () => {
    library.value = lib
    try {
      const w = toKg(135, 'imperial')
      const done: Session = { id: 'p', name: '', start: 1000, end: 2000, entries: [{ id: 'a', ex: 'BARBELL_BENCH_PRESS', unit: 'lb', sets: [{ ...set(w, 10), id: 'a1' }] }] }
      sessions.value = [done]
      expect(newEntry('BARBELL_BENCH_PRESS').unit).toBe('lb')
      expect('unit' in newEntry('BARBELL_SQUAT')).toBe(false)
      expect(loggedIn(done.entries[0], 'metric')).toBe('imperial')
      expect(loggedIn({ unit: 'kg' }, 'imperial')).toBe('metric')
      expect(loggedIn({}, 'imperial')).toBe('imperial')
      expect([fmtWeight(w, loggedIn(done.entries[0], 'metric')), fmtWeight(w, 'metric')]).toEqual(['135', '61.2'])
      // the volume and the text for Strava don't know about it
      expect(sessionTotals(done).volume).toBeCloseTo(612.35, 1)
      expect(stravaExport(done, get, { units: 'metric', warmups: false }).text).toContain('61.2 kg')
    } finally {
      library.value = []
      sessions.value = []
    }
  })

  it('counts both dumbbells in volume and compares loads for records', () => {
    library.value = lib
    try {
      expect(loadFactor({ ex: 'DUMBBELL_BENCH_PRESS' })).toBe(2)
      expect(loadFactor({ ex: 'DUMBBELL_BENCH_PRESS', both: true })).toBe(1)
      expect(loadFactor({ ex: 'BARBELL_BENCH_PRESS' })).toBe(1)
      // 30 kg per dumbbell, then the same 60 kg logged for both, then 64 for both
      const per: Session = { id: 'p1', name: '', start: 1000, end: 2000, entries: [{ id: 'a', ex: 'DUMBBELL_BENCH_PRESS', sets: [{ ...set(30, 10), id: 'a1' }, set(30, 8)] }] }
      const both: Session = {
        id: 'p2',
        name: '',
        start: 3000,
        end: 4000,
        entries: [{ id: 'b', ex: 'DUMBBELL_BENCH_PRESS', both: true, sets: [{ ...set(60, 10), id: 'b1' }, { ...set(64, 8), id: 'b2' }] }],
      }
      expect(sessionTotals(per).volume).toBe((300 + 240) * 2)
      expect(sessionTotals(both).volume).toBe(600 + 512)
      const recs = recordSets([per, both], byId)
      expect(recs.has('b1')).toBe(false)
      expect(recs.get('b2')).toEqual(['e1rm', 'weight'])
      const [h2, h1] = exerciseHistory('DUMBBELL_BENCH_PRESS', [per, both])
      expect(h1.best.weight).toBe(60)
      expect(h2.best.weight).toBe(64)
      expect(h1.volume).toBe(1080)
      // last time's sets come as logged, with how they were logged
      expect(lastPerformance('DUMBBELL_BENCH_PRESS', [per, both])).toMatchObject({ k: 1, both: true })
      expect(lastPerformance('DUMBBELL_BENCH_PRESS', [per])).toMatchObject({ k: 2, sets: [{ w: 30 }, { w: 30 }] })
      expect(lastPerformance('DUMBBELL_BENCH_PRESS', [per])).not.toHaveProperty('unit')
    } finally {
      library.value = []
    }
  })
})

describe('Strava description', () => {
  const day: Session = {
    id: 'd1',
    name: 'Push day',
    start: 0,
    end: 65 * 60_000,
    note: 'Felt strong',
    entries: [
      {
        id: 'e1',
        ex: 'BARBELL_BENCH_PRESS',
        note: 'Paused reps',
        sets: [set(40, 10, 'w'), { ...set(60, 8), id: 'r1', rpe: 8 }, { ...set(60, 6), type: 'f', rpe: 10 }, { ...set(40, 12), type: 'd', note: 'fast' }],
      },
      { id: 'e2', ex: 'DUMBBELL_BENCH_PRESS', ss: 'x', sets: [set(20, 10)] },
      { id: 'e3', ex: 'LATERAL_RAISE_GENERIC', ss: 'x', both: true, sets: [set(16, 12)] },
    ],
  }
  const opts = { getEx: get, units: 'metric' as const, lang: 'en' as const, records: new Map([['r1', ['weight' as const]]]), equivalent: "That's the weight of 2 Harambes", appUrl: 'example.org' }

  it('tells warm-ups from working sets, with effort, records and notes', () => {
    library.value = lib
    try {
      const text = stravaDescription(day, opts)
      const lines = text.split('\n')
      expect(lines[0]).toBe('Push day · 1 h 5 min · 5 sets · 2,312 kg lifted')
      expect(lines[1]).toBe('Effort: average RPE 9, hardest 10 · 1 set to failure')
      expect(lines[2]).toBe('🏆 New records: 1')
      expect(text).toContain('Barbell Bench Press\nWarm-up: 40 kg × 10\nSet 1: 60 kg × 8 · RPE 8 · 🏆 Heaviest\nSet 2: 60 kg × 6 · to failure · RPE 10\nSet 3: 40 kg × 12 · drop set · “fast”\nNote: Paused reps')
      expect(text).toContain('Dumbbell Bench Press · per dumbbell · superset A\nSet 1: 20 kg × 10')
      expect(text).toContain('Lateral Raise · both dumbbells · superset A')
      expect(text.endsWith("Note: Felt strong\nThat's the weight of 2 Harambes.\nLogged with Amethyst · example.org")).toBe(true)
    } finally {
      library.value = []
    }
  })

  it('follows the app language', () => {
    uiLang.value = 'es'
    try {
      const text = stravaDescription(day, { ...opts, lang: 'es', equivalent: undefined, appUrl: undefined })
      expect(text.split('\n')[1]).toBe('Esfuerzo: RPE promedio 9, máximo 10 · 1 serie al fallo')
      expect(text).toContain('Calentamiento: 40 kg × 10\nSerie 1: 60 kg × 8')
      expect(text).toContain('Press de banca con barra')
    } finally {
      uiLang.value = 'en'
    }
  })
})

describe('units and inputs', () => {
  it('parses decimals with comma or dot', () => {
    expect(parseNum('62,5')).toBe(62.5)
    expect(parseNum(' 80 ')).toBe(80)
    expect(parseNum('x')).toBeUndefined()
  })
  it('round-trips pounds', () => {
    expect(fmtWeight(toKg(135, 'imperial'), 'imperial')).toBe('135')
  })
  it('parses durations', () => {
    expect(parseDuration('1:30')).toBe(90)
    expect(parseDuration('45')).toBe(45)
    expect(fmtDuration(3723)).toBe('1:02:03')
  })
})
