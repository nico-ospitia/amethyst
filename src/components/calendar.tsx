import { ChevronLeft, ChevronRight } from 'lucide-preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { type CalDay, type HeatSteps, heatLabels, heatLevel, heatSteps, monthCells, trainingDays } from '../lib/calendar'
import { getEx } from '../lib/exercises'
import { listAnd, tr } from '../lib/i18n'
import { clamp, lerp, reducedMotion } from '../lib/motion'
import { go } from '../lib/router'
import { isWorking, sessionTotals } from '../lib/stats'
import type { Session, Settings } from '../lib/types'
import { compact, distUnit, kgTo, metersTo, weightUnit } from '../lib/units'
import { capitalize, fmtLength, fmtLongDay, fmtMonth, fmtTime, plural, startOfDay, weekdayLetter, workoutName } from '../lib/util'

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

/** The days of one month. Its shades fill in a wave from the first day when the month comes into view. */
function Month(props: { cells: (number | null)[]; days: Map<number, CalDay>; steps: HeatSteps; today: number; sel: number | null; current: boolean; onPick: (ts: number) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const current = useRef(props.current)
  current.current = props.current
  useEffect(() => {
    const el = box.current!
    const io = new IntersectionObserver(
      (list) => {
        const e = list[list.length - 1]
        if (e.intersectionRatio >= 0.2) el.classList.add('in')
        // the next time you come back to it, the wave plays again (scrolling the page past it doesn't count)
        else if (!e.isIntersecting && !current.current) el.classList.remove('in')
      },
      { threshold: [0, 0.2] },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div class="cal-days" ref={box}>
      {props.cells.map((ts, i) => {
        if (ts == null) return <span key={`b${i}`} />
        const n = new Date(ts).getDate()
        if (ts > props.today)
          return (
            <span key={ts} class="cal-day future" aria-hidden="true">
              <span>{n}</span>
            </span>
          )
        const day = props.days.get(ts)
        const lv = day ? heatLevel(day.sets, props.steps) : 0
        const what = day ? `${listAnd(day.workouts.map((w) => workoutName(w.name)))}, ${plural(day.sets, 'set')}` : tr('no workout')
        const today = ts === props.today
        return (
          <button
            key={ts}
            type="button"
            class={`cal-day${lv ? ` on l${lv}` : ''}${today ? ' today' : ''}${ts === props.sel ? ' sel' : ''}`}
            style={lv ? { '--n': (i % 7) + Math.floor(i / 7) } : undefined}
            aria-pressed={ts === props.sel}
            aria-label={`${fmtLongDay(ts)}${today ? tr(', today') : ''}: ${what}`}
            onClick={() => props.onPick(ts)}
          >
            <span>{n}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * The training calendar: one month at a time, each day shaded by how many sets you did (more sets, stronger
 * purple). Tap a day to list its workouts and open one; arrows move between months, or drag them with your finger.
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
  const shown = clamp(key, first, last)
  const cellsOf = (k: number) => monthCells(Math.floor(k / 12), k % 12, props.weekStart)

  let workouts = 0
  let sets = 0
  for (const c of cellsOf(shown)) {
    const d = c == null ? undefined : days.get(c)
    if (d) {
      workouts += d.workouts.length
      sets += d.sets
    }
  }

  // the months are side by side in a strip the phone itself scrolls and snaps; only the ones near are drawn
  const view = useRef<HTMLDivElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  /** the month the arrows are going to, while the strip is on its way */
  const aim = useRef<number | null>(null)
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const follow = () => {
    const w = strip.current!.clientWidth
    if (!w) return
    const at = clamp(strip.current!.scrollLeft / w, 0, last - first)
    // months of 4, 5 and 6 weeks: the height goes along with the finger
    const weeks = (k: number) => cellsOf(Math.min(k, last)).length / 7
    const from = first + Math.floor(at)
    view.current!.style.setProperty('--weeks', lerp(weeks(from), weeks(from + 1), at % 1).toFixed(3))
    setKey(first + Math.round(at))
    clearTimeout(settle.current)
    settle.current = setTimeout(() => (aim.current = null), 140)
  }
  const show = (step: -1 | 1) => {
    const k = clamp((aim.current ?? shown) + step, first, last)
    aim.current = k
    strip.current!.scrollTo({ left: (k - first) * strip.current!.clientWidth, behavior: reducedMotion() ? 'instant' : 'smooth' })
  }
  // on opening, and when the strip gets wider or longer, the month in view stays in view
  const month = useRef(shown)
  month.current = shown
  useLayoutEffect(() => {
    const el = strip.current!
    const place = () => {
      el.scrollTo({ left: (month.current - first) * el.clientWidth, behavior: 'instant' })
      follow()
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    return () => {
      ro.disconnect()
      clearTimeout(settle.current)
    }
  }, [first, last])

  const picked = sel == null ? undefined : days.get(sel)
  return (
    <>
      <div class="cal-nav">
        <button class="cal-arrow" aria-label={tr('Previous month')} disabled={shown <= first} onClick={() => show(-1)}>
          <ChevronLeft size={20} />
        </button>
        <div class="cal-title" aria-live="polite">
          <b key={shown}>{fmtMonth(new Date(Math.floor(shown / 12), shown % 12, 1).getTime())}</b>
          <span key={`n${shown}`} class="tnum">
            {workouts ? `${plural(workouts, 'workout')} · ${plural(sets, 'set')}` : tr('No workouts')}
          </span>
        </div>
        <button class="cal-arrow" aria-label={tr('Next month')} disabled={shown >= last} onClick={() => show(1)}>
          <ChevronRight size={20} />
        </button>
      </div>
      <div class="cal-week" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>{weekdayLetter((props.weekStart + i) % 7)}</span>
        ))}
      </div>
      <div class="cal-view" ref={view}>
        <div class="cal-strip" ref={strip} onScroll={follow}>
          {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((k) => (
            <div key={k} class="cal-month" inert={k !== shown}>
              {Math.abs(k - shown) < 2 && <Month cells={cellsOf(k)} days={days} steps={steps} today={today} sel={sel} current={k === shown} onPick={(ts) => setSel(ts === sel ? null : ts)} />}
            </div>
          ))}
        </div>
      </div>
      <div class="cal-legend" aria-hidden="true">
        <span>{tr('Sets in a day')}</span>
        {heatLabels(steps).map((l, i) => (
          <span key={l} class={`cal-key l${i + 1}`}>
            <i />
            {l}
          </span>
        ))}
      </div>
      <div class="cal-pick" aria-live="polite">
        {sel == null ? (
          <p class="muted small-text">{tr('Tap a day to see what you did.')}</p>
        ) : (
          <>
            <span class="cal-pick-date">{sel === today ? tr('Today') : capitalize(fmtLongDay(sel))}</span>
            {picked ? (
              picked.workouts.map((s) => (
                <button key={s.id} class="cal-workout" onClick={() => go('summary', s.id)}>
                  <span class={`cal-dot l${heatLevel(sessionTotals(s).sets, steps) || 1}`} aria-hidden="true" />
                  <span class="cal-workout-text">
                    <b>{workoutName(s.name)}</b>
                    <span class="tnum">{workoutLine(s, props.units)}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              ))
            ) : (
              <p class="muted small-text">{tr('No workout on this day.')}</p>
            )}
          </>
        )}
      </div>
    </>
  )
}
