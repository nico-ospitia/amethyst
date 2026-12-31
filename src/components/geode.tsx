import { Gem } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { type Geode, geodes, grown, type Point, pointsOf, POINTS } from '../lib/geode'
import { tr } from '../lib/i18n'
import { EASE, move, reducedMotion } from '../lib/motion'
import { covered } from '../lib/splash'
import { geodeSeen, history, saveGeodeSeen } from '../lib/state'
import { weekStreak } from '../lib/stats'
import { capitalize, dateFormat, plural, WEEK_START } from '../lib/util'
import { Crystal, CrystalInk, inTint, pts, SIBERIA, type Tint } from './crystal'
import { Sheet } from './sheet'

/*
 * An amethyst geode (lib/geode.ts), drawn: up to twelve six-sided points on a piece of rock.
 */

/** Amethyst goes from lilac to deep violet: the colour of each geode. */
const TINTS: Tint[] = [SIBERIA, [34, 0.86, -3], [7, 1, -9], [25, 0.62, 1], [44, 0.9, -10]]
/** Where the points stand. */
export const FLOOR = 204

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

/** Where a point is when `k` of it (0–1) has come out. `y`: where it stands, if it isn't on the rock's floor. */
export const at = (p: Pick<Point, 'x' | 'angle'> & { y?: number }, k: number) =>
  `translate(${p.x.toFixed(1)}px, ${p.y ?? FLOOR}px) rotate(${p.angle.toFixed(1)}deg) scale(${k ? (0.55 + 0.45 * k).toFixed(3) : 0.2}, ${k.toFixed(3)})`

/** The rock, with its small crystals. `children`: what grows behind those. */
export function Rock({ tint, children }: { tint: Tint; children?: ComponentChildren }) {
  return (
    <>
      {FACES.map(([corners, tone], i) => (
        <polygon key={i} points={pts(...corners.map((n) => ROCK[n]))} fill={tone} stroke={tone} stroke-width=".7" stroke-linejoin="round" />
      ))}
      {children}
      {BUDS.map(([x, y, h, lean]) => (
        <g key={x} transform={`translate(${x} ${y + 3}) rotate(${lean})`}>
          <path d={`M${-h * 0.36} 0L0.6 ${-h}V1z`} fill={inTint(tint, 256, 100, 86)} />
          <path d={`M0.6 1V${-h}L${h * 0.36} 0z`} fill={inTint(tint, 256, 70, 60)} />
        </g>
      ))}
    </>
  )
}

/** The glint at the tip of one that has just come out: its shape, and how it's played at a place. */
export const Spark = () => <path class="geode-spark" d="M0-13Q1.6-1.6 13 0 1.6 1.6 0 13-1.6 1.6-13 0-1.6-1.6 0-13Z" fill="#fff" opacity="0" />
export const glint = (x: number, y: number, size = 1): Keyframe[] => {
  const put = `translate(${x}px, ${y}px)`
  return [
    { transform: `${put} scale(0)`, opacity: 1 },
    { transform: `${put} scale(${size}) rotate(40deg)`, opacity: 1, offset: 0.4 },
    { transform: `${put} scale(0) rotate(90deg)`, opacity: 1 },
  ]
}
/** Where the tip of a point is when `k` of it is out. */
export const tipOf = (p: Pick<Point, 'x' | 'angle' | 'length'> & { y?: number }, k: number): [number, number] => {
  const r = (p.angle * Math.PI) / 180
  return [p.x + Math.sin(r) * p.length * k, (p.y ?? FLOOR) - Math.cos(r) * p.length * k]
}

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
    svg.current!
      .querySelector('.geode-spark')!
      .animate(glint(...tipOf(points[last], grown(weeks, last))), { duration: 620, delay: (props.delay ?? 0) + Math.max(0, last - from) * gap + 380, easing: 'ease-out' })
  }, [from, weeks])

  const tint = TINTS[props.index % TINTS.length]
  const layer = (n: number) => points.map((p, i) => p.layer === n && (
    <g key={i} class="crystal" data-i={i} style={{ transform: at(p, grown(weeks, i)), opacity: grown(weeks, i) ? 1 : 0 }}>
      <Crystal length={p.length} width={p.width} id={id} shade={p.layer ? 'root' : 'far'} />
    </g>
  ))
  return (
    <svg ref={svg} class={`geode ${props.class ?? ''}`} viewBox="0 0 200 231" aria-hidden="true">
      <CrystalInk id={id} tint={tint} />
      {[0, 1, 2].map(layer)}
      <Rock tint={tint} />
      <Spark />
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

/** Home is there: how long until something happens in it (ms). */
const WAIT = 260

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
  const hidden = covered.value
  const away = useRef<HTMLDivElement>(null)
  const count = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (geodeSeen.peek() !== total) saveGeodeSeen(total)
  }, [total])
  useLayoutEffect(() => {
    const el = away.current
    if (!el || hidden) return
    const [a, b] = [el.getBoundingClientRect(), count.current!.getBoundingClientRect()]
    const go = `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px)`
    const gone = move(el, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: `${go} scale(0.08)`, opacity: 0 }], 520, EASE.std, WAIT)
    if (gone) gone.onfinish = () => el.remove()
    else el.remove()
    move(count.current, [{ transform: 'none' }, { transform: 'scale(1.35)', offset: 0.35 }, { transform: 'none' }], 360, EASE.out, WAIT + 480)
  }, [hidden])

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
          <GeodeArt index={now.index} weeks={hidden ? from : now.weeks} from={from} delay={WAIT + (old < 0 ? 0 : 420)} />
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
