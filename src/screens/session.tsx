import { ArrowDown, ArrowLeftRight, ArrowUp, Check, ChevronDown, ChevronsUpDown, ChevronUp, Disc3, Dumbbell, Ellipsis, History, Link2, Plus, StickyNote, Timer, Trash2, Trophy, Unlink2 } from 'lucide-preact'
import { type ComponentChildren, Fragment } from 'preact'
import { flushSync } from 'preact/compat'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { PickerSuggestions } from '../components/body-state-ui'
import { ExercisePicker, StravaBadge, Thumb } from '../components/exercise-ui'
import { EXERCISE_NOTE_IDEAS, NoteSheet, SET_NOTE_IDEAS } from '../components/note-sheet'
import { useSorter } from '../components/sorter'
import { SwipeRow, useLeaving } from '../components/swipe'
import { PlatesSheet } from '../components/plates'
import { ReplacePicker } from '../components/replace'
import { LibraryCard } from '../components/routine-ui'
import { TagRow } from '../components/tags'
import { Tick } from '../components/tick'
import { WithRow } from '../components/together'
import { msg, tr } from '../lib/i18n'
import { EASE, glide, move, reducedMotion, rollUp, shards, unroll } from '../lib/motion'
import { confirm, Empty, FloatBar, openMenu, Sheet, toast, TopBar } from '../components/ui'
import { exAltName, exName, getEx } from '../lib/exercises'
import { friends, passOn } from '../lib/friends'
import { pageBy } from '../lib/page'
import { back, go } from '../lib/router'
import { replaceEntry, VALUES } from '../lib/replace'
import { type UpNext, WorkoutDock } from '../components/rest-ui'
import { DEFAULT_REST, rest, startRest, stopRest } from '../lib/rest'
import { deleteSession, editSession, isLive, sessions, settings } from '../lib/state'
import { asLoad, bestsFor, lastNote, lastPerformance, RECORD_LABEL, type RecordKind, isWorking, sessionRecords, type SetRecord, topSet } from '../lib/stats'
import { loadFactor, PAIR_LABEL, pairFor, pairs } from '../lib/pairs'
import type { Entry, Exercise, Session, SetEntry, Settings } from '../lib/types'
import { distUnit, fmtDuration, fmtWeight, kgTo, loggedIn, metersTo, parseNum, toKg, toMeters, weightUnit } from '../lib/units'
import { fmtShortDate, localStamp, plural, workoutName } from '../lib/util'
import { addExercises, blocks, discardCopy, emptySet, finishCheck, finishWorkout, fixSupersets, justFinished, linkWithNext, moveItem, saveCopy, supersetLetter, ungroup } from '../lib/workout'

type Vals = Pick<SetEntry, 'w' | 'r' | 't' | 'd'>
type Units = Settings['units']
const pickVals = (s?: Partial<SetEntry>): Vals => ({ w: s?.w, r: s?.r, t: s?.t, d: s?.d })
const merge = (a: Vals, b: Vals): Vals => ({ w: b.w ?? a.w, r: b.r ?? a.r, t: b.t ?? a.t, d: b.d ?? a.d })

/** "45" → 45 s, "130" → 1:30, "1:30" → 90 s — works with a numeric keypad. */
function parseTimeInput(raw: string): number | undefined {
  const s = raw.trim()
  if (!s) return undefined
  if (s.includes(':')) {
    const parts = s.split(':').map(Number)
    if (parts.some((p) => !Number.isFinite(p))) return undefined
    return parts.reduce((a, p) => a * 60 + p, 0)
  }
  if (!/^\d+$/.test(s)) return undefined
  if (s.length <= 2) return Number(s)
  const sec = Number(s.slice(-2))
  const rest = s.slice(0, -2)
  if (rest.length <= 2) return Number(rest) * 60 + sec
  return Number(rest.slice(0, -2)) * 3600 + Number(rest.slice(-2)) * 60 + sec
}

function Field(props: {
  value?: number
  placeholder?: string
  label: string
  format: (v: number) => string
  parse: (s: string) => number | undefined
  onChange: (v: number | undefined) => void
  numeric?: boolean
}) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? (props.value != null ? props.format(props.value) : '')
  return (
    <input
      class="num-in"
      type="text"
      inputMode={props.numeric ? 'numeric' : 'decimal'}
      aria-label={props.label}
      placeholder={props.placeholder}
      value={shown}
      onFocus={(e) => {
        setText(shown)
        const el = e.currentTarget
        // only if it still has focus: select() would pull the focus back from a button tapped in between
        requestAnimationFrame(() => document.activeElement === el && el.select())
      }}
      onInput={(e) => {
        const t = e.currentTarget.value
        setText(t)
        props.onChange(props.parse(t))
      }}
      onBlur={() => setText(null)}
      enterKeyHint="next"
    />
  )
}

function Elapsed({ start }: { start: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [])
  return <span class="tnum">{fmtDuration((Date.now() - start) / 1000)}</span>
}

const TYPE_LABEL: Record<SetEntry['type'], string> = { n: msg('Normal set'), w: msg('Warm-up'), d: msg('Drop set'), f: msg('To failure') }
const TYPE_TAG: Record<Exclude<SetEntry['type'], 'n'>, string> = { w: msg('W'), d: msg('D'), f: msg('F') }
/** The letter on a set that isn't a normal one: W (warm-up), D (drop set), F (to failure). */
export const typeTag = (type: Exclude<SetEntry['type'], 'n'>) => tr(TYPE_TAG[type])

/** `w`: what the weights are in, when it isn't the person's unit. */
export function columns(ex: Exercise, u: Units, w = u): { key: keyof Vals; label: string }[] {
  const wu = weightUnit(w)
  switch (ex.t) {
    case 'wr':
      return [{ key: 'w', label: wu }, { key: 'r', label: tr('reps') }]
    case 'reps':
      return [{ key: 'w', label: `+${wu}` }, { key: 'r', label: tr('reps') }]
    case 'assist':
      return [{ key: 'w', label: `−${wu}` }, { key: 'r', label: tr('reps') }]
    case 'time':
      return [{ key: 'w', label: `+${wu}` }, { key: 't', label: tr('time') }]
    case 'dist':
      return [{ key: 'd', label: distUnit(u, 'dist') }, { key: 't', label: tr('time') }]
    case 'wdist':
      return [{ key: 'w', label: wu }, { key: 'd', label: distUnit(u, 'wdist') }]
  }
}

const required = (ex: Exercise): (keyof Vals)[] => VALUES[ex.t].slice(-1)

/** "80 × 8", "12 reps", "1:30"…; `unit`: "80 kg × 8"; `wu`: what the weights are in, when it isn't the person's unit. */
export function fmtSetShort(s: Vals, ex: Exercise, u: Units, unit = false, wu = u): string {
  const w = s.w != null ? fmtWeight(s.w, wu) + (unit && ex.t !== 'wdist' ? ` ${weightUnit(wu)}` : '') : ''
  switch (ex.t) {
    case 'wr':
      return s.r != null ? (w ? `${w} × ${s.r}` : tr('{n} reps', { n: s.r })) : w
    case 'reps':
      return s.r != null ? (s.w ? `+${w} × ${s.r}` : tr('{n} reps', { n: s.r })) : ''
    case 'assist':
      return s.r != null ? (s.w ? `−${w} × ${s.r}` : tr('{n} reps', { n: s.r })) : ''
    case 'time':
      return s.t != null ? fmtDuration(s.t) + (s.w ? ` +${w}` : '') : ''
    case 'dist':
      return [s.d != null ? `${metersTo(s.d, u, 'dist')} ${distUnit(u, 'dist')}` : '', s.t != null ? fmtDuration(s.t) : ''].filter(Boolean).join(' · ')
    case 'wdist':
      return [w ? `${w} ${weightUnit(u)}` : '', s.d != null ? `${metersTo(s.d, u, 'wdist')} ${distUnit(u, 'wdist')}` : ''].filter(Boolean).join(' · ')
  }
}

function RpeSheet(props: { open: boolean; value?: number; onPick: (v: number | undefined) => void; onClose: () => void }) {
  const opts = [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]
  const hint: Record<number, string> = { 6: tr('4+ reps left'), 7: tr('3 left'), 8: tr('2 left'), 9: tr('1 left'), 10: tr('Max effort') }
  return (
    <Sheet open={props.open} onClose={props.onClose} title={tr('Effort (RPE)')}>
      <p class="muted small-text">{tr('How hard was the set? RPE 10 = nothing left, RPE 8 = two more reps possible.')}</p>
      <div class="rpe-grid">
        {opts.map((v) => (
          <button key={v} class={`rpe-opt ${props.value === v ? 'on' : ''}`} onClick={() => props.onPick(v)}>
            <strong>{v}</strong>
            <small>{hint[v] ?? ''}</small>
          </button>
        ))}
      </div>
      <button class="btn btn-ghost wide" onClick={() => props.onPick(undefined)}>
        {tr('Clear')}
      </button>
    </Sheet>
  )
}

/** In a superset you alternate exercises: after a set, the next exercise of the superset with a set to do. */
function supersetNext(s: Session, e: Entry, doneSetId: string): string | null {
  if (!e.ss) return null
  const i = s.entries.findIndex((x) => x.id === e.id)
  let a = i
  while (a > 0 && s.entries[a - 1].ss === e.ss) a--
  let b = i
  while (b < s.entries.length - 1 && s.entries[b + 1].ss === e.ss) b++
  const run = s.entries.slice(a, b + 1)
  if (run.length < 2) return null
  for (let step = 1; step <= run.length; step++) {
    const cand = run[(i - a + step) % run.length]
    const set = cand.sets.find((x) => !x.done && x.id !== doneSetId)
    if (set) return set.id
  }
  return null
}

/** The set you are on: after the last one ticked, its superset partner or the next open set; else the first open set. */
function currentSetId(s: Session): string | null {
  let lastE: Entry | null = null
  let lastSet: SetEntry | null = null
  for (const e of s.entries)
    for (const x of e.sets)
      if (x.done && x.at && (!lastSet || x.at > (lastSet.at ?? 0))) {
        lastE = e
        lastSet = x
      }
  if (lastE && lastSet) {
    const n = supersetNext(s, lastE, lastSet.id)
    if (n) return n
    const same = lastE.sets.find((x) => !x.done)
    if (same) return same.id
  }
  for (const e of s.entries) for (const x of e.sets) if (!x.done) return x.id
  return null
}

/** The violet frame of the set you are on slides from the last one to the new one. */
function useSlidingFrame(cur: string | null) {
  const was = useRef(cur)
  useLayoutEffect(() => {
    const from = was.current && document.getElementById(`set-${was.current}`)
    const to = was.current !== cur && cur && document.getElementById(`set-${cur}`)
    was.current = cur
    if (!to) return
    const dy = from ? from.getBoundingClientRect().top - to.getBoundingClientRect().top : 0
    for (const f of to.querySelectorAll('.set-frame')) {
      if (!dy || reducedMotion() || Math.abs(dy) > innerHeight) move(f, [{ opacity: 0 }, { opacity: 1 }], 200)
      // the bounce is for the next row; far away it would overshoot too much
      else move(f, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], 320, Math.abs(dy) < 90 ? EASE.back : EASE.out)
    }
  }, [cur])
}

/** Everything that makes room when an exercise folds, opens or changes places. */
const pageBlocks = () => document.querySelectorAll<HTMLElement>('.session > .page > *, .session .superset > *')

/** Scrolls so that `card` isn't under the bar at the top nor the set you're on under the one at the bottom. */
function keepInSight(card: HTMLElement) {
  const top = (document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0) + 10
  const above = top - card.getBoundingClientRect().top
  if (above > 0) return pageBy(-above)
  const cur = document.querySelector('.set-row.cur')?.getBoundingClientRect()
  const under = cur ? cur.bottom - (innerHeight - 104) : 0
  if (under > 0) pageBy(Math.min(under, -above))
}

/** How long a finished exercise stays open: enough to see its last tick, and longer when it was a record. */
const FOLD_AFTER = 420
const FOLD_AFTER_RECORD = 1700

/** Takes a set out, with a way back: Undo puts it where it was, with everything it had. */
function removeSet(sessionId: string, entryId: string, set: SetEntry, n: number) {
  const entry = (d: Session) => d.entries.find((x) => x.id === entryId)
  const s = sessions.value.find((x) => x.id === sessionId)
  const at = (s && entry(s)?.sets.findIndex((x) => x.id === set.id)) ?? -1
  if (at < 0) return
  editSession(sessionId, (d) => {
    const e = entry(d)
    if (e) e.sets = e.sets.filter((x) => x.id !== set.id)
  })
  toast(
    set.type === 'w' ? tr('Warm-up deleted') : tr('Set {n} deleted', { n }),
    'info',
    {
      label: tr('Undo'),
      run: () =>
        editSession(sessionId, (d) => {
          const e = entry(d)
          if (e && !e.sets.some((x) => x.id === set.id)) e.sets.splice(Math.min(at, e.sets.length), 0, { ...set })
        }),
    },
    7000,
  )
}

/** Another exercise for the same sets (`left`: only for the ones that aren't done), with a way back. */
function replaceExercise(sessionId: string, entryId: string, exId: string, left = false) {
  const old = sessions.value.find((x) => x.id === sessionId)?.entries.find((x) => x.id === entryId)
  if (!old) return
  const was = structuredClone(old)
  // per dumbbell or both, kilos or pounds: as the new one was logged last time
  const { both, unit } = lastPerformance(exId, sessions.value, sessionId) ?? {}
  let now: string | undefined
  editSession(sessionId, (d) => {
    now = replaceEntry(d.entries, entryId, exId, { both, unit, left })
  })
  toast(
    tr('Exercise replaced'),
    'info',
    {
      label: tr('Undo'),
      run: () =>
        editSession(sessionId, (d) => {
          if (left) d.entries = d.entries.filter((x) => x.id !== now)
          const i = d.entries.findIndex((x) => x.id === entryId)
          if (i >= 0) d.entries[i] = was
        }),
    },
    7000,
  )
}

/** What a record is worth and how much better it is, as this exercise is logged. */
function recordText(rec: SetRecord, set: SetEntry, ex: Exercise, e: Entry): { what: string; gain: string } {
  const u = settings.value.units
  const w = loggedIn(e, u)
  const amount = (v: number): string => {
    if (rec.kind === 'reps') return tr('{n} reps', { n: v })
    if (rec.kind === 'time') return fmtDuration(v)
    if (rec.kind === 'dist') return `${metersTo(v, u, ex.t)} ${distUnit(u, ex.t)}`
    return `${fmtWeight(v / loadFactor(e), w)} ${weightUnit(w)}`
  }
  const value = rec.kind === 'volume' ? `${fmtWeight(set.w, w)} × ${set.r}` : amount(rec.value)
  const gain = rec.gain ? amount(rec.gain) : ''
  return {
    what: tr('New record · {record} {value}', { record: tr(RECORD_LABEL[rec.kind]), value }),
    // too little to show ("0 kg") says nothing
    gain: /[1-9]/.test(gain) ? `${rec.kind === 'assist' ? '−' : '+'}${gain}` : '',
  }
}
/** The box of the row that made the record. */
const RECORD_KEY: Record<RecordKind, keyof Vals> = { e1rm: 'w', weight: 'w', volume: 'w', assist: 'w', reps: 'r', time: 't', dist: 'd' }

function SetRow(props: {
  s: Session
  e: Entry
  set: SetEntry
  index: number
  workNo: number
  ex: Exercise
  ph: Vals
  prev?: SetEntry
  current?: boolean
  record?: SetRecord
  onRpe: () => void
  onNote: () => void
  onDelete: () => void
}) {
  const { s, e, set, ex, ph, record } = props
  const u = settings.value.units
  const w = loggedIn(e, u)
  const cols = columns(ex, u, w)
  const row = useRef<HTMLDivElement>(null)
  // a set that becomes a record while you look: the gold crosses it, its number turns into a trophy, and it stays
  const had = useRef(!!record)
  useLayoutEffect(() => {
    const won = !!record && !had.current
    had.current = !!record
    if (!won || !row.current) return
    navigator.vibrate?.([20, 40, 20])
    const coin = row.current.querySelector('.set-won')
    move(row.current.querySelector('.set-sheen'), [{ transform: 'translateX(-100%) skewX(-18deg)' }, { transform: 'translateX(420%) skewX(-18deg)' }], 750, EASE.std, 300)
    move(row.current.querySelectorAll('.num-in')[cols.findIndex((c) => c.key === RECORD_KEY[record.kind])], [{ transform: 'none' }, { transform: 'scale(1.22)' }, { transform: 'none' }], 460, EASE.std, 220)
    move(coin?.previousElementSibling, [{ transform: 'none' }, { transform: 'perspective(220px) rotateY(90deg)' }], 130, EASE.leave, 160)
    move(coin, [{ transform: 'perspective(220px) rotateY(-180deg)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'perspective(220px) rotateY(0)', opacity: 1 }], 460, EASE.back, 160)
    const t = setTimeout(() => shards(coin), 300)
    return () => clearTimeout(t)
  }, [!!record])
  const edit = (fn: (x: SetEntry) => void) =>
    editSession(s.id, (d) => {
      const x = d.entries.find((y) => y.id === e.id)?.sets.find((y) => y.id === set.id)
      if (x) fn(x)
    })

  const typeMenu = () =>
    openMenu(
      [
        ...(['n', 'w', 'd', 'f'] as const).map((t) => ({
          label: tr(TYPE_LABEL[t]),
          hint: t === 'w' ? tr('Adds to volume, not to sets or records') : undefined,
          icon: set.type === t ? <Check size={18} /> : <span class="menu-icon-pad" />,
          run: () => edit((x) => (x.type = t)),
        })),
        {
          label: set.note ? tr('Edit note') : tr('Add note'),
          hint: tr('Tempo, drop-set weights, how it felt…'),
          icon: <StickyNote size={18} />,
          run: props.onNote,
        },
        {
          label: tr('Delete set'),
          hint: tr('Or swipe it to the left'),
          danger: true,
          icon: <Trash2 size={18} />,
          run: props.onDelete,
        },
      ],
      tr('Set {n}', { n: props.index + 1 }),
    )

  const toggleDone = () => {
    if (set.done) {
      edit((x) => {
        x.done = false
        x.at = undefined
      })
      if (rest.value?.setId === set.id) stopRest()
      return
    }
    const filled = merge(ph, pickVals(set))
    const missing = required(ex).filter((k) => filled[k] == null)
    if (missing.length) {
      toast(ex.t === 'dist' || ex.t === 'wdist' ? tr('Enter the distance first') : ex.t === 'time' ? tr('Enter the time first') : tr('Enter the reps first'))
      return
    }
    const doneSet: SetEntry = { ...set, ...filled, done: true, at: Date.now() }
    if (doneSet.type !== 'w') navigator.vibrate?.(12)
    edit((x) => Object.assign(x, doneSet))
    const usual = settings.value.restSecs ?? DEFAULT_REST
    const secs = usual && (e.rest ?? usual)
    const more = s.entries.some((en) => en.sets.some((x) => !x.done && x.id !== set.id))
    if (isLive(s) && secs > 0 && more) startRest(secs, { setId: set.id, sound: () => settings.value.restSound !== false })
    else if (!more || !secs) stopRest()
  }

  const fieldFor = (key: keyof Vals, colLabel: string) => {
    const common = { label: tr('Set {n} {column}', { n: props.index + 1, column: colLabel }) }
    if (key === 't')
      return (
        <Field
          {...common}
          numeric
          value={set.t}
          placeholder={ph.t != null ? fmtDuration(ph.t) : '0:00'}
          format={fmtDuration}
          parse={parseTimeInput}
          onChange={(v) => edit((x) => (x.t = v))}
        />
      )
    if (key === 'd')
      return (
        <Field
          {...common}
          value={set.d}
          placeholder={ph.d != null ? String(metersTo(ph.d, u, ex.t)) : '0'}
          format={(v) => String(metersTo(v, u, ex.t))}
          parse={(t) => {
            const n = parseNum(t)
            return n == null ? undefined : toMeters(n, u, ex.t)
          }}
          onChange={(v) => edit((x) => (x.d = v))}
        />
      )
    if (key === 'r')
      return (
        <Field
          {...common}
          numeric
          value={set.r}
          placeholder={ph.r != null ? String(ph.r) : '0'}
          format={String}
          parse={(t) => {
            const n = parseNum(t)
            return n == null ? undefined : Math.max(0, Math.round(n))
          }}
          onChange={(v) => edit((x) => (x.r = v))}
        />
      )
    return (
      <Field
        {...common}
        value={set.w}
        placeholder={ph.w != null ? fmtWeight(ph.w, w) : ex.t === 'wr' || ex.t === 'wdist' ? '0' : '–'}
        format={(v) => String(kgTo(v, w))}
        parse={(t) => {
          const n = parseNum(t)
          return n == null ? undefined : toKg(Math.abs(n), w)
        }}
        onChange={(v) => edit((x) => (x.w = v))}
      />
    )
  }

  const tag = set.type === 'n' ? String(props.workNo) : typeTag(set.type)
  const won = record && recordText(record, set, ex, e)
  return (
    <>
    <div ref={row} id={`set-${set.id}`} class={`set-row ${set.done ? 'done' : ''} ${record ? 'rec' : ''} ${props.current ? 'cur' : ''} ${settings.value.rpe ? 'with-rpe' : ''} ${set.note ? 'has-note' : ''}`}>
      <span class="set-fill" aria-hidden="true">
        {record && <i class="set-sheen" />}
      </span>
      <button class={`set-tag t-${set.type}`} onClick={typeMenu} aria-label={tr('Set {n}: {type}. Change type or delete', { n: props.index + 1, type: tr(TYPE_LABEL[set.type]) })}>
        <span>{tag}</span>
        {record && (
          <span class="set-won" aria-hidden="true">
            <Trophy size={18} />
            {set.type !== 'n' && <small>{tag}</small>}
          </span>
        )}
      </button>
      <span class="set-prev" title={tr('Last time')}>
        {props.prev ? fmtSetShort(props.prev, ex, u, false, w) || '–' : '–'}
      </span>
      {cols.map((c) => (
        <span key={c.key} class="set-field">
          {fieldFor(c.key, c.label)}
          {props.current && <i class="set-frame" aria-hidden="true" />}
        </span>
      ))}
      {settings.value.rpe && (
        <button class={`set-rpe ${set.rpe ? 'has' : ''}`} onClick={props.onRpe} aria-label={`RPE${set.rpe ? ` ${set.rpe}` : ''}`}>
          {set.rpe ?? 'RPE'}
        </button>
      )}
      <button class="set-done" aria-pressed={set.done} aria-label={set.done ? tr('Mark set not done') : tr('Mark set done')} onClick={toggleDone}>
        <Check size={20} strokeWidth={3} />
        <Check class="set-check" size={20} strokeWidth={3} />
        <Tick />
      </button>
    </div>
    {set.note && (
      <button class={`set-note ${set.done ? 'done' : ''} ${record ? 'rec' : ''}`} onClick={props.onNote} aria-label={tr('Set {n} note: {note}. Edit', { n: props.index + 1, note: set.note })}>
        <StickyNote size={13} aria-hidden="true" />
        <span>{set.note}</span>
      </button>
    )}
    <div class={`rec-line ${record ? 'on' : ''}`} aria-live="polite">
      {won && (
        <p>
          <span>{won.what}</span>
          {won.gain && <b class="tnum">{won.gain}</b>}
        </p>
      )}
    </div>
    </>
  )
}

/** What goes in each empty box: last time's set at the same position, else the row above. */
function placeholders(e: Entry, last?: SetEntry[]): Vals[] {
  const out: Vals[] = []
  e.sets.forEach((_, i) => out.push(last?.[i] ? pickVals(last[i]) : i > 0 ? merge(out[i - 1], pickVals(e.sets[i - 1])) : {}))
  return out
}

/** The last time this exercise was done, with its weights the way this entry logs them (per dumbbell or for both). */
const lastSetsFor = (e: Entry, last: ReturnType<typeof lastPerformance>) => last?.sets.map((x) => asLoad(x, last.k / loadFactor(e)))

/** What's loaded with plates. */
const WITH_PLATES = ['barbell', 'smith machine', 'ez bar', 'trap bar', 'landmine']

function EntryCard(props: { s: Session; e: Entry; idx: number; letter?: string; pos?: number; cur?: string | null; grip?: ComponentChildren; onReplace: (e: Entry) => void }) {
  const { s, e } = props
  const ex = getEx(e.ex)
  const lang = settings.value.lang
  const u = settings.value.units
  const w = loggedIn(e, u)
  const [rpeFor, setRpeFor] = useState<string | null>(null)
  /** 'entry' = exercise note, otherwise the id of the set being annotated */
  const [noteFor, setNoteFor] = useState<string | null>(null)
  const last = useMemo(() => lastPerformance(e.ex, sessions.value, s.id), [e.ex, s.id, sessions.value.length, pairs.value])
  const prevNote = useMemo(() => lastNote(e.ex, sessions.value, s.id), [e.ex, s.id, sessions.value.length])
  // what there was to beat before this workout (one from the past: only what came before it)
  const prior = useMemo(() => bestsFor(e.ex, isLive(s) ? sessions.value : sessions.value.filter((x) => x.start < s.start), s.id), [e.ex, s.id, sessions.value.length, pairs.value])
  const records = sessionRecords(s, e.ex, ex.t, prior.bests, prior.count > 0)
  // two dumbbells: weights per dumbbell or for both; last time's sets shown the way this entry logs them
  const pair = pairFor(e.ex)
  const factor = loadFactor(e)
  const lastSets = useMemo(() => lastSetsFor(e, last), [last, factor])

  const phs = placeholders(e, lastSets)
  const onBar = ex.eq.some((q) => WITH_PLATES.includes(q))
  const [plates, setPlates] = useState(false)
  const todo = e.sets.find((x) => !x.done)
  let work = 0
  const rows = useLeaving(e.sets)
  const cols = columns(ex, u, w)
  const entries = s.entries
  const i = entries.findIndex((x) => x.id === e.id)
  const next = entries[i + 1]

  // an exercise with all its sets done folds into one line, and the next one comes up; tapping it opens it again
  const finished = isLive(s) && e.sets.length > 0 && e.sets.every((x) => x.done)
  const [fold, setFold] = useState<'open' | 'closing' | 'folded'>(finished ? 'folded' : 'open')
  /** opened by hand after it was finished: its title folds it back */
  const [again, setAgain] = useState(false)
  const box = useRef<HTMLElement>(null)
  const setOpen = (open: boolean) => {
    const card = box.current
    if (!card) return setFold(open ? 'open' : 'folded')
    const h = card.offsetHeight
    glide(pageBlocks, () => {
      flushSync(() => {
        setFold(open ? 'open' : reducedMotion() ? 'folded' : 'closing')
        setAgain(open && finished)
      })
      if (!open) keepInSight(card)
    })
    if (open) {
      unroll(card, card.offsetHeight - h)
      return
    }
    const shut = rollUp(card.querySelector('.entry-body'))
    if (shut) shut.onfinish = () => setFold((f) => (f === 'closing' ? 'folded' : f))
  }
  const wasFinished = useRef(finished)
  useEffect(() => {
    if (finished === wasFinished.current) return
    wasFinished.current = finished
    if (!finished) {
      if (fold !== 'open') setOpen(true)
      setAgain(false)
      return
    }
    // not under a finger: while something is being typed in it or a sheet is open, it waits
    let t = 0
    const shut = () => {
      const busy = box.current?.querySelector('input:focus') || document.querySelector('.sheet-wrap:not(.sheet-gone)')
      if (busy) t = window.setTimeout(shut, 600)
      else setOpen(false)
    }
    t = window.setTimeout(shut, records.size && records.has(e.sets[e.sets.length - 1].id) ? FOLD_AFTER_RECORD : FOLD_AFTER)
    return () => clearTimeout(t)
  }, [finished])

  const editEntry = (fn: (x: Entry, d: Session) => void) =>
    editSession(s.id, (d) => {
      const x = d.entries.find((y) => y.id === e.id)
      if (x) fn(x, d)
    })

  /** Its weights, in the other unit from now on. What's saved is always in kilos. */
  const setUnit = (to: 'kg' | 'lb') => {
    editEntry((x) => {
      if (to === weightUnit(u)) delete x.unit
      else x.unit = to
    })
    const at = cols.findIndex((c) => c.key === 'w')
    for (const x of box.current?.querySelectorAll('.set-row:not(.set-head)') ?? []) move(x.querySelectorAll('.num-in')[at], [{ transform: 'translateY(7px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 200)
  }

  const shift = (dir: -1 | 1) =>
    editSession(s.id, (d) => {
      const k = d.entries.findIndex((y) => y.id === e.id)
      const j = k + dir
      if (j < 0 || j >= d.entries.length) return
      ;[d.entries[k], d.entries[j]] = [d.entries[j], d.entries[k]]
      fixSupersets(d.entries)
    })

  const menu = () =>
    openMenu(
      [
        { label: tr('History & records'), icon: <History size={18} />, run: () => go('exercise', e.ex) },
        next && (!e.ss || next.ss !== e.ss)
          ? {
              label: tr('Superset with next exercise'),
              hint: exName(getEx(next.ex), lang),
              icon: <Link2 size={18} />,
              run: () => editSession(s.id, (d) => linkWithNext(d.entries, d.entries.findIndex((y) => y.id === e.id))),
            }
          : null,
        e.ss
          ? {
              label: tr('Remove from superset'),
              icon: <Unlink2 size={18} />,
              run: () =>
                editSession(s.id, (d) => {
                  const k = d.entries.findIndex((y) => y.id === e.id)
                  const [x] = d.entries.splice(k, 1)
                  delete x.ss
                  // put it right after its old superset
                  let j = k
                  while (j < d.entries.length && d.entries[j].ss && d.entries[j].ss === e.ss) j++
                  d.entries.splice(j, 0, x)
                  fixSupersets(d.entries)
                }),
            }
          : null,
        { label: e.note ? tr('Edit note') : tr('Add note'), hint: tr('Tempo, grip, seat height…'), icon: <StickyNote size={18} />, run: () => setNoteFor('entry') },
        i > 0 ? { label: tr('Move up'), icon: <ArrowUp size={18} />, run: () => shift(-1) } : null,
        next ? { label: tr('Move down'), icon: <ArrowDown size={18} />, run: () => shift(1) } : null,
        {
          label: tr('Remove exercise'),
          danger: true,
          icon: <Trash2 size={18} />,
          run: async () => {
            if (e.sets.some((x) => x.done) && !(await confirm(tr('Remove this exercise?'), { body: tr('Its logged sets will be deleted.'), ok: tr('Remove'), danger: true }))) return
            editSession(s.id, (d) => {
              d.entries = d.entries.filter((y) => y.id !== e.id)
              fixSupersets(d.entries)
            })
          },
        },
      ].filter(Boolean) as Parameters<typeof openMenu>[0],
      exName(ex, lang),
    )

  /** Two dumbbells: is the weight logged per dumbbell or for both? */
  const pairMenu = () => {
    if (!pair) return
    const db = pair === 'dumbbell'
    const pad = <span class="menu-icon-pad" />
    openMenu(
      [
        {
          label: tr(PAIR_LABEL[pair].one),
          hint: db ? tr('What one dumbbell weighs. Volume counts both.') : tr('What one kettlebell weighs. Volume counts both.'),
          icon: e.both ? pad : <Check size={18} />,
          run: () =>
            editEntry((x) => {
              delete x.both
            }),
        },
        {
          label: tr(PAIR_LABEL[pair].both),
          hint: db ? tr('The two dumbbells added together') : tr('The two kettlebells added together'),
          icon: e.both ? <Check size={18} /> : pad,
          run: () => editEntry((x) => (x.both = true)),
        },
      ],
      db ? tr('Dumbbell weight') : tr('Kettlebell weight'),
    )
  }
  const pairText = pair ? tr(e.both ? PAIR_LABEL[pair].both : PAIR_LABEL[pair].one) : ''

  // what the folded line says: how many sets, the best one, and the record if there was one
  const folded = fold !== 'open'
  const sets = e.sets.filter(isWorking).length
  const top = topSet(ex.t, e.sets)
  const [wonId, rec] = [...records].pop() ?? []
  const won = rec && recordText(rec, e.sets.find((x) => x.id === wonId) ?? top!, ex, e)
  // who rates their sets still has the last one to rate
  const lastDone = [...e.sets].reverse().find(isWorking)
  const askRpe = folded && !!settings.value.rpe && !!lastDone && lastDone.rpe == null && s.entries.some((x) => x.sets.some((y) => y.rpe != null))

  const rpeSet = e.sets.find((x) => x.id === rpeFor)
  const noteSet = noteFor && noteFor !== 'entry' ? e.sets.find((x) => x.id === noteFor) : undefined
  return (
    <section ref={box} id={`entry-${e.id}`} class={`entry card ${fold === 'open' ? '' : fold}`} aria-label={exName(ex, lang)}>
      <div class="entry-head">
        <button class="entry-title grow" onClick={() => (folded || again ? setOpen(folded) : go('exercise', e.ex))} aria-expanded={folded || again ? !folded : undefined}>
          <Thumb ex={ex} size={46} h={46} />
          <span class="entry-text">
            <span class="entry-name">
              {props.letter && (
                <span class="ss-tag">
                  {props.letter}
                  {props.pos}
                </span>
              )}
              {exName(ex, lang)}
            </span>
            {folded ? (
              <span class="entry-sum">
                <span>{[sets ? plural(sets, 'set') : tr('Warm-up'), top && fmtSetShort(top, ex, u, true, w)].filter(Boolean).join(' · ')}</span>
                {won && (
                  <b>
                    <Trophy size={13} aria-label={tr('New record')} />
                    {won.gain}
                  </b>
                )}
              </span>
            ) : (
              <span class="entry-alt">{exAltName(ex, lang)}</span>
            )}
          </span>
          {folded && !askRpe && (
            <span class="entry-check" aria-hidden="true">
              <Check size={16} strokeWidth={3.2} />
            </span>
          )}
          {again && !folded && <ChevronUp class="entry-up" size={20} />}
        </button>
        {askRpe && (
          <button class="set-rpe" onClick={() => setRpeFor(lastDone!.id)} aria-label={tr('Effort (RPE)')}>
            RPE
          </button>
        )}
        {!folded && (
          <button class="icon-btn" aria-label={tr('Options for {name}', { name: exName(ex, lang) })} onClick={menu}>
            <Ellipsis size={22} />
          </button>
        )}
        {props.grip}
      </div>
      {fold !== 'folded' && (
      <div class="entry-body" inert={folded}>
      <div class="entry-meta">
        <StravaBadge ex={ex} />
        {pair && (
          <button class="badge badge-btn badge-pair" onClick={pairMenu} aria-label={tr('Weight: {mode}. Change', { mode: pairText })}>
            <Dumbbell size={13} aria-hidden="true" />
            {pairText}
            <ChevronDown size={13} aria-hidden="true" />
          </button>
        )}
        {onBar && (
          <button class="badge badge-btn" onClick={() => setPlates(true)}>
            <Disc3 size={13} aria-hidden="true" />
            {tr('Plates')}
          </button>
        )}
        {e.target && <span class="badge">{/^[\d\s–-]+$/.test(e.target) ? tr('Target {target} reps', { target: e.target }) : tr('Target {target}', { target: e.target })}</span>}
        {last && (
          <span class="muted">
            {tr('Last {date}:', { date: fmtShortDate(last.date) })}{' '}
            {lastSets!
              .filter((x) => x.type !== 'w')
              .slice(0, 4)
              .map((x) => fmtSetShort(x, ex, u, false, w))
              .join(', ')}
          </span>
        )}
      </div>
      {e.note ? (
        <button class="entry-note" onClick={() => setNoteFor('entry')} aria-label={tr('Note: {note}. Edit', { note: e.note })}>
          <StickyNote size={16} aria-hidden="true" />
          <span class="grow">{e.note}</span>
        </button>
      ) : (
        prevNote && (
          <p class="entry-last-note muted small-text">
            <StickyNote size={13} aria-hidden="true" /> {tr('Last note ({date}): {text}', { date: fmtShortDate(prevNote.date), text: prevNote.text })}
          </p>
        )
      )}
      <div class={`set-row set-head ${settings.value.rpe ? 'with-rpe' : ''}`}>
        <span aria-hidden="true">{tr('Set')}</span>
        <span class="set-prev" aria-hidden="true">
          {tr('Last')}
        </span>
        {cols.map((c) =>
          c.key === 'w' ? (
            <button key={c.key} class="col-btn" aria-label={tr('Weights in {unit}. Change', { unit: weightUnit(w) })} onClick={() => setUnit(weightUnit(w) === 'kg' ? 'lb' : 'kg')}>
              {c.label}
              <ChevronsUpDown size={13} strokeWidth={2.6} aria-hidden="true" />
            </button>
          ) : (
            <span key={c.key} aria-hidden="true">
              {c.label}
            </span>
          ),
        )}
        {settings.value.rpe && <span aria-hidden="true">RPE</span>}
        <span />
      </div>
      {rows.map(({ item: set, how }) => {
        const k = e.sets.indexOf(set)
        if (k >= 0 && set.type !== 'w') work++
        const no = work
        const remove = () => removeSet(s.id, e.id, set, no)
        return (
          <SwipeRow
            key={set.id}
            how={how}
            onDelete={remove}
            under={
              <>
                {tr('Delete')} <Trash2 size={18} />
              </>
            }
          >
            <SetRow
              s={s}
              e={e}
              set={set}
              index={k}
              workNo={no}
              ex={ex}
              ph={phs[k] ?? {}}
              prev={lastSets?.[k]}
              current={props.cur === set.id}
              record={records.get(set.id)}
              onRpe={() => setRpeFor(set.id)}
              onNote={() => setNoteFor(set.id)}
              onDelete={remove}
            />
          </SwipeRow>
        )
      })}
      <div class="entry-actions">
        <button
          class="btn btn-tint add-set grow"
          aria-label={tr('Add set to {name}', { name: exName(ex, lang) })}
          onClick={() =>
            editEntry((x) => {
              x.sets.push(emptySet())
            })
          }
        >
          <Plus size={18} /> {tr('Add set')}
        </button>
        <button class="btn btn-ghost add-set" onClick={() => setNoteFor('entry')} aria-label={e.note ? tr('Edit note for {name}', { name: exName(ex, lang) }) : tr('Add note to {name}', { name: exName(ex, lang) })}>
          <StickyNote size={18} /> {tr('Note')}
        </button>
        <button class="btn btn-ghost add-set" onClick={() => props.onReplace(e)} aria-label={tr('Replace {name}', { name: exName(ex, lang) })}>
          <ArrowLeftRight size={18} /> {tr('Replace')}
        </button>
      </div>
      </div>
      )}
      {onBar && (
        <PlatesSheet
          open={plates}
          onClose={() => setPlates(false)}
          kg={todo ? (todo.w ?? phs[e.sets.indexOf(todo)]?.w) : [...e.sets].reverse().find((x) => x.w)?.w}
          unit={e.unit ?? settings.value.plateUnit ?? weightUnit(u)}
          onUnit={setUnit}
          onChange={todo && ((kg) => editEntry((x) => void (x.sets.find((y) => y.id === todo.id)!.w = kg)))}
        />
      )}
      <NoteSheet
        open={noteFor === 'entry'}
        onClose={() => setNoteFor(null)}
        title={tr('Note · {name}', { name: exName(ex, lang) })}
        value={e.note}
        ideas={EXERCISE_NOTE_IDEAS}
        lastNote={prevNote ? { date: fmtShortDate(prevNote.date), text: prevNote.text } : undefined}
        placeholder={tr('Tempo, grip, seat height, how it felt…')}
        onSave={(n) => editEntry((x) => (x.note = n))}
      />
      <NoteSheet
        open={!!noteSet}
        onClose={() => setNoteFor(null)}
        title={noteSet ? tr('Set {n} note', { n: e.sets.indexOf(noteSet) + 1 }) : tr('Set note')}
        value={noteSet?.note}
        type={noteSet?.type}
        ideas={SET_NOTE_IDEAS}
        placeholder={tr('e.g. 80 → 60 → 40 kg, slow tempo')}
        onSave={(n, t) =>
          editEntry((x) => {
            const st = x.sets.find((y) => y.id === noteFor)
            if (!st) return
            st.note = n
            if (t) st.type = t
          })
        }
      />
      <RpeSheet
        open={!!rpeSet}
        value={rpeSet?.rpe}
        onClose={() => setRpeFor(null)}
        onPick={(v) => {
          editEntry((x) => {
            const st = x.sets.find((y) => y.id === rpeFor)
            if (st) st.rpe = v
          })
          setRpeFor(null)
        }}
      />
    </section>
  )
}

/** The set to do after the rest, with the weight and reps it has or will be filled with. */
function upNext(s: Session, id: string | null): UpNext | null {
  const e = s.entries.find((x) => x.sets.some((y) => y.id === id))
  if (!e) return null
  const { units, lang } = settings.value
  const ex = getEx(e.ex)
  const k = e.sets.findIndex((x) => x.id === id)
  const no = e.sets.slice(0, k + 1).filter((x) => x.type !== 'w').length
  const vals = merge(placeholders(e, lastSetsFor(e, lastPerformance(e.ex, sessions.value, s.id)))[k], pickVals(e.sets[k]))
  return { name: exName(ex, lang), set: e.sets[k].type === 'w' ? tr('Warm-up') : tr('Set {n}', { n: no }), load: fmtSetShort(vals, ex, units, true, loggedIn(e, units)) }
}

/** When a workout ended. A friend's one being gone over keeps it apart until it's saved. */
const endOf = (s: Session) => s.end ?? s.copy?.end
const setEnd = (d: Session, t: number) => void (d.copy ? (d.copy.end = t) : (d.end = t))

export function SessionScreen({ id }: { id: string }) {
  const s = sessions.value.find((x) => x.id === id)
  const [adding, setAdding] = useState(false)
  const [replacing, setReplacing] = useState<Entry | null>(null)
  const active = !!s && isLive(s)
  const cur = active ? currentSetId(s) : null
  const resting = active && !!rest.value
  const next = useMemo(() => (resting ? upNext(s, cur) : null), [resting, s, cur, settings.value.units, settings.value.lang, pairs.value])
  useSlidingFrame(cur)
  const sorter = useSorter({
    items: (s?.entries ?? []).map((e) => ({ id: e.id, ex: e.ex, ss: e.ss, text: plural(e.sets.filter((x) => x.type !== 'w').length, 'set') })),
    head: (x) => document.querySelector(`#entry-${x} > .entry-head`),
    onMove: (from, to) => editSession(id, (d) => moveItem(d.entries, from, to)),
  })
  if (!s)
    return (
      <>
        <TopBar title={tr('Workout')} back="history" />
        <Empty title={tr('Workout not found')}>{tr('It may have been deleted.')}</Empty>
      </>
    )
  const done = s.entries.reduce((n, e) => n + e.sets.filter((x) => x.done && x.type !== 'w').length, 0)
  const total = s.entries.reduce((n, e) => n + e.sets.filter((x) => x.type !== 'w').length, 0)

  /** What happens to the sets that aren't ticked. */
  const unticked = (c: ReturnType<typeof finishCheck>) =>
    [
      c.unchecked && (c.unchecked === 1 ? tr('1 set with values will be marked done.') : tr('{n} sets with values will be marked done.', { n: c.unchecked })),
      c.empty && (c.empty === 1 ? tr('1 empty set will be removed.') : tr('{n} empty sets will be removed.', { n: c.empty })),
    ].filter(Boolean)

  const finish = async () => {
    const c = finishCheck(s)
    if (!c.done && !c.unchecked) {
      if (await confirm(tr('Nothing logged yet'), { body: tr('Discard this empty workout?'), ok: tr('Discard'), danger: true })) {
        await deleteSession(s.id)
        go('workout', undefined, true)
      }
      return
    }
    if (!(await confirm(tr('Finish workout?'), { body: unticked(c).join(' ') || tr('Great work.'), ok: tr('Finish'), tick: true }))) return
    stopRest()
    finishWorkout(s.id)
    justFinished.value = s.id
    go('summary', s.id, true)
  }

  // a friend's workout being changed to what you did: until it's saved it counts for nothing and nobody sees it
  const copy = s.end ? undefined : s.copy
  const whose = copy && (friends.value.friends.find((p) => p.id === parseInt(s.from ?? ''))?.name ?? tr('Your friend'))
  const save = async () => {
    const c = finishCheck(s)
    if (!c.done && !c.unchecked) return toast(tr('There are no sets to save'))
    const body = [...unticked(c), friends.value.me?.sharing ? tr('It goes into your history, and your friends see it.') : tr('It goes into your history.')].join(' ')
    if (!(await confirm(tr('Save it as your workout?'), { body, ok: tr('Save'), tick: true }))) return
    await saveCopy(s.id)
    if (s.from) void passOn(s.from)
    justFinished.value = s.id
    go('summary', s.id, true)
  }
  /** With only some of its sets done, those may well be of the exercise that's leaving: it asks. */
  const replace = (entryId: string, exId: string) => {
    const e = s.entries.find((x) => x.id === entryId)
    if (!e || exId === e.ex) return
    const done = e.sets.filter((x) => x.done).length
    const all = e.sets.length
    if (!done || done === all) return replaceExercise(s.id, entryId, exId)
    openMenu(
      [
        {
          label: tr('Only the sets left ({n})', { n: all - done }),
          hint: tr('What you did stays in {name}.', { name: exName(getEx(e.ex), settings.value.lang) }),
          icon: <ArrowLeftRight size={18} />,
          run: () => replaceExercise(s.id, entryId, exId, true),
        },
        {
          label: tr('All the sets ({n})', { n: all }),
          hint: tr('Also what you did, as you logged it.'),
          icon: <Check size={18} />,
          run: () => replaceExercise(s.id, entryId, exId),
        },
      ],
      tr('Replace with {name}', { name: exName(getEx(exId), settings.value.lang) }),
    )
  }
  const discard = async () => {
    if (!(await confirm(tr('Discard this copy?'), { body: tr("{name}'s workout stays as it is.", { name: whose! }), ok: tr('Discard'), danger: true }))) return
    await discardCopy(s.id)
    go('workout', undefined, true)
  }

  const sessionMenu = () =>
    openMenu([
      {
        label: tr('Discard workout'),
        danger: true,
        icon: <Trash2 size={18} />,
        run: async () => {
          if (!(await confirm(tr('Discard this workout?'), { body: tr('Everything logged in it will be deleted.'), ok: tr('Discard'), danger: true }))) return
          stopRest()
          await deleteSession(s.id)
          go('workout', undefined, true)
        },
      },
    ])

  return (
    <div class="session">
      <TopBar
        back={active || copy ? 'workout' : 'history'}
        title={
          <input
            class="title-in"
            aria-label={tr('Workout name')}
            value={workoutName(s.name)}
            onInput={(e) => {
              const v = e.currentTarget.value
              editSession(s.id, (d) => (d.name = v))
            }}
          />
        }
        sub={
          active ? (
            <>
              <span class="elapsed">
                <Timer size={14} aria-hidden="true" /> <Elapsed start={s.start} />
              </span>{' '}
              · {done === 1 ? tr('1 set done') : tr('{n} sets done', { n: done })}
            </>
          ) : copy ? (
            tr('Copy, not saved yet')
          ) : (
            tr('Editing a past workout')
          )
        }
        right={
          active ? (
            <>
              <button class="icon-btn" aria-label={tr('Workout options')} onClick={sessionMenu}>
                <Ellipsis size={22} />
              </button>
              <button class="btn btn-primary btn-sm" onClick={finish}>
                {tr('Finish')}
              </button>
            </>
          ) : (
            <button class="btn btn-primary btn-sm" onClick={copy ? save : () => back('history')}>
              {copy ? tr('Save') : tr('Done')}
            </button>
          )
        }
      />
      <div class="page">
        {active && total > 0 && (
          <div class="progress-line" role="progressbar" aria-label={tr('Sets done')} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
            <span style={{ width: `${Math.min(100, (done / total) * 100)}%` }} />
          </div>
        )}
        {copy && (
          <section class="card">
            <h2>{tr('This is what {name} did', { name: whose! })}</h2>
            <p class="muted small-text">{tr("Change the weight, the reps or the sets to yours, and take out what you didn't do. Nobody sees it until you save it.")}</p>
          </section>
        )}
        {!active && (
          <div class="card row-gap wrap">
            <label class="field grow">
              <span>{tr('Started')}</span>
              <input
                type="datetime-local"
                value={localStamp(s.start)}
                onChange={(e) => {
                  const t = new Date(e.currentTarget.value).getTime()
                  if (Number.isFinite(t)) editSession(s.id, (d) => {
                    const len = (endOf(d) ?? t) - d.start
                    d.start = t
                    setEnd(d, t + len)
                  })
                }}
              />
            </label>
            <label class="field">
              <span>{tr('Minutes')}</span>
              <input
                type="text"
                inputMode="numeric"
                class="num-in"
                value={String(Math.round(((endOf(s) ?? s.start) - s.start) / 60000))}
                onChange={(e) => {
                  const m = parseNum(e.currentTarget.value)
                  if (m != null && m >= 0) editSession(s.id, (d) => setEnd(d, d.start + m * 60000))
                }}
              />
            </label>
          </div>
        )}
        <WithRow s={s} />
        <TagRow tags={s.tags} onChange={(t) => editSession(s.id, (d) => (d.tags = t))} hint={tr('Add tags: trainer, partner, place…')} />
        {s.entries.length === 0 && (
          <Empty title={tr('Add your first exercise')}>{tr('Search in English or Spanish, or filter by muscle and equipment.')}</Empty>
        )}
        {s.entries.length === 0 && active && <LibraryCard />}
        {blocks(s.entries).map((group, gi, all) => {
          const lastIdx = s.entries.findIndex((x) => x.id === group[group.length - 1].id)
          return (
            <Fragment key={group[0].id}>
              {group.length > 1 ? (
                <div class="superset">
                  <div class="superset-label">
                    <span>
                      <Link2 size={14} aria-hidden="true" /> {tr('Superset {letter} · {exercises}', { letter: supersetLetter(s.entries, group[0].ss!), exercises: plural(group.length, 'exercise') })}
                    </span>
                    <button class="btn-text" onClick={() => editSession(s.id, (d) => ungroup(d.entries, lastIdx))}>
                      {tr('Unlink')}
                    </button>
                  </div>
                  {group.map((e, k) => (
                    <EntryCard key={e.id} s={s} e={e} idx={k} letter={supersetLetter(s.entries, e.ss!)} pos={k + 1} cur={cur} grip={sorter.grip(e.id)} onReplace={setReplacing} />
                  ))}
                </div>
              ) : (
                <EntryCard s={s} e={group[0]} idx={0} cur={cur} grip={s.entries.length > 1 && sorter.grip(group[0].id)} onReplace={setReplacing} />
              )}
              {gi < all.length - 1 && (
                <button class="link-chip" onClick={() => editSession(s.id, (d) => linkWithNext(d.entries, lastIdx))}>
                  <Link2 size={14} aria-hidden="true" /> {group.length > 1 ? tr('Add next to this superset') : tr('Superset with next')}
                </button>
              )}
            </Fragment>
          )
        })}
        {active && (
          <button class="btn btn-ghost wide" onClick={finish}>
            <Trophy size={18} /> {tr('Finish workout')}
          </button>
        )}
        {copy && (
          <div class="row-gap">
            <button class="btn btn-ghost grow" onClick={discard}>
              {tr('Discard copy')}
            </button>
            <button class="btn btn-primary grow" onClick={save}>
              {tr('Save workout')}
            </button>
          </div>
        )}
        <textarea
          class="note-in"
          rows={2}
          placeholder={tr('Workout note')}
          value={s.note ?? ''}
          onInput={(ev) => {
            const v = ev.currentTarget.value
            editSession(s.id, (d) => (d.note = v || undefined))
          }}
        />
      </div>
      {sorter.view}
      <FloatBar>
        <WorkoutDock resting={resting} next={next} onAdd={() => setAdding(true)} />
      </FloatBar>
      <ExercisePicker
        open={adding}
        multi
        suggest={active ? (pick, selected) => <PickerSuggestions sessionId={s.id} pick={pick} selected={selected} /> : undefined}
        onClose={() => setAdding(false)}
        onDone={(ids, asSuperset) => {
          addExercises(s.id, ids, asSuperset)
          setAdding(false)
        }}
      />
      <ReplacePicker
        ex={replacing?.ex}
        have={s.entries.map((e) => e.ex)}
        onClose={() => setReplacing(null)}
        onPick={(id) => {
          setReplacing(null)
          replace(replacing!.id, id)
        }}
      />
    </div>
  )
}
