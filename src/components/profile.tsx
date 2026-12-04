import { useState } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { latestWeight, saveBody } from '../lib/state'
import type { Settings } from '../lib/types'
import { fmtWeight, parseNum, toKg, weightUnit } from '../lib/units'
import { uid } from '../lib/util'
import { Sheet } from './ui'

const CM_PER_IN = 2.54

export const sexOptions = (): { value: 'male' | 'female'; label: string }[] => [
  { value: 'male', label: tr('Man') },
  { value: 'female', label: tr('Woman') },
]

/** Height input in cm, or ft + in for imperial units. Returns cm (or 0 when empty). */
export function useHeightInput(units: Settings['units'], initialCm?: number) {
  const totalIn = initialCm ? Math.round(initialCm / CM_PER_IN) : undefined
  const [cm, setCm] = useState(initialCm ? String(Math.round(initialCm)) : '')
  const [ft, setFt] = useState(totalIn != null ? String(Math.floor(totalIn / 12)) : '')
  const [inch, setInch] = useState(totalIn != null ? String(totalIn % 12) : '')
  const value = units === 'imperial' ? ((parseNum(ft) ?? 0) * 12 + (parseNum(inch) ?? 0)) * CM_PER_IN : (parseNum(cm) ?? 0)
  const field =
    units === 'imperial' ? (
      <div class="grid-2">
        <label class="field">
          <span>{tr('Height (ft)')}</span>
          <input class="num-in" inputMode="numeric" value={ft} onInput={(e) => setFt(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{tr('Height (in)')}</span>
          <input class="num-in" inputMode="decimal" value={inch} onInput={(e) => setInch(e.currentTarget.value)} />
        </label>
      </div>
    ) : (
      <label class="field">
        <span>{tr('Height (cm)')}</span>
        <input class="num-in" inputMode="decimal" value={cm} onInput={(e) => setCm(e.currentTarget.value)} />
      </label>
    )
  return { value, valid: value >= 100 && value <= 250, empty: !value, field }
}

/** Quick body-weight entry for today (Settings and first run). */
export function WeightSheet(props: { open: boolean; onClose: () => void; units: Settings['units'] }) {
  return props.open ? <WeightForm {...props} /> : null
}

function WeightForm(props: { onClose: () => void; units: Settings['units'] }) {
  const last = latestWeight.value
  const [w, setW] = useState(last != null ? fmtWeight(last, props.units) : '')
  const n = parseNum(w)
  return (
    <Sheet
      open
      onClose={props.onClose}
      title={tr('Your weight today')}
      footer={
        <button
          class="btn btn-primary wide"
          disabled={!(n && n > 0)}
          onClick={async () => {
            await saveBody({ id: uid(), date: Date.now(), weight: toKg(n!, props.units), m: {} })
            props.onClose()
          }}
        >
          {tr('Save')}
        </button>
      }
    >
      <label class="field">
        <span>{tr('Body weight ({unit})', { unit: weightUnit(props.units) })}</span>
        <input class="num-in" inputMode="decimal" value={w} onInput={(e) => setW(e.currentTarget.value)} autofocus />
      </label>
      <p class="muted small-text">{tr('Saved as today\'s entry in Progress → Body, with your measurements.')}</p>
    </Sheet>
  )
}
