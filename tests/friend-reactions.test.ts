import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as db from '../src/lib/db'
import { type FriendWorkout, REACTION_KINDS, readReactions } from '../src/lib/friend-data'
import { friendNews, friends, friendsStatus, isNewReaction, markSeen, react, reactionsTo, refreshFriends, startFriends } from '../src/lib/friends'
import { sessions } from '../src/lib/state'

const LEO = 7
const ANA = 8
const DAY = 86_400_000
const f = (id: string): FriendWorkout => ({ person: LEO, id, w: { v: 1, name: 'Push', start: 1, end: 2, sets: 1, volume: 0, entries: [] } })
const person = (id: number, name: string) => ({ id, name, look: {}, since: '2026-01-01T00:00:00Z', sharing: true, board: null })

describe('reactions', () => {
  /** What the server has of mine, and what it answers. */
  let there: Record<string, string>
  let toMe: object[]
  let asked: string[]
  /** Each call waits for its turn while there is something here. */
  let gate: Promise<unknown> | undefined
  let fails: string | undefined
  const server = async (fn: string, args: Record<string, unknown>) => {
    asked.push(fn)
    // what a query sees is what there is when it starts
    const seen = { ...there }
    if (gate) await gate
    if (fn === 'react') {
      if (fails) return [400, { message: fails }]
      const key = `${args.p_person}/${args.p_workout}`
      if (args.p_kind) there[key] = args.p_kind as string
      else delete there[key]
      return [204, null]
    }
    if (fn === 'reactions') return fails ? [404, { message: 'Could not find the function' }] : [200, { to_me: toMe, mine: Object.entries(seen).map(([k, kind]) => ({ person: Number(k.split('/')[0]), workout: k.split('/')[1], kind })) }]
    if (fn === 'state') return [200, { me: { code: 'K7QM2XTP', name: 'Eva', sharing: false, shared: 0 }, friends: [person(LEO, 'Leo'), person(ANA, 'Ana')], asked_me: [], i_asked: [] }]
    return [200, []]
  }

  beforeAll(async () => {
    await db.initStorage() // no IndexedDB in Node: in-memory storage
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const [status, body] = (await server(url.split('/rpc/amethyst_friends_')[1], JSON.parse(init.body as string))) as [number, unknown]
      return new Response(status === 204 ? null : JSON.stringify(body), { status })
    })
  })
  beforeEach(async () => {
    ;[there, toMe, asked, gate, fails] = [{}, [], [], undefined, undefined]
    friends.value = { secret: 'S', me: { code: 'K7QM2XTP', name: 'Eva', sharing: false }, friends: [], askedMe: [], iAsked: [], feed: [], known: [], accepted: [], toMe: [], mine: {}, together: { me: 0, toMe: [], theirs: {}, people: [] }, passed: [] }
    sessions.value = ['mine-1', 'mine-2'].map((id) => ({ id, name: 'Legs', start: 1, end: 2, entries: [] }))
    await refreshFriends()
  })

  it('reads only what it knows', () => {
    const at = '2026-12-20T10:00:00.123456+00:00'
    expect(
      readReactions({
        to_me: [{ who: LEO, workout: 'a', kind: 'fire', at }, { who: LEO, workout: 'a', kind: 'constructor', at }, { who: '7', workout: 'a', kind: 'fire', at }, { who: LEO, workout: ['a'], kind: 'fire', at }, { who: LEO, workout: 'a', kind: 'fire', at: 'x' }, null],
        mine: [{ person: LEO, workout: 'b', kind: 'love' }, { person: LEO, workout: 'c', kind: 'toString' }, { person: LEO, workout: '__proto__', kind: 'wow' }, 5],
      }),
    ).toEqual({ toMe: [{ who: LEO, workout: 'a', kind: 'melting', at: Date.UTC(2026, 11, 20, 10, 0, 0, 123) }], mine: { '7/b': 'dead', '7/__proto__': 'natty' } })
    for (const nothing of [null, undefined, 'x', [], { to_me: 'x', mine: {} }]) expect(readReactions(nothing)).toEqual({ toMe: [], mine: {} })
  })

  it('shows mine at once, changes it, and takes it back with the same one', async () => {
    let open = () => {}
    gate = new Promise<void>((r) => (open = r))
    const first = react(f('a'), 'melting')
    expect(friends.value.mine).toEqual({ '7/a': 'melting' })
    expect(there).toEqual({})
    open()
    await first
    expect(there).toEqual({ '7/a': 'melting' })
    await react(f('a'), 'scream')
    expect([friends.value.mine, there]).toEqual([{ '7/a': 'scream' }, { '7/a': 'scream' }])
    await react(f('a'), 'scream')
    expect([friends.value.mine, there]).toEqual([{}, {}])
    // it stays on the phone, to be there without a connection
    await react(f('b'), 'dead')
    expect((await db.getKV<{ mine: object }>('friends'))!.mine).toEqual({ '7/b': 'dead' })
  })

  it('goes back to what there was when it does not get through', async () => {
    await react(f('a'), 'melting')
    fails = 'no_such_workout'
    await expect(react(f('a'), 'scream')).rejects.toMatchObject({ code: 'no_such_workout' })
    expect(friends.value.mine).toEqual({ '7/a': 'melting' })
    await expect(react(f('b'), 'scream')).rejects.toBeTruthy()
    expect(friends.value.mine).toEqual({ '7/a': 'melting' })
  })

  it('leaves the last of several quick taps, whatever happens to the others', async () => {
    await Promise.all([react(f('a'), 'melting'), react(f('a'), 'scream'), react(f('a'), 'natty'), react(f('b'), 'dead')])
    expect([friends.value.mine, there]).toEqual([{ '7/a': 'natty', '7/b': 'dead' }, { '7/a': 'natty', '7/b': 'dead' }])
    // none of them gets through: back to what the server has, not to one it never had
    fails = 'x'
    expect((await Promise.allSettled([react(f('a'), 'melting'), react(f('a'), 'scream')])).map((r) => r.status)).toEqual(['rejected', 'rejected'])
    expect(friends.value.mine).toEqual({ '7/a': 'natty', '7/b': 'dead' })
  })

  it('takes what the server has, but not over a tap it had not heard of', async () => {
    there['7/z'] = 'gorilla'
    await refreshFriends()
    expect(friends.value.mine).toEqual({ '7/z': 'gorilla' })
    let open = () => {}
    gate = new Promise<void>((r) => (open = r))
    const asking = refreshFriends()
    const tap = react(f('a'), 'melting')
    open()
    await Promise.all([asking, tap])
    expect(friends.value.mine).toEqual({ '7/z': 'gorilla', '7/a': 'melting' })
    // …nor when the tap was still on its way
    gate = new Promise<void>((r) => (open = r))
    const [tap2, asking2] = [react(f('a'), 'scream'), refreshFriends()]
    open()
    await Promise.all([asking2, tap2])
    expect([friends.value.mine['7/a'], there['7/a']]).toEqual(['scream', 'scream'])
  })

  it('shows the ones an earlier version kept as the new ones they are most like', async () => {
    const at = Date.UTC(2026, 11, 20)
    const toMe = ['strong', 'fire', 'clap', 'wow', 'love', 'vomit', 'nonsense'].map((kind, i) => ({ who: LEO, workout: `w${i}`, kind, at }))
    const { together: _, passed: __, ...before } = friends.value
    await db.setKV('friends', { ...before, toMe, mine: { '7/a': 'fire', '7/b': 'egolift', '7/c': 'nonsense' } })
    vi.stubGlobal('addEventListener', () => {})
    vi.stubGlobal('document', { addEventListener: () => {} })
    await startFriends()
    expect(friends.value.toMe.map((r) => r.kind)).toEqual(['gorilla', 'melting', 'scream', 'natty', 'dead', 'vomit'])
    expect(friends.value.mine).toEqual({ '7/a': 'melting', '7/b': 'egolift' })
    // that version didn't know who was at a workout
    expect([friends.value.together.toMe, friends.value.passed]).toEqual([[], []])
    // the words fit what the server takes (friends.sql)
    for (const kind of REACTION_KINDS) expect(kind).toMatch(/^[a-z]{2,12}$/)
  })

  it('goes on without them if the server does not know them yet', async () => {
    fails = 'x'
    toMe = [{ who: LEO, workout: 'mine-1', kind: 'melting', at: new Date().toISOString() }]
    await refreshFriends()
    expect([friendsStatus.value, friends.value.friends.length, friends.value.toMe]).toEqual(['idle', 2, []])
  })

  it('makes news of the ones to workouts on this phone, until they are seen', async () => {
    const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()
    toMe = [
      { who: ANA, workout: 'mine-1', kind: 'dead', at: ago(0) },
      { who: LEO, workout: 'mine-1', kind: 'melting', at: ago(1) },
      { who: LEO, workout: 'deleted here', kind: 'melting', at: ago(1) },
      { who: 99, workout: 'mine-1', kind: 'melting', at: ago(1) },
      { who: LEO, workout: 'mine-2', kind: 'scream', at: ago(20) },
    ]
    await refreshFriends()
    expect([...reactionsTo.value].map(([id, all]) => [id, all.map((r) => `${r.p.name} ${r.kind}`)])).toEqual([['mine-1', ['Ana dead', 'Leo melting']], ['mine-2', ['Leo scream']]])
    expect(friendNews.value).toBe(2)
    markSeen()
    expect(friendNews.value).toBe(0)
    toMe = [{ who: LEO, workout: 'mine-2', kind: 'natty', at: new Date(Date.now() + 5).toISOString() }, ...toMe.slice(0, 2)]
    await refreshFriends()
    expect(friendNews.value).toBe(1)
    expect([...reactionsTo.value.values()].flat().filter((r) => isNewReaction(r, friends.value.reactionsSeen)).map((r) => r.kind)).toEqual(['natty'])
  })
})
