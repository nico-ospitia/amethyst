import { ChevronsUpDown, Minus, Plus, RotateCcw, Undo2 } from 'lucide-preact'
import { useMemo, useRef, useState } from 'preact/hooks'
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
import { settings, updateSettings } from '../lib/state'
import { parseNum } from '../lib/units'
import { Chip, Segmented, Sheet } from './ui'

const KG_PER_LB = 0.45359237

/** What it shows for a set without a weight: the last one. */
let lastTarget: Record<PlateUnit, string> = { kg: '60', lb: '135' }

const fromKg = (kg: number, unit: PlateUnit) => (unit === 'lb' ? Math.round((kg / KG_PER_LB) * 10) / 10 : Math.round(kg * 100) / 100)
const inKg = (v: number, unit: PlateUnit) => (unit === 'lb' ? v * KG_PER_LB : v)

/** What the converter showed last, kept while the app is open. */
let lastConv: Record<PlateUnit, string> = { kg: '20', lb: '44.09' }

/** Pounds ↔ kilograms: type in either box and the other follows. */
function Converter({ unit, onUse }: { unit: PlateUnit; onUse: (v: number) => void }) {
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
    <>
      <div class="conv-row">
        {field('kg')}
        <span class="conv-eq" aria-hidden="true">
          =
        </span>
        {field('lb')}
      </div>
      <Use weight={load} unit={unit} onUse={onUse} />
    </>
  )
}

/** Puts a weight on the bar, and in the set. */
const Use = ({ weight, unit, onUse }: { weight?: number; unit: PlateUnit; onUse: (v: number) => void }) => (
  <button class="btn btn-tint wide" disabled={!weight} onClick={() => onUse(weight!)}>
    {weight ? tr('Use {weight}', { weight: `${fmtPlate(weight)} ${unit}` }) : tr('Use it')}
  </button>
)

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
  // the thin ones say what they weigh outside, over and under in turns
  let thin = 0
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
        const under = !labelInside && thin++ % 2 > 0
        return (
          <g key={i}>
            <rect class={plateClass(p, unit)} x={px} y={mid - h / 2} width={w} height={h} rx="3" />
            {labelInside ? (
              <text class="plate-label" x={px + w / 2} y={mid} transform={`rotate(-90 ${px + w / 2} ${mid})`} text-anchor="middle" dominant-baseline="central">
                {fmtPlate(p)}
              </text>
            ) : (
              <text class="plate-label-out" x={px + w / 2} y={under ? mid + h / 2 + 13 : mid - h / 2 - 5} text-anchor="middle">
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

function Setup({ unit, setup, save }: { unit: PlateUnit; setup: PlateSetup; save: (s: Partial<PlateSetup>) => void }) {
  const [custom, setCustom] = useState('')
  const [open, setOpen] = useState(false)
  const collarOptions = unit === 'kg' ? [0, 2.5] : [0, 5]
  return (
    <details class="setup" onToggle={(e) => setOpen(e.currentTarget.open)}>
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

interface Props {
  /** the weight of the set to do (kg) */
  kg?: number
  /** …which changes with it */
  onChange?: (kg: number) => void
  /** what the exercise is logged in, and so the plates */
  unit: PlateUnit
  onUnit: (u: PlateUnit) => void
}

/** What goes on the bar, over the workout. */
export function PlatesSheet({ open, onClose, ...of }: Props & { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={tr('Plates')} class="plates">
      <Plates {...of} />
    </Sheet>
  )
}

function Plates({ kg, onChange, unit, onUnit }: Props) {
  const st = settings.value
  const setup: PlateSetup = { ...DEFAULT_SETUP[unit], ...(st.plates?.[unit] ?? {}) }
  const save = (patch: Partial<PlateSetup>) => updateSettings({ plates: { ...(st.plates ?? {}), [unit]: { ...setup, ...patch } } })
  const [mode, setMode] = useState<'load' | 'count' | 'convert'>('load')
  const [text, setTextRaw] = useState(() => (kg != null ? String(fromKg(kg, unit)) : lastTarget[unit]))
  /** what it weighs, without what's lost in rounding it to show it */
  const real = useRef(kg ?? inKg(Number(text), unit))
  const setText = (t: string) => {
    lastTarget = { ...lastTarget, [unit]: t }
    setTextRaw(t)
    const v = parseNum(t)
    real.current = inKg(v ?? 0, unit)
    if (v != null && v >= 0) onChange?.(real.current)
  }
  const use = (v: number) => {
    setText(fmtPlate(v))
    setMode('load')
  }
  const [counted, setCounted] = useState<number[]>([])
  const target = parseNum(text) ?? 0
  const res = useMemo(() => solvePlates(target, setup), [target, setup.bar, setup.collar, setup.plates.join()])
  const otherUnit = () => {
    const to = unit === 'kg' ? 'lb' : 'kg'
    setTextRaw(text && String(fromKg(real.current, to)))
    setCounted([])
    // it used to be a setting for every bar: now each exercise has its own
    if (st.plateUnit) updateSettings({ plateUnit: undefined })
    onUnit(to)
  }
  const step = plateStep(setup)
  const bump = (d: number) => setText(fmtPlate(Math.max(0, Math.round((target + d) / step) * step)))
  const countedSorted = [...counted].sort((a, b) => b - a)

  return (
    <>
      <Segmented
        wide
        label={tr('Plates')}
        value={mode}
        options={[
          { value: 'load', label: tr('Load') },
          { value: 'count', label: tr('Count') },
          { value: 'convert', label: 'lb ↔ kg' },
        ]}
        onChange={setMode}
      />
      {mode === 'load' && (
        <>
          <Sleeve side={res.side} unit={unit} collar={setup.collar} />
          <div class="target-row">
            <button class="icon-btn big-step" aria-label={tr('Minus {weight}', { weight: `${fmtPlate(step)} ${unit}` })} onClick={() => bump(-step)}>
              <Minus size={22} />
            </button>
            <div class="target-field">
              <span class="target-num" data-text={text || '0'}>
                <input class="target-in" inputMode="decimal" size={1} aria-label={tr('Target weight in {unit}', { unit })} value={text} onInput={(e) => setText(e.currentTarget.value)} onFocus={(e) => e.currentTarget.select()} />
              </span>
              <button class="col-btn target-unit" aria-label={tr('Weights in {unit}. Change', { unit })} onClick={otherUnit}>
                {unit}
                <ChevronsUpDown size={15} strokeWidth={2.4} aria-hidden="true" />
              </button>
            </div>
            <button class="icon-btn big-step" aria-label={tr('Plus {weight}', { weight: `${fmtPlate(step)} ${unit}` })} onClick={() => bump(step)}>
              <Plus size={22} />
            </button>
          </div>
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
                    {[res.below, res.above].map(
                      (w) =>
                        w != null && (
                          <button key={w} class="btn btn-sm btn-pick" onClick={() => setText(fmtPlate(w))}>
                            {fmtPlate(w)} {unit}
                          </button>
                        ),
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}
      {mode === 'count' && (
        <>
          <Sleeve side={countedSorted} unit={unit} collar={setup.collar} />
          <SideList side={countedSorted} unit={unit} />
          <div class="plate-keys" role="group" aria-label={tr('The plates on one side')}>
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
          <Use weight={loadedTotal(counted, setup)} unit={unit} onUse={use} />
        </>
      )}
      {mode === 'convert' && <Converter unit={unit} onUse={use} />}
      {mode !== 'convert' && <Setup unit={unit} setup={setup} save={save} />}
    </>
  )
}
