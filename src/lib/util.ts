export function uid(): string {
  const c = globalThis.crypto
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '').slice(0, 16)
  return (Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 16)
}

export const clone = <T>(v: T): T => structuredClone(v)

export const DAY = 86_400_000

export function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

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

const dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const dateYearFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const shortFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })

export const fmtDate = (ts: number) =>
  new Date(ts).getFullYear() === new Date().getFullYear() ? dateFmt.format(ts) : dateYearFmt.format(ts)
export const fmtShortDate = (ts: number) => shortFmt.format(ts)
export const fmtMonth = (ts: number) => monthFmt.format(ts)
export const fmtTime = (ts: number) => timeFmt.format(ts)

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
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return fmtShortDate(ts)
}

export function defaultWorkoutName(ts = Date.now()): string {
  const h = new Date(ts).getHours()
  if (h < 5) return 'Night workout'
  if (h < 12) return 'Morning workout'
  if (h < 17) return 'Afternoon workout'
  if (h < 21) return 'Evening workout'
  return 'Night workout'
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined
  return (...a: A) => {
    if (t) clearTimeout(t)
    t = setTimeout(() => fn(...a), ms)
  }
}

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
