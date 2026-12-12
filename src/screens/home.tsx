import { ChevronRight, CloudDownload, Copy, Download, Ellipsis, Pencil, Play, Plus, Smartphone, Trash2, UserRound, X } from 'lucide-preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { bodyThumbnail } from '../components/body3d'
import { BodyCard, bodyOn } from '../components/body-state-ui'
import { cloudRestoreRequested } from '../components/cloud'
import { Thumb } from '../components/exercise-ui'
import { confirm, openMenu, toast } from '../components/ui'
import { lookKey, lookOf } from '../lib/avatar'
import { cloud } from '../lib/cloud'
import { workoutEquivalents } from '../lib/equivalents'
import { exById, getEx } from '../lib/exercises'
import { listAnd, tr } from '../lib/i18n'
import { muscleWork } from '../lib/muscles'
import { go } from '../lib/router'
import { activeSession, deleteRoutine, history, ready, routines, saveRoutine, settings, updateSettings } from '../lib/state'
import { pairs } from '../lib/pairs'
import { sessionTotals, weekStreak } from '../lib/stats'
import type { Routine, Session } from '../lib/types'
import { compact, fmtDuration, kgTo, weightUnit } from '../lib/units'
import { dateFormat, fmtLength, fmtLongDay, plural, relativeDay, startOfWeek, uid, weekdayLetter, workoutName } from '../lib/util'
import { startWorkout } from '../lib/workout'

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferredPrompt: BIPEvent | null = null
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferredPrompt = e as BIPEvent
})

const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

function InstallCard() {
  const [, force] = useState(0)
  useEffect(() => {
    const on = () => force((n) => n + 1)
    addEventListener('beforeinstallprompt', on)
    return () => removeEventListener('beforeinstallprompt', on)
  }, [])
  if (isStandalone() || settings.value.installDismissed) return null
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
  return (
    <section class="card install">
      <span class="tile-icon" aria-hidden="true">
        <Smartphone size={20} />
      </span>
      <div class="grow">
        <h2>{tr('Install on your phone')}</h2>
        {ios ? (
          <p class="muted small-text">{tr('In Safari, tap Share, then “Add to Home Screen”. It then opens like an app and works without internet.')}</p>
        ) : deferredPrompt ? (
          <p class="muted small-text">{tr('Add Amethyst to your home screen. It works without internet.')}</p>
        ) : (
          <p class="muted small-text">{tr('In your browser menu, choose “Install app” or “Add to Home screen”. It works without internet.')}</p>
        )}
        {deferredPrompt && (
          <button
            class="btn btn-primary btn-sm"
            onClick={async () => {
              await deferredPrompt?.prompt()
              deferredPrompt = null
              force((n) => n + 1)
            }}
          >
            <Download size={16} /> {tr('Install')}
          </button>
        )}
      </div>
      <button class="icon-btn small" aria-label={tr('Dismiss')} onClick={() => updateSettings({ installDismissed: true })}>
        <X size={18} />
      </button>
    </section>
  )
}

function ActiveCard() {
  const s = activeSession.value!
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const done = s.entries.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0)
  return (
    <button class="card active-card" onClick={() => go('session', s.id)}>
      <span class="pulse" aria-hidden="true" />
      <span class="grow">
        <strong>{workoutName(s.name)}</strong>
        <span class="muted block small-text">
          {tr('In progress')} · <span class="tnum">{fmtDuration((Date.now() - s.start) / 1000)}</span> · {plural(done, 'set')}
        </span>
      </span>
      <span class="btn btn-primary btn-sm">{tr('Resume')}</span>
    </button>
  )
}

const greeting = (h: number) => (h >= 5 && h < 12 ? tr('Good morning') : h >= 12 && h < 18 ? tr('Good afternoon') : tr('Good evening'))

/** This week on a violet card: three numbers and a dot per day (filled when you trained). */
function WeekCard() {
  const st = settings.value
  const now = Date.now()
  const wk = startOfWeek(now, st.weekStart)
  const thisWeek = history.value.filter((s) => s.start >= wk)
  const sets = thisWeek.reduce((n, s) => n + sessionTotals(s).sets, 0)
  const streak = weekStreak(history.value, st.weekStart)
  const dayIndex = (ts: number) => (new Date(ts).getDay() - st.weekStart + 7) % 7
  const trained = new Set(thisWeek.map((s) => dayIndex(s.start)))
  const today = dayIndex(now)
  // the days of the week in order, 0 = Sunday
  const days = Array.from({ length: 7 }, (_, i) => (st.weekStart + i) % 7)
  const trainedNames = days.filter((_, i) => trained.has(i)).map((d) => dateFormat({ weekday: 'long' }).format(new Date(2024, 0, 7 + d)))
  return (
    <section class="week-card" aria-labelledby="week-label">
      <div class="row-between">
        <h2 id="week-label" class="week-label">
          {tr('This week')}
        </h2>
        <button class="week-link" onClick={() => go('progress', undefined, true)}>
          {tr('Progress')} <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
      <div class="week-stats">
        <div>
          <b class="tnum">{thisWeek.length}</b>
          <span>{thisWeek.length === 1 ? tr('Workout') : tr('Workouts')}</span>
        </div>
        <div>
          <b class="tnum">{sets}</b>
          <span>{tr('Sets')}</span>
        </div>
        <div>
          <b class="tnum">{streak}</b>
          <span>{tr('Week streak')}</span>
        </div>
      </div>
      <div
        class="week-days"
        role="img"
        aria-label={trainedNames.length ? tr('Trained on {days}', { days: listAnd(trainedNames) }) : tr('No workouts yet this week')}
      >
        {days.map((d, i) => (
          <span key={d} class={`${trained.has(i) ? 'done' : ''} ${i === today ? 'today' : ''}`} aria-hidden="true">
            {weekdayLetter(d)}
          </span>
        ))}
      </div>
    </section>
  )
}

// thumbnails of the 3D body, kept while the app is open
const thumbs = new Map<string, string>()

/** The last workout: the body it built, its name and what the volume weighs. */
function LastWorkout({ s }: { s: Session }) {
  const look = lookOf(settings.value)
  const u = settings.value.units
  const work = useMemo(() => muscleWork([s], exById.value), [s, exById.value])
  const key = `${s.id}:${lookKey(look)}:${[...work].map(([m, v]) => `${m}${v}`).join()}`
  const [src, setSrc] = useState(() => thumbs.get(key) ?? null)
  useEffect(() => {
    const have = thumbs.get(key)
    if (have) return setSrc(have)
    if (!work.size) return setSrc(null)
    let alive = true
    bodyThumbnail(work, look, 168, 208)
      .then((url) => {
        if (!url) return
        thumbs.set(key, url)
        if (alive) setSrc(url)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key])
  const equiv = useMemo(() => workoutEquivalents(history.value).get(s.id), [history.value, s.id, pairs.value])
  const t = sessionTotals(s)
  return (
    <button class="card last-card" onClick={() => go('summary', s.id)}>
      <span class="last-body" aria-hidden="true">
        {src && <img src={src} alt="" />}
      </span>
      <span class="grow last-text">
        <span class="last-when">{tr('Last workout · {when}', { when: relativeDay(s.start) })}</span>
        <strong>{workoutName(s.name)}</strong>
        <span class="muted small-text">
          {t.volume > 0 ? (
            <>
              <b class="last-vol">
                {compact(kgTo(t.volume, u))} {weightUnit(u)}
              </b>
              {equiv ? tr(', the weight of {thing}', { thing: equiv.text }) : ''}
            </>
          ) : (
            `${plural(t.sets, 'set')} · ${fmtLength(t.duration)}`
          )}
        </span>
      </span>
      <ChevronRight size={18} class="chev" aria-hidden="true" />
    </button>
  )
}

function RoutineCard({ r }: { r: Routine }) {
  const first = r.items[0] && getEx(r.items[0].ex)
  const sets = r.items.reduce((n, it) => n + (it.sets || 0), 0)
  const start = async () => {
    if (activeSession.value) {
      toast(tr('Finish or discard the current workout first'))
      go('session', activeSession.value.id)
      return
    }
    const s = startWorkout({ routine: r })
    go('session', s.id)
  }
  const menu = () =>
    openMenu(
      [
        { label: tr('Edit routine'), icon: <Pencil size={18} />, run: () => go('routine', r.id) },
        {
          label: tr('Duplicate'),
          icon: <Copy size={18} />,
          run: () =>
            saveRoutine({ ...structuredClone(r), id: uid(), name: tr('{name} (copy)', { name: r.name }), created: Date.now(), updated: Date.now(), lastUsed: undefined }),
        },
        {
          label: tr('Delete routine'),
          danger: true,
          icon: <Trash2 size={18} />,
          run: async () => {
            if (await confirm(tr('Delete “{name}”?', { name: r.name }), { ok: tr('Delete'), danger: true })) await deleteRoutine(r.id)
          },
        },
      ],
      r.name,
    )
  return (
    <div class="card routine">
      <button class="routine-main grow" onClick={start} aria-label={tr('Start {name}', { name: r.name })}>
        {first && first.id !== '?' ? (
          <Thumb ex={first} size={52} h={52} />
        ) : (
          <span class="thumb routine-ph" aria-hidden="true">
            {r.name.trim()[0]?.toUpperCase() || '·'}
          </span>
        )}
        <span class="routine-text">
          <strong>{r.name}</strong>
          <span class="muted small-text">{r.items.length ? `${plural(r.items.length, 'exercise')} · ${plural(sets, 'set')}` : tr('No exercises yet')}</span>
          {r.lastUsed && <span class="muted small-text">{tr('Last done {when}', { when: relativeDay(r.lastUsed) })}</span>}
        </span>
      </button>
      <div class="routine-actions">
        <button class="icon-btn" aria-label={tr('Options for {name}', { name: r.name })} onClick={menu}>
          <Ellipsis size={20} />
        </button>
        <button class="icon-btn play" aria-label={tr('Start {name}', { name: r.name })} onClick={start}>
          <Play size={18} fill="currentColor" />
        </button>
      </div>
    </div>
  )
}

export function HomeScreen() {
  const st = settings.value
  const now = Date.now()
  const first = st.name?.trim().split(/\s+/)[0]
  const list = [...routines.value].sort((a, b) => (b.lastUsed ?? b.updated) - (a.lastUsed ?? a.updated))
  const last = history.value[0]
  const needsBackup = !cloud.value.key && history.value.length >= 5 && (!st.lastBackup || now - st.lastBackup > 30 * 86_400_000)
  const brandNew = ready.value && !cloud.value.key && !history.value.length && !routines.value.length && !activeSession.value
  return (
    <div class="home">
      <header class="home-head">
        <div class="grow">
          <p class="kicker">{fmtLongDay(now)}</p>
          <h1 class="home-title">
            {greeting(new Date(now).getHours())}
            {first ? `, ${first}` : ''}
          </h1>
        </div>
        <button class="avatar" aria-label={tr('Settings')} onClick={() => go('settings')}>
          {first ? first[0].toUpperCase() : <UserRound size={20} />}
        </button>
      </header>
      <div class="page">
        <WeekCard />
        {activeSession.value ? (
          <ActiveCard />
        ) : (
          <button
            class="btn btn-primary wide big cta"
            onClick={() => {
              const s = startWorkout()
              go('session', s.id)
            }}
          >
            <Plus size={22} /> {tr('Start empty workout')}
          </button>
        )}
        {bodyOn.value && <BodyCard />}
        {last && <LastWorkout s={last} />}
        <InstallCard />
        {needsBackup && (
          <button class="card notice" onClick={() => go('settings')}>
            <span class="tile-icon" aria-hidden="true">
              <Download size={20} />
            </span>
            <span class="grow">
              <strong>{tr('Back up your data')}</strong>
              <span class="muted block small-text">{tr('Your workouts live only on this phone. Turn on cloud backup or save a backup file in Settings.')}</span>
            </span>
          </button>
        )}
        {brandNew && (
          <button
            class="card notice"
            onClick={() => {
              cloudRestoreRequested.value = true
              go('settings')
            }}
          >
            <span class="tile-icon" aria-hidden="true">
              <CloudDownload size={20} />
            </span>
            <span class="grow">
              <strong>{tr('New phone? Get your data back')}</strong>
              <span class="muted block small-text">{tr('Restore from your cloud backup with your backup key.')}</span>
            </span>
          </button>
        )}
        <div class="row-between section-head">
          <h2>{tr('Routines')}</h2>
          <button class="btn btn-text" onClick={() => go('routine', 'new')}>
            <Plus size={16} /> {tr('New routine')}
          </button>
        </div>
        {list.length === 0 ? (
          <div class="card empty-card">
            <p>
              <strong>{tr('Save the workouts you repeat.')}</strong>
            </p>
            <p class="muted small-text">{tr('A routine is a list of exercises and sets — start it with one tap and it fills in what you lifted last time.')}</p>
            <button class="btn btn-primary btn-sm" onClick={() => go('routine', 'new')}>
              <Plus size={16} /> {tr('Create routine')}
            </button>
          </div>
        ) : (
          list.map((r) => <RoutineCard key={r.id} r={r} />)
        )}
      </div>
    </div>
  )
}
