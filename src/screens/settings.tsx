import { Download, FileSpreadsheet, ImageDown, Ruler, Scale, Tag, Upload } from 'lucide-preact'
import { useRef, useState } from 'preact/hooks'
import { AccountCard } from '../components/account'
import { AvatarRow } from '../components/avatar-editor'
import { EquipmentRow } from '../components/body-state-ui'
import { toastRestored } from '../components/cloud'
import { nameRule, NameField } from '../components/fields'
import { offerFriends } from '../components/friends-ui'
import { Gem } from '../components/gem'
import { fmtHeight, ProfileSheet } from '../components/health'
import { PhotoButton } from '../components/photo'
import { sexOptions, WeightSheet } from '../components/profile'
import { RestSettings } from '../components/rest-ui'
import { ManageTags } from '../components/tags'
import { changeLanguage } from '../components/language'
import { Pick, Segmented, toast, Toggle, TopBar } from '../components/ui'
import { signedIn } from '../lib/account'
import { backupJson, importBackup, saveFile, setsCsv } from '../lib/backup'
import { library } from '../lib/exercises'
import { isName, tidyName } from '../lib/friend-data'
import { friends } from '../lib/friends'
import { LANGUAGES, tr } from '../lib/i18n'
import { go } from '../lib/router'
import { history, latestWeight, memoryOnly, persistent, settings, updateSettings } from '../lib/state'
import { allTags, historyFilter, NO_FILTER } from '../lib/tags'
import { cardSizeOf } from '../lib/share-card'
import { fmtWeight, weightUnit } from '../lib/units'
import { fmtDate, localStamp, plural } from '../lib/util'
import { ageOf, bornAround, isSign, OLDEST, SIGN_LABEL, SIGNS, YOUNGEST } from '../lib/zodiac'

async function cachePhotos(onProgress: (done: number, total: number) => void): Promise<number> {
  const folders = [...new Set(library.value.map((e) => e.img).filter(Boolean))] as string[]
  const urls = folders.flatMap((f) => [`img/ex/${encodeURIComponent(f)}/0.webp`, `img/ex/${encodeURIComponent(f)}/1.webp`])
  const cache = await caches.open('exercise-photos-v2')
  let done = 0
  const queue = [...urls]
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift()!
      try {
        if (!(await cache.match(url))) {
          const res = await fetch(url)
          if (res.ok) await cache.put(url, res)
        }
      } catch {
        /* offline or missing: skip */
      }
      onProgress(++done, urls.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return urls.length
}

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

export function SettingsScreen() {
  const st = settings.value
  const age = ageOf(st.born)
  const fileRef = useRef<HTMLInputElement>(null)
  const [photoProgress, setPhotoProgress] = useState<string | null>(null)
  const [photosDone, setPhotosDone] = useState(false)
  const [tagsOpen, setTagsOpen] = useState(false)
  const [heightOpen, setHeightOpen] = useState(false)
  const [weightOpen, setWeightOpen] = useState(false)
  const stamp = localStamp(Date.now()).slice(0, 10)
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
          <Toggle
            label={tr('Show how your muscles are doing')}
            hint={tr('Which ones are recovering and which you can train, with exercises to do next. On Home and when adding exercises.')}
            checked={st.bodyState !== false}
            onChange={(v) => updateSettings({ bodyState: v })}
          />
          {st.bodyState !== false && (
            <>
              <Toggle
                label={tr('Show the muscles you skip')}
                hint={tr('After 7 days, the avatar shows them thinner, or fatter if your BMI is 25 or more.')}
                checked={st.bodyThin !== false}
                onChange={(v) => updateSettings({ bodyThin: v })}
              />
              <EquipmentRow />
              <button class="btn btn-ghost btn-sm" onClick={() => go('body')}>
                {tr('See body status')}
              </button>
            </>
          )}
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
            <Pick label={tr('Workouts a week')} value={String(st.goal ?? '')} options={['', '1', '2', '3', '4', '5', '6', '7'].map((n) => ({ value: n, label: n || '–' }))} onChange={(v) => updateSettings({ goal: Number(v) || undefined })} />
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
          {st.stravaCards !== false && (
            <Toggle label={tr('Include warm-ups in the Strava text')} checked={st.stravaWarmups} onChange={(v) => updateSettings({ stravaWarmups: v })} />
          )}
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

        <section class="card">
          <h2>{tr('Tags')}</h2>
          <p class="muted small-text">
            {allTags.value.length
              ? `${plural(allTags.value.length, 'tag')}: ${allTags.value
                  .slice(0, 6)
                  .map((t) => t.name)
                  .join(', ')}${allTags.value.length > 6 ? '…' : ''}`
              : tr('Tag workouts with who you trained with, the place or anything else, then filter your history by tag.')}
          </p>
          <button class="btn btn-ghost" onClick={() => setTagsOpen(true)}>
            <Tag size={18} /> {tr('Manage tags')}
          </button>
        </section>

        <section class="card">
          <h2>{tr('Your data')}</h2>
          <p class="muted small-text">
            {[
              memoryOnly.value
                ? tr('Everything is stored on this device — but this browser blocks storage, so data will be lost when the app closes.')
                : signedIn.value
                  ? tr('Everything is stored on this device, with a copy in your account.')
                  : tr('Everything is stored on this device.'),
              memoryOnly.value && signedIn.value ? tr('Your account keeps a copy.') : '',
              friends.value.me?.sharing ? tr('What you share with your friends is online too.') : '',
              persistent.value === false && !memoryOnly.value ? tr('The browser may clear it if the phone runs low on space: install the app and keep regular backups.') : '',
              history.value.length === 1 ? tr('1 workout saved.') : tr('{n} workouts saved.', { n: history.value.length }),
              st.lastBackup ? tr('Last backup file: {date}.', { date: fmtDate(st.lastBackup) }) : signedIn.value ? '' : tr('No backup yet.'),
            ]
              .filter(Boolean)
              .join(' ')}
          </p>
          <div class="btn-col">
            <button
              class="btn btn-primary"
              onClick={async () => {
                const how = await saveFile(await backupJson(), `amethyst-backup-${stamp}.json`)
                await updateSettings({ lastBackup: Date.now() })
                toast(how === 'shared' ? tr('Backup ready') : tr('Backup downloaded'))
              }}
            >
              <Download size={18} /> {tr('Save backup file')}
            </button>
            <button class="btn btn-ghost" onClick={() => fileRef.current?.click()}>
              <Upload size={18} /> {tr('Restore from backup')}
            </button>
            <button class="btn btn-ghost" onClick={() => saveFile(setsCsv(), `amethyst-sets-${stamp}.csv`)}>
              <FileSpreadsheet size={18} /> {tr('Export sets as CSV')}
            </button>
            <button
              class="btn btn-ghost"
              disabled={!!photoProgress && !photosDone}
              onClick={async () => {
                if (!('caches' in window)) return toast(tr('Offline photos need the installed app'))
                setPhotosDone(false)
                setPhotoProgress(tr('Starting…'))
                const n = await cachePhotos((d, t) => setPhotoProgress(`${d} / ${t}`))
                setPhotoProgress(tr('Done · {n} photos available offline', { n }))
                setPhotosDone(true)
              }}
            >
              <ImageDown size={18} /> {photoProgress ?? tr('Download all exercise photos (≈55 MB)')}
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (!f) return
              try {
                const r = await importBackup(f)
                toastRestored(r)
                void offerFriends(r.friends)
              } catch (err) {
                toast((err as Error).message || tr('Could not read that file'), 'error')
              }
            }}
          />
        </section>

        <section class="card about">
          <div class="row-gap">
            <Gem size={36} />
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
        </section>
      </div>
      <ProfileSheet open={heightOpen} onClose={() => setHeightOpen(false)} />
      <WeightSheet open={weightOpen} onClose={() => setWeightOpen(false)} units={st.units} />
      <ManageTags
        open={tagsOpen}
        onClose={() => setTagsOpen(false)}
        onShow={(tag) => {
          historyFilter.value = { ...NO_FILTER, tags: [tag] }
          setTagsOpen(false)
          go('history')
        }}
      />
    </div>
  )
}
