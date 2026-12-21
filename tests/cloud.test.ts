import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { backUpNow, cloud, cloudStatus, listCopies, resetCloud, restoreCopy, startCloud, turnOff, turnOn } from '../src/lib/cloud'
import { CLOUD_API_KEY, CLOUD_URL } from '../src/lib/cloud-config'
import { extractKey, formatKey, generateKey, isValidKey, normalizeKey } from '../src/lib/cloud-key'
import * as db from '../src/lib/db'
import { sessions, upsertSession } from '../src/lib/state'
import type { Session } from '../src/lib/types'
// eslint-disable-next-line @typescript-eslint/no-require-imports
import fake from './fake-cloud.cjs'

describe('backup keys', () => {
  it('are 24 characters of Crockford base32, 120 random bits', () => {
    const k = generateKey()
    expect(isValidKey(k)).toBe(true)
    expect(new Set(Array.from({ length: 50 }, generateKey)).size).toBe(50)
    expect(generateKey(() => new Uint8Array(15))).toBe('0'.repeat(24))
    expect(generateKey(() => new Uint8Array(15).fill(255))).toBe('Z'.repeat(24))
  })
  it('read the way people type and paste them', () => {
    const k = 'K7QM3XRAPZ9DH2VWT6NBEJ4C'
    expect(formatKey(k)).toBe('K7QM-3XRA-PZ9D-H2VW-T6NB-EJ4C')
    expect(normalizeKey('k7qm 3xra-pz9d h2vw t6nb ej4c')).toBe(k)
    expect(normalizeKey('O0Il')).toBe('0011')
    expect(extractKey('Amethyst backup key: K7QM-3XRA-PZ9D-H2VW-T6NB-EJ4C')).toBe(k)
    expect(isValidKey('K7QM3XRAPZ9DH2VWT6NBEJ4U')).toBe(false) // U isn't used
    expect(isValidKey('K7QM')).toBe(false)
  })
})

const workout = (id: string, end?: number): Session => ({ id, name: 'Push', start: 1_700_000_000_000, end, entries: [] })

describe('cloud backup', () => {
  let server: ReturnType<typeof fake.createFakeCloud>
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    expect(url.startsWith(`${CLOUD_URL}/rest/v1/rpc/`)).toBe(true)
    expect((init.headers as Record<string, string>).apikey).toBe(CLOUD_API_KEY)
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined()
    const r = server.handle(url.split('/rpc/')[1], JSON.parse(init.body as string))
    return new Response(JSON.stringify(r.body), { status: r.status })
  })

  beforeAll(async () => {
    await db.initStorage() // no IndexedDB in Node: in-memory storage
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('document', { addEventListener() {}, visibilityState: 'visible' })
    vi.stubGlobal('addEventListener', () => {})
    await startCloud()
  })
  beforeEach(async () => {
    server = fake.createFakeCloud()
    resetCloud()
    await db.clearAll()
    sessions.value = []
  })

  it('turning on saves the first copy and claims the backup', async () => {
    upsertSession(workout('a', 1_700_000_100_000), true)
    const r = await turnOn()
    expect('key' in r && isValidKey(r.key)).toBe(true)
    expect(cloud.value).toMatchObject({ lastWorkouts: 1, dirty: false })
    expect(server.state().copies).toHaveLength(1)
    expect(server.calls[0].args).toMatchObject({ p_workouts: 1, p_last_workout: new Date(1_700_000_100_000).toISOString() })
    expect(await db.getKV('cloud')).toMatchObject({ key: cloud.value.key })
  })

  it('a second phone with another key is told the backup is taken', async () => {
    await turnOn()
    resetCloud()
    expect(await turnOn()).toEqual({ taken: true })
    expect(cloud.value.key).toBeUndefined()
  })

  it('finishing a workout uploads a new copy shortly after', async () => {
    await turnOn()
    vi.useFakeTimers()
    try {
      upsertSession(workout('w1'), true) // in progress: no upload
      await vi.advanceTimersByTimeAsync(3000)
      expect(server.state().copies).toHaveLength(1)
      upsertSession(workout('w1', 1_700_000_200_000), true) // finished
      expect(cloud.value.dirty).toBe(true)
      await vi.advanceTimersByTimeAsync(3000)
      expect(server.state().copies).toHaveLength(2)
      expect(server.state().copies[1].workouts).toBe(1)
      expect(cloud.value.dirty).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('offline: keeps the change and uploads when the connection is back', async () => {
    await turnOn()
    vi.useFakeTimers()
    try {
      vi.stubGlobal('navigator', { onLine: false })
      upsertSession(workout('w2', 1_700_000_300_000), true)
      await vi.advanceTimersByTimeAsync(2000)
      expect(cloudStatus.value).toBe('waiting')
      expect(cloud.value.dirty).toBe(true)
      vi.stubGlobal('navigator', { onLine: true })
      await vi.advanceTimersByTimeAsync(16_000) // first retry after 15 s
      expect(cloudStatus.value).toBe('idle')
      expect(cloud.value.dirty).toBe(false)
      expect(server.state().copies).toHaveLength(2)
    } finally {
      vi.stubGlobal('navigator', { onLine: true })
      vi.useRealTimers()
    }
  })

  it('an emptied phone does not upload over a copy with workouts', async () => {
    upsertSession(workout('a', 1_700_000_100_000), true)
    await turnOn()
    sessions.value = []
    await db.clearAll()
    await db.setKV('cloud', cloud.value)
    cloud.value = { ...cloud.value, dirty: true }
    await backUpNow()
    expect(server.state().copies).toHaveLength(1)
    await backUpNow(true) // asked for explicitly: allowed
    expect(server.state().copies).toHaveLength(2)
  })

  it('restores a copy on a new phone and keeps backing up with its key', async () => {
    upsertSession(workout('a', 1_700_000_100_000), true)
    const r = await turnOn()
    const key = 'key' in r ? r.key : ''
    // new phone
    resetCloud()
    sessions.value = []
    await db.clearAll()
    const list = await listCopies(key)
    expect(list.claimed).toBe(true)
    const res = await restoreCopy(key, list.copies[0].id)
    expect(res.workouts).toBe(1)
    expect(sessions.value.map((s) => s.id)).toEqual(['a'])
    expect(cloud.value.key).toBe(key)
    await backUpNow()
    expect(server.state().copies).toHaveLength(2)
  })

  it('restoring a copy made during a workout keeps the sets logged since then', async () => {
    const set = { id: 's1', type: 'n' as const, w: 60, r: 8, done: true }
    const started: Session = { ...workout('w'), entries: [{ id: 'e', ex: 'BARBELL_BENCH_PRESS', sets: [{ id: 's1', type: 'n', done: false }] }] }
    const logged: Session = { ...started, entries: [{ ...started.entries[0], sets: [set] }] }
    upsertSession(started, true)
    const r = await turnOn() // the copy has the workout just started
    const key = 'key' in r ? r.key : ''
    const { copies } = await listCopies(key)

    // still in progress on this phone
    upsertSession(logged, true)
    await restoreCopy(key, copies[0].id)
    expect(sessions.value).toEqual([logged])

    // finished since then
    const finished = { ...logged, end: 1_700_000_400_000 }
    upsertSession(finished, true)
    await restoreCopy(key, copies[0].id)
    expect(sessions.value).toEqual([finished])
    expect(await db.getAll('sessions')).toEqual([finished])

    // a phone without it gets the workout in progress back
    sessions.value = []
    await db.clearAll()
    await restoreCopy(key, copies[0].id)
    expect(sessions.value).toEqual([started])
  })

  it('restoring a finished workout still brings back the copy', async () => {
    upsertSession(workout('a', 1_700_000_100_000), true)
    const r = await turnOn()
    const key = 'key' in r ? r.key : ''
    upsertSession({ ...workout('a', 1_700_000_100_000), name: 'Renamed' }, true)
    await restoreCopy(key, null)
    expect(sessions.value.map((s) => s.name)).toEqual(['Push'])
  })

  it('a wrong key stops automatic uploads', async () => {
    await turnOn()
    const { owner } = server.state()
    cloud.value = { ...cloud.value, key: owner === 'K7QM3XRAPZ9DH2VWT6NBEJ4C' ? 'ABCDEFGHJKMNPQRSTVWXYZ01' : 'K7QM3XRAPZ9DH2VWT6NBEJ4C', dirty: true }
    await backUpNow()
    expect(cloudStatus.value).toBe('error')
    const calls = server.calls.length
    await backUpNow()
    expect(server.calls.length).toBe(calls)
  })

  it('turning off can delete every cloud copy', async () => {
    await turnOn()
    await turnOff(true)
    expect(server.state()).toEqual({ owner: null, copies: [] })
    expect(cloud.value).toEqual({})
    expect(cloudStatus.value).toBe('off')
  })
})
