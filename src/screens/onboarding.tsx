import { ArrowRight, KeyRound } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { cloudRestoreRequested } from '../components/cloud'
import { Gem } from '../components/gem'
import { changeLanguage } from '../components/language'
import { sexOptions, useHeightInput } from '../components/profile'
import { Segmented } from '../components/ui'
import { LANGUAGES, tr } from '../lib/i18n'
import { go } from '../lib/router'
import { saveBody, settings, updateSettings } from '../lib/state'
import type { Settings } from '../lib/types'
import { parseNum, toKg, weightUnit } from '../lib/units'
import { uid } from '../lib/util'

/** First run: a welcome, then units, body, height and weight. Every step can be skipped. */
export function Onboarding() {
  const [step, setStep] = useState<'hello' | 'you'>('hello')
  const done = () => updateSettings({ onboarded: true })
  return (
    <div class="onboarding" role="dialog" aria-modal="true" aria-labelledby="ob-title">
      <button class="link-like ob-skip" onClick={done}>
        {tr('Skip')}
      </button>
      {step === 'hello' ? (
        <div class="ob-step">
          <Gem size={64} />
          <h1 id="ob-title">Amethyst</h1>
          <p class="ob-lead">{tr('Log every set, watch your body grow where you train, and paste your workouts into Strava.')}</p>
          <div class="ob-lang">
            <Segmented small label={tr('Language')} value={settings.value.lang} options={LANGUAGES} onChange={changeLanguage} />
          </div>
          <div class="ob-actions">
            <button class="btn btn-primary wide" onClick={() => setStep('you')}>
              {tr('Get started')} <ArrowRight size={18} />
            </button>
            <button
              class="btn btn-ghost wide"
              onClick={async () => {
                cloudRestoreRequested.value = true
                await done()
                go('settings')
              }}
            >
              <KeyRound size={18} /> {tr('I have a backup key')}
            </button>
          </div>
        </div>
      ) : (
        <AboutYou onDone={done} />
      )}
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
  const w = parseNum(weight)
  const ok = (height.empty || height.valid) && (weight.trim() === '' || (w != null && w > 0))
  return (
    <form
      class="ob-step ob-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!ok) return
        await updateSettings({ units, sex, name: name.trim() || undefined, ...(height.valid ? { height: Math.round(height.value * 10) / 10 } : {}) })
        if (w && w > 0) await saveBody({ id: uid(), date: Date.now(), weight: toKg(w, units), m: {} })
        onDone()
      }}
    >
      <h1 id="ob-title">{tr('About you')}</h1>
      <p class="ob-lead">{tr('So the 3D body and your healthy ranges fit you. Change it any time in Settings.')}</p>
      <label class="field">
        <span>{tr('First name (optional)')}</span>
        <input value={name} autocomplete="given-name" maxLength={40} onInput={(e) => setName(e.currentTarget.value)} />
      </label>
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
