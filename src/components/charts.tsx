import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Tone } from '../lib/health'
import { tr } from '../lib/i18n'
import { useSeen } from './ui'

/*
 * Small SVG charts drawn at real pixel size. Specs: 2px lines, ≥8px markers with a 2px surface ring,
 * columns ≤24px with a 4px rounded data end, hairline solid grid, one tooltip layer, a table twin.
 * They draw themselves when you get to them (app.css), and the point that holds the record is gold.
 */

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)))
    ro.observe(el)
    setW(Math.floor(el.getBoundingClientRect().width))
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Round axis ticks: 0, step, 2·step… covering [min, max]. */
function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1
    min -= pad
    max += pad
  }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const lo = Math.floor(min / step) * step
  const out: number[] = []
  for (let v = lo; v <= max + step * 0.5; v += step) out.push(Math.round(v * 1e6) / 1e6)
  return out
}

interface Tip {
  x: number
  y: number
  title: string
  value: string
}

function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null
  const left = Math.min(Math.max(tip.x, 70), Math.max(70, width - 70))
  return (
    <div class="tip" style={{ left: `${left}px`, top: `${Math.max(tip.y - 8, 0)}px` }}>
      <strong>{tip.value}</strong>
      <span>{tip.title}</span>
    </div>
  )
}

function DataTable(props: { head: [string, string]; rows: [string, string][] }) {
  return (
    <details class="table-twin">
      <summary>{tr('Show data')}</summary>
      <table>
        <thead>
          <tr>
            <th>{props.head[0]}</th>
            <th class="num">{props.head[1]}</th>
          </tr>
        </thead>
        <tbody>
          {props.rows.map((r, i) => (
            <tr key={i}>
              <td>{r[0]}</td>
              <td class="num">{r[1]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

export interface Pt {
  x: number
  y: number
}

/** The point that set the record that still stands: the first one to reach the highest value. -1 with nothing to compare. */
export function recordIndex(values: number[]): number {
  if (values.filter((v) => v > 0).length < 2) return -1
  return values.indexOf(Math.max(...values))
}

/** Coloured background range on a line chart (e.g. the healthy weight for your height). */
export interface Band {
  from: number
  to: number
  tone: Tone
  label: string
}

/** Single-series trend line over time (the card title names the series). */
export function LineChart(props: {
  points: Pt[]
  height?: number
  fmtY: (v: number) => string
  /** axis tick format (defaults to fmtY) */
  fmtTick?: (v: number) => string
  fmtX: (x: number) => string
  label: string
  zero?: boolean
  /** background ranges; the y axis stretches to show the nearest range edge on each side */
  bands?: Band[]
  /** higher is better: mark the point that holds the record */
  record?: boolean
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const seen = useSeen(ref)
  const [tip, setTip] = useState<Tip | null>(null)
  const H = props.height ?? 180
  const pts = [...props.points].sort((a, b) => a.x - b.x)
  const best = props.record ? recordIndex(pts.map((p) => p.y)) : -1
  // the record's value goes over its point, which is the highest one
  const pad = { l: 8, r: 40, t: best < 0 ? 14 : 26, b: 24 }
  const bands = props.bands ?? []
  const shape = pts.map((p) => `${p.x}:${p.y}`).join()
  const geo = useMemo(() => {
    if (!pts.length || !width) return null
    const ys = pts.map((p) => p.y)
    let lo = Math.min(...ys)
    let hi = Math.max(...ys)
    if (bands.length) {
      const span = Math.max(hi - lo, Math.abs(hi) * 0.04, 0.5)
      const edges = bands.flatMap((b) => [b.from, b.to]).filter(Number.isFinite)
      const below = Math.max(...edges.filter((e) => e < lo))
      const above = Math.min(...edges.filter((e) => e > hi))
      if (Number.isFinite(below) && lo - below <= span * 3) lo = below
      if (Number.isFinite(above) && above - hi <= span * 3) hi = above
    }
    const ticks = niceTicks(props.zero ? 0 : lo, hi)
    const y0 = ticks[0]
    const y1 = ticks[ticks.length - 1]
    const x0 = pts[0].x
    const x1 = pts[pts.length - 1].x
    const iw = width - pad.l - pad.r
    const ih = H - pad.t - pad.b
    const sx = (x: number) => pad.l + (x1 === x0 ? iw / 2 : ((x - x0) / (x1 - x0)) * iw)
    const sy = (y: number) => pad.t + ih - ((y - y0) / (y1 - y0 || 1)) * ih
    return { ticks, sx, sy, iw, ih }
  }, [shape, bands.map((b) => `${b.from}:${b.to}`).join(), width, H])

  const onMove = (e: PointerEvent) => {
    if (!geo) return
    const rect = (e.currentTarget as SVGElement).getBoundingClientRect()
    const mx = e.clientX - rect.left
    let best = pts[0]
    for (const p of pts) if (Math.abs(geo.sx(p.x) - mx) < Math.abs(geo.sx(best.x) - mx)) best = p
    setTip({ x: geo.sx(best.x), y: geo.sy(best.y), title: props.fmtX(best.x), value: props.fmtY(best.y) })
  }

  const showDots = pts.length <= 40
  const last = pts[pts.length - 1]
  const mark = pts[best]
  /** how far along the line a point is, so it shows up as the line gets there */
  const along = (p: Pt) => (last.x === pts[0].x ? 0 : (p.x - pts[0].x) / (last.x - pts[0].x))
  return (
    <div class={`chart ${seen ? 'draw' : 'wait'}`}>
      <div class="fig" ref={ref} style={{ height: `${H}px` }}>
        {geo && (
          <svg
            width={width}
            height={H}
            role="img"
            aria-label={tr('{chart}: {n} points, latest {value}', { chart: props.label, n: pts.length, value: props.fmtY(last.y) })}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setTip(null)}
          >
            {bands.map((b) => {
              const y0 = geo.ticks[0]
              const y1 = geo.ticks[geo.ticks.length - 1]
              const top = Math.min(b.to, y1)
              const bottom = Math.max(b.from, y0)
              if (top <= bottom) return null
              const h = geo.sy(bottom) - geo.sy(top)
              return (
                <g key={b.label}>
                  <rect class={`chart-band b-${b.tone}`} x={pad.l} width={width - pad.l - pad.r} y={geo.sy(top)} height={h} />
                  {h >= 18 && (
                    <text class="chart-band-label" x={pad.l + 6} y={geo.sy(top) + 13}>
                      {b.label}
                    </text>
                  )}
                </g>
              )
            })}
            {geo.ticks.map((t) => (
              <g key={t}>
                <line class="grid" x1={pad.l} x2={width - pad.r} y1={geo.sy(t)} y2={geo.sy(t)} />
                <text class="axis" x={width - pad.r + 6} y={geo.sy(t) + 4}>
                  {(props.fmtTick ?? props.fmtY)(t)}
                </text>
              </g>
            ))}
            <text class="axis" x={pad.l} y={H - 6}>
              {props.fmtX(pts[0].x)}
            </text>
            {pts.length > 1 && (
              <text class="axis" x={width - pad.r} y={H - 6} text-anchor="end">
                {props.fmtX(last.x)}
              </text>
            )}
            <g key={shape}>
              {pts.length > 1 && (
                <>
                  <path
                    class={bands.length ? 'area none' : 'area'}
                    d={`M${geo.sx(pts[0].x)},${geo.sy(geo.ticks[0])} ${pts.map((p) => `L${geo.sx(p.x)},${geo.sy(p.y)}`).join(' ')} L${geo.sx(last.x)},${geo.sy(geo.ticks[0])} Z`}
                  />
                  <path class="line" pathLength={1} d={pts.map((p, i) => `${i ? 'L' : 'M'}${geo.sx(p.x)},${geo.sy(p.y)}`).join(' ')} />
                </>
              )}
              {(showDots ? pts : [last]).map((p) => (
                <circle key={p.x} class="dot" cx={geo.sx(p.x)} cy={geo.sy(p.y)} r={4} style={{ '--at': along(p).toFixed(3) }} />
              ))}
              {mark && (
                <g class="chart-best">
                  <circle cx={geo.sx(mark.x)} cy={geo.sy(mark.y)} r={6.5} />
                  <text
                    x={Math.min(Math.max(geo.sx(mark.x), pad.l), width - 8)}
                    y={geo.sy(mark.y) - 13}
                    text-anchor={along(mark) < 0.2 ? 'start' : along(mark) > 0.8 ? 'end' : 'middle'}
                    dx={along(mark) < 0.2 ? -7 : along(mark) > 0.8 ? 7 : 0}
                  >
                    {props.fmtY(mark.y)}
                  </text>
                </g>
              )}
            </g>
            {tip && <line class="crosshair" x1={tip.x} x2={tip.x} y1={pad.t} y2={H - pad.b} />}
            {tip && <circle class="dot dot-hot" cx={tip.x} cy={tip.y} r={5} />}
          </svg>
        )}
        <Tooltip tip={tip} width={width} />
      </div>
      <DataTable head={[tr('Date'), props.label]} rows={[...pts].reverse().map((p) => [props.fmtX(p.x), props.fmtY(p.y)])} />
    </div>
  )
}

/** A value label on the last column's cap fits if it is no wider than the slot, or the column to its left is lower. */
function capFits(text: string, slot: number, prev: number, value: number): boolean {
  const w = text.length * 7 + 4
  return w <= slot || prev < value * 0.8
}

export interface Bar {
  key: number
  value: number
  label: string
}

/** Single-series columns (e.g. workouts per week). The latest column carries its value. */
export function ColumnChart(props: {
  bars: Bar[]
  height?: number
  fmt: (v: number) => string
  label: string
  tickLabel: (b: Bar) => string
  /** what one column is, for the data table: "Week" (default) or "Month" */
  period?: string
  /** mark the best column */
  record?: boolean
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const seen = useSeen(ref)
  const [hot, setHot] = useState<number | null>(null)
  const H = props.height ?? 160
  const pad = { l: 4, r: 36, t: 18, b: 22 }
  const n = props.bars.length
  const max = Math.max(...props.bars.map((b) => b.value), 0)
  const ticks = niceTicks(0, max || 1, 3)
  const top = ticks[ticks.length - 1]
  const iw = Math.max(0, width - pad.l - pad.r)
  const ih = H - pad.t - pad.b
  const slot = n ? iw / n : 0
  const bw = Math.max(2, Math.min(24, slot - 2))
  const sy = (v: number) => pad.t + ih - (v / top) * ih
  const lastIdx = n - 1
  const best = props.record ? recordIndex(props.bars.map((b) => b.value)) : -1
  const hotBar = hot != null ? props.bars[hot] : null
  /** The latest column says its value, and so does the best one unless they'd touch. */
  const labelled = [lastIdx, best].filter((i, k, a) => {
    if (i < 0 || !(props.bars[i].value > 0) || a.indexOf(i) !== k) return false
    const text = props.fmt(props.bars[i].value)
    if (!capFits(text, slot, i > 0 ? props.bars[i - 1].value : 0, props.bars[i].value)) return false
    return i === lastIdx || !(props.bars[lastIdx].value > 0) || (lastIdx - i) * slot > text.length * 7 + 14
  })
  return (
    <div class={`chart ${seen ? 'draw' : 'wait'}`}>
      <div class="fig" ref={ref} style={{ height: `${H}px` }}>
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label={tr('{chart}, {n} columns', { chart: props.label, n })} onPointerLeave={() => setHot(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line class="grid" x1={pad.l} x2={width - pad.r} y1={sy(t)} y2={sy(t)} />
                <text class="axis" x={width - pad.r + 6} y={sy(t) + 4}>
                  {props.fmt(t)}
                </text>
              </g>
            ))}
            {props.bars.map((b, i) => {
              const x = pad.l + i * slot + (slot - bw) / 2
              const y = sy(b.value)
              const h = pad.t + ih - y
              const r = Math.min(4, h, bw / 2)
              return (
                <g key={b.key}>
                  {b.value > 0 && (
                    <path
                      class={`bar ${hot === i ? 'bar-hot' : ''} ${best === i ? 'bar-best' : ''}`}
                      style={{ '--at': (n > 1 ? i / lastIdx : 0).toFixed(3) }}
                      d={`M${x},${pad.t + ih} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${pad.t + ih} Z`}
                    />
                  )}
                  <rect
                    class="hit"
                    x={pad.l + i * slot}
                    y={pad.t}
                    width={slot}
                    height={ih}
                    tabIndex={0}
                    aria-label={`${b.label}: ${props.fmt(b.value)}`}
                    onPointerEnter={() => setHot(i)}
                    onPointerDown={() => setHot(i)}
                    onFocus={() => setHot(i)}
                    onBlur={() => setHot(null)}
                  />
                </g>
              )
            })}
            {labelled.map((i) => (
              <text key={i} class={`value-label ${best === i ? 'best' : ''}`} x={pad.l + i * slot + slot / 2} y={sy(props.bars[i].value) - 5} text-anchor="middle">
                {props.fmt(props.bars[i].value)}
              </text>
            ))}
            {n > 0 &&
              [0, Math.floor(lastIdx / 2), lastIdx]
                .filter((v, i, a) => a.indexOf(v) === i)
                .map((i) => (
                  <text key={i} class="axis" x={pad.l + i * slot + slot / 2} y={H - 6} text-anchor={i === 0 ? 'start' : i === lastIdx ? 'end' : 'middle'}>
                    {props.tickLabel(props.bars[i])}
                  </text>
                ))}
          </svg>
        )}
        {hotBar && hot != null && (
          <Tooltip tip={{ x: pad.l + hot * slot + slot / 2, y: sy(hotBar.value), title: hotBar.label, value: props.fmt(hotBar.value) }} width={width} />
        )}
      </div>
      <DataTable head={[props.period ?? tr('Week'), props.label]} rows={[...props.bars].reverse().map((b) => [b.label, props.fmt(b.value)])} />
    </div>
  )
}

/** Horizontal bars as HTML rows (ranked, single series). */
export function RankBars(props: { rows: { key: string; label: string; value: number }[]; fmt: (v: number) => string; label: string }) {
  const max = Math.max(...props.rows.map((r) => r.value), 1)
  const ref = useRef<HTMLUListElement>(null)
  const seen = useSeen(ref, 0.15)
  return (
    <div class={`chart ${seen ? 'draw' : 'wait'}`}>
      <ul class="rank" ref={ref} aria-label={props.label}>
        {props.rows.map((r, i) => (
          <li key={r.key} style={{ '--n': Math.min(i, 12) }}>
            <span class="rank-label">{r.label}</span>
            <span class="rank-track">
              <span class="rank-bar" style={{ width: `${Math.max(2, (r.value / max) * 100)}%` }} />
            </span>
            <span class="rank-value">{props.fmt(r.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
