import { Plus } from 'lucide-preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { EASE, move } from '../lib/motion'
import { addRest, DEFAULT_REST, primeRestSound, rest, REST_CHOICES, restLabel, restLeft, restShare, setRestLength, stopRest } from '../lib/rest'
import { settings, updateSettings } from '../lib/state'
import { fmtDuration } from '../lib/units'
import { Tick } from './tick'
import { Segmented, Sheet, Toggle } from './ui'

/** Re-renders a few times a second while `on`. */
export function useTicker(on: boolean, ms = 250) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => document.visibilityState === 'visible' && tick((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [on, ms])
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
export function WorkoutDock(props: { resting: boolean; next: string | null; onAdd: () => void; onOpen: () => void }) {
  const r = props.resting ? rest.value : null
  const ref = useRef<HTMLDivElement>(null)
  const was = useRef<{ split: boolean; w: number; h: number; plus: number } | null>(null)
  useLayoutEffect(() => {
    const dock = ref.current!
    const [cap, plus] = ['.dock-cap', '.dock-plus'].map((q) => dock.querySelector<HTMLElement>(q)!)
    const now = { split: !!r, w: cap.offsetWidth, h: cap.offsetHeight, plus: leftIn(plus, dock) }
    const from = was.current
    was.current = now
    if (!from || from.split === now.split) return
    move(cap, [{ transform: `scale(${from.w / now.w}, ${from.h / now.h})` }, { transform: 'none' }], 340)
    move(plus, [{ transform: `translateX(${from.plus - now.plus}px)` }, { transform: 'none' }], 340)
    const [disc, face] = ['.dock-disc', '.dock-face'].map((q) => dock.querySelector(q))
    move(disc, [{ transform: `translateX(${from.plus - now.plus}px) scale(0.3)`, opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: 'none', opacity: 1 }], 340)
    move(face, [{ transform: 'translateY(8px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220, EASE.out, now.split ? 80 : 160)
  })
  return (
    <div class="dock" ref={ref}>
      {r ? (
        <>
          <RestPill next={props.next} onOpen={props.onOpen} />
          <button class="dock-add" aria-label={tr('Add exercises')} onClick={props.onAdd}>
            <span class="glass dock-disc" />
            <span class="dock-plus">
              <Plus size={22} />
            </span>
          </button>
        </>
      ) : (
        <button class="dock-idle" onClick={props.onAdd}>
          <span class="glass dock-cap" />
          <span class="dock-plus">
            <Plus size={20} />
          </span>
          <span class="dock-face">{tr('Add exercises')}</span>
        </button>
      )}
      <span class="sr-only" role="status">
        {r?.over ? tr('Rest over') : ''}
      </span>
    </div>
  )
}

function RestPill(props: { next: string | null; onOpen: () => void }) {
  const r = rest.value!
  useTicker(!r.over)
  const left = restLeft(r)
  const share = r.over ? 1 : restShare(r)
  return (
    <div class={`rest-pill ${r.over ? 'over' : ''}`}>
      <span class="glass dock-cap" />
      <div class="dock-face">
        <button class="rest-main" onClick={props.onOpen} aria-label={`${r.over ? tr('Rest over') : tr('Rest, {time} left', { time: fmtDuration(left) })}. ${tr('Rest timer options')}`}>
          <svg class="rest-ring" viewBox="0 0 36 36" aria-hidden="true">
            <circle cx="18" cy="18" r="15" pathLength={100} />
            <circle class="arc" cx="18" cy="18" r="15" pathLength={100} style={{ strokeDasharray: `${share * 100} 100` }} />
          </svg>
          <span class="rest-text" aria-hidden="true">
            <b class="tnum">{r.over ? tr('Rest over') : tr('Rest {time}', { time: fmtDuration(left) })}</b>
            {props.next && <span>{tr('Next: {what}', { what: props.next })}</span>}
          </span>
        </button>
        <button class="rest-skip" onClick={stopRest}>
          {r.over ? tr('OK') : tr('Skip')}
          <Tick leaves />
        </button>
      </div>
    </div>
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

export function RestSheet(props: { open: boolean; onClose: () => void }) {
  const r = rest.value
  useTicker(props.open && !!r && !r.over)
  const running = r && !r.over
  return (
    <Sheet open={props.open} onClose={props.onClose} title={tr('Rest timer')}>
      <div class="rest-sheet">
        {running ? (
          <>
            <div class="rest-big tnum" role="timer">
              {fmtDuration(restLeft(r))}
            </div>
            <div class="rest-adjust">
              <button class="btn btn-ghost" onClick={() => addRest(-15)}>
                −15 s
              </button>
              <button class="btn btn-ghost" onClick={() => addRest(15)}>
                +15 s
              </button>
              <button
                class="btn btn-tint"
                onClick={() => {
                  stopRest()
                  props.onClose()
                }}
              >
                {tr('Skip')}
              </button>
            </div>
          </>
        ) : (
          <p class="muted">{tr('No rest running. The next one starts when you tick a set.')}</p>
        )}
        <RestSettings />
        <p class="muted small-text">{tr('The timer never holds you up: log your next set whenever you\'re ready.')}</p>
      </div>
    </Sheet>
  )
}
