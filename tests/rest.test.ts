import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRest, OVER_MS, rest, restLabel, restLeft, restShare, setRestLength, startRest, stopRest } from '../src/lib/rest'

const quiet = { sound: () => false }

describe('rest timer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    stopRest()
    vi.useRealTimers()
  })

  it('counts down, says "over" for a moment, then clears itself', () => {
    startRest(90, { setId: 'a', ...quiet })
    expect(restLeft(rest.value!)).toBe(90)
    vi.advanceTimersByTime(30_000)
    expect(restLeft(rest.value!)).toBe(60)
    expect(restShare(rest.value!)).toBeCloseTo(2 / 3)
    vi.advanceTimersByTime(60_000)
    expect(rest.value?.over).toBe(true)
    expect(restLeft(rest.value!)).toBe(0)
    vi.advanceTimersByTime(OVER_MS)
    expect(rest.value).toBeNull()
  })

  it('+15 s and −15 s move the end; taking all of it away just ends the rest', () => {
    startRest(60, quiet)
    addRest(15)
    expect(restLeft(rest.value!)).toBe(75)
    addRest(-15)
    addRest(-15)
    expect(restLeft(rest.value!)).toBe(45)
    vi.advanceTimersByTime(40_000)
    addRest(-15)
    expect(rest.value).toBeNull()
  })

  it('a new length counts from when the rest started', () => {
    startRest(90, quiet)
    vi.advanceTimersByTime(20_000)
    setRestLength(120)
    expect(restLeft(rest.value!)).toBe(100)
    setRestLength(10)
    expect(rest.value).toBeNull()
  })

  it('ticking the next set restarts the rest, and the old one never fires', () => {
    startRest(90, { setId: 'a', ...quiet })
    vi.advanceTimersByTime(50_000)
    startRest(90, { setId: 'b', ...quiet })
    expect(restLeft(rest.value!)).toBe(90)
    expect(rest.value!.setId).toBe('b')
    vi.advanceTimersByTime(45_000)
    expect(rest.value?.over).toBeFalsy()
  })

  it('labels the choices', () => {
    expect([0, 60, 90, 120, 180].map(restLabel)).toEqual(['Off', '1:00', '1:30', '2:00', '3:00'])
  })
})
