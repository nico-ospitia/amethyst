import type { Settings, Tracking } from './types'

const KG_PER_LB = 0.45359237
const M_PER_MI = 1609.344
const M_PER_YD = 0.9144
export const CM_PER_IN = 2.54

type Units = Settings['units']

const trim = (n: number, digits = 1) => {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

/** Parse user input that may use a comma as decimal separator. */
export function parseNum(raw: string): number | undefined {
  const s = raw.trim().replace(',', '.')
  if (!s) return undefined
  const n = Number(s)
  return Number.isFinite(n) ? n : undefined
}

export const weightUnit = (u: Units) => (u === 'imperial' ? 'lb' : 'kg')
/** What an exercise's weights are typed in during a workout: its own unit, if it was changed there. */
export const loggedIn = (e: { unit?: 'kg' | 'lb' }, u: Units): Units => (e.unit ? (e.unit === 'lb' ? 'imperial' : 'metric') : u)
export const kgTo = (kg: number, u: Units) => trim(u === 'imperial' ? kg / KG_PER_LB : kg, 2)
export const toKg = (v: number, u: Units) => (u === 'imperial' ? v * KG_PER_LB : v)

/** Format a weight in the user's unit, e.g. "62.5" (no unit). */
export function fmtWeight(kg: number | undefined, u: Units): string {
  if (kg == null) return ''
  const v = u === 'imperial' ? kg / KG_PER_LB : kg
  return String(trim(v, 1))
}

/** Cardio distance: km or mi. Carries/sleds: m or yd. */
export const distUnit = (u: Units, t: Tracking) =>
  t === 'wdist' ? (u === 'imperial' ? 'yd' : 'm') : u === 'imperial' ? 'mi' : 'km'

export function metersTo(m: number, u: Units, t: Tracking): number {
  if (t === 'wdist') return trim(u === 'imperial' ? m / M_PER_YD : m, 1)
  return trim(u === 'imperial' ? m / M_PER_MI : m / 1000, 2)
}

export function toMeters(v: number, u: Units, t: Tracking): number {
  if (t === 'wdist') return u === 'imperial' ? v * M_PER_YD : v
  return u === 'imperial' ? v * M_PER_MI : v * 1000
}

export const lengthUnit = (u: Units) => (u === 'imperial' ? 'in' : 'cm')
export const cmTo = (cm: number, u: Units) => trim(u === 'imperial' ? cm / CM_PER_IN : cm, 1)
export const toCm = (v: number, u: Units) => (u === 'imperial' ? v * CM_PER_IN : v)

/** "90" → 90 s, "1:30" → 90 s, "1:02:03" → 3723 s */
export function parseDuration(raw: string): number | undefined {
  const s = raw.trim().replace(',', '.')
  if (!s) return undefined
  if (s.includes(':')) {
    const parts = s.split(':').map((p) => Number(p))
    if (parts.some((p) => !Number.isFinite(p) || p < 0)) return undefined
    return Math.round(parts.reduce((acc, p) => acc * 60 + p, 0))
  }
  const n = Number(s)
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined
}

/** 90 → "1:30", 3723 → "1:02:03" */
export function fmtDuration(sec: number | undefined): string {
  if (sec == null) return ''
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`
}

/** Compact large numbers for tiles and axes: 1,284 / 12.9K / 1.2M */
export function compact(n: number): string {
  const a = Math.abs(n)
  if (a >= 1e6) return `${trim(n / 1e6, 1)}M`
  if (a >= 1e4) return `${trim(n / 1e3, 1)}K`
  return Math.round(n).toLocaleString('en-US')
}
