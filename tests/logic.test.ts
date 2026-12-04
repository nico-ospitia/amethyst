import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EMPTY_FILTERS, search } from '../src/lib/exercises'
import { e1rm, exerciseHistory, recordSets, recordsBeaten, emptyBests, sessionTotals, weekStreak } from '../src/lib/stats'
import { stravaExport } from '../src/lib/strava'
import type { Exercise, Session } from '../src/lib/types'
import { fmtDuration, parseDuration, parseNum, toKg, fmtWeight } from '../src/lib/units'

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
