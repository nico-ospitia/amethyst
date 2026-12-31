import { useEffect, useId, useLayoutEffect, useRef } from 'preact/hooks'
import { type Point, pointsOf } from '../lib/geode'
import { EASE, move, reducedMotion } from '../lib/motion'
import { Crystal, CrystalInk, SIBERIA } from './crystal'
import { at, glint, Rock, Spark, tipOf } from './geode'

/*
 * The geode of the first run: every answer brings out one of its points. How long they've trained covers the rock with
 * small crystals, more or fewer, and each day they'll train is one more on the ground around it.
 */

type Stone = Pick<Point, 'x' | 'angle' | 'length' | 'width'> & { y?: number }

/** On top of the rock, in front of the big ones, in the order they come out: 2, 5 or 9. */
const RIM: Stone[] = [
  { x: 88, y: 207, angle: -8, length: 41, width: 14 },
  { x: 121, y: 207, angle: 11, length: 36, width: 13 },
  { x: 55, y: 205, angle: -26, length: 37, width: 13 },
  { x: 148, y: 204, angle: 30, length: 36, width: 13 },
  { x: 105, y: 209, angle: 2, length: 28, width: 11 },
  { x: 72, y: 208, angle: -17, length: 30, width: 11 },
  { x: 136, y: 207, angle: 20, length: 28, width: 11 },
  { x: 38, y: 202, angle: -44, length: 28, width: 11 },
  { x: 163, y: 202, angle: 46, length: 28, width: 11 },
]
const FEW = [0, 2, 5, 9]
/** On the ground, one a day: first at the right, then at the left… */
const GROUND: Stone[] = [
  { x: 192, y: 227, angle: 8, length: 46, width: 17 },
  { x: 8, y: 227, angle: -9, length: 42, width: 16 },
  { x: 213, y: 229, angle: 14, length: 33, width: 14 },
  { x: -13, y: 229, angle: -15, length: 31, width: 13 },
  { x: 177, y: 232, angle: 2, length: 25, width: 11 },
  { x: 23, y: 232, angle: -3, length: 24, width: 11 },
  { x: 226, y: 231, angle: 12, length: 22, width: 11 },
]

const points = pointsOf(0)
/** The tips, from one side to the other: the way the glints go. */
const ACROSS = points.map((p, i) => ({ i, x: tipOf(p, 1)[0] })).sort((a, b) => a.x - b.x).map((p) => p.i)

function sparkle(svg: SVGSVGElement | null | undefined, [x, y]: [number, number], size: number, wait: number) {
  if (!svg || reducedMotion()) return
  const one = svg.querySelector('.geode-spark')!.cloneNode() as SVGElement
  svg.append(one)
  const a = one.animate(glint(x, y, size), { duration: 620, delay: wait, easing: 'ease-out' })
  a.onfinish = a.oncancel = () => one.remove()
}

/** A crystal that comes out of the rock, or goes back into it, when `k` (how much of it is out) changes. */
function Sprout({ s, k, id, far, wait = 60, size = 1 }: { s: Stone; k: number; id: string; far?: boolean; wait?: number; size?: number }) {
  const g = useRef<SVGGElement>(null)
  const was = useRef(k)
  useLayoutEffect(() => {
    const from = was.current
    was.current = k
    if (from === k) return
    const more = k > from
    move(g.current, [{ transform: at(s, from || 0.02), opacity: from ? 1 : 0 }, { opacity: 1, offset: more ? 0.2 : 0.8 }, { transform: at(s, k || 0.02), opacity: k ? 1 : 0 }], more ? 640 : 300, more ? EASE.back : EASE.std, more ? wait : 0)
    if (more && !from) sparkle(g.current?.ownerSVGElement, tipOf(s, k), size, wait + 320)
  }, [k])
  return (
    <g ref={g} style={{ transform: at(s, k), opacity: k ? 1 : 0 }}>
      <Crystal length={s.length} width={s.width} id={id} shade={far ? 'far' : 'root'} />
    </g>
  )
}

export interface StonesProps {
  /** how many of its twelve points are out */
  out: number
  /** how long they've trained, 1 to 3 (0: they haven't said) */
  level?: number
  /** days a week they'll train */
  days?: number
  /** before the next point comes out (ms) */
  wait?: number
}

export function Stones({ out, level = 0, days = 0, wait }: StonesProps) {
  const id = useId().replace(/\W/g, '')
  const svg = useRef<SVGSVGElement>(null)
  const first = useRef(true)
  const few = FEW[level]
  // from the last answer on, all of it is there: it shines from one side to the other
  const whole = out >= points.length
  useEffect(() => {
    if (first.current) return void (first.current = false)
    if (whole) ACROSS.forEach((i, n) => sparkle(svg.current, tipOf(points[i], 1), 1.2, 260 + n * 75))
  }, [whole])
  const layer = (n: number) =>
    points.map((s, i) => s.layer === n && <Sprout key={i} s={s} k={i >= out ? 0 : i ? 1 : 0.55 + (0.45 * (Math.min(out, 12) - 1)) / 11} id={id} far={!n} wait={wait} />)
  return (
    <svg ref={svg} class="stones" viewBox="0 26 200 208" aria-hidden="true">
      <CrystalInk id={id} tint={SIBERIA} />
      {[0, 1, 2].map(layer)}
      <Rock tint={SIBERIA}>
        {RIM.map((s, i) => (
          <Sprout key={i} s={s} k={i < few ? 1 : 0} id={id} wait={60 + (i % 5) * 45} size={0.5} />
        ))}
      </Rock>
      {GROUND.map((s, i) => (
        <Sprout key={`g${i}`} s={s} k={i < days ? 1 : 0} id={id} wait={60 + i * 40} size={0.6} />
      ))}
      <Spark />
    </svg>
  )
}

/** Some crystals in a row: a level, or the workouts of a week. `grow`: they come out one after another. */
export function Bunch({ n, grow, class: cls = '' }: { n: number; grow?: boolean; class?: string }) {
  const id = useId().replace(/\W/g, '')
  const box = useRef<HTMLSpanElement>(null)
  const tall = grow ? [1, 0.84, 0.94, 0.78, 0.9, 0.74, 0.86] : [0.72, 0.9, 1]
  useLayoutEffect(() => {
    if (grow) [...box.current!.children].forEach((c, i) => move(c, [{ transform: 'scale(0.1)', opacity: 0 }, { transform: `scale(${tall[i]})`, opacity: 1 }], 480, EASE.back, 260 + i * 70))
  }, [])
  return (
    <span ref={box} class={`bunch ${cls}`} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <svg key={i} viewBox="-24 -104 48 108" style={{ transform: `scale(${tall[i]})` }}>
          {!i && <CrystalInk id={id} />}
          <Crystal length={100} width={34} id={id} />
        </svg>
      ))}
    </span>
  )
}
