import { ES, ES_NOUNS } from './es'
import { locale, msg, tr, uiLang } from './i18n'

export function uid(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 16)
  return (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 16)
}

export const clone = <T>(v: T): T => structuredClone(v)

/** Random numbers that are the same every time (mulberry32), so that what's drawn with them is too. */
export function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

export const DAY = 86_400_000

export function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** Weeks start on Monday (1; 0 would be Sunday). */
export const WEEK_START = 1 as const

/** Start of the week containing ts (weekStart: 0 = Sunday, 1 = Monday). */
export function startOfWeek(ts: number, weekStart: 0 | 1): number {
  const d = new Date(startOfDay(ts))
  const diff = (d.getDay() - weekStart + 7) % 7
  d.setDate(d.getDate() - diff)
  return d.getTime()
}

export function addDays(ts: number, n: number): number {
  const d = new Date(ts)
  d.setDate(d.getDate() + n)
  return d.getTime()
}

/** The phone's date and time as "2026-12-14T20:00", for date inputs and files (toISOString() is in UTC: another day in the evening). */
export function localStamp(ts: number): string {
  const d = new Date(ts)
  const p = (n: number, len = 2) => String(n).padStart(len, '0')
  return `${p(d.getFullYear(), 4)}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

const formats = new Map<string, Intl.DateTimeFormat>()
/** A date format in the app's language, made once per language and options. */
export function dateFormat(o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const loc = locale()
  const key = loc + JSON.stringify(o)
  let f = formats.get(key)
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat(loc, o)))
  return f
}

/** First letter upper case: Spanish months and weekdays are lower case unless they start a title. */
export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const fmtDate = (ts: number) =>
  dateFormat(
    new Date(ts).getFullYear() === new Date().getFullYear()
      ? { weekday: 'short', month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' },
  ).format(ts)
export const fmtShortDate = (ts: number) => dateFormat({ month: 'short', day: 'numeric' }).format(ts)
/** "November 2026" / "Noviembre de 2026" (a title) */
export const fmtMonth = (ts: number) => capitalize(dateFormat({ month: 'long', year: 'numeric' }).format(ts))
export const fmtTime = (ts: number) => dateFormat({ hour: 'numeric', minute: '2-digit' }).format(ts)
/** "Tuesday, November 24" / "martes, 24 de noviembre" */
export const fmtLongDay = (ts: number) => dateFormat({ weekday: 'long', month: 'long', day: 'numeric' }).format(ts)

/** One-letter weekday, 0 = Sunday. Spanish uses X for miércoles, so Tuesday and Wednesday differ. */
export const weekdayLetter = (day: number) =>
  uiLang.value === 'es' ? 'DLMXJVS'[day] : dateFormat({ weekday: 'narrow' }).format(new Date(2024, 0, 7 + day))

/** "1 h 12 min" / "48 min" */
export function fmtLength(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000))
  const h = Math.floor(min / 60)
  const m = min % 60
  return h ? `${h} h ${m} min` : `${m} min`
}

/** For use inside a sentence: "today", "yesterday", "3 days ago", "Nov 20". */
export function relativeDay(ts: number): string {
  const days = Math.round((startOfDay(Date.now()) - startOfDay(ts)) / DAY)
  if (days === 0) return tr('today')
  if (days === 1) return tr('yesterday')
  if (days < 7) return tr('{n} days ago', { n: days })
  return fmtShortDate(ts)
}

const WORKOUT_NAMES = [msg('Night workout'), msg('Morning workout'), msg('Afternoon workout'), msg('Evening workout')]

export function defaultWorkoutName(ts = Date.now()): string {
  const h = new Date(ts).getHours()
  return tr(WORKOUT_NAMES[h < 5 || h >= 21 ? 0 : h < 12 ? 1 : h < 17 ? 2 : 3])
}

/** A workout's name to show. The names a workout gets on its own follow the app's language. */
export function workoutName(name: string): string {
  const en = WORKOUT_NAMES.find((n) => n === name || ES[n] === name)
  return en ? tr(en) : name
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined
  return (...a: A) => {
    if (t) clearTimeout(t)
    t = setTimeout(() => fn(...a), ms)
  }
}

/** "1 set", "5 sets" / "1 serie", "5 series" (Spanish nouns in ES_NOUNS). */
export function plural(n: number, one: string, many = one + 's'): string {
  const es = uiLang.value === 'es' ? ES_NOUNS[one] : undefined
  return `${n} ${es ? es[n === 1 ? 0 : 1] : n === 1 ? one : many}`
}
