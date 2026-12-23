import { GripVertical } from 'lucide-preact'
import { createPortal, flushSync } from 'preact/compat'
import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import { exName, getEx } from '../lib/exercises'
import { clamp, EASE, move, reducedMotion } from '../lib/motion'
import { pageBy, pageFrame } from '../lib/page'
import { settings } from '../lib/state'
import { moveItem } from '../lib/workout'
import { Thumb } from './exercise-ui'

/** One exercise of the list being put in order: `text` is what goes under its name. */
export interface SortItem {
  id: string
  ex: string
  ss?: string
  text: string
}

/** Height of a row and the space to the next one. */
const ROW = 64
const STEP = ROW + 8
/** A finger that hasn't moved this far, or stayed this long, only touched the grip. */
const NUDGE = 4
const HOLD_MS = 160

/**
 * Drag to reorder. Grabbing an exercise by its grip turns the page into a short list with one line per exercise: the one
 * under the finger lifts, the others make room, and on letting go they all open again in their new places. The page
 * itself stays underneath, so the finger never loses what it grabbed.
 *
 * `head(id)`: the header of that exercise on the page, where its line comes from and goes back to.
 */
export function useSorter(props: { items: SortItem[]; head: (id: string) => Element | null | undefined; onMove: (from: number, to: number) => void }) {
  const now = useRef(props)
  now.current = props
  /** the one under the finger, with the list as it was when it was grabbed */
  const [held, setHeld] = useState<{ id: string; items: SortItem[] } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const d = useRef({ id: '', from: 0, to: 0, y: 0, grab: 0, top: 0, raf: 0, hold: 0, on: false })

  const rows = () => root.current!.querySelectorAll<HTMLElement>('.sort-row')
  /** the space the list has, between the bar at the top and the one at the bottom */
  const room = () => {
    const a = (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) + 12
    const b = innerHeight - 40
    const h = now.current.items.length * STEP - 8
    return { a, b, h, min: Math.min(a, b - h), max: Math.max(a, b - h) }
  }
  const headTop = (id: string) => {
    const r = now.current.head(id)?.getBoundingClientRect()
    return r ? r.top + r.height / 2 - ROW / 2 : 0
  }
  const place = (el: HTMLElement, y: number) => (el.style.transform = `translateY(${y}px)`)

  /** where everything goes for the finger's place */
  const lay = () => {
    const s = d.current
    const list = now.current.items
    const y = clamp(s.y - s.grab, s.top - STEP * 0.6, s.top + (list.length - 1) * STEP + STEP * 0.6)
    const to = clamp(Math.round((y - s.top) / STEP), 0, list.length - 1)
    if (to !== s.to) {
      s.to = to
      navigator.vibrate?.(8)
    }
    // the superset each one would be in if dropped here
    const after = list.map((x) => ({ id: x.id, ss: x.ss }))
    moveItem(after, s.from, to)
    rows().forEach((el, i) => {
      const at = i === s.from ? to : i > s.from && i <= to ? i - 1 : i < s.from && i >= to ? i + 1 : i
      place(el, i === s.from ? y : s.top + at * STEP)
      const ss = after[at].ss
      el.classList.toggle('in-ss', !!ss)
      el.classList.toggle('ss-top', !!ss && after[at - 1]?.ss !== ss)
      el.classList.toggle('ss-end', !!ss && after[at + 1]?.ss !== ss)
    })
  }
  /** a list longer than the screen moves on while the finger waits at an edge */
  const drift = () => {
    const s = d.current
    if (!s.on) return
    s.raf = requestAnimationFrame(drift)
    const { a, b, min, max } = room()
    const over = s.y < a + 40 ? a + 40 - s.y : s.y > b - 40 ? b - 40 - s.y : 0
    const top = clamp(s.top + clamp(over, -60, 60) * 0.16, min, max)
    if (over && top !== s.top) {
      s.top = top
      lay()
    }
  }

  const lift = () => {
    const s = d.current
    clearTimeout(s.hold)
    if (s.on) return
    s.on = true
    s.to = s.from
    const starts = now.current.items.map((x) => headTop(x.id))
    flushSync(() => setHeld({ id: s.id, items: now.current.items }))
    const { a, b, h, min, max } = room()
    // the one you grab stays under the finger, unless the list has room to show whole
    s.top = clamp(starts[s.from] - s.from * STEP, h <= b - a ? a : min, h <= b - a ? b - h : max)
    s.grab = s.y - starts[s.from]
    const el = root.current!
    const all = rows()
    all.forEach((row, i) => place(row, starts[i]))
    move(el, [{ opacity: 0 }, { opacity: 1 }], 170, EASE.out)
    el.getBoundingClientRect()
    el.classList.add('live')
    navigator.vibrate?.(12)
    lay()
    s.raf = requestAnimationFrame(drift)
  }

  const drop = (keep: boolean) => {
    const s = d.current
    clearTimeout(s.hold)
    if (!s.on) return
    s.on = false
    cancelAnimationFrame(s.raf)
    if (!keep) s.to = s.from
    const slot = s.top + s.to * STEP
    if (s.to !== s.from) flushSync(() => now.current.onMove(s.from, s.to))
    // the page opens again around the one that was moved
    pageBy(headTop(s.id) - slot)
    const el = root.current!
    const calm = reducedMotion()
    for (const row of rows()) {
      row.classList.remove('up')
      if (!calm) place(row, headTop(row.dataset.id!))
    }
    const bye = el.animate([{ opacity: 1 }, { opacity: 1, offset: calm ? 0 : 0.45 }, { opacity: 0 }], { duration: calm ? 150 : 280, easing: 'linear', fill: 'forwards' })
    bye.onfinish = () => setHeld(null)
  }

  // whatever happens to the page, nothing is left hanging
  useLayoutEffect(() => () => cancelAnimationFrame(d.current.raf), [])

  const grip = (id: string) => (
    <span
      class="grip"
      aria-hidden="true"
      onPointerDown={(e) => {
        if (held || (e.pointerType === 'mouse' && e.button !== 0)) return
        e.preventDefault()
        ;(document.activeElement as HTMLElement | null)?.blur?.()
        e.currentTarget.setPointerCapture(e.pointerId)
        const s = d.current
        Object.assign(s, { id, from: now.current.items.findIndex((x) => x.id === id), y: e.clientY, grab: e.clientY, on: false })
        clearTimeout(s.hold)
        s.hold = window.setTimeout(lift, HOLD_MS)
      }}
      onPointerMove={(e) => {
        const s = d.current
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const from = s.grab
        s.y = e.clientY
        if (s.on) lay()
        else if (Math.abs(s.y - from) > NUDGE) lift()
      }}
      onPointerUp={() => drop(true)}
      onPointerCancel={() => drop(false)}
      onTouchMove={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <GripVertical size={20} />
    </span>
  )

  const view =
    held &&
    createPortal(
      <div class="sorter" ref={root}>
        {held.items.map((x) => (
          <div key={x.id} data-id={x.id} class={`sort-row ${x.id === held.id ? 'up' : ''}`}>
            <div class="card">
              <Thumb ex={getEx(x.ex)} size={46} h={46} />
              <span class="grow">
                <strong>{exName(getEx(x.ex), settings.value.lang)}</strong>
                <small>{x.text}</small>
              </span>
              <GripVertical size={20} />
            </div>
          </div>
        ))}
      </div>,
      // under the bar at the top
      pageFrame(),
    )
  return { grip, view }
}
