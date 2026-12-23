import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

/*
 * supabase/friends.sql on a real Postgres that runs inside the test, next to the backup's tables, called as the
 * browser does (the `anon` role).
 */

let db: PGlite
const secret = (n: number) => String(n).padStart(24, '0')

interface State {
  me: { code: string; name: string; look: object; sharing: boolean; shared: number }
  friends: { id: number; name: string; sharing: boolean; board: { v: number } | null }[]
  asked_me: { id: number; name: string }[]
  i_asked: { id: number; name: string }[]
  person?: number
}
type Item = { person: number; id: string; data: { n: number } }
interface Tags {
  me: number
  to_me: { person: number; id: string; at: string; data: { n: number } }[]
  theirs: { person: number; workout: string; who: number[] }[]
  people: { id: number; name: string; look: object }[]
  off: { workout: string; who: number }[]
}
interface Reactions {
  to_me: { who: number; workout: string; kind: string; at: string }[]
  mine: { person: number; workout: string; kind: string }[]
}

/** Calls a function by name, as anon. */
async function call<T = State>(fn: string, args: Record<string, unknown>): Promise<T> {
  const keys = Object.keys(args)
  const sql = `select public.amethyst_friends_${fn}(${keys.map((k, i) => `p_${k} => $${i + 1}`).join(', ')}) as r`
  const values = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]))
  await db.exec('set role anon')
  try {
    return (await db.query<{ r: T }>(sql, values)).rows[0].r
  } finally {
    await db.exec('reset role')
  }
}
const fails = (p: Promise<unknown>) => p.then(() => 'it worked', (e: Error) => e.message)
/** How many there are to one person's workouts, shown or not. */
const reactions = async (person: number) => (await db.query<{ n: number }>('select count(*)::int as n from private.friend_reactions where person = $1', [person])).rows[0].n
const count = async (table: string) => Number((await db.query<{ n: number }>(`select count(*) as n from private.${table}`)).rows[0].n)

const workout = (id: string, day: number, n = 1) => ({ id, start: Date.UTC(2026, 0, day), data: { n } })
let next = 1
/** Somebody new who shares, with these workouts. */
async function person(name: string, workouts: object[] = [], sharing = true) {
  const s = secret(next++)
  const st = await call('join', { secret: s, name, look: { sex: 'f' }, sharing })
  if (sharing && workouts.length) await call('share', { secret: s, board: { v: 1 }, workouts })
  return { s, code: st.me.code, name }
}
type Person = Awaited<ReturnType<typeof person>>
const idOf = async (me: Person, them: Person) => {
  const st = await call('state', { secret: me.s })
  return [...st.friends, ...st.asked_me, ...st.i_asked].find((p) => p.name === them.name)!.id
}
async function befriend(a: Person, b: Person) {
  await call('ask', { secret: a.s, code: b.code })
  await call('accept', { secret: b.s, person: await idOf(b, a) })
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role;')
  // as in the project: whatever is new in public can be used by everyone
  await db.exec('alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;')
  await db.exec(readFileSync('supabase/cloud-backup.sql', 'utf8'))
  await db.exec(readFileSync('supabase/friends.sql', 'utf8'))
}, 60_000)
afterAll(() => db.close())

describe('friends database', () => {
  it('gives each person a code of their own, and stores no secret', async () => {
    const st = await call('join', { secret: secret(next), name: '  Ana \n María ', look: { sex: 'f', avatar: { hair: 'ponytail' } } })
    expect(st.me.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/)
    expect(st.me).toMatchObject({ name: 'Ana María', sharing: false, shared: 0, look: { sex: 'f', avatar: { hair: 'ponytail' } } })
    expect([st.friends, st.asked_me, st.i_asked]).toEqual([[], [], []])
    const rows = JSON.stringify((await db.query('select * from private.friend_people')).rows)
    expect(rows).not.toContain(secret(next))
    // asking again (the answer got lost) is still the same person
    expect((await call('join', { secret: secret(next), name: 'Other' })).me.code).toBe(st.me.code)
    expect(await count('friend_people')).toBe(1)
    next++
    const codes = new Set<string>()
    for (let i = 0; i < 40; i++) codes.add((await db.query<{ c: string }>('select private.friend_new_code() as c')).rows[0].c)
    expect(codes.size).toBe(40)
  })

  it('refuses secrets and names that are not', async () => {
    expect(await fails(call('state', { secret: 'nope' }))).toBe('bad_secret')
    expect(await fails(call('state', { secret: null }))).toBe('bad_secret')
    expect(await fails(call('state', { secret: secret(9999) }))).toBe('unknown_secret')
    expect(await fails(call('feed', { secret: secret(9999) }))).toBe('unknown_secret')
    expect(await fails(call('join', { secret: secret(9999), name: ' \u202E\u200B ' }))).toBe('bad_name')
    expect(await fails(call('join', { secret: secret(9999), name: 'x'.repeat(31) }))).toBe('bad_name')
    expect((await call('join', { secret: secret(9998), name: '👩‍🔬 Zoé' })).me.name).toBe('👩‍🔬 Zoé')
  })

  it('keeps the tables out of reach: only the functions, and only for the browser', async () => {
    for (const role of ['anon', 'authenticated', 'service_role'])
      for (const t of ['friend_people', 'friend_links', 'friend_workouts', 'friend_reactions', 'friend_photos', 'backups', 'backup_owner']) {
        const can = await db.query<{ ok: boolean }>(`select has_schema_privilege($1, 'private', 'usage') or has_table_privilege($1, $2, 'select, insert, update, delete') as ok`, [role, `private.${t}`])
        expect(can.rows[0].ok, `${role} on ${t}`).toBe(false)
      }
    const fns = await db.query<{ f: string; anon: boolean; others: boolean; definer: boolean; path: string[]; schema: string }>(
      `select p.proname as f, n.nspname as schema, p.prosecdef as definer, p.proconfig as path, has_function_privilege('anon', p.oid, 'execute') as anon,
         has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute') as others
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.proname like '%friend%'`,
    )
    expect(fns.rows.filter((r) => r.schema === 'public')).toHaveLength(16)
    for (const r of fns.rows) {
      expect(r.anon, r.f).toBe(r.schema === 'public')
      expect(r.definer, r.f).toBe(r.schema === 'public')
      expect(r.others, r.f).toBe(false)
      expect(r.path, r.f).toEqual(['search_path=""'])
    }
    const rls = await db.query<{ n: number }>(`select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relkind = 'r' and not c.relrowsecurity`)
    expect(rls.rows[0].n).toBe(0)
  })

  it('shows nothing until a request is accepted, and then to both', async () => {
    const [eva, leo] = [await person('Eva', [workout('e1', 1)]), await person('Leo', [workout('l1', 2)])]
    expect(await fails(call('ask', { secret: eva.s, code: 'ZZZZZZZZ' }))).toBe('no_such_code')
    expect(await fails(call('ask', { secret: eva.s, code: eva.code }))).toBe('own_code')
    const asked = await call('ask', { secret: eva.s, code: leo.code })
    expect(asked.i_asked).toMatchObject([{ id: asked.person, name: 'Leo' }])
    expect(asked.i_asked[0]).not.toHaveProperty('board')
    expect(asked.friends).toEqual([])
    const leoSees = await call('state', { secret: leo.s })
    expect(leoSees.asked_me).toMatchObject([{ name: 'Eva' }])
    expect(await call('feed', { secret: eva.s })).toEqual([])
    expect(await call('feed', { secret: eva.s, person: asked.person })).toEqual([])
    // who asked can't say yes for the other
    expect((await call('accept', { secret: eva.s, person: asked.person })).friends).toEqual([])
    // asking twice changes nothing
    expect((await call('ask', { secret: eva.s, code: leo.code })).friends).toEqual([])

    const yes = await call('accept', { secret: leo.s, person: leoSees.asked_me[0].id })
    expect(yes.friends).toMatchObject([{ name: 'Eva', sharing: true, board: { v: 1 } }])
    expect(yes.asked_me).toEqual([])
    expect(await call<Item[]>('feed', { secret: leo.s })).toMatchObject([{ id: 'e1', data: { n: 1 } }])
    expect(await call<Item[]>('feed', { secret: eva.s, person: asked.person })).toMatchObject([{ id: 'l1' }])

    // removing is for both, at once
    await call('remove', { secret: leo.s, person: leoSees.asked_me[0].id })
    expect((await call('state', { secret: eva.s })).friends).toEqual([])
    expect(await call('feed', { secret: eva.s })).toEqual([])
    expect(await call('feed', { secret: leo.s })).toEqual([])
  })

  it('makes friends of two people who ask each other, and lets a request be declined or taken back', async () => {
    const [a, b] = [await person('Mia'), await person('Noa')]
    await call('ask', { secret: a.s, code: b.code })
    expect((await call('ask', { secret: b.s, code: a.code })).friends).toMatchObject([{ name: 'Mia' }])
    expect((await call('state', { secret: a.s })).friends).toMatchObject([{ name: 'Noa' }])
    expect((await db.query(`select 1 from private.friend_links l join private.friend_people p on p.id = l.asker where p.name in ('Mia', 'Noa')`)).rows).toHaveLength(1)
    const c = await person('Teo')
    await call('ask', { secret: c.s, code: a.code })
    expect((await call('remove', { secret: a.s, person: await idOf(a, c) })).asked_me).toEqual([])
    await call('ask', { secret: c.s, code: a.code })
    expect((await call('remove', { secret: c.s, person: await idOf(c, a) })).i_asked).toEqual([])
    expect((await call('state', { secret: a.s })).asked_me).toEqual([])
  })

  it('shares only while sharing is on, and deletes it all when it goes off', async () => {
    const [a, b] = [await person('Ivo', [workout('i1', 1), workout('i2', 5)]), await person('Uma', [], false)]
    await befriend(a, b)
    expect((await call('state', { secret: b.s })).friends).toMatchObject([{ name: 'Ivo', sharing: true, board: { v: 1 } }])
    expect(await fails(call('share', { secret: b.s, board: { v: 1 }, workouts: [workout('u1', 1)] }))).toBe('not_sharing')
    expect((await call<Item[]>('feed', { secret: b.s })).map((x) => x.id)).toEqual(['i2', 'i1'])

    const off = await call('edit', { secret: a.s, sharing: false })
    expect(off.me).toMatchObject({ sharing: false, shared: 0, name: 'Ivo', code: a.code })
    expect((await call('state', { secret: b.s })).friends).toMatchObject([{ name: 'Ivo', sharing: false, board: null }])
    expect(await call('feed', { secret: b.s })).toEqual([])
    // an upload that was on its way comes too late
    expect(await fails(call('share', { secret: a.s, board: { v: 1 }, workouts: [workout('i3', 6)] }))).toBe('not_sharing')
    expect((await call('edit', { secret: a.s, sharing: true })).me).toMatchObject({ sharing: true, shared: 0 })
  })

  it('takes changes to what is shared: edited, deleted, from the start, and only so many', async () => {
    const [a, b] = [await person('Kai', [workout('k1', 1), workout('k2', 2)]), await person('Sol')]
    await befriend(a, b)
    const ids = async (args = {}) => (await call<Item[]>('feed', { secret: b.s, ...args })).map((x) => `${x.id}:${x.data.n}`)
    expect(await call<number>('share', { secret: a.s, board: { v: 2 }, workouts: [workout('k2', 3, 9), workout('k3', 4)], gone: ['k1', 'zz'] })).toBe(2)
    expect(await ids()).toEqual(['k3:1', 'k2:9'])
    expect((await call('state', { secret: b.s })).friends[0].board).toEqual({ v: 2 })
    expect(await call<number>('share', { secret: a.s, board: { v: 2 }, workouts: [workout('k9', 9)], restart: true })).toBe(1)
    expect(await ids()).toEqual(['k9:1'])
    for (let i = 0; i < 4; i++) await call('share', { secret: a.s, board: { v: 1 }, workouts: Array.from({ length: 50 }, (_, j) => workout(`m${i * 50 + j}`, 10 + i * 50 + j)) })
    expect((await call('state', { secret: a.s })).me.shared).toBe(150)
    // 40 at a time, newest first, and on from there
    const first = await call<Item[]>('feed', { secret: b.s })
    expect([first.length, first[0].id, first[39].id]).toEqual([40, 'm199', 'm160'])
    expect((await ids({ before: new Date(Date.UTC(2026, 0, 10 + 160)).toISOString() }))[0]).toBe('m159:1')

    expect(await fails(call('share', { secret: a.s, board: [], workouts: [] }))).toBe('bad_data')
    expect(await fails(call('share', { secret: a.s, board: {}, workouts: Array.from({ length: 61 }, (_, i) => workout(`x${i}`, 1)) }))).toBe('bad_data')
    expect(await fails(call('share', { secret: a.s, board: {}, workouts: [{ id: 'big', start: 0, data: { x: 'y'.repeat(100_001) } }] }))).toMatch(/violates check constraint/)
    expect((await call('state', { secret: a.s })).me.shared).toBe(150)
  })

  it('changes the name, the avatar and the code; the old code stops working', async () => {
    const [a, b] = [await person('Rui'), await person('Pau')]
    const st = await call('edit', { secret: a.s, name: ' Rui Dos ', look: { sex: 'm' }, new_code: true })
    expect(st.me).toMatchObject({ name: 'Rui Dos', look: { sex: 'm' }, sharing: true })
    expect(st.me.code).not.toBe(a.code)
    expect(await fails(call('ask', { secret: b.s, code: a.code }))).toBe('no_such_code')
    expect((await call('ask', { secret: b.s, code: st.me.code })).i_asked).toMatchObject([{ name: 'Rui Dos' }])
    expect(await fails(call('edit', { secret: a.s, name: ' ' }))).toBe('bad_name')
  })

  it('takes a reaction to a friend’s workout, and tells only its owner', async () => {
    const [leo, eva, ana] = [await person('Leo R', [workout('w1', 1), workout('w2', 2)]), await person('Eva R', [workout('w1', 1)]), await person('Ana R')]
    await befriend(leo, eva)
    await befriend(leo, ana)
    const [leoId, evaId, anaId] = [await idOf(eva, leo), await idOf(leo, eva), await idOf(leo, ana)]
    const react = (who: Person, whose: number, id: string, kind: string | null) => call<unknown>('react', { secret: who.s, person: whose, workout: id, kind })
    const see = (who: Person) => call<Reactions>('reactions', { secret: who.s })
    expect(await see(leo)).toEqual({ to_me: [], mine: [] })

    await react(eva, leoId, 'w1', 'fire')
    await react(ana, leoId, 'w1', 'clap')
    await react(ana, leoId, 'w2', 'wow')
    expect((await see(leo)).to_me).toMatchObject([{ who: anaId, workout: 'w2', kind: 'wow' }, { who: anaId, workout: 'w1', kind: 'clap' }, { who: evaId, workout: 'w1', kind: 'fire' }])
    expect(Date.parse((await see(leo)).to_me[0].at)).toBeGreaterThan(Date.now() - 60_000)
    expect((await see(leo)).mine).toEqual([])
    // the others see theirs, and nothing of who else is there
    expect(await see(eva)).toEqual({ to_me: [], mine: [{ person: leoId, workout: 'w1', kind: 'fire' }] })
    expect((await see(ana)).mine).toHaveLength(2)

    // the same one again changes nothing; another one takes its place, and is news
    const at = async () => (await see(leo)).to_me.find((r) => r.who === evaId)!.at
    const first = await at()
    await react(eva, leoId, 'w1', 'fire')
    expect(await at()).toBe(first)
    await react(eva, leoId, 'w1', 'love')
    expect((await see(leo)).to_me[0]).toMatchObject({ who: evaId, kind: 'love' })
    expect(await at()).not.toBe(first)
    await react(eva, leoId, 'w1', null)
    await react(eva, leoId, 'w1', null)
    expect((await see(leo)).to_me.map((r) => r.who)).toEqual([anaId, anaId])
    expect((await see(eva)).mine).toEqual([])

    // sending everything from the start keeps them; a deleted workout doesn't show its own
    await call('share', { secret: leo.s, board: { v: 1 }, workouts: [workout('w1', 1), workout('w2', 2)], restart: true })
    expect((await see(leo)).to_me).toHaveLength(2)
    await call('share', { secret: leo.s, board: { v: 1 }, gone: ['w2'] })
    expect((await see(leo)).to_me).toMatchObject([{ workout: 'w1' }])
    expect((await see(ana)).mine).toMatchObject([{ workout: 'w1' }])
    // …and goes for good after a while
    expect(await reactions(leoId)).toBe(2)
    await db.query(`update private.friend_reactions set at = now() - interval '31 days' where person = $1`, [leoId])
    await react(eva, leoId, 'w1', 'strong')
    expect(await reactions(leoId)).toBe(2)
    expect((await db.query(`select 1 from private.friend_reactions where person = $1 and workout = 'w2'`, [leoId])).rows).toEqual([])
  })

  it('takes no reaction from who isn’t a friend, nor to what isn’t shared', async () => {
    const [a, b, c] = [await person('Lua', [workout('w1', 1)]), await person('Max'), await person('Ori', [workout('w1', 1)])]
    await befriend(a, b)
    await call('ask', { secret: c.s, code: a.code })
    const [aId, cId] = [await idOf(b, a), await idOf(a, c)]
    const react = (who: Person, whose: unknown, id: unknown, kind: unknown = 'fire') => fails(call('react', { secret: who.s, person: whose, workout: id, kind }))
    expect(await react(c, aId, 'w1')).toBe('no_such_workout')
    expect(await react(a, cId, 'w1')).toBe('no_such_workout')
    expect(await react(b, cId, 'w1')).toBe('no_such_workout')
    expect(await react(b, aId, 'nope')).toBe('no_such_workout')
    expect(await react(a, aId, 'w1')).toBe('no_such_workout')
    expect(await react(b, null, null)).toBe('no_such_workout')
    for (const kind of ['', 'x', 'FIRE', '<b>fire</b>', 'x'.repeat(13), '🔥']) expect(await react(b, aId, 'w1', kind), kind).toBe('bad_data')
    expect(await fails(call('react', { secret: secret(9999), person: aId, workout: 'w1', kind: 'fire' }))).toBe('unknown_secret')
    expect(await fails(call('reactions', { secret: secret(9999) }))).toBe('unknown_secret')
    expect(await reactions(aId)).toBe(0)
  })

  it('deletes the reactions with what was shared, the friendship or the person', async () => {
    const a = await person('Paz', [workout('w1', 1)])
    const [b, c, d] = [await person('Quim', [workout('w1', 1)]), await person('Rosa'), await person('Saul')]
    for (const x of [b, c, d]) await befriend(a, x)
    const [aId, bId] = [await idOf(b, a), await idOf(a, b)]
    for (const x of [b, c, d]) await call('react', { secret: x.s, person: aId, workout: 'w1', kind: 'clap' })
    await call('react', { secret: a.s, person: bId, workout: 'w1', kind: 'fire' })
    // a request declined has nothing to do with them
    const e = await person('Tomás')
    await call('ask', { secret: e.s, code: a.code })
    await call('remove', { secret: a.s, person: await idOf(a, e) })
    expect([await reactions(aId), await reactions(bId)]).toEqual([3, 1])
    // both ways, when they stop being friends
    await call('remove', { secret: b.s, person: aId })
    expect([await reactions(aId), await reactions(bId)]).toEqual([2, 0])
    await call('leave', { secret: c.s })
    expect(await reactions(aId)).toBe(1)
    // the name or the avatar changes nothing; not sharing any more does
    await call('edit', { secret: a.s, name: 'Paz M', look: { sex: 'f' }, sharing: true })
    expect(await reactions(aId)).toBe(1)
    await call('edit', { secret: a.s, sharing: false })
    expect(await reactions(aId)).toBe(0)
    await call('leave', { secret: a.s })
  })

  /** Bytes that begin like a picture of that kind, in base64. */
  const picture = (kind: 'jpeg' | 'webp' | 'png', size = 900, fill = 7) => {
    const start = { jpeg: [0xff, 0xd8, 0xff, 0xe0], webp: [...'RIFF0000WEBP'].map((c) => c.charCodeAt(0)), png: [0x89, 0x50, 0x4e, 0x47] }[kind]
    return Buffer.from([...start, ...Array(size - start.length).fill(fill)]).toString('base64')
  }
  type Photo = { person: number; v: string; photo?: string }

  it('shows a photo to friends and to who was asked, never to whoever has the code', async () => {
    const [a, b] = [await person('Pia'), await person('Quim')]
    await call('photo', { secret: a.s, photo: picture('jpeg') })
    await call('photo', { secret: b.s, photo: picture('webp') })
    expect(await call<Photo[]>('photos', { secret: a.s })).toEqual([])
    await call('ask', { secret: b.s, code: a.code })
    const [ida, idb] = [await idOf(b, a), await idOf(a, b)]
    // who asks shows theirs; who was asked, not until they accept
    expect(await call<Photo[]>('photos', { secret: a.s })).toEqual([{ person: idb, v: expect.stringMatching(/^[0-9a-f]{16}$/), photo: picture('webp') }])
    expect(await call<Photo[]>('photos', { secret: b.s })).toEqual([])
    await call('accept', { secret: a.s, person: idb })
    const [seen] = await call<Photo[]>('photos', { secret: b.s })
    expect(seen).toEqual({ person: ida, v: expect.any(String), photo: picture('jpeg') })
    // the picture comes once: again when it changes, and never after it's taken away
    expect(await call<Photo[]>('photos', { secret: b.s, have: { [ida]: seen.v } })).toEqual([{ person: ida, v: seen.v }])
    await call('photo', { secret: a.s, photo: picture('jpeg') })
    expect(await call<Photo[]>('photos', { secret: b.s, have: { [ida]: seen.v } })).toEqual([{ person: ida, v: seen.v }])
    await call('photo', { secret: a.s, photo: picture('jpeg', 38_000, 9) })
    const [changed] = await call<Photo[]>('photos', { secret: b.s, have: { [ida]: seen.v } })
    expect(changed.v).not.toBe(seen.v)
    expect(changed.photo).toBe(picture('jpeg', 38_000, 9))
    await call('photo', { secret: a.s, photo: null })
    expect(await call<Photo[]>('photos', { secret: b.s })).toEqual([])
    // nothing stays of who leaves
    const before = await count('friend_photos')
    await call('leave', { secret: b.s })
    expect(await count('friend_photos')).toBe(before - 1)
  })

  it('takes only small JPEG and WebP photos', async () => {
    const a = await person('Rut')
    for (const bad of [picture('png'), picture('jpeg', 41_000), picture('jpeg', 50), 'not base64!', '', `${picture('jpeg')}A`, 'data:image/jpeg;base64,/9j/']) expect(await fails(call('photo', { secret: a.s, photo: bad })), bad.slice(0, 20)).toBe('bad_data')
    expect(await fails(call('photo', { secret: secret(9999), photo: picture('jpeg') }))).toBe('unknown_secret')
    await call('photo', { secret: a.s, photo: picture('jpeg', 40_960) })
  })

  it('sends 30 photos at a time, and the rest when asked again', async () => {
    const star = await person('Star of photos')
    for (let i = 0; i < 33; i++) {
      const p = await person(`Face ${i}`)
      await call('photo', { secret: p.s, photo: picture('jpeg', 300, i) })
      await call('ask', { secret: p.s, code: star.code })
    }
    const first = await call<Photo[]>('photos', { secret: star.s })
    expect([first.length, first.filter((p) => p.photo).length]).toEqual([33, 30])
    const have = Object.fromEntries(first.filter((p) => p.photo).map((p) => [p.person, p.v]))
    const then = await call<Photo[]>('photos', { secret: star.s, have })
    expect(then.filter((p) => p.photo).map((p) => p.person)).toEqual(first.filter((p) => !p.photo).map((p) => p.person))
  })

  describe('who was there', () => {
    const tag = (who: Person, tags: unknown) => call<null>('tag', { secret: who.s, tags })
    const see = (who: Person) => call<Tags>('tags', { secret: who.s })
    const NOTHING = { to_me: [], theirs: [], people: [], off: [] }
    /** Ana trained with Beto, and Caro is her friend too. Beto and Caro don't know each other. */
    const three = async (n: string) => {
      const [ana, beto, caro] = [await person(`Ana ${n}`, [workout('w1', 1), workout('w2', 2, 7)]), await person(`Beto ${n}`), await person(`Caro ${n}`)]
      await befriend(ana, beto)
      await befriend(ana, caro)
      return { ana, beto, caro, anaId: await idOf(beto, ana), betoId: await idOf(ana, beto), caroId: await idOf(ana, caro) }
    }

    it('tells who was there, with the workout to copy, and shows them to the other friends by name and avatar', async () => {
      const { ana, beto, caro, anaId, betoId, caroId } = await three('1')
      await call('photo', { secret: beto.s, photo: picture('jpeg') })
      expect(await see(beto)).toEqual({ me: betoId, ...NOTHING })
      await tag(ana, { w2: [betoId] })
      const told = await see(beto)
      expect(told.to_me).toEqual([{ person: anaId, id: 'w2', at: expect.any(String), data: { n: 7 } }])
      expect(told.theirs).toEqual([{ person: anaId, workout: 'w2', who: [betoId] }])
      expect(told.people).toEqual([])
      // Caro doesn't know him: his name and his avatar, and no photo
      const seen = await see(caro)
      expect(seen).toEqual({ me: caroId, to_me: [], theirs: told.theirs, people: [{ id: betoId, name: 'Beto 1', look: { sex: 'f' } }], off: [] })
      expect(await call<Photo[]>('photos', { secret: caro.s })).toEqual([])
      expect(await see(ana)).toEqual({ me: anaId, ...NOTHING })
      // the same again changes nothing, and what is no longer there goes
      await tag(ana, { w2: [betoId] })
      expect((await see(beto)).to_me).toEqual(told.to_me)
      await tag(ana, { w1: [caroId, betoId], w2: [caroId] })
      expect((await see(beto)).to_me.map((t) => t.id)).toEqual(['w1'])
      expect((await see(beto)).theirs).toEqual([{ person: anaId, workout: 'w2', who: [caroId] }, { person: anaId, workout: 'w1', who: [betoId, caroId] }])
      await tag(ana, {})
      expect(await see(beto)).toEqual({ me: betoId, ...NOTHING })
      // a workout that is no longer shared isn't shown; sending them all again keeps who was there
      await tag(ana, { w1: [betoId] })
      await call('share', { secret: ana.s, board: { v: 1 }, workouts: [workout('w1', 1, 3)], restart: true })
      expect((await see(beto)).to_me).toMatchObject([{ id: 'w1', data: { n: 3 } }])
      await call('share', { secret: ana.s, board: { v: 1 }, gone: ['w1'] })
      expect(await see(beto)).toEqual({ me: betoId, ...NOTHING })
    })

    it('lets them take themselves off, and nobody puts them back by accident', async () => {
      const { ana, beto, caro, anaId, betoId, caroId } = await three('2')
      await tag(ana, { w1: [betoId, caroId] })
      // only oneself
      await call('untag', { secret: caro.s, person: anaId, workout: 'nope' })
      expect((await see(ana)).off).toEqual([])
      await call('untag', { secret: beto.s, person: anaId, workout: 'w1' })
      expect((await see(ana)).off).toEqual([{ workout: 'w1', who: betoId }])
      expect((await see(beto)).to_me).toEqual([])
      expect((await see(caro)).theirs).toEqual([{ person: anaId, workout: 'w1', who: [caroId] }])
      // her phone didn't know yet
      await tag(ana, { w1: [betoId, caroId] })
      expect((await see(beto)).to_me).toEqual([])
      // it does now; and if she asks again, he's told again
      await tag(ana, { w1: [caroId] })
      expect((await see(ana)).off).toEqual([])
      await tag(ana, { w1: [betoId, caroId] })
      expect((await see(beto)).to_me).toHaveLength(1)
    })

    it('tells who isn’t sharing, and doesn’t show them to the others', async () => {
      const { ana, beto, caro, anaId, betoId, caroId } = await three('5')
      await tag(ana, { w1: [betoId, caroId] })
      await call('edit', { secret: beto.s, sharing: false })
      expect((await see(beto)).to_me).toHaveLength(1)
      expect((await see(beto)).theirs).toEqual([{ person: anaId, workout: 'w1', who: [betoId, caroId] }])
      expect(await see(caro)).toMatchObject({ theirs: [{ person: anaId, workout: 'w1', who: [caroId] }], people: [] })
      await call('edit', { secret: beto.s, sharing: true })
      expect((await see(caro)).theirs[0].who).toEqual([betoId, caroId])
    })

    it('takes only friends, on what is shared', async () => {
      const { ana, beto, caro, betoId, caroId } = await three('3')
      const stranger = await person('Stranger')
      await call('ask', { secret: stranger.s, code: ana.code })
      const strangerId = await idOf(ana, stranger)
      await tag(ana, { w1: [strangerId, 999_999, (await see(ana)).me], nope: [betoId] })
      expect(await count('friend_tags')).toBe(await countNot('Ana 3'))
      expect((await see(stranger)).to_me).toEqual([])
      for (const bad of [[], { w1: betoId }, { w1: ['1'] }, { w1: [1.5] }, { w1: [-1] }, { w1: [1e20] }, { w1: Array(11).fill(betoId) }, { w1: [[betoId]] }]) expect(await fails(tag(ana, bad)), JSON.stringify(bad)).toBe('bad_data')
      expect(await fails(call('tag', { secret: secret(9999), tags: {} }))).toBe('unknown_secret')
      expect(await fails(call('tags', { secret: secret(9999) }))).toBe('unknown_secret')
      expect(await fails(call('untag', { secret: secret(9999), person: betoId, workout: 'w1' }))).toBe('unknown_secret')
      const quiet = await person('Quiet', [], false)
      expect(await fails(tag(quiet, { w1: [caroId] }))).toBe('not_sharing')
      // it stops being news after a month
      await tag(ana, { w1: [betoId, caroId] })
      await db.query(`update private.friend_tags set at = now() - interval '31 days' where who = $1`, [betoId])
      expect((await see(beto)).to_me).toEqual([])
      expect((await see(beto)).theirs).toMatchObject([{ who: [betoId, caroId] }])
      expect((await see(caro)).to_me).toHaveLength(1)
    })
    const countNot = async (name: string) => (await db.query<{ n: number }>('select count(*)::int as n from private.friend_tags t join private.friend_people p on p.id = t.person where p.name <> $1', [name])).rows[0].n

    it('goes with what was shared, the friendship or the person', async () => {
      const { ana, beto, caro, anaId, betoId, caroId } = await three('4')
      const mine = async () => (await db.query<{ who: number }>('select who from private.friend_tags where person = $1 order by who', [anaId])).rows.map((r) => r.who)
      await tag(ana, { w1: [betoId, caroId] })
      expect(await mine()).toEqual([betoId, caroId])
      await call('remove', { secret: beto.s, person: anaId })
      expect(await mine()).toEqual([caroId])
      expect((await see(beto)).theirs).toEqual([])
      await call('leave', { secret: caro.s })
      expect(await mine()).toEqual([])
      await befriend(ana, beto)
      await tag(ana, { w1: [betoId] })
      await call('edit', { secret: ana.s, name: 'Ana Four' })
      expect(await mine()).toEqual([betoId])
      await call('edit', { secret: ana.s, sharing: false })
      expect(await mine()).toEqual([])
    })
  })

  it('leaves without a trace', async () => {
    const [a, b] = [await person('Gil', [workout('g1', 1)]), await person('Bea', [workout('b1', 1)])]
    await befriend(a, b)
    const before = [await count('friend_people'), await count('friend_links'), await count('friend_workouts')]
    await call('leave', { secret: a.s })
    expect([await count('friend_people'), await count('friend_links'), await count('friend_workouts')]).toEqual(before.map((n) => n - 1))
    expect(await fails(call('state', { secret: a.s }))).toBe('unknown_secret')
    expect((await call('state', { secret: b.s })).friends).toEqual([])
  })

  it('stops taking more when it has used its share of the space, so the backup never runs out', async () => {
    const a = await person('Iris', [workout('i1', 1), workout('i2', 2)])
    const was = (await db.query<{ d: string }>(`select pg_get_functiondef('private.friend_full()'::regprocedure) as d`)).rows[0].d
    await db.exec(was.replace(/\$function\$[^]*\$function\$/, '$function$ select true $function$'))
    try {
      expect(await fails(call('join', { secret: secret(8001), name: 'Late' }))).toBe('full')
      expect(await fails(call('share', { secret: a.s, board: { v: 2 }, workouts: [workout('i3', 3)] }))).toBe('full')
      // making room is always possible
      expect(await call<number>('share', { secret: a.s, board: { v: 2 }, gone: ['i1'] })).toBe(1)
      await call('leave', { secret: a.s })
    } finally {
      await db.exec(was)
    }
    expect(await call('join', { secret: secret(8001), name: 'Late' })).toMatchObject({ me: { name: 'Late' } })
  })

  it('has limits: requests waiting for one person, and new people in a day', async () => {
    const star = await person('Star')
    const askers = []
    for (let i = 0; i < 51; i++) askers.push(await person(`Fan ${i}`, [], false))
    for (const f of askers.slice(0, 50)) await call('ask', { secret: f.s, code: star.code })
    expect(await fails(call('ask', { secret: askers[50].s, code: star.code }))).toBe('too_many')
    await db.query(`insert into private.friend_people (secret_hash, code, name) select encode(sha256(i::text::bytea), 'hex'), lpad(translate(i::text, '', ''), 8, 'Z'), 'x' from generate_series(1, 200) i`)
    expect(await fails(call('join', { secret: secret(8000), name: 'Late' }))).toBe('full')
    // somebody who was already here still gets in
    expect((await call('join', { secret: star.s, name: 'Star' })).me.name).toBe('Star')
  })
})
