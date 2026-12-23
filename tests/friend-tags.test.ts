import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { bodyState } from '../src/lib/body-state'
import * as db from '../src/lib/db'
import { customExercises, exById, library } from '../src/lib/exercises'
import { type FriendWorkout, readTags, type SharedWorkout } from '../src/lib/friend-data'
import { copyWorkout, friendNews, friends, matesAt, matesOf, mineOf, passOn, refreshFriends, shareNow, taggedIn, tagPartners, untagMe } from '../src/lib/friends'
import { activeSession, editSession, history, routines, sessions } from '../src/lib/state'
import type { Exercise, Session } from '../src/lib/types'
import { discardCopy, saveCopy } from '../src/lib/workout'

const [ME, LEO, ANA, ZOE] = [5, 7, 8, 99]
const HOUR = 3_600_000
const START = Date.now() - 5 * HOUR
const ex = (id: string, en: string, o: Partial<Exercise> = {}): Exercise => ({ id, en, es: en, g: 'Chest', c: 'strength', eq: ['barbell'], pm: ['chest'], sm: [], t: 'wr', st: en, sx: 1, ...o })
const own = { en: 'Garage Press', es: 'Press del garaje', g: 'Chest', eq: ['barbell'], pm: ['chest'], sm: [], t: 'wr' as const }
const theirs: SharedWorkout = {
  v: 1,
  name: 'Push',
  start: START,
  end: START + HOUR,
  sets: 3,
  volume: 1000,
  entries: [
    { ex: 'BENCH', ss: '1', sets: [{ w: 40, r: 10, y: 'w' }, { w: 100, r: 5, rec: ['weight'] }] },
    { ex: 'c:theirs', own, ss: '1', sets: [{ w: 60, r: 8 }] },
    { ex: 'FROM_THE_FUTURE', sets: [{ r: 8 }] },
  ],
}
const f = (id = 'w1', w: Partial<SharedWorkout> = {}): FriendWorkout => ({ person: LEO, id, w: { ...theirs, ...w } })
const at = (days = 0) => new Date(Date.now() - days * 24 * HOUR).toISOString()
const told = (t: FriendWorkout, when = at()) => ({ person: t.person, id: t.id, at: when, data: t.w })
const person = (id: number, name: string) => ({ id, name, look: {}, since: '2026-01-01T00:00:00Z', sharing: true, board: null })
const mine = (id: string, o: Partial<Session> = {}): Session => ({ id, name: 'Legs', start: START, end: START + HOUR, entries: [{ id: `${id}-e`, ex: 'BENCH', sets: [{ id: `${id}-s`, type: 'n', w: 80, r: 5, done: true }] }], ...o })

describe('who was there', () => {
  /** What the server says, and what it was told. */
  let answer: Record<string, unknown>
  let calls: [string, Record<string, unknown>][]
  let refuses: string | undefined
  /** What happens while this one is on its way. */
  let during: [string, () => void] | undefined
  let sharing: boolean
  let pals: object[]
  const sent = () => calls.filter(([fn]) => fn === 'tag').map(([, args]) => args.p_tags)

  beforeAll(async () => {
    await db.initStorage() // no IndexedDB in Node: in-memory storage
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const fn = url.split('/rpc/amethyst_friends_')[1]
      const args = JSON.parse(init.body as string)
      calls.push([fn, args])
      if (fn === during?.[0]) during[1]()
      if (fn === refuses) return new Response(JSON.stringify({ message: 'nope' }), { status: 400 })
      if (fn === 'state') return new Response(JSON.stringify({ me: { code: 'K7QM2XTP', name: 'Eva', sharing, shared: Object.keys(friends.value.sent?.workouts ?? {}).length }, friends: pals, asked_me: [], i_asked: [] }))
      if (fn === 'tags') return new Response(JSON.stringify({ me: ME, to_me: [], theirs: [], people: [], off: [], ...answer }))
      if (fn === 'reactions') return new Response(JSON.stringify({ to_me: [], mine: [] }))
      if (fn === 'feed' || fn === 'photos') return new Response('[]')
      return new Response(null, { status: 204 })
    })
  })
  beforeEach(async () => {
    ;[answer, calls, refuses, during, sharing] = [{}, [], undefined, undefined, true]
    pals = [person(LEO, 'Leo'), person(ANA, 'Ana')]
    library.value = [ex('BENCH', 'Bench Press'), ex('SQUAT', 'Squat')]
    customExercises.value = []
    sessions.value = []
    routines.value = []
    friends.value = { secret: 'S', me: { code: 'K7QM2XTP', name: 'Eva', sharing: true }, friends: [], askedMe: [], iAsked: [], feed: [], known: [], accepted: [], toMe: [], mine: {}, together: { me: 0, toMe: [], theirs: {}, people: [] }, passed: [] }
    await refreshFriends()
    calls = []
  })

  it('reads only what it knows', () => {
    const when = '2026-12-20T10:00:00.123456+00:00'
    const t = readTags({
      me: ME,
      to_me: [{ person: LEO, id: 'w1', at: when, data: theirs }, { person: 'x', id: 'w1', at: when, data: theirs }, { person: LEO, id: 'w2', at: when, data: {} }, null],
      theirs: [{ person: LEO, workout: 'w1', who: [ME, ZOE, ZOE, '8', null] }, { person: LEO, workout: '__proto__', who: [ANA] }, { person: LEO, workout: 'w3', who: [] }, { person: LEO, workout: ['w4'], who: [ANA] }, 7],
      people: [{ id: ZOE, name: ' Zoe\n', look: { sex: 'female' } }, { id: 'x', name: 'Bad' }],
      off: [{ workout: 'a', who: ANA }, { workout: 5, who: ANA }, { workout: 'b', who: 'x' }],
    })
    expect(t).toMatchObject({ me: ME, theirs: { '7/w1': [ME, ZOE], '7/__proto__': [ANA] }, people: [{ id: ZOE, name: 'Zoe' }], off: [{ workout: 'a', who: ANA }] })
    expect(t.toMe.map((x) => [x.person, x.id, x.at, x.w.name])).toEqual([[LEO, 'w1', Date.UTC(2026, 11, 20, 10, 0, 0, 123), 'Push']])
    for (const nothing of [null, undefined, 'x', [], { to_me: 'x', theirs: {} }]) expect(readTags(nothing)).toEqual({ me: 0, toMe: [], theirs: {}, people: [], off: [] })
  })

  it('tells the friends who were at a workout, once it is shared, and only them', async () => {
    sessions.value = [mine('a'), mine('b', { with: [{ id: ZOE, name: 'Zoe' }, { id: LEO, name: 'Leo' }] }), mine('live', { end: undefined, with: [{ id: ANA, name: 'Ana' }] })]
    await shareNow()
    expect(sent()).toEqual([{ b: [LEO] }])
    // after the workouts, or they wouldn't be there yet; and what is sent of the workout says nothing of it
    expect(calls.map(([fn]) => fn).filter((x) => x === 'share' || x === 'tag')).toEqual(['share', 'tag'])
    expect(JSON.stringify(calls.find(([fn]) => fn === 'share'))).not.toMatch(/Zoe|with/)
    await shareNow()
    expect(sent()).toHaveLength(1)
    editSession('a', (d) => tagPartners(d, [{ id: ANA, name: 'Ana' }, { id: LEO, name: 'Leo' }]))
    editSession('b', (d) => tagPartners(d, []))
    expect(sessions.value.find((s) => s.id === 'b')).not.toHaveProperty('with')
    await shareNow()
    expect(sent()[1]).toEqual({ a: [LEO, ANA] })
    editSession('a', (d) => tagPartners(d, []))
    await shareNow()
    expect(sent()[2]).toEqual({})
    await shareNow()
    expect(sent()).toHaveLength(3)
    // by the name they have now, or the one they had
    expect(matesOf({ with: [{ id: LEO, name: 'Leonardo' }, { id: ZOE, name: 'Zoe' }] }).map((m) => [m.name, !!m.p])).toEqual([['Leo', true], ['Zoe', false]])
  })

  it('says nothing while not sharing, and goes on with the rest when it is not taken', async () => {
    friends.value = { ...friends.value, me: { ...friends.value.me!, sharing: false } }
    sessions.value = [mine('a', { with: [{ id: LEO, name: 'Leo' }] })]
    await shareNow()
    expect(calls).not.toContainEqual(['tag', expect.anything()])
    friends.value = { ...friends.value, me: { ...friends.value.me!, sharing: true } }
    refuses = 'tag'
    await shareNow()
    expect(friends.value.sent?.workouts).toHaveProperty('a')
    refuses = undefined
    await shareNow()
    expect(sent().at(-1)).toEqual({ a: [LEO] })
  })

  it('sends it all again when that is asked for halfway', async () => {
    sessions.value = [mine('a', { with: [{ id: LEO, name: 'Leo' }] })]
    during = ['tag', () => (friends.value = { ...friends.value, sent: undefined })]
    await shareNow()
    expect(friends.value.sent).toBeUndefined()
    during = undefined
    await refreshFriends()
    await shareNow()
    expect(friends.value.sent).toMatchObject({ workouts: { a: expect.any(Number) }, tags: expect.any(Number) })
    expect(sent()).toEqual([{ a: [LEO] }, { a: [LEO] }])
  })

  it('takes off a workout of mine who says they were not there', async () => {
    sessions.value = [mine('a', { with: [{ id: LEO, name: 'Leo' }, { id: ANA, name: 'Ana' }] })]
    await shareNow()
    answer = { off: [{ workout: 'a', who: LEO }, { workout: 'other', who: ANA }] }
    await refreshFriends()
    expect(sessions.value[0].with).toEqual([{ id: ANA, name: 'Ana' }])
    await shareNow()
    expect(sent().at(-1)).toEqual({ a: [ANA] })
  })

  it('gives notice of a workout I was at until I answer', async () => {
    answer = { to_me: [told(f('w1')), told(f('w2', { start: START - 48 * HOUR, end: START - 47 * HOUR })), told({ ...f('w3'), person: ZOE })], theirs: [{ person: LEO, workout: 'w1', who: [ANA, ME, ZOE] }], people: [{ id: ZOE, name: 'Zoe', look: {} }] }
    await refreshFriends()
    // (not the one of somebody who isn't my friend)
    expect([taggedIn.value.map((t) => t.id), friendNews.value]).toEqual([['w1', 'w2'], 2])
    expect(matesAt(f('w1')).map((m) => (m.me ? 'me' : m.name))).toEqual(['Ana', 'me', 'Zoe'])
    await passOn('7/w2')
    expect(taggedIn.value.map((t) => t.id)).toEqual(['w1'])
    // it stays answered
    await refreshFriends()
    expect(await db.getKV('friends')).toMatchObject({ passed: ['7/w2'], known: ['7/w2'] })
    expect(taggedIn.value.map((t) => t.id)).toEqual(['w1'])
    // one of mine at that time may be the same one; if it says he was there, it is
    sessions.value = [mine('a', { start: START + HOUR / 2, end: START + 2 * HOUR }), mine('b', { start: START + HOUR, end: START + 2 * HOUR })]
    expect(mineOf(f('w1')).same?.id).toBe('a')
    expect(taggedIn.value).toHaveLength(1)
    editSession('a', (d) => tagPartners(d, [{ id: LEO, name: 'Leo' }]))
    expect([mineOf(f('w1')).done?.id, taggedIn.value, friendNews.value]).toEqual(['a', [], 0])
  })

  it('takes me off at once', async () => {
    answer = { to_me: [told(f('w1'))], theirs: [{ person: LEO, workout: 'w1', who: [ANA, ME] }] }
    await refreshFriends()
    await untagMe(f('w1'))
    expect(calls.at(-1)).toEqual(['untag', { p_secret: 'S', p_person: LEO, p_workout: 'w1' }])
    expect([taggedIn.value, matesAt(f('w1')).map((m) => m.name)]).toEqual([[], ['Ana']])
  })

  it('copies it to be changed: until it is saved it is no workout of mine', async () => {
    answer = { to_me: [told(f('w1'))], theirs: [{ person: LEO, workout: 'w1', who: [ANA, ME, ZOE] }], people: [{ id: ZOE, name: 'Zoe', look: {} }] }
    await refreshFriends()
    const { session, left } = await copyWorkout(f('w1'))
    expect(left.map((x) => x.en)).toEqual(['From The Future'])
    const made = customExercises.value[0]
    expect(made).toMatchObject({ en: 'Garage Press', custom: true })
    const s = sessions.value[0]
    expect(s).toEqual(session)
    expect(s).toMatchObject({ name: 'Push', start: START, from: '7/w1', copy: { end: START + HOUR, made: [made.id] }, with: [{ id: LEO, name: 'Leo' }, { id: ANA, name: 'Ana' }] })
    expect(s.end).toBeUndefined()
    expect(s.entries.map((e) => [e.ex, e.sets.map((x) => [x.type, x.w, x.r, x.done])])).toEqual([['BENCH', [['w', 40, 10, true], ['n', 100, 5, true]]], [made.id, [['n', 60, 8, true]]]])
    expect(s.entries[0].ss).toBe(s.entries[1].ss)
    expect(new Set(s.entries.flatMap((e) => [e.id, ...e.sets.map((x) => x.id)])).size).toBe(5)
    // neither in progress, nor in the history, nor in how the body is, nor shared
    expect([activeSession.value, history.value]).toEqual([undefined, []])
    expect(bodyState(sessions.value, exById.value).first).toBeNull()
    await shareNow()
    expect(sent()).toEqual([{}])
    expect(friends.value.sent?.workouts).toEqual({})
    // the notice goes on, now to that copy
    expect(taggedIn.value).toHaveLength(1)
    expect(mineOf(f('w1')).copy?.id).toBe(s.id)

    editSession(s.id, (d) => {
      d.entries[0].sets[1].w = 70
      d.entries[1].sets = []
    })
    await saveCopy(s.id)
    const saved = history.value[0]
    expect(saved).toMatchObject({ id: s.id, end: START + HOUR, from: '7/w1' })
    expect(saved).not.toHaveProperty('copy')
    expect(saved.entries.map((e) => [e.ex, e.sets.map((x) => x.w)])).toEqual([['BENCH', [40, 70]]])
    // the exercise made for it isn't in it any more
    expect(customExercises.value).toEqual([])
    expect(taggedIn.value).toEqual([])
    await shareNow()
    expect(sent().at(-1)).toEqual({ [s.id]: [LEO, ANA] })
  })

  it('leaves nothing of a copy I discard, and it can be made again', async () => {
    answer = { to_me: [told(f('w1'))] }
    await refreshFriends()
    customExercises.value = [ex('c:mine', 'Garage press', { custom: true })]
    // the exercise of mine with that name is the one it takes
    const first = await copyWorkout(f('w1'))
    expect(first.session.entries[1].ex).toBe('c:mine')
    await discardCopy(first.session.id)
    expect([sessions.value, customExercises.value.map((x) => x.id), taggedIn.value.length]).toEqual([[], ['c:mine'], 1])
    customExercises.value = []
    const second = await copyWorkout(f('w1'))
    const [made] = customExercises.value
    // used meanwhile in a routine: it stays
    routines.value = [{ id: 'r', name: 'R', items: [{ id: 'i', ex: made.id, sets: 3 }], created: 0, updated: 0 }]
    await discardCopy(second.session.id)
    expect(customExercises.value).toEqual([made])
  })

  it('goes on without it if the server does not know it yet', async () => {
    answer = { to_me: [told(f('w1'))] }
    await refreshFriends()
    refuses = 'tags'
    await refreshFriends()
    expect(taggedIn.value).toHaveLength(1)
    // who is no longer a friend is gone from here
    pals = [person(ANA, 'Ana')]
    await refreshFriends()
    expect([taggedIn.value, friends.value.together.toMe]).toEqual([[], []])
  })
})
