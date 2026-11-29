import { useSignal } from '@preact/signals'
import { BookOpen, Pencil, Plus, StickyNote, Trash2, Trophy } from 'lucide-preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { LineChart, type Pt } from '../components/charts'
import { ExerciseBrowser, LangToggle, StravaBadge, Thumb } from '../components/exercise-ui'
import { Chip, confirm, Empty, Segmented, Sheet, Stat, toast, TopBar } from '../components/ui'
import {
  CATEGORY_LABEL,
  EQUIPMENT_LABEL,
  EQUIPMENT_ORDER,
  exAltName,
  exName,
  getEx,
  groupLabel,
  imgUrl,
  label,
  library,
  loadInstructions,
  MUSCLE_LABEL,
  MUSCLES_ORDER,
  norm,
} from '../lib/exercises'
import { back, go } from '../lib/router'
import { activeSession, deleteCustomExercise, history, saveCustomExercise, sessions, settings } from '../lib/state'
import { exerciseHistory, recordKinds, RECORD_LABEL, recordSets } from '../lib/stats'
import type { Exercise, Tracking } from '../lib/types'
import { distUnit, fmtDuration, fmtWeight, kgTo, metersTo, weightUnit } from '../lib/units'
import { fmtDate, fmtShortDate, plural, uid } from '../lib/util'
import { addExercises } from '../lib/workout'
import { exById } from '../lib/exercises'
import { fmtSetShort } from './session'

const TRACKING_LABEL: Record<Tracking, string> = {
  wr: 'Weight × reps',
  reps: 'Reps (bodyweight)',
  time: 'Time',
  dist: 'Distance & time',
  wdist: 'Weight × distance',
  assist: 'Assisted (− weight)',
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
    if (!name) return toast('Give the exercise a name')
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
      img: s?.img,
      custom: true,
    }
    await saveCustomExercise(e)
    toast('Exercise saved')
    props.onSaved?.(e)
    props.onClose()
  }
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={ed ? 'Edit exercise' : 'New exercise'}
      full
      footer={
        <button class="btn btn-primary wide" onClick={save}>
          Save exercise
        </button>
      }
    >
      <label class="field">
        <span>Name in English</span>
        <input value={en} onInput={(e) => setEn(e.currentTarget.value)} placeholder="e.g. Cable Y Raise" />
      </label>
      <label class="field">
        <span>Name in Spanish</span>
        <input value={es} onInput={(e) => setEs(e.currentTarget.value)} placeholder="p. ej. Elevación en Y en polea" />
      </label>
      <h3 class="section-label">How it's measured</h3>
      <div class="chips">
        {(Object.keys(TRACKING_LABEL) as Tracking[]).map((k) => (
          <Chip key={k} on={t === k} onClick={() => setT(k)}>
            {TRACKING_LABEL[k]}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">Name to use in Strava</h3>
      <p class="muted small-text">Pick the closest exercise from Strava's list so the import recognises it.</p>
      {strava ? (
        <div class="card flat row-between">
          <span>
            <strong>{strava.st}</strong>
            <span class="muted block small-text">{strava.es}</span>
          </span>
          <button class="btn-text" onClick={() => setStrava(null)}>
            Change
          </button>
        </div>
      ) : (
        <>
          <div class="search">
            <input type="search" placeholder="Search Strava exercises" value={q.value} onInput={(e) => (q.value = e.currentTarget.value)} />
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
      <h3 class="section-label">Main muscles</h3>
      <div class="chips">
        {MUSCLES_ORDER.value.map((m) => (
          <Chip key={m} on={pm.includes(m)} onClick={() => toggle(pm, m, setPm)}>
            {label(MUSCLE_LABEL, m, lang)}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">Equipment</h3>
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
export function LibraryScreen() {
  const [creating, setCreating] = useState(false)
  return (
    <div>
      <TopBar
        title="Exercises"
        right={
          <button class="btn btn-ghost btn-sm" onClick={() => setCreating(true)}>
            <Plus size={16} /> Custom
          </button>
        }
      />
      <div class="page">
        <ExerciseBrowser onPick={(ex) => go('exercise', ex.id)} />
      </div>
      <CustomExerciseSheet open={creating} onClose={() => setCreating(false)} onSaved={(e) => go('exercise', e.id)} />
    </div>
  )
}

// ------------------------------------------------------------------ detail
type Metric = 'e1rm' | 'weight' | 'volume' | 'reps' | 'time' | 'dist'
const METRIC_LABEL: Record<Metric, string> = { e1rm: 'Est. 1RM', weight: 'Heaviest', volume: 'Volume', reps: 'Reps', time: 'Time', dist: 'Distance' }
const metricsFor = (t: Tracking): Metric[] =>
  t === 'wr' ? ['e1rm', 'weight', 'volume'] : t === 'reps' || t === 'assist' ? ['reps'] : t === 'time' ? ['time'] : t === 'dist' ? ['dist', 'time'] : ['weight', 'dist']

export function ExerciseScreen({ id }: { id: string }) {
  const ex = getEx(id)
  const lang = settings.value.lang
  const u = settings.value.units
  const [editing, setEditing] = useState(false)
  const [steps, setSteps] = useState<string[] | null>(null)
  const [photo, setPhoto] = useState(0)
  const hist = useMemo(() => exerciseHistory(id, history.value), [id, history.value])
  const records = useMemo(() => recordSets(sessions.value, exById.value), [sessions.value, exById.value])
  const metrics = metricsFor(ex.t)
  const [metric, setMetric] = useState<Metric>(metrics[0])
  useEffect(() => {
    let alive = true
    loadInstructions().then((m) => alive && setSteps(m[id] ?? null))
    return () => {
      alive = false
    }
  }, [id])
  if (ex.id === '?' || (!library.value.length && !ex.custom)) {
    return (
      <>
        <TopBar title="Exercise" back="exercises" />
        <Empty title="Exercise not found" />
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
      const v = metric === 'e1rm' ? h.best.e1rm : metric === 'weight' ? h.best.weight : metric === 'volume' ? h.volume : metric === 'reps' ? h.best.reps : metric === 'time' ? h.best.time : h.best.dist
      return { x: h.date, y: v }
    })
    .filter((p) => p.y > 0)
  const imgs = ex.img ? [imgUrl(ex, '0')!, imgUrl(ex, '1')!] : []
  const kinds = recordKinds(ex.t)
  const tile = (k: (typeof kinds)[number]) => {
    const v = k === 'assist' ? best.assist : best[k]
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
    const unit = k === 'e1rm' || k === 'weight' || k === 'assist' || k === 'volume' ? wu : k === 'dist' ? distUnit(u, ex.t) : k === 'reps' ? 'reps' : undefined
    return <Stat key={k} label={RECORD_LABEL[k]} value={text} unit={unit} />
  }

  return (
    <div>
      <TopBar back="exercises" title={exName(ex, lang)} sub={exAltName(ex, lang)} right={<LangToggle />} />
      <div class="page">
        {imgs.length > 0 && (
          <div class="photos">
            <div class="photo-scroll" onScroll={(e) => setPhoto(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
              {imgs.map((src, i) => (
                <img key={src} src={src} alt={`${ex.en}, ${i ? 'end' : 'start'} position`} loading="lazy" decoding="async" />
              ))}
            </div>
            <div class="dots" aria-hidden="true">
              {imgs.map((_, i) => (
                <span key={i} class={photo === i ? 'on' : ''} />
              ))}
            </div>
          </div>
        )}
        <section class="card">
          <div class="row-gap wrap">
            <StravaBadge ex={ex} />
            <span class="badge">{groupLabel(ex.g, lang)}</span>
            <span class="badge">{label(CATEGORY_LABEL, ex.c, lang)}</span>
          </div>
          <p class="small-text">
            {ex.sx ? (
              <>Strava has this exercise: it is exported as <strong>{ex.st}</strong>.</>
            ) : (
              <>Not in Strava's list — exported as the closest Strava exercise, <strong>{ex.st}</strong>.</>
            )}
          </p>
          <dl class="facts">
            <dt>Main muscles</dt>
            <dd>{ex.pm.map((m) => label(MUSCLE_LABEL, m, lang)).join(', ') || '–'}</dd>
            {ex.sm.length > 0 && (
              <>
                <dt>Also works</dt>
                <dd>{ex.sm.map((m) => label(MUSCLE_LABEL, m, lang)).join(', ')}</dd>
              </>
            )}
            <dt>Equipment</dt>
            <dd>{ex.eq.map((e) => label(EQUIPMENT_LABEL, e, lang)).join(', ') || (lang === 'es' ? 'Cualquiera' : 'Any')}</dd>
            <dt>Logged as</dt>
            <dd>{TRACKING_LABEL[ex.t]}</dd>
          </dl>
          <div class="row-gap wrap">
            {activeSession.value && (
              <button
                class="btn btn-primary btn-sm"
                onClick={() => {
                  addExercises(activeSession.value!.id, [ex.id])
                  toast('Added to your workout')
                  go('session', activeSession.value!.id)
                }}
              >
                <Plus size={16} /> Add to workout
              </button>
            )}
            {ex.custom && (
              <>
                <button class="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
                  <Pencil size={16} /> Edit
                </button>
                <button
                  class="btn btn-ghost btn-sm danger"
                  onClick={async () => {
                    if (!(await confirm('Delete this custom exercise?', { body: 'Logged sets stay in your history.', ok: 'Delete', danger: true }))) return
                    await deleteCustomExercise(ex.id)
                    back('exercises')
                  }}
                >
                  <Trash2 size={16} /> Delete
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
                  {METRIC_LABEL[metric]} per workout
                  {metric === 'e1rm' || metric === 'weight' || metric === 'volume' ? ` (${wu})` : metric === 'dist' ? ` (${distUnit(u, ex.t)})` : ''}
                </h2>
                {metrics.length > 1 && (
                  <Segmented small label="Chart metric" value={metric} options={metrics.map((m) => ({ value: m, label: METRIC_LABEL[m] }))} onChange={setMetric} />
                )}
              </div>
              {points.length > 0 ? (
                <LineChart points={points} label={METRIC_LABEL[metric]} fmtY={(v) => fmtMetric(metric, v)} fmtTick={(v) => fmtMetric(metric, v).replace(/ (kg|lb|km|mi|m|yd)$/, '')} fmtX={fmtShortDate} />
              ) : (
                <p class="muted">No data for this metric yet.</p>
              )}
            </section>
            <section class="card">
              <h2>History</h2>
              <ul class="plain-list">
                {hist.slice(0, 50).map((h) => (
                  <li key={h.sessionId}>
                    <button class="hist-row" onClick={() => go('summary', h.sessionId)}>
                      <span class="row-between">
                        <strong>{fmtDate(h.date)}</strong>
                        {ex.t === 'wr' && h.best.e1rm > 0 && (
                          <span class="muted small-text">
                            1RM ≈ {fmtWeight(h.best.e1rm, u)} {wu}
                          </span>
                        )}
                      </span>
                      <span class="sum-sets">
                        {h.sets.map((x) => (
                          <span key={x.id} class={`sum-set ${records.has(x.id) ? 'rec' : ''}`}>
                            {records.has(x.id) && <Trophy size={12} />} {fmtSetShort(x, ex, u)}
                            {x.type === 'd' ? ' drop' : x.type === 'f' ? ' fail' : ''}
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
                            <StickyNote size={13} aria-hidden="true" /> {fmtSetShort(x, ex, u)}: {x.note}
                          </span>
                        ))}
                    </button>
                  </li>
                ))}
              </ul>
              <p class="muted small-text">
                {plural(hist.length, 'workout')}
                {ex.t === 'wr' ? ' · Est. 1RM uses the Epley formula on sets of 12 reps or fewer.' : ''}
              </p>
            </section>
          </>
        ) : (
          <div class="card empty-card">
            <p class="muted">No sets logged yet. Your records and progress chart appear after your first workout with this exercise.</p>
          </div>
        )}

        {steps && steps.length > 0 && (
          <details class="card instructions">
            <summary>
              <BookOpen size={18} /> How to do it
            </summary>
            <ol>
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </details>
        )}
      </div>
      <CustomExerciseSheet open={editing} onClose={() => setEditing(false)} editing={ex} />
    </div>
  )
}
