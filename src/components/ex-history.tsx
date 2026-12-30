import { ChevronRight, StickyNote, Trophy } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { exById } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { clamp, reducedMotion } from '../lib/motion'
import { dayAt, FLOOR, heights, inView, months, spread, worthOf } from '../lib/ridge'
import { cameBack, go } from '../lib/router'
import { sessions, settings } from '../lib/state'
import { asLoad, type ExerciseSession, RECORD_LABEL, recordSets } from '../lib/stats'
import type { Exercise, SetEntry, Settings } from '../lib/types'
import { distUnit, fmtDuration, fmtWeight, kgTo, metersTo, weightUnit } from '../lib/units'
import { capitalize, dateFormat, fmtShortDate } from '../lib/util'
import { useWidth } from './charts'
import { Crystal, CrystalInk, outline, pts } from './crystal'
import { useSeen } from './ui'

/*
 * The history of an exercise, at the end of its page: a mountain range where every day is a crystal, as tall as its best
 * (lib/ridge.ts), with a golden tip if it set a record. The finger runs along it, and under it are that day's sets.
 */

/** The day that was being looked at: coming back from its workout, it still is. */
let kept: { ex: string; day: string } | null = null

export function ExerciseHistory({ ex, hist, div }: { ex: Exercise; hist: ExerciseSession[]; /** what the weights are divided by to show them as they're logged */ div: number }) {
  const u = settings.value.units
  const days = useMemo(() => [...hist].reverse(), [hist])
  const records = useMemo(() => recordSets(sessions.value, exById.value), [sessions.value, exById.value])
  const golden = useMemo(() => days.map((d) => d.sets.some((x) => records.has(x.id))), [days, records])
  const [day, setDay] = useState(() => (cameBack && kept?.ex === ex.id ? kept.day : ''))
  const found = days.findIndex((d) => d.sessionId === day)
  const at = found < 0 ? days.length - 1 : found
  const d = days[at]
  useEffect(() => void (kept = { ex: ex.id, day: d.sessionId }), [d])

  const by = worthOf(ex.t, days)
  const values = days.map((x) => (by === 'e1rm' || by === 'weight' ? x.best[by] / div : x.best[by]))
  const [big, unit] = best(by, values[at], ex, u)
  const year = new Date(d.date).getFullYear() !== new Date().getFullYear()
  const date = year ? dateFormat({ month: 'short', day: 'numeric', year: 'numeric' }).format(d.date) : fmtShortDate(d.date)

  // days with fewer sets leave the room of the others: what's under them, and the finger, stay where they are
  const under = useRef<HTMLDivElement>(null)
  const tall = useRef(0)
  useLayoutEffect(() => {
    const el = under.current!
    el.style.minHeight = ''
    tall.current = Math.max(tall.current, el.offsetHeight)
    el.style.minHeight = `${tall.current}px`
  }, [d])

  return (
    <section class="ex-past">
      <h2 class="sr-only">{tr('History')}</h2>
      <Ridge
        dates={days.map((x) => x.date)}
        values={values}
        golden={golden}
        at={at}
        onPick={(i) => setDay(days[i].sessionId)}
        says={[date, `${big} ${unit}`.trim(), golden[at] && tr('Record')].filter(Boolean).join(', ')}
      >
        <p class="ridge-best">
          <Rolling to={big} /> {unit}
        </p>
        <p class="ridge-day">
          {capitalize(date)}
          <span class={`ridge-record ${golden[at] ? 'on' : ''}`}>
            <Trophy size={15} strokeWidth={2.3} aria-hidden="true" /> {tr('Record')}
          </span>
        </p>
        {(by === 'e1rm' || by === 'weight') && <p class="ridge-by">{tr(RECORD_LABEL[by])}</p>}
      </Ridge>
      <div class="ex-day" ref={under}>
        <ol class="card day-sets">
          {d.sets.map((x, i) => {
            const [left, right] = halves(asLoad(x, 1 / div), ex, u)
            const gold = records.has(x.id)
            return (
              <li key={x.id} class={gold ? 'rec' : ''}>
                <span class="day-n">{i + 1}</span>
                <b>{left}</b>
                {(x.type === 'd' || x.type === 'f') && <span class="day-type">{x.type === 'd' ? tr('drop') : tr('fail')}</span>}
                {gold && <Trophy size={18} strokeWidth={2.2} role="img" aria-label={tr('Record')} />}
                {right && <span class="day-reps">{right}</span>}
                {x.note && <Note>{x.note}</Note>}
              </li>
            )
          })}
          {d.notes.map((n, k) => (
            <li key={`n${k}`}>
              <Note>{n}</Note>
            </li>
          ))}
        </ol>
        <button class="btn-text day-open" onClick={() => go('summary', d.sessionId)}>
          {tr('Open workout')} <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}

const Note = ({ children }: { children: ComponentChildren }) => (
  <span class="note-line">
    <StickyNote size={13} aria-hidden="true" /> {children}
  </span>
)

/** The day's best, and its unit. An estimate goes without decimals. */
function best(by: ReturnType<typeof worthOf>, v: number, ex: Exercise, u: Settings['units']): [string, string] {
  if (by === 'e1rm') return [String(Math.round(kgTo(v, u))), weightUnit(u)]
  if (by === 'weight') return [fmtWeight(v, u), weightUnit(u)]
  if (by === 'reps') return [String(v), tr('reps')]
  if (by === 'time') return [fmtDuration(v), '']
  return [String(metersTo(v, u, ex.t)), distUnit(u, ex.t)]
}

/** A set in two halves: what was lifted, and how many times. */
function halves(x: SetEntry, ex: Exercise, u: Settings['units']): [string, string] {
  const kg = x.w != null && `${fmtWeight(x.w, u)} ${weightUnit(u)}`
  const m = x.d != null && `${metersTo(x.d, u, ex.t)} ${distUnit(u, ex.t)}`
  const t = x.t != null && fmtDuration(x.t)
  const both = (a: string | false, b: string | false): [string, string] => (a ? [a, b || ''] : [b || '–', ''])
  switch (ex.t) {
    case 'time':
      return both(t, x.w ? `+${kg}` : false)
    case 'dist':
      return both(m, t)
    case 'wdist':
      return both(kg, m)
    default: {
      const sign = ex.t === 'reps' ? '+' : ex.t === 'assist' ? '−' : ''
      if (!kg || (sign && !x.w)) return [x.r != null ? tr('{n} reps', { n: x.r }) : '–', '']
      return [sign + kg, x.r != null ? `× ${x.r}` : '']
    }
  }
}

/** A number that runs to the next one. */
function Rolling({ to }: { to: string }) {
  const el = useRef<HTMLElement>(null)
  const was = useRef(to)
  useLayoutEffect(() => {
    const [a, b] = [Number(was.current), Number(to)]
    was.current = to
    const number = el.current!
    if (!Number.isFinite(a) || !Number.isFinite(b) || a === b || reducedMotion()) return void (number.textContent = to)
    const t0 = performance.now()
    let raf = requestAnimationFrame(function step(t) {
      const k = clamp((t - t0) / 260)
      number.textContent = k < 1 ? String(Math.round(a + (b - a) * (1 - (1 - k) ** 3))) : to
      if (k < 1) raf = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(raf)
  }, [to])
  return <b ref={el} />
}

const ROCK = ['#726092', '#8574a6', '#68558a', '#8f7faf', '#5a477b', '#756299', '#8471a5', '#524172']
/** Always the same, and like no other. */
const any = (k: number) => Math.abs(Math.sin(k * 12.99) * 43758.5) % 1

/** The ground, from one side of the card to the other. */
function Ground({ width }: { width: number }) {
  const n = Math.ceil(width / 25.6)
  const top = Array.from({ length: n + 1 }, (_, i): [number, number] => [(i * width) / n, FLOOR - 9 + any(i + 3) * 10])
  const foot = top.map(([x], i): [number, number] => [i && i < n ? x - 12 + any(i) * 8 : x, FLOOR + 20])
  return (
    <>
      {top.slice(1).map((c, i) => (
        <g key={i}>
          <polygon points={pts(top[i], c, foot[i + 1])} fill={ROCK[(i * 3) % 8]} />
          <polygon points={pts(top[i], foot[i + 1], foot[i])} fill={ROCK[(i * 3 + 2) % 8]} />
        </g>
      ))}
    </>
  )
}

function Ridge(props: {
  /** oldest first, like the values */
  dates: number[]
  values: number[]
  golden: boolean[]
  at: number
  onPick: (i: number) => void
  /** the day picked, in words */
  says: string
  children: ComponentChildren
}) {
  const { dates, values, golden, at } = props
  const id = useId().replace(/\W/g, '')
  const [box, width] = useWidth<HTMLDivElement>()
  const grown = useSeen(box, 0.5)
  const all = dates.length
  const place = useMemo(() => spread(all, width), [all, width])
  const { n, x0, step } = place
  /** `f`: where the finger is, between two days; `from`: the first day in view */
  const s = useRef({ f: at, from: Math.max(0, all - n), px: 0, id: -1, began: 0, on: false, raf: 0, last: 0 }).current
  const [first, setFirst] = useState(s.from)
  const names = useRef<HTMLParagraphElement>(null)

  const high = useMemo(() => heights(values, values.map((_, i) => (n < all ? 0 : x0 + i * step))), [values.join(), n, x0, step])
  const wide = (i: number) => (35 + ((i * 5) % 4) * 3) * clamp(0.62 + (n > 1 ? step : 46) / 50, 0.72, 1.12)

  const lay = () => {
    for (const g of box.current!.querySelectorAll<SVGGElement>('[data-i]')) {
      const i = Number(g.dataset.i)
      const d = i - s.f
      const near = Math.exp(-(d * d) / 1.7)
      const lean = (((i * 5) % 7) - 3) * 1.9 * (1 - near)
      // the ones around the finger make room for it, and grow
      const x = x0 + (i - s.from) * step + Math.sign(d) * 6 * Math.min(1, Math.abs(d))
      const up = x < 232 || n < all ? Math.min(0.17, Math.max(0, 176 / high[i] - 1)) : 0.17
      g.style.transform = `translate(${x.toFixed(1)}px, ${FLOOR}px) rotate(${lean.toFixed(2)}deg) scale(${(1 + 0.16 * near).toFixed(3)}, ${(1 + up * near).toFixed(3)})`
    }
    names.current!.style.transform = `translateX(${((Math.floor(s.from) - s.from) * step).toFixed(1)}px)`
  }
  const look = (f: number) => {
    s.f = f
    lay()
    if (Math.floor(s.from) !== first) setFirst(Math.floor(s.from))
    if (Math.round(f) !== at) props.onPick(Math.round(f))
  }

  useLayoutEffect(() => {
    if (!width) return
    s.from = clamp(inView(at, s.from, n), 0, Math.max(0, all - n))
    if (!s.on) s.f = at
    if (Math.floor(s.from) !== first) setFirst(Math.floor(s.from))
    lay()
  }, [at, first, place, high])
  useEffect(() => () => cancelAnimationFrame(s.raf), [])

  /** More days than fit: with the finger at an edge, the others come in. */
  const slide = useRef<(t: number) => void>(() => {})
  slide.current = (t) => {
    const over = s.px < 36 ? s.px - 36 : s.px > width - 36 ? s.px - width + 36 : 0
    const from = clamp(s.from + (clamp(over, -36, 36) * Math.min(50, t - s.last)) / 2600, 0, all - n)
    s.last = t
    if (from === s.from) return
    s.from = from
    look(dayAt(s.px, from, all, place))
  }
  const drift = (t: number) => {
    s.raf = requestAnimationFrame(drift)
    slide.current(t)
  }
  const start = (e: PointerEvent) => {
    s.on = true
    box.current!.setPointerCapture(e.pointerId)
    s.last = performance.now()
    if (n < all) s.raf = requestAnimationFrame(drift)
  }
  const follow = (e: PointerEvent) => {
    s.px = e.clientX - box.current!.getBoundingClientRect().left
    look(dayAt(s.px, s.from, all, place))
  }
  const end = () => {
    s.id = -1
    s.on = false
    cancelAnimationFrame(s.raf)
    s.from = Math.round(s.from)
    look(Math.round(s.f))
  }

  // a few more than fit, cut by the edges: there are more that way
  const shown = Array.from({ length: Math.min(all, first + n + 3) - Math.max(0, first - 3) }, (_, k) => Math.max(0, first - 3) + k)
  const view = dates.slice(Math.max(0, first), first + n)
  const stone = (i: number, lit: boolean) => (
    <g key={i} data-i={i} class={lit && i === at ? 'on' : ''}>
      <g class="grows" style={{ transitionDelay: `${Math.max(0, i - first) * 14}ms` }}>
        <Crystal length={high[i]} width={wide(i)} id={id + (golden[i] ? 'o' : '')} />
        {!lit && <polygon class="dim" points={outline(high[i], wide(i), !golden[i])} />}
      </g>
    </g>
  )
  return (
    <div
      ref={box}
      class={`ridge ${grown ? 'grown' : ''}`}
      onPointerDown={(e) => {
        if (e.button || s.id >= 0) return
        s.id = e.pointerId
        s.began = e.clientX
        // a finger may only want to move the page
        if (e.pointerType === 'mouse') {
          start(e)
          follow(e)
        }
      }}
      onPointerMove={(e) => {
        if (e.pointerId !== s.id) return
        if (!s.on && Math.abs(e.clientX - s.began) > 4) start(e)
        if (s.on) follow(e)
      }}
      onPointerUp={(e) => {
        if (e.pointerId !== s.id) return
        follow(e)
        end()
      }}
      onPointerCancel={(e) => e.pointerId === s.id && end()}
    >
      {props.children}
      {width > 0 && (
        <svg width={width} height={FLOOR + 20} aria-hidden="true">
          <CrystalInk id={id} />
          <CrystalInk id={`${id}o`} gold />
          <g class="dull">{[...shown].reverse().map((i) => stone(i, false))}</g>
          <g class="lit">{shown.map((i) => stone(i, true))}</g>
          <Ground width={width} />
        </svg>
      )}
      <p ref={names} class="ridge-months" aria-hidden="true">
        {months(view, step).map(({ i, year }) => (
          <span key={view[i]} style={{ left: `${x0 + i * step}px` }}>
            {year ? new Date(view[i]).getFullYear() : capitalize(dateFormat({ month: 'short' }).format(view[i]))}
          </span>
        ))}
      </p>
      <input type="range" min={0} max={all - 1} step={1} value={at} aria-label={tr('History')} aria-valuetext={props.says} onInput={(e) => props.onPick(Number(e.currentTarget.value))} />
    </div>
  )
}
