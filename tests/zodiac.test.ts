import { describe, expect, it } from 'vitest'
import { ageOf, bornAround, isSign, SIGNS, SKY } from '../src/lib/zodiac'

const DAY = 86_400_000

describe('the age, kept as a birthday', () => {
  it('counts the years as people do', () => {
    const now = new Date(2026, 11, 31, 12).getTime()
    expect(ageOf('1997-05-05', now)).toBe(29)
    expect(ageOf('1997-12-31', now)).toBe(29)
    expect(ageOf('1998-01-01', now)).toBe(28)
    expect(ageOf(undefined, now)).toBeUndefined()
    expect(ageOf('soon', now)).toBeUndefined()
  })

  it('is the one they said, on any day of the year and with any sign', () => {
    const start = new Date(2027, 0, 1, 23, 30).getTime()
    for (let d = 0; d < 366; d += 5)
      for (const sign of [undefined, ...SIGNS]) for (const age of [13, 28, 90]) expect(ageOf(bornAround(age, sign, start + d * DAY), start + d * DAY)).toBe(age)
  })

  it('falls in their sign, and without one the age lasts for months', () => {
    const now = new Date(2026, 11, 31, 12).getTime()
    expect(bornAround(29, 'taurus', now)).toBe('1997-05-05')
    expect(bornAround(29, 'capricorn', now)).toBe('1997-01-06')
    expect(bornAround(29, 'pisces', now)).toBe('1997-03-06')
    const born = bornAround(29, undefined, now)
    expect([0, 60, 120, 150].map((d) => ageOf(born, now + d * DAY))).toEqual([29, 29, 29, 29])
  })
})

describe('the constellations', () => {
  it('are drawn inside their box, with every star on a line', () => {
    for (const sign of SIGNS) {
      const { stars, lines } = SKY[sign]
      for (const [x, y, r] of stars) expect(x >= 0 && x <= 100 && y >= 0 && y <= 72 && r > 1 && r < 4).toBe(true)
      expect(new Set(lines.flat()).size).toBe(stars.length)
      expect(Math.max(...lines.flat())).toBe(stars.length - 1)
    }
  })

  it('are twelve, and nothing else is a sign', () => {
    expect(SIGNS.length).toBe(12)
    expect(isSign('leo') && !isSign('') && !isSign('ophiuchus')).toBe(true)
  })
})
