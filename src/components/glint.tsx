import { useLayoutEffect } from 'preact/hooks'
import { reducedMotion } from '../lib/motion'
import { onPageScroll, pageTop } from '../lib/page'

/**
 * One light in the room, seen only where something shines: the glass controls and the violet card. Going down a page
 * moves it across the screen from left to right, leaning back, so each piece of glass catches it at its own moment.
 */
const rays = typeof document === 'undefined' ? [] : (document.getElementsByClassName('glint-ray') as HTMLCollectionOf<HTMLElement>)
let raf = 0

function shine() {
  raf = 0
  const W = innerWidth
  const span = W + 340
  const turn = pageTop() * 0.7 + W * 0.3 + 122
  // where the light is at the height of the violet card; it's out of every glass when it starts over
  const x = (((turn % span) + span) % span) - 122
  const boxes = [...rays].map((r) => r.parentElement!.getBoundingClientRect())
  for (const [i, b] of boxes.entries()) {
    const at = x - (b.top + b.height / 2 - 240) * 0.25 - (b.left + b.width / 2)
    rays[i].style.transform = `translateX(${at.toFixed(1)}px) skewX(-16deg)`
  }
}
const later = () => {
  if (rays.length && !raf) raf = requestAnimationFrame(shine)
}
if (typeof addEventListener !== 'undefined') {
  onPageScroll(later)
  addEventListener('resize', later, { passive: true })
}

/** The light on a piece of glass: goes inside it, over everything. */
export function Glint() {
  useLayoutEffect(later, [])
  if (reducedMotion()) return null
  return (
    <span class="glint" aria-hidden="true">
      <span class="glint-ray" />
    </span>
  )
}
