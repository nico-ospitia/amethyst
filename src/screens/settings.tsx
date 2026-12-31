import { Ruler, Scale } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { AccountCard } from '../components/account'
import { AvatarRow } from '../components/avatar-editor'
import { EquipmentRow } from '../components/body-state-ui'
import { nameRule, NameField } from '../components/fields'
import { fmtHeight, ProfileSheet } from '../components/health'
import { Logo } from '../components/logo'
import { PhotoButton } from '../components/photo'
import { sexOptions, WeightSheet } from '../components/profile'
import { RestSettings } from '../components/rest-ui'
import { changeLanguage } from '../components/language'
import { confirm, Pick, Segmented, Toggle, TopBar } from '../components/ui'
import { isName, tidyName } from '../lib/friend-data'
import { LANGUAGES, tr } from '../lib/i18n'
import { go } from '../lib/router'
import { latestWeight, settings, updateSettings } from '../lib/state'
import { cardSizeOf } from '../lib/share-card'
import { fmtWeight, weightUnit } from '../lib/units'
import { ageOf, bornAround, isSign, OLDEST, SIGN_LABEL, SIGNS, YOUNGEST } from '../lib/zodiac'

/** Saved as it's typed, while it's a name. */
function FirstName() {
  const [typed, setTyped] = useState<string | null>(null)
  const [left, setLeft] = useState(false)
  const name = tidyName(typed ?? '')
  const short = !!name && !isName(name)
  return (
    <NameField
      label={tr('First name')}
      placeholder={tr('For the greeting')}
      value={typed ?? settings.value.name ?? ''}
      onChange={(v) => {
        setTyped(v)
        setLeft(false)
        const now = tidyName(v)
        if (!now || isName(now)) void updateSettings({ name: now || undefined })
      }}
      onBlur={() => (short ? setLeft(true) : setTyped(null))}
      error={short && left ? nameRule() : undefined}
    />
  )
}

/** How many workouts a week. Asking less of oneself isn't that easy: it has to be said twice. */
async function changeGoal(goal: number | undefined) {
  const was = settings.value.goal
  if (was && (goal ?? 0) < was) {
    const sure = await confirm(tr('Are you sure you want to train less?'), {
      body: !goal
        ? tr("Without a goal, “I'll go tomorrow” always wins. It has been undefeated since gyms were invented.")
        : goal === 1
          ? tr("Once a week is how often you water a cactus. And the cactus doesn't skip leg day.")
          : tr('Your muscles just read this and are packing their bags. The couch sends its regards.'),
      ok: goal ? tr('Lower it to {n}', { n: goal }) : tr('Remove the goal'),
      cancel: tr('Stay at {n}', { n: was }),
      preferCancel: true,
    })
    if (!sure) return
  }
  await updateSettings({ goal })
}

export function SettingsScreen() {
  const st = settings.value
  const age = ageOf(st.born)
  const [heightOpen, setHeightOpen] = useState(false)
  const [weightOpen, setWeightOpen] = useState(false)
  const lw = latestWeight.value
  return (
    <div>
      <TopBar large back title={tr('Settings')} />
      <div class="page">
        <section class="card profile-card">
          <PhotoButton />
          <FirstName />
        </section>
        <AccountCard />
        <section class="card">
          <h2>{tr('Your body')}</h2>
          <div class="setting">
            <span>{tr('Body')}</span>
            <Segmented label={tr('Body')} value={st.sex ?? 'male'} options={sexOptions()} onChange={(v) => updateSettings({ sex: v })} />
          </div>
          <AvatarRow />
          <div class="setting">
            <span>{tr('Height')}</span>
            <button class="btn btn-ghost btn-sm" onClick={() => setHeightOpen(true)}>
              <Ruler size={16} /> {st.height ? fmtHeight(st.height, st.units) : tr('Add')}
            </button>
          </div>
          <div class="setting">
            <span>{tr('Weight')}</span>
            <button class="btn btn-ghost btn-sm" onClick={() => setWeightOpen(true)}>
              <Scale size={16} /> {lw != null ? `${fmtWeight(lw, st.units)} ${weightUnit(st.units)}` : tr('Add')}
            </button>
          </div>
          <div class="setting">
            <span>{tr('Age')}</span>
            <Pick
              label={tr('Age')}
              value={String(age ?? '')}
              options={[{ value: '', label: '–' }, ...Array.from({ length: OLDEST - YOUNGEST + 1 }, (_, i) => String(YOUNGEST + i)).map((n) => ({ value: n, label: n }))]}
              onChange={(v) => updateSettings({ born: v ? bornAround(Number(v), st.sign) : undefined })}
            />
          </div>
          <div class="setting">
            <span>{tr('Sign')}</span>
            <Pick
              label={tr('Sign')}
              value={st.sign ?? ''}
              options={[{ value: '', label: '–' }, ...SIGNS.map((s) => ({ value: s, label: tr(SIGN_LABEL[s]) }))]}
              onChange={(v) => {
                const sign = isSign(v) ? v : undefined
                return updateSettings({ sign, born: age != null ? bornAround(age, sign) : undefined })
              }}
            />
          </div>
        </section>

        <section class="card">
          <h2>{tr('Body status')}</h2>
          <EquipmentRow />
          <button class="btn btn-ghost btn-sm" onClick={() => go('body')}>
            {tr('See body status')}
          </button>
        </section>

        <section class="card">
          <h2>{tr('Units & language')}</h2>
          <div class="setting">
            <span>{tr('Units')}</span>
            <Segmented
              label={tr('Units')}
              value={st.units}
              options={[
                { value: 'metric', label: 'kg · km · cm' },
                { value: 'imperial', label: 'lb · mi · in' },
              ]}
              onChange={(v) => updateSettings({ units: v })}
            />
          </div>
          <div class="setting">
            <span>{tr('Language')}</span>
            <Segmented label={tr('Language')} value={st.lang} options={LANGUAGES} onChange={changeLanguage} />
          </div>
          <div class="setting">
            <span>{tr('Theme')}</span>
            <Segmented
              label={tr('Theme')}
              value={st.theme}
              options={[
                { value: 'system', label: tr('Auto') },
                { value: 'light', label: tr('Light') },
                { value: 'dark', label: tr('Dark') },
              ]}
              onChange={(v) => updateSettings({ theme: v })}
            />
          </div>
        </section>

        <section class="card">
          <h2>{tr('Workout')}</h2>
          <div class="setting">
            <span>{tr('Workouts a week')}</span>
            <Pick
              label={tr('Workouts a week')}
              value={String(st.goal ?? '')}
              options={['', '1', '2', '3', '4', '5', '6', '7'].map((n) => ({ value: n, label: n || '–' }))}
              onChange={(v) => changeGoal(Number(v) || undefined)}
            />
          </div>
          <RestSettings />
          <Toggle label={tr('Log effort (RPE)')} hint={tr('Adds an RPE column to every set')} checked={st.rpe} onChange={(v) => updateSettings({ rpe: v })} />
          <Toggle label={tr('Keep screen on during workouts')} checked={st.keepAwake} onChange={(v) => updateSettings({ keepAwake: v })} />
          <Toggle
            label={tr('Texts for Strava')}
            info={tr('The description and the text for Strava, at the end of each workout')}
            checked={st.stravaCards !== false}
            onChange={(v) => updateSettings({ stravaCards: v })}
          />
          <div class="setting">
            <span class="grow">{tr('Shared image proportions')}</span>
            <Segmented
              label={tr('Shared image proportions')}
              value={cardSizeOf(st)}
              options={[
                { value: '9:16', label: '9:16' },
                { value: '4:5', label: '4:5' },
              ]}
              onChange={(v) => updateSettings({ shareSize: v })}
            />
          </div>
        </section>

        <section class="card about">
          <div class="row-gap">
            <Logo size={40} />
            <div>
              <h2>Amethyst</h2>
              <p class="muted small-text">{tr('Version {version} · works offline · no ads, no tracking', { version: __APP_VERSION__ })}</p>
            </div>
          </div>
          <p class="small-text">
            {tr("Exercise names for Strava come from Strava's list of supported exercises. Extra exercises, photos and most instructions come from the public-domain")}{' '}
            <a href="https://github.com/yuhonas/free-exercise-db" target="_blank" rel="noopener">
              {tr('Free Exercise DB')}
            </a>
            . {tr('Spanish names and instructions were written for this app.')}
          </p>
          <p class="small-text">
            <a href={`privacy.html#${st.lang}`}>{tr('Privacy')}</a> · <a href={`terms.html#${st.lang}`}>{tr('Terms')}</a>
          </p>
        </section>
      </div>
      <ProfileSheet open={heightOpen} onClose={() => setHeightOpen(false)} />
      <WeightSheet open={weightOpen} onClose={() => setWeightOpen(false)} units={st.units} />
    </div>
  )
}
