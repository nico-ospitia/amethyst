import { ChevronDown, Copy, Ellipsis, Pencil, Repeat, Save, Share, StickyNote, Trash2, Trophy } from 'lucide-preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { MuscleMap } from '../components/body-map'
import { CloudStatusText } from '../components/cloud'
import { EquivalentNote } from '../components/equivalent'
import { ShareSheet } from '../components/share'
import { TagRow } from '../components/tags'
import { confirm, Empty, openMenu, Sheet, toast, TopBar } from '../components/ui'
import { lookOf, shareBgOf } from '../lib/avatar'
import { copyText } from '../lib/clipboard'
import { cloud } from '../lib/cloud'
import { type Equivalent, workoutEquivalents } from '../lib/equivalents'
import { exById, exName, getEx } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { muscleWork } from '../lib/muscles'
import { PAIR_LABEL, pairFor, pairs } from '../lib/pairs'
import { appAddress, type CardData } from '../lib/share-card'
import { go } from '../lib/router'
import { activeSession, deleteSession, editSession, history, saveRoutine, sessions, settings } from '../lib/state'
import { RECORD_LABEL, type RecordKind, recordSets, sessionTotals } from '../lib/stats'
import { stravaExport } from '../lib/strava'
import { stravaDescription } from '../lib/strava-description'
import { compact, kgTo, weightUnit } from '../lib/units'
import { fmtDate, fmtTime, plural, workoutName } from '../lib/util'
import type { Session } from '../lib/types'
import { justFinished, routineFromSession, startWorkout, supersetLetter } from '../lib/workout'
import { fmtSetShort, typeTag } from './session'

/** The workout as text for Strava's "Import → Text": folded away until asked for, with a Copy button on top. */
export function StravaCard({ sessionId }: { sessionId: string }) {
  const s = sessions.value.find((x) => x.id === sessionId)
  const st = settings.value
  // warm-ups only when Settings says so; notes stay out (they are in the description)
  const exp = useMemo(() => (s ? stravaExport(s, getEx, { units: st.units, warmups: st.stravaWarmups, notes: false }) : null), [s, st.units, st.stravaWarmups])
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)
  if (!s || !exp) return null
  const exercises = exp.text ? exp.text.split(/\n\s*\n/).length : 0
  return (
    <section class="card strava">
      <div class="row-between">
        <h2>{tr('Text for Strava')}</h2>
        <button
          class="btn btn-primary btn-sm"
          disabled={!exp.text}
          onClick={async () => {
            const ok = await copyText(exp.text)
            setCopied(ok)
            toast(ok ? tr('Copied — paste it in Strava') : tr('Copy failed — select the text and copy it'), ok ? 'info' : 'error')
          }}
        >
          <Copy size={16} /> {copied ? tr('Copied') : tr('Copy')}
        </button>
      </div>
      <p class="muted small-text">{tr("In the Strava app, open your activity and paste the following text to import your workout's exercises.")}</p>
      {exp.text ? (
        <details class="strava-fold" onToggle={(e) => setOpen(e.currentTarget.open)}>
          <summary>
            <span class="grow">{open ? tr('Hide text') : tr('Show text')}</span>
            <span class="muted">{plural(exercises, 'exercise')}</span>
            <ChevronDown size={18} class="fold-chevron" aria-hidden="true" />
          </summary>
          <pre class="strava-text" tabIndex={0} aria-label={tr('Strava text')}>
            {exp.text}
          </pre>
        </details>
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
    </section>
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
      <p class="muted small-text">{tr('For the description of your Strava activity: every set, warm-ups apart, with effort, records and notes.')}</p>
      <pre class="strava-text strava-desc" tabIndex={0} aria-label={tr('Description')}>
        {text}
      </pre>
    </section>
  )
}

export function SummaryScreen({ id }: { id: string }) {
  const s = sessions.value.find((x) => x.id === id)
  const fresh = justFinished.value === id
  useEffect(() => () => void (justFinished.value === id && (justFinished.value = null)), [id])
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
  const recs = s.entries.flatMap((e) => e.sets.filter((x) => records.has(x.id)).map((x) => ({ e, x, kinds: records.get(x.id)! })))

  const card: CardData = {
    name: workoutName(s.name),
    start: s.start,
    durationMs: t.duration,
    sets: t.sets,
    volumeKg: t.volume,
    records: recs.map(({ e, x }) => `${exName(getEx(e.ex), lang)} ${fmtSetShort(x, getEx(e.ex), u)}`),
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
  const dur = mins < 60 ? { v: String(mins), u: 'min' } : { v: `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`, u: 'h' }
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
          <MuscleMap work={work} lang={lang} list={false} />
        </div>
      )}
      <div class={`page ${fresh ? 'has-float' : ''}`}>
        <div class="sum-stats">
          <div class="sum-stat">
            <span>{tr('Duration')}</span>
            <b>
              {dur.v}
              <small>{dur.u}</small>
            </b>
          </div>
          <div class="sum-stat">
            <span>{tr('Sets')}</span>
            <b>{t.sets}</b>
          </div>
          <div class="sum-stat">
            <span>{tr('Volume')}</span>
            <b>
              {compact(kgTo(t.volume, u))}
              <small>{weightUnit(u)}</small>
            </b>
          </div>
          <div class={`sum-stat ${recs.length ? 'rec' : ''}`}>
            <span>{tr('Records')}</span>
            <b>{recs.length}</b>
          </div>
        </div>
        {equiv && <EquivalentNote e={equiv} />}
        <TagRow tags={s.tags} onChange={(t) => editSession(s.id, (d) => (d.tags = t), true)} hint={tr('Add tags: trainer, partner, place…')} />
        {fresh && cloud.value.key && (
          <p class="cloud-summary">
            <CloudStatusText />
          </p>
        )}
        {recs.length > 0 && (
          <section class="card">
            <h2 class="row-gap records-head">
              <Trophy size={18} class="accent-ink" /> {tr('New records')}
            </h2>
            <ul class="plain-list rec-list">
              {recs.map(({ e, x, kinds }) => (
                <li key={x.id}>
                  <span class="rec-name">
                    {exName(getEx(e.ex), lang)} <b class="tnum">{fmtSetShort(x, getEx(e.ex), u)}</b>
                  </span>
                  <span class="muted small-text">{kinds.map((k) => tr(RECORD_LABEL[k])).join(' · ')}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {work.size > 0 && (
          <section class="card">
            <h2>{tr('Muscles worked')}</h2>
            <p class="muted small-text">{tr('The more sets a muscle got, the bigger it gets; what you skipped shrinks. Main muscles count 1 set, secondary ½.')}</p>
            <MuscleMap work={work} lang={lang} body={false} />
          </section>
        )}
        <StravaCard sessionId={s.id} />
        <StravaDescriptionCard s={s} records={records} equiv={equiv} />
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
