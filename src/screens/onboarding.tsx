import { useState } from 'preact/hooks'
import { nameRule, NameField } from '../components/fields'
import { sexOptions, useHeightInput } from '../components/profile'
import { Segmented } from '../components/ui'
import { isName, tidyName } from '../lib/friend-data'
import { tr } from '../lib/i18n'
import { saveBody, settings, updateSettings } from '../lib/state'
import type { Settings } from '../lib/types'
import { parseNum, toKg, weightUnit } from '../lib/units'
import { uid } from '../lib/util'

/** First run, once in the account: name, units, body, height and weight. It can be skipped. */
export function Onboarding() {
  const done = () => updateSettings({ onboarded: true })
  return (
    <div class="onboarding" role="dialog" aria-modal="true" aria-labelledby="ob-title">
      <button class="link-like ob-skip" onClick={done}>
        {tr('Skip')}
      </button>
      <AboutYou onDone={done} />
    </div>
  )
}

function AboutYou({ onDone }: { onDone: () => void }) {
  const st = settings.value
  const [units, setUnits] = useState<Settings['units']>(st.units)
  const [sex, setSex] = useState<'male' | 'female'>(st.sex ?? 'male')
  const height = useHeightInput(units, st.height)
  const [weight, setWeight] = useState('')
  const [name, setName] = useState(st.name ?? '')
  const [short, setShort] = useState(false)
  const w = parseNum(weight)
  const ok = (height.empty || height.valid) && (weight.trim() === '' || (w != null && w > 0))
  return (
    <form
      class="ob-step ob-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!ok) return
        if (name.trim() && !isName(tidyName(name))) return setShort(true)
        await updateSettings({ units, sex, name: tidyName(name) || undefined, ...(height.valid ? { height: Math.round(height.value * 10) / 10 } : {}) })
        if (w && w > 0) await saveBody({ id: uid(), date: Date.now(), weight: toKg(w, units), m: {} })
        onDone()
      }}
    >
      <h1 id="ob-title">{tr('About you')}</h1>
      <p class="ob-lead">{tr('So the 3D body and your healthy ranges fit you. Change it any time in Settings.')}</p>
      <NameField label={tr('First name (optional)')} value={name} onChange={(v) => (setName(v), setShort(false))} error={short ? nameRule() : undefined} />
      <div class="field">
        <span>{tr('Units')}</span>
        <Segmented
          label={tr('Units')}
          value={units}
          options={[
            { value: 'metric', label: 'kg · cm' },
            { value: 'imperial', label: 'lb · in' },
          ]}
          onChange={setUnits}
        />
      </div>
      <div class="field">
        <span>{tr('Body')}</span>
        <Segmented label={tr('Body')} value={sex} options={sexOptions()} onChange={setSex} />
      </div>
      {height.field}
      <label class="field">
        <span>{tr('Weight ({unit})', { unit: weightUnit(units) })}</span>
        <input class="num-in" inputMode="decimal" value={weight} onInput={(e) => setWeight(e.currentTarget.value)} />
      </label>
      {!height.empty && !height.valid && <p class="form-error">{tr('That height doesn\'t look right.')}</p>}
      <button class="btn btn-primary wide" type="submit" disabled={!ok}>
        {tr('Done')}
      </button>
    </form>
  )
}
