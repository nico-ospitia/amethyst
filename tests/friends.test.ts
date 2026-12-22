import { beforeEach, describe, expect, it } from 'vitest'
import { customExercises, exById, library } from '../src/lib/exercises'
import { asSession, bestSets, cleanName, makeBoard, readBoard, readFeed, readState, readWorkout, shareWorkout, sharedEx, sharedPair, thisWeek } from '../src/lib/friend-data'
import { formatCode, isCode, readCode, textHash } from '../src/lib/friends'
import { recordSets, sessionTotals } from '../src/lib/stats'
import type { Entry, Exercise, Session, SetEntry } from '../src/lib/types'

const ex = (id: string, en: string, o: Partial<Exercise> = {}): Exercise => ({ id, en, es: en, g: '', c: 'strength', eq: ['barbell'], pm: ['chest'], sm: ['triceps'], t: 'wr', st: en, sx: 1, ...o })
let n = 0
const set = (w: number | undefined, r: number | undefined, o: Partial<SetEntry> = {}): SetEntry => ({ id: `s${++n}`, type: 'n', w, r, done: true, ...o })
const entry = (exId: string, sets: SetEntry[], o: Partial<Entry> = {}): Entry => ({ id: `e${++n}`, ex: exId, sets, ...o })
const DAY = 86_400_000
// a Wednesday, at noon
const NOW = new Date(2026, 0, 14, 12).getTime()
const workout = (id: string, daysAgo: number, entries: Entry[], o: Partial<Session> = {}): Session => ({ id, name: 'Push', start: NOW - daysAgo * DAY, end: NOW - daysAgo * DAY + 3_600_000, entries, ...o })

beforeEach(() => {
  library.value = [ex('BENCH', 'Bench Press'), ex('DB_CURL', 'Dumbbell Curl', { eq: ['dumbbell'], pm: ['biceps'], sm: [] }), ex('PLANK', 'Plank', { t: 'time', eq: ['body only'], pm: ['abdominals'], sm: [] })]
  customExercises.value = [ex('mine-1', 'Secret Curl', { es: 'Curl secreto', custom: true, st: 'Other', pm: ['biceps'], sm: [], g: 'Arms' })]
})

describe('what is shared', () => {
  const s = () =>
    workout(
      'w1',
      0,
      [
        entry('BENCH', [set(40, 10, { type: 'w' }), set(80, 8, { rpe: 9, note: 'left shoulder hurt' }), set(80, 7, { done: false })], { note: 'private note', ss: 'x9' }),
        entry('DB_CURL', [set(20, 10)], { ss: 'x9' }),
        entry('mine-1', [set(30, 12, { type: 'd' })], { both: true }),
        entry('PLANK', [set(undefined, undefined, { t: 60, done: false })]),
      ],
      { note: 'bad day', tags: ['With Ana'] },
    )

  it('is only the done sets: no notes, no tags, no effort, nothing else', () => {
    const w = s()
    const out = shareWorkout(w, new Map([[w.entries[0].sets[1].id, ['weight']]]), exById.value)
    expect(out).toEqual({
      v: 1,
      name: 'Push',
      start: w.start,
      end: w.end,
      sets: 3,
      volume: 40 * 10 + 80 * 8 + 20 * 2 * 10 + 30 * 12,
      entries: [
        { ex: 'BENCH', ss: '1', sets: [{ w: 40, r: 10, y: 'w' }, { w: 80, r: 8, rec: ['weight'] }] },
        { ex: 'DB_CURL', ss: '1', sets: [{ w: 20, r: 10 }] },
        { ex: 'mine-1', both: true, own: { en: 'Secret Curl', es: 'Curl secreto', g: 'Arms', eq: ['barbell'], pm: ['biceps'], sm: [], t: 'wr' }, sets: [{ w: 30, r: 12, y: 'd' }] },
      ],
    })
    const text = JSON.stringify(out)
    for (const secret of ['hurt', 'private', 'bad day', 'Ana', 'rpe', 'note', 'tags']) expect(text).not.toContain(secret)
  })

  it('gives the same totals back, also in an app with other exercises', () => {
    const w = s()
    const records = recordSets([w], exById.value)
    const sent = JSON.parse(JSON.stringify(shareWorkout(w, records, exById.value)))
    // the friend's phone: my own exercise isn't there, but one with the same id is
    customExercises.value = [ex('mine-1', 'Not that one', { custom: true })]
    const got = readWorkout(sent)!
    const back = asSession(got, 'x', exById.value)
    expect(sessionTotals(back.s)).toMatchObject({ sets: got.sets })
    expect(got.volume).toBe(sent.volume)
    expect(back.s.entries.map((e) => back.exercises.get(e.ex)!.en)).toEqual(['Bench Press', 'Dumbbell Curl', 'Secret Curl'])
    expect(back.s.entries.map((e) => e.ss)).toEqual(['1', '1', undefined])
    expect(sharedPair(got.entries[1], exById.value)).toBe('dumbbell')
    expect(sharedEx({ ex: 'NEW_STRAVA_THING' }, exById.value).en).toBe('New Strava Thing')
  })

  it('makes a board: this week, the streak, all workouts and the best sets', () => {
    const list = [
      workout('a', 1, [entry('BENCH', [set(80, 8)])]),
      workout('b', 8, [entry('BENCH', [set(90, 3), set(100, 1, { type: 'w' })]), entry('DB_CURL', [set(20, 10)])]),
      workout('c', 15, [entry('BENCH', [set(80, 8)]), entry('DB_CURL', [set(40, 10)], { both: true })]),
      { ...workout('d', 0, [entry('BENCH', [set(200, 1)])]), end: undefined },
    ]
    const b = makeBoard(list, exById.value, NOW)
    expect(b).toMatchObject({ v: 1, week: '2026-01-12', workouts: 1, sets: 1, streak: 3, total: 3 })
    // 80 × 8 is worth more than 90 × 3, and it was first done in c; a warm-up or a workout in progress don't count
    expect(b.marks.find((m) => m.ex === 'BENCH')).toEqual({ ex: 'BENCH', set: { w: 80, r: 8 }, at: list[2].start })
    // 40 for both is the same load as 20 each: the first one stays
    expect(b.marks.find((m) => m.ex === 'DB_CURL')).toEqual({ ex: 'DB_CURL', both: true, set: { w: 40, r: 10 }, at: list[2].start })
    expect(bestSets(list, exById.value).get('DB_CURL')!.k).toBe(1)
  })

  it("doesn't take last week's numbers for this week's", () => {
    const b = { ...readBoard({ week: '2026-01-05', workouts: 4, sets: 60, streak: 7, total: 90, marks: [] })! }
    expect(thisWeek(b, NOW)).toEqual({ workouts: 0, sets: 0, streak: 7 })
    expect(thisWeek({ ...b, workouts: 0 }, NOW).streak).toBe(0)
    expect(thisWeek({ ...b, week: '2025-12-29' }, NOW).streak).toBe(0)
    expect(thisWeek({ ...b, week: '2026-01-12' }, NOW)).toMatchObject({ workouts: 4, sets: 60, streak: 7 })
    expect(thisWeek(null, NOW)).toEqual({ workouts: 0, sets: 0, streak: 0 })
  })
})

describe('what others share', () => {
  it('is checked and cut to size', () => {
    expect(readWorkout(null)).toBeNull()
    expect(readWorkout({ start: 5, entries: [] })).toBeNull()
    expect(readWorkout({ start: 'x', entries: [{ ex: 'BENCH', sets: [{ w: 1 }] }] })).toBeNull()
    const w = readWorkout({
      name: ['<b>'],
      start: NOW,
      end: NOW - 5,
      sets: 1e99,
      volume: -4,
      entries: [{ ex: 'BENCH', ss: 4, both: 'yes', sets: [{ w: -5, r: '8', t: NaN, d: 1e99, y: 'zz', rec: ['weight', 'hacked'] }, 7] }, { ex: {}, sets: [{ w: 1 }] }, 'nope', { ex: 'BENCH', sets: 'x' }],
    })!
    expect(w).toEqual({ v: 1, name: '', start: NOW, end: NOW, sets: 0, volume: 0, entries: [{ ex: 'BENCH', sets: [{ rec: ['weight'] }, {}] }] })
    const long = readWorkout({ name: 'x'.repeat(500), start: NOW, entries: Array.from({ length: 500 }, () => ({ ex: 'A', sets: Array.from({ length: 500 }, () => ({ r: 1 })) })) })!
    expect([long.name.length, long.entries.length, long.entries[0].sets.length]).toEqual([80, 60, 60])
    expect(readFeed([{ person: 1, id: 'a', data: { start: NOW, entries: [{ ex: 'A', sets: [{}] }] } }, { person: '1', id: 'b', data: {} }, null])).toHaveLength(1)
    expect(readFeed('nope')).toEqual([])
    expect(readBoard({ week: '<script>', marks: [{ ex: 'A', set: { w: 5, r: 5 }, at: NOW }, 3] })).toMatchObject({ week: '', total: 0, marks: [{ ex: 'A', set: { w: 5, r: 5 }, at: NOW }] })
  })

  it('reads the state, with looks and names that are safe to show', () => {
    const st = readState({
      me: { code: 'K7QM2XTP', name: 'Eva', sharing: true, shared: 12 },
      friends: [{ id: 3, name: ' Leo\u202E \n x ', look: { sex: 'female', avatar: { hair: 'nope', hairColor: 'red;x', outfitColor: '#ABCDEF' } }, since: '2026-01-02T03:04:05Z', sharing: true, board: null }, { name: 'no id' }],
      asked_me: 'x',
    })
    expect(st.me).toEqual({ code: 'K7QM2XTP', name: 'Eva', sharing: true })
    expect([st.shared, st.askedMe, st.iAsked]).toEqual([12, [], []])
    expect(st.friends).toEqual([
      { id: 3, name: 'Leo x', since: Date.UTC(2026, 0, 2, 3, 4, 5), sharing: true, board: null, look: { sex: 'f', outfit: 'shorts', outfitColor: '#abcdef', hair: 'ponytail', hairColor: '#3d2618' } },
    ])
    expect(cleanName('👩‍🔬 Zoé')).toBe('👩‍🔬 Zoé')
    expect(cleanName('x'.repeat(99))).toHaveLength(30)
  })
})

describe('friend codes', () => {
  it('reads a code however it comes', () => {
    for (const t of ['K7QM2XTP', 'k7qm-2xtp', ' K7QM 2XTP ', 'Add me on Amethyst with my code K7QM-2XTP', 'Agrégame: K7QM-2XTP.', 'https://nico-ospitia.github.io/amethyst/#/friends/K7QM2XTP', 'Add me with my code K7QM-2XTP: https://nico-ospitia.github.io/amethyst/#/friends/K7QM2XTP'])
      expect(readCode(t), t).toBe('K7QM2XTP')
    // O for 0, I and L for 1
    expect(readCode('koqm-ilxp')).toBe('K0QM11XP')
    expect(readCode('K7QM')).toBe('K7QM')
    expect(formatCode('K7QM2XTP')).toBe('K7QM-2XTP')
    expect(['K7QM2XTP', 'K7QM2XT', 'K7QM2XTPA', 'K7QM2XTU', ''].map(isCode)).toEqual([true, false, false, false, false])
  })
  it('tells texts apart', () => {
    expect(new Set(Array.from({ length: 5000 }, (_, i) => textHash(`{"w":${i}}`))).size).toBe(5000)
    expect(textHash('a')).toBe(textHash('a'))
  })
})
