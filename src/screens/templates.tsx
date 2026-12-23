import { signal } from '@preact/signals'
import { Check } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { groupName } from '../components/body-state-ui'
import { bodyPoster } from '../components/body3d'
import { InfoHeading, Segmented, toast, TopBar } from '../components/ui'
import { type Look, lookKey, lookOf } from '../lib/avatar'
import { getEx } from '../lib/exercises'
import { msg, tr } from '../lib/i18n'
import { muscleShare } from '../lib/muscles'
import { FOCUS_LABEL, linesOf, PLACE_LABEL, routineMinutes, routineOf, takeCopy } from '../lib/plan'
import { backTo, goOver } from '../lib/router'
import { activeSession, routines, settings } from '../lib/state'
import { calm } from '../lib/stills'
import { type Focus, FOCUSES, LEVELS, type Place, PLACES, type Template, templateId, templateOf, TEMPLATES } from '../lib/templates'
import { fillWorkout } from '../lib/workout'

/** What each place asks for. */
const NEEDS: Record<Place, string> = {
  home: msg("Without equipment: only what's in the house (a chair, a table, a wall)."),
  basic: msg('With dumbbells, a barbell and a bench. From level 2, some ask for a rack or a pull-up bar.'),
  gym: msg('With machines, cables and free weights.'),
}

/** The muscle groups each focus is for, as they're named in the filters. */
const GROUPS: Record<Focus, string[]> = {
  legs: ['quads', 'glutes', 'hamstrings', 'calves'],
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['back', 'shoulders', 'biceps'],
  full: ['quads', 'glutes', 'chest', 'back', 'shoulders'],
  core: ['abs', 'lowerback'],
}

/** The place last looked at; at first, the one that goes with the equipment in Settings. */
const picked = signal<Place | null>(null)
const usualPlace = (): Place => {
  const have = settings.value.equipment
  return !have ? 'gym' : have.length ? 'basic' : 'home'
}

/** The routines ready to be copied: by place, then by focus, each in 3 levels. */
export function TemplatesScreen() {
  const place = picked.value ?? usualPlace()
  return (
    <div>
      <TopBar back title={tr('Routine library')} />
      <div class="page">
        <Segmented wide label={tr('Place')} value={place} options={PLACES.map((p) => ({ value: p, label: tr(PLACE_LABEL[p]) }))} onChange={(p) => (picked.value = p)} />
        <div class="tpl-about">
          <p class="muted small-text">{tr(NEEDS[place])}</p>
          <InfoHeading title={tr('1 to start · 2 after a few months · 3 after a year')}>
            <span>
              {tr('Level 1: exercises that are easy to learn, 2 or 3 sets of 8 to 15 reps. Level 2: free weights or harder variants, 3 sets. Level 3: heavy sets first, with long rests, more sets and supersets.')}
            </span>
            <span>
              {tr("Train each muscle about twice a week, with a day or two in between: Legs, Push and Pull twice each, or Full body 2 or 3 times. You don't need to reach failure: stop when you could still do 1 to 3 more.")}
            </span>
            <span>{tr('When you do the most reps of the range in every set, add 2 to 10% of weight, or go for a harder variant. When all of it gets easy, move up a level.')}</span>
          </InfoHeading>
        </div>
        {FOCUSES.map((focus) => (
          <FocusCard key={focus} place={place} focus={focus} />
        ))}
      </div>
    </div>
  )
}

/** Mine from now on: into the workout just started, if there's nothing in it yet, or to change it. */
async function take(t: Template) {
  const r = await takeCopy(t)
  const s = activeSession.peek()
  if (s && !s.entries.length) {
    fillWorkout(s.id, r)
    backTo('session', s.id)
    return
  }
  toast(tr('Copied to your routines'))
  goOver('workout', 'routine', r.id)
}

function FocusCard({ place, focus }: { place: Place; focus: Focus }) {
  const groups = GROUPS[focus].map(groupName).join(', ')
  return (
    <section class="card tpl">
      <FocusBody focus={focus} />
      <div class="tpl-text">
        <h2>{tr(FOCUS_LABEL[focus])}</h2>
        <p class="muted small-text">{groups[0].toUpperCase() + groups.slice(1).toLowerCase()}</p>
        <div class="tpl-levels">
          {LEVELS.map((level) => {
            const t = templateOf(templateId(place, focus, level))!
            const min = routineMinutes(routineOf(t))
            const mine = routines.value.some((r) => r.from === t.id)
            return (
              <button
                key={level}
                class="tpl-level"
                aria-label={`${tr('{focus}, level {n}, about {min} minutes', { focus: tr(FOCUS_LABEL[focus]), n: level, min })}${mine ? `. ${tr('In your routines')}` : ''}`}
                onClick={() => take(t)}
              >
                <b class="tnum">{level}</b>
                <span>{tr('{n} min', { n: min })}</span>
                {mine && <Check size={14} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}

/** The sets each muscle gets in the routines of a focus, all of them together. */
function workOf(focus: Focus): Map<string, number> {
  const work = new Map<string, number>()
  for (const t of TEMPLATES) {
    if (t.focus !== focus) continue
    for (const { line } of linesOf(t)) for (const [m, v] of muscleShare(getEx(line[0]))) work.set(m, (work.get(m) ?? 0) + v * line[1])
  }
  return work
}

/** Points: how big the body is on each card. */
const W = 84
const H = 118
const pictures = new Map<string, string>()
/** One at a time, so that the page can move meanwhile. */
let turn: Promise<unknown> = Promise.resolve()

async function picture(key: string, focus: Focus, look: Look): Promise<string | undefined> {
  if (!pictures.has(key)) {
    await calm()
    // what pulls is on the back
    const url = await bodyPoster(workOf(focus), look, W * 2, H * 2, { angle: focus === 'pull' ? Math.PI - 0.5 : 0.5, amount: focus === 'core' ? 0.55 : 1 })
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
    <span class="tpl-body" style={{ width: W, height: H }} aria-hidden="true">
      {src && <img src={src} alt="" width={W} height={H} />}
    </span>
  )
}
