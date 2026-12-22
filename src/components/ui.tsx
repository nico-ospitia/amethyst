import { signal } from '@preact/signals'
import { ChevronLeft, Info } from 'lucide-preact'
import type { ComponentChildren, JSX } from 'preact'
import { createPortal } from 'preact/compat'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { back, type Route } from '../lib/router'

// ------------------------------------------------------------------ toasts
export interface Toast {
  id: number
  text: string
  kind?: 'info' | 'record' | 'error'
  action?: { label: string; run: () => void }
}
export const toasts = signal<Toast[]>([])
let toastId = 0
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action'], ms = 3200): void {
  const t = { id: ++toastId, text, kind, action }
  toasts.value = [...toasts.value.slice(-2), t]
  setTimeout(() => (toasts.value = toasts.value.filter((x) => x.id !== t.id)), ms)
}

export function Toasts() {
  return (
    <div class="toasts" role="status" aria-live="polite">
      {toasts.value.map((t) => (
        <div key={t.id} class={`toast toast-${t.kind ?? 'info'}`}>
          <span>{t.text}</span>
          {t.action && (
            <button
              class="toast-action"
              onClick={() => {
                t.action!.run()
                toasts.value = toasts.value.filter((x) => x.id !== t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ sheet (bottom drawer)
export function Sheet(props: {
  open: boolean
  onClose: () => void
  title?: string
  children: ComponentChildren
  full?: boolean
  footer?: ComponentChildren
  class?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  useEffect(() => {
    if (!props.open) return
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onClose()
    }
    document.addEventListener('keydown', onKey)
    document.documentElement.classList.add('locked')
    requestAnimationFrame(() => {
      // Focus an explicit [autofocus] control, otherwise the dialog itself (no surprise keyboard on phones).
      const el = ref.current?.querySelector<HTMLElement>('[autofocus]') ?? ref.current
      el?.focus({ preventScroll: true })
    })
    return () => {
      document.removeEventListener('keydown', onKey)
      if (!document.querySelector('.sheet')) document.documentElement.classList.remove('locked')
      prev?.focus?.({ preventScroll: true })
    }
  }, [props.open])
  if (!props.open) return null
  return createPortal(
    <div class="sheet-wrap" onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <div
        ref={ref}
        class={`sheet ${props.full ? 'sheet-full' : ''} ${props.class ?? ''}`}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={props.title ? titleId : undefined}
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

// ------------------------------------------------------------------ confirm / action menus
interface ConfirmState {
  title: string
  body?: string
  ok: string
  /** null: a message with only the OK button */
  cancel: string | null
  danger?: boolean
  /** the cancel button is the main one (for "are you sure?" nudges) */
  preferCancel?: boolean
  resolve: (v: boolean) => void
}
const confirmState = signal<ConfirmState | null>(null)

/** Ask before doing something: true for OK, false for Cancel or closing the sheet. */
export function confirm(title: string, opts: { body?: string; ok?: string; cancel?: string; danger?: boolean; preferCancel?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    confirmState.value = { title, body: opts.body, ok: opts.ok ?? tr('OK'), cancel: opts.cancel ?? tr('Cancel'), danger: opts.danger, preferCancel: opts.preferCancel, resolve }
  })
}

/** A message with a single button; resolves when it's closed. */
export function notice(title: string, opts: { body?: string; ok?: string } = {}): Promise<void> {
  return new Promise((resolve) => {
    confirmState.value = { title, body: opts.body, ok: opts.ok ?? tr('OK'), cancel: null, resolve: () => resolve() }
  })
}

export interface MenuItem {
  label: string
  icon?: JSX.Element
  danger?: boolean
  run: () => void
  hint?: string
}
const menuState = signal<{ title?: string; items: MenuItem[] } | null>(null)
export const openMenu = (items: MenuItem[], title?: string) => (menuState.value = { items, title })

export function Dialogs() {
  const c = confirmState.value
  const m = menuState.value
  const close = (v: boolean) => {
    c?.resolve(v)
    confirmState.value = null
  }
  return (
    <>
      <Sheet open={!!c} onClose={() => close(false)}>
        {c && (
          <div class="confirm">
            <h2>{c.title}</h2>
            {c.body && <p class="muted">{c.body}</p>}
            <div class="row-gap">
              {c.cancel != null && (
                <button class={`btn grow ${c.preferCancel ? 'btn-primary' : 'btn-ghost'}`} onClick={() => close(false)} autofocus={c.preferCancel}>
                  {c.cancel}
                </button>
              )}
              <button
                class={`btn grow ${c.danger ? 'btn-danger' : c.preferCancel ? 'btn-ghost' : 'btn-primary'}`}
                onClick={() => close(true)}
                autofocus={!c.preferCancel}
              >
                {c.ok}
              </button>
            </div>
          </div>
        )}
      </Sheet>
      <Sheet open={!!m} onClose={() => (menuState.value = null)} title={m?.title}>
        {m && (
          <ul class="menu">
            {m.items.map((it) => (
              <li key={it.label}>
                <button
                  class={`menu-item ${it.danger ? 'danger' : ''}`}
                  onClick={() => {
                    menuState.value = null
                    it.run()
                  }}
                >
                  {it.icon}
                  <span class="grow">
                    {it.label}
                    {it.hint && <small class="muted block">{it.hint}</small>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  )
}

// ------------------------------------------------------------------ layout bits
/** False until the element first shows up on screen (at least `share` of it): charts wait for you to get to them. */
export function useSeen(ref: { current: Element | null }, share = 0.35): boolean {
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (seen || !ref.current) return
    const io = new IntersectionObserver((list) => list.some((e) => e.isIntersecting) && setSeen(true), { threshold: share })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [seen])
  return seen
}

/** true once the page has scrolled past `y` pixels */
export function useScrolled(y = 24) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.scrollY > y)
  useEffect(() => {
    const check = () => setOn(window.scrollY > y)
    check()
    window.addEventListener('scroll', check, { passive: true })
    return () => window.removeEventListener('scroll', check)
  }, [y])
  return on
}

/**
 * Top bar with round glass buttons. `large`: an iOS large title under the bar (tab screens);
 * the bar shows a small copy of the title once the large one scrolls under it.
 */
export function TopBar(props: {
  title: ComponentChildren
  back?: Route['name'] | true
  right?: ComponentChildren
  sub?: ComponentChildren
  large?: boolean
  /** a small line above the large title */
  kicker?: ComponentChildren
}) {
  const stuck = useScrolled(props.large ? 34 : 4)
  const backBtn = props.back && (
    <button class="icon-btn" aria-label={tr('Back')} onClick={() => back(props.back === true ? 'workout' : props.back)}>
      <ChevronLeft size={24} />
    </button>
  )
  if (props.large)
    return (
      <>
        <header class={`topbar compact ${stuck ? 'stuck' : ''}`}>
          {backBtn}
          <div class="topbar-title" aria-hidden="true">
            <span class="topbar-mini">{props.title}</span>
          </div>
          {props.right}
        </header>
        <div class="large-title">
          {props.kicker && <p class="kicker">{props.kicker}</p>}
          <h1>{props.title}</h1>
          {props.sub && <p class="topbar-sub">{props.sub}</p>}
        </div>
      </>
    )
  return (
    <header class={`topbar ${stuck ? 'stuck' : ''}`}>
      {backBtn}
      <div class="topbar-title grow">
        <h1>{props.title}</h1>
        {props.sub && <div class="topbar-sub">{props.sub}</div>}
      </div>
      {props.right}
    </header>
  )
}

export function Segmented<T extends string>(props: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  label: string
  small?: boolean
  /** fills the row, every option the same width */
  wide?: boolean
}) {
  // the thumb slides to the picked option, whatever its width
  const ref = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  useLayoutEffect(() => {
    const box = ref.current
    const on = box?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (!box || !on) return
    if (!first.current) box.dataset.slides = ''
    first.current = false
    const place = () => {
      box.style.setProperty('--x', `${on.offsetLeft}px`)
      box.style.setProperty('--w', `${on.offsetWidth}px`)
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(on)
    return () => ro.disconnect()
  }, [props.value, props.options.map((o) => o.label).join()])
  return (
    <div ref={ref} class={`segmented ${props.small ? 'seg-small' : ''} ${props.wide ? 'seg-wide' : ''}`} role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          class={props.value === o.value ? 'on' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Chip(props: { on?: boolean; onClick?: () => void; children: ComponentChildren; count?: number }) {
  return (
    <button class={`chip ${props.on ? 'on' : ''}`} aria-pressed={props.on} onClick={props.onClick}>
      {props.children}
      {props.count ? <span class="chip-count">{props.count}</span> : null}
    </button>
  )
}

export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label class="toggle-row">
      <span class="grow">
        {props.label}
        {props.hint && <small class="muted block">{props.hint}</small>}
      </span>
      <input type="checkbox" role="switch" checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)} />
      <span class="switch" aria-hidden="true" />
    </label>
  )
}

/**
 * A card's heading with an ⓘ button: the explanation stays out of the way and opens under the heading when asked for.
 */
export function InfoHeading(props: { title: string; children: ComponentChildren }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <>
      <div class="info-head">
        <h2>{props.title}</h2>
        <button class={`info-btn ${open ? 'on' : ''}`} aria-expanded={open} aria-controls={id} aria-label={tr('About “{title}”', { title: props.title })} onClick={() => setOpen(!open)}>
          <Info size={18} aria-hidden="true" />
        </button>
      </div>
      <p id={id} class="info-note small-text" hidden={!open}>
        {props.children}
      </p>
    </>
  )
}

export function Stat(props: { label: string; value: ComponentChildren; delta?: ComponentChildren; unit?: string }) {
  return (
    <div class="stat">
      <div class="stat-label">{props.label}</div>
      <div class="stat-value">
        {props.value}
        {props.unit && <span class="stat-unit">{props.unit}</span>}
      </div>
      {props.delta && <div class="stat-delta">{props.delta}</div>}
    </div>
  )
}

export function Empty(props: { title: string; children?: ComponentChildren; icon?: JSX.Element }) {
  return (
    <div class="empty">
      {props.icon}
      <h3>{props.title}</h3>
      {props.children && <div class="muted">{props.children}</div>}
    </div>
  )
}
