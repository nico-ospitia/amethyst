import { ChevronDown, Copy, Ellipsis, Pencil, Repeat, Save, Share, StickyNote, Trash2, Trophy } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { EquivalentScale } from '../components/balance'
import { MuscleMap } from '../components/body-map'
import { CloudStatusText } from '../components/cloud'
import { ShareSheet } from '../components/share'
import { TagRow } from '../components/tags'
import { confirm, Empty, InfoHeading, openMenu, Sheet, toast, TopBar } from '../components/ui'
import { lookOf, shareBgOf } from '../lib/avatar'
import { copyText } from '../lib/clipboard'
import { cloud } from '../lib/cloud'
import { type Equivalent, workoutEquivalents } from '../lib/equivalents'
import { exById, exName, getEx } from '../lib/exercises'
import { countAt, Finale, HURRY, recordAt } from '../lib/finale'
import { tr } from '../lib/i18n'
import { EASE, move, reducedMotion, shards } from '../lib/motion'
import { muscleWork } from '../lib/muscles'
import { PAIR_LABEL, pairFor, pairs } from '../lib/pairs'
import { appAddress, type CardData } from '../lib/share-card'
import { go } from '../lib/router'
import { activeSession, deleteSession, editSession, history, saveRoutine, sessions, settings } from '../lib/state'
import { RECORD_LABEL, type RecordKind, recordSets, sessionTotals } from '../lib/stats'
import { stravaExport } from '../lib/strava'
import { stravaDescription } from '../lib/strava-description'
import { compact, kgTo, weightUnit } from '../lib/units'
import { fmtDate, fmtTime, workoutName } from '../lib/util'
import type { Session } from '../lib/types'
import { justFinished, routineFromSession, startWorkout, supersetLetter } from '../lib/workout'
import { fmtSetShort, typeTag } from './session'

/** The workout as text for Strava's "Import → Text": one folded row until opened, then the how-to, Copy and the text. */
export function StravaCard({ sessionId }: { sessionId: string }) {
  const s = sessions.value.find((x) => x.id === sessionId)
  const st = settings.value
  // warm-ups only when Settings says so; notes stay out (they are in the description)
  const exp = useMemo(() => (s ? stravaExport(s, getEx, { units: st.units, warmups: st.stravaWarmups, notes: false }) : null), [s, st.units, st.stravaWarmups])
  const [copied, setCopied] = useState(false)
  if (!s || !exp) return null
  return (
    <details class="card strava strava-fold">
      <summary>
        <h2 class="grow">{tr('Text for Strava')}</h2>
        <ChevronDown size={20} class="fold-chevron" aria-hidden="true" />
      </summary>
      <div class="fold-body">
        {exp.text ? (
          <>
            <div class="strava-how">
              <p class="muted small-text grow">{tr("In the Strava app, open your activity and paste the following text to import your workout's exercises.")}</p>
              <button
                class="btn btn-primary btn-sm"
                onClick={async () => {
                  const ok = await copyText(exp.text)
                  setCopied(ok)
                  toast(ok ? tr('Copied — paste it in Strava') : tr('Copy failed — select the text and copy it'), ok ? 'info' : 'error')
                }}
              >
                <Copy size={16} /> {copied ? tr('Copied') : tr('Copy')}
              </button>
            </div>
            <pre class="strava-text" tabIndex={0} aria-label={tr('Strava text')}>
              {exp.text}
            </pre>
          </>
        ) : (
          <p class="muted">{tr('No completed sets to export.')}</p>
        )}
        {exp.mapped.length > 0 && (
          <details class="mapped">
            <summary>
              {exp.mapped.length === 1
                ? tr('1 exercise not in Strava, exported as the closest match')
                : tr('{n} exercises not in Strava, exported as the closest match', { n: exp.mapped.length })}
            </summary>
            <ul>
              {exp.mapped.map((m) => (
                <li key={m.name}>
                  {m.name} → <strong>{m.strava}</strong>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </details>
  )
}

/** A description for the Strava activity: every set, warm-ups told apart, effort, records and notes. */
function StravaDescriptionCard({ s, records, equiv }: { s: Session; records: Map<string, RecordKind[]>; equiv?: Equivalent }) {
  const st = settings.value
  const text = useMemo(
    () =>
      stravaDescription(s, {
        getEx,
        units: st.units,
        lang: st.lang,
        records,
        equivalent: equiv ? `${tr("That's the weight of")} ${equiv.text}` : undefined,
        appUrl: appAddress(),
      }),
    [s, st.units, st.lang, records, equiv, pairs.value],
  )
  const [copied, setCopied] = useState(false)
  return (
    <section class="card strava">
      <div class="row-between">
        <h2>{tr('Description')}</h2>
        <button
          class="btn btn-primary btn-sm"
          onClick={async () => {
            const ok = await copyText(text)
            setCopied(ok)
            toast(ok ? tr('Copied — paste it in the activity description') : tr('Copy failed — select the text and copy it'), ok ? 'info' : 'error')
          }}
        >
          <Copy size={16} /> {copied ? tr('Copied') : tr('Copy')}
        </button>
      </div>
      <pre class="strava-text strava-desc" tabIndex={0} aria-label={tr('Description')}>
        {text}
      </pre>
    </section>
  )
}

/** A number of the workout: with a finale, it counts up to `to` as far as `at` says. */
function Count({ to, finale, at = countAt, children }: { to: number; finale: Finale | null; at?: (t: number) => number; children: (n: number) => ComponentChildren }) {
  const [part, setPart] = useState(finale ? 0 : 1)
  useEffect(() => {
    if (!finale) return
    let raf = requestAnimationFrame(function tick() {
      const now = at(finale.t)
      setPart(now)
      if (now < 1) raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [finale])
  return <>{children(part < 1 ? Math.floor(to * part) : to)}</>
}

/**
 * The page under the body while the finale plays: the records fall into their place one by one, in gold, and the rest
 * comes in after them. Until it begins, only the numbers are there.
 */
function useStage(finale: Finale | null) {
  const page = useRef<HTMLDivElement>(null)
  const began = finale?.began.value
  useLayoutEffect(() => {
    if (!finale || began == null || !page.current) return
    const plays: (Animation | null)[] = []
    const comeIn = (el: Element, s: number) => plays.push(move(el, [{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], 320, EASE.out, s * 1000))
    const rows = [...page.current.querySelectorAll<HTMLElement>('.rec-list > li')]
    const FALL = 420
    rows.forEach((li, i) => {
      const lands = recordAt(i, rows.length) * 1000
      const from = `translateY(-110px) rotate(${i % 2 ? 5 : -5}deg) scale(1.12)`
      plays.push(
        move(li, [{ opacity: 0, transform: from }, { opacity: 1, offset: 0.3 }, { opacity: 1, transform: 'none' }], FALL, 'cubic-bezier(0.4, 0.1, 0.4, 1.35)', lands - FALL * 0.75),
        move(li.querySelector('.rec-shine'), [{ transform: 'translateX(-110%) skewX(-18deg)' }, { transform: 'translateX(380%) skewX(-18deg)' }], 760, EASE.std, lands),
      )
    })
    let after = rows.length ? recordAt(rows.length - 1, rows.length) + 0.15 : 1.6
    for (const el of page.current.children) {
      if (el.matches('.sum-stats')) continue
      if (el.matches('.rec-card')) comeIn(el, 1.5)
      else comeIn(el, (after += 0.06))
    }
    // on the finale's clock, also when the first frame is late
    for (const a of plays) if (a) a.startTime = began
    let next = 0
    let raf = requestAnimationFrame(function tick() {
      if (finale.hurried) for (const a of plays) if (a) a.playbackRate = HURRY
      while (next < rows.length && finale.t >= recordAt(next, rows.length)) {
        const li = rows[next++]
        const { top, bottom } = li.getBoundingClientRect()
        if (!finale.hurried && top > 0 && bottom < innerHeight) shards(li.querySelector('svg'), 9)
      }
      if (!finale.over) raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [began])
  return { page, waiting: !!finale && began == null }
}

export function SummaryScreen({ id }: { id: string }) {
  const s = sessions.value.find((x) => x.id === id)
  const fresh = justFinished.value === id
  const finale = useMemo(() => (justFinished.peek() === id && !reducedMotion() ? new Finale() : null), [id])
  // any touch plays the rest of it in a moment (and still does what it touches)
  useEffect(() => {
    if (!finale) return
    const tap = () => finale.hurry()
    addEventListener('pointerdown', tap, { capture: true, passive: true })
    // no body to wait for: a workout without muscles, or a phone that can't draw it
    const late = setTimeout(() => finale.start(), work.size ? 1200 : 0)
    return () => {
      removeEventListener('pointerdown', tap, { capture: true })
      clearTimeout(late)
    }
  }, [finale])
  useEffect(() => () => void (justFinished.value === id && (justFinished.value = null)), [id])
  const { page, waiting } = useStage(finale)
  const [saveOpen, setSaveOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [rname, setRname] = useState('')
  const records = useMemo(() => recordSets(sessions.value, exById.value), [sessions.value, exById.value])
  const work = useMemo(() => (s ? muscleWork([s], exById.value) : new Map<string, number>()), [s, exById.value])
  // a different comparison every workout: picked over the whole history so recent ones don't repeat
  const equiv = useMemo(() => workoutEquivalents(history.value).get(id), [history.value, id, pairs.value])
  if (!s)
    return (
      <>
        <TopBar title={tr('Workout')} back="history" />
        <Empty title={tr('Workout not found')}>{tr('It may have been deleted.')}</Empty>
      </>
    )
  const lang = settings.value.lang
  const u = settings.value.units
  const t = sessionTotals(s)
  const recs = s.entries.flatMap((e) => e.sets.filter((x) => records.has(x.id)).map((x) => ({ ex: e.ex, x, kinds: records.get(x.id)! })))

  const card: CardData = {
    name: workoutName(s.name),
    start: s.start,
    durationMs: t.duration,
    sets: t.sets,
    volumeKg: t.volume,
    records: recs.map(({ ex, x }) => `${exName(getEx(ex), lang)} ${fmtSetShort(x, getEx(ex), u)}`),
    work,
    equivalent: equiv,
    look: lookOf(settings.value),
    bg: shareBgOf(settings.value),
    units: u,
    lang,
    appUrl: appAddress(),
  }

  const menu = () =>
    openMenu([
      { label: tr('Share workout'), icon: <Share size={18} />, run: () => setShareOpen(true) },
      { label: tr('Edit workout'), icon: <Pencil size={18} />, run: () => go('session', s.id) },
      {
        label: tr('Repeat this workout'),
        icon: <Repeat size={18} />,
        run: async () => {
          if (activeSession.value) {
            toast(tr('Finish or discard the current workout first'))
            return
          }
          const n = startWorkout({ from: s })
          go('session', n.id)
        },
      },
      { label: tr('Save as routine'), icon: <Save size={18} />, run: () => (setRname(workoutName(s.name)), setSaveOpen(true)) },
      {
        label: tr('Delete workout'),
        danger: true,
        icon: <Trash2 size={18} />,
        run: async () => {
          if (!(await confirm(tr('Delete this workout?'), { body: tr('This cannot be undone.'), ok: tr('Delete'), danger: true }))) return
          await deleteSession(s.id)
          go('history', undefined, true)
        },
      },
    ])

  const mins = Math.max(0, Math.round(t.duration / 60000))
  return (
    <div class="summary">
      <TopBar
        large
        back={fresh ? 'workout' : 'history'}
        kicker={fresh ? tr('Workout complete') : undefined}
        title={workoutName(s.name)}
        sub={`${fmtDate(s.start)} · ${fmtTime(s.start)}`}
        right={
          <button class="icon-btn" aria-label={tr('Workout options')} onClick={menu}>
            <Ellipsis size={22} />
          </button>
        }
      />
      {work.size > 0 && (
        <div class="sum-hero">
          <MuscleMap work={work} lang={lang} list={false} finale={finale} />
        </div>
      )}
      <div ref={page} class={`page ${fresh ? 'has-float' : ''} ${waiting ? 'waiting' : ''}`}>
        <div class="sum-stats">
          <div class="sum-stat">
            <span>{tr('Duration')}</span>
            <b>
              <Count to={mins} finale={finale}>
                {(n) => (mins < 60 ? n : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`)}
              </Count>
              <small>{mins < 60 ? 'min' : 'h'}</small>
            </b>
          </div>
          <div class="sum-stat">
            <span>{tr('Sets')}</span>
            <b>
              <Count to={t.sets} finale={finale}>
                {(n) => n}
              </Count>
            </b>
          </div>
          <div class="sum-stat">
            <span>{tr('Volume')}</span>
            <b>
              <Count to={kgTo(t.volume, u)} finale={finale}>
                {compact}
              </Count>
              <small>{weightUnit(u)}</small>
            </b>
          </div>
          <div class={`sum-stat ${recs.length ? 'rec' : ''}`}>
            <span>{tr('Records')}</span>
            <b>
              <Count to={recs.length} finale={recs.length ? finale : null} at={(t) => recs.filter((_, i) => t >= recordAt(i, recs.length)).length / recs.length}>
                {(n) => n}
              </Count>
            </b>
          </div>
        </div>
        {recs.length > 0 && (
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
                    {exName(getEx(ex), lang)} <b class="tnum">{fmtSetShort(x, getEx(ex), u)}</b>
                    <small>{kinds.map((k) => tr(RECORD_LABEL[k])).join(' · ')}</small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {equiv && (
          <EquivalentScale key={s.id} id={s.id} e={equiv} volume={`${compact(kgTo(t.volume, u))} ${weightUnit(u)}`} finale={finale} from={(recs.length ? recordAt(recs.length - 1, recs.length) : 1.5) + 0.5} />
        )}
        <TagRow tags={s.tags} onChange={(t) => editSession(s.id, (d) => (d.tags = t), true)} hint={tr('Add tags: trainer, partner, place…')} />
        {fresh && cloud.value.key && (
          <p class="cloud-summary">
            <CloudStatusText />
          </p>
        )}
        {work.size > 0 && (
          <section class="card">
            <InfoHeading title={tr('Muscles worked')}>
              {tr('The more sets a muscle got, the bigger it gets; what you skipped shrinks. Main muscles count 1 set, secondary ½.')}
            </InfoHeading>
            <MuscleMap work={work} lang={lang} body={false} />
          </section>
        )}
        <StravaDescriptionCard s={s} records={records} equiv={equiv} />
        <StravaCard sessionId={s.id} />
        <section class="card">
          <h2>{tr('Exercises')}</h2>
          {s.entries.map((e, ei) => {
            const ex = getEx(e.ex)
            const pair = pairFor(e.ex)
            let n = 0
            let pos = 1
            while (e.ss && ei - pos >= 0 && s.entries[ei - pos].ss === e.ss) pos++
            const labels = e.sets.map((x) => (x.type === 'w' ? typeTag('w') : `${++n}${x.type === 'd' ? ` ${tr('drop')}` : x.type === 'f' ? ` ${tr('fail')}` : ''}`))
            return (
              <div class="sum-ex" key={e.id}>
                <button class="link-like" onClick={() => go('exercise', e.ex)}>
                  {e.ss && (
                    <span class="ss-tag">
                      {supersetLetter(s.entries, e.ss)}
                      {pos}
                    </span>
                  )}
                  {exName(ex, lang)}
                  {pair && <span class="pair-note"> · {tr(e.both ? PAIR_LABEL[pair].both : PAIR_LABEL[pair].one)}</span>}
                </button>
                <div class="sum-sets">
                  {e.sets.map((x, i) => (
                    <span key={x.id} class={`sum-set ${x.type !== 'n' ? 't-' + x.type : ''} ${records.has(x.id) ? 'rec' : ''}`}>
                      {x.type === 'w' ? `${labels[i]} ` : `${labels[i]}. `}
                      {fmtSetShort(x, ex, u)}
                      {x.rpe ? ` @${x.rpe}` : ''}
                      {x.note ? ' *' : ''}
                    </span>
                  ))}
                </div>
                {e.note && (
                  <p class="note-line">
                    <StickyNote size={13} aria-hidden="true" /> {e.note}
                  </p>
                )}
                {e.sets.map((x, i) =>
                  x.note ? (
                    <p class="note-line" key={x.id}>
                      <StickyNote size={13} aria-hidden="true" /> {tr('Set {n}: {note}', { n: labels[i], note: x.note })}
                    </p>
                  ) : null,
                )}
              </div>
            )
          })}
          {s.note && <p class="muted">{s.note}</p>}
        </section>
        {fresh && (
          <div class="row-gap">
            <button class="btn btn-ghost grow" onClick={() => (setRname(workoutName(s.name)), setSaveOpen(true))}>
              <Save size={18} /> {tr('Save as routine')}
            </button>
            <button class="btn btn-primary grow" onClick={() => go('workout', undefined, true)}>
              {tr('Done')}
            </button>
          </div>
        )}
      </div>
      {fresh && (
        <div class="float-bar">
          <button class="btn btn-primary big share-btn" onClick={() => setShareOpen(true)}>
            <Share size={20} /> {tr('Share workout')}
          </button>
        </div>
      )}
      <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)} data={card} />
      <Sheet open={saveOpen} onClose={() => setSaveOpen(false)} title={tr('Save as routine')}>
        <label class="field">
          <span>{tr('Routine name')}</span>
          <input value={rname} onInput={(e) => setRname(e.currentTarget.value)} autofocus />
        </label>
        <button
          class="btn btn-primary wide"
          disabled={!rname.trim()}
          onClick={async () => {
            await saveRoutine(routineFromSession(s, rname.trim()))
            setSaveOpen(false)
            toast(tr('Routine saved'))
          }}
        >
          {tr('Save routine')}
        </button>
      </Sheet>
    </div>
  )
}
