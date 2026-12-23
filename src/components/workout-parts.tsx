import { ArrowDown, ArrowUp, ChevronDown, Equal, StickyNote, Trophy } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { flushSync } from 'preact/compat'
import { useEffect, useRef, useState } from 'preact/hooks'
import { exName } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { glide, reducedMotion, rollUp, unroll } from '../lib/motion'
import { PAIR_LABEL, pairOf } from '../lib/pairs'
import { cameBack, go } from '../lib/router'
import { settings } from '../lib/state'
import { type againstLast, type Change, entryTotals, RECORD_LABEL, type RecordKind } from '../lib/stats'
import type { Entry, Exercise, Session, SetEntry, Settings } from '../lib/types'
import { compact, distUnit, fmtDuration, fmtWeight, kgTo, metersTo, weightUnit } from '../lib/units'
import { fmtShortDate, plural } from '../lib/util'
import { supersetLetter } from '../lib/workout'
import { columns, fmtSetShort, typeTag } from '../screens/session'
import { Thumb } from './exercise-ui'

/** The records of a workout, in gold (on the Summary, and on a friend's workout). */
export function RecordsCard({ recs }: { recs: { ex: Exercise; x: SetEntry; kinds: RecordKind[] }[] }) {
  const { lang, units } = settings.value
  return (
    <section class="card rec-card">
      <h2 class="records-head">{tr('New records')}</h2>
      <ul class="rec-list">
        {recs.map(({ ex, x, kinds }) => (
          <li key={x.id}>
            <i class="rec-shine" />
            <span class="rec-cup">
              <Trophy size={18} aria-hidden="true" />
            </span>
            <span class="rec-name">
              {exName(ex, lang)} <b class="tnum">{fmtSetShort(x, ex, units)}</b>
              <small>{kinds.map((k) => tr(RECORD_LABEL[k])).join(' · ')}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** How each exercise went against the last time it was done before (stats.ts). */
type Before = ReturnType<typeof againstLast>
type Fold = 'open' | 'closing'

/** What was open in the workout looked at last: coming back from an exercise's page, it's as it was. */
let kept: { id: string; open: string[] } = { id: '', open: [] }

/**
 * The exercises of a workout: a folded card for each one that opens into the table of its sets, and a button that opens
 * them all. The photo and the name go to the exercise's page. A friend's have no `before`, and `opens` says which ones
 * this app has. What goes in it comes under the list.
 */
export function ExerciseCards(props: {
  s: Session
  records: Map<string, RecordKind[]>
  exOf: (id: string) => Exercise
  before?: Before
  opens?: (id: string) => boolean
  children?: ComponentChildren
}) {
  const { s } = props
  const rated = s.entries.some((e) => e.sets.some((x) => x.rpe))
  const box = useRef<HTMLElement>(null)
  const [folds, setFolds] = useState<ReadonlyMap<string, Fold>>(() => new Map(cameBack && kept.id === s.id ? kept.open.map((id) => [id, 'open']) : []))
  const ids = s.entries.map((e) => e.id)
  const closed = ids.filter((id) => folds.get(id) !== 'open')
  useEffect(() => void (kept = { id: s.id, open: ids.filter((id) => folds.get(id) === 'open') }), [folds])

  /** Changes the cards at once and plays the difference: what's under them, to the end of the page, makes room. */
  const slide = (change: () => void) =>
    glide(
      () => [...box.current!.parentElement!.children, ...box.current!.children] as HTMLElement[],
      () => flushSync(change),
    )
  const put = (which: string[], how: Fold | null, from?: Fold) =>
    setFolds((was) => {
      const next = new Map(was)
      for (const id of which) if (!from || was.get(id) === from) how ? next.set(id, how) : next.delete(id)
      return next
    })
  const fold = (which: string[], open: boolean) => {
    const cards = which.map((id) => document.getElementById(`ex-${id}`)!)
    const was = cards.map((c) => c.offsetHeight)
    slide(() => {
      // one still on its way starts again from where it ends
      for (const c of cards) for (const el of [c, c.querySelector('.ex-sets')]) el?.getAnimations().forEach((a) => a.cancel())
      put(which, open ? 'open' : reducedMotion() ? null : 'closing')
    })
    if (open) cards.forEach((c, i) => unroll(c, c.offsetHeight - was[i]))
    else void Promise.allSettled(cards.map((c) => rollUp(c.querySelector('.ex-sets'))?.finished)).then(() => put(which, null, 'closing'))
  }

  return (
    <section class="ex-cards" ref={box}>
      <div class="row-between ex-cards-head">
        <h2>{tr('Exercises')}</h2>
        <button class="btn btn-primary btn-sm" aria-expanded={!closed.length} onClick={() => fold(closed.length ? closed : ids, closed.length > 0)}>
          {closed.length ? tr('Open all') : tr('Close all')}
          <ChevronDown size={16} class="fold-chevron" aria-hidden="true" />
        </button>
      </div>
      {s.entries.map((e, i) => {
        let pos = 1
        while (e.ss && s.entries[i - pos]?.ss === e.ss) pos++
        return (
          <ExerciseCard
            key={e.id}
            e={e}
            ex={props.exOf(e.ex)}
            tag={e.ss && `${supersetLetter(s.entries, e.ss)}${pos}`}
            records={props.records}
            rated={rated}
            before={props.before && (props.before.get(e.ex) ?? null)}
            opens={!props.opens || props.opens(e.ex)}
            how={folds.get(e.id)}
            onFold={() => fold([e.id], folds.get(e.id) !== 'open')}
            slide={slide}
          />
        )
      })}
      {props.children}
    </section>
  )
}

function ExerciseCard(props: {
  e: Entry
  ex: Exercise
  /** its place in a superset: A1, A2… */
  tag?: string
  records: Map<string, RecordKind[]>
  /** some set of the workout says how hard it was: every card has the column, so that they line up */
  rated: boolean
  /** null: done for the first time */
  before?: { date: number; sets: Map<string, Change> } | null
  opens: boolean
  how?: Fold
  onFold: () => void
  slide: (change: () => void) => void
}) {
  const { e, ex, how, records, rated, before } = props
  const { lang, units: u } = settings.value
  const [reading, setReading] = useState(false)
  const pair = pairOf(ex)
  const name = exName(ex, lang)
  const total = entryTotals(e)
  let n = 0
  const labels = e.sets.map((x) => (x.type === 'w' ? typeTag('w') : `${++n}${x.type === 'd' ? ` ${tr('drop')}` : x.type === 'f' ? ` ${tr('fail')}` : ''}`))
  const notes = [e.note, ...e.sets.map((x, i) => x.note && tr('Set {n}: {note}', { n: labels[i], note: x.note }))].filter(Boolean)
  // what nobody typed (the weight, in most moves done with the body) leaves its column blank
  const cols = columns(ex, u).map((c) => ({ ...c, used: e.sets.some((x) => x[c.key]) }))
  const open = props.opens ? () => go('exercise', e.ex) : undefined
  const photo = <Thumb ex={ex} size={60} />
  const title = (
    <>
      {props.tag && <span class="ss-tag">{props.tag}</span>}
      {name}
      {pair && <span class="pair-note"> · {tr(e.both ? PAIR_LABEL[pair].both : PAIR_LABEL[pair].one)}</span>}
    </>
  )
  return (
    <section id={`ex-${e.id}`} class={`card ex-card ${how ?? ''}`} aria-label={name}>
      <div class={`ex-head ${notes.length ? 'noted' : ''}`}>
        {/* the same as the name, which is the one that's read aloud */}
        {open ? (
          <button class="ex-photo" tabIndex={-1} aria-hidden="true" onClick={open}>
            {photo}
          </button>
        ) : (
          <span class="ex-photo">{photo}</span>
        )}
        {open ? (
          <button class="ex-name" onClick={open}>
            {title}
          </button>
        ) : (
          <span class="ex-name">{title}</span>
        )}
        <button class="ex-fold" aria-expanded={how === 'open'} aria-controls={`sets-${e.id}`} onClick={props.onFold}>
          <span class="tnum">{[total.sets ? plural(total.sets, 'set') : tr('Warm-up'), amount(total, ex, u)].filter(Boolean).join(' · ')}</span>
          <ChevronDown size={20} class="fold-chevron" aria-hidden="true" />
        </button>
        {notes.length > 0 && (
          <button class={`info-btn ex-note ${reading ? 'on' : ''}`} aria-expanded={reading} aria-controls={`notes-${e.id}`} aria-label={tr('Notes on {name}', { name })} onClick={() => props.slide(() => setReading(!reading))}>
            <StickyNote size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {reading && (
        <div id={`notes-${e.id}`} class="info-note small-text ex-notes">
          {notes.map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </div>
      )}
      {how && (
        <div id={`sets-${e.id}`} class="ex-sets" inert={how === 'closing'}>
          <div role="table" aria-label={name} style={{ '--cols': `22fr 19fr 19fr${rated ? ' 19fr' : ''}${before !== undefined ? ' 26fr' : ''}` }}>
            <div role="row" class="ex-cols">
              <span role="columnheader">{tr('Set')}</span>
              {cols.map((c) => (
                <span role="columnheader" key={c.key}>
                  {c.used && c.label}
                </span>
              ))}
              {rated && <span role="columnheader">RPE</span>}
              {before !== undefined && <span role="columnheader">{before ? tr('vs {period}', { period: fmtShortDate(before.date) }) : tr('First time')}</span>}
            </div>
            {e.sets.map((x, i) => (
              <div role="row" key={x.id} class={x.type === 'w' ? 'warm' : records.has(x.id) ? 'rec' : ''}>
                <span role="rowheader">
                  {labels[i]} {records.has(x.id) && <Trophy size={13} aria-label={tr('New record')} />}
                </span>
                {cols.map((c) => (
                  <span role="cell" key={c.key}>
                    {c.used && shown(x, c.key, ex, u)}
                  </span>
                ))}
                {rated && <span role="cell">{x.rpe ? <b class={`rpe-tag ${x.rpe >= 9 ? 'hard' : ''}`}>{x.rpe}</b> : <span class="muted">–</span>}</span>}
                {before !== undefined && <span role="cell">{before && x.type !== 'w' && <Arrow c={before.sets.get(x.id)} ex={ex} u={u} />}</span>}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

const shown = (x: Partial<SetEntry>, key: 'w' | 'r' | 't' | 'd', ex: Exercise, u: Settings['units']) =>
  x[key] == null ? '–' : key === 'w' ? fmtWeight(x.w, u) : key === 't' ? fmtDuration(x.t) : key === 'd' ? metersTo(x.d!, u, ex.t) : x.r

/** The volume of an exercise; of one that isn't about weight, its reps, distance or time. */
function amount(t: ReturnType<typeof entryTotals>, ex: Exercise, u: Settings['units']): string {
  // the weight of an assisted move is help
  if (t.volume && ex.t !== 'assist') return `${compact(kgTo(t.volume, u))} ${weightUnit(u)}`
  if (t.reps) return plural(t.reps, 'rep')
  if (t.dist) return `${metersTo(t.dist, u, ex.t)} ${distUnit(u, ex.t)}`
  return t.time ? fmtDuration(t.time) : ''
}

/** How a set went against the last time: up, the same or down, and by how much. */
function Arrow({ c, ex, u }: { c?: Change; ex: Exercise; u: Settings['units'] }) {
  if (!c) return <span class="muted">–</span>
  if (c.way === 'same') return <Equal class="muted" size={15} aria-label={tr('Same as last time')} />
  const by = shown({ [c.of]: c.by }, c.of, ex, u)
  return (
    <span class={`ex-arrow ${c.way === 'up' ? 'delta-up' : 'delta-down'}`}>
      {c.way === 'up' ? <ArrowUp size={14} strokeWidth={2.6} aria-label={tr('Up')} /> : <ArrowDown size={14} strokeWidth={2.6} aria-label={tr('Down')} />}
      {c.of === 'r' ? plural(c.by, 'rep') : c.of === 't' ? by : `${by} ${c.of === 'w' ? weightUnit(u) : distUnit(u, ex.t)}`}
    </span>
  )
}
