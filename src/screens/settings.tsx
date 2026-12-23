import { Download, FileSpreadsheet, ImageDown, Ruler, Scale, Tag, Trash2, Upload } from 'lucide-preact'
import { useRef, useState } from 'preact/hooks'
import { AvatarRow } from '../components/avatar-editor'
import { EquipmentRow } from '../components/body-state-ui'
import { PhotoButton } from '../components/photo'
import { CloudCard } from '../components/cloud'
import { offerFriends } from '../components/friends-ui'
import { Gem } from '../components/gem'
import { fmtHeight, ProfileSheet } from '../components/health'
import { sexOptions, WeightSheet } from '../components/profile'
import { RestSettings } from '../components/rest-ui'
import { ManageTags } from '../components/tags'
import { changeLanguage } from '../components/language'
import { confirm, Segmented, toast, Toggle, TopBar } from '../components/ui'
import { backupJson, importBackup, saveFile, setsCsv } from '../lib/backup'
import { cloud, resetCloud } from '../lib/cloud'
import { library } from '../lib/exercises'
import { forgetFriends, friends, friendsOn, leaveFriends } from '../lib/friends'
import { LANGUAGES, tr } from '../lib/i18n'
import { go } from '../lib/router'
import { history, latestWeight, memoryOnly, persistent, settings, updateSettings, wipeAll } from '../lib/state'
import { allTags, historyFilter } from '../lib/tags'
import { cardSizeOf } from '../lib/share-card'
import { fmtWeight, weightUnit } from '../lib/units'
import { fmtDate, localStamp, plural } from '../lib/util'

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

export function SettingsScreen() {
  const st = settings.value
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
          <label class="field grow">
            <span>{tr('First name')}</span>
            <input
              value={st.name ?? ''}
              placeholder={tr('For the greeting')}
              autocomplete="given-name"
              maxLength={40}
              onInput={(e) => updateSettings({ name: e.currentTarget.value.trim() ? e.currentTarget.value : undefined })}
            />
          </label>
        </section>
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
                label={tr('Thin out muscles you skip')}
                hint={tr('After 7 days without training a muscle, the avatar shows it thinner (a bit too thin, on purpose).')}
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
          <RestSettings />
          <Toggle label={tr('Log effort (RPE)')} hint={tr('Adds an RPE column to every set')} checked={st.rpe} onChange={(v) => updateSettings({ rpe: v })} />
          <Toggle label={tr('Keep screen on during workouts')} checked={st.keepAwake} onChange={(v) => updateSettings({ keepAwake: v })} />
          <Toggle
            label={tr('Texts for Strava')}
            hint={tr('The description and the text for Strava, at the end of each workout')}
            checked={st.stravaCards !== false}
            onChange={(v) => updateSettings({ stravaCards: v })}
          />
          {st.stravaCards !== false && (
            <Toggle label={tr('Include warm-ups in the Strava text')} checked={st.stravaWarmups} onChange={(v) => updateSettings({ stravaWarmups: v })} />
          )}
          <div class="setting">
            <span>
              {tr('Share image')}
              <small class="muted block">{tr('9:16 for stories, 4:5 for posts')}</small>
            </span>
            <Segmented
              label={tr('Share image')}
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

        <CloudCard />

        <section class="card">
          <h2>{tr('Your data')}</h2>
          <p class="muted small-text">
            {[
              memoryOnly.value
                ? tr('Everything is stored on this device — but this browser blocks storage, so data will be lost when the app closes.')
                : cloud.value.key
                  ? tr('Everything is stored on this device, with a copy in your cloud backup.')
                  : tr('Everything is stored on this device.'),
              memoryOnly.value && cloud.value.key ? tr('Your cloud backup keeps a copy.') : '',
              friends.value.me?.sharing ? tr('What you share with your friends is online too.') : '',
              persistent.value === false && !memoryOnly.value ? tr('The browser may clear it if the phone runs low on space: install the app and keep regular backups.') : '',
              history.value.length === 1 ? tr('1 workout saved.') : tr('{n} workouts saved.', { n: history.value.length }),
              st.lastBackup ? tr('Last backup {date}.', { date: fmtDate(st.lastBackup) }) : tr('No backup yet.'),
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
                toast(tr('Restored {workouts} and {routines}', { workouts: plural(r.sessions, 'workout'), routines: plural(r.routines, 'routine') }))
                void offerFriends(r.friends)
              } catch (err) {
                toast((err as Error).message || tr('Could not read that file'), 'error')
              }
            }}
          />
        </section>

        <section class="card">
          <h2>{tr('Danger zone')}</h2>
          <button
            class="btn btn-ghost danger wide"
            onClick={async () => {
              const body = cloud.value.key
                ? tr('Workouts, routines, body stats and custom exercises will be erased from this device, and cloud backup is turned off here. Your cloud copies stay: delete them from Cloud backup → Turn off.')
                : tr('Workouts, routines, body stats and custom exercises will be erased from this device. Save a backup first.')
              const also = friendsOn.value ? ` ${tr('You also leave Friends, and what you shared is deleted.')}` : ''
              if (!(await confirm(tr('Delete all data?'), { body: body + also, ok: tr('Delete everything'), danger: true }))) return
              if (friendsOn.value)
                try {
                  await leaveFriends()
                } catch {
                  const stays = tr("There's no connection. If you go on, your friends will still see it and it can't be deleted later.")
                  if (!(await confirm(tr("What you shared can't be deleted now"), { body: stays, ok: tr('Delete anyway'), danger: true, preferCancel: true }))) return
                  await forgetFriends()
                }
              await wipeAll()
              resetCloud()
              toast(tr('All data deleted'))
              go('workout', undefined, true)
            }}
          >
            <Trash2 size={18} /> {tr('Delete all data')}
          </button>
        </section>

        <section class="card about">
          <div class="row-gap">
            <Gem size={36} />
            <div>
              <h2>Amethyst</h2>
              <p class="muted small-text">{tr('Version {version} · works offline · no account, no tracking', { version: __APP_VERSION__ })}</p>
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
          historyFilter.value = { tags: [tag], mode: 'any' }
          setTagsOpen(false)
          go('history')
        }}
      />
    </div>
  )
}
