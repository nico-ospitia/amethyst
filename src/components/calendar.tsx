import { ChevronLeft, ChevronRight } from 'lucide-preact'
import { useMemo, useRef, useState } from 'preact/hooks'
import { heatLabels, heatLevel, heatSteps, monthCells, trainingDays } from '../lib/calendar'
import { getEx } from '../lib/exercises'
import { go } from '../lib/router'
import { isWorking, sessionTotals } from '../lib/stats'
import type { Session, Settings } from '../lib/types'
import { compact, distUnit, kgTo, metersTo, weightUnit } from '../lib/units'
import { fmtLength, fmtMonth, fmtTime, plural, startOfDay } from '../lib/util'

const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
const narrowDay = new Intl.DateTimeFormat('en-US', { weekday: 'narrow' })
const and = new Intl.ListFormat('en-US', { type: 'conjunction' })
/** months as one number, so they can be counted and compared */
const monthKey = (d: Date) => d.getFullYear() * 12 + d.getMonth()

/** Cardio distance (runs, rows, rides) in meters. */
function distance(s: Session): number {
  let m = 0
  for (const e of s.entries) if (getEx(e.ex).t === 'dist') for (const x of e.sets) if (isWorking(x)) m += x.d ?? 0
  return m
}

/** "6:10 PM · 52 min · 14 sets · 4,295 kg" */
function workoutLine(s: Session, u: Settings['units']): string {
  const t = sessionTotals(s)
  const d = distance(s)
  return [
    fmtTime(s.start),
    fmtLength(t.duration),
    plural(t.sets, 'set'),
    t.volume > 0 ? `${compact(kgTo(t.volume, u))} ${weightUnit(u)}` : '',
    d > 0 ? `${metersTo(d, u, 'dist')} ${distUnit(u, 'dist')}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/**
 * The training calendar: one month at a time, each day shaded by how many sets you did (more sets, stronger
 * purple). Tap a day to list its workouts and open one; arrows or a sideways swipe move between months.
 * `sessions`: finished workouts, newest first.
 */
export function TrainingCalendar(props: { sessions: Session[]; weekStart: 0 | 1; units: Settings['units'] }) {
  const days = useMemo(() => trainingDays(props.sessions), [props.sessions])
  const steps = useMemo(() => heatSteps([...days.values()].map((d) => d.sets)), [days])
  const now = new Date()
  const today = startOfDay(now.getTime())
  const last = monthKey(now)
  const oldest = props.sessions[props.sessions.length - 1]
  const first = oldest ? Math.min(last, monthKey(new Date(oldest.start))) : last
  const [key, setKey] = useState(last)
  const [sel, setSel] = useState<number | null>(null)
  const shown = Math.min(last, Math.max(first, key))
  const year = Math.floor(shown / 12)
  const month = shown % 12
  const cells = monthCells(year, month, props.weekStart)
  const show = (k: number) => {
    const next = Math.min(last, Math.max(first, k))
    if (next === shown) return
    setKey(next)
    setSel(null)
  }

  let workouts = 0
  let sets = 0
  for (const c of cells) {
    const d = c == null ? undefined : days.get(c)
    if (d) {
      workouts += d.workouts.length
      sets += d.sets
    }
  }

  // a sideways swipe over the days changes the month (vertical moves keep scrolling the page)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const onUp = (e: PointerEvent) => {
    const start = swipe.current
    swipe.current = null
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) show(shown + (dx < 0 ? 1 : -1))
  }

  const picked = sel == null ? undefined : days.get(sel)
  return (
    <>
      <div class="cal-nav">
        <button class="cal-arrow" aria-label="Previous month" disabled={shown <= first} onClick={() => show(shown - 1)}>
          <ChevronLeft size={20} />
        </button>
        <div class="cal-title" aria-live="polite">
          <b>{fmtMonth(new Date(year, month, 1).getTime())}</b>
          <span class="tnum">{workouts ? `${plural(workouts, 'workout')} · ${plural(sets, 'set')}` : 'No workouts'}</span>
        </div>
        <button class="cal-arrow" aria-label="Next month" disabled={shown >= last} onClick={() => show(shown + 1)}>
          <ChevronRight size={20} />
        </button>
      </div>
      <div
        class="cal-month"
        onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={onUp}
        onPointerCancel={() => (swipe.current = null)}
      >
        {Array.from({ length: 7 }, (_, i) => (
          <span key={`d${i}`} class="cal-dow" aria-hidden="true">
            {/* January 7, 2024 was a Sunday */}
            {narrowDay.format(new Date(2024, 0, 7 + ((props.weekStart + i) % 7)))}
          </span>
        ))}
        {cells.map((ts, i) => {
          if (ts == null) return <span key={`b${i}`} />
          const n = new Date(ts).getDate()
          if (ts > today)
            return (
              <span key={ts} class="cal-day future" aria-hidden="true">
                <span>{n}</span>
              </span>
            )
          const day = days.get(ts)
          const lv = day ? heatLevel(day.sets, steps) : 0
          const what = day ? `${and.format(day.workouts.map((w) => w.name))}, ${plural(day.sets, 'set')}` : 'no workout'
          return (
            <button
              key={ts}
              type="button"
              class={`cal-day${lv ? ` on l${lv}` : ''}${ts === today ? ' today' : ''}${ts === sel ? ' sel' : ''}`}
              aria-pressed={ts === sel}
              aria-label={`${longDay.format(ts)}${ts === today ? ', today' : ''}: ${what}`}
              onClick={() => setSel(ts === sel ? null : ts)}
            >
              <span>{n}</span>
            </button>
          )
        })}
      </div>
      <div class="cal-legend" aria-hidden="true">
        <span>Sets in a day</span>
        {heatLabels(steps).map((l, i) => (
          <span key={l} class={`cal-key l${i + 1}`}>
            <i />
            {l}
          </span>
        ))}
      </div>
      <div class="cal-pick" aria-live="polite">
        {sel == null ? (
          <p class="muted small-text">Tap a day to see what you did.</p>
        ) : (
          <>
            <span class="cal-pick-date">{sel === today ? 'Today' : longDay.format(sel)}</span>
            {picked ? (
              picked.workouts.map((s) => (
                <button key={s.id} class="cal-workout" onClick={() => go('summary', s.id)}>
                  <span class={`cal-dot l${heatLevel(sessionTotals(s).sets, steps) || 1}`} aria-hidden="true" />
                  <span class="cal-workout-text">
                    <b>{s.name}</b>
                    <span class="tnum">{workoutLine(s, props.units)}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))
            ) : (
              <p class="muted small-text">No workout on this day.</p>
            )}
          </>
        )}
      </div>
    </>
  )
}
