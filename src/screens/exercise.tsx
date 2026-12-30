import { signal, useSignal } from '@preact/signals'
import { BookOpen, Pencil, Plus, StickyNote, Trash2, Trophy } from 'lucide-preact'
import { Fragment } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { MuscleMap } from '../components/body-map'
import { LineChart, type Pt } from '../components/charts'
import { type BrowserState, browserState, ExerciseBrowser, StravaBadge, Thumb } from '../components/exercise-ui'
import { Library, MyRoutineCards } from '../components/library'
import { MovePlayer } from '../components/move3d'
import { PhotoPlayer } from '../components/photos'
import { Chip, confirm, Empty, Segmented, Sheet, Stat, toast, TopBar } from '../components/ui'
import {
  CATEGORY_LABEL,
  EQUIPMENT_LABEL,
  EQUIPMENT_ORDER,
  exAltName,
  exName,
  getEx,
  groupLabel,
  type Instructions,
  label,
  library,
  loadInstructions,
  MUSCLE_LABEL,
  MUSCLES_ORDER,
  norm,
  twinOf,
} from '../lib/exercises'
import { msg, tr } from '../lib/i18n'
import { moveOf } from '../lib/moves'
import { back, cameBack, go } from '../lib/router'
import { activeSession, deleteCustomExercise, history, saveCustomExercise, sessions, settings } from '../lib/state'
import { asLoad, exerciseHistory, recordKinds, RECORD_LABEL, recordSets } from '../lib/stats'
import { loadFactor, pairFor, pairs } from '../lib/pairs'
import type { Entry, Exercise, SetEntry, Tracking } from '../lib/types'
import { distUnit, fmtDuration, fmtWeight, kgTo, metersTo, weightUnit } from '../lib/units'
import { fmtDate, fmtShortDate, plural, uid } from '../lib/util'
import { addExercises } from '../lib/workout'
import { exById } from '../lib/exercises'
import { muscleShare } from '../lib/muscles'
import { pageTo } from '../lib/page'
import { fmtSetShort } from './session'

const TRACKING_LABEL: Record<Tracking, string> = {
  wr: msg('Weight × reps'),
  reps: msg('Reps (bodyweight)'),
  time: msg('Time'),
  dist: msg('Distance & time'),
  wdist: msg('Weight × distance'),
  assist: msg('Assisted (− weight)'),
}

// ------------------------------------------------------------------ custom exercise editor
export function CustomExerciseSheet(props: { open: boolean; onClose: () => void; editing?: Exercise; onSaved?: (e: Exercise) => void }) {
  return props.open ? <CustomExerciseForm {...props} /> : null
}

function CustomExerciseForm(props: { open: boolean; onClose: () => void; editing?: Exercise; onSaved?: (e: Exercise) => void }) {
  const ed = props.editing
  const [en, setEn] = useState(ed?.en ?? '')
  const [es, setEs] = useState(ed?.es ?? '')
  const [t, setT] = useState<Tracking>(ed?.t ?? 'wr')
  const [pm, setPm] = useState<string[]>(ed?.pm ?? [])
  const [eq, setEq] = useState<string[]>(ed?.eq ?? [])
  const [strava, setStrava] = useState<Exercise | null>(() => (ed ? (library.value.find((x) => x.sx && x.st === ed.st) ?? null) : null))
  const q = useSignal('')
  const lang = settings.value.lang
  const stravaList = useMemo(() => {
    const nq = norm(q.value)
    const all = library.value.filter((x) => x.sx)
    if (!nq) return all.slice(0, 0)
    return all.filter((x) => norm(x.en).includes(nq) || norm(x.es).includes(nq)).slice(0, 30)
  }, [q.value])
  const toggle = (list: string[], v: string, setter: (x: string[]) => void) => setter(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const save = async () => {
    const name = en.trim() || es.trim()
    if (!name) return toast(tr('Give the exercise a name'))
    const s = strava ?? library.value.find((x) => x.id === 'TOTAL_BODY_GENERIC')!
    const e: Exercise = {
      id: ed?.id ?? `c:${uid()}`,
      en: en.trim() || es.trim(),
      es: es.trim() || en.trim(),
      g: s?.g ?? 'Total Body',
      c: t === 'dist' ? 'cardio' : 'strength',
      eq: eq.length ? eq : ['bodyweight'],
      pm: pm.length ? pm : s?.pm ?? ['full body'],
      sm: [],
      t,
      st: s?.st ?? 'Total Body',
      sx: 0,
      custom: true,
    }
    await saveCustomExercise(e)
    toast(tr('Exercise saved'))
    props.onSaved?.(e)
    props.onClose()
  }
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={ed ? tr('Edit exercise') : tr('New exercise')}
      full
      footer={
        <button class="btn btn-primary wide" onClick={save}>
          {tr('Save exercise')}
        </button>
      }
    >
      <label class="field">
        <span>{tr('Name in English')}</span>
        <input value={en} onInput={(e) => setEn(e.currentTarget.value)} placeholder={tr('e.g. Cable Y Raise')} />
      </label>
      <label class="field">
        <span>{tr('Name in Spanish')}</span>
        <input value={es} onInput={(e) => setEs(e.currentTarget.value)} placeholder="p. ej. Elevación en Y en polea" />
      </label>
      <h3 class="section-label">{tr('How it\'s measured')}</h3>
      <div class="chips">
        {(Object.keys(TRACKING_LABEL) as Tracking[]).map((k) => (
          <Chip key={k} on={t === k} onClick={() => setT(k)}>
            {tr(TRACKING_LABEL[k])}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">{tr('Name to use in Strava')}</h3>
      <p class="muted small-text">{tr('Pick the closest exercise from Strava\'s list so the import recognises it.')}</p>
      {strava ? (
        <div class="card flat row-between">
          <span>
            <strong>{strava.st}</strong>
            <span class="muted block small-text">{strava.es}</span>
          </span>
          <button class="btn-text" onClick={() => setStrava(null)}>
            {tr('Change')}
          </button>
        </div>
      ) : (
        <>
          <div class="search">
            <input type="search" placeholder={tr('Search Strava exercises')} value={q.value} onInput={(e) => (q.value = e.currentTarget.value)} />
          </div>
          <div class="ex-list compact">
            {stravaList.map((x) => (
              <button key={x.id} class="ex-row" onClick={() => (setStrava(x), pm.length || setPm(x.pm), eq.length || setEq(x.eq))}>
                <Thumb ex={x} size={40} />
                <span class="ex-row-text grow">
                  <span class="ex-row-name">{x.st}</span>
                  <span class="ex-row-alt">{x.es}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <h3 class="section-label">{tr('Main muscles')}</h3>
      <div class="chips">
        {MUSCLES_ORDER.value.map((m) => (
          <Chip key={m} on={pm.includes(m)} onClick={() => toggle(pm, m, setPm)}>
            {label(MUSCLE_LABEL, m, lang)}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">{tr('Equipment')}</h3>
      <div class="chips">
        {EQUIPMENT_ORDER.map((k) => (
          <Chip key={k} on={eq.includes(k)} onClick={() => toggle(eq, k, setEq)}>
            {label(EQUIPMENT_LABEL, k, lang)}
          </Chip>
        ))}
      </div>
    </Sheet>
  )
}

// ------------------------------------------------------------------ library tab
/** The list as it was when an exercise was opened from it: coming back finds it the same. */
let kept: BrowserState | undefined
const part = signal<'exercises' | 'routines'>('exercises')

/** Everything there is to do: the exercises, and the routines, mine and the library's. */
export function LibraryScreen() {
  const [creating, setCreating] = useState(false)
  const state = useMemo(() => (kept = (cameBack && kept) || browserState()), [])
  const routines = part.value === 'routines'
  return (
    <div>
      <TopBar
        large
        title={tr('Exercises')}
        right={
          <button class="icon-btn" aria-label={routines ? tr('New routine') : tr('New exercise')} onClick={() => (routines ? go('routine', 'new') : setCreating(true))}>
            <Plus size={23} />
          </button>
        }
      />
      <div class="page">
        <Segmented
          wide
          label={tr('Exercises or routines')}
          value={part.value}
          options={[
            { value: 'exercises', label: tr('Exercises') },
            { value: 'routines', label: tr('Routines') },
          ]}
          onChange={(v) => {
            part.value = v
            pageTo(0)
          }}
        />
        {routines ? (
          <>
            <h2 class="lib-title">{tr('Mine')}</h2>
            <MyRoutineCards />
            <Library title={tr('Library')} />
          </>
        ) : (
          <ExerciseBrowser state={state} onPick={(ex) => go('exercise', ex.id)} />
        )}
      </div>
      <CustomExerciseSheet open={creating} onClose={() => setCreating(false)} onSaved={(e) => go('exercise', e.id)} />
    </div>
  )
}

// ------------------------------------------------------------------ detail
const OPEN_DB: [string, string] = ['Free Exercise DB', 'https://github.com/yuhonas/free-exercise-db']

/** The steps of an exercise, folded, and where they come from. */
function HowTo({ id }: { id?: string }) {
  const [all, setAll] = useState<Instructions>()
  const lang = settings.value.lang
  useEffect(() => {
    let alive = true
    loadInstructions(lang).then((x) => alive && setAll(x))
    return () => {
      alive = false
    }
  }, [lang])
  const steps = id && all?.steps[id]
  if (!steps) return null
  const from = all.from[id] ?? [OPEN_DB]
  return (
    <details class="card instructions">
      <summary>
        <BookOpen size={18} /> {tr('How to do it')}
      </summary>
      <ol>
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <p class="muted small-text">
        {from.length > 1 ? tr('Sources') : from.length ? tr('Source') : tr('We found no page that explains it: these steps go by its name.')}
        {from.map(([name, url], i) => (
          <Fragment key={url}>
            {i ? ', ' : ': '}
            <a href={url} target="_blank" rel="noopener">
              {name}
            </a>
          </Fragment>
        ))}
      </p>
    </details>
  )
}

type Metric = 'e1rm' | 'weight' | 'volume' | 'reps' | 'time' | 'dist'
const METRIC_LABEL: Record<Metric, string> = { e1rm: msg('Est. 1RM'), weight: msg('Heaviest'), volume: msg('Volume'), reps: msg('Reps'), time: msg('Time'), dist: msg('Distance') }
const metricsFor = (t: Tracking): Metric[] =>
  t === 'wr' ? ['e1rm', 'weight', 'volume'] : t === 'reps' || t === 'assist' ? ['reps'] : t === 'time' ? ['time'] : t === 'dist' ? ['dist', 'time'] : ['weight', 'dist']

export function ExerciseScreen({ id }: { id: string }) {
  const ex = getEx(id)
  const lang = settings.value.lang
  const u = settings.value.units
  const [editing, setEditing] = useState(false)
  const hist = useMemo(() => exerciseHistory(id, history.value), [id, history.value, pairs.value])
  // two dumbbells: history holds loads (both dumbbells); show weights the way the latest workout logs them
  const pair = pairFor(id)
  const div = useMemo(() => {
    // the most recent workout with this exercise, the one in progress included
    let latest: { start: number; e: Entry } | null = null
    for (const s of sessions.value) {
      if (s.copy || (latest && s.start <= latest.start)) continue
      const e = s.entries.find((x) => x.ex === id)
      if (e) latest = { start: s.start, e }
    }
    return loadFactor(latest?.e ?? { ex: id })
  }, [id, sessions.value, pair])
  const shown = (x: SetEntry) => asLoad(x, 1 / div)
  const records = useMemo(() => recordSets(sessions.value, exById.value), [sessions.value, exById.value])
  const metrics = metricsFor(ex.t)
  const [metric, setMetric] = useState<Metric>(metrics[0])
  if (ex.id === '?' || (!library.value.length && !ex.custom)) {
    return (
      <>
        <TopBar title={tr('Exercise')} back="exercises" />
        <Empty title={tr('Exercise not found')} />
      </>
    )
  }

  const best = hist.reduce(
    (b, h) => ({
      e1rm: Math.max(b.e1rm, h.best.e1rm),
      weight: Math.max(b.weight, h.best.weight),
      reps: Math.max(b.reps, h.best.reps),
      volume: Math.max(b.volume, h.best.volume),
      time: Math.max(b.time, h.best.time),
      dist: Math.max(b.dist, h.best.dist),
      assist: Math.min(b.assist, h.best.assist),
    }),
    { e1rm: 0, weight: 0, reps: 0, volume: 0, time: 0, dist: 0, assist: Infinity },
  )
  const wu = weightUnit(u)
  const fmtMetric = (m: Metric, v: number) =>
    m === 'e1rm' || m === 'weight'
      ? `${fmtWeight(v, u)} ${wu}`
      : m === 'volume'
        ? `${Math.round(kgTo(v, u)).toLocaleString('en-US')} ${wu}`
        : m === 'reps'
          ? `${v}`
          : m === 'time'
            ? fmtDuration(v)
            : `${metersTo(v, u, ex.t)} ${distUnit(u, ex.t)}`
  const points: Pt[] = hist
    .map((h) => {
      const v = metric === 'e1rm' ? h.best.e1rm / div : metric === 'weight' ? h.best.weight / div : metric === 'volume' ? h.volume : metric === 'reps' ? h.best.reps : metric === 'time' ? h.best.time : h.best.dist
      return { x: h.date, y: v }
    })
    .filter((p) => p.y > 0)
  const kinds = recordKinds(ex.t)
  const tile = (k: (typeof kinds)[number]) => {
    const v = k === 'assist' ? best.assist : k === 'e1rm' || k === 'weight' ? best[k] / div : best[k]
    if (!v || v === Infinity) return null
    const text =
      k === 'e1rm' || k === 'weight' || k === 'assist'
        ? fmtWeight(v, u)
        : k === 'volume'
          ? Math.round(kgTo(v, u)).toLocaleString('en-US')
          : k === 'time'
            ? fmtDuration(v)
            : k === 'dist'
              ? String(metersTo(v, u, ex.t))
              : String(v)
    const unit = k === 'e1rm' || k === 'weight' || k === 'assist' || k === 'volume' ? wu : k === 'dist' ? distUnit(u, ex.t) : k === 'reps' ? tr('reps') : undefined
    return <Stat key={k} label={tr(RECORD_LABEL[k])} value={text} unit={unit} />
  }

  return (
    <div>
      <TopBar back="exercises" title={exName(ex, lang)} sub={exAltName(ex, lang)} />
      <div class="page">
        {ex.img ? (
          <div class="photos">
            <PhotoPlayer ex={ex} big />
          </div>
        ) : (
          moveOf(ex) && (
            <div class="photos">
              <MovePlayer key={ex.id} ex={ex} big />
            </div>
          )
        )}
        <section class="card">
          <div class="row-gap wrap">
            <StravaBadge ex={ex} />
            <span class="badge">{groupLabel(ex.g, lang)}</span>
            <span class="badge">{label(CATEGORY_LABEL, ex.c, lang)}</span>
          </div>
          <p class="small-text">
            {ex.sx ? (
              <>{tr('Strava has this exercise: it is exported as')} <strong>{ex.st}</strong>.</>
            ) : (
              <>{tr('Not in Strava\'s list — exported as the closest Strava exercise,')} <strong>{ex.st}</strong>.</>
            )}
          </p>
          {muscleShare(ex).size > 0 && <MuscleMap work={muscleShare(ex)} lang={lang} list={false} roles />}
          <dl class="facts">
            <dt>{tr('Main muscles')}</dt>
            <dd>{ex.pm.map((m) => label(MUSCLE_LABEL, m, lang)).join(', ') || '–'}</dd>
            {ex.sm.length > 0 && (
              <>
                <dt>{tr('Also works')}</dt>
                <dd>{ex.sm.map((m) => label(MUSCLE_LABEL, m, lang)).join(', ')}</dd>
              </>
            )}
            <dt>{tr('Equipment')}</dt>
            <dd>{ex.eq.map((e) => label(EQUIPMENT_LABEL, e, lang)).join(', ') || tr('Any')}</dd>
            <dt>{tr('Logged as')}</dt>
            <dd>{tr(TRACKING_LABEL[ex.t])}</dd>
          </dl>
          <div class="row-gap wrap">
            {activeSession.value && (
              <button
                class="btn btn-primary btn-sm"
                onClick={() => {
                  addExercises(activeSession.value!.id, [ex.id])
                  toast(tr('Added to your workout'))
                  go('session', activeSession.value!.id)
                }}
              >
                <Plus size={16} /> {tr('Add to workout')}
              </button>
            )}
            {ex.custom && (
              <>
                <button class="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
                  <Pencil size={16} /> {tr('Edit')}
                </button>
                <button
                  class="btn btn-ghost btn-sm danger"
                  onClick={async () => {
                    if (!(await confirm(tr('Delete this custom exercise?'), { body: tr('Logged sets stay in your history.'), ok: tr('Delete'), danger: true }))) return
                    await deleteCustomExercise(ex.id)
                    back('exercises')
                  }}
                >
                  <Trash2 size={16} /> {tr('Delete')}
                </button>
              </>
            )}
          </div>
        </section>

        {hist.length > 0 ? (
          <>
            <div class={`stats n${kinds.map(tile).filter(Boolean).length}`}>{kinds.map(tile)}</div>
            <section class="card">
              <div class="row-between wrap">
                <h2>
                  {tr('{metric} per workout', { metric: tr(METRIC_LABEL[metric]) })}
                  {metric === 'e1rm' || metric === 'weight' || metric === 'volume' ? ` (${wu})` : metric === 'dist' ? ` (${distUnit(u, ex.t)})` : ''}
                </h2>
                {metrics.length > 1 && (
                  <Segmented small label={tr('Chart metric')} value={metric} options={metrics.map((m) => ({ value: m, label: tr(METRIC_LABEL[m]) }))} onChange={setMetric} />
                )}
              </div>
              {points.length > 0 ? (
                <LineChart points={points} label={tr(METRIC_LABEL[metric])} fmtY={(v) => fmtMetric(metric, v)} fmtTick={(v) => fmtMetric(metric, v).replace(/ (kg|lb|km|mi|m|yd)$/, '')} fmtX={fmtShortDate} record />
              ) : (
                <p class="muted">{tr('No data for this metric yet.')}</p>
              )}
            </section>
            <section class="card">
              <h2>{tr('History')}</h2>
              <ul class="plain-list">
                {hist.slice(0, 50).map((h) => (
                  <li key={h.sessionId}>
                    <button class="hist-row" onClick={() => go('summary', h.sessionId)}>
                      <span class="row-between">
                        <strong>{fmtDate(h.date)}</strong>
                        {ex.t === 'wr' && h.best.e1rm > 0 && (
                          <span class="muted small-text">
                            1RM ≈ {fmtWeight(h.best.e1rm / div, u)} {wu}
                          </span>
                        )}
                      </span>
                      <span class="sum-sets">
                        {h.sets.map((x) => (
                          <span key={x.id} class={`sum-set ${records.has(x.id) ? 'rec' : ''}`}>
                            {records.has(x.id) && <Trophy size={12} />} {fmtSetShort(shown(x), ex, u)}
                            {x.type === 'd' ? ` ${tr('drop')}` : x.type === 'f' ? ` ${tr('fail')}` : ''}
                          </span>
                        ))}
                      </span>
                      {h.notes.map((n, k) => (
                        <span class="note-line" key={k}>
                          <StickyNote size={13} aria-hidden="true" /> {n}
                        </span>
                      ))}
                      {h.sets
                        .filter((x) => x.note)
                        .map((x) => (
                          <span class="note-line" key={x.id}>
                            <StickyNote size={13} aria-hidden="true" /> {fmtSetShort(shown(x), ex, u)}: {x.note}
                          </span>
                        ))}
                    </button>
                  </li>
                ))}
              </ul>
              <p class="muted small-text">
                {plural(hist.length, 'workout')}
                {ex.t === 'wr' ? ` · ${tr('Est. 1RM uses the Epley formula on sets of 12 reps or fewer.')}` : ''}
                {pair &&
                  ` · ${
                    pair === 'dumbbell'
                      ? div === 2
                        ? tr('Weights per dumbbell, as you log them. Volume counts both.')
                        : tr('Weights for both dumbbells, as you log them.')
                      : div === 2
                        ? tr('Weights per kettlebell, as you log them. Volume counts both.')
                        : tr('Weights for both kettlebells, as you log them.')
                  }`}
              </p>
            </section>
          </>
        ) : (
          <div class="card empty-card">
            <p class="muted">{tr('No sets logged yet. Your records and progress chart appear after your first workout with this exercise.')}</p>
          </div>
        )}

        <HowTo id={ex.custom ? twinOf(ex)?.id : ex.id} />
      </div>
      <CustomExerciseSheet open={editing} onClose={() => setEditing(false)} editing={ex} />
    </div>
  )
}
