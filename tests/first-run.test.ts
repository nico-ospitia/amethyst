import { describe, expect, it, vi } from 'vitest'
import { EQUIPMENT_CHOICES } from '../src/lib/body-state'
import { type Answers, type Ask, blankAnswers, bulkOf, GEAR, GEAR_OF, heightOf, pageOf, pointsAt, settingsOf, SKIP, weightOf } from '../src/lib/first-run'
import { bmi } from '../src/lib/health'
import { ageOf } from '../src/lib/zodiac'

vi.mock('../src/lib/router', () => ({ go: () => {}, route: { peek: () => ({ name: 'workout' }) } }))

const NOW = new Date(2026, 11, 31, 12).getTime()
const say = (more: Partial<Answers>): Answers => ({ ...blankAnswers(), ...more })
const ALL: Ask[] = ['lang', 'home', 'name', 'avatar', 'units', 'height', 'weight', 'age', 'sign', 'level', 'days', 'place', 'account', 'ready']

describe('what the first run sets', () => {
  it('is what they said', () => {
    const s = settingsOf(say({ name: ' Ana ', sex: 'female', units: 'metric', height: 165, age: 31, sign: 'taurus', level: 2, days: 4 }), NOW)
    expect(s).toMatchObject({ name: 'Ana', sex: 'female', units: 'metric', height: 165, sign: 'taurus', level: 2, goal: 4 })
    expect(ageOf(s.born, NOW)).toBe(31)
  })

  it('leaves out what they skip, even if they had begun to answer it', () => {
    const s = settingsOf(say({ name: 'Ana', age: 31, sign: 'taurus', place: 'home', gear: [], skipped: [...SKIP] }), NOW)
    expect([s.name, s.born, s.sign, s.equipment]).toEqual([undefined, undefined, undefined, undefined])
    expect(settingsOf(say({ name: 'Ana 💪' }), NOW).name).toBeUndefined()
  })

  it('takes the sign apart from the age', () => {
    const s = settingsOf(say({ age: 31, sign: 'leo', skipped: ['age'] }), NOW)
    expect([s.sign, s.born]).toEqual(['leo', undefined])
    expect(ageOf(settingsOf(say({ age: 31, sign: 'leo', skipped: ['sign'] }), NOW).born, NOW)).toBe(31)
  })

  it('gives a gym everything but what they say it lacks, and the other places only what they have', () => {
    const at = (place: Answers['place'], gear = GEAR_OF[place]) => settingsOf(say({ place, gear }), NOW).equipment
    expect(at('gym')).toBeUndefined()
    const noCable = at('gym', GEAR_OF.gym.filter((g) => g !== 'cable'))!
    expect(EQUIPMENT_CHOICES.filter((q) => !noCable.includes(q))).toEqual(['cable'])
    expect(at('basic')).toEqual(['dumbbell', 'barbell', 'plate', 'pull-up bar'])
    expect(at('home')).toEqual([])
    // all of it is equipment the app knows
    for (const q of Object.values(GEAR).flat()) expect(EQUIPMENT_CHOICES).toContain(q)
  })

  it('begins the rulers at the usual height, and at a weight that is neither thin nor fat for it', () => {
    for (const a of [say({ sex: 'male' }), say({ sex: 'female' }), say({ height: 150 }), say({ height: 200 })]) expect(bmi(weightOf(a), heightOf(a))).toBeCloseTo(23, 0)
  })
})

describe('its pages', () => {
  it('go on after one that is no longer there', () => {
    expect(pageOf(say({ at: 'age' }), ALL)).toBe('age')
    expect(pageOf(say({ at: 'home' }), ALL.filter((q) => q !== 'home'))).toBe('name')
    expect(pageOf(say({ at: 'account' }), ALL.filter((q) => q !== 'account'))).toBe('ready')
  })

  it('bring out a point of the geode with each answer, and all twelve at the end', () => {
    for (const list of [ALL, ALL.filter((q) => q !== 'home'), ALL.filter((q) => q !== 'account')]) {
      const out = list.filter((q) => q !== 'home').map((q) => pointsAt(q, list))
      expect(out[0]).toBe(0)
      expect(out.at(-1)).toBe(12)
      out.slice(1).forEach((n, i) => expect(n - out[i]).toBeGreaterThanOrEqual(out.length === 13 ? 1 : 0))
    }
  })
})

describe('the small avatar', () => {
  it('goes from thin to fat with the weight, and is itself at a BMI of 23', () => {
    const at = (b: number) => bulkOf(b * 1.76 ** 2, 176)
    expect(at(23)).toBeCloseTo(0, 5)
    expect([at(12), at(16), at(41), at(60)].map((x) => +x.toFixed(3))).toEqual([-1, -1, 1, 1])
    for (let b = 12; b < 60; b += 0.5) expect(at(b + 0.5)).toBeGreaterThanOrEqual(at(b))
  })
})
