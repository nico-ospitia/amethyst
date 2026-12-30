import { Gem } from 'lucide-preact'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { type Geode, geodes, grown, type Point, pointsOf, POINTS } from '../lib/geode'
import { tr } from '../lib/i18n'
import { EASE, move, reducedMotion } from '../lib/motion'
import { geodeSeen, history, saveGeodeSeen } from '../lib/state'
import { weekStreak } from '../lib/stats'
import { capitalize, dateFormat, plural, WEEK_START } from '../lib/util'
import { Sheet } from './sheet'

/*
 * An amethyst geode (lib/geode.ts), drawn: up to twelve six-sided points on a piece of rock, each with its three sides
 * and the three faces of its tip.
 */

/** Amethyst goes from lilac to deep violet: how each one's colour turns (degrees), its saturation and its light. */
const TINTS: [number, number, number][] = [[17, 1, -5], [34, 0.86, -3], [7, 1, -9], [25, 0.62, 1], [44, 0.9, -10]]
/** Where the points stand. */
const FLOOR = 204

const pts = (...p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

function Crystal({ p, id }: { p: Point; id: string }) {
  const { length: l, width: w } = p
  const [L, R, a, b] = [-w / 2, w / 2, -w * 0.17, w * 0.25]
  const tip: [number, number] = [w * 0.05, -l]
  const [sl, sa, sb, sr] = [-l + w * 0.86, -l + w * 1.12, -l + w, -l + w * 0.72]
  return (
    <>
      <polygon points={pts([L, 0], [a, 4], [a, sa], [L, sl])} fill={`url(#${id}l)`} />
      <polygon points={pts([b, 3], [R, 0], [R, sr], [b, sb])} fill={`url(#${id}r)`} />
      <polygon points={pts([a, 4], [b, 3], [b, sb], [a, sa])} fill={`url(#${id}f)`} />
      <polygon points={pts([L, sl], [a, sa], tip)} fill={`url(#${id}tl)`} />
      <polygon points={pts([b, sb], [R, sr], tip)} fill={`url(#${id}tr)`} />
      <polygon points={pts([a, sa], [b, sb], tip)} fill={`url(#${id}tf)`} />
      <polyline points={pts([a, 2], [a, sa], tip)} fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1" stroke-linejoin="round" />
      {/* less light on the ones behind, and near the rock */}
      <polygon points={pts([L, 0], [a, 4], [b, 3], [R, 0], [R, sr], tip, [L, sl])} fill={`url(#${id}${p.layer ? 'root' : 'far'})`} />
    </>
  )
}

/** The rock they grow on: its corners, then its faces (corner numbers, colour). */
const ROCK: [number, number][] = [
  [27, 203], [41, 193], [59, 197], [77, 191], [98, 196], [119, 190], [139, 196], [156, 192], [172, 204],
  [163, 217], [143, 226], [114, 230], [83, 228], [57, 224], [38, 214],
  [52, 208], [84, 206], [117, 207], [149, 206],
]
const FACES: [number[], string][] = [
  [[0, 1, 15], '#726092'], [[1, 2, 15], '#8574a6'], [[2, 3, 16, 15], '#756299'], [[3, 4, 16], '#8f7faf'], [[4, 5, 17, 16], '#736096'],
  [[5, 6, 17], '#8471a5'], [[6, 7, 18, 17], '#68558a'], [[7, 8, 18], '#5a477b'], [[8, 9, 18], '#463563'], [[9, 10, 18], '#524172'],
  [[18, 10, 11, 17], '#43325e'], [[17, 11, 12, 16], '#554375'], [[16, 12, 13, 15], '#483766'], [[15, 13, 14], '#5c4a7e'], [[14, 0, 15], '#635086'],
]
/** The small crystals on it, back row first: where, how tall, how much each leans. */
const BUDS: [number, number, number, number][] = [
  [35, 197, 13, -38], [52, 196, 9, -16], [68, 195, 16, -18], [88, 194, 10, -4], [108, 194, 17, 5], [130, 194, 10, 10], [148, 194, 15, 20], [165, 199, 11, 40],
  [44, 201, 17, -26], [60, 202, 8, -6], [77, 200, 13, 7], [96, 202, 8, -9], [119, 201, 13, -7], [139, 202, 9, 8], [156, 202, 14, 27],
]

const at = (p: Point, k: number) => `translate(${p.x.toFixed(1)}px, ${FLOOR}px) rotate(${p.angle.toFixed(1)}deg) scale(${k ? (0.55 + 0.45 * k).toFixed(3) : 0.2}, ${k.toFixed(3)})`

export function GeodeArt(props: {
  /** 0 = the first geode; each has its own points and tint */
  index: number
  weeks: number
  /** grows from this many weeks to `weeks` when it appears */
  from?: number
  /** ms before it starts to grow */
  delay?: number
  class?: string
}) {
  const id = useId().replace(/\W/g, '')
  const svg = useRef<SVGSVGElement>(null)
  const points = pointsOf(props.index)
  const { weeks, from = weeks } = props

  useLayoutEffect(() => {
    if (from >= weeks) return
    const all = [...svg.current!.querySelectorAll<SVGGElement>('.crystal')]
    // many weeks at once (the first time it's seen) come out one after another
    const gap = Math.min(150, 900 / (weeks - from))
    let last = 0
    for (const g of all) {
      const i = Number(g.dataset.i)
      const [a, b] = [grown(from, i), grown(weeks, i)]
      if (a === b) continue
      const wait = (props.delay ?? 0) + Math.max(0, i - from) * gap
      last = Math.max(last, i)
      move(g, [{ transform: at(points[i], a || 0.02), opacity: a ? 1 : 0 }, { opacity: 1, offset: 0.2 }, { transform: at(points[i], b), opacity: 1 }], 720, EASE.back, wait)
    }
    // a glint at the tip of the newest one
    if (reducedMotion()) return
    const p = points[last]
    const r = (p.angle * Math.PI) / 180
    const l = p.length * grown(weeks, last)
    const put = `translate(${p.x + Math.sin(r) * l}px, ${FLOOR - Math.cos(r) * l}px)`
    svg.current!
      .querySelector('.geode-spark')!
      .animate(
        [
          { transform: `${put} scale(0)`, opacity: 1 },
          { transform: `${put} scale(1) rotate(40deg)`, opacity: 1, offset: 0.4 },
          { transform: `${put} scale(0) rotate(90deg)`, opacity: 1 },
        ],
        { duration: 620, delay: (props.delay ?? 0) + Math.max(0, last - from) * gap + 380, easing: 'ease-out' },
      )
  }, [from, weeks])

  const [turn, sat, light] = TINTS[props.index % TINTS.length]
  const c = (h: number, s: number, l: number) => `hsl(${h + turn} ${s * sat}% ${Math.min(100, l + light)}%)`
  const grad = (name: string, a: string, b: string) => (
    <linearGradient id={id + name} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color={a} />
      <stop offset="1" stop-color={b} />
    </linearGradient>
  )
  const shade = (name: string, first: number, o0: number, o1: number) => (
    <linearGradient id={id + name} x1="0" y1="0" x2="0" y2="1">
      <stop offset={first} stop-color={c(253, 80, 48)} stop-opacity={o0} />
      <stop offset="1" stop-color={c(253, 76, 26)} stop-opacity={o1} />
    </linearGradient>
  )
  const layer = (n: number) => points.map((p, i) => p.layer === n && (
    <g key={i} class="crystal" data-i={i} style={{ transform: at(p, grown(weeks, i)), opacity: grown(weeks, i) ? 1 : 0 }}>
      <Crystal p={p} id={id} />
    </g>
  ))
  return (
    <svg ref={svg} class={`geode ${props.class ?? ''}`} viewBox="0 0 200 231" aria-hidden="true">
      <defs>
        {grad('l', c(256, 100, 90), c(257, 84, 63))}
        {grad('f', c(255, 93, 77), c(255, 69, 52))}
        {grad('r', c(258, 73, 57), c(255, 68, 36))}
        {grad('tl', '#ffffff', c(258, 100, 94))}
        {grad('tf', c(258, 100, 95), c(259, 100, 83))}
        {grad('tr', c(257, 92, 75), c(258, 77, 60))}
        {shade('root', 0.5, 0, 0.7)}
        {shade('far', 0, 0.2, 0.86)}
      </defs>
      {[0, 1, 2].map(layer)}
      {FACES.map(([corners, tone], i) => (
        <polygon key={i} points={pts(...corners.map((n) => ROCK[n]))} fill={tone} stroke={tone} stroke-width=".7" stroke-linejoin="round" />
      ))}
      {BUDS.map(([x, y, h, lean]) => (
        <g key={x} transform={`translate(${x} ${y + 3}) rotate(${lean})`}>
          <path d={`M${-h * 0.36} 0L0.6 ${-h}V1z`} fill={c(256, 100, 86)} />
          <path d={`M0.6 1V${-h}L${h * 0.36} 0z`} fill={c(256, 70, 60)} />
        </g>
      ))}
      <path class="geode-spark" d="M0-13Q1.6-1.6 13 0 1.6 1.6 0 13-1.6 1.6-13 0-1.6-1.6 0-13Z" fill="#fff" opacity="0" />
    </svg>
  )
}

/** "Mar – Jun 2026" */
function span(g: Geode): string {
  const month = dateFormat({ month: 'short' })
  const year = dateFormat({ year: 'numeric' })
  const [a, b] = [new Date(g.from), new Date(g.to)]
  const [ya, yb] = [year.format(a), year.format(b)]
  const [ma, mb] = [capitalize(month.format(a)), capitalize(month.format(b))]
  return ya !== yb ? `${ma} ${ya} – ${mb} ${yb}` : ma === mb ? `${ma} ${ya}` : `${ma} – ${mb} ${ya}`
}

/** The streak on Home's week card: how many weeks in a row, and the geode they've grown. A tap opens all of them. */
export function StreakGeode() {
  const [open, setOpen] = useState(false)
  const all = geodes(history.value, WEEK_START)
  const now = all.at(-1) ?? { index: 0, weeks: 0, from: 0, to: 0 }
  const complete = now.weeks === POINTS
  const kept = all.filter((g) => g.weeks === POINTS).length
  const streak = weekStreak(history.value, WEEK_START)

  // what grew since the last time Home was seen grows in front of you, once
  const total = now.index * POINTS + now.weeks
  const seen = useRef(Math.min(geodeSeen.peek(), total)).current
  const from = Math.max(0, seen - now.index * POINTS)
  // the last one was complete: it's put away first
  const old = seen && seen === now.index * POINTS && total > seen ? now.index - 1 : -1
  const wait = useRef(document.getElementById('splash') ? 1000 : 260).current
  const away = useRef<HTMLDivElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (geodeSeen.peek() !== total) saveGeodeSeen(total)
  }, [total])
  useLayoutEffect(() => {
    const el = away.current
    if (!el) return
    const [a, b] = [el.getBoundingClientRect(), count.current!.getBoundingClientRect()]
    const go = `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px)`
    const gone = move(el, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: `${go} scale(0.08)`, opacity: 0 }], 520, EASE.std, wait)
    if (gone) gone.onfinish = () => el.remove()
    else el.remove()
    move(count.current, [{ transform: 'none' }, { transform: 'scale(1.35)', offset: 0.35 }, { transform: 'none' }], 360, EASE.out, wait + 480)
  }, [])

  return (
    <>
      <button class="streak" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span class="streak-text">
          {streak ? (
            <>
              <b class="tnum">{streak}</b> {streak === 1 ? tr('week') : tr('weeks in a row')}
            </>
          ) : (
            tr('Train this week and it grows')
          )}
          <span class="streak-geode">
            {complete ? tr('Geode complete') : tr('Geode: {n} of {max}', { n: now.weeks, max: POINTS })}
            {kept > 0 && (
              <span ref={count} class="streak-kept">
                <Gem size={13} aria-hidden="true" /> <span aria-hidden="true">{kept}</span>
                <span class="sr-only">{plural(kept, 'complete geode')}</span>
              </span>
            )}
          </span>
        </span>
        <span class="streak-art">
          <GeodeArt index={now.index} weeks={now.weeks} from={from} delay={wait + (old < 0 ? 0 : 420)} />
          {old >= 0 && (
            <span ref={away} class="streak-old">
              <GeodeArt index={old} weeks={POINTS} />
            </span>
          )}
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={tr('Your geodes')}>
        <div class="geode-now">
          <GeodeArt index={now.index} weeks={now.weeks} />
          <p>
            <strong>{complete ? tr('Geode complete') : tr('{n} of {max} weeks', { n: now.weeks, max: POINTS })}</strong>
            {now.weeks > 0 && <span>{span(now)}</span>}
          </p>
        </div>
        <p class="muted small-text">
          {tr('Every week you train grows a new point. If you miss one it doesn’t break, it just stops growing. With {max} points it’s complete: you keep it, and your next week starts another.', { max: POINTS })}
        </p>
        {all.length > 1 && (
          <ul class="geode-kept">
            {all
              .slice(0, -1)
              .reverse()
              .map((g) => (
                <li key={g.index}>
                  <GeodeArt index={g.index} weeks={POINTS} />
                  <span>{span(g)}</span>
                </li>
              ))}
          </ul>
        )}
      </Sheet>
    </>
  )
}
