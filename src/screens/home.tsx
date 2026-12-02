import { CloudDownload, Copy, Download, Ellipsis, Pencil, Play, Plus, Settings as Gear, Smartphone, Trash2, X } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { Gem } from '../components/gem'
import { confirm, openMenu, Stat, toast } from '../components/ui'
import { exName, getEx } from '../lib/exercises'
import { go } from '../lib/router'
import { cloudRestoreRequested } from '../components/cloud'
import { cloud } from '../lib/cloud'
import { activeSession, deleteRoutine, history, ready, routines, saveRoutine, settings, updateSettings } from '../lib/state'
import { sessionTotals, weekStreak } from '../lib/stats'
import type { Routine } from '../lib/types'
import { fmtDuration } from '../lib/units'
import { plural, relativeDay, startOfWeek, uid } from '../lib/util'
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
      <Smartphone size={22} aria-hidden="true" />
      <div class="grow">
        <h2>Install on your phone</h2>
        {ios ? (
          <p class="muted small-text">In Safari, tap Share, then “Add to Home Screen”. It then opens like an app and works without internet.</p>
        ) : deferredPrompt ? (
          <p class="muted small-text">Add Amethyst to your home screen. It works without internet.</p>
        ) : (
          <p class="muted small-text">In your browser menu, choose “Install app” or “Add to Home screen”. It works without internet.</p>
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
            <Download size={16} /> Install
          </button>
        )}
      </div>
      <button class="icon-btn small" aria-label="Dismiss" onClick={() => updateSettings({ installDismissed: true })}>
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
        <strong>{s.name}</strong>
        <span class="muted block">
          In progress · <span class="tnum">{fmtDuration((Date.now() - s.start) / 1000)}</span> · {plural(done, 'set')}
        </span>
      </span>
      <span class="btn btn-primary btn-sm">Resume</span>
    </button>
  )
}

function RoutineCard({ r }: { r: Routine }) {
  const lang = settings.value.lang
  const names = r.items.map((it) => exName(getEx(it.ex), lang))
  const start = async () => {
    if (activeSession.value) {
      toast('Finish or discard the current workout first')
      go('session', activeSession.value.id)
      return
    }
    const s = startWorkout({ routine: r })
    go('session', s.id)
  }
  const menu = () =>
    openMenu(
      [
        { label: 'Edit routine', icon: <Pencil size={18} />, run: () => go('routine', r.id) },
        {
          label: 'Duplicate',
          icon: <Copy size={18} />,
          run: () => saveRoutine({ ...structuredClone(r), id: uid(), name: `${r.name} (copy)`, created: Date.now(), updated: Date.now(), lastUsed: undefined }),
        },
        {
          label: 'Delete routine',
          danger: true,
          icon: <Trash2 size={18} />,
          run: async () => {
            if (await confirm(`Delete “${r.name}”?`, { ok: 'Delete', danger: true })) await deleteRoutine(r.id)
          },
        },
      ],
      r.name,
    )
  return (
    <div class="card routine">
      <button class="routine-main grow" onClick={start} aria-label={`Start ${r.name}`}>
        <strong>{r.name}</strong>
        <span class="muted small-text routine-list">{names.slice(0, 5).join(' · ') || 'No exercises yet'}{names.length > 5 ? ` · +${names.length - 5}` : ''}</span>
        <span class="muted small-text">
          {plural(r.items.length, 'exercise')}
          {r.lastUsed ? ` · last done ${relativeDay(r.lastUsed)}` : ''}
        </span>
      </button>
      <div class="routine-actions">
        <button class="icon-btn" aria-label={`Options for ${r.name}`} onClick={menu}>
          <Ellipsis size={20} />
        </button>
        <button class="icon-btn play" aria-label={`Start ${r.name}`} onClick={start}>
          <Play size={20} />
        </button>
      </div>
    </div>
  )
}

export function HomeScreen() {
  const st = settings.value
  const now = Date.now()
  const wk = startOfWeek(now, st.weekStart)
  const thisWeek = history.value.filter((s) => s.start >= wk)
  const sets = thisWeek.reduce((n, s) => n + sessionTotals(s).sets, 0)
  const streak = weekStreak(history.value, st.weekStart)
  const list = [...routines.value].sort((a, b) => (b.lastUsed ?? b.updated) - (a.lastUsed ?? a.updated))
  const needsBackup = !cloud.value.key && history.value.length >= 5 && (!st.lastBackup || now - st.lastBackup > 30 * 86_400_000)
  const brandNew = ready.value && !cloud.value.key && !history.value.length && !routines.value.length && !activeSession.value
  return (
    <div>
      <header class="band">
        <div class="band-row">
          <Gem size={34} />
          <div class="grow">
            <h1 class="brand">Amethyst</h1>
            <p class="band-sub">{new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(now)}</p>
          </div>
          <button class="icon-btn on-band" aria-label="Settings" onClick={() => go('settings')}>
            <Gear size={22} />
          </button>
        </div>
        <div>
          <p class="band-kicker">This week</p>
          <div class="band-stats">
            <Stat label="Workouts" value={thisWeek.length} />
            <Stat label="Sets" value={sets} />
            <Stat label="Week streak" value={streak} />
          </div>
        </div>
        {activeSession.value ? (
          <ActiveCard />
        ) : (
          <button
            class="btn btn-light wide big"
            onClick={() => {
              const s = startWorkout()
              go('session', s.id)
            }}
          >
            <Plus size={22} /> Start empty workout
          </button>
        )}
      </header>
      <div class="page">
        <InstallCard />
        {needsBackup && (
          <button class="card notice" onClick={() => go('settings')}>
            <Download size={20} aria-hidden="true" />
            <span class="grow">
              <strong>Back up your data</strong>
              <span class="muted block small-text">Your workouts live only on this phone. Turn on cloud backup or save a backup file in Settings.</span>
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
            <CloudDownload size={20} aria-hidden="true" />
            <span class="grow">
              <strong>New phone? Get your data back</strong>
              <span class="muted block small-text">Restore from your cloud backup with your backup key.</span>
            </span>
          </button>
        )}
        <div class="row-between section-head">
          <h2>Routines</h2>
          <button class="btn btn-ghost btn-sm" onClick={() => go('routine', 'new')}>
            <Plus size={16} /> New routine
          </button>
        </div>
        {list.length === 0 ? (
          <div class="card empty-card">
            <p>
              <strong>Save the workouts you repeat.</strong>
            </p>
            <p class="muted small-text">A routine is a list of exercises and sets — start it with one tap and it fills in what you lifted last time.</p>
            <button class="btn btn-primary btn-sm" onClick={() => go('routine', 'new')}>
              <Plus size={16} /> Create routine
            </button>
          </div>
        ) : (
          list.map((r) => <RoutineCard key={r.id} r={r} />)
        )}
      </div>
    </div>
  )
}
