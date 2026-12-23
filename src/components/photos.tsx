import { signal } from '@preact/signals'
import { Check, ExternalLink, Plus, X } from 'lucide-preact'
import { createPortal } from 'preact/compat'
import { useEffect, useRef, useState } from 'preact/hooks'
import { EQUIPMENT_LABEL, exAltName, exName, imgUrl, label, MUSCLE_LABEL } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { reducedMotion } from '../lib/motion'
import { moveOf } from '../lib/moves'
import { go } from '../lib/router'
import { settings } from '../lib/state'
import type { Exercise } from '../lib/types'
import { MovePlayer } from './move3d'

/**
 * The start and end photos of an exercise shown one after the other (1 s each), like a tiny animation.
 * Tap to pause; with reduced motion it starts paused and taps switch the photo. Until they load, the thumbnail
 * is there, out of focus. `big`: the one its page is about, which the thumbnail in the list grows into (flight.ts).
 */
export function PhotoPlayer({ ex, big }: { ex: Exercise; big?: boolean }) {
  const urls = ex.img ? [imgUrl(ex, '0')!, imgUrl(ex, '1')!] : []
  const [i, setI] = useState(0)
  const [paused, setPaused] = useState(reducedMotion)
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})
  const [missing, setMissing] = useState<Record<string, boolean>>({})
  const frames = urls.filter((u) => !missing[u])
  const ready = frames.length > 1 && frames.every((u) => loaded[u])
  useEffect(() => {
    if (paused || !ready) return
    const t = setInterval(() => setI((x) => (x + 1) % frames.length), 1000)
    return () => clearInterval(t)
  }, [paused, ready, frames.length])
  if (!urls.length) return null
  const cur = frames[i % Math.max(1, frames.length)]
  return (
    <button
      class={`player ${paused ? 'paused' : ''}`}
      data-photo={big ? ex.id : undefined}
      onClick={() => (paused && frames.length > 1 ? (setI((x) => (x + 1) % frames.length), setPaused(reducedMotion())) : setPaused(true))}
      aria-label={`${exName(ex, settings.value.lang)}: ${frames.length > 1 ? (i % 2 ? tr('end position') : tr('start position')) : tr('photo')}. ${paused ? tr('Tap to play') : tr('Tap to pause')}`}
    >
      <img class={`poster ${loaded[cur] ? 'off' : ''}`} src={imgUrl(ex, 't')} alt="" />
      {urls.map((u) =>
        missing[u] ? null : (
          <img
            key={u}
            src={u}
            alt=""
            decoding="async"
            class={u === cur && loaded[u] ? 'on' : ''}
            onLoad={() => setLoaded((l) => ({ ...l, [u]: true }))}
            onError={() => setMissing((m) => ({ ...m, [u]: true }))}
          />
        ),
      )}
      {frames.length > 1 && (
        <span class="player-steps" aria-hidden="true">
          <span class={i % 2 === 0 ? 'on' : ''}>{tr('Start')}</span>
          <span class={i % 2 === 1 ? 'on' : ''}>{tr('End')}</span>
          {paused && <span class="player-paused">{tr('Paused')}</span>}
        </span>
      )}
    </button>
  )
}

// ------------------------------------------------------------------ preview (long-press / tap on a thumbnail)
interface PreviewState {
  ex: Exercise
  /** picker: add/select this exercise */
  onPick?: () => void
  picked?: boolean
  /** show a link to the exercise page (library) */
  details?: boolean
}
export const preview = signal<PreviewState | null>(null)
export const openPreview = (p: PreviewState) => (preview.value = p)

export function PreviewLayer() {
  const p = preview.value
  const ref = useRef<HTMLDivElement>(null)
  /** a finger has landed on it since it opened */
  const touched = useRef(false)
  useEffect(() => {
    if (!p) return
    touched.current = false
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (preview.value = null)
    document.addEventListener('keydown', onKey)
    ref.current?.focus()
    return () => document.removeEventListener('keydown', onKey)
  }, [p?.ex.id])
  if (!p) return null
  const { ex } = p
  const lang = settings.value.lang
  const close = () => (preview.value = null)
  return createPortal(
    <div
      class="preview-wrap"
      onPointerDownCapture={() => (touched.current = true)}
      onClickCapture={(e) => {
        // letting go of the row that was held to open it isn't a tap on what's under the finger now
        if (e.detail && !touched.current) e.stopPropagation()
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div class="preview" role="dialog" aria-modal="true" aria-label={exName(ex, lang)} tabIndex={-1} ref={ref}>
        <button class="icon-btn preview-close" aria-label={tr('Close preview')} onClick={close}>
          <X size={22} />
        </button>
        {ex.img ? <PhotoPlayer ex={ex} /> : moveOf(ex) ? <MovePlayer ex={ex} /> : <div class="preview-nophoto">{tr('No photo for this exercise')}</div>}
        <div class="preview-body">
          <h2>{exName(ex, lang)}</h2>
          <p class="muted">{exAltName(ex, lang)}</p>
          <p class="small-text">
            {ex.pm.map((m) => label(MUSCLE_LABEL, m, lang)).join(', ')}
            {ex.eq.length ? ` · ${ex.eq.map((e) => label(EQUIPMENT_LABEL, e, lang)).join(', ')}` : ''}
          </p>
          <p class="small-text muted">{ex.sx ? tr('In Strava with this name.') : tr('Exported to Strava as {name}.', { name: ex.st })}</p>
          <div class="row-gap">
            {p.onPick && (
              <button
                class={`btn grow ${p.picked ? 'btn-ghost' : 'btn-primary'}`}
                onClick={() => {
                  p.onPick!()
                  close()
                }}
              >
                {p.picked ? (
                  <>
                    <Check size={18} /> {tr('Selected — remove')}
                  </>
                ) : (
                  <>
                    <Plus size={18} /> {tr('Select')}
                  </>
                )}
              </button>
            )}
            {p.details && (
              <button
                class="btn btn-ghost grow"
                onClick={() => {
                  close()
                  go('exercise', ex.id)
                }}
              >
                <ExternalLink size={18} /> {tr('Details & history')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/**
 * Long-press (≈0.4 s) like iOS: calls `onLong` and swallows the click that follows the release.
 * Movement over 10 px cancels, so scrolling a list never triggers it.
 */
export function useLongPress(onLong: () => void, ms = 420) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const clear = () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }
  return {
    onPointerDown: (e: PointerEvent) => {
      fired.current = false
      start.current = { x: e.clientX, y: e.clientY }
      clear()
      timer.current = setTimeout(() => {
        fired.current = true
        navigator.vibrate?.(10)
        onLong()
      }, ms)
    },
    onPointerMove: (e: PointerEvent) => {
      const s = start.current
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) clear()
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onPointerLeave: clear,
    onContextMenu: (e: Event) => e.preventDefault(),
    onClickCapture: (e: Event) => {
      if (fired.current) {
        e.preventDefault()
        e.stopPropagation()
        fired.current = false
      }
    },
  }
}
