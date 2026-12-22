import { useEffect, useRef } from 'preact/hooks'
import type { GroupState } from '../lib/body-state'
import { tr } from '../lib/i18n'
import { reducedMotion } from '../lib/motion'
import { capitalize, DAY, dateFormat, startOfDay } from '../lib/util'
import { recoveringGroups, someNames } from './body-state-ui'

/*
 * The body in the next days: a slider from now to three days ahead. The 3D body and the lists under it follow it
 * (screens/body.tsx), so you see when the red leaves each muscle.
 */

/** How far ahead it goes (hours). */
export const AHEAD = 72
const HOUR = 3_600_000

const dayName = (ts: number, now: number) => {
  const d = Math.round((startOfDay(ts) - startOfDay(now)) / DAY)
  return d <= 0 ? tr('Today') : d === 1 ? tr('Tomorrow') : capitalize(dateFormat({ weekday: 'long' }).format(ts))
}

/** "Now", "Today, 9 PM", "Tomorrow, 5 PM", "Friday, 5 PM" */
export function whenAhead(hours: number, now: number): string {
  if (hours < 0.5) return tr('Now')
  const ts = Math.round((now + hours * HOUR) / HOUR) * HOUR
  return `${dayName(ts, now)}, ${dateFormat({ hour: 'numeric' }).format(ts)}`
}

export function AheadSlider(props: {
  /** hours from now that the body shows */
  hours: number
  onHours: (h: number) => void
  now: number
  /** the groups now, for when each one recovers */
  groups: GroupState[]
}) {
  const { hours, now } = props
  // the last ones to recover first: they're the ones that stay red
  const red = recoveringGroups(props.groups)
    .filter((g) => g.hoursLeft > hours && !g.minor)
    .reverse()
  const when = whenAhead(hours, now)
  const left = red.length ? tr('Recovering: {list}', { list: someNames(red.map((g) => g.key), 4) }) : tr('Everything has recovered')

  // a tap on a day slides there instead of jumping
  const slide = useRef(0)
  const go = (to: number) => {
    cancelAnimationFrame(slide.current)
    if (reducedMotion()) return props.onHours(to)
    const from = hours
    const t0 = performance.now()
    const ms = 260 + 4 * Math.abs(to - from)
    slide.current = requestAnimationFrame(function step(t) {
      const k = Math.min(1, Math.max(0, (t - t0) / ms))
      props.onHours(from + (to - from) * (1 - (1 - k) ** 3))
      if (k < 1) slide.current = requestAnimationFrame(step)
    })
  }
  useEffect(() => () => cancelAnimationFrame(slide.current), [])

  return (
    <div class="ahead" style={{ '--p': hours / AHEAD }}>
      <p class="ahead-text">
        <strong>{when}</strong>
        <span>{left}</span>
      </p>
      <div class="ahead-track">
        <i class="ahead-line" aria-hidden="true" />
        {props.groups.map(
          (g) =>
            g.hoursLeft > 0 &&
            g.hoursLeft <= AHEAD &&
            !g.minor && <i key={g.key} class={`ahead-mark ${g.hoursLeft <= hours ? 'done' : ''}`} style={{ '--at': g.hoursLeft / AHEAD }} aria-hidden="true" />,
        )}
        <input
          type="range"
          min={0}
          max={AHEAD}
          step={1}
          value={hours}
          aria-label={tr('Your body in the next days')}
          aria-valuetext={`${when}. ${left}`}
          onInput={(e) => {
            cancelAnimationFrame(slide.current)
            props.onHours(Number(e.currentTarget.value))
          }}
        />
      </div>
      <div class="ahead-days">
        {[0, 24, 48, 72].map((h) => (
          <button key={h} class={Math.abs(hours - h) < 0.5 ? 'on' : ''} onClick={() => go(h)}>
            {h ? dayName(now + h * HOUR, now) : tr('Now')}
          </button>
        ))}
      </div>
    </div>
  )
}
