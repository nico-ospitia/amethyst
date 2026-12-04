import { Download, FileSpreadsheet, ImageDown, Ruler, Scale, Tag, Trash2, Upload } from 'lucide-preact'
import { useRef, useState } from 'preact/hooks'
import { CloudCard } from '../components/cloud'
import { Gem } from '../components/gem'
import { fmtHeight, ProfileSheet } from '../components/health'
import { SEX_OPTIONS, WeightSheet } from '../components/profile'
import { RestSettings } from '../components/rest-ui'
import { ManageTags } from '../components/tags'
import { confirm, Segmented, toast, Toggle, TopBar } from '../components/ui'
import { backupJson, importBackup, saveFile, setsCsv } from '../lib/backup'
import { cloud, resetCloud } from '../lib/cloud'
import { library } from '../lib/exercises'
import { go } from '../lib/router'
import { history, latestWeight, memoryOnly, persistent, settings, updateSettings, wipeAll } from '../lib/state'
import { allTags, historyFilter } from '../lib/tags'
import { fmtWeight, weightUnit } from '../lib/units'
import { fmtDate, plural } from '../lib/util'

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
  const [tagsOpen, setTagsOpen] = useState(false)
  const [heightOpen, setHeightOpen] = useState(false)
  const [weightOpen, setWeightOpen] = useState(false)
  const stamp = new Date().toISOString().slice(0, 10)
  const lw = latestWeight.value
  return (
    <div>
      <TopBar large back title="Settings" />
      <div class="page">
        <section class="card">
          <label class="field">
            <span>First name</span>
            <input
              value={st.name ?? ''}
              placeholder="For the greeting on the home screen"
              autocomplete="given-name"
              maxLength={40}
              onInput={(e) => updateSettings({ name: e.currentTarget.value.trim() ? e.currentTarget.value : undefined })}
            />
          </label>
        </section>
        <section class="card">
          <h2>Your body</h2>
          <p class="muted small-text">Shapes the 3D body after each workout and the healthy ranges in Progress.</p>
          <div class="setting">
            <span>Body</span>
            <Segmented label="Body" value={st.sex ?? 'male'} options={SEX_OPTIONS} onChange={(v) => updateSettings({ sex: v })} />
          </div>
          <div class="setting">
            <span>Height</span>
            <button class="btn btn-ghost btn-sm" onClick={() => setHeightOpen(true)}>
              <Ruler size={16} /> {st.height ? fmtHeight(st.height, st.units) : 'Add'}
            </button>
          </div>
          <div class="setting">
            <span>Weight</span>
            <button class="btn btn-ghost btn-sm" onClick={() => setWeightOpen(true)}>
              <Scale size={16} /> {lw != null ? `${fmtWeight(lw, st.units)} ${weightUnit(st.units)}` : 'Add'}
            </button>
          </div>
        </section>

        <section class="card">
          <h2>Units & language</h2>
          <div class="setting">
            <span>Units</span>
            <Segmented
              label="Units"
              value={st.units}
              options={[
                { value: 'metric', label: 'kg · km · cm' },
                { value: 'imperial', label: 'lb · mi · in' },
              ]}
              onChange={(v) => updateSettings({ units: v })}
            />
          </div>
          <div class="setting">
            <span>Exercise names</span>
            <Segmented
              label="Exercise names"
              value={st.lang}
              options={[
                { value: 'en', label: 'English' },
                { value: 'es', label: 'Español' },
              ]}
              onChange={(v) => updateSettings({ lang: v })}
            />
          </div>
          <p class="muted small-text">Search always finds exercises in both languages; this sets which name is shown first.</p>
          <div class="setting">
            <span>Week starts on</span>
            <Segmented
              label="Week starts on"
              value={String(st.weekStart) as '0' | '1'}
              options={[
                { value: '1', label: 'Monday' },
                { value: '0', label: 'Sunday' },
              ]}
              onChange={(v) => updateSettings({ weekStart: v === '1' ? 1 : 0 })}
            />
          </div>
          <div class="setting">
            <span>Theme</span>
            <Segmented
              label="Theme"
              value={st.theme}
              options={[
                { value: 'system', label: 'Auto' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
              onChange={(v) => updateSettings({ theme: v })}
            />
          </div>
        </section>

        <section class="card">
          <h2>Workout</h2>
          <RestSettings />
          <Toggle label="Log effort (RPE)" hint="Adds an RPE column to every set" checked={st.rpe} onChange={(v) => updateSettings({ rpe: v })} />
          <Toggle label="Keep screen on during workouts" checked={st.keepAwake} onChange={(v) => updateSettings({ keepAwake: v })} />
          <Toggle label="Include warm-ups in the Strava text" checked={st.stravaWarmups} onChange={(v) => updateSettings({ stravaWarmups: v })} />
        </section>

        <section class="card">
          <h2>Tags</h2>
          <p class="muted small-text">
            {allTags.value.length
              ? `${plural(allTags.value.length, 'tag')}: ${allTags.value
                  .slice(0, 6)
                  .map((t) => t.name)
                  .join(', ')}${allTags.value.length > 6 ? '…' : ''}`
              : 'Tag workouts with who you trained with, the place or anything else, then filter your history by tag.'}
          </p>
          <button class="btn btn-ghost" onClick={() => setTagsOpen(true)}>
            <Tag size={18} /> Manage tags
          </button>
        </section>

        <CloudCard />

        <section class="card">
          <h2>Your data</h2>
          <p class="muted small-text">
            Everything is stored on this device{memoryOnly.value ? ' — but this browser blocks storage, so data will be lost when the app closes' : ''}
            {cloud.value.key ? ', with a copy in your cloud backup' : ''}.
            {persistent.value === false && !memoryOnly.value ? ' The browser may clear it if the phone runs low on space: install the app and keep regular backups.' : ''} {history.value.length} workouts saved.
            {st.lastBackup ? ` Last backup ${fmtDate(st.lastBackup)}.` : ' No backup yet.'}
          </p>
          <div class="btn-col">
            <button
              class="btn btn-primary"
              onClick={async () => {
                const how = await saveFile(await backupJson(), `amethyst-backup-${stamp}.json`)
                await updateSettings({ lastBackup: Date.now() })
                toast(how === 'shared' ? 'Backup ready' : 'Backup downloaded')
              }}
            >
              <Download size={18} /> Save backup file
            </button>
            <button class="btn btn-ghost" onClick={() => fileRef.current?.click()}>
              <Upload size={18} /> Restore from backup
            </button>
            <button class="btn btn-ghost" onClick={() => saveFile(setsCsv(), `amethyst-sets-${stamp}.csv`)}>
              <FileSpreadsheet size={18} /> Export sets as CSV
            </button>
            <button
              class="btn btn-ghost"
              disabled={!!photoProgress && !photoProgress.startsWith('Done')}
              onClick={async () => {
                if (!('caches' in window)) return toast('Offline photos need the installed app')
                setPhotoProgress('Starting…')
                const n = await cachePhotos((d, t) => setPhotoProgress(`${d} / ${t}`))
                setPhotoProgress(`Done · ${n} photos available offline`)
              }}
            >
              <ImageDown size={18} /> {photoProgress ?? 'Download all exercise photos (≈55 MB)'}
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
                toast(`Restored ${r.sessions} workouts, ${r.routines} routines`)
              } catch (err) {
                toast((err as Error).message || 'Could not read that file', 'error')
              }
            }}
          />
        </section>

        <section class="card">
          <h2>Danger zone</h2>
          <button
            class="btn btn-ghost danger wide"
            onClick={async () => {
              const body = cloud.value.key
                ? 'Workouts, routines, body stats and custom exercises will be erased from this device, and cloud backup is turned off here. Your cloud copies stay: delete them from Cloud backup → Turn off.'
                : 'Workouts, routines, body stats and custom exercises will be erased from this device. Save a backup first.'
              if (!(await confirm('Delete all data?', { body, ok: 'Delete everything', danger: true }))) return
              await wipeAll()
              resetCloud()
              toast('All data deleted')
              go('workout', undefined, true)
            }}
          >
            <Trash2 size={18} /> Delete all data
          </button>
        </section>

        <section class="card about">
          <div class="row-gap">
            <Gem size={36} />
            <div>
              <h2>Amethyst</h2>
              <p class="muted small-text">Version {__APP_VERSION__} · works offline · no account, no tracking</p>
            </div>
          </div>
          <p class="small-text">
            Exercise names for Strava come from Strava's list of supported exercises. Extra exercises, photos and instructions come from the public-domain{' '}
            <a href="https://github.com/yuhonas/free-exercise-db" target="_blank" rel="noopener">
              Free Exercise DB
            </a>
            . Spanish names were written for this app.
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
