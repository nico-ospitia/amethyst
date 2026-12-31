import { msg } from './i18n'
import { localStamp } from './util'

/*
 * The signs of the zodiac: their names, when each begins and its constellation. And how old somebody is: the first run
 * asks for the age, not for the birthday, so one that fits is kept, and the age goes on by itself.
 */

export const SIGNS = ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces'] as const
export type Sign = (typeof SIGNS)[number]
export const isSign = (s: unknown): s is Sign => SIGNS.includes(s as Sign)

export const SIGN_LABEL: Record<Sign, string> = {
  aries: msg('Aries'), taurus: msg('Taurus'), gemini: msg('Gemini'), cancer: msg('Cancer'), leo: msg('Leo'), virgo: msg('Virgo'),
  libra: msg('Libra'), scorpio: msg('Scorpio'), sagittarius: msg('Sagittarius'), capricorn: msg('Capricorn'), aquarius: msg('Aquarius'), pisces: msg('Pisces'),
}

/** The month and the day it begins. */
const FROM: Record<Sign, [number, number]> = {
  aries: [3, 21], taurus: [4, 20], gemini: [5, 21], cancer: [6, 21], leo: [7, 23], virgo: [8, 23],
  libra: [9, 23], scorpio: [10, 23], sagittarius: [11, 22], capricorn: [12, 22], aquarius: [1, 20], pisces: [2, 19],
}

/** The ages that can be said. */
export const YOUNGEST = 13
export const OLDEST = 90

/** Years since that day ("1997-05-05"). */
export function ageOf(born: string | undefined, now = Date.now()): number | undefined {
  const [y, m, d] = (born ?? '').split('-').map(Number)
  if (!y || !m || !d) return undefined
  const t = new Date(now)
  return t.getFullYear() - y - (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < d) ? 1 : 0)
}

/** A birthday for who is `age` today: in the middle of their sign or, without one, as far as it can be, half a year away. */
export function bornAround(age: number, sign?: Sign, now = Date.now()): string {
  const t = new Date(now)
  const [month, day] = sign ? FROM[sign] : [t.getMonth() - 5, t.getDate()]
  const birthday = new Date(t.getFullYear(), month - 1, day + (sign ? 15 : 0))
  const at = (y: number) => localStamp(new Date(y, birthday.getMonth(), birthday.getDate()).getTime()).slice(0, 10)
  const born = at(t.getFullYear() - age)
  return ageOf(born, now) === age ? born : at(t.getFullYear() - age - 1)
}

/**
 * The stars of each one (x, y and size) and the lines between them, in a box of 100 by 72. They're where the real ones
 * are, as seen from here: east at the left.
 */
export const SKY: Record<Sign, { stars: [number, number, number][]; lines: [number, number][] }> = {
  aries: { stars: [[100, 67, 1.8], [98, 55, 2.5], [76, 35, 2.8], [0, 5, 1.9]], lines: [[0, 1], [1, 2], [2, 3]] },
  taurus: { stars: [[46, 43, 3.4], [52, 45, 2.0], [59, 46, 1.9], [56, 40, 1.8], [52, 35, 2.0], [9, 5, 3.0], [0, 29, 2.2], [73, 56, 2.0], [100, 67, 1.9]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [0, 6], [2, 7], [7, 8]] },
  gemini: { stars: [[13, 0, 3.0], [2, 18, 3.3], [29, 46, 2.0], [46, 53, 1.8], [74, 72, 2.9], [89, 44, 2.3], [98, 44, 2.1], [67, 31, 2.2], [38, 8, 1.5], [12, 23, 1.6], [31, 71, 1.9]], lines: [[0, 8], [8, 7], [7, 5], [5, 6], [1, 9], [9, 2], [2, 3], [3, 4], [2, 10], [8, 9]] },
  cancer: { stars: [[32, 62, 1.5], [44, 39, 1.8], [45, 27, 1.3], [42, 0, 1.7], [68, 72, 2.0]], lines: [[3, 2], [2, 1], [1, 0], [1, 4]] },
  leo: { stars: [[82, 60, 3.1], [83, 44, 2.0], [72, 33, 2.8], [75, 21, 2.0], [94, 12, 1.8], [100, 20, 2.2], [28, 31, 2.5], [28, 48, 2.1], [0, 51, 2.7]], lines: [[5, 4], [4, 3], [3, 2], [2, 1], [1, 0], [2, 6], [6, 8], [8, 7], [7, 6], [7, 0]] },
  virgo: { stars: [[46, 61, 3.3], [55, 48, 1.5], [71, 39, 2.4], [83, 37, 1.8], [100, 32, 1.9], [63, 28, 2.0], [59, 11, 2.4], [41, 37, 2.0], [25, 32, 1.5], [0, 31, 1.9], [17, 49, 1.6], [2, 49, 1.8]], lines: [[4, 3], [3, 2], [2, 1], [1, 0], [2, 5], [5, 6], [5, 7], [7, 8], [8, 9], [0, 10], [10, 11], [7, 0]] },
  libra: { stars: [[70, 24, 2.4], [48, 0, 2.5], [33, 19, 1.8], [59, 56, 2.1], [32, 66, 1.9], [30, 72, 1.9]], lines: [[0, 1], [1, 2], [0, 2], [0, 3], [2, 4], [4, 5]] },
  scorpio: { stars: [[66, 20, 3.3], [71, 18, 2.3], [85, 9, 2.6], [81, 0, 2.5], [86, 19, 2.3], [61, 26, 2.4], [52, 44, 2.6], [51, 56, 2.2], [49, 69, 1.9], [38, 72, 2.1], [21, 71, 2.9], [14, 62, 2.2], [18, 59, 2.6], [24, 53, 3.0]], lines: [[3, 2], [2, 4], [2, 1], [1, 0], [0, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13]] },
  sagittarius: { stars: [[81, 43, 2.2], [65, 40, 2.4], [62, 61, 2.9], [58, 20, 2.4], [41, 27, 2.1], [31, 24, 2.8], [19, 30, 2.1], [24, 40, 2.5], [69, 72, 2.2], [73, 0, 1.8]], lines: [[0, 1], [1, 2], [2, 0], [1, 3], [3, 4], [4, 1], [4, 5], [5, 6], [6, 7], [7, 4], [7, 2], [2, 8], [3, 9]] },
  capricorn: { stars: [[100, 2, 1.9], [97, 12, 2.2], [69, 62, 1.6], [62, 70, 1.6], [23, 49, 1.9], [0, 19, 2.4], [8, 21, 1.9], [28, 22, 1.5], [46, 24, 1.6]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 1]] },
  aquarius: { stars: [[100, 41, 1.8], [65, 29, 2.3], [38, 12, 2.3], [26, 15, 1.8], [20, 11, 1.9], [15, 11, 1.7], [30, 36, 1.6], [2, 35, 1.9], [4, 54, 1.7], [0, 61, 2.1], [38, 55, 1.5]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [2, 6], [6, 7], [7, 8], [8, 9], [1, 10]] },
  pisces: { stars: [[0, 68, 1.8], [10, 52, 1.5], [19, 37, 1.9], [30, 14, 1.3], [31, 0, 1.4], [13, 61, 1.5], [36, 55, 1.5], [45, 56, 1.5], [74, 58, 1.7], [86, 61, 1.6], [93, 59, 1.5], [100, 67, 1.9], [94, 72, 1.2], [85, 71, 1.4]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [11, 12], [12, 13], [13, 9]] },
}
