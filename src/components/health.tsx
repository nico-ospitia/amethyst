import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { type Sex, type Zone, zoneFrom, zoneOf } from '../lib/health'
import { tr } from '../lib/i18n'
import { settings, updateSettings } from '../lib/state'
import { sexOptions, useHeightInput } from './profile'
import { Segmented, Sheet } from './ui'

const CM_PER_IN = 2.54

/** "178 cm" or "5′10″" */
export function fmtHeight(cm: number, units: 'metric' | 'imperial'): string {
  if (units === 'metric') return `${Math.round(cm)} cm`
  const inches = Math.round(cm / CM_PER_IN)
  return `${Math.floor(inches / 12)}′${inches % 12}″`
}

/**
 * Where a value falls among coloured zones: a track split by zone, a marker at the value, the zone's
 * name underneath. `domain` is the stretch of the scale that is drawn.
 */
export function RangeBar(props: {
  title: string
  value: number
  fmt: (v: number) => string
  zones: Zone[]
  domain: [number, number]
  tickFmt?: (v: number) => string
  /** under the zone name, e.g. the healthy weight for your height */
  detail?: ComponentChildren
}) {
  const [lo, hi] = props.domain
  const pos = (v: number) => ((Math.min(Math.max(v, lo), hi) - lo) / (hi - lo)) * 100
  const cur = zoneOf(props.zones, props.value)
  const segs = props.zones
    .map((z) => ({ z, a: pos(zoneFrom(props.zones, z)), b: pos(z.to) }))
    .filter((s) => s.b > s.a)
  const ticks = props.zones.slice(0, -1).map((z) => z.to).filter((t) => t > lo && t < hi)
  return (
    <div class="range">
      <div class="range-head">
        <span class="range-title">{props.title}</span>
        <strong class="range-value">{props.fmt(props.value)}</strong>
      </div>
      <div class="range-track" role="img" aria-label={`${props.title} ${props.fmt(props.value)}: ${tr(cur.label)}`}>
        {segs.map((s) => (
          <span key={s.z.label} class={`range-seg t-${s.z.tone}${s.z === cur ? ' on' : ''}`} style={{ left: `${s.a}%`, width: `${s.b - s.a}%` }} />
        ))}
        <span class="range-marker" style={{ left: `${pos(props.value)}%` }} />
      </div>
      <div class="range-ticks" aria-hidden="true">
        {ticks.map((t) => (
          <span key={t} style={{ left: `${pos(t)}%` }}>
            {(props.tickFmt ?? String)(t)}
          </span>
        ))}
      </div>
      <p class="range-zone">
        <span class={`tone-dot t-${cur.tone}`} aria-hidden="true" />
        <strong>{tr(cur.label)}</strong>
      </p>
      {props.detail && <p class="range-detail muted">{props.detail}</p>}
    </div>
  )
}

/** Height and sex, used for BMI, waist-to-height and the body fat ranges (they differ for men and women). */
export function ProfileSheet(props: { open: boolean; onClose: () => void }) {
  return props.open ? <ProfileForm onClose={props.onClose} /> : null
}

function ProfileForm(props: { onClose: () => void }) {
  const st = settings.value
  const height = useHeightInput(st.units, st.height)
  const [sex, setSex] = useState<Sex>(st.sex ?? 'male')
  return (
    <Sheet
      open
      onClose={props.onClose}
      title={tr('Your body')}
      footer={
        <button
          class="btn btn-primary wide"
          disabled={!height.valid}
          onClick={async () => {
            await updateSettings({ height: Math.round(height.value * 10) / 10, sex })
            props.onClose()
          }}
        >
          {tr('Save')}
        </button>
      }
    >
      <p class="muted small-text">{tr('Used for the 3D body, BMI, waist-to-height and the body fat ranges, which are different for men and women. Stays on this phone and in your backups.')}</p>
      {height.field}
      <div class="field">
        <span>{tr('Body')}</span>
        <Segmented label={tr('Body')} value={sex} options={sexOptions()} onChange={setSex} />
      </div>
    </Sheet>
  )
}
