import { useLayoutEffect, useRef } from 'preact/hooks'
import { EASE, move } from '../lib/motion'
import { type Sign, SKY } from '../lib/zodiac'

/** A constellation, still. */
export function Stars({ sign }: { sign: Sign }) {
  const { stars, lines } = SKY[sign]
  return (
    <svg class="stars" viewBox="-6 -6 112 84" aria-hidden="true">
      {lines.map(([a, b]) => (
        <line key={`${a}-${b}`} x1={stars[a][0]} y1={stars[a][1]} x2={stars[b][0]} y2={stars[b][1]} />
      ))}
      {stars.map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r * 1.5} />
      ))}
    </svg>
  )
}

/** The constellation of whoever is answering, over the geode: it lights up star by star, and in the end it falls into the rock. */
export function Sky({ sign }: { sign: Sign }) {
  const svg = useRef<SVGSVGElement>(null)
  const { stars, lines } = SKY[sign]
  useLayoutEffect(() => {
    svg.current!.querySelectorAll('circle').forEach((c, i) => move(c, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 420, EASE.back, 40 + i * 50))
    svg.current!.querySelectorAll('line').forEach((l, i) => move(l, [{ strokeDashoffset: 1, opacity: 0 }, { strokeDashoffset: 0, opacity: 1 }], 340, EASE.std, 170 + i * 50))
  }, [sign])
  useLayoutEffect(
    () => () => {
      const last = svg.current?.cloneNode(true) as SVGSVGElement | undefined
      if (!last) return
      svg.current!.parentElement!.append(last)
      const fall = move(last, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: 'translateY(62%) scale(0.06)', opacity: 0 }], 420, EASE.leave)
      if (fall) fall.onfinish = fall.oncancel = () => last.remove()
      else last.remove()
    },
    [],
  )
  return (
    <svg ref={svg} class="sky" viewBox="-6 -6 112 84" aria-hidden="true">
      {lines.map(([a, b]) => (
        <line key={`${sign}${a}-${b}`} x1={stars[a][0]} y1={stars[a][1]} x2={stars[b][0]} y2={stars[b][1]} pathLength={1} />
      ))}
      {stars.map(([x, y, r], i) => (
        <circle key={`${sign}${i}`} cx={x} cy={y} r={r * 0.72} />
      ))}
    </svg>
  )
}
