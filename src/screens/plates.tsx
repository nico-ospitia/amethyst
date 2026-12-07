import { signal } from '@preact/signals'
import { Disc3, Minus, Plus, RotateCcw, Undo2 } from 'lucide-preact'
import { useMemo, useState } from 'preact/hooks'
import { Chip, Segmented, TopBar } from '../components/ui'
import { exName, getEx } from '../lib/exercises'
import {
  BAR_OPTIONS,
  DEFAULT_SETUP,
  fmtPlate,
  groupPlates,
  loadedTotal,
  PLATE_OPTIONS,
  type PlateSetup,
  type PlateUnit,
  plateStep,
  solvePlates,
} from '../lib/plates'
import { tr } from '../lib/i18n'
import { activeSession, history, sessions, settings, updateSettings } from '../lib/state'
import { lastPerformance } from '../lib/stats'
import { parseNum } from '../lib/units'

const KG_PER_LB = 0.45359237
const BARBELL_EQ = ['barbell', 'smith machine', 'ez bar', 'trap bar', 'landmine']

/** Weight (kg) to load when the calculator is opened from a workout. */
export const plateTarget = signal<number | null>(null)
let lastTarget: Record<PlateUnit, string> = { kg: '60', lb: '135' }

const fromKg = (kg: number, unit: PlateUnit) => (unit === 'lb' ? Math.round((kg / KG_PER_LB) * 10) / 10 : Math.round(kg * 100) / 100)

/** What the converter showed last, kept while the app is open. */
let lastConv: Record<PlateUnit, string> = { kg: '20', lb: '44.09' }

/** Pounds ↔ kilograms: type in either box and the other follows. */
function Converter({ unit, onLoad }: { unit: PlateUnit; onLoad: (v: number) => void }) {
  const [vals, setVals] = useState(lastConv)
  const type = (from: PlateUnit, t: string) => {
    const n = parseNum(t)
    const v = n == null ? '' : String(Math.round((from === 'kg' ? n / KG_PER_LB : n * KG_PER_LB) * 100) / 100)
    const next = from === 'kg' ? { kg: t, lb: v } : { kg: v, lb: t }
    lastConv = next
    setVals(next)
  }
  // the weight in the unit of the gym's plates, to load on the bar
  const load = parseNum(vals[unit])
  const field = (u: PlateUnit) => (
    <label class="conv-field">
      <input
        class="conv-in"
        inputMode="decimal"
        aria-label={u === 'kg' ? tr('Kilograms') : tr('Pounds')}
        value={vals[u]}
        onInput={(e) => type(u, e.currentTarget.value)}
        onFocus={(e) => e.currentTarget.select()}
      />
      <span class="target-unit">{u}</span>
    </label>
  )
  return (
    <section class="card conv-card">
      <div class="row-between">
        <h2>{tr('Convert lb ↔ kg')}</h2>
        <span class="muted small-text">{tr('Type in either one')}</span>
      </div>
      <div class="conv-row">
        {field('kg')}
        <span class="conv-eq" aria-hidden="true">
          =
        </span>
        {field('lb')}
      </div>
      <p class="muted small-text">1 kg = 2.2046 lb · 1 lb = 0.4536 kg</p>
      {load != null && load > 0 && (
        <button class="btn btn-ghost btn-sm conv-load" onClick={() => onLoad(load)}>
          <Disc3 size={16} /> {tr('Load {weight} on the bar', { weight: `${fmtPlate(load)} ${unit}` })}
        </button>
      )}
    </section>
  )
}

/** Barbell weights from the workout in progress and recent workouts, newest first. */
function recentBarbellWeights(): { kg: number; label: string }[] {
  const out: { kg: number; label: string }[] = []
  const seen = new Set<number>()
  const add = (kg: number | undefined, exId: string) => {
    if (!kg || kg <= 0) return
    const k = Math.round(kg * 100) / 100
    if (seen.has(k)) return
    seen.add(k)
    out.push({ kg: k, label: exName(getEx(exId), settings.value.lang) })
  }
  const isBar = (exId: string) => getEx(exId).eq.some((e) => BARBELL_EQ.includes(e))
  const act = activeSession.value
  if (act)
    for (const e of act.entries) {
      if (!isBar(e.ex)) continue
      const last = lastPerformance(e.ex, sessions.value, act.id)
      e.sets.forEach((s, i) => !s.done && add(s.w ?? last?.sets[i]?.w, e.ex))
    }
  for (const s of history.value.slice(0, 8))
    for (const e of s.entries) if (isBar(e.ex)) for (const set of e.sets) if (set.type !== 'w') add(set.w, e.ex)
  return out.slice(0, 8)
}

const plateClass = (p: number, unit: PlateUnit) => {
  const big = unit === 'kg' ? [20, 15, 10, 5, 2.5] : [45, 35, 25, 10, 5]
  const i = big.findIndex((b) => p >= b)
  return `plate p${i === -1 ? 5 : i}`
}
const plateHeight = (p: number, unit: PlateUnit) => {
  const ref = unit === 'kg' ? 25 : 55
  return Math.round(44 + 106 * Math.sqrt(Math.min(p, ref) / ref))
}
const plateWidth = (p: number, unit: PlateUnit) => {
  const ref = unit === 'kg' ? 25 : 55
  return Math.round(9 + 15 * Math.sqrt(Math.min(p, ref) / ref))
}

/** One sleeve of the bar, from the collar stop outward, with the plates for one side. */
function Sleeve({ side, unit, collar }: { side: number[]; unit: PlateUnit; collar: number }) {
  const W = 340
  const H = 170
  const mid = H / 2
  const start = 54
  const room = W - start - 18 - (collar ? 14 : 0)
  const widths = side.map((p) => plateWidth(p, unit))
  const total = widths.reduce((a, w) => a + w + 2, 0)
  const k = total > room ? room / total : 1
  let x = start
  return (
    <svg viewBox={`0 0 ${W} ${H}`} class="sleeve" role="img" aria-label={side.length ? tr('Each side: {plates}', { plates: `${side.map(fmtPlate).join(', ')} ${unit}` }) : tr('Empty bar')}>
      <rect class="bar-shaft" x="0" y={mid - 5} width={start - 8} height="10" rx="3" />
      <rect class="bar-stop" x={start - 10} y={mid - 20} width="10" height="40" rx="3" />
      <rect class="bar-sleeve" x={start} y={mid - 8} width={W - start - 4} height="16" rx="4" />
      {side.map((p, i) => {
        const w = Math.max(5, widths[i] * k)
        const h = plateHeight(p, unit)
        const px = x
        x += w + 2 * k
        const labelInside = w >= 15
        return (
          <g key={i}>
            <rect class={plateClass(p, unit)} x={px} y={mid - h / 2} width={w} height={h} rx="3" />
            {labelInside ? (
              <text class="plate-label" x={px + w / 2} y={mid} transform={`rotate(-90 ${px + w / 2} ${mid})`} text-anchor="middle" dominant-baseline="central">
                {fmtPlate(p)}
              </text>
            ) : (
              <text class="plate-label-out" x={px + w / 2} y={mid - h / 2 - 5} text-anchor="middle">
                {fmtPlate(p)}
              </text>
            )}
          </g>
        )
      })}
      {collar > 0 && <rect class="collar" x={x + 1} y={mid - 14} width="10" height="28" rx="2" />}
    </svg>
  )
}

function SideList({ side, unit }: { side: number[]; unit: PlateUnit }) {
  if (!side.length) return <p class="muted">{tr('Just the bar — no plates.')}</p>
  const groups = groupPlates(side)
  const chip = (g: { size: number; count: number }, i: number) => (
    <span key={i} class="side-plate">
      {g.count > 1 ? `${g.count} × ` : ''}
      {fmtPlate(g.size)}
    </span>
  )
  return (
    <p class="side-list">
      <span class="muted">{tr('Each side:')}</span>
      {groups.slice(0, -1).map(chip)}
      {/* keep the unit on the same line as the last plate */}
      <span class="nowrap">
        {chip(groups[groups.length - 1], groups.length - 1)} <span class="muted">{unit}</span>
      </span>
    </p>
  )
}

function SetupCard({ unit, setup, save }: { unit: PlateUnit; setup: PlateSetup; save: (s: Partial<PlateSetup>) => void }) {
  const [custom, setCustom] = useState('')
  const [open, setOpen] = useState(false)
  const collarOptions = unit === 'kg' ? [0, 2.5] : [0, 5]
  return (
    <details class="card setup" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span class="grow">
          <strong>{tr('Bar & plates')}</strong>
          <span class="muted small-text block">
            {tr('{bar} bar', { bar: `${fmtPlate(setup.bar)} ${unit}` })} · {tr('{n} plate sizes', { n: setup.plates.length })}
            {setup.collar ? ` · ${tr('collars {weight} each', { weight: `${fmtPlate(setup.collar)} ${unit}` })}` : ''}
          </span>
        </span>
        <span class="btn-text">{open ? tr('Done') : tr('Edit')}</span>
      </summary>
      <div class="setting">
        <span>{tr('Plates in')}</span>
        <Segmented
          small
          label={tr('Plate units')}
          value={unit}
          options={[
            { value: 'kg' as PlateUnit, label: 'kg' },
            { value: 'lb' as PlateUnit, label: 'lb' },
          ]}
          onChange={(v) => updateSettings({ plateUnit: v })}
        />
      </div>
      <h3 class="section-label">{tr('Bar')}</h3>
      <div class="chips">
        {BAR_OPTIONS[unit].map((b) => (
          <Chip key={b} on={setup.bar === b} onClick={() => save({ bar: b })}>
            {fmtPlate(b)} {unit}
          </Chip>
        ))}
        <form
          class="custom-bar"
          onSubmit={(e) => {
            e.preventDefault()
            const n = parseNum(custom)
            if (n != null && n >= 0) save({ bar: n })
            setCustom('')
          }}
        >
          <input class="num-in" inputMode="decimal" placeholder={tr('Other')} aria-label={tr('Other bar weight in {unit}', { unit })} value={custom} onInput={(e) => setCustom(e.currentTarget.value)} />
        </form>
      </div>
      <h3 class="section-label">{tr('Plates your gym has')}</h3>
      <div class="chips">
        {PLATE_OPTIONS[unit].map((p) => {
          const on = setup.plates.includes(p)
          return (
            <Chip key={p} on={on} onClick={() => save({ plates: on ? setup.plates.filter((x) => x !== p) : [...setup.plates, p].sort((a, b) => b - a) })}>
              {fmtPlate(p)}
            </Chip>
          )
        })}
      </div>
      <h3 class="section-label">{tr('Collars')}</h3>
      <div class="chips">
        {collarOptions.map((c) => (
          <Chip key={c} on={setup.collar === c} onClick={() => save({ collar: c })}>
            {c ? tr('{weight} each', { weight: `${fmtPlate(c)} ${unit}` }) : tr('None / spring clips')}
          </Chip>
        ))}
      </div>
    </details>
  )
}

export function PlatesScreen() {
  const st = settings.value
  const unit: PlateUnit = st.plateUnit ?? (st.units === 'imperial' ? 'lb' : 'kg')
  const setup: PlateSetup = { ...DEFAULT_SETUP[unit], ...(st.plates?.[unit] ?? {}) }
  const save = (patch: Partial<PlateSetup>) => updateSettings({ plates: { ...(st.plates ?? {}), [unit]: { ...setup, ...patch } } })
  const [mode, setMode] = useState<'target' | 'count'>('target')
  const [text, setTextRaw] = useState(() => {
    if (plateTarget.value != null) {
      const v = fromKg(plateTarget.value, unit)
      plateTarget.value = null
      return String(v)
    }
    return lastTarget[unit]
  })
  const setText = (t: string) => {
    lastTarget = { ...lastTarget, [unit]: t }
    setTextRaw(t)
  }
  const [counted, setCounted] = useState<number[]>([])
  const target = parseNum(text) ?? 0
  const res = useMemo(() => solvePlates(target, setup), [target, setup.bar, setup.collar, setup.plates.join()])
  const step = plateStep(setup)
  const recent = useMemo(recentBarbellWeights, [history.value, activeSession.value])
  const bump = (d: number) => setText(fmtPlate(Math.max(0, Math.round((target + d) / step) * step)))
  const countedSorted = [...counted].sort((a, b) => b - a)

  return (
    <div>
      <TopBar large title={tr('Plates')} sub={setup.collar ? tr('{bar} bar + collars', { bar: `${fmtPlate(setup.bar)} ${unit}` }) : tr('{bar} bar', { bar: `${fmtPlate(setup.bar)} ${unit}` })} />
      <div class="page">
        <Segmented
          label={tr('Calculator mode')}
          value={mode}
          options={[
            { value: 'target', label: tr('Load a weight') },
            { value: 'count', label: tr('Count a loaded bar') },
          ]}
          onChange={setMode}
        />
        {mode === 'target' ? (
          <>
            <section class="card plates-card">
              <div class="target-row">
                <button class="icon-btn big-step" aria-label={tr('Minus {weight}', { weight: `${fmtPlate(step)} ${unit}` })} onClick={() => bump(-step)}>
                  <Minus size={22} />
                </button>
                <label class="target-field">
                  <input class="target-in" inputMode="decimal" aria-label={tr('Target weight in {unit}', { unit })} value={text} onInput={(e) => setText(e.currentTarget.value)} onFocus={(e) => e.currentTarget.select()} />
                  <span class="target-unit">{unit}</span>
                </label>
                <button class="icon-btn big-step" aria-label={tr('Plus {weight}', { weight: `${fmtPlate(step)} ${unit}` })} onClick={() => bump(step)}>
                  <Plus size={22} />
                </button>
              </div>
              <Sleeve side={res.side} unit={unit} collar={setup.collar} />
              {res.tooLight ? (
                <p class="plate-msg">
                  {setup.collar
                    ? tr('The empty bar with collars already weighs {weight}.', { weight: `${fmtPlate(setup.bar + 2 * setup.collar)} ${unit}` })
                    : tr('The empty bar already weighs {weight}.', { weight: `${fmtPlate(setup.bar)} ${unit}` })}
                </p>
              ) : (
                <>
                  <SideList side={res.side} unit={unit} />
                  {!res.exact && (
                    <div class="plate-msg">
                      <p>{tr("You can't make exactly {weight} with these plates. Closest:", { weight: `${fmtPlate(target)} ${unit}` })}</p>
                      <div class="row-gap">
                        {res.below != null && (
                          <button class="btn btn-sm btn-pick" onClick={() => setText(fmtPlate(res.below!))}>
                            {fmtPlate(res.below)} {unit}
                          </button>
                        )}
                        {res.above != null && (
                          <button class="btn btn-sm btn-pick" onClick={() => setText(fmtPlate(res.above!))}>
                            {fmtPlate(res.above)} {unit}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <p class="muted small-text">
                    {tr('{bar} bar', { bar: fmtPlate(setup.bar) })}
                    {setup.collar ? ` + 2 × ${tr('{weight} collars', { weight: fmtPlate(setup.collar) })}` : ''} + 2 × {fmtPlate(res.side.reduce((a, p) => a + p, 0))} ={' '}
                    <strong>
                      {fmtPlate(res.total)} {unit}
                    </strong>
                  </p>
                </>
              )}
            </section>
            {recent.length > 0 && (
              <section>
                <h3 class="section-label">{tr('From your workouts')}</h3>
                <div class="chips">
                  {recent.map((r) => (
                    <Chip key={r.kg} onClick={() => setText(String(fromKg(r.kg, unit)))}>
                      {fmtPlate(fromKg(r.kg, unit))} {unit} <span class="chip-n">{r.label}</span>
                    </Chip>
                  ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <section class="card plates-card">
            <div class="count-total">
              <span class="muted small-text">{tr('Total on the bar')}</span>
              <strong>
                {fmtPlate(loadedTotal(counted, setup))} <span class="target-unit">{unit}</span>
              </strong>
            </div>
            <Sleeve side={countedSorted} unit={unit} collar={setup.collar} />
            <SideList side={countedSorted} unit={unit} />
            <p class="muted small-text">{tr('Tap the plates on ONE side of the bar:')}</p>
            <div class="plate-keys">
              {setup.plates.map((p) => (
                <button key={p} class={`plate-key ${plateClass(p, unit)}`} onClick={() => setCounted((c) => [...c, p])} aria-label={tr('Add {weight} plate', { weight: `${fmtPlate(p)} ${unit}` })}>
                  {fmtPlate(p)}
                </button>
              ))}
            </div>
            <div class="row-gap">
              <button class="btn btn-ghost grow" disabled={!counted.length} onClick={() => setCounted((c) => c.slice(0, -1))}>
                <Undo2 size={18} /> {tr('Undo')}
              </button>
              <button class="btn btn-ghost grow" disabled={!counted.length} onClick={() => setCounted([])}>
                <RotateCcw size={18} /> {tr('Clear')}
              </button>
            </div>
          </section>
        )}
        <Converter
          unit={unit}
          onLoad={(v) => {
            setMode('target')
            setText(fmtPlate(v))
            window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
          }}
        />
        <SetupCard unit={unit} setup={setup} save={save} />
      </div>
    </div>
  )
}
