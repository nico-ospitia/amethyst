import { signal } from '@preact/signals'
import { useEffect, useLayoutEffect } from 'preact/hooks'
import { registerSW } from 'virtual:pwa-register'
import { WorkoutIsland } from './components/island'
import { PreviewLayer } from './components/photos'
import { TabBar } from './components/tabbar'
import { TickSwitch } from './components/tick'
import { Dialogs, Toasts } from './components/ui'
import { gate } from './lib/enter'
import { library, libraryError } from './lib/exercises'
import { firstRun } from './lib/first-run'
import { tr } from './lib/i18n'
import { holdPage } from './lib/page'
import { go, route, TABS } from './lib/router'
import { stopRest } from './lib/rest'
import { endSplash } from './lib/splash'
import { activeSession, memoryOnly, ready, settings } from './lib/state'
import { BodyScreen } from './screens/body'
import { EnterScreen } from './screens/enter'
import { ExerciseScreen, LibraryScreen } from './screens/exercise'
import { FirstRun } from './screens/first'
import { FriendScreen, FriendWorkoutScreen } from './screens/friend'
import { FriendsScreen } from './screens/friends'
import { HistoryScreen } from './screens/history'
import { HomeScreen } from './screens/home'
import { ProgressScreen } from './screens/progress'
import { RoutineScreen } from './screens/routine'
import { RoutinePreviewScreen } from './screens/routine-preview'
import { SessionScreen } from './screens/session'
import { SettingsScreen } from './screens/settings'
import { SummaryScreen } from './screens/summary'
import { TemplatesScreen } from './screens/templates'

let resumed = false

/** There's a new version, waiting for a yes. */
const newVersion = signal(false)
let update: (() => Promise<void>) | undefined

/** Once: the banner is drawn again in each frame of the app. */
function watchVersions() {
  update ??= registerSW({
    immediate: true,
    onNeedRefresh: () => (newVersion.value = true),
    onRegisteredSW(_url, reg) {
      if (!reg) return
      // look for a new version every hour and whenever the app comes back to the foreground
      setInterval(() => void reg.update().catch(() => {}), 60 * 60 * 1000)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => {})
      })
    },
  })
}

function UpdateBanner() {
  useEffect(watchVersions, [])
  if (!newVersion.value) return null
  return (
    <div class="update-banner" role="status">
      <span class="grow">{tr('A new version of Amethyst is ready.')}</span>
      <button class="btn btn-light btn-sm" onClick={() => update?.()}>
        {tr('Update')}
      </button>
      <button class="btn-text on-band" onClick={() => (newVersion.value = false)}>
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

/** page background per theme (--bg), for the browser's own bars; and over the violet (--hero-2) */
const BAR_COLOR = { light: '#f6f2f8', dark: '#0a0610' } as const
const VIOLET_BAR = { light: '#5a14a8', dark: '#430f86' } as const

export function App() {
  const r = route.value
  const st = settings.value
  // read here, with the settings: an effect can come later than them, and would put the theme of the defaults for a moment
  const isRead = ready.value
  // nothing here yet, or not in an account: that, and nothing else
  const alone = isRead && (firstRun.value || gate.value)
  useEffect(() => {
    // until the settings are read, the one index.html put
    if (!isRead) return
    const root = document.documentElement
    if (st.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = st.theme
    try {
      localStorage.setItem('theme', st.theme)
    } catch {
      /* without storage it opens in dark */
    }
    // Browser bars follow the app's theme: each theme-color meta answers one system scheme,
    // so a forced theme sets both to its own colour.
    for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      const scheme = m.media.includes('dark') ? 'dark' : 'light'
      m.content = (alone ? VIOLET_BAR : BAR_COLOR)[st.theme === 'system' ? scheme : st.theme]
    }
  }, [isRead, st.theme, alone])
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

  // the opening covers the app until there's something to show, and longer; never with a workout in progress, now or the next time
  useLayoutEffect(() => {
    if (loaded) endSplash(!!activeId)
  }, [loaded])
  useEffect(() => {
    if (!loaded) return
    try {
      if (activeId) localStorage.setItem('training', '1')
      else localStorage.removeItem('training')
    } catch {
      /* without storage it plays */
    }
  }, [loaded, activeId])
  if (!loaded) return null

  const memory = memoryOnly.value && <div class="warn-banner">{tr('This browser is blocking storage — workouts won\'t be saved after you close it.')}</div>
  if (alone)
    return (
      <>
        <main key={firstRun.value ? 'first' : 'enter'} class="screen" ref={holdPage}>
          <UpdateBanner />
          {memory}
          {firstRun.value ? <FirstRun /> : <EnterScreen />}
        </main>
        <Toasts />
        <Dialogs />
      </>
    )

  const isTab = (TABS as readonly string[]).includes(r.name)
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
    case 'friends':
      screen = <FriendsScreen invite={r.id} />
      break
    case 'friend':
      screen = <FriendScreen key={r.id} id={Number(r.id)} />
      break
    case 'friend-workout':
      screen = <FriendWorkoutScreen key={r.id} id={r.id!} />
      break
    case 'templates':
      screen = <TemplatesScreen />
      break
    case 'preview':
      screen = <RoutinePreviewScreen key={r.id} id={r.id!} />
      break
  }
  return (
    <div class={`app ${isTab ? 'has-tabs' : ''}`}>
      <main class="screen" ref={holdPage}>
        <UpdateBanner />
        {memory}
        {libraryError.value && <div class="warn-banner">{tr("Couldn't load the exercise list ({error}). Check your connection and reopen the app.", { error: libraryError.value })}</div>}
        {screen}
      </main>
      {isTab && r.name !== 'workout' && <WorkoutIsland />}
      {isTab && <TabBar current={r.name} />}
      <Toasts />
      <Dialogs />
      <PreviewLayer />
      <TickSwitch />
    </div>
  )
}
