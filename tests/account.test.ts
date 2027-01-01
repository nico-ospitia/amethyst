import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CLOUD_API_KEY, CLOUD_URL } from '../src/lib/cloud-config'
import { isSecret, newSecret } from '../src/lib/secret'
import type { Session } from '../src/lib/types'
// eslint-disable-next-line @typescript-eslint/no-require-imports
import { createServer } from './account-server.cjs'

/*
 * Phones that get in and out of accounts, on the real SQL and the real Edge Function (account-server.cjs). Each phone is
 * the app loaded again from scratch, with its own data.
 */

vi.mock('../src/lib/router', () => ({ go: () => {}, route: { peek: () => ({ name: 'workout' }) } }))

let server: Awaited<ReturnType<typeof createServer>>
/** What the network does: nothing special, no answer to anything (or only to what matches), or errors. */
let network: 'up' | 'down' | RegExp = 'up'
let came: (() => void)[] = []
/** Coming back to the app. */
const wake = () => came.forEach((f) => f())

beforeAll(async () => {
  server = await createServer()
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => came.push(f) })
  vi.stubGlobal('addEventListener', (_: string, f: () => void) => came.push(f))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.replace(CLOUD_URL, '')
    if (network === 'down' || (network instanceof RegExp && network.test(path))) throw new TypeError('Failed to fetch')
    expect(init.headers).toEqual({ apikey: CLOUD_API_KEY, 'Content-Type': 'application/json' })
    const { status, body } = await server.handle(path, JSON.parse(init.body as string))
    return new Response(body === undefined ? null : JSON.stringify(body), { status })
  })
})
afterAll(() => server.close())
beforeEach(async () => {
  network = 'up'
  await server.query('delete from private.account_tries')
})

const KV = ['settings', 'account', 'cloud', 'friends']
const STORES = ['sessions', 'routines', 'body', 'exercises'] as const

/** Opens the app: on a new phone, or again on that one. */
async function open(again?: Phone) {
  const kept = again && { kv: await Promise.all(KV.map((k) => again.db.getKV(k))), stores: await Promise.all(STORES.map((s) => again.db.getAll<Session>(s))) }
  came = []
  vi.resetModules()
  vi.doMock('../src/lib/db', async (original) => {
    const db = await original<typeof import('../src/lib/db')>()
    const initStorage = async () => {
      await db.initStorage()
      if (kept) await Promise.all([...KV.map((k, i) => kept.kv[i] !== undefined && db.setKV(k, structuredClone(kept.kv[i]))), ...STORES.map((s, i) => db.putMany(s, kept.stores[i]))])
      return true
    }
    return { ...db, initStorage }
  })
  const db = await import('../src/lib/db')
  const phone = {
    db,
    ...(await import('../src/lib/state')),
    ...(await import('../src/lib/account')),
    ...(await import('../src/lib/cloud')),
    ...(await import('../src/lib/friends')),
    ...(await import('../src/lib/enter')),
    ...(await import('../src/lib/google')),
    RpcError: (await import('../src/lib/supabase')).RpcError,
  }
  await phone.loadAll()
  await Promise.all([phone.startCloud(), phone.startFriends()])
  phone.startEnter()
  return phone
}
type Phone = Awaited<ReturnType<typeof open>>

let n = 0
const PASSWORD = 'gym12345'
/** A phone in an account of its own, with those workouts. */
async function inside(...workouts: Session[]) {
  const phone = await open()
  for (const w of workouts) phone.upsertSession(w, true)
  const username = `person${++n}`
  await phone.signUp(username, `${username}@example.com`, PASSWORD)
  await phone.settle()
  await saved(phone)
  return { phone, username, id: phone.account.value.id! }
}
const logIn = async (who: string, phone?: Phone) => {
  const p = phone ?? (await open())
  await p.logIn(who, PASSWORD)
  if (!p.account.value.whose) await p.settle()
  return p
}
const saved = (p: Phone) => vi.waitFor(() => expect([p.cloud.value.dirty, p.cloudStatus.value]).toEqual([false, 'idle']), { timeout: 4000 })
const copies = (account: string) => server.query('select id::int, workouts, data from private.account_copies where account = $1 order by id', [account])
const ids = (p: Phone) => p.sessions.value.map((s) => s.id).sort()

const T = 1_700_000_000_000
const workout = (id: string, end = T + 100_000, name = 'Push'): Session => ({ id, name, start: T, end, entries: [] })
const ongoing = (id: string): Session => ({ id, name: 'Push', start: T, entries: [] })

describe('the secret of a phone', () => {
  it('is 24 characters of Crockford base32, 120 random bits', () => {
    expect(isSecret(newSecret())).toBe(true)
    expect(new Set(Array.from({ length: 50 }, () => newSecret())).size).toBe(50)
    expect(newSecret(() => new Uint8Array(15))).toBe('0'.repeat(24))
    expect(newSecret(() => new Uint8Array(15).fill(255))).toBe('Z'.repeat(24))
    expect([null, '', 'K7QM', 'K7QM3XRAPZ9DH2VWT6NBEJ4U'].map(isSecret)).toEqual([false, false, false, false])
  })
})

describe('getting in', () => {
  it('a new account takes what the phone has, and another phone gets it all', async () => {
    const { phone, username, id } = await inside(workout('a'))
    await phone.updateSettings({ units: 'imperial', name: 'Eva' })
    await saved(phone)
    expect(phone.account.value).toMatchObject({ username, email: `${username}@example.com` })
    const [last] = (await copies(id)).slice(-1)
    expect(last.workouts).toBe(1)
    expect(phone.cloud.value).toMatchObject({ behind: false, lastWorkouts: 1, lastId: last.id })
    // who the phone is never goes in a copy
    expect(JSON.stringify(last.data)).not.toContain(phone.account.value.secret)

    const other = await open()
    await other.logIn(` ${username.toUpperCase()}@Example.com`, PASSWORD)
    expect(await other.settle()).toMatchObject({ sessions: 1 })
    expect(other.sessions.value).toEqual([workout('a')])
    expect(other.settings.value).toMatchObject({ units: 'imperial', name: 'Eva' })
    expect(other.account.value.secret).not.toBe(phone.account.value.secret)
    // the first one is still in
    await phone.changeUsername(`${username}b`)
    expect(phone.account.value.username).toBe(`${username}b`)
  })

  it('what is on the phone stays as it is, and what it did not have comes', async () => {
    const { username, id } = await inside(workout('a'), workout('b'))
    const other = await open()
    await other.updateSettings({ units: 'imperial' })
    other.upsertSession(workout('b', T + 100_000, 'Mine'), true)
    other.upsertSession(workout('c'), true)
    await logIn(username, other)
    expect(ids(other)).toEqual(['a', 'b', 'c'])
    expect(other.sessions.value.find((s) => s.id === 'b')!.name).toBe('Mine')
    expect(other.settings.value.units).toBe('imperial')
    await saved(other)
    expect((await copies(id)).at(-1).workouts).toBe(3)
  })

  it('signing up again with the same username, email and password is logging in', async () => {
    const { username, id } = await inside(workout('a'))
    const other = await open()
    await other.signUp(username, `${username}@example.com`, PASSWORD)
    await other.settle()
    expect([other.account.value.id, ids(other)]).toEqual([id, ['a']])
  })

  it('says what is wrong in words', async () => {
    const { phone, username } = await inside()
    const other = await open()
    const why = (run: Promise<unknown>) => run.then(() => 'fine', (e) => [other.saysNo(e), other.accountErrorText(e)])
    expect(await why(other.signUp(username, 'new@example.com', PASSWORD))).toEqual([true, 'Somebody already has that username.'])
    expect(await why(other.signUp('somebody', `${username}@example.com`, PASSWORD))).toEqual([true, "There's already an account with that email."])
    expect(await why(other.logIn(username, 'nope1234'))).toEqual([true, "That username and password don't match."])
    expect(other.account.value).toEqual({})
    expect(other.gate.value).toBe(true)
    // its password has to be right to change something
    expect(await phone.changeEmail('x@example.com', 'nope1234').catch((e) => e.code)).toBe('wrong')
    expect(await phone.changePassword(PASSWORD, PASSWORD).catch((e) => e.code)).toBe('same_password')
    // when it's only that the server isn't there, it isn't about what was typed
    network = 'down'
    expect(await why(other.logIn(username, PASSWORD))).toEqual([false, "Can't reach the server right now. Try again in a while."])
    vi.stubGlobal('navigator', { onLine: false })
    expect(await why(other.logIn(username, PASSWORD))).toEqual([false, "You're offline. Your account needs a connection."])
    vi.stubGlobal('navigator', { onLine: true })
  })

  it('a code by email gets back in without the password', async () => {
    const { username } = await inside(workout('a'))
    const phone = await open()
    await phone.forgot(username)
    const code = server.letters.at(-1)!.text.match(/\d{8}/)![0]
    const wrong = code === '12345678' ? '87654321' : '12345678'
    expect(await phone.resetPassword(username, wrong, 'other1234').catch(phone.accountErrorText)).toBe('That code is wrong or has expired.')
    await phone.resetPassword(username, code, 'other1234')
    await phone.settle()
    expect(ids(phone)).toEqual(['a'])
  })
})

describe('continue with Google', () => {
  const PAGE = 'https://nico-ospitia.github.io/amethyst/'
  /** Where the browser is, and what it keeps for the app. */
  let url = ''
  let kept = new Map<string, string>()
  const inBrowser = (userAgent = '', standalone = false) => vi.stubGlobal('navigator', { onLine: true, userAgent, standalone })
  beforeEach(() => {
    kept = new Map()
    url = PAGE
    inBrowser()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
    vi.stubGlobal('history', { replaceState: (_: unknown, __: string, to: string) => void (url = new URL(to, url).href) })
    vi.stubGlobal('location', {
      assign: (to: string) => void (url = to),
      get search() {
        return new URL(url).search
      },
      get pathname() {
        return new URL(url).pathname
      },
      get hash() {
        return new URL(url).hash
      },
    })
  })
  afterEach(() => {
    vi.stubGlobal('location', undefined)
    vi.stubGlobal('navigator', { onLine: true })
  })

  type Says = { sub: string; email: string }
  /** Leaves for Google's page, where they say who they are: the address that takes them back. */
  async function away(phone: Phone, says: Says) {
    void phone.toGoogle()
    await vi.waitFor(() => expect(url).toMatch(/^https:\/\/accounts\.google\.com\//))
    return server.atGoogle(url, says)
  }
  /** And back: the app opens again. */
  async function trip(phone: Phone, says: Says) {
    url = await away(phone, says)
    return open(phone)
  }

  it('somebody new says only a username, and their other phones nothing', async () => {
    url = `${PAGE}#/friends/eva`
    const says = { sub: 'g1', email: 'gina@gmail.com' }
    const phone = await trip(await open(), says)
    // the address is as it was, with the invitation it came with
    expect([url, kept.size]).toEqual([`${PAGE}#/friends/eva`, 0])
    expect([phone.gate.value, phone.account.value]).toEqual([true, {}])
    await phone.withGoogle()
    expect(phone.missing.value).toMatchObject({ email: 'gina@gmail.com', account: false })
    expect(phone.account.value).toEqual({})
    const { username } = await inside()
    expect(await phone.joinGoogle(username).catch(phone.accountErrorText)).toMatch(/^Somebody already has/)
    await phone.joinGoogle('gina')
    expect([phone.missing.value, phone.answer.value, phone.hasPassword()]).toEqual([null, null, false])
    expect(phone.account.value).toMatchObject({ username: 'gina', email: 'gina@gmail.com', proved: true, password: false })
    expect(phone.account.value.link).toBeUndefined()
    phone.upsertSession(workout('a'), true)
    await phone.settle()
    await saved(phone)

    const other = await trip(await open(), says)
    await other.withGoogle()
    await other.settle()
    expect([other.account.value.username, other.missing.value, ids(other)]).toEqual(['gina', null, ['a']])
  })

  it('who had an account types its password, once', async () => {
    const { username, id } = await inside(workout('a'))
    const says = { sub: 'g2', email: `${username}@example.com` }
    const phone = await trip(await open(), says)
    await phone.withGoogle()
    expect(phone.missing.value).toMatchObject({ email: says.email, account: true })
    expect(await phone.logIn(says.email, 'nope1234').catch(phone.accountErrorText)).toMatch(/don't match/)
    await phone.logIn(says.email, PASSWORD)
    expect([phone.account.value.id, phone.missing.value, phone.hasPassword()]).toEqual([id, null, true])
    const other = await trip(await open(), says)
    await other.withGoogle()
    expect(other.account.value.id).toBe(id)
  })

  it('an answer that never got to the server goes again, and one that is no good is asked for again', async () => {
    const phone = await trip(await open(), { sub: 'g3', email: 'gus@gmail.com' })
    network = 'down'
    expect(phone.saysNo(await phone.withGoogle().catch((e) => e))).toBe(false)
    network = 'up'
    await phone.withGoogle()
    expect(phone.missing.value).toMatchObject({ email: 'gus@gmail.com' })

    phone.answer.value = { code: 'made up', verifier: 'too' }
    expect(await phone.withGoogle().catch(phone.accountErrorText)).toBe("Google's answer is no longer good. Try again.")
    expect(url).toBe(PAGE)
    void phone.withGoogle()
    await vi.waitFor(() => expect(url).toMatch(/^https:\/\/accounts\.google\.com\//))
  })

  it('takes no answer that this phone did not ask for', async () => {
    const phone = await open()
    const back = await away(phone, { sub: 'g4', email: 'gala@gmail.com' })
    const state = new URL(back).searchParams.get('state')!
    const mine = new Map(kept)
    // they said no there
    url = `${PAGE}?error=access_denied&state=${state}`
    expect([(await open()).answer.value, url, kept.size]).toEqual([null, PAGE, 0])
    // of another phone, or too late
    url = back
    expect([(await open()).answer.value, url]).toEqual([null, PAGE])
    kept = new Map([['google', JSON.stringify({ ...JSON.parse(mine.get('google')!), at: Date.now() - 3_700_000 })]])
    url = back
    expect([(await open()).answer.value, url]).toEqual([null, PAGE])
    // nothing of Google in the address: it's left alone
    url = `${PAGE}?utm_source=x#/history`
    expect([(await open()).answer.value, url]).toEqual([null, `${PAGE}?utm_source=x#/history`])
  })

  it('on an iPhone that comes back to Safari, it is taken to the app by hand', async () => {
    inBrowser('iPhone', true)
    const phone = await open()
    expect(phone.inSafari()).toBe(false)
    const back = await away(phone, { sub: 'g5', email: 'gael@gmail.com' })
    expect(phone.inSafari()).toBe(true)
    const app = kept
    // Safari knows nothing of what the app keeps
    kept = new Map()
    inBrowser('iPhone')
    url = back
    const safari = await open()
    const { stray } = safari.answer.value as { stray: string }
    expect([safari.gate.value, safari.inSafari(), url]).toEqual([true, false, PAGE])
    kept = app
    inBrowser('iPhone', true)
    expect([phone.fromSafari('hello'), phone.fromSafari(`x${stray}`), phone.fromSafari(stray.split('.')[0])]).toEqual([false, false, false])
    expect(phone.fromSafari(` ${stray}\n`)).toBe(true)
    expect([phone.inSafari(), phone.fromSafari(stray)]).toEqual([false, false])
    await phone.withGoogle()
    expect(phone.missing.value).toMatchObject({ email: 'gael@gmail.com', account: false })
  })
})

describe('the copies', () => {
  it('finishing a workout saves one shortly after, and so does nothing before that', async () => {
    const { phone, id } = await inside()
    const before = (await copies(id)).length
    phone.upsertSession(ongoing('w'), true)
    expect(phone.cloud.value.dirty).toBe(false)
    phone.upsertSession(workout('w'), true)
    expect(phone.cloud.value.dirty).toBe(true)
    await saved(phone)
    expect(await copies(id)).toHaveLength(before + 1)
  })

  it('without a connection the change waits, also if the app is closed', async () => {
    const { phone, id } = await inside(workout('a'))
    const before = (await copies(id)).length
    network = 'down'
    phone.upsertSession(workout('b'), true)
    await phone.backUpNow()
    expect([phone.cloudStatus.value, phone.cloud.value.dirty]).toEqual(['waiting', true])
    expect(phone.cloudMessage.value).toMatch(/^Can't reach the backup server/)
    network = 'up'
    const again = await open(phone)
    expect(ids(again)).toEqual(['a', 'b'])
    wake()
    await saved(again)
    expect((await copies(id)).slice(before).map((c) => c.workouts)).toEqual([2])
  })

  it('tries again by itself when the server comes back', async () => {
    const { phone } = await inside(workout('a'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      network = 'down'
      phone.upsertSession(workout('b'), true)
      await phone.backUpNow()
      network = 'up'
      vi.advanceTimersByTime(14_000)
      expect(phone.cloudStatus.value).toBe('waiting')
      vi.advanceTimersByTime(1500)
    } finally {
      vi.useRealTimers()
    }
    await saved(phone)
  })

  it('a phone that was emptied does not save that by itself', async () => {
    const { phone, id } = await inside(workout('a'))
    const before = (await copies(id)).length
    phone.sessions.value = []
    await phone.saveCloud({ dirty: true })
    await phone.backUpNow()
    expect(await copies(id)).toHaveLength(before)
    await phone.backUpNow(true) // asked for: it does
    expect(await copies(id)).toHaveLength(before + 1)
  })

  describe('while the app is used', () => {
    const set = (id: string, at: number) => ({ id, type: 'n' as const, w: 60, r: 8, done: true, at })
    const training = (...sets: ReturnType<typeof set>[]): Session => ({ ...ongoing('w'), start: Date.now(), entries: [{ id: 'e', ex: 'BARBELL_BENCH_PRESS', sets }] })
    /** The same phone, opened again with the time in our hands. */
    const opened = async (phone: Phone) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
      const again = await open(phone)
      await vi.waitFor(() => expect(again.cloudStatus.value).toBe('idle'))
      return again
    }
    /** That long on the screen, or away from it. */
    const spend = async (ms: number, seen = true) => {
      vi.stubGlobal('document', { ...document, visibilityState: seen ? 'visible' : 'hidden' })
      wake()
      await vi.advanceTimersByTimeAsync(ms)
    }
    afterEach(() => {
      vi.stubGlobal('document', { ...document, visibilityState: 'visible' })
      vi.useRealTimers()
    })

    it('a minute saves the workout in progress as it is, once each time', async () => {
      const { phone, id } = await inside(workout('a'))
      const before = (await copies(id)).length
      const again = await opened(phone)
      again.upsertSession(training(set('s1', Date.now() + 1)), true)
      await spend(50_000)
      expect(await copies(id)).toHaveLength(before)
      await spend(30_000, false)
      await spend(5_000)
      expect(await copies(id)).toHaveLength(before)
      await spend(6_000)
      await vi.waitFor(async () => expect(await copies(id)).toHaveLength(before + 1))
      const { data, workouts } = (await copies(id)).at(-1)
      expect([workouts, data.sessions.map((s: Session) => s.id)]).toEqual([1, ['a', 'w']])
      // the rest of the workout is still the same time…
      again.upsertSession(training(set('s1', T), set('s2', Date.now())), true)
      await spend(180_000, false)
      await spend(600_000)
      expect(await copies(id)).toHaveLength(before + 1)
      // …and after a while away, another
      await spend(11 * 60_000, false)
      await spend(61_000)
      await vi.waitFor(async () => expect(await copies(id)).toHaveLength(before + 2))
      expect((await copies(id)).at(-1).data.sessions[1].entries[0].sets).toHaveLength(2)
    })

    it('with nothing new it only sees that the last one is still there', async () => {
      const { phone, id } = await inside(workout('a'))
      const before = await copies(id)
      const again = await opened(phone)
      const saved = again.cloud.value.lastUpload!
      await spend(61_000)
      await vi.waitFor(() => expect(again.cloud.value.lastUpload).toBeGreaterThan(saved + 59_000))
      expect(await copies(id)).toEqual(before)
      // and if it isn't, it's saved again
      await server.query('delete from private.account_copies where account = $1', [id])
      await spend(11 * 60_000, false)
      await spend(61_000)
      await vi.waitFor(async () => expect((await copies(id)).map((c) => c.workouts)).toEqual([1]))
    })

    it('a newer one of another phone stays the newest', async () => {
      const { phone, username, id } = await inside(workout('a'))
      const other = await logIn(username)
      other.upsertSession(workout('b'), true)
      await saved(other)
      const before = await copies(id)
      const again = await opened(phone)
      const was = again.cloud.value.lastUpload
      await spend(61_000)
      await spend(1_000)
      expect(await copies(id)).toEqual(before)
      expect(again.cloud.value.lastUpload).toBe(was)
    })
  })
})

describe('halfway', () => {
  it('nothing is saved until what the account has is here, and it goes on when the app comes back', async () => {
    const { username, id } = await inside(workout('a'))
    const before = (await copies(id)).length
    const phone = await open()
    phone.upsertSession(workout('b'), true)
    await phone.logIn(username, PASSWORD)
    network = /amethyst_copy_/
    await expect(phone.settle()).rejects.toThrow()
    expect([phone.cloudStatus.value, phone.cloud.value.behind]).toEqual(['waiting', true])
    network = 'up'
    expect(await phone.allSaved()).toBe(false)
    await phone.backUpNow(true)
    expect(await copies(id)).toHaveLength(before)

    const again = await open(phone)
    await vi.waitFor(() => expect(ids(again)).toEqual(['a', 'b']))
    await saved(again)
    expect((await copies(id)).at(-1).workouts).toBe(2)
  })
})

describe('from before accounts', () => {
  it('the copies of the backup key and the place in Friends go to the account by themselves', async () => {
    const [key, place, leo] = [newSecret(), newSecret(), newSecret()]
    const old = { app: 'amethyst', version: 1, exportedAt: '2026-01-01', settings: {}, sessions: [workout('lost')], routines: [], body: [], customExercises: [], friends: { secret: place, name: 'Eva' } }
    await server.rpc('amethyst_backup_save', { p_key: key, p_data: old, p_workouts: 1, p_last_workout: null })
    const { body: mine } = await server.rpc('amethyst_friends_join', { p_secret: place, p_name: 'Eva', p_look: {}, p_sharing: true })
    await server.rpc('amethyst_friends_join', { p_secret: leo, p_name: 'Leo', p_look: {}, p_sharing: true })
    await server.rpc('amethyst_friends_ask', { p_secret: leo, p_code: mine.me.code })

    const phone = await open()
    phone.upsertSession(workout('here'), true)
    phone.cloud.value = { key, lastUpload: T, lastWorkouts: 1, dirty: false }
    phone.friends.value = { ...phone.friends.value, secret: place, me: { name: 'Eva', sharing: true }, known: ['1/x'] }
    await phone.signUp('eva', 'eva@example.com', PASSWORD)
    await phone.settle()
    expect(ids(phone)).toEqual(['here', 'lost'])
    expect(phone.cloud.value.key).toBeUndefined()
    expect(phone.friends.value).toMatchObject({ me: { name: 'Eva', sharing: true }, known: ['1/x'] })
    expect(phone.friends.value.secret).toBeUndefined()
    expect(phone.friends.value.askedMe.map((p) => p.name)).toEqual(['Leo'])
    await saved(phone)
    const all = await copies(phone.account.value.id!)
    expect(all.map((c) => c.workouts)).toEqual([1, 2])
    // no copy says who anybody was in Friends
    expect(JSON.stringify(all)).not.toContain(place)
    // the old one is still where it was
    expect((await server.query('select count(*)::int as n from private.backups'))[0].n).toBe(1)

    // his friend, who has an account too, is found by that username
    const { phone: her, username } = await inside()
    await her.joinFriends('Zoe')
    expect((await phone.askFriend(username)).person).toMatchObject({ name: 'Zoe', username })
    expect(await phone.askFriend('nobody-at-all').catch(phone.friendsErrorText)).toMatch(/^Nobody has that username/)
  })

  it('a place in Friends that was already left is forgotten', async () => {
    const phone = await open()
    phone.friends.value = { ...phone.friends.value, secret: newSecret(), me: { name: 'Eva', sharing: true } }
    await phone.signUp('gone', 'gone@example.com', PASSWORD)
    await phone.settle()
    expect([phone.friends.value.me, phone.friends.value.secret, phone.friendsOn.value]).toEqual([undefined, undefined, false])
  })
})

describe('Friends goes with the account', () => {
  it('is there on another phone, and what it sees is sent from any of them', async () => {
    const { phone, username } = await inside(workout('a'))
    await phone.joinFriends('Eva')
    const other = await logIn(username)
    expect(other.friends.value.me).toEqual({ name: 'Eva', sharing: true })
    // turned off there: here too, as soon as it asks
    await other.leaveFriends()
    await phone.refreshFriends()
    expect(phone.friendsOn.value).toBe(false)
    expect(phone.signedIn.value).toBe(true)
  })
})

describe('getting out', () => {
  it('the password changed on another phone: this one is out with its data, and goes on after logging in', async () => {
    const { phone, username, id } = await inside(workout('a'))
    const other = await logIn(username)
    await other.changePassword(PASSWORD, 'other1234')
    phone.upsertSession(workout('b'), true)
    await phone.backUpNow()
    expect(phone.account.value).toMatchObject({ id, username })
    expect(phone.signedIn.value).toBe(false)
    expect(ids(phone)).toEqual(['a', 'b'])
    // it's asked who it is when the app is opened again
    const again = await open(phone)
    expect(again.gate.value).toBe(true)
    await again.logIn(username, 'other1234')
    expect(again.account.value.whose).toBeUndefined()
    await again.settle()
    await saved(again)
    expect((await copies(id)).at(-1).workouts).toBe(2)
  })

  it('logging out saves what was left and empties the phone', async () => {
    const { phone, id } = await inside(workout('a'))
    await phone.updateSettings({ lang: 'es', name: 'Eva' })
    phone.upsertSession(workout('b'), true)
    expect(await phone.logOut()).toBe(true)
    expect((await copies(id)).at(-1).workouts).toBe(2)
    expect([phone.account.value, phone.cloud.value, phone.sessions.value, phone.gate.value]).toEqual([{}, {}, [], true])
    // the language is the phone's
    expect([phone.settings.value.lang, phone.settings.value.name]).toEqual(['es', undefined])
    const again = await open(phone)
    expect([again.account.value, ids(again), again.gate.value]).toEqual([{}, [], true])
    await vi.waitFor(async () => expect(await server.query('select 1 from private.account_phones where account = $1', [id])).toEqual([]))
  })

  it('without a connection it is not done until it is said to', async () => {
    const { phone } = await inside(workout('a'))
    network = 'down'
    // everything is in the account already
    phone.upsertSession(workout('b'), true)
    expect(await phone.logOut()).toBe(false)
    expect([ids(phone), phone.signedIn.value]).toEqual([['a', 'b'], true])
    expect(await phone.logOut(true)).toBe(true)
    expect(ids(phone)).toEqual([])
  })

  it('deleting the account takes its password, and leaves nothing', async () => {
    const { phone, id } = await inside(workout('a'))
    await phone.joinFriends('Eva')
    expect(await phone.deleteAccount('nope1234').catch((e) => e.code)).toBe('wrong')
    expect(ids(phone)).toEqual(['a'])
    await phone.deleteAccount(PASSWORD)
    expect([phone.account.value, ids(phone), phone.friendsOn.value, phone.gate.value]).toEqual([{}, [], false, true])
    expect(await copies(id)).toEqual([])
    expect(await server.query('select 1 from private.friend_people where account = $1', [id])).toEqual([])
  })
})

describe('somebody else on the same phone', () => {
  /** A phone that was in one account, was taken out of it, and gets into another. */
  async function swap() {
    const first = await inside(workout('theirs'))
    const second = await inside(workout('mine'))
    await first.phone.saveAccount({ ...first.phone.account.value, secret: undefined })
    const phone = await logIn(second.username, first.phone)
    return { phone, first, second, before: (await copies(second.id)).length }
  }

  it('nothing goes to the account until it is said whose the data is', async () => {
    const { phone, first, second, before } = await swap()
    expect(phone.account.value).toMatchObject({ username: second.username, whose: first.username })
    await phone.backUpNow(true)
    expect(await copies(second.id)).toHaveLength(before)
    const again = await open(phone)
    expect(again.gate.value).toBe(true)
    await again.keepData(true)
    await again.settle()
    await saved(again)
    expect(ids(again)).toEqual(['mine', 'theirs'])
    expect((await copies(second.id)).at(-1).workouts).toBe(2)
    expect((await copies(first.id)).at(-1).workouts).toBe(1)
  })

  it('or it leaves the phone', async () => {
    const { phone, second } = await swap()
    await phone.keepData(false)
    await phone.settle()
    expect(ids(phone)).toEqual(['mine'])
    expect(phone.account.value).toMatchObject({ username: second.username })
    expect(phone.account.value.whose).toBeUndefined()
  })
})

describe('when it asks who this is', () => {
  it('on a new phone, but not without a connection nor in the middle of a workout', async () => {
    expect((await open()).gate.value).toBe(true)
    vi.stubGlobal('navigator', { onLine: false })
    const phone = await open()
    expect(phone.gate.value).toBe(false)
    vi.stubGlobal('navigator', { onLine: true })
    phone.upsertSession(ongoing('w'), true)
    wake()
    expect(phone.gate.value).toBe(false)
    phone.upsertSession(workout('w'), true)
    // not as soon as it's finished: when the app comes back
    expect(phone.gate.value).toBe(false)
    wake()
    expect(phone.gate.value).toBe(true)
    phone.later()
    wake()
    expect(phone.gate.value).toBe(false)
  })

  it('and not to who is in', async () => {
    const { phone } = await inside()
    expect((await open(phone)).gate.value).toBe(false)
  })
})
