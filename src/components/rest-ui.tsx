import { Check, Plus, SkipForward } from 'lucide-preact'
import type { RefObject } from 'preact'
import { createPortal } from 'preact/compat'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { type Box, liquid } from '../lib/liquid'
import { clamp, EASE, lerp, move, reducedMotion } from '../lib/motion'
import { addRest, DEFAULT_REST, primeRestSound, type Rest, rest, REST_CHOICES, restLabel, restLeft, restShare, setRestLength, stopRest } from '../lib/rest'
import { settings, updateSettings } from '../lib/state'
import { fmtDuration } from '../lib/units'
import { Glint } from './glint'
import { Tick } from './tick'
import { Segmented, Toggle } from './ui'

/** What you do after this rest: which exercise, which set, and with how much. */
export interface UpNext {
  name: string
  set: string
  load: string
}

/** Re-renders a few times a second while `on`. */
export function useTicker(on: boolean, ms = 250) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => document.visibilityState === 'visible' && tick((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [on, ms])
}

/** Calls `paint` before each frame while `on`; it says whether something moves fast, otherwise every other frame is enough. */
function useFrames(on: boolean, paint: (t: number, dt: number) => boolean) {
  const last = useRef(paint)
  last.current = paint
  useLayoutEffect(() => {
    if (!on) return
    let raf = 0
    let was = performance.now()
    let fast = true
    let odd = false
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      odd = !odd
      if (!fast && odd) return
      const dt = Math.min(0.06, Math.max(0, now - was) / 1000)
      was = now
      fast = last.current(now / 1000, dt)
    }
    // the first one at once: nothing shows up half drawn
    fast = last.current(was / 1000, 0)
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [on])
}

/** The liquid left in the timer, shared by the bar and the whole screen: it runs after the real time with some weight of its own. */
const tank = { of: 0, over: false, p: 0, slosh: 0 }
/** Moves the liquid on by `dt` seconds and gives how much is left; true when it's still settling. */
function pour(r: Rest, dt: number): boolean {
  // over: a little past the brim, so the waves end up out of sight
  const to = r.over ? 1.05 : restShare(r)
  if (tank.of !== r.start || tank.over !== !!r.over) {
    // a rest that starts fills the bar; one that ends fills it again, in green
    const fresh = Date.now() - r.start < 1500 || !!r.over
    Object.assign(tank, { of: r.start, over: !!r.over, p: fresh ? 0 : to, slosh: fresh ? 5 : 0 })
  }
  if (reducedMotion()) {
    tank.p = to
    tank.slosh = 0
    return false
  }
  tank.p += (to - tank.p) * (1 - Math.exp(-dt * 9))
  tank.slosh *= Math.exp(-dt * 1.7)
  return Math.abs(to - tank.p) > 0.004 || tank.slosh > 0.6
}
/** ±15 s: the liquid goes up or down, and swings. */
function shift(secs: number) {
  addRest(secs)
  tank.slosh = 11
}

/** Where something is inside `root`, whatever is moving it. */
const leftIn = (el: HTMLElement, root: HTMLElement) => {
  let x = el.offsetLeft
  for (let p = el.offsetParent as HTMLElement | null; p && p !== root; p = p.offsetParent as HTMLElement | null) x += p.offsetLeft
  return x
}

/**
 * The bar at the bottom of a workout: "Add exercises", and while you rest the countdown. Ticking a set splits it in
 * two: the capsule gives way and its + becomes a button of its own; when the rest is over they join again.
 */
export function WorkoutDock(props: { resting: boolean; next: UpNext | null; onAdd: () => void }) {
  const r = props.resting ? rest.value : null
  const ref = useRef<HTMLDivElement>(null)
  const was = useRef<{ split: boolean; w: number; h: number; plus: number } | null>(null)
  const [big, setBig] = useState(false)
  useLayoutEffect(() => {
    const dock = ref.current!
    const [cap, plus] = ['.dock-cap', '.dock-plus'].map((q) => dock.querySelector<HTMLElement>(q)!)
    const now = { split: !!r, w: cap.offsetWidth, h: cap.offsetHeight, plus: leftIn(plus, dock) }
    const from = was.current
    was.current = now
    if (!from || from.split === now.split) return
    move(cap, [{ transform: `scale(${from.w / now.w}, ${from.h / now.h})` }, { transform: 'none' }], 340)
    move(plus, [{ transform: `translateX(${from.plus - now.plus}px)` }, { transform: 'none' }], 340)
    move(dock.querySelector('.dock-disc'), [{ transform: `translateX(${from.plus - now.plus}px) scale(0.3)`, opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }], 340)
    for (const f of dock.querySelectorAll('.dock-face')) move(f, [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220, EASE.out, now.split ? 80 : 160)
  })
  useEffect(() => {
    if (!r) setBig(false)
  }, [!r])
  return (
    <div class="dock" ref={ref}>
      {r ? (
        <>
          <RestPill next={props.next} onOpen={() => setBig(true)} />
          <button class="dock-add" aria-label={tr('Add exercises')} onClick={props.onAdd}>
            <span class="glass dock-disc" />
            <span class="dock-plus">
              <Plus size={22} />
            </span>
          </button>
        </>
      ) : (
        <button class="dock-idle" onClick={props.onAdd}>
          <span class="glass dock-cap">
            <Glint />
          </span>
          <span class="dock-plus">
            <Plus size={20} />
          </span>
          <span class="dock-face">{tr('Add exercises')}</span>
        </button>
      )}
      <RestScreen open={big && !!r} next={props.next} bar={ref} onClose={() => setBig(false)} />
      <span class="sr-only" role="status">
        {r?.over ? tr('Rest over') : ''}
      </span>
    </div>
  )
}

/** Each second of the last ten gives a small beat. */
function useBeats(root: RefObject<HTMLElement | null>, left: number) {
  useLayoutEffect(() => {
    if (left > 0 && left <= 10) for (const el of root.current?.querySelectorAll('.rest-time') ?? []) move(el, [{ transform: 'scale(1.13)' }, { transform: 'none' }], 420)
  }, [left])
}

/** The countdown in the bar: it drains, and says what's next. Written twice, dry and under the liquid. */
function RestPill(props: { next: UpNext | null; onOpen: () => void }) {
  const r = rest.value!
  const n = props.next
  const ref = useRef<HTMLDivElement>(null)
  const wet = useRef<HTMLSpanElement>(null)
  useTicker(!r.over)
  useFrames(true, (t, dt) => {
    const [el, now] = [wet.current, rest.value]
    if (!el || !now) return false
    const settling = pour(now, dt)
    el.style.clipPath = liquid({ x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight }, tank.p, 0, reducedMotion() ? 0 : 1.6 + tank.slosh * 0.35, t)
    return settling
  })
  const left = restLeft(r)
  useBeats(ref, left)
  const face = (
    <span class="rest-face dock-face">
      <b class="rest-time tnum">{fmtDuration(left)}</b>
      {n && (
        <span class="rest-next">
          <strong class={n.name.length > 34 ? 'tight' : ''}>{n.name}</strong>
          <span>{[n.set, n.load].filter(Boolean).join(' · ')}</span>
        </span>
      )}
    </span>
  )
  const says = [r.over ? tr('Rest over') : tr('Rest, {time} left', { time: fmtDuration(left) }), n && tr('Next: {what}', { what: [n.name, n.set, n.load].filter(Boolean).join(', ') })]
  return (
    <div class={`rest-pill ${r.over ? 'over' : ''}`} ref={ref}>
      <div class="glass dock-cap" aria-hidden="true">
        {face}
        <span class="rest-wet" ref={wet}>
          {face}
        </span>
      </div>
      <button class="rest-main" onClick={props.onOpen} aria-label={`${says.filter(Boolean).join('. ')}. ${tr('Show it large')}`} />
      <button class="rest-skip dock-face" onClick={stopRest} aria-label={r.over ? tr('OK') : tr('Skip')}>
        {r.over ? <Check size={20} strokeWidth={2.6} /> : <SkipForward size={19} fill="currentColor" />}
        <Tick leaves />
      </button>
    </div>
  )
}

/**
 * The rest on the whole screen, to read it from the bench: the bar grows until it fills it, and the liquid turns to
 * drain from the top. A tap anywhere takes it back to the bar.
 */
function RestScreen(props: { open: boolean; next: UpNext | null; bar: RefObject<HTMLDivElement | null>; onClose: () => void }) {
  const [on, setOn] = useState(false)
  const shown = props.open || on
  const ref = useRef<HTMLDivElement>(null)
  const wet = useRef<HTMLDivElement>(null)
  /** 0 in the bar, 1 on the whole screen */
  const k = useRef(0)
  const turn = useRef(0)
  /** what it said last, while it goes away */
  const last = useRef<{ r: Rest; next: UpNext | null } | null>(null)
  if (props.open && rest.value) last.current = { r: rest.value, next: props.next }
  const close = useRef(props.onClose)
  close.current = props.onClose
  useTicker(props.open && !last.current?.r.over)

  useFrames(shown, (t, dt) => {
    const [el, liq, cap] = [ref.current, wet.current, props.bar.current?.querySelector('.dock-cap')]
    if (!el || !liq || !cap || !last.current) return false
    const calm = reducedMotion()
    k.current = clamp(k.current + (props.open ? dt / 0.38 : -dt / 0.26))
    if (calm) k.current = props.open ? 1 : 0
    if (!props.open && k.current <= 0) setOn(false)
    const e = 1 - (1 - k.current) ** 3
    const from = cap.getBoundingClientRect()
    const box: Box = { x: lerp(from.x, 0, e), y: lerp(from.y, 0, e), w: lerp(from.width, innerWidth, e), h: lerp(from.height, innerHeight, e) }
    // on the whole screen it isn't clipped at all: the corners of the phone are not ours
    el.style.clipPath = e < 1 ? `inset(${box.y}px ${innerWidth - box.x - box.w}px ${innerHeight - box.y - box.h}px ${box.x}px round ${lerp(from.height / 2, 44, e)}px)` : ''
    el.style.opacity = calm ? '' : String(clamp(k.current * 5))
    const settling = props.open && rest.value ? pour(rest.value, dt) : false
    turn.current = calm ? 1 : turn.current + ((props.open ? 1 : 0) - turn.current) * (1 - Math.exp(-dt * 9))
    liq.style.clipPath = liquid(box, tank.p, turn.current, calm ? 0 : lerp(1.6, 4.5, turn.current) + tank.slosh, t)
    return settling || k.current < 1 || turn.current < 0.99
  })
  useLayoutEffect(() => {
    if (!props.open) return
    k.current = turn.current = 0
    tank.slosh = Math.max(tank.slosh, 7)
    setOn(true)
    const el = ref.current!
    for (const f of el.querySelectorAll('.rest-big')) move(f, [{ transform: 'scale(0.72)', opacity: 0 }, { opacity: 1, offset: 0.6 }, { transform: 'none', opacity: 1 }], 380, EASE.out, 40)
    move(el.querySelector('.rest-acts'), [{ transform: 'translateY(20px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300, EASE.out, 120)
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close.current()
    addEventListener('keydown', onKey)
    document.documentElement.classList.add('locked')
    el.focus({ preventScroll: true })
    return () => {
      removeEventListener('keydown', onKey)
      document.documentElement.classList.remove('locked')
      prev?.focus?.({ preventScroll: true })
    }
  }, [props.open])

  const left = last.current ? restLeft(last.current.r) : 0
  useBeats(ref, props.open ? left : 0)
  if (!shown || !last.current) return null
  const { r, next: n } = last.current
  const face = (
    <div class="rest-big" aria-hidden="true">
      <span class="rest-label">{r.over ? tr('Rest over') : tr('Rest')}</span>
      <b class={`rest-time tnum ${left >= 600 ? 'long' : ''}`}>{fmtDuration(left)}</b>
      {n && (
        <>
          <span class="rest-label">{tr('Next')}</span>
          <strong>{n.name}</strong>
          <span class="rest-set">{n.set}</span>
          {n.load && <em>{n.load}</em>}
        </>
      )}
    </div>
  )
  return createPortal(
    <div ref={ref} class={`rest-screen ${r.over ? 'over' : ''} ${props.open ? '' : 'leaving'}`} role="dialog" aria-modal="true" aria-label={tr('Rest timer')} aria-hidden={!props.open} tabIndex={-1} onClick={props.onClose}>
      {face}
      <div class="rest-wet" ref={wet}>
        {face}
      </div>
      <p class="sr-only">{[r.over ? tr('Rest over') : tr('Rest, {time} left', { time: fmtDuration(left) }), n && tr('Next: {what}', { what: [n.name, n.set, n.load].filter(Boolean).join(', ') })].filter(Boolean).join('. ')}</p>
      <div class="rest-acts" onClick={(e) => e.stopPropagation()}>
        {!r.over && (
          <>
            <button class="glass" onClick={() => shift(-15)}>
              −15 s
            </button>
            <button class="glass" onClick={() => shift(15)}>
              +15 s
            </button>
            <button class="glass" onClick={stopRest}>
              {tr('Skip')}
              <Tick leaves />
            </button>
          </>
        )}
        <button class="glass rest-close" onClick={props.onClose}>
          {tr('Close')}
        </button>
      </div>
    </div>,
    document.body,
  )
}

const restOptions = () => REST_CHOICES.map((v) => ({ value: String(v), label: restLabel(v) }))

/** Rest length and sound, for Settings and the rest sheet; a new length also applies to the rest in progress. */
export function RestSettings() {
  const st = settings.value
  const secs = st.restSecs ?? DEFAULT_REST
  return (
    <>
      <div class="setting">
        <span>{tr('Rest timer after each set')}</span>
        <Segmented
          label={tr('Rest timer after each set')}
          small
          value={String(secs)}
          options={restOptions()}
          onChange={(v) => {
            const n = Number(v)
            void updateSettings({ restSecs: n })
            if (n) setRestLength(n)
            else stopRest()
          }}
        />
      </div>
      {secs > 0 && (
        <Toggle
          label={tr('Sound when rest is over')}
          hint={tr('A short chime; your music keeps playing')}
          checked={st.restSound !== false}
          onChange={(v) => {
            if (v) primeRestSound()
            void updateSettings({ restSound: v })
          }}
        />
      )}
    </>
  )
}
