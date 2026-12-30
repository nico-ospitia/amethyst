import { ChevronRight, Download, Play, Smartphone, UserRound, X } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { Face } from '../components/face'
import { FriendsButton } from '../components/friends-ui'
import { StreakGeode } from '../components/geode'
import { Glint } from '../components/glint'
import { HomeBody } from '../components/home-body'
import { asking, StartSheet } from '../components/start'
import { TaggedCards } from '../components/together'
import { useScrolled } from '../components/ui'
import { isInstalled, onIPhone } from '../lib/device'
import { listAnd, msg, tr, trIn } from '../lib/i18n'
import { cameBack, go } from '../lib/router'
import { activeSession, history, settings, updateSettings } from '../lib/state'
import { sessionTotals } from '../lib/stats'
import { fmtDuration } from '../lib/units'
import { dateFormat, startOfWeek, WEEK_START, weekdayLetter } from '../lib/util'
import { progressPart } from './progress'

type BIPEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferredPrompt: BIPEvent | null = null
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  deferredPrompt = e as BIPEvent
})

function InstallCard() {
  const [, force] = useState(0)
  useEffect(() => {
    const on = () => force((n) => n + 1)
    addEventListener('beforeinstallprompt', on)
    return () => removeEventListener('beforeinstallprompt', on)
  }, [])
  if (isInstalled() || settings.value.installDismissed) return null
  const ios = onIPhone()
  return (
    <section class="card install">
      <span class="tile-icon" aria-hidden="true">
        <Smartphone size={20} />
      </span>
      <div class="grow">
        <h2>{tr('Install on your phone')}</h2>
        {ios ? (
          <p class="muted small-text">{tr('In Safari, tap Share, then “Add to Home Screen”. It then opens like an app and works without internet: log in there with your account.')}</p>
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

/** The one button there is: to start a workout, or to go back to the one in progress. */
function StartButton() {
  const s = activeSession.value
  const [, tick] = useState(0)
  useEffect(() => {
    if (!s) return
    // it's here by going back from a routine, and a workout started meanwhile
    asking.value = null
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [s?.id])
  return (
    <button class="btn btn-primary wide big cta" onClick={() => (s ? go('session', s.id) : (asking.value = 'how'))}>
      {s ? (
        <>
          <span class="going" aria-hidden="true" />
          {tr('Resume')} <span class="tnum">{fmtDuration((Date.now() - s.start) / 1000)}</span>
        </>
      ) : (
        <>
          <Play size={19} strokeWidth={2.4} aria-hidden="true" /> {tr('Start workout')}
        </>
      )}
    </button>
  )
}

/** This week on a violet card: its workouts and sets, the streak as a geode, and a dot per day (filled when you trained). */
function WeekCard() {
  const now = Date.now()
  const wk = startOfWeek(now, WEEK_START)
  const thisWeek = history.value.filter((s) => s.start >= wk)
  const sets = thisWeek.reduce((n, s) => n + sessionTotals(s).sets, 0)
  const dayIndex = (ts: number) => (new Date(ts).getDay() - WEEK_START + 7) % 7
  const trained = new Set(thisWeek.map((s) => dayIndex(s.start)))
  const today = dayIndex(now)
  // the days of the week in order, 0 = Sunday
  const days = Array.from({ length: 7 }, (_, i) => (WEEK_START + i) % 7)
  const trainedNames = days.filter((_, i) => trained.has(i)).map((d) => dateFormat({ weekday: 'long' }).format(new Date(2024, 0, 7 + d)))
  return (
    <section class="week-card" aria-labelledby="week-label">
      <Glint />
      <div class="row-between">
        <h2 id="week-label" class="week-label">
          {tr('This week')}
        </h2>
        <button class="week-link" onClick={() => ((progressPart.value = 'training'), go('progress', undefined, true))}>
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
      </div>
      <StreakGeode />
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

/** The week, your body as it is now and one button: what doesn't fit under them is a scroll away. */
export function HomeScreen() {
  const first = settings.value.name?.trim()[0]
  const down = useScrolled(4)
  useState(() => {
    if (!cameBack) asking.value = null
  })
  return (
    <>
      <div class="home">
        <div class={`under-clock ${down ? 'on' : ''}`} />
        <h1 class="sr-only">{trIn('tab', msg('Workout'))}</h1>
        <header class="home-head">
          <FriendsButton />
          <button class="avatar" aria-label={tr('Settings')} onClick={() => go('settings')}>
            <Face>{first ? first.toUpperCase() : <UserRound size={20} />}</Face>
          </button>
        </header>
        <TaggedCards few />
        <WeekCard />
        <HomeBody />
        <StartButton />
      </div>
      <InstallCard />
      <StartSheet />
    </>
  )
}
