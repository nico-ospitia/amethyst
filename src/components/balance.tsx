import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks'
import { type Equivalent, textAt } from '../lib/equivalents'
import type { Finale } from '../lib/finale'
import { tr } from '../lib/i18n'
import { reducedMotion } from '../lib/motion'
import { loadOf, pile } from '../lib/pile'
import { LEAN, Scale } from '../lib/scale'
import { ART } from './things'
import { useSeen } from './ui'

/*
 * "That's the weight of 42 sacks of coffee", on a scale: the volume waits on the left, and the sacks fall on the right
 * until it comes level, while the number counts up. When there are too many, each one drawn stands for a round number.
 */

/** the drawing: where the beam turns, how long each arm is, and how far below it the pans hang */
const [CX, CY, ARM, HANG] = [160, 32, 92, 84]
const PAN = 104
const ROOM = 78

const RAD = Math.PI / 180
/** Where an arm's end is when the beam leans `deg`: the pan under it only moves, it never leans. */
const arm = (side: 1 | -1, deg: number) => `translate(${(CX + side * ARM * Math.cos(deg * RAD)).toFixed(2)} ${(CY + side * ARM * Math.sin(deg * RAD)).toFixed(2)})`

const Pan = () => (
  <>
    <path class="bal-cord" d={`M0 0L-52 ${HANG}M0 0L52 ${HANG}`} />
    <path class="bal-b" d={`M-56 ${HANG}H56C52 ${HANG + 15} -52 ${HANG + 15} -56 ${HANG}Z`} />
    <path class="bal-c" d={`M56 ${HANG}C52 ${HANG + 15} -20 ${HANG + 15} -44 ${HANG + 7}C-10 ${HANG + 10} 30 ${HANG + 8} 40 ${HANG}Z`} />
    <rect class="bal-a" x="-57" y={HANG - 1.5} width="114" height="4" rx="2" />
  </>
)

/** the workouts whose scale has been seen moving: coming back to one, it's already level */
const played = new Set<string>()

interface Props {
  /** the workout's */
  id: string
  e: Equivalent
  volume: string
  finale: Finale | null
  /** s into the finale when it can begin */
  from?: number
}

export function EquivalentScale({ id: workout, e, volume, finale, from = 0 }: Props) {
  const id = useId().replace(/\W/g, '')
  const { art, w, h } = ART[e.thing.id]
  const load = loadOf(e.count)
  const n = load.whole + (load.part ? 1 : 0)
  const { scale, spots } = useMemo(() => pile(n, w, h, PAN, ROOM), [e.thing.id, n])
  /** one big thing, and only a share of it counts */
  const fills = !load.whole

  const box = useRef<SVGSVGElement>(null)
  const seen = useSeen(box, 0.7)
  const [still, setStill] = useState(() => played.has(workout) || reducedMotion())
  /** the count on its way up; nothing before it begins */
  const [text, setText] = useState('')
  useEffect(() => {
    if (still || !seen) return
    const svg = box.current!
    const [beam, left, right] = ['.bal-beam', '.bal-left', '.bal-right'].map((c) => svg.querySelector(c)!)
    const things = [...svg.querySelectorAll('.bal-thing')]
    const fill = svg.querySelector('.bal-fill')
    const clock = new Scale(n, fills)
    let t0 = 0
    let raf = requestAnimationFrame(function tick(now) {
      if (finale && !finale.over && finale.t < from) return void (raf = requestAnimationFrame(tick))
      t0 ||= now
      const t = (now - t0) / 1000
      if (t >= clock.end) return setStill(true)
      played.add(workout)
      const a = clock.swing(t)
      beam.setAttribute('transform', `rotate(${a.toFixed(3)} ${CX} ${CY})`)
      left.setAttribute('transform', arm(-1, a))
      right.setAttribute('transform', arm(1, a))
      for (const [i, el] of things.entries()) {
        const y = clock.height(i, t)
        el.setAttribute('transform', `translate(0 ${y == null ? -400 : (-(CY + HANG + 40) * y).toFixed(1)})`)
      }
      if (fills) {
        const up = h * load.part * clock.filled(t)
        fill?.setAttribute('y', String(-up))
        fill?.setAttribute('height', String(up))
      }
      setText(textAt(e, clock.count(t)))
      raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [seen, still])

  const lean = still ? 0 : -LEAN
  return (
    <section class="equiv equiv-scale" aria-label={`${tr("That's the weight of")} ${e.text}`}>
      <p aria-hidden="true">
        <span class="equiv-lead">{tr("That's the weight of")}</span>
        <strong class="equiv-text tnum">
          {/* the final one keeps the room, so the scale stays where it is */}
          <span style={still ? undefined : { visibility: 'hidden' }}>{e.text}</span>
          {!still && <span>{text}</span>}
        </strong>
      </p>
      <svg ref={box} class="balance" viewBox="0 0 320 172" aria-hidden="true">
        <defs>
          <g id={`${id}t`}>{art}</g>
          <linearGradient id={`${id}w`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#8a68ff" />
            <stop offset="1" stop-color="#4a27cf" />
          </linearGradient>
          {load.part > 0 && (
            <clipPath id={`${id}c`}>
              <rect class="bal-fill" x={-w / 2 - 2} width={w + 4} y={fills && !still ? 0 : -h * load.part} height={fills && !still ? 0 : h * load.part + 2} />
            </clipPath>
          )}
        </defs>
        <ellipse class="bal-floor" cx={CX} cy="168" rx="58" ry="3.5" />
        <path class="bal-b" d={`M${CX - 3.5} ${CY}H${CX + 3.5}L${CX + 6} 150C${CX + 8} 158 ${CX + 36} 157 ${CX + 40} 167H${CX - 40}C${CX - 36} 157 ${CX - 8} 158 ${CX - 6} 150Z`} />
        <path class="bal-c" d={`M${CX + 0.5} ${CY}H${CX + 3.5}L${CX + 6} 150C${CX + 8} 158 ${CX + 36} 157 ${CX + 40} 167H${CX + 12}C${CX + 8} 160 ${CX + 2} 158 ${CX + 2} 150Z`} />
        <g class="bal-beam" transform={`rotate(${lean} ${CX} ${CY})`}>
          <path class="bal-a" d={`M${CX - ARM} ${CY - 2}C${CX - 50} ${CY - 3} ${CX - 24} ${CY - 6} ${CX} ${CY - 6}C${CX + 24} ${CY - 6} ${CX + 50} ${CY - 3} ${CX + ARM} ${CY - 2}V${CY + 2}H${CX - ARM}Z`} />
          <path class="bal-c" d={`M${CX - ARM} ${CY + 2}V${CY + 0.5}H${CX + ARM}V${CY + 2}C${CX + 40} ${CY + 3.5} ${CX - 40} ${CY + 3.5} ${CX - ARM} ${CY + 2}Z`} />
          <circle class="bal-c" cx={CX - ARM} cy={CY} r="4" />
          <circle class="bal-c" cx={CX + ARM} cy={CY} r="4" />
        </g>
        <g transform={`translate(${CX} ${CY - 2})`}>
          <path d="M0 -14L11 -6V6L0 14L-11 6V-6Z" fill="#7c56f7" />
          <path d="M0 -14L-11 -6L0 -2.5Z" fill="#cdbdff" />
          <path d="M0 -14L11 -6L0 -2.5Z" fill="#9a7bff" />
          <path d="M11 -6V6L0 14V-2.5Z" fill="#4f2dc6" />
        </g>
        <g class="bal-left" transform={arm(-1, lean)}>
          <Pan />
          <circle cx="0" cy={HANG - 54} r="8" fill="none" stroke="#6a45ea" stroke-width="4.5" />
          <path d={`M-29 ${HANG - 48}H29C32 ${HANG - 48} 33.5 ${HANG - 46.5} 34 ${HANG - 44}L40.5 ${HANG - 6}C41 ${HANG - 3} 39 ${HANG - 1} 36 ${HANG - 1}H-36C-39 ${HANG - 1} -41 ${HANG - 3} -40.5 ${HANG - 6}L-34 ${HANG - 44}C-33.5 ${HANG - 46.5} -32 ${HANG - 48} -29 ${HANG - 48}Z`} fill={`url(#${id}w)`} />
          <path d={`M-28 ${HANG - 43}L-33.5 ${HANG - 9}`} stroke="#fff" stroke-opacity=".4" stroke-width="2.6" stroke-linecap="round" />
          <text class="bal-kg" x="0" y={HANG - 19} text-anchor="middle" font-size={volume.length > 9 ? 12 : volume.length > 7 ? 13.5 : 15}>
            {volume}
          </text>
        </g>
        <g class="bal-right" transform={arm(1, lean)}>
          <Pan />
          {spots.map((s, i) => {
            const part = i === spots.length - 1 && load.part > 0
            return (
              <g key={i} class="bal-thing" transform={still ? 'translate(0 0)' : 'translate(0 -400)'}>
                <g transform={`translate(${s.x.toFixed(1)} ${(HANG - 1 - s.y).toFixed(1)}) rotate(${s.turn.toFixed(1)}) scale(${scale.toFixed(3)})`}>
                  {/* only the share that counts is solid */}
                  <use href={`#${id}t`} opacity={part ? 0.24 : 1} />
                  {part && (
                    <g clip-path={`url(#${id}c)`}>
                      <use href={`#${id}t`} />
                    </g>
                  )}
                </g>
              </g>
            )
          })}
        </g>
      </svg>
      <p class="equiv-about">
        {e.about}
        {load.each > 1 && ` ${tr('Here, each one stands for {n}.', { n: load.each.toLocaleString('en-US') })}`}
      </p>
    </section>
  )
}
