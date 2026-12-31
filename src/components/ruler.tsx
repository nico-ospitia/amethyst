import { useEffect, useLayoutEffect, useMemo, useRef } from 'preact/hooks'
import { clamp, reducedMotion, smooth } from '../lib/motion'

/** Marks at each side of the needle that grow as they get to it. */
const NEAR = 5
/** Moving further than this (px) is dragging it, and not a tap. */
const SLOP = 5

interface Drag {
  id: number
  x: number
  from: number
  /** when it last moved, where to and how fast (px/ms) */
  t: number
  dx: number
  v: number
  on: boolean
}

/**
 * A ruler to say how much: it's dragged under its needle, goes on by itself when it's let go, and always stops on a mark.
 * A tap on a mark goes to it; so do the arrows of a keyboard.
 */
export function Ruler(props: {
  label: string
  min: number
  max: number
  value: number
  onChange: (v: number) => void
  /** the value in words, for a screen reader */
  say: (v: number) => string
  /** px between marks */
  gap?: number
  /** every how many marks there's a longer one, and the longest, with its number */
  mid?: number
  big?: number
  text?: (v: number) => string
}) {
  const { min, max, gap = 10, mid = 5, big = 10, text = String } = props
  const last = max - min
  const box = useRef<HTMLDivElement>(null)
  const tape = useRef<HTMLDivElement>(null)
  const tell = useRef(props.onChange)
  tell.current = props.onChange
  const s = useRef({ pos: clamp(Math.round(props.value) - min, 0, last), goal: 0, shown: Math.round(props.value), frame: 0, grown: [] as HTMLElement[], drag: null as Drag | null, dragged: false }).current

  const paint = () => {
    const el = tape.current
    if (!el) return
    el.style.transform = `translateX(${(-s.pos * gap).toFixed(2)}px)`
    for (const m of s.grown) m.style.removeProperty('--z')
    s.grown = []
    for (let i = Math.max(0, Math.floor(s.pos - NEAR)); i <= Math.min(last, s.pos + NEAR); i++) {
      const mark = el.children[i] as HTMLElement
      mark.style.setProperty('--z', smooth(0, 1, 1 - Math.abs(i - s.pos) / NEAR).toFixed(3))
      s.grown.push(mark)
    }
    const v = min + clamp(Math.round(s.pos), 0, last)
    if (v === s.shown) return
    s.shown = v
    tell.current(v)
  }
  const goTo = (goal: number) => {
    s.goal = clamp(Math.round(goal), 0, last)
    cancelAnimationFrame(s.frame)
    if (reducedMotion()) {
      s.pos = s.goal
      return paint()
    }
    let t = performance.now()
    const step = (now: number) => {
      s.pos += (s.goal - s.pos) * (1 - Math.exp(-Math.min(50, now - t) / 95))
      t = now
      if (Math.abs(s.goal - s.pos) < 0.02) s.pos = s.goal
      paint()
      if (s.pos !== s.goal) s.frame = requestAnimationFrame(step)
    }
    s.frame = requestAnimationFrame(step)
  }
  useLayoutEffect(() => {
    s.goal = s.pos
    paint()
  }, [])
  useEffect(() => () => cancelAnimationFrame(s.frame), [])

  const marks = useMemo(
    () => [
      ...Array.from({ length: last + 1 }, (_, i) => <i key={i} class={(min + i) % big ? ((min + i) % mid ? '' : 'mid') : 'big'} style={{ left: `${i * gap}px` }} />),
      ...Array.from({ length: last + 1 }, (_, i) => i)
        .filter((i) => (min + i) % big === 0)
        .map((i) => (
          <b key={`n${i}`} style={{ left: `${i * gap}px` }}>
            {text(min + i)}
          </b>
        )),
    ],
    [min, max, gap],
  )
  const letGo = (e: PointerEvent) => {
    const d = s.drag
    if (!d || d.id !== e.pointerId) return
    s.drag = null
    if (!d.on) return
    // the click that comes next isn't a tap on a mark
    s.dragged = true
    setTimeout(() => (s.dragged = false), 60)
    const thrown = performance.now() - d.t > 90 ? 0 : d.v
    goTo(s.pos - (thrown * 190) / gap)
  }
  return (
    <div
      ref={box}
      class="ruler"
      role="slider"
      tabIndex={0}
      aria-label={props.label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(props.value)}
      aria-valuetext={props.say(Math.round(props.value))}
      onPointerDown={(e) => {
        if (e.button) return
        cancelAnimationFrame(s.frame)
        s.drag = { id: e.pointerId, x: e.clientX, from: s.pos, t: performance.now(), dx: 0, v: 0, on: false }
      }}
      onPointerMove={(e) => {
        const d = s.drag
        if (!d || d.id !== e.pointerId) return
        const dx = e.clientX - d.x
        if (!d.on) {
          if (Math.abs(dx) < SLOP) return
          d.on = true
          box.current?.setPointerCapture(d.id)
        }
        const now = performance.now()
        d.v = 0.7 * ((dx - d.dx) / Math.max(1, now - d.t)) + 0.3 * d.v
        d.dx = dx
        d.t = now
        const p = d.from - dx / gap
        // past an end it gives less and less
        s.pos = p < 0 ? p * 0.3 : p > last ? last + (p - last) * 0.3 : p
        paint()
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onClick={(e) => {
        if (s.dragged) return
        const r = box.current!.getBoundingClientRect()
        goTo(s.pos + (e.clientX - r.left - r.width / 2) / gap)
      }}
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: big, PageDown: -big, Home: -last, End: last }[e.key]
        if (!by) return
        e.preventDefault()
        goTo(s.goal + by)
      }}
    >
      <div ref={tape} class="ruler-tape" aria-hidden="true">
        {marks}
      </div>
      <i class="ruler-needle" aria-hidden="true" />
    </div>
  )
}
