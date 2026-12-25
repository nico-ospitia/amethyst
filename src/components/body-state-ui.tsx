import { computed, signal } from '@preact/signals'
import { ArrowLeftRight, ChevronRight, Dumbbell } from 'lucide-preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { lookKey, lookOf } from '../lib/avatar'
import {
  alternative,
  bodyState,
  EQUIPMENT_CHOICES,
  EQUIPMENT_PRESETS,
  type GroupState,
  groupStates,
  looksOf,
  recommend,
  stateIn,
  trainsFor,
} from '../lib/body-state'
import { EQUIPMENT_LABEL, exById, exName, label, MUSCLE_CHIPS, MUSCLE_LABEL } from '../lib/exercises'
import { isFat } from '../lib/health'
import { listAnd, msg, tr } from '../lib/i18n'
import { fmtSets, muscleWork } from '../lib/muscles'
import { go } from '../lib/router'
import { latestFat, latestWeight, listed, sessions, settings, updateSettings, usage } from '../lib/state'
import type { Exercise } from '../lib/types'
import { startOfWeek, WEEK_START } from '../lib/util'
import { Body3D, bodyPoster, looksKey } from './body3d'
import { ExerciseRow } from './exercise-ui'
import { openPreview } from './photos'
import { Chip, Sheet, toast } from './ui'

/*
 * How the body is doing now (body-state.ts) where the app shows it: a card on Home, the suggestions when adding
 * exercises to a workout, and the equipment they're picked for. The screen itself is screens/body.tsx.
 */

/** Now, a few minutes at a time: recovery counts down while the app is open. */
const clock = signal(Date.now())
let ticking = false
function startClock() {
  if (ticking) return
  ticking = true
  setInterval(() => (clock.value = Date.now()), 5 * 60_000)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) clock.value = Date.now()
  })
}

/** Body status is on (Settings). */
export const bodyOn = computed(() => settings.value.bodyState !== false)

/** The muscles left alone get fat on the avatar instead of thin, from the weight, the height and the body fat logged. */
const fat = computed(() => isFat(settings.value.sex ?? 'male', latestWeight.value, settings.value.height, latestFat.value))

/** Every muscle now, from every workout logged (the one in progress counts as of now), by groups and for the 3D body. */
export const bodyNow = computed(() => {
  const all = sessions.value
  const state = bodyState(all, exById.value, clock.value, { idle: settings.value.bodyThin !== false })
  return { state, groups: groupStates(state, all, exById.value), looks: looksOf(state, fat.value) }
})

export function useBodyNow() {
  useEffect(startClock, [])
  return bodyNow.value
}

/** The same `hours` from now, if it only rests. */
export function useBodyIn(hours: number) {
  const now = useBodyNow()
  return useMemo(() => {
    if (!hours) return now
    const state = stateIn(now.state, hours, { idle: settings.value.bodyThin !== false })
    return { state, groups: groupStates(state, sessions.value, exById.value), looks: looksOf(state, now.looks.fat) }
  }, [now, hours])
}

/** Sets per muscle this week, as in Progress (finished workouts). */
const weekWork = computed(() => muscleWork(sessions.value, exById.value, startOfWeek(clock.value, WEEK_START)))

/** What the bubble on the 3D body says about a muscle: its name, its sets this week and when it will have recovered. */
export function MuscleTip({ muscle }: { muscle: string }) {
  const { state } = useBodyNow()
  const sets = weekWork.value.get(muscle) ?? 0
  const left = state.muscles.get(muscle)?.hoursLeft ?? 0
  return (
    <>
      <strong>{label(MUSCLE_LABEL, muscle, settings.value.lang)}</strong>
      <span>{!sets ? tr('No sets this week') : sets <= 1 ? tr('{n} set this week', { n: fmtSets(sets) }) : tr('{n} sets this week', { n: fmtSets(sets) })}</span>
      {bodyOn.value && (
        <span>
          <i class={`dot ${left ? 'dot-red' : 'dot-ready'}`} aria-hidden="true" />
          {left ? tr('Recovered in {time}', { time: fmtLeft(left) }) : tr('Recovered')}
        </span>
      )}
    </>
  )
}
/** The same for Body3D's `tip`. */
export const muscleTip = (muscle: string) => <MuscleTip muscle={muscle} />

const CHIPS = new Map(MUSCLE_CHIPS.map((c) => [c.key, c]))
/** A muscle group's name, as in the exercise filters. */
export const groupName = (key: string) => {
  const c = CHIPS.get(key)
  return c ? (settings.value.lang === 'es' ? c.es : c.en) : key
}

/** "Quads, glutes, hamstrings" */
export const groupNames = (keys: string[]) => {
  const all = keys.map(groupName).join(', ')
  return all.slice(0, 1).toUpperCase() + all.slice(1).toLowerCase()
}

/** "~20 h", "~3 days" until a group is ready. */
export const fmtLeft = (h: number) => (h < 1 ? tr('<1 h') : h < 36 ? tr('~{n} h', { n: Math.round(h) }) : tr('~{n} days', { n: Math.round(h / 24) }))

/** "today", "yesterday", "9 days ago" (calendar days), or not trained since the first workout logged. */
export const fmtSince = (g: GroupState) => {
  if (g.never) return tr('not trained yet')
  return g.ago === 0 ? tr('today') : g.ago === 1 ? tr('yesterday') : tr('{n} days ago', { n: g.ago })
}

/** Groups to train next: the ones left alone longest first. */
export const readyGroups = (groups: GroupState[]) =>
  groups.filter((g) => !g.minor && g.status !== 'recovering').sort((a, b) => b.days - a.days || a.sets14 - b.sets14)

/** Recovering groups, soonest ready first. */
export const recoveringGroups = (groups: GroupState[]) => groups.filter((g) => g.status === 'recovering').sort((a, b) => a.hoursLeft - b.hoursLeft)

/** Up to `n` names and "N more". */
export const someNames = (keys: string[], n = 3) =>
  listAnd(keys.length > n + 1 ? [...keys.slice(0, n).map(groupName), tr('{n} more', { n: keys.length - n })] : keys.map(groupName))

// ------------------------------------------------------------------ the card on Home
/** How big the body is on the card: enough to find a muscle with a finger. */
const CARD_W = 118
const CARD_H = 158
const thumbs = new Map<string, string>()
const NO_WORK = new Map<string, number>()

/** The body now (tap a muscle, drag to turn it) and what to train, on Home; opens the body screen. Hidden until there's a workout with sets. */
export function BodyCard() {
  const { state, groups, looks } = useBodyNow()
  const look = lookOf(settings.value)
  // the picture changes in steps, not every few minutes
  const step = (m: Map<string, number>) => new Map([...m].map(([k, v]) => [k, Math.round(v * 8) / 8]))
  const shown = useMemo(() => ({ ...looks, pump: step(looks.pump), idle: step(looks.idle) }), [looksKey(looks)])
  const key = `${lookKey(look)}|${looksKey(shown)}`
  const [src, setSrc] = useState(() => thumbs.get(key) ?? null)
  useEffect(() => {
    const have = thumbs.get(key)
    if (have) return setSrc(have)
    let alive = true
    bodyPoster(NO_WORK, look, CARD_W * 2, CARD_H * 2, { looks: shown })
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
  if (state.first == null) return null
  const ready = readyGroups(groups)
  const due = ready.filter((g) => g.status === 'due')
  const recovering = recoveringGroups(groups)
    .filter((g) => !g.minor)
    .reverse()
  return (
    <section class="card body-card">
      <div class="body-thumb" style={{ width: CARD_W, height: CARD_H }} aria-hidden="true">
        <Body3D work={NO_WORK} look={look} looks={looks} label="" poster={src} tip={muscleTip} onMiss={() => go('body')} />
      </div>
      <button class="body-card-open" onClick={() => go('body')}>
        <span class="grow body-card-text">
          <span class="body-card-kicker">{tr('Your body today')}</span>
          <strong>{ready.length ? tr('Ready to train: {groups}', { groups: someNames(ready.map((g) => g.key), 2) }) : tr('Everything is still recovering')}</strong>
          {recovering.length > 0 && (
            <span class="muted small-text">
              <i class="dot dot-red" aria-hidden="true" />
              {tr('Recovering: {list}', { list: someNames(recovering.map((g) => g.key), 2) })}
            </span>
          )}
          {due.length > 0 && (
            <span class="small-text body-due">
              <i class="dot dot-idle" aria-hidden="true" />
              {tr('7+ days without training: {groups}', { groups: someNames(due.map((g) => g.key), 2) })}
            </span>
          )}
        </span>
        <ChevronRight size={18} class="chev" aria-hidden="true" />
      </button>
    </section>
  )
}

// ------------------------------------------------------------------ suggested exercises
/**
 * Exercises to do next for these groups, with a swap for each: `count` of them, none of those the workout already
 * `have`s (and fewer for the groups those train). A swapped-away exercise doesn't come back while the screen is open.
 */
export function useSuggestions(groups: GroupState[], count: number, have?: Exercise[]) {
  const st = settings.value
  const all = listed.value
  const used = usage.value
  const o = { equipment: st.equipment, used, count, have }
  const key =
    groups.map((g) => `${g.key}${g.status[0]}${Math.round(g.days)}${Math.round(g.sets14)}`).join() +
    `|${st.equipment?.join() ?? '*'}|${have?.map((ex) => ex.id).join() ?? ''}|${all.length}`
  const base = useMemo(() => recommend(groups, all, o), [key])
  const [over, setOver] = useState<Record<string, string>>({})
  const [gone, setGone] = useState<Set<string>>(() => new Set())
  const byId = exById.value
  const list = base.map((ex) => (over[ex.id] && byId.get(over[ex.id])) || ex)
  const swap = (i: number) => {
    const cur = list[i]
    const shown = new Set([...list.map((e) => e.id), ...gone])
    const alt = alternative(cur, groups, all, shown, o)
    if (!alt) {
      toast(tr('No other exercise for these muscles with your equipment'))
      return
    }
    setGone((g) => new Set(g).add(cur.id))
    setOver((m) => ({ ...m, [base[i].id]: alt.id }))
  }
  return { list, swap }
}

/** What a suggestion trains of what needs it: "Back · Biceps". */
const trainsLine = (ex: Exercise, groups: GroupState[]) =>
  trainsFor(ex, groups)
    .slice(0, 3)
    .map(groupName)
    .join(' · ')

function SwapButton(props: { ex: Exercise; onSwap: () => void }) {
  return (
    <button class="icon-btn swap-btn" aria-label={tr('Swap {name} for another', { name: exName(props.ex, settings.value.lang) })} onClick={props.onSwap}>
      <ArrowLeftRight size={18} />
    </button>
  )
}

/** The suggestions on the body screen: tap one to see it, swap it for another. */
export function Suggestions(props: { groups: GroupState[] }) {
  const lang = settings.value.lang
  const { list, swap } = useSuggestions(props.groups, 5)
  if (!list.length) return <p class="muted small-text">{tr('Nothing to suggest with your equipment right now.')}</p>
  return (
    <div class="ex-list body-suggest">
      {list.map((ex, i) => (
        <ExerciseRow
          key={ex.id}
          ex={ex}
          lang={lang}
          onClick={() => openPreview({ ex, details: true })}
          onPreview={() => openPreview({ ex, details: true })}
          meta={trainsLine(ex, props.groups)}
          right={<span />}
          after={<SwapButton ex={ex} onSwap={() => swap(i)} />}
        />
      ))}
    </div>
  )
}

/** "Suggested today" at the top of Add exercises in a workout: tap to select, as in the list below. */
export function PickerSuggestions(props: { sessionId: string; pick: (ex: Exercise) => void; selected: string[] }) {
  const { groups } = useBodyNow()
  const lang = settings.value.lang
  const session = sessions.value.find((s) => s.id === props.sessionId)
  const byId = exById.value
  const ids = session?.entries.map((e) => e.ex).join() ?? ''
  const have = useMemo(() => (session?.entries ?? []).map((e) => byId.get(e.ex)).filter((ex): ex is Exercise => !!ex), [ids, byId])
  const { list, swap } = useSuggestions(groups, 4, have)
  if (!bodyOn.value || !list.length) return null
  const ready = readyGroups(groups)
  return (
    <section class="picker-suggest" aria-labelledby="suggest-title">
      <div class="row-between">
        <h3 id="suggest-title" class="section-label">
          {tr('Suggested today')}
        </h3>
      </div>
      {ready.length > 0 && <p class="muted small-text">{tr('For {groups}: rested, and the least trained lately.', { groups: someNames(ready.map((g) => g.key)) })}</p>}
      <div class="ex-list">
        {list.map((ex, i) => (
          <ExerciseRow
            key={ex.id}
            ex={ex}
            lang={lang}
            onClick={() => props.pick(ex)}
            onPreview={() => openPreview({ ex, onPick: () => props.pick(ex), picked: props.selected.includes(ex.id) })}
            selected={props.selected.includes(ex.id)}
            meta={trainsLine(ex, groups)}
            after={<SwapButton ex={ex} onSwap={() => swap(i)} />}
          />
        ))}
      </div>
      <h3 class="section-label">{tr('All exercises')}</h3>
    </section>
  )
}

// ------------------------------------------------------------------ equipment
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

const PRESET_LABEL = { gym: msg('Full gym'), home: msg('At home'), none: msg('Bodyweight only') }

/** "Full gym", "Home", "Bodyweight only", "Dumbbell and Band", "5 kinds". */
export function equipmentSummary(eq: string[] | undefined): string {
  const lang = settings.value.lang
  if (eq == null) return tr('Full gym')
  if (!eq.length) return tr('Bodyweight only')
  if (same(eq, EQUIPMENT_PRESETS[1].equipment!)) return tr('At home')
  return eq.length <= 2 ? listAnd(eq.map((q) => label(EQUIPMENT_LABEL, q, lang))) : tr('{n} kinds', { n: eq.length })
}

function EquipmentSheet(props: { open: boolean; onClose: () => void }) {
  const eq = settings.value.equipment
  const lang = settings.value.lang
  const set = (next: string[] | undefined) => updateSettings({ equipment: next && next.length === EQUIPMENT_CHOICES.length ? undefined : next })
  const toggle = (q: string) => {
    const cur = eq ?? [...EQUIPMENT_CHOICES]
    set(cur.includes(q) ? cur.filter((x) => x !== q) : [...cur, q])
  }
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={tr('Your equipment')}
      footer={
        <button class="btn btn-primary wide" onClick={props.onClose}>
          {tr('Done')}
        </button>
      }
    >
      <p class="muted small-text">{tr('Suggested exercises use only what you have. Bodyweight exercises are always in.')}</p>
      <div class="chips" role="group" aria-label={tr('Presets')}>
        {EQUIPMENT_PRESETS.map((p) => (
          <Chip key={p.key} on={p.equipment == null ? eq == null : eq != null && same(eq, p.equipment)} onClick={() => set(p.equipment && [...p.equipment])}>
            {tr(PRESET_LABEL[p.key])}
          </Chip>
        ))}
      </div>
      <p class="section-label">{tr('What you have')}</p>
      <div class="chips" role="group" aria-label={tr('What you have')}>
        {EQUIPMENT_CHOICES.map((q) => (
          <Chip key={q} on={eq == null || eq.includes(q)} onClick={() => toggle(q)}>
            {label(EQUIPMENT_LABEL, q, lang)}
          </Chip>
        ))}
      </div>
    </Sheet>
  )
}

/** "Your equipment: Full gym", opens the sheet to change it. */
export function EquipmentRow() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div class="setting">
        <span>{tr('Your equipment')}</span>
        <button class="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
          <Dumbbell size={16} /> {equipmentSummary(settings.value.equipment)}
        </button>
      </div>
      <EquipmentSheet open={open} onClose={() => setOpen(false)} />
    </>
  )
}
