import { signal } from '@preact/signals'
import { Calculator, Plus, Ruler, Scale, Trash2, Trophy } from 'lucide-preact'
import { useMemo, useRef, useState } from 'preact/hooks'
import { MuscleMap } from '../components/body-map'
import { EquivalentNote } from '../components/equivalent'
import { TrainingCalendar } from '../components/calendar'
import { type Band, type Bar, ColumnChart, LineChart, RankBars } from '../components/charts'
import { fmtHeight, ProfileSheet, RangeBar } from '../components/health'
import { confirm, Empty, InfoHeading, Segmented, Sheet, Stat, toast, TopBar } from '../components/ui'
import { pickEquivalent } from '../lib/equivalents'
import { exById, exName, getEx, label, MUSCLE_LABEL } from '../lib/exercises'
import { ageBand, bmi, BMI_ZONES, bodyFatZones, isMuscle, navyBodyFat, WAIST_HEIGHT_ZONES, weightAtBmi, type Zone, zoneFrom, zoneOf } from '../lib/health'
import { msg, tr } from '../lib/i18n'
import { move } from '../lib/motion'
import { go } from '../lib/router'
import { bodySorted, deleteBody, history, saveBody, settings } from '../lib/state'
import { fmtSets, muscleWork } from '../lib/muscles'
import { asLoad, e1rm, isWorking, RECORD_LABEL, recordSets, sessionTotals, weeklyStats } from '../lib/stats'
import { loadFactor, pairs } from '../lib/pairs'
import type { BodyEntry } from '../lib/types'
import { cmTo, compact, fmtWeight, kgTo, lengthUnit, parseNum, toCm, toKg, weightUnit } from '../lib/units'
import { capitalize, DAY, dateFormat, fmtDate, fmtLength, fmtShortDate, localStamp, plural, startOfDay, startOfWeek, uid, WEEK_START } from '../lib/util'
import { ageOf, SIGN_LABEL } from '../lib/zodiac'
import { fmtSetShort } from './session'

type Range = '4w' | '12w' | '6m' | '1y' | 'all'
const RANGES: { value: Range; label: string; days: number }[] = [
  { value: '4w', label: msg('4W'), days: 28 },
  { value: '12w', label: msg('12W'), days: 84 },
  { value: '6m', label: msg('6M'), days: 182 },
  { value: '1y', label: msg('1Y'), days: 365 },
  { value: 'all', label: msg('All'), days: 0 },
]

/** Lead of the weight comparison for each range. */
const RANGE_LEAD: Record<Range, string> = {
  '4w': msg('In the last 4 weeks, you lifted the weight of'),
  '12w': msg('In the last 12 weeks, you lifted the weight of'),
  '6m': msg('In the last 6 months, you lifted the weight of'),
  '1y': msg('In the last year, you lifted the weight of'),
  all: msg('In total, you lifted the weight of'),
}

/** What the stats compare against: the same span just before the range. */
const PREVIOUS: Record<Exclude<Range, 'all'>, string> = {
  '4w': msg('previous 4w'),
  '12w': msg('previous 12w'),
  '6m': msg('previous 6m'),
  '1y': msg('previous 1y'),
}

const MEASURES: { key: string; label: string }[] = [
  { key: 'waist', label: msg('Waist') },
  { key: 'chest', label: msg('Chest') },
  { key: 'hips', label: msg('Hips') },
  { key: 'shoulders', label: msg('Shoulders') },
  { key: 'arm', label: msg('Arm') },
  { key: 'thigh', label: msg('Thigh') },
  { key: 'calf', label: msg('Calf') },
  { key: 'neck', label: msg('Neck') },
]
/** the two joke measurements depend on the body: his in cm; hers are a cup size (below) and the derriere in cm */
const HIS = [
  { key: 'phallus', label: msg('Phallus length') },
  { key: 'schlong', label: msg('Schlong width') },
]
const HERS = [{ key: 'derriere', label: msg('Derriere size') }]
export const measuresFor = (sex?: 'male' | 'female') => [...MEASURES, ...(sex === 'female' ? HERS : HIS)]
export const CUPS = ['AA', 'A', 'B', 'C', 'D', 'DD', 'E', 'F', 'G', 'H']

function Delta({ cur, prev, unit = '', goodUp = true, period }: { cur: number; prev: number; unit?: string; goodUp?: boolean; period: string }) {
  const d = cur - prev
  if (!prev && !cur) return null
  const sign = d > 0 ? '+' : d < 0 ? '−' : '±'
  const good = d === 0 ? null : d > 0 === goodUp
  return (
    <span class={good == null ? 'muted' : good ? 'delta-up' : 'delta-down'}>
      {sign}
      {compact(Math.abs(d))}
      {unit} {tr('vs {period}', { period })}
    </span>
  )
}

function BodySheet(props: { open: boolean; onClose: () => void; entry?: BodyEntry }) {
  // mount the form only while open so its fields start from the entry being edited
  return props.open ? <BodyForm {...props} /> : null
}

function BodyForm(props: { open: boolean; onClose: () => void; entry?: BodyEntry }) {
  const u = settings.value.units
  const female = settings.value.sex === 'female'
  const e = props.entry
  const [date, setDate] = useState(() => localStamp(e?.date ?? Date.now()).slice(0, 10))
  const [weight, setWeight] = useState(e?.weight != null ? fmtWeight(e.weight, u) : '')
  const [fat, setFat] = useState(e?.fat != null ? String(e.fat) : '')
  const [m, setM] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(e?.m ?? {}).map(([k, v]) => [k, String(cmTo(v, u))])))
  const [cup, setCup] = useState(e?.cup ?? '')
  const [note, setNote] = useState(e?.note ?? '')
  /** U.S. Navy method: needs height, sex, neck and waist (and hips for women) */
  const estimate = () => {
    const { height, sex } = settings.value
    if (!height || !sex) {
      toast(tr('First add your height and sex in Body → Healthy ranges'), 'error')
      return
    }
    const [neck, waist, hips] = ['neck', 'waist', 'hips'].map((k) => parseNum(m[k] ?? ''))
    if (neck == null || waist == null || (sex === 'female' && hips == null)) {
      toast(sex === 'female' ? tr('Fill in neck, waist and hips first') : tr('Fill in neck and waist first'), 'error')
      return
    }
    const v = navyBodyFat(sex, height, toCm(neck, u), toCm(waist, u), hips != null ? toCm(hips, u) : undefined)
    if (v == null) {
      toast(tr("Those measurements don't give an estimate. Check them."), 'error')
      return
    }
    setFat(String(v))
    toast(tr('About {fat}% body fat. Save to keep it.', { fat: v }))
  }
  const save = async () => {
    const [y, mo, da] = date.split('-').map(Number)
    const ts = new Date(y, (mo ?? 1) - 1, da ?? 1, 12).getTime()
    const w = parseNum(weight)
    const f = parseNum(fat)
    const meas: Record<string, number> = {}
    for (const [k, v] of Object.entries(m)) {
      const n = parseNum(v)
      if (n != null && n > 0) meas[k] = toCm(n, u)
    }
    await saveBody({
      id: e?.id ?? uid(),
      date: Number.isFinite(ts) ? ts : Date.now(),
      weight: w != null && w > 0 ? toKg(w, u) : undefined,
      fat: f != null && f > 0 ? f : undefined,
      m: meas,
      cup: female ? cup || undefined : e?.cup,
      note: note.trim() || undefined,
    })
    props.onClose()
  }
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={e ? tr('Edit entry') : tr('Log body stats')}
      full
      footer={
        <div class="row-gap">
          {e && (
            <button
              class="btn btn-ghost danger"
              aria-label={tr('Delete entry')}
              onClick={async () => {
                if (await confirm(tr('Delete this entry?'), { ok: tr('Delete'), danger: true })) {
                  await deleteBody(e.id)
                  props.onClose()
                }
              }}
            >
              <Trash2 size={18} />
            </button>
          )}
          <button class="btn btn-primary grow" onClick={save}>
            {tr('Save')}
          </button>
        </div>
      }
    >
      <label class="field">
        <span>{tr('Date')}</span>
        <input type="date" value={date} onInput={(ev) => setDate(ev.currentTarget.value)} />
      </label>
      <div class="grid-2">
        <label class="field">
          <span>{tr('Body weight ({unit})', { unit: weightUnit(u) })}</span>
          <input class="num-in" inputMode="decimal" value={weight} onInput={(ev) => setWeight(ev.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{tr('Body fat (%)')}</span>
          <input class="num-in" inputMode="decimal" value={fat} onInput={(ev) => setFat(ev.currentTarget.value)} />
        </label>
      </div>
      <h3 class="section-label">{tr('Measurements ({unit})', { unit: lengthUnit(u) })}</h3>
      <div class="grid-2">
        {measuresFor(settings.value.sex).map((x) => (
          <label class="field" key={x.key}>
            <span>{tr(x.label)}</span>
            <input class="num-in" inputMode="decimal" value={m[x.key] ?? ''} onInput={(ev) => setM({ ...m, [x.key]: ev.currentTarget.value })} />
          </label>
        ))}
        {female && (
          <label class="field">
            <span>{tr('Bust cup size')}</span>
            <select value={cup} onChange={(ev) => setCup(ev.currentTarget.value)}>
              <option value="">–</option>
              {CUPS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <button type="button" class="btn btn-ghost btn-sm estimate-btn" onClick={estimate}>
        <Calculator size={16} /> {tr('Estimate body fat from neck and waist')}
      </button>
      <label class="field">
        <span>{tr('Note')}</span>
        <input value={note} onInput={(ev) => setNote(ev.currentTarget.value)} />
      </label>
    </Sheet>
  )
}

/** Last entry (any date) that has the value. */
const latest = <T,>(list: BodyEntry[], get: (b: BodyEntry) => T | undefined) => {
  for (let i = list.length - 1; i >= 0; i--) {
    const v = get(list[i])
    if (v != null) return v
  }
  return undefined
}

const range = (zones: Zone[], z: Zone, unit: string) => {
  const from = zoneFrom(zones, z)
  if (!Number.isFinite(from)) return tr('under {value}', { value: `${z.to}${unit}` })
  if (!Number.isFinite(z.to)) return tr('{value} and up', { value: `${from}${unit}` })
  return `${from}–${z.to - 1}${unit}`
}

function HealthyRanges({ all, onProfile }: { all: BodyEntry[]; onProfile: () => void }) {
  const { units: u, height: h, sex, born, sign } = settings.value
  if (!h || !sex)
    return (
      <div class="callout">
        <p>{tr('Add your height and sex to see if your weight, body fat and waist are in a healthy range.')}</p>
        <button class="btn btn-primary btn-sm" onClick={onProfile}>
          <Ruler size={16} /> {tr('Add height')}
        </button>
      </div>
    )
  const w = latest(all, (b) => b.weight)
  const fat = latest(all, (b) => b.fat)
  const waist = latest(all, (b) => b.m.waist)
  const age = ageOf(born)
  const band = ageBand(age)
  const fatZones = bodyFatZones(sex, age)
  const here = fat == null ? '' : range(fatZones, zoneOf(fatZones, fat), '%')
  const muscleNotFat = w != null && fat != null && isMuscle(sex, w, h, fat, age)
  const who = sex === 'male' ? tr('man') : tr('woman')
  return (
    <>
      {w == null && fat == null && waist == null && <p class="muted">{tr('Log your weight, body fat or waist to see where you are.')}</p>}
      {w != null && (
        <RangeBar
          title={tr('BMI')}
          value={bmi(w, h)}
          fmt={(v) => v.toFixed(1)}
          zones={BMI_ZONES}
          domain={[14, 42]}
          detail={tr('Healthy weight for your height: {from}–{to} {unit}', { from: fmtWeight(weightAtBmi(18.5, h), u), to: fmtWeight(weightAtBmi(25, h), u), unit: weightUnit(u) })}
        />
      )}
      {fat != null && (
        <RangeBar
          title={tr('Body fat')}
          value={fat}
          fmt={(v) => `${v}%`}
          zones={fatZones}
          domain={sex === 'male' ? [0, 40] : [5, 50]}
          detail={
            band
              ? sex === 'male'
                ? tr('{range} for men aged {from} to {to}', { range: here, from: band.from, to: band.to })
                : tr('{range} for women aged {from} to {to}', { range: here, from: band.from, to: band.to })
              : sex === 'male'
                ? tr('{range} for men (ACE chart)', { range: here })
                : tr('{range} for women (ACE chart)', { range: here })
          }
        />
      )}
      {waist != null && (
        <RangeBar
          title={tr('Waist-to-height')}
          value={waist / h}
          fmt={(v) => v.toFixed(2)}
          zones={WAIST_HEIGHT_ZONES}
          domain={[0.3, 0.8]}
          tickFmt={(v) => v.toFixed(1)}
          detail={tr('Healthy: waist under {waist} {unit}, half your height', { waist: cmTo(h / 2, u), unit: lengthUnit(u) })}
        />
      )}
      {muscleNotFat && <p class="muted small-text">{tr('BMI can\'t tell muscle from fat. Your body fat says the extra weight is muscle.')}</p>}
      <p class="muted small-text profile-line">
        {[capitalize(age ? tr('{age}-year-old {who}', { age, who }) : who), fmtHeight(h, u), sign && tr('Sun in {sign}', { sign: tr(SIGN_LABEL[sign]) })].filter(Boolean).join(', ')}.{' '}
        <button class="link-like" onClick={onProfile}>
          {tr('Change')}
        </button>
      </p>
    </>
  )
}

/** The Body half: weight, body fat, measurements and the healthy ranges they fall in. */
function BodyPart({ from }: { from: number }) {
  const st = settings.value
  const u = st.units
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState<BodyEntry | undefined>()
  const [profile, setProfile] = useState(false)
  const all = bodySorted.value
  const inRange = all.filter((b) => b.date >= from)
  const weights = inRange.filter((b) => b.weight != null)
  const latestW = [...all].reverse().find((b) => b.weight != null)
  const firstW = weights[0]
  const fats = inRange.filter((b) => b.fat != null)
  const latestF = [...all].reverse().find((b) => b.fat != null)
  const waists = inRange.filter((b) => b.m.waist != null)
  const latestM: Record<string, { v: number; first?: number }> = {}
  for (const b of all)
    for (const [k, v] of Object.entries(b.m)) {
      const cur = latestM[k]
      latestM[k] = { v, first: b.date >= from ? (cur?.first ?? v) : undefined }
    }
  const h = st.height
  const sex = st.sex
  const cups = sex === 'female' ? all.filter((b) => b.cup) : []
  const lastCup = cups[cups.length - 1]?.cup
  const firstCup = cups.find((b) => b.date >= from)?.cup
  const cupStep = lastCup && firstCup ? CUPS.indexOf(lastCup) - CUPS.indexOf(firstCup) : 0
  const weightBands: Band[] | undefined = h
    ? BMI_ZONES.map((z) => ({ from: kgTo(weightAtBmi(zoneFrom(BMI_ZONES, z), h), u), to: kgTo(weightAtBmi(z.to, h), u), tone: z.tone, label: tr(z.label) }))
    : undefined
  const fatZones = sex ? bodyFatZones(sex, ageOf(st.born)) : undefined
  const fatBands: Band[] | undefined = fatZones?.map((z) => ({ from: zoneFrom(fatZones, z), to: z.to, tone: z.tone, label: tr(z.label) }))
  const waistBands: Band[] | undefined = h
    ? WAIST_HEIGHT_ZONES.map((z) => ({ from: cmTo(zoneFrom(WAIST_HEIGHT_ZONES, z) * h, u), to: cmTo(z.to * h, u), tone: z.tone, label: tr(z.label) }))
    : undefined
  return (
    <>
      {all.length > 0 ? (
        <div class="stats">
          {latestW?.weight != null && (
            <Stat
              label={tr('Body weight')}
              value={fmtWeight(latestW.weight, u)}
              unit={weightUnit(u)}
              delta={
                firstW?.weight != null && firstW !== latestW ? (
                  <Delta cur={kgTo(latestW.weight, u)} prev={kgTo(firstW.weight, u)} unit={` ${weightUnit(u)}`} goodUp={false} period={tr('start of range')} />
                ) : undefined
              }
            />
          )}
          {latestF?.fat != null && (
            <Stat
              label={tr('Body fat')}
              value={latestF.fat}
              unit="%"
              delta={fats.length > 1 && fats[0] !== latestF ? <Delta cur={latestF.fat} prev={fats[0].fat!} unit="%" goodUp={false} period={tr('start of range')} /> : undefined}
            />
          )}
        </div>
      ) : (
        <Empty title={tr('Your body lives here')} icon={<Scale size={36} />}>
          {tr('Log your body weight, body fat and measurements to see them change next to your strength.')}
        </Empty>
      )}
      <button class="btn btn-primary wide" onClick={() => (setEdit(undefined), setOpen(true))}>
        <Plus size={18} /> {tr('Log weight and measurements')}
      </button>
      <section class="card">
        <h2>{tr('Healthy ranges')}</h2>
        <HealthyRanges all={all} onProfile={() => setProfile(true)} />
      </section>
      {weights.length > 1 && (
        <section class="card">
          <h2>{tr('Body weight ({unit})', { unit: weightUnit(u) })}</h2>
          <LineChart
            points={weights.map((b) => ({ x: b.date, y: kgTo(b.weight!, u) }))}
            label={tr('Body weight')}
            fmtY={(v) => String(Math.round(v * 10) / 10)}
            fmtX={fmtShortDate}
            height={170}
            bands={weightBands}
          />
        </section>
      )}
      {fats.length > 1 && (
        <section class="card">
          <h2>{tr('Body fat (%)')}</h2>
          <LineChart points={fats.map((b) => ({ x: b.date, y: b.fat! }))} label={tr('Body fat')} fmtY={(v) => `${Math.round(v * 10) / 10}%`} fmtX={fmtShortDate} height={150} bands={fatBands} />
        </section>
      )}
      {waists.length > 1 && (
        <section class="card">
          <h2>{tr('Waist ({unit})', { unit: lengthUnit(u) })}</h2>
          <LineChart points={waists.map((b) => ({ x: b.date, y: cmTo(b.m.waist!, u) }))} label={tr('Waist')} fmtY={(v) => String(Math.round(v * 10) / 10)} fmtX={fmtShortDate} height={150} bands={waistBands} />
        </section>
      )}
      {(Object.keys(latestM).length > 0 || lastCup) && (
        <section class="card">
          <h2>{tr('Measurements')}</h2>
          <table class="measures">
            <thead>
              <tr>
                <th>{tr('Measurement')}</th>
                <th class="num">{tr('Latest ({unit})', { unit: lengthUnit(u) })}</th>
                <th class="num">{tr('Change')}</th>
              </tr>
            </thead>
            <tbody>
              {measuresFor(sex)
                .filter((x) => latestM[x.key])
                .map((x) => {
                  const r = latestM[x.key]
                  const d = r.first != null ? cmTo(r.v, u) - cmTo(r.first, u) : 0
                  return (
                    <tr key={x.key}>
                      <td>{tr(x.label)}</td>
                      <td class="num">{cmTo(r.v, u)}</td>
                      <td class="num muted">{r.first != null && d !== 0 ? `${d > 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)}` : '–'}</td>
                    </tr>
                  )
                })}
              {lastCup && (
                <tr>
                  <td>{tr('Bust cup size')}</td>
                  <td class="num">{lastCup}</td>
                  <td class="num muted">{cupStep ? `${cupStep > 0 ? '+' : '−'}${plural(Math.abs(cupStep), 'cup')}` : '–'}</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}
      {all.length > 0 && (
        <details class="card table-twin">
          <summary>{tr('All entries ({n})', { n: all.length })}</summary>
          <ul class="plain-list">
            {[...all].reverse().map((b) => (
              <li key={b.id}>
                <button class="hist-row" onClick={() => (setEdit(b), setOpen(true))}>
                  <span class="row-between">
                    <strong>{fmtDate(b.date)}</strong>
                    <span class="muted small-text">
                      {b.weight != null ? `${fmtWeight(b.weight, u)} ${weightUnit(u)}` : ''}
                      {b.fat != null ? ` · ${b.fat}%` : ''}
                      {Object.keys(b.m).length + (b.cup ? 1 : 0) ? ` · ${plural(Object.keys(b.m).length + (b.cup ? 1 : 0), 'measurement')}` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <BodySheet open={open} onClose={() => setOpen(false)} entry={edit} />
      <ProfileSheet open={profile} onClose={() => setProfile(false)} />
    </>
  )
}

export type ProgressPart = 'training' | 'body'
/** Which half of Progress is open; it stays until the app is closed. */
export const progressPart = signal<ProgressPart>('training')

export function ProgressScreen() {
  const [range, setRange] = useState<Range>('12w')
  const part = progressPart.value
  const box = useRef<HTMLDivElement>(null)
  const show = (to: ProgressPart) => {
    if (to === part) return
    progressPart.value = to
    // the other half comes in from its side of the control
    requestAnimationFrame(() => move(box.current, [{ opacity: 0, transform: `translateX(${to === 'body' ? 26 : -26}px)` }, { opacity: 1, transform: 'none' }], 260))
  }
  return (
    <div>
      <TopBar large title={tr('Progress')} />
      <div class="page">
        <Segmented
          wide
          label={tr('What to show')}
          value={part}
          options={[
            { value: 'training', label: tr('Training') },
            { value: 'body', label: tr('Body') },
          ]}
          onChange={show}
        />
        <div class="filter-row">
          <Segmented small label={tr('Time range')} value={range} options={RANGES.map((r) => ({ value: r.value, label: tr(r.label) }))} onChange={setRange} />
        </div>
        <div class="progress-part" ref={box}>
          {part === 'body' ? <BodyPart from={rangeStart(range)} /> : <TrainingPart range={range} />}
        </div>
      </div>
    </div>
  )
}

/** First day of a range; "All" starts with the first workout. */
function rangeStart(range: Range): number {
  const days = RANGES.find((r) => r.value === range)!.days
  if (days) return startOfDay(Date.now() - (days - 1) * DAY)
  const hist = history.value
  return startOfWeek(hist.length ? hist[hist.length - 1].start : Date.now() - 84 * DAY, WEEK_START)
}

/** The Training half: weeks, volume, sets per muscle, calendar and records. */
function TrainingPart({ range }: { range: Range }) {
  const st = settings.value
  const u = st.units
  const lang = st.lang
  const now = Date.now()
  const hist = history.value
  const days = RANGES.find((r) => r.value === range)!.days
  const from = rangeStart(range)
  const span = now - from
  const inRange = hist.filter((s) => s.start >= from)
  const prevRange = days ? hist.filter((s) => s.start >= from - span && s.start < from) : []
  const sum = (list: typeof hist) =>
    list.reduce(
      (a, s) => {
        const t = sessionTotals(s)
        return { n: a.n + 1, sets: a.sets + t.sets, vol: a.vol + t.volume, dur: a.dur + t.duration }
      },
      { n: 0, sets: 0, vol: 0, dur: 0 },
    )
  const cur = sum(inRange)
  const rangeEquiv = useMemo(() => pickEquivalent(cur.vol, `range:${range}`), [cur.vol, range])
  const equivLead = tr(RANGE_LEAD[range])
  const prev = sum(prevRange)
  const period = range === 'all' ? '' : tr(PREVIOUS[range])

  const weeks = weeklyStats(hist, WEEK_START, from, now)
  const monthly = weeks.length > 26
  const bars: { workouts: Bar[]; volume: Bar[] } = useMemo(() => {
    if (!monthly)
      return {
        workouts: weeks.map((w) => ({ key: w.week, value: w.workouts, label: tr('Week of {date}', { date: fmtShortDate(w.week) }) })),
        volume: weeks.map((w) => ({ key: w.week, value: kgTo(w.volume, u), label: tr('Week of {date}', { date: fmtShortDate(w.week) }) })),
      }
    const m = new Map<number, { w: number; v: number }>()
    for (const w of weeks) {
      const d = new Date(w.week)
      const k = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
      const cur = m.get(k) ?? { w: 0, v: 0 }
      m.set(k, { w: cur.w + w.workouts, v: cur.v + w.volume })
    }
    const fmt = dateFormat({ month: 'short', year: '2-digit' })
    const list = [...m].sort((a, b) => a[0] - b[0])
    return {
      workouts: list.map(([k, v]) => ({ key: k, value: v.w, label: fmt.format(k) })),
      volume: list.map(([k, v]) => ({ key: k, value: kgTo(v.v, u), label: fmt.format(k) })),
    }
  }, [weeks.map((w) => `${w.week}:${w.workouts}:${w.volume}`).join(), u, lang])

  const work = useMemo(() => muscleWork(hist, exById.value, from), [hist, from, exById.value])
  const muscles = useMemo(
    () =>
      [...work]
        .filter(([, v]) => v > 0)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => ({ key: k, label: label(MUSCLE_LABEL, k, lang), value: v })),
    [work, lang],
  )

  const records = useMemo(() => recordSets(hist, exById.value), [hist, exById.value])
  const recentRecords = inRange
    .flatMap((s) => s.entries.flatMap((e) => e.sets.filter((x) => records.has(x.id)).map((x) => ({ s, e, x, k: records.get(x.id)! }))))
    .slice(0, 12)

  const top = useMemo(() => {
    // e1RM of the load (both dumbbells), shown the way the latest workout logs the weight (k)
    const m = new Map<string, { sets: number; first?: number; last?: number; k: number }>()
    for (const s of [...inRange].reverse())
      for (const e of s.entries) {
        const w = e.sets.filter(isWorking)
        if (!w.length) continue
        const cur = m.get(e.ex) ?? { sets: 0, k: 1 }
        cur.sets += w.length
        cur.k = loadFactor(e)
        const best = Math.max(...w.map((x) => e1rm(asLoad(x, cur.k).w, x.r)))
        if (best > 0) {
          cur.first ??= best
          cur.last = best
        }
        m.set(e.ex, cur)
      }
    return [...m].sort((a, b) => b[1].sets - a[1].sets).slice(0, 8)
  }, [inRange, pairs.value])

  const wu = weightUnit(u)
  const lastWorkouts = { n: bars.workouts[bars.workouts.length - 1]?.value ?? 0, best: Math.max(0, ...bars.workouts.map((b) => b.value)) }
  const lastVolume = { value: `${compact(bars.volume[bars.volume.length - 1]?.value ?? 0)} ${wu}` }
  const tick = (b: Bar) => (monthly ? dateFormat({ month: 'short' }).format(b.key) : fmtShortDate(b.key))
  if (!hist.length)
    return (
      <Empty title={tr('Your progress lives here')} icon={<Trophy size={36} />}>
        {tr('Finish a workout to see weekly totals, records, muscles trained and your training calendar.')}
      </Empty>
    )
  return (
    <>
      <div class="stats">
        <Stat label={tr('Workouts')} value={cur.n} delta={days ? <Delta cur={cur.n} prev={prev.n} period={period} /> : undefined} />
        <Stat label={tr('Sets')} value={compact(cur.sets)} delta={days ? <Delta cur={cur.sets} prev={prev.sets} period={period} /> : undefined} />
        <Stat label={tr('Volume')} value={compact(kgTo(cur.vol, u))} unit={wu} delta={days ? <Delta cur={kgTo(cur.vol, u)} prev={kgTo(prev.vol, u)} period={period} /> : undefined} />
        <Stat label={tr('Time training')} value={fmtLength(cur.dur)} />
      </div>
      {rangeEquiv && <EquivalentNote e={rangeEquiv} lead={equivLead} />}
      <section class="card">
        <h2>{monthly ? tr('Workouts per month') : tr('Workouts per week')}</h2>
        <p class="muted small-text">{monthly ? tr('This month: {n} · best {best}', lastWorkouts) : tr('This week: {n} · best {best}', lastWorkouts)}</p>
        <ColumnChart bars={bars.workouts} label={tr('Workouts')} period={monthly ? tr('Month') : undefined} fmt={(v) => String(Math.round(v))} tickLabel={tick} />
      </section>
      <section class="card">
        <h2>{monthly ? tr('Volume per month ({unit})', { unit: wu }) : tr('Volume per week ({unit})', { unit: wu })}</h2>
        <p class="muted small-text">
          {tr('Weight × reps of every set, warm-ups included.')} {monthly ? tr('This month: {value}', lastVolume) : tr('This week: {value}', lastVolume)}
        </p>
        <ColumnChart bars={bars.volume} label={tr('Volume ({unit})', { unit: wu })} period={monthly ? tr('Month') : undefined} fmt={(v) => compact(v)} tickLabel={tick} record />
      </section>
      <section class="card">
        <InfoHeading title={tr('Sets per muscle')}>{tr('Bigger = more sets. Main muscles count 1 set, secondary muscles ½.')}</InfoHeading>
        {muscles.length ? (
          <>
            <MuscleMap work={work} lang={lang} list={false} />
            <RankBars rows={muscles} label={tr('Sets per muscle')} fmt={fmtSets} />
          </>
        ) : (
          <p class="muted">{tr('No sets in this range.')}</p>
        )}
      </section>
      <section class="card cal">
        <h2>{tr('Training calendar')}</h2>
        <TrainingCalendar sessions={hist} weekStart={WEEK_START} units={u} />
      </section>
      <section class="card">
        <h2>
          <Trophy size={18} /> {tr('Records in this range')}
        </h2>
        {recentRecords.length ? (
          <ul class="plain-list">
            {recentRecords.map(({ s, e, x, k }) => (
              <li key={x.id}>
                <button class="hist-row" onClick={() => go('exercise', e.ex)}>
                  <span class="row-between">
                    <strong>{exName(getEx(e.ex), lang)}</strong>
                    <span class="muted small-text">{fmtShortDate(s.start)}</span>
                  </span>
                  <span class="muted small-text">
                    {fmtSetShort(x, getEx(e.ex), u)} · {k.map((kk) => tr(RECORD_LABEL[kk])).join(', ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p class="muted">{tr('No new records in this range yet.')}</p>
        )}
      </section>
      <section class="card">
        <h2>{tr('Most trained')}</h2>
        <table class="measures">
          <thead>
            <tr>
              <th>{tr('Exercise')}</th>
              <th class="num">{tr('Sets')}</th>
              <th class="num">{tr('Est. 1RM')}</th>
            </tr>
          </thead>
          <tbody>
            {top.map(([id, v]) => (
              <tr key={id} onClick={() => go('exercise', id)} class="clickable">
                <td>{exName(getEx(id), lang)}</td>
                <td class="num">{v.sets}</td>
                <td class="num">
                  {v.last ? `${fmtWeight(v.last / v.k, u)}` : '–'}
                  {v.first && v.last && v.last !== v.first ? (
                    <span class={v.last > v.first ? 'delta-up' : 'delta-down'}>
                      {' '}
                      {v.last > v.first ? '+' : '−'}
                      {fmtWeight(Math.abs(v.last - v.first) / v.k, u)}
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
