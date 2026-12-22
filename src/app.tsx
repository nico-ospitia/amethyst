import { ChartColumn, Disc3, Dumbbell, History, ListChecks } from 'lucide-preact'
import { useEffect, useLayoutEffect, useState } from 'preact/hooks'
import { useRegisterSW } from 'virtual:pwa-register/preact'
import { PreviewLayer } from './components/photos'
import { TickSwitch } from './components/tick'
import { Dialogs, Toasts } from './components/ui'
import { library, libraryError } from './lib/exercises'
import { msg, tr, trIn } from './lib/i18n'
import { go, route, type Tab } from './lib/router'
import { restLeft, rest, stopRest } from './lib/rest'
import { endSplash } from './lib/splash'
import { activeSession, body, memoryOnly, ready, sessions, settings } from './lib/state'
import { Onboarding } from './screens/onboarding'
import { fmtDuration } from './lib/units'
import { workoutName } from './lib/util'
import { BodyScreen } from './screens/body'
import { ExerciseScreen, LibraryScreen } from './screens/exercise'
import { HistoryScreen } from './screens/history'
import { HomeScreen } from './screens/home'
import { PlatesScreen } from './screens/plates'
import { ProgressScreen } from './screens/progress'
import { RoutineScreen } from './screens/routine'
import { SessionScreen } from './screens/session'
import { SettingsScreen } from './screens/settings'
import { SummaryScreen } from './screens/summary'

let resumed = false

const TABS: { tab: Tab; label: string; icon: typeof Dumbbell }[] = [
  { tab: 'workout', label: msg('Workout'), icon: Dumbbell },
  { tab: 'history', label: msg('History'), icon: History },
  { tab: 'exercises', label: msg('Exercises'), icon: ListChecks },
  { tab: 'plates', label: msg('Plates'), icon: Disc3 },
  { tab: 'progress', label: msg('Progress'), icon: ChartColumn },
]

function TabBar({ current }: { current: string }) {
  return (
    <nav class="tabbar" aria-label={tr('Main')}>
      {TABS.map(({ tab, label, icon: Icon }) => (
        <button key={tab} class={current === tab ? 'on' : ''} aria-current={current === tab ? 'page' : undefined} onClick={() => go(tab, undefined, true)}>
          <Icon size={22} />
          <span>{trIn('tab', label)}</span>
        </button>
      ))}
    </nav>
  )
}

function ResumeBar() {
  const s = activeSession.value
  const r = rest.value
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  if (!s) return null
  return (
    <button class="resume-bar" onClick={() => go('session', s.id)}>
      <span class="pulse" aria-hidden="true" />
      <span class="grow">{workoutName(s.name)}</span>
      <span class="tnum">{r && !r.over ? tr('Rest {time}', { time: fmtDuration(restLeft(r)) }) : fmtDuration((Date.now() - s.start) / 1000)}</span>
      <strong>{tr('Resume')}</strong>
    </button>
  )
}

function UpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return
      // look for a new version every hour and whenever the app comes back to the foreground
      setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => {})
      })
    },
  })
  if (!needRefresh) return null
  return (
    <div class="update-banner" role="status">
      <span class="grow">{tr('A new version of Amethyst is ready.')}</span>
      <button class="btn btn-light btn-sm" onClick={() => updateServiceWorker(true)}>
        {tr('Update')}
      </button>
      <button class="btn-text on-band" onClick={() => setNeedRefresh(false)}>
        {tr('Later')}
      </button>
    </div>
  )
}

/** Keep the screen on while a workout is open (where the browser supports it). */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let alive = true
    const get = async () => {
      try {
        if (document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen')
        if (!alive) void lock?.release()
      } catch {
        /* not allowed (battery saver etc.) */
      }
    }
    void get()
    const onVis = () => document.visibilityState === 'visible' && get()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVis)
      void lock?.release()
    }
  }, [on])
}

/** page background per theme (--bg), for the browser's own bars */
const BAR_COLOR = { light: '#f2f2f7', dark: '#09080d' } as const

export function App() {
  const r = route.value
  const st = settings.value
  useEffect(() => {
    const root = document.documentElement
    if (st.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = st.theme
    // Browser bars follow the app's theme: each theme-color meta answers one system scheme,
    // so a forced theme sets both to its own colour.
    for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      const scheme = m.media.includes('dark') ? 'dark' : 'light'
      m.content = BAR_COLOR[st.theme === 'system' ? scheme : st.theme]
    }
  }, [st.theme])
  useWakeLock(r.name === 'session' && !!activeSession.value && activeSession.value.id === r.id && st.keepAwake)
  const activeId = activeSession.value?.id
  useEffect(() => {
    if (!activeId) stopRest()
  }, [activeId])

  // Screens wait for the workouts and the exercise list: loads (two dumbbells or one) need both.
  const loaded = ready.value && (library.value.length > 0 || !!libraryError.value)

  // Opening the app (or reopening it after it was closed) goes straight back to a workout in progress.
  useEffect(() => {
    if (!loaded || resumed) return
    resumed = true
    const s = activeSession.value
    if (s && route.value.name === 'workout') go('session', s.id)
  }, [loaded])

  // the gem in index.html covers the screen until there is something to show
  useLayoutEffect(() => {
    if (loaded) endSplash()
  }, [loaded])
  if (!loaded) return null

  // first run on this phone: ask the basics (never shown once there is any data)
  if (!st.onboarded && !st.height && !sessions.value.length && !body.value.length)
    return (
      <>
        <Onboarding />
        <Dialogs />
      </>
    )

  const isTab = r.name === 'workout' || r.name === 'history' || r.name === 'exercises' || r.name === 'plates' || r.name === 'progress'
  let screen
  switch (r.name) {
    case 'workout':
      screen = <HomeScreen />
      break
    case 'history':
      screen = <HistoryScreen />
      break
    case 'exercises':
      screen = <LibraryScreen />
      break
    case 'plates':
      screen = <PlatesScreen />
      break
    case 'progress':
      screen = <ProgressScreen />
      break
    case 'session':
      screen = <SessionScreen key={r.id} id={r.id!} />
      break
    case 'summary':
      screen = <SummaryScreen key={r.id} id={r.id!} />
      break
    case 'exercise':
      screen = <ExerciseScreen key={r.id} id={r.id!} />
      break
    case 'routine':
      screen = <RoutineScreen key={r.id} id={r.id!} />
      break
    case 'settings':
      screen = <SettingsScreen />
      break
    case 'body':
      screen = <BodyScreen />
      break
  }
  return (
    <div class={`app ${isTab ? 'has-tabs' : ''}`}>
      <UpdateBanner />
      {memoryOnly.value && <div class="warn-banner">{tr('This browser is blocking storage — workouts won\'t be saved after you close it.')}</div>}
      {libraryError.value && <div class="warn-banner">{tr("Couldn't load the exercise list ({error}). Check your connection and reopen the app.", { error: libraryError.value })}</div>}
      <main class="screen">{screen}</main>
      {isTab && r.name !== 'workout' && <ResumeBar />}
      {isTab && <TabBar current={r.name} />}
      <Toasts />
      <Dialogs />
      <PreviewLayer />
      <TickSwitch />
    </div>
  )
}
