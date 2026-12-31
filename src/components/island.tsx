import { Check } from 'lucide-preact'
import type { RefObject } from 'preact'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { EASE, move } from '../lib/motion'
import { rest, restLeft, restShare } from '../lib/rest'
import { go } from '../lib/router'
import { activeSession } from '../lib/state'
import { fmtDuration } from '../lib/units'
import { workoutName } from '../lib/util'
import { Glint } from './glint'
import { useTicker } from './rest-ui'
import { tabsSmall } from './tabbar'

/** Plays the change from one shape to the next: the glass stretches, and what stays on it slides to its new place. */
function useMorph(ref: RefObject<HTMLElement | null>, key: string) {
  const was = useRef<{ key: string; x: number; y: number; w: number; h: number; at: Map<string, number> } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) {
      was.current = null
      return
    }
    const parts = [...el.querySelectorAll<HTMLElement>('[data-k]')]
    const now = { key, x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, at: new Map(parts.map((p) => [p.dataset.k!, p.offsetLeft])) }
    const from = was.current
    was.current = now
    if (from?.key === key) return
    if (!from) {
      move(el, [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 260)
      return
    }
    const [dx, dy] = [from.x - now.x, from.y - now.y]
    // up and down, along with the tabs (--draw)
    const [ms, ease] = dy ? [550, EASE.calm] : [380, EASE.out]
    move(el.querySelector('.isle-glass'), [{ transform: `translate(${dx}px, ${dy}px) scale(${from.w / now.w}, ${from.h / now.h})` }, { transform: 'none' }], ms, ease)
    for (const p of parts) {
      const x = from.at.get(p.dataset.k!)
      if (x == null) move(p, [{ transform: 'translateY(7px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220, EASE.out, 110)
      else move(p, [{ transform: `translate(${dx + x - now.at.get(p.dataset.k!)!}px, ${dy}px)` }, { transform: 'none' }], ms, ease)
    }
  })
}

/**
 * The workout in progress, floating over the other tabs. It's as small as what it says; when a rest starts it widens to
 * show how much is left, as a ring and a countdown, and when that runs out it pulses in green and goes back to the
 * workout's time. When the tabs draw in, it comes down beside them. A tap goes back to the workout.
 */
export function WorkoutIsland() {
  const s = activeSession.value
  const r = rest.value
  const phase = !r ? 'live' : r.over ? 'over' : 'rest'
  const ref = useRef<HTMLButtonElement>(null)
  useTicker(!!s)
  const inline = tabsSmall.value ? 'inline' : ''
  useMorph(ref, phase + inline)
  const before = useRef(phase)
  useEffect(() => {
    const ended = phase === 'over' && before.current === 'rest'
    before.current = phase
    if (!ended) return
    move(ref.current, [{ transform: 'none' }, { transform: 'scale(1.045)', offset: 0.32 }, { transform: 'none' }], 480, EASE.std)
    for (const wave of [0, 420]) move(ref.current!.querySelector('.isle-halo'), [{ transform: 'none', opacity: 0 }, { transform: 'none', opacity: 0.75, offset: 0.06 }, { transform: 'scale(1.07, 1.55)', opacity: 0 }], 900, EASE.out, wave)
  }, [phase])
  if (!s) return null
  return (
    <>
      <button ref={ref} class={`isle ${phase} ${inline}`} onClick={() => go('session', s.id)}>
        <span class="isle-halo" />
        <span class="glass isle-glass">
          <Glint />
        </span>
        <span class="isle-mark" data-k="mark" aria-hidden="true">
          <span class="pulse" />
          <svg viewBox="0 0 32 32">
            <circle class="isle-track" cx="16" cy="16" r="12.5" />
            <circle class="isle-ring" cx="16" cy="16" r="12.5" pathLength={1} style={{ strokeDashoffset: r && !r.over ? 1 - restShare(r) : 0 }} />
          </svg>
          <span class="isle-done">
            <Check size={16} strokeWidth={3.2} />
          </span>
        </span>
        {phase === 'over' ? (
          <span key="over" class="isle-name" data-k="over">
            {tr('Rest over')}
          </span>
        ) : (
          <span key="name" class="isle-name" data-k="name">
            {workoutName(s.name)}
          </span>
        )}
        {phase === 'live' && (
          <span key="time" class="isle-time tnum" data-k="time">
            {fmtDuration((Date.now() - s.start) / 1000)}
          </span>
        )}
        {phase === 'rest' && (
          <span key="left" class="isle-left tnum" data-k="left">
            <span class="sr-only">{tr('Rest {time}', { time: fmtDuration(restLeft(r!)) })}</span>
            <span aria-hidden="true">{fmtDuration(restLeft(r!))}</span>
          </span>
        )}
        <strong data-k="go">{tr('Resume')}</strong>
      </button>
      <span class="sr-only" role="status">
        {phase === 'over' ? tr('Rest over') : ''}
      </span>
    </>
  )
}
