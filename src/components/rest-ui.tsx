import { Plus } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { addRest, DEFAULT_REST, primeRestSound, rest, REST_CHOICES, restLabel, restLeft, restShare, setRestLength, stopRest } from '../lib/rest'
import { settings, updateSettings } from '../lib/state'
import { fmtDuration } from '../lib/units'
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

/** The rest countdown, in the floating bar in place of "Add exercises" (which becomes a round button). */
export function RestBar(props: { next: string | null; onAdd: () => void; onOpen: () => void }) {
  const r = rest.value!
  useTicker(!r.over)
  const left = restLeft(r)
  const share = r.over ? 1 : restShare(r)
  return (
    <div class="rest-row">
      <div class={`rest-pill glass ${r.over ? 'over' : ''}`}>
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
        </button>
      </div>
      <button class="glass-btn round" aria-label={tr('Add exercises')} onClick={props.onAdd}>
        <Plus size={22} />
      </button>
      <span class="sr-only" role="status">
        {r.over ? tr('Rest over') : ''}
      </span>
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
