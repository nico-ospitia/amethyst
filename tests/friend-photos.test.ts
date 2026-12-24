import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as db from '../src/lib/db'
import { library } from '../src/lib/exercises'
import { forgetFriends, friends, photos, refreshFriends, resumeFriends, shareNow } from '../src/lib/friends'
import { photoData } from '../src/lib/photo'
import { account, settings } from '../src/lib/state'
import { DEFAULT_SETTINGS } from '../src/lib/types'

const LEO = 7
const ANA = 8
const jpeg = (fill: number) => `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, ...Array(300).fill(fill)]).toString('base64')}`
const person = (id: number, name: string) => ({ id, name, look: {}, since: '2026-01-01T00:00:00Z', sharing: true, board: null, at: '2026-01-01T00:00:00Z' })

describe('photos in Friends', () => {
  /** What the server has: my photo, theirs by person, and who they are. */
  let mine: string | null
  let theirs: Record<number, { v: string; photo: string }>
  let pals: number[]
  let calls: { fn: string; args: Record<string, unknown> }[]
  let refuses: string | undefined
  const said = (fn: string) => calls.filter((c) => c.fn === fn)

  const server = (fn: string, args: Record<string, unknown>): [number, unknown] => {
    calls.push({ fn, args })
    if (fn === 'photo') {
      if (refuses) return [400, { message: refuses }]
      mine = args.p_photo as string | null
      return [204, null]
    }
    if (fn === 'photos') {
      const have = args.p_have as Record<string, string>
      // two at a time, instead of 30
      let left = 2
      return [200, Object.entries(theirs).map(([id, p]) => ({ person: Number(id), v: p.v, ...(have[id] !== p.v && left-- > 0 ? { photo: photoData(p.photo) } : {}) }))]
    }
    if (fn === 'state' || fn === 'edit') return [200, { me: { name: 'Eva', sharing: true, shared: 0 }, friends: pals.map((id) => person(id, `P${id}`)), asked_me: [], i_asked: [] }]
    if (fn === 'reactions') return [200, { to_me: [], mine: [] }]
    return [200, fn === 'share' ? 0 : []]
  }

  beforeAll(async () => {
    await db.initStorage()
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const [status, body] = server(url.split('/rpc/amethyst_friends_')[1], JSON.parse(init.body as string))
      return new Response(status === 204 ? null : JSON.stringify(body), { status })
    })
    library.value = [{ id: 'BENCH', en: 'Bench', es: 'Banco', g: '', c: 'strength', eq: [], pm: ['chest'], sm: [], t: 'wr', st: 'Bench', sx: 1 }]
  })
  beforeEach(async () => {
    await forgetFriends()
    settings.value = { ...DEFAULT_SETTINGS }
    ;[mine, theirs, pals, calls, refuses] = [null, {}, [LEO, ANA], [], undefined]
    account.value = { secret: 'S' }
    friends.value = { ...friends.value, me: { name: 'Eva', sharing: true } }
  })

  it('sends mine once, again when it changes, and takes it away', async () => {
    await shareNow()
    expect(said('photo')).toHaveLength(0)
    settings.value = { ...settings.value, photo: jpeg(1) }
    await shareNow()
    await shareNow()
    expect(said('photo')).toHaveLength(1)
    expect(mine).toBe(photoData(jpeg(1)))
    settings.value = { ...settings.value, photo: jpeg(2) }
    await shareNow()
    expect(mine).toBe(photoData(jpeg(2)))
    settings.value = { ...settings.value, photo: undefined }
    await shareNow()
    expect(mine).toBeNull()
    expect(said('photo')).toHaveLength(3)
  })

  it('goes on sharing when the server does not take it', async () => {
    refuses = 'full'
    settings.value = { ...settings.value, photo: jpeg(1) }
    await shareNow()
    expect(said('photo')).toHaveLength(1)
    expect(said('share')).toHaveLength(1)
    // and tries again with what changes next
    refuses = undefined
    await shareNow()
    expect(mine).toBe(photoData(jpeg(1)))
  })

  it('on a phone that has just got into the account, friends see what this phone has', async () => {
    mine = 'old'
    await forgetFriends()
    await resumeFriends()
    await vi.waitFor(() => expect(mine).toBeNull())
  })

  it('asks for each of theirs once, and forgets the ones that go', async () => {
    const [CAT, DAN] = [9, 10]
    pals = [LEO, ANA, CAT, DAN]
    theirs = { [LEO]: { v: 'a', photo: jpeg(1) }, [ANA]: { v: 'b', photo: jpeg(2) }, [CAT]: { v: 'c', photo: jpeg(3) } }
    await refreshFriends()
    expect(photos.value).toEqual({ [LEO]: { v: 'a', url: jpeg(1) }, [ANA]: { v: 'b', url: jpeg(2) }, [CAT]: { v: 'c', url: jpeg(3) } })
    expect(said('photos')).toHaveLength(2)
    await refreshFriends()
    expect(said('photos')).toHaveLength(3)
    expect(said('photos')[2].args.p_have).toEqual({ [LEO]: 'a', [ANA]: 'b', [CAT]: 'c' })
    // one changes, one is taken away, and Cat is no longer a friend
    theirs = { [LEO]: { v: 'a2', photo: jpeg(4) } }
    pals = [LEO, ANA]
    await refreshFriends()
    expect(photos.value).toEqual({ [LEO]: { v: 'a2', url: jpeg(4) } })
    expect(await db.getKV('photos')).toEqual(photos.value)
    await forgetFriends()
    expect(photos.value).toEqual({})
    expect(await db.getKV('photos')).toEqual({})
  })
})
