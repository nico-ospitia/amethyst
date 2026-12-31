import { signal } from '@preact/signals'
import { Check, ChevronRight, Play, Plus } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { type Look, lookKey, lookOf } from '../lib/avatar'
import { getEx } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { FOCUS_LABEL, PLACE_LABEL, routineMinutes, routineOf, routineWork } from '../lib/plan'
import { go } from '../lib/router'
import { history, routines, settings } from '../lib/state'
import { calm } from '../lib/stills'
import { type Focus, FOCUSES, type Level, LEVELS, type Place, PLACES, templateId, templateOf, TEMPLATES } from '../lib/templates'
import type { Routine } from '../lib/types'
import { DAY, plural } from '../lib/util'
import { bodyPoster } from './body3d'
import { Thumb } from './exercise-ui'
import { Tick } from './tick'
import { Pick } from './ui'

/*
 * The routines there are to choose from, mine and the library's (templates.ts), wherever they're shown: in Exercises,
 * when starting a workout, and on the library's own page. A tap on one opens its page (screens/routine-preview.tsx).
 */

/** "6 exercises, 45 min" */
const size = (r: Routine) => (r.items.length ? tr('{exercises}, {n} min', { exercises: plural(r.items.length, 'exercise'), n: routineMinutes(r) }) : tr('No exercises yet'))

// ------------------------------------------------------------------ the library
/** What was picked last; at first, the place that goes with the equipment, and the level they said or the one of their workouts, the higher. */
const placeNow = signal<Place | null>(null)
const levelNow = signal<Level | null>(null)
const usualPlace = (): Place => {
  const have = settings.value.equipment
  const any = (...kinds: string[]) => kinds.some((q) => have?.includes(q))
  return !have || any('machine', 'cable') ? 'gym' : any('dumbbell', 'barbell', 'kettlebell') ? 'basic' : 'home'
}
const usualLevel = (): Level => {
  const all = history.value
  const since = (Date.now() - (all[all.length - 1]?.start ?? Date.now())) / DAY
  const theirs = all.length < 12 || since < 60 ? 1 : all.length < 60 || since < 365 ? 2 : 3
  return Math.max(theirs, settings.value.level ?? 1) as Level
}

/** The library: a place, a level, and a routine of each kind for them. */
export function Library({ title }: { title?: string }) {
  const place = placeNow.value ?? usualPlace()
  const level = levelNow.value ?? usualLevel()
  return (
    <section class="lib">
      <div class="lib-head">
        {title && <h2>{title}</h2>}
        <Pick label={tr('Place')} value={place} options={PLACES.map((p) => ({ value: p, label: tr(PLACE_LABEL[p]) }))} onChange={(p) => (placeNow.value = p)} />
        <Pick label={tr('Level')} value={String(level)} options={LEVELS.map((n) => ({ value: String(n), label: tr('Level {n}', { n }) }))} onChange={(n) => (levelNow.value = +n as Level)} />
      </div>
      <ul class="lib-rows">
        {FOCUSES.map((focus) => {
          const t = templateOf(templateId(place, focus, level))!
          const mine = routines.value.some((r) => r.from === t.id)
          return (
            <li key={focus}>
              <button class="lib-row" onClick={() => go('preview', t.id)}>
                <FocusBody focus={focus} />
                <span class="lib-text">
                  <strong>{tr(FOCUS_LABEL[focus])}</strong>
                  <span>{size(routineOf(t))}</span>
                </span>
                {mine && <Check size={18} role="img" aria-label={tr('In your routines')} class="lib-mine" />}
                <ChevronRight size={18} class="chev" aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** The sets each muscle gets in the routines of a focus, all of them together. */
const workOf = (focus: Focus) => routineWork(TEMPLATES.filter((t) => t.focus === focus).flatMap((t) => routineOf(t).items))

/** Points: the size of the whole body, of which each row shows the part that works (app.css). */
const W = 84
const H = 118
const pictures = new Map<string, string>()
/** One at a time, so that the page can move meanwhile. */
let turn: Promise<unknown> = Promise.resolve()

async function picture(key: string, focus: Focus, look: Look): Promise<string | undefined> {
  if (!pictures.has(key)) {
    await calm()
    // what pulls is on the back
    const url = await bodyPoster(workOf(focus), look, W * 3, H * 3, { angle: focus === 'pull' ? Math.PI - 0.5 : 0.5, amount: focus === 'core' ? 0.55 : 1 })
    if (url) pictures.set(key, url)
  }
  return pictures.get(key)
}

/** Your avatar with the muscles of the focus grown. */
function FocusBody({ focus }: { focus: Focus }) {
  const look = lookOf(settings.value)
  const key = `${focus}|${lookKey(look)}`
  const [src, setSrc] = useState(() => pictures.get(key))
  useEffect(() => {
    let alive = true
    turn = turn.then(() => alive && picture(key, focus, look).then((url) => alive && setSrc(url))).catch(() => {})
    return () => {
      alive = false
    }
  }, [key])
  return (
    <span class={`lib-body of-${focus}`} aria-hidden="true">
      {src && <img src={src} alt="" />}
    </span>
  )
}

// ------------------------------------------------------------------ mine
/** My routines, the ones done last first. */
export const myRoutines = () => [...routines.value].sort((a, b) => (b.lastUsed ?? b.updated) - (a.lastUsed ?? a.updated))

/** The photo of its first exercise, or its initial. */
function RoutinePhoto({ r, w, h }: { r: Routine; w: number; h: number }) {
  const ex = r.items[0] && getEx(r.items[0].ex)
  if (ex && ex.id !== '?') return <Thumb ex={ex} size={w} h={h} />
  return (
    <span class="thumb routine-ph" style={{ width: w, height: h }} aria-hidden="true">
      {r.name.trim()[0]?.toUpperCase() || '·'}
    </span>
  )
}

/** Mine one under the other, each with its button to start it at once. */
export function MyRoutineRows({ onStart }: { onStart: (r: Routine) => void }) {
  const list = myRoutines()
  if (!list.length)
    return (
      <button class="lib-new" onClick={() => go('routine', 'new')}>
        <Plus size={20} aria-hidden="true" /> {tr('New routine')}
      </button>
    )
  return (
    <ul class="lib-rows">
      {list.map((r) => (
        <li key={r.id} class="lib-both">
          <button class="lib-row" onClick={() => go('preview', r.id)}>
            <RoutinePhoto r={r} w={52} h={52} />
            <span class="lib-text">
              <strong>{r.name}</strong>
              <span>{size(r)}</span>
            </span>
          </button>
          {r.items.length > 0 && (
            <button class="icon-btn lib-play" aria-label={tr('Start {name}', { name: r.name })} onClick={() => onStart(r)}>
              <Play size={18} fill="currentColor" />
              <Tick leaves />
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

/** Mine side by side. */
export function MyRoutineCards() {
  return (
    <div class="mini-row">
      {myRoutines().map((r) => (
        <button key={r.id} class="mini" onClick={() => go('preview', r.id)}>
          <RoutinePhoto r={r} w={116} h={78} />
          <strong>{r.name}</strong>
          <span>{r.items.length ? tr('{n} min', { n: routineMinutes(r) }) : tr('No exercises yet')}</span>
        </button>
      ))}
      <button class="mini mini-new" onClick={() => go('routine', 'new')}>
        <span class="thumb" aria-hidden="true">
          <Plus size={22} />
        </span>
        <strong>{tr('New routine')}</strong>
      </button>
    </div>
  )
}
