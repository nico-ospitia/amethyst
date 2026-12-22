import type { ComponentChildren } from 'preact'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { clamp, EASE, move, reducedMotion } from '../lib/motion'

/** How long a row takes to go: it slides out while the space it leaves closes. */
const LEAVE_MS = 300

export type Stay = 'in' | 'new' | 'back' | 'leaving'

/**
 * A keyed list that keeps what was taken out for the moment it takes to leave, so rows can close behind it.
 * The data is already changed: only the picture waits. Items say if they are `new`, or `back` after being taken out.
 */
export function useLeaving<T extends { id: string }>(items: T[]): { item: T; how: Stay }[] {
  const prev = useRef(items)
  const gone = useRef<{ item: T; at: number }[]>([])
  const once = useRef(new Set<string>())
  const how = useRef(new Map<string, Stay>())
  const [, redraw] = useState(0)
  if (prev.current !== items) {
    const now = new Set(items.map((x) => x.id))
    const before = new Set(prev.current.map((x) => x.id))
    prev.current.forEach((item, at) => {
      if (now.has(item.id) || gone.current.some((g) => g.item.id === item.id)) return
      gone.current = [...gone.current, { item, at }]
      once.current.add(item.id)
      setTimeout(() => {
        gone.current = gone.current.filter((g) => g.item.id !== item.id)
        redraw((n) => n + 1)
      }, LEAVE_MS)
    })
    gone.current = gone.current.filter((g) => !now.has(g.item.id))
    for (const x of items) if (!before.has(x.id)) how.current.set(x.id, once.current.has(x.id) ? 'back' : 'new')
    prev.current = items
  }
  const out = items.map((item) => ({ item, how: how.current.get(item.id) ?? ('in' as Stay) }))
  for (const g of gone.current) out.splice(Math.min(g.at, out.length), 0, { item: g.item, how: 'leaving' })
  return out
}

/**
 * A row that is deleted by swiping it to the left: it follows the finger over a red floor and goes when let go
 * past a third of the way, or with a flick. Up and down still scrolls the page.
 */
export function SwipeRow(props: { how: Stay; onDelete: () => void; under: ComponentChildren; children: ComponentChildren; gap?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; on: boolean; at: number; v: number; last: number } | null>(null)
  const x = useRef(0)
  const swallow = useRef(false)
  // what's leaving stays as it looked
  const kids = useRef(props.children)
  if (props.how !== 'leaving') kids.current = props.children
  const gap = props.gap ?? 6

  // coming and going: the height closes behind a row that leaves and opens for one that arrives
  useLayoutEffect(() => {
    const b = box.current
    const t = top.current
    if (!b || !t || props.how === 'in') return
    const calm = reducedMotion()
    for (const a of [...t.getAnimations(), ...b.getAnimations()]) a.cancel()
    const tall = { height: `${b.offsetHeight}px`, marginBottom: '0px' }
    const flat = { height: '0px', marginBottom: `${-gap}px` }
    if (props.how === 'leaving') {
      b.classList.add('moving')
      t.animate(calm ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: `translateX(${x.current}px)` }, { transform: 'translateX(-104%)' }], { duration: 170, easing: EASE.leave, fill: 'forwards' })
      if (!calm) b.animate([tall, flat], { duration: LEAVE_MS - 100, delay: 100, easing: EASE.std, fill: 'both' })
      return
    }
    x.current = 0
    t.style.transform = ''
    b.classList.remove('moving', 'far')
    if (!calm) b.animate([flat, tall], { duration: 200, easing: EASE.out })
    move(t, props.how === 'back' ? [{ transform: 'translateX(-60%)', opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: 'translateY(-10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], props.how === 'back' ? 300 : 200)
  }, [props.how])

  const put = (to: number) => {
    x.current = to
    if (top.current) top.current.style.transform = to ? `translateX(${to}px)` : ''
  }
  const down = (e: PointerEvent) => {
    if (props.how === 'leaving' || (e.pointerType === 'mouse' && e.button !== 0)) return
    drag.current = { x: e.clientX, y: e.clientY, on: false, at: e.timeStamp, v: 0, last: e.clientX }
    swallow.current = false
  }
  const go = (e: PointerEvent) => {
    const d = drag.current
    const b = box.current
    if (!d || !b) return
    const [dx, dy] = [e.clientX - d.x, e.clientY - d.y]
    if (!d.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return void (drag.current = null)
      if (dx > -10 || Math.abs(dx) < Math.abs(dy) * 1.4) return
      d.on = true
      d.x -= 10 // so it doesn't jump by what it took to notice
      swallow.current = true
      b.setPointerCapture(e.pointerId)
      b.classList.add('moving')
    }
    const dt = e.timeStamp - d.at
    if (dt > 0) d.v = d.v * 0.5 + ((e.clientX - d.last) / dt) * 0.5
    d.at = e.timeStamp
    d.last = e.clientX
    const to = e.clientX - d.x
    put(to < 0 ? to : to / 6)
    b.classList.toggle('far', -to > b.clientWidth * 0.36)
  }
  const up = (e: PointerEvent) => {
    const d = drag.current
    const b = box.current
    drag.current = null
    if (!d?.on || !b) return
    // a finger that stopped before letting go isn't a flick
    const flick = e.timeStamp - d.at < 80 && d.v < -0.6 && -x.current > 40
    if (e.type === 'pointerup' && (b.classList.contains('far') || flick)) return props.onDelete()
    const back = clamp(Math.abs(x.current) * 1.6, 160, 280)
    const from = x.current
    put(0)
    b.classList.remove('far')
    const a = move(top.current, [{ transform: `translateX(${from}px)` }, { transform: 'none' }], back)
    const rest = () => drag.current || b.classList.remove('moving')
    if (a) a.onfinish = rest
    else rest()
  }
  return (
    <div
      ref={box}
      class="swipe"
      onPointerDown={down}
      onPointerMove={go}
      onPointerUp={up}
      onPointerCancel={up}
      onClickCapture={(e) => {
        // letting go of a drag over a button isn't a tap on it
        if (!swallow.current) return
        swallow.current = false
        e.stopPropagation()
        e.preventDefault()
      }}
      inert={props.how === 'leaving'}
    >
      <div class="swipe-under" aria-hidden="true">
        {props.under}
      </div>
      <div ref={top} class="swipe-top">
        {kids.current}
      </div>
    </div>
  )
}
