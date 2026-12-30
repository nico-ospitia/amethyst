import { beforeEach, describe, expect, it } from 'vitest'
import { customExercises, exById, library } from '../src/lib/exercises'
import { asSession, bestSets, breaksName, cleanName, isName, makeBoard, readBoard, readFeed, readState, readWorkout, shareWorkout, sharedEx, sharedPair, theirRoutine, thisWeek, tidyName } from '../src/lib/friend-data'
import { at, isFriendName, readFriend, textHash } from '../src/lib/friends'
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
        entry('mine-1', [set(30, 12, { type: 'd' })], { both: true, unit: 'lb' }),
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
      asked_me: [{ id: 4, username: 'zoe', name: 'Zoe', at: '2026-01-02T03:04:05Z' }, { id: 5, username: '<img>', name: 'Sam', at: '2026-01-02T03:04:05Z' }],
      i_asked: 'x',
    })
    expect(st.me).toEqual({ name: 'Eva', sharing: true })
    expect([st.shared, st.askedMe.map((p) => p.username), st.iAsked]).toEqual([12, ['zoe', undefined], []])
    expect(st.friends).toEqual([
      { id: 3, name: 'Leo x', since: Date.UTC(2026, 0, 2, 3, 4, 5), sharing: true, board: null, look: { sex: 'f', skinColor: '#c8977a', outfit: 'shorts', outfitColor: '#abcdef', hair: 'ponytail', hairColor: '#3d2618' } },
    ])
    expect(cleanName('👩‍🔬 Zoé')).toBe('👩‍🔬 Zoé')
    expect(cleanName('x'.repeat(99))).toHaveLength(30)
  })
})

describe("a friend's workout as a routine", () => {
  const own = (en: string, o: object = {}) => ({ en, es: en, g: '', eq: [], pm: [], sm: [], t: 'wr', ...o })
  const read = (entries: object[]) => readWorkout({ name: 'Pull', start: NOW, end: NOW + 5, entries })!

  it('keeps the exercises, how many sets and what goes together, and none of their numbers', () => {
    const w = read([
      { ex: 'BENCH', ss: '1', sets: [{ w: 40, r: 10, y: 'w' }, { w: 80, r: 8, rec: ['weight'] }, { w: 80, r: 7, y: 'f' }] },
      { ex: 'DB_CURL', ss: '1', both: true, sets: [{ w: 20, r: 10 }] },
      { ex: 'PLANK', sets: [{ t: 60 }] },
    ])
    const { routine, made, left } = theirRoutine(w, 'Pull (Leo)', exById.value)
    expect(routine).toMatchObject({ name: 'Pull (Leo)', items: [{ ex: 'BENCH', sets: 2 }, { ex: 'DB_CURL', sets: 1 }, { ex: 'PLANK', sets: 1 }] })
    expect(routine.items[0].ss).toBeTruthy()
    expect(routine.items.map((x) => x.ss === routine.items[0].ss)).toEqual([true, true, false])
    expect(new Set([routine.id, ...routine.items.map((x) => x.id)]).size).toBe(4)
    const kept = JSON.parse(JSON.stringify(routine))
    expect([Object.keys(kept).sort(), [...new Set(kept.items.flatMap(Object.keys))].sort()]).toEqual([['created', 'id', 'items', 'name', 'updated'], ['ex', 'id', 'sets', 'ss']])
    expect([made, left]).toEqual([[], []])
  })

  it('turns what they made up into mine: the one with that name, or a new one', () => {
    const w = read([
      // the same id as one of mine doesn't make it the same exercise
      { ex: 'mine-1', own: own('Cable Y Raise', { es: 'Elevación en Y', pm: ['side delts', '<b>'], eq: ['cable', 'constructor'], g: 'nope', t: 'reps' }), sets: [{ r: 12 }] },
      { ex: 'c:1', own: own('SECRET  curl', { pm: ['chest'] }), sets: [{ w: 10, r: 12 }] },
      { ex: 'c:2', own: own('cable y-raise'), sets: [{ r: 10 }, { r: 9 }] },
      { ex: 'c:3', own: own('懸垂'), sets: [{ r: 5 }] },
      { ex: 'c:4', own: own('腕立て'), sets: [{ r: 5 }] },
    ])
    const { routine, made, left } = theirRoutine(w, 'x', exById.value)
    expect(made).toMatchObject([
      { en: 'Cable Y Raise', es: 'Elevación en Y', g: 'Total Body', c: 'strength', eq: ['cable'], pm: ['side delts'], sm: [], t: 'reps', custom: true, sx: 0 },
      { en: '懸垂', eq: ['bodyweight'], pm: ['full body'] },
      { en: '腕立て' },
    ])
    expect(made.every((x) => x.id.startsWith('c:') && !exById.value.has(x.id))).toBe(true)
    expect(routine.items.map((x) => x.ex)).toEqual([made[0].id, 'mine-1', made[0].id, made[1].id, made[2].id])
    expect(left).toEqual([])
    // once they are mine, the next workout with them uses those
    customExercises.value = [...made, ...customExercises.value]
    const again = theirRoutine(w, 'x', exById.value)
    expect(again.made).toEqual([])
    expect(again.routine.items.map((x) => x.ex)).toEqual(routine.items.map((x) => x.ex))
  })

  it("leaves out what this version of the app doesn't have", () => {
    const { routine, left } = theirRoutine(read([{ ex: 'NEW_THING', sets: [{ r: 5 }] }, { ex: 'BENCH', sets: [{ r: 5 }] }]), 'x', exById.value)
    expect(routine.items.map((x) => x.ex)).toEqual(['BENCH'])
    expect(left.map((x) => x.en)).toEqual(['New Thing'])
  })
})

describe('usernames and names', () => {
  it('reads a username however it comes', () => {
    const link = 'https://nico-ospitia.github.io/amethyst/#/friends/'
    for (const t of ['ana.p', '@ana.p', ' Ana.P ', "Add me on Amethyst, I'm @ana.p", 'Agrégame en Amethyst, soy @ana.p.', `${link}ana.p`, `Add me on Amethyst, I'm @ana.p: ${link}ana.p`]) expect(readFriend(t), t).toBe('ana.p')
    expect(['ana.p', 'a_1-b', 'ab', 'ana..p', '1ana', 'ana!', ''].map(isFriendName)).toEqual([true, true, false, false, false, false, false])
    expect(at('ana.p')).toBe('@ana.p')
  })
  it('still reads the codes of the invitations from before', () => {
    for (const t of ['K7QM2XTP', 'K7QM-2XTP', 'https://nico-ospitia.github.io/amethyst/#/friends/K7QM2XTP', 'Add me on Amethyst with my code K7QM-2XTP: https://nico-ospitia.github.io/amethyst/#/friends/K7QM2XTP'])
      expect(readFriend(t), t).toBe('K7QM2XTP')
    expect(isFriendName('K7QM2XTP')).toBe(true)
    expect(at('K7QM2XTP')).toBe('K7QM-2XTP')
  })
  it('takes names, not anything', () => {
    for (const v of ['Ana', 'José María', 'Ana-Lu', "D'Angelo", 'Zoë 2', 'Leo F.', 'Ñu']) expect([v, isName(v), breaksName(v)]).toEqual([v, true, false])
    // it isn't one yet, but it can still be
    for (const v of ['', 'A', 'Ana-', 'Ana ']) expect([v, isName(v), breaksName(v)]).toEqual([v, false, false])
    for (const v of ['Ana 💪', '<b>', '2pac', '-Ana', 'Ana_', '安娜']) expect([v, isName(v), breaksName(v)]).toEqual([v, false, true])
    expect(tidyName('  D’Angelo \n  Jose\u0301 ')).toBe("D'Angelo José")
  })
  it('tells texts apart', () => {
    expect(new Set(Array.from({ length: 5000 }, (_, i) => textHash(`{"w":${i}}`))).size).toBe(5000)
    expect(textHash('a')).toBe(textHash('a'))
  })
})
