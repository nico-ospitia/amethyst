import { msg } from './i18n'

/*
 * Healthy ranges for body measurements.
 *   BMI: WHO adult categories (severe thinness < 16, underweight < 18.5, normal < 25, pre-obese < 30,
 *        obese class I < 35, class II < 40, class III).
 *   Body fat: American Council on Exercise chart (men / women): essential 2–5 / 10–13 %,
 *        athletes 6–13 / 14–20 %, fitness 14–17 / 21–24 %, average 18–24 / 25–31 %, obese 25+ / 32+ %.
 *   Waist-to-height ratio: NICE (2022): 0.4–0.49 healthy, 0.5–0.59 increased risk, 0.6+ high risk.
 * BMI can't tell muscle from fat, so a muscular lifter can read "overweight"; body fat settles it (isMuscle).
 */
export type Tone = 'good' | 'fair' | 'warn' | 'bad'
export type Sex = 'male' | 'female'

export interface Zone {
  /** upper bound (exclusive); the last zone is open-ended */
  to: number
  /** English; shown with tr() */
  label: string
  tone: Tone
}

// Names are jokes; the colours and the numbers under each scale carry the serious part.
// WHO: severe thinness, underweight, normal, pre-obese, obese class I, II, III.
export const BMI_ZONES: Zone[] = [
  { to: 16, label: msg('Walking Skeleton'), tone: 'bad' },
  { to: 18.5, label: msg('Noodle'), tone: 'warn' },
  { to: 25, label: msg('Fits in Economy'), tone: 'good' },
  { to: 30, label: msg('Big Boy'), tone: 'warn' },
  { to: 35, label: msg('Chonker'), tone: 'bad' },
  { to: 40, label: msg('Humongous'), tone: 'bad' },
  { to: Infinity, label: msg('Has Its Own Gravity'), tone: 'bad' },
]

export function bodyFatZones(sex: Sex): Zone[] {
  const [essential, athletes, fitness, average, obese] = sex === 'male' ? [2, 6, 14, 18, 25] : [10, 14, 21, 25, 32]
  // ACE: below essential, essential fat, athletes, fitness, average, obese
  return [
    { to: essential, label: msg('Anatomy Poster'), tone: 'bad' },
    { to: athletes, label: msg('Chicken Breast'), tone: 'warn' },
    { to: fitness, label: msg('Greek Statue'), tone: 'good' },
    { to: average, label: msg('Beach Ready'), tone: 'good' },
    { to: obese, label: msg('Dad Bod'), tone: 'fair' },
    { to: Infinity, label: msg('Pork Belly'), tone: 'bad' },
  ]
}

export const WAIST_HEIGHT_ZONES: Zone[] = [
  { to: 0.4, label: msg('Very slim'), tone: 'warn' },
  { to: 0.5, label: msg('Healthy'), tone: 'good' },
  { to: 0.6, label: msg('Increased risk'), tone: 'warn' },
  { to: Infinity, label: msg('High risk'), tone: 'bad' },
]

export const zoneOf = (zones: Zone[], v: number): Zone => zones.find((z) => v < z.to) ?? zones[zones.length - 1]

/** Lower bound of a zone (the previous zone's upper bound). */
export const zoneFrom = (zones: Zone[], z: Zone): number => {
  const i = zones.indexOf(z)
  return i > 0 ? zones[i - 1].to : -Infinity
}

/** kg / m² */
export const bmi = (kg: number, heightCm: number) => kg / (heightCm / 100) ** 2
export const weightAtBmi = (value: number, heightCm: number) => value * (heightCm / 100) ** 2

/** From this BMI on there's weight to spare: where "Big Boy" starts. */
export const FAT_BMI = 25

/** With that BMI, what's to spare is muscle: the body fat is no more than "Beach Ready". */
export function isMuscle(sex: Sex, kg: number, heightCm: number, fat: number): boolean {
  const zones = bodyFatZones(sex)
  return bmi(kg, heightCm) >= FAT_BMI && zones.indexOf(zoneOf(zones, fat)) <= 3
}

/** Fat or thin, for what the avatar does with the muscles left alone: a BMI of 25 or more, unless it's muscle. Thin when it isn't known. */
export const isFat = (sex: Sex, kg?: number, heightCm?: number, fat?: number): boolean =>
  kg != null && !!heightCm && bmi(kg, heightCm) >= FAT_BMI && !(fat != null && isMuscle(sex, kg, heightCm, fat))

/**
 * U.S. Navy body fat estimate (Hodgdon & Beckett), from tape measurements in cm.
 * Men: waist at the navel and neck; women also hips at the widest point.
 */
export function navyBodyFat(sex: Sex, heightCm: number, neckCm: number, waistCm: number, hipsCm?: number): number | null {
  const log = Math.log10
  let v: number
  if (sex === 'male') {
    if (waistCm - neckCm <= 0) return null
    v = 495 / (1.0324 - 0.19077 * log(waistCm - neckCm) + 0.15456 * log(heightCm)) - 450
  } else {
    if (!hipsCm || waistCm + hipsCm - neckCm <= 0) return null
    v = 495 / (1.29579 - 0.35004 * log(waistCm + hipsCm - neckCm) + 0.221 * log(heightCm)) - 450
  }
  return Number.isFinite(v) && v > 0 && v < 75 ? Math.round(v * 10) / 10 : null
}
