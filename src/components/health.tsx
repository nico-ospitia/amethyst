import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { type Sex, type Zone, zoneFrom, zoneOf } from '../lib/health'
import { settings, updateSettings } from '../lib/state'
import { parseNum } from '../lib/units'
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
      <div class="range-track" role="img" aria-label={`${props.title} ${props.fmt(props.value)}: ${cur.label}`}>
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
        <strong>{cur.label}</strong>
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
  const imperial = st.units === 'imperial'
  const totalIn = st.height ? Math.round(st.height / CM_PER_IN) : undefined
  const [cm, setCm] = useState(st.height ? String(Math.round(st.height)) : '')
  const [ft, setFt] = useState(totalIn != null ? String(Math.floor(totalIn / 12)) : '')
  const [inch, setInch] = useState(totalIn != null ? String(totalIn % 12) : '')
  const [sex, setSex] = useState<Sex | ''>(st.sex ?? '')
  const height = imperial ? ((parseNum(ft) ?? 0) * 12 + (parseNum(inch) ?? 0)) * CM_PER_IN : (parseNum(cm) ?? 0)
  const valid = height >= 100 && height <= 250
  return (
    <Sheet
      open
      onClose={props.onClose}
      title="Your body"
      footer={
        <button
          class="btn btn-primary wide"
          disabled={!valid || !sex}
          onClick={async () => {
            await updateSettings({ height: Math.round(height * 10) / 10, sex: sex || undefined })
            props.onClose()
          }}
        >
          Save
        </button>
      }
    >
      <p class="muted small-text">Used for BMI, waist-to-height and the body fat ranges, which are different for men and women. Stays on this phone and in your backups.</p>
      {imperial ? (
        <div class="grid-2">
          <label class="field">
            <span>Height (ft)</span>
            <input class="num-in" inputMode="numeric" value={ft} onInput={(e) => setFt(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>Height (in)</span>
            <input class="num-in" inputMode="decimal" value={inch} onInput={(e) => setInch(e.currentTarget.value)} />
          </label>
        </div>
      ) : (
        <label class="field">
          <span>Height (cm)</span>
          <input class="num-in" inputMode="decimal" value={cm} onInput={(e) => setCm(e.currentTarget.value)} />
        </label>
      )}
      <div class="field">
        <span>Sex</span>
        <Segmented
          label="Sex"
          value={sex}
          options={[
            { value: 'male', label: 'Male' },
            { value: 'female', label: 'Female' },
          ]}
          onChange={(v) => setSex(v as Sex)}
        />
      </div>
    </Sheet>
  )
}
