import { signal } from '@preact/signals'
import { ChevronDown, ChevronLeft, Info } from 'lucide-preact'
import type { ComponentChildren, JSX } from 'preact'
import { createPortal } from 'preact/compat'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { geodeSwitch, type GeodeSwitch } from '../lib/geode-switch'
import { tr } from '../lib/i18n'
import { onPageScroll, pageTop } from '../lib/page'
import { back, type Route } from '../lib/router'
import { Glint } from './glint'
import { Sheet } from './sheet'
import { Tick } from './tick'

export { Sheet }

// ------------------------------------------------------------------ toasts
export interface Toast {
  id: number
  text: string
  kind?: 'info' | 'error'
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
  /** the OK is a moment to feel (tick.tsx) */
  tick?: boolean
  resolve: (v: boolean) => void
}
const confirmState = signal<ConfirmState | null>(null)

/** Ask before doing something: true for OK, false for Cancel or closing the sheet. */
export function confirm(title: string, opts: { body?: string; ok?: string; cancel?: string; danger?: boolean; preferCancel?: boolean; tick?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    confirmState.value = { ...opts, title, ok: opts.ok ?? tr('OK'), cancel: opts.cancel ?? tr('Cancel'), resolve }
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
                {c.tick && <Tick leaves />}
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
  const [on, setOn] = useState(() => pageTop() > y)
  useEffect(() => {
    const check = () => setOn(pageTop() > y)
    check()
    return onPageScroll(check)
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
      <Glint />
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
        {/* with nothing at the left of the button, the title goes next to it */}
        <div class={`large-title ${!props.back && props.right ? 'beside' : ''}`}>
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

/** A button that floats over the bottom of a screen without tabs. */
export const FloatBar = (props: { children: ComponentChildren }) => createPortal(<div class="float-bar">{props.children}</div>, document.body)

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

/** A pill with what's picked. A tap opens the phone's own menu with the rest. */
export function Pick<T extends string>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; on?: boolean }) {
  return (
    <span class={`pick ${props.on ? 'on' : ''}`}>
      <span>{props.options.find((o) => o.value === props.value)?.label}</span>
      <ChevronDown size={17} aria-hidden="true" />
      <select
        aria-label={props.label}
        value={props.value}
        onChange={(e) => {
          const v = e.currentTarget.value as T
          // back to what it was until it's changed: whoever asks first can be told no
          e.currentTarget.value = props.value
          props.onChange(v)
        }}
      >
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </span>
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

/** The ⓘ next to a name, and the explanation it opens, which stays out of the way until asked for. */
function useInfo(title: string, text: ComponentChildren) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return {
    button: (
      <button
        type="button"
        class={`info-btn ${open ? 'on' : ''}`}
        aria-expanded={open}
        aria-controls={id}
        aria-label={tr('About “{title}”', { title })}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          // inside a switch's label, it isn't a tap on the switch
          e.preventDefault()
          setOpen(!open)
        }}
      >
        <Info size={18} aria-hidden="true" />
      </button>
    ),
    note: (
      <p id={id} class="info-note small-text" hidden={!open}>
        {text}
      </p>
    ),
  }
}

/**
 * A switch: a rock that opens into a geode (geode-switch.ts). Its box is Safari's own switch (hidden under ours), so it
 * also gives the native tap on an iPhone. What it does goes under its name (`hint`) or behind an ⓘ (`info`).
 */
export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; info?: string }) {
  const info = useInfo(props.label, props.info)
  // a label is for the first control in it, which would be the ⓘ
  const id = useId()
  const canvas = useRef<HTMLCanvasElement>(null)
  const geode = useRef<GeodeSwitch | null>(null)
  useLayoutEffect(() => {
    const it = (geode.current = geodeSwitch(canvas.current!, props.checked))
    return it.stop
  }, [])
  useLayoutEffect(() => geode.current!.aim(props.checked, false), [props.checked])
  // :active comes late, or not at all with a quick tap
  const hold = (on: boolean) => () => geode.current!.aim(props.checked, on)
  return (
    <>
      <label class="toggle-row" for={id} onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerCancel={hold(false)} onPointerLeave={hold(false)}>
        <span class="grow">
          {props.label}
          {props.info && info.button}
          {props.hint && <small class="muted block">{props.hint}</small>}
        </span>
        <input id={id} type="checkbox" role="switch" {...{ switch: true }} aria-label={props.info && props.label} checked={props.checked} onChange={(e) => props.onChange(e.currentTarget.checked)} />
        <span class="switch" aria-hidden="true">
          <canvas ref={canvas} />
        </span>
      </label>
      {props.info && info.note}
    </>
  )
}

/** A card's heading with an ⓘ: the explanation opens under it. */
export function InfoHeading(props: { title: string; children: ComponentChildren }) {
  const info = useInfo(props.title, props.children)
  return (
    <>
      <div class="info-head">
        <h2>{props.title}</h2>
        {info.button}
      </div>
      {info.note}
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
