import { afterEach, describe, expect, it, vi } from 'vitest'
import { setsCsv } from '../src/lib/backup'
import { sessions } from '../src/lib/state'
import { localStamp } from '../src/lib/util'

afterEach(() => {
  vi.unstubAllEnvs()
  sessions.value = []
})

/** 2026-12-15 01:00 UTC: still the evening of the 14th in Bogotá, already the 15th in Tokyo. */
const AT = Date.UTC(2026, 11, 15, 1, 0)

describe('dates in files', () => {
  it("are the phone's, not UTC", () => {
    vi.stubEnv('TZ', 'America/Bogota')
    expect(localStamp(AT)).toBe('2026-12-14T20:00')
    vi.stubEnv('TZ', 'Asia/Tokyo')
    expect(localStamp(AT)).toBe('2026-12-15T10:00')
    vi.stubEnv('TZ', 'UTC')
    expect(localStamp(AT)).toBe('2026-12-15T01:00')
  })

  it('go back to the same time', () => {
    // right before and after both clock changes of 2026 in New York
    vi.stubEnv('TZ', 'America/New_York')
    for (const ts of [Date.UTC(2026, 2, 8, 6, 59), Date.UTC(2026, 2, 8, 7, 0), Date.UTC(2026, 10, 1, 4, 30), Date.UTC(2026, 10, 1, 7, 0)])
      expect(new Date(localStamp(ts)).getTime()).toBe(ts)
  })

  it('the CSV has the day and time of the workout', async () => {
    vi.stubEnv('TZ', 'America/Bogota')
    sessions.value = [
      { id: 'x', name: 'Push', start: AT, end: AT + 3_600_000, entries: [{ id: 'e', ex: 'BARBELL_BENCH_PRESS', sets: [{ id: 's', type: 'n', w: 60, r: 8, done: true }] }] },
    ]
    expect((await setsCsv().text()).split('\n')[1]).toMatch(/^2026-12-14 20:00,Push,/)
  })
})
