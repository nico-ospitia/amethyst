import { Plus, Scale, Trash2, Trophy } from 'lucide-preact'
import { useMemo, useState } from 'preact/hooks'
import { type Bar, CalendarHeat, ColumnChart, LineChart, RankBars } from '../components/charts'
import { confirm, Empty, Segmented, Sheet, Stat, TopBar } from '../components/ui'
import { exById, exName, getEx, label, MUSCLE_LABEL } from '../lib/exercises'
import { go } from '../lib/router'
import { bodySorted, deleteBody, history, saveBody, settings } from '../lib/state'
import { e1rm, isWorking, muscleSets, RECORD_LABEL, recordSets, sessionTotals, weeklyStats } from '../lib/stats'
import type { BodyEntry } from '../lib/types'
import { cmTo, compact, fmtWeight, kgTo, lengthUnit, parseNum, toCm, toKg, weightUnit } from '../lib/units'
import { addDays, DAY, fmtDate, fmtLength, fmtShortDate, startOfDay, startOfWeek, uid } from '../lib/util'
import { fmtSetShort } from './session'

type Range = '4w' | '12w' | '6m' | '1y' | 'all'
const RANGES: { value: Range; label: string; days: number }[] = [
  { value: '4w', label: '4W', days: 28 },
  { value: '12w', label: '12W', days: 84 },
  { value: '6m', label: '6M', days: 182 },
  { value: '1y', label: '1Y', days: 365 },
  { value: 'all', label: 'All', days: 0 },
]

export const MEASURES: { key: string; label: string }[] = [
  { key: 'waist', label: 'Waist' },
  { key: 'chest', label: 'Chest' },
  { key: 'hips', label: 'Hips' },
  { key: 'shoulders', label: 'Shoulders' },
  { key: 'arm', label: 'Arm' },
  { key: 'thigh', label: 'Thigh' },
  { key: 'calf', label: 'Calf' },
  { key: 'neck', label: 'Neck' },
]

function Delta({ cur, prev, unit = '', goodUp = true, period }: { cur: number; prev: number; unit?: string; goodUp?: boolean; period: string }) {
  const d = cur - prev
  if (!prev && !cur) return null
  const sign = d > 0 ? '+' : d < 0 ? '−' : '±'
  const good = d === 0 ? null : d > 0 === goodUp
  return (
    <span class={good == null ? 'muted' : good ? 'delta-up' : 'delta-down'}>
      {sign}
      {compact(Math.abs(d))}
      {unit} vs {period}
    </span>
  )
}

function BodySheet(props: { open: boolean; onClose: () => void; entry?: BodyEntry }) {
  // mount the form only while open so its fields start from the entry being edited
  return props.open ? <BodyForm {...props} /> : null
}

function BodyForm(props: { open: boolean; onClose: () => void; entry?: BodyEntry }) {
  const u = settings.value.units
  const e = props.entry
  const [date, setDate] = useState(() => {
    const d = new Date(e?.date ?? Date.now())
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
    return d.toISOString().slice(0, 10)
  })
  const [weight, setWeight] = useState(e?.weight != null ? fmtWeight(e.weight, u) : '')
  const [fat, setFat] = useState(e?.fat != null ? String(e.fat) : '')
  const [m, setM] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(e?.m ?? {}).map(([k, v]) => [k, String(cmTo(v, u))])))
  const [note, setNote] = useState(e?.note ?? '')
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
    await saveBody({ id: e?.id ?? uid(), date: Number.isFinite(ts) ? ts : Date.now(), weight: w != null && w > 0 ? toKg(w, u) : undefined, fat: f != null && f > 0 ? f : undefined, m: meas, note: note.trim() || undefined })
    props.onClose()
  }
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={e ? 'Edit entry' : 'Log body stats'}
      full
      footer={
        <div class="row-gap">
          {e && (
            <button
              class="btn btn-ghost danger"
              aria-label="Delete entry"
              onClick={async () => {
                if (await confirm('Delete this entry?', { ok: 'Delete', danger: true })) {
                  await deleteBody(e.id)
                  props.onClose()
                }
              }}
            >
              <Trash2 size={18} />
            </button>
          )}
          <button class="btn btn-primary grow" onClick={save}>
            Save
          </button>
        </div>
      }
    >
      <label class="field">
        <span>Date</span>
        <input type="date" value={date} onInput={(ev) => setDate(ev.currentTarget.value)} />
      </label>
      <div class="grid-2">
        <label class="field">
          <span>Body weight ({weightUnit(u)})</span>
          <input class="num-in" inputMode="decimal" value={weight} onInput={(ev) => setWeight(ev.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Body fat (%)</span>
          <input class="num-in" inputMode="decimal" value={fat} onInput={(ev) => setFat(ev.currentTarget.value)} />
        </label>
      </div>
      <h3 class="section-label">Measurements ({lengthUnit(u)})</h3>
      <div class="grid-2">
        {MEASURES.map((x) => (
          <label class="field" key={x.key}>
            <span>{x.label}</span>
            <input class="num-in" inputMode="decimal" value={m[x.key] ?? ''} onInput={(ev) => setM({ ...m, [x.key]: ev.currentTarget.value })} />
          </label>
        ))}
      </div>
      <label class="field">
        <span>Note</span>
        <input value={note} onInput={(ev) => setNote(ev.currentTarget.value)} />
      </label>
    </Sheet>
  )
}

function BodySection({ from }: { from: number }) {
  const u = settings.value.units
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState<BodyEntry | undefined>()
  const all = bodySorted.value
  const inRange = all.filter((b) => b.date >= from)
  const weights = inRange.filter((b) => b.weight != null)
  const latestW = [...all].reverse().find((b) => b.weight != null)
  const firstW = weights[0]
  const fats = inRange.filter((b) => b.fat != null)
  const latestM: Record<string, { v: number; first?: number }> = {}
  for (const b of all)
    for (const [k, v] of Object.entries(b.m)) {
      const cur = latestM[k]
      latestM[k] = { v, first: b.date >= from ? (cur?.first ?? v) : undefined }
    }
  return (
    <section class="card">
      <div class="row-between">
        <h2>
          <Scale size={18} /> Body
        </h2>
        <button class="btn btn-primary btn-sm" onClick={() => (setEdit(undefined), setOpen(true))}>
          <Plus size={16} /> Log
        </button>
      </div>
      {!all.length ? (
        <p class="muted">Log your body weight and measurements to see them change next to your strength.</p>
      ) : (
        <>
          <div class="stats">
            {latestW?.weight != null && (
              <Stat
                label="Body weight"
                value={fmtWeight(latestW.weight, u)}
                unit={weightUnit(u)}
                delta={
                  firstW?.weight != null && firstW !== latestW ? (
                    <Delta cur={kgTo(latestW.weight, u)} prev={kgTo(firstW.weight, u)} unit={` ${weightUnit(u)}`} goodUp={false} period="start of range" />
                  ) : undefined
                }
              />
            )}
            {fats.length > 0 && <Stat label="Body fat" value={fats[fats.length - 1].fat!} unit="%" />}
          </div>
          {weights.length > 1 && (
            <>
              <h3 class="section-label">Body weight ({weightUnit(u)})</h3>
              <LineChart points={weights.map((b) => ({ x: b.date, y: kgTo(b.weight!, u) }))} label="Body weight" fmtY={(v) => String(Math.round(v * 10) / 10)} fmtX={fmtShortDate} height={150} />
            </>
          )}
          {fats.length > 1 && (
            <>
              <h3 class="section-label">Body fat (%)</h3>
              <LineChart points={fats.map((b) => ({ x: b.date, y: b.fat! }))} label="Body fat" fmtY={(v) => `${Math.round(v * 10) / 10}%`} fmtX={fmtShortDate} height={130} />
            </>
          )}
          {Object.keys(latestM).length > 0 && (
            <table class="measures">
              <thead>
                <tr>
                  <th>Measurement</th>
                  <th class="num">Latest ({lengthUnit(u)})</th>
                  <th class="num">Change</th>
                </tr>
              </thead>
              <tbody>
                {MEASURES.filter((x) => latestM[x.key]).map((x) => {
                  const r = latestM[x.key]
                  const d = r.first != null ? cmTo(r.v, u) - cmTo(r.first, u) : 0
                  return (
                    <tr key={x.key}>
                      <td>{x.label}</td>
                      <td class="num">{cmTo(r.v, u)}</td>
                      <td class="num muted">{r.first != null && d !== 0 ? `${d > 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)}` : '–'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
          <details class="table-twin">
            <summary>All entries ({all.length})</summary>
            <ul class="plain-list">
              {[...all].reverse().map((b) => (
                <li key={b.id}>
                  <button class="hist-row" onClick={() => (setEdit(b), setOpen(true))}>
                    <span class="row-between">
                      <strong>{fmtDate(b.date)}</strong>
                      <span class="muted small-text">
                        {b.weight != null ? `${fmtWeight(b.weight, u)} ${weightUnit(u)}` : ''}
                        {b.fat != null ? ` · ${b.fat}%` : ''}
                        {Object.keys(b.m).length ? ` · ${Object.keys(b.m).length} measurements` : ''}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      <BodySheet open={open} onClose={() => setOpen(false)} entry={edit} />
    </section>
  )
}

export function ProgressScreen() {
  const st = settings.value
  const u = st.units
  const lang = st.lang
  const [range, setRange] = useState<Range>('12w')
  const now = Date.now()
  const hist = history.value
  const days = RANGES.find((r) => r.value === range)!.days
  const earliest = hist.length ? hist[hist.length - 1].start : now - 84 * DAY
  const from = days ? startOfDay(now - (days - 1) * DAY) : startOfWeek(earliest, st.weekStart)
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
  const prev = sum(prevRange)
  const period = days ? `previous ${RANGES.find((r) => r.value === range)!.label.toLowerCase()}` : ''

  const weeks = weeklyStats(hist, st.weekStart, from, now)
  const monthly = weeks.length > 26
  const bars: { workouts: Bar[]; volume: Bar[] } = useMemo(() => {
    if (!monthly)
      return {
        workouts: weeks.map((w) => ({ key: w.week, value: w.workouts, label: `Week of ${fmtShortDate(w.week)}` })),
        volume: weeks.map((w) => ({ key: w.week, value: kgTo(w.volume, u), label: `Week of ${fmtShortDate(w.week)}` })),
      }
    const m = new Map<number, { w: number; v: number }>()
    for (const w of weeks) {
      const d = new Date(w.week)
      const k = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
      const cur = m.get(k) ?? { w: 0, v: 0 }
      m.set(k, { w: cur.w + w.workouts, v: cur.v + w.volume })
    }
    const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: '2-digit' })
    const list = [...m].sort((a, b) => a[0] - b[0])
    return {
      workouts: list.map(([k, v]) => ({ key: k, value: v.w, label: fmt.format(k) })),
      volume: list.map(([k, v]) => ({ key: k, value: kgTo(v.v, u), label: fmt.format(k) })),
    }
  }, [weeks.map((w) => `${w.week}:${w.workouts}:${w.volume}`).join(), u])

  const muscles = useMemo(() => {
    const m = muscleSets(hist, exById.value, from)
    return [...m]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => ({ key: k, label: label(MUSCLE_LABEL, k, lang), value: Math.round(v * 10) / 10 }))
  }, [hist, from, lang])

  // calendar: sets per day, quantised to 4 steps
  const daySets = useMemo(() => {
    const m = new Map<number, number>()
    for (const s of inRange) {
      const d = startOfDay(s.start)
      m.set(d, (m.get(d) ?? 0) + sessionTotals(s).sets)
    }
    return m
  }, [inRange])
  const maxDay = Math.max(1, ...daySets.values())
  const heatWeeks: number[] = []
  const heatFrom = Math.max(from, startOfWeek(now - 52 * 7 * DAY, st.weekStart))
  for (let w = startOfWeek(heatFrom, st.weekStart); w <= now; w = addDays(w, 7)) heatWeeks.push(w)

  const records = useMemo(() => recordSets(hist, exById.value), [hist])
  const recentRecords = inRange
    .flatMap((s) => s.entries.flatMap((e) => e.sets.filter((x) => records.has(x.id)).map((x) => ({ s, e, x, k: records.get(x.id)! }))))
    .slice(0, 12)

  const top = useMemo(() => {
    const m = new Map<string, { sets: number; first?: number; last?: number }>()
    for (const s of [...inRange].reverse())
      for (const e of s.entries) {
        const w = e.sets.filter(isWorking)
        if (!w.length) continue
        const cur = m.get(e.ex) ?? { sets: 0 }
        cur.sets += w.length
        const best = Math.max(...w.map((x) => e1rm(x.w, x.r)))
        if (best > 0) {
          cur.first ??= best
          cur.last = best
        }
        m.set(e.ex, cur)
      }
    return [...m].sort((a, b) => b[1].sets - a[1].sets).slice(0, 8)
  }, [inRange])

  const wu = weightUnit(u)
  return (
    <div>
      <TopBar title="Progress" />
      <div class="page">
        <div class="filter-row">
          <Segmented label="Time range" value={range} options={RANGES.map((r) => ({ value: r.value, label: r.label }))} onChange={setRange} />
        </div>
        {!hist.length ? (
          <Empty title="Your progress lives here" icon={<Trophy size={36} />}>
            Finish a workout to see weekly totals, records, muscles trained and your training calendar.
          </Empty>
        ) : (
          <>
            <div class="stats">
              <Stat label="Workouts" value={cur.n} delta={days ? <Delta cur={cur.n} prev={prev.n} period={period} /> : undefined} />
              <Stat label="Sets" value={compact(cur.sets)} delta={days ? <Delta cur={cur.sets} prev={prev.sets} period={period} /> : undefined} />
              <Stat label="Volume" value={compact(kgTo(cur.vol, u))} unit={wu} delta={days ? <Delta cur={kgTo(cur.vol, u)} prev={kgTo(prev.vol, u)} period={period} /> : undefined} />
              <Stat label="Time training" value={fmtLength(cur.dur)} />
            </div>
            <section class="card">
              <h2>Workouts per {monthly ? 'month' : 'week'}</h2>
              <p class="muted small-text">
                {monthly ? 'This month' : 'This week'}: {bars.workouts[bars.workouts.length - 1]?.value ?? 0} · best {Math.max(0, ...bars.workouts.map((b) => b.value))}
              </p>
              <ColumnChart bars={bars.workouts} label="Workouts" fmt={(v) => String(Math.round(v))} tickLabel={(b) => (monthly ? new Intl.DateTimeFormat('en-US', { month: 'short' }).format(b.key) : fmtShortDate(b.key))} />
            </section>
            <section class="card">
              <h2>
                Volume per {monthly ? 'month' : 'week'} ({wu})
              </h2>
              <p class="muted small-text">
                Weight × reps of all working sets. {monthly ? 'This month' : 'This week'}: {compact(bars.volume[bars.volume.length - 1]?.value ?? 0)} {wu}
              </p>
              <ColumnChart bars={bars.volume} label={`Volume (${wu})`} fmt={(v) => compact(v)} tickLabel={(b) => (monthly ? new Intl.DateTimeFormat('en-US', { month: 'short' }).format(b.key) : fmtShortDate(b.key))} />
            </section>
            <section class="card">
              <h2>Sets per muscle</h2>
              <p class="muted small-text">Main muscle counts 1 set, secondary muscles ½.</p>
              {muscles.length ? <RankBars rows={muscles} label="Sets per muscle" fmt={(v) => String(v)} /> : <p class="muted">No sets in this range.</p>}
            </section>
            <section class="card">
              <h2>Training calendar</h2>
              <CalendarHeat
                weeks={heatWeeks}
                weekStart={st.weekStart}
                fmtDay={fmtDate}
                level={(d) => {
                  const v = daySets.get(d) ?? 0
                  return v ? Math.min(4, Math.max(1, Math.ceil((v / maxDay) * 4))) : 0
                }}
                describe={(d) => {
                  const v = daySets.get(d) ?? 0
                  return v ? `${v} sets` : 'Rest day'
                }}
              >
                <div class="heat-legend muted small-text" aria-hidden="true">
                  Rest <span class="heat-cell-key h0" /> <span class="heat-cell-key h1" /> <span class="heat-cell-key h2" /> <span class="heat-cell-key h3" />{' '}
                  <span class="heat-cell-key h4" /> More sets
                </div>
              </CalendarHeat>
            </section>
            <section class="card">
              <h2>
                <Trophy size={18} /> Records in this range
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
                          {fmtSetShort(x, getEx(e.ex), u)} · {k.map((kk) => RECORD_LABEL[kk]).join(', ')}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p class="muted">No new records in this range yet.</p>
              )}
            </section>
            <section class="card">
              <h2>Most trained</h2>
              <table class="measures">
                <thead>
                  <tr>
                    <th>Exercise</th>
                    <th class="num">Sets</th>
                    <th class="num">Est. 1RM</th>
                  </tr>
                </thead>
                <tbody>
                  {top.map(([id, v]) => (
                    <tr key={id} onClick={() => go('exercise', id)} class="clickable">
                      <td>{exName(getEx(id), lang)}</td>
                      <td class="num">{v.sets}</td>
                      <td class="num">
                        {v.last ? `${fmtWeight(v.last, u)}` : '–'}
                        {v.first && v.last && v.last !== v.first ? (
                          <span class={v.last > v.first ? 'delta-up' : 'delta-down'}>
                            {' '}
                            {v.last > v.first ? '+' : '−'}
                            {fmtWeight(Math.abs(v.last - v.first), u)}
                          </span>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </>
        )}
        <BodySection from={from} />
      </div>
    </div>
  )
}
