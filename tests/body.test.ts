import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ageBand, bmi, BMI_ZONES, bodyFatZones, isFat, navyBodyFat, WAIST_HEIGHT_ZONES, weightAtBmi, zoneFrom, zoneOf } from '../src/lib/health'
import { fmtSets, MUSCLE_ORDER, muscleLevel, muscleShare, muscleWork } from '../src/lib/muscles'
import type { Exercise, Session } from '../src/lib/types'

const data = JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { muscles: string[]; ex: Exercise[] }
const lib = data.ex
const byId = new Map(lib.map((e) => [e.id, e]))
const get = (id: string) => byId.get(id)!

describe('healthy ranges', () => {
  it('BMI uses the WHO categories (with joke names)', () => {
    expect(bmi(81.6, 178)).toBeCloseTo(25.75, 2)
    expect(zoneOf(BMI_ZONES, 15.9).label).toBe('Walking Skeleton')
    expect(zoneOf(BMI_ZONES, 18.4).label).toBe('Noodle')
    expect(zoneOf(BMI_ZONES, 18.5).label).toBe('Fits in Economy')
    expect(zoneOf(BMI_ZONES, 24.99).label).toBe('Fits in Economy')
    expect(zoneOf(BMI_ZONES, 25).label).toBe('Big Boy')
    expect(zoneOf(BMI_ZONES, 32).label).toBe('Chonker')
    expect(zoneOf(BMI_ZONES, 37).label).toBe('Humongous')
    expect(zoneOf(BMI_ZONES, 52).label).toBe('Has Its Own Gravity')
    expect(weightAtBmi(25, 178)).toBeCloseTo(79.21, 2)
  })
  it('body fat follows the ACE chart for men and women (with joke names)', () => {
    const men = bodyFatZones('male')
    const women = bodyFatZones('female')
    const names = ['Chicken Breast', 'Greek Statue', 'Beach Ready', 'Dad Bod', 'Pork Belly']
    expect([4, 10, 16, 20, 30].map((v) => zoneOf(men, v).label)).toEqual(names)
    expect([12, 18, 23, 28, 35].map((v) => zoneOf(women, v).label)).toEqual(names)
    expect(zoneOf(men, 1).label).toBe('Anatomy Poster')
    expect(zoneFrom(men, zoneOf(men, 16))).toBe(14)
    expect(zoneFrom(men, men[0])).toBe(-Infinity)
  })
  it('body fat goes by age from the age of 20 on, and by the ACE chart when it is not known', () => {
    const from = (sex: 'male' | 'female', age?: number) => {
      const zones = bodyFatZones(sex, age)
      return ['Greek Statue', 'Dad Bod', 'Pork Belly'].map((name) => zoneFrom(zones, zones.find((z) => z.label === name)!))
    }
    expect(from('male', 29)).toEqual([8, 20, 25])
    expect(from('male', 45)).toEqual([11, 22, 28])
    expect(from('female', 39)).toEqual([21, 33, 39])
    expect(from('female', 84)).toEqual([24, 36, 42])
    expect(from('male', 17)).toEqual(from('male'))
    expect([ageBand(19), ageBand(20)?.to, ageBand(40)?.from, ageBand(90)?.from]).toEqual([undefined, 39, 40, 60])
    for (const sex of ['male', 'female'] as const)
      for (const age of [undefined, 25, 50, 70]) bodyFatZones(sex, age).reduce((was, z) => (expect(z.to).toBeGreaterThan(was), z.to), 0)
    // the same body, fat at 30 and muscle at 65
    const kg = weightAtBmi(27, 178)
    expect([isFat('male', kg, 178, 23, 30), isFat('male', kg, 178, 23, 65)]).toEqual([true, false])
  })
  it('fat from a BMI of 25, unless the body fat says that it is muscle; thin when it is not known', () => {
    const at = (value: number) => weightAtBmi(value, 178)
    expect(isFat('male', at(24.9), 178)).toBe(false)
    expect(isFat('male', at(25.1), 178)).toBe(true)
    expect(isFat('male', at(27), 178, 17)).toBe(false)
    expect(isFat('male', at(27), 178, 18)).toBe(true)
    expect(isFat('female', at(27), 178, 18)).toBe(false)
    expect(isFat('female', at(27), 178, 26)).toBe(true)
    // little weight is never fat, whatever the body fat
    expect(isFat('male', at(22), 178, 30)).toBe(false)
    expect(isFat('male', undefined, 178, 30)).toBe(false)
    expect(isFat('male', 120)).toBe(false)
  })

  it('waist-to-height: under half your height is healthy', () => {
    expect(zoneOf(WAIST_HEIGHT_ZONES, 86.5 / 178).label).toBe('Healthy')
    expect(zoneOf(WAIST_HEIGHT_ZONES, 0.55).label).toBe('Increased risk')
    expect(zoneOf(WAIST_HEIGHT_ZONES, 0.62).label).toBe('High risk')
  })
  it('U.S. Navy body fat estimate', () => {
    // 495 / (1.0324 − 0.19077·log10(47) + 0.15456·log10(178)) − 450
    expect(navyBodyFat('male', 178, 39.5, 86.5)).toBe(16.4)
    expect(navyBodyFat('female', 165, 33, 76, 100)).toBeGreaterThan(25)
    expect(navyBodyFat('female', 165, 33, 76)).toBeNull()
    expect(navyBodyFat('male', 178, 40, 38)).toBeNull()
  })
})

describe('muscles', () => {
  it('every exercise uses known muscles; only stretches keep "full body"', () => {
    for (const e of lib) for (const m of [...e.pm, ...e.sm]) expect(data.muscles, e.id).toContain(m)
    const strength = lib.filter((e) => e.c !== 'stretching')
    expect(strength.every((e) => e.pm.length > 0 && e.pm.every((m) => (MUSCLE_ORDER as readonly string[]).includes(m)))).toBe(true)
    expect(strength.every((e) => e.sm.every((m) => (MUSCLE_ORDER as readonly string[]).includes(m) && !e.pm.includes(m)))).toBe(true)
  })
  it('splits the shoulders and adds the muscles that help', () => {
    expect(get('BARBELL_BENCH_PRESS')).toMatchObject({ pm: ['chest'], sm: ['front delts', 'triceps'] })
    expect(get('LATERAL_RAISE_GENERIC').pm).toEqual(['side delts'])
    expect(get('FACE_PULL').pm).toEqual(['rear delts'])
    expect(get('BARBELL_DEADLIFT').pm).toEqual(['glutes', 'hamstrings', 'lower back'])
    expect(get('BARBELL_DEADLIFT').sm).toEqual(expect.arrayContaining(['forearms', 'traps', 'adductors']))
    expect(get('RUSSIAN_TWIST').pm).toEqual(['obliques'])
    expect(get('HANGING_LEG_RAISE').pm).toEqual(['abdominals', 'hip flexors'])
    expect(get('TIBIALIS_RAISE').pm).toEqual(['shins'])
    const machine = lib.find((e) => e.en === 'Machine Assisted Pull Up')!
    expect(machine.pm).toEqual(['lats']) // "machine" contains "chin" but it is not a chin-up
  })
  it('a set counts 1 for main muscles and ½ for secondary ones; stretches count nothing', () => {
    const share = muscleShare(get('BARBELL_BENCH_PRESS'))
    expect(Object.fromEntries(share)).toEqual({ chest: 1, 'front delts': 0.5, triceps: 0.5 })
    expect(muscleShare(lib.find((e) => e.c === 'stretching')!).size).toBe(0)
    const legacy: Exercise = { ...get('BARBELL_BENCH_PRESS'), id: 'c1', custom: true, pm: ['shoulders'], sm: ['full body'] }
    const m = muscleShare(legacy)
    expect(m.get('front delts')).toBe(1)
    expect(m.get('side delts')).toBe(1)
    expect(m.get('quadriceps')).toBe(0.5)
  })
  it('adds up the working sets of a workout', () => {
    const set = (id: string, type: 'n' | 'w' = 'n', done = true) => ({ id, type, w: 60, r: 8, done })
    const s: Session = {
      id: 's',
      name: 'Push',
      start: 1,
      end: 2,
      entries: [
        { id: 'a', ex: 'BARBELL_BENCH_PRESS', sets: [set('1', 'w'), set('2'), set('3'), set('4', 'n', false)] },
        { id: 'b', ex: 'TRICEPS_PRESSDOWN', sets: [set('5'), set('6'), set('7')] },
      ],
    }
    const w = muscleWork([s], byId)
    expect(w.get('chest')).toBe(2)
    expect(w.get('triceps')).toBe(4)
    expect(w.get('front delts')).toBe(1)
    expect(muscleWork([{ ...s, end: undefined }], byId).size).toBe(0)
  })
  it('levels and labels', () => {
    expect([0, 0.5, 2.5, 5, 7.5, 10].map((v) => muscleLevel(v, 10))).toEqual([0, 1, 1, 2, 3, 4])
    expect([0.5, 1, 2.5, 3, 6.75].map(fmtSets)).toEqual(['½', '1', '2½', '3', '7'])
  })
})
