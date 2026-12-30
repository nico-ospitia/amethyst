import type { ComponentChildren, RefObject } from 'preact'
import { createPortal } from 'preact/compat'
import { useEffect, useId, useLayoutEffect, useRef } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { clamp, EASE, move, reducedMotion } from '../lib/motion'

/** Let go faster than this (pixels per ms) and the sheet leaves, even before half way. */
const FLICK = 0.6

/**
 * Pulling a sheet down moves it with the finger: past half its height (or with a flick) it closes, otherwise it goes
 * back. It can be pulled from anywhere unless what's under the finger still has something above to scroll to.
 * Leaving is only a picture: the sheet is closed at once and what's behind can be used while it slides away.
 */
function usePullDown(ref: RefObject<HTMLDivElement | null>, open: boolean, onClose: () => void) {
  const close = useRef(onClose)
  close.current = onClose
  useLayoutEffect(() => {
    const wrap = ref.current
    if (!open || !wrap) return
    const [dim, sheet] = [...wrap.children] as HTMLElement[]
    /** where each scroller was, to put them back in the copy that slides away */
    const tops = new Map<Element, number>()
    let y = 0
    let v = 0
    let tall = 0
    let drag: { from: number; last: number; at: number } | null = null

    const put = (to: number) => {
      y = to
      // it gives a little when pulled up
      sheet.style.transform = to ? `translateY(${to < 0 ? -10 * (1 - Math.exp(to / 60)) : to}px)` : ''
      dim.style.opacity = to > 0 ? String(1 - clamp(to / tall)) : ''
    }
    const start = (at: number, time: number) => {
      tall = sheet.offsetHeight
      v = 0
      sheet.style.animation = dim.style.animation = 'none'
      drag = { from: at - y, last: at, at: time }
    }
    const follow = (at: number, time: number) => {
      if (!drag) return
      if (time > drag.at) v = v * 0.5 + ((at - drag.last) / (time - drag.at)) * 0.5
      drag.last = at
      drag.at = time
      put(at - drag.from)
    }
    const goBack = () => {
      const [t, o] = [sheet.style.transform, dim.style.opacity]
      put(0)
      if (t) move(sheet, [{ transform: t }, { transform: 'none' }], 300, 'cubic-bezier(0.3, 1.25, 0.5, 1)')
      if (o) move(dim, [{ opacity: o }, { opacity: 1 }], 200)
    }
    const drop = (time: number) => {
      if (!drag) return
      // a finger that stopped before letting go isn't a flick
      if (time - drag.at > 80) v = 0
      drag = null
      if (y > tall / 2 || (v > FLICK && y > 16)) {
        close.current()
        // one that doesn't close after all goes back to its place
        setTimeout(() => wrap.isConnected && !wrap.inert && !drag && goBack(), 60)
      } else goBack()
    }

    // Safari only hands over a gesture whose first touchmove is prevented, so it's decided there
    let first: { x: number; y: number; grip: boolean } | null = null
    const touchStart = (e: TouchEvent) => {
      const el = e.target as Element
      first = null
      if (e.touches.length > 1) return drop(Infinity)
      if (el.closest('input[type="range"], .own-drag')) return
      for (let n: Element | null = el; n && n !== wrap; n = n.parentElement) if (n.scrollTop > 0) return
      first = { x: e.touches[0].clientX, y: e.touches[0].clientY, grip: !!el.closest('.sheet-grip, .sheet-head') }
    }
    const touchMove = (e: TouchEvent) => {
      const t = e.touches[0]
      if (drag) {
        if (e.cancelable) e.preventDefault()
        return follow(t.clientY, e.timeStamp)
      }
      if (!first) return
      const [dx, dy] = [t.clientX - first.x, t.clientY - first.y]
      if (!dx && !dy) return
      if (Math.abs(dx) >= Math.abs(dy) || (dy < 0 && !first.grip) || !e.cancelable) return void (first = null)
      e.preventDefault()
      if (Math.abs(dy) < 5) return
      start(first.y + clamp(dy, -8, 8), e.timeStamp)
      follow(t.clientY, e.timeStamp)
    }
    const touchEnd = (e: TouchEvent) => {
      first = null
      drop(e.type === 'touchcancel' ? Infinity : e.timeStamp)
    }
    // with a mouse, by the grip and the title
    const mouseDown = (e: PointerEvent) => {
      const el = e.target as Element
      if (e.pointerType !== 'mouse' || e.button || !el.closest('.sheet-grip, .sheet-head') || el.closest('button')) return
      e.preventDefault()
      start(e.clientY, e.timeStamp)
      const go = (m: PointerEvent) => follow(m.clientY, m.timeStamp)
      const up = (m: PointerEvent) => {
        removeEventListener('pointermove', go)
        drop(m.timeStamp)
      }
      addEventListener('pointermove', go)
      addEventListener('pointerup', up, { once: true })
    }
    sheet.addEventListener('scroll', (e) => tops.set(e.target as Element, (e.target as Element).scrollTop), true)
    sheet.addEventListener('touchstart', touchStart, { passive: true })
    sheet.addEventListener('touchmove', touchMove, { passive: false })
    sheet.addEventListener('touchend', touchEnd)
    sheet.addEventListener('touchcancel', touchEnd)
    sheet.addEventListener('pointerdown', mouseDown)

    return () =>
      queueMicrotask(() => {
        // closed and gone from the page: back for a moment, as a picture, to slide away from where it was left
        if (wrap.isConnected) return
        wrap.inert = true
        wrap.setAttribute('aria-hidden', 'true')
        wrap.className = 'sheet-wrap sheet-leaving'
        sheet.classList.replace('sheet', 'sheet-gone')
        document.body.append(wrap)
        for (const [el, top] of tops) el.scrollTop = top
        const h = sheet.offsetHeight
        const ms = v > 0.3 ? clamp(((h - y) / Math.max(v, 1.4)) * 1.15, 120, 260) : 200
        const to = { duration: ms, fill: 'forwards' as const }
        if (reducedMotion()) wrap.animate([{ opacity: 1 }, { opacity: 0 }], { ...to, duration: 150 })
        else {
          sheet.animate([{ transform: `translateY(${y}px)` }, { transform: `translateY(${h + 24}px)` }], { ...to, easing: v > 0.3 ? 'cubic-bezier(0.2, 0.4, 0.4, 1)' : EASE.leave })
          dim.animate([{ opacity: dim.style.opacity || 1 }, { opacity: 0 }], to)
        }
        setTimeout(() => wrap.remove(), reducedMotion() ? 150 : ms)
      })
  }, [open])
}

/** A drawer that comes up from the bottom. Closes with its button, outside it, Escape, or pulling it down. */
export function Sheet(props: {
  open: boolean
  onClose: () => void
  title?: string
  /** its name, when the title isn't shown */
  label?: string
  children: ComponentChildren
  full?: boolean
  footer?: ComponentChildren
  class?: string
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  usePullDown(wrap, props.open, props.onClose)
  useEffect(() => {
    if (!props.open) return
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose()
    }
    document.addEventListener('keydown', onKey)
    requestAnimationFrame(() => {
      // Focus an explicit [autofocus] control, otherwise the dialog itself (no surprise keyboard on phones).
      const el = ref.current?.querySelector<HTMLElement>('[autofocus]') ?? ref.current
      el?.focus({ preventScroll: true })
    })
    return () => {
      document.removeEventListener('keydown', onKey)
      // unless something else has it by now
      const now = document.activeElement
      if (!now || now === document.body || ref.current?.contains(now)) prev?.focus?.({ preventScroll: true })
    }
  }, [props.open])
  if (!props.open) return null
  return createPortal(
    <div ref={wrap} class="sheet-wrap">
      <div class="sheet-dim" onClick={() => props.onClose()} />
      <div
        ref={ref}
        class={`sheet ${props.full ? 'sheet-full' : ''} ${props.class ?? ''}`}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.title ? titleId : undefined}
        aria-label={props.title ? undefined : props.label}
      >
        <div class="sheet-grip" aria-hidden="true" />
        {props.title && (
          <div class="sheet-head">
            <h2 id={titleId}>{props.title}</h2>
            <button class="btn-text" onClick={props.onClose}>
              {tr('Close')}
            </button>
          </div>
        )}
        <div class="sheet-body">{props.children}</div>
        {props.footer && <div class="sheet-foot">{props.footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
