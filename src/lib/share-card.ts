import { renderBodySnapshot } from '../components/body3d'
import type { Equivalent } from './equivalents'
import { label, MUSCLE_LABEL } from './exercises'
import { tr } from './i18n'
import type { Sex } from './body3d'
import type { Settings } from './types'
import { compact, kgTo, weightUnit } from './units'
import { fmtDate, fmtLength, plural } from './util'

/*
 * The image shared at the end of a workout: 1080 × 1920 (a phone story), drawn on a canvas.
 * Name and date, the 3D body as it ended up, duration / sets / volume / records, what the volume
 * weighs, the most worked muscles, and where to get the app.
 */

export interface CardData {
  name: string
  start: number
  durationMs: number
  sets: number
  volumeKg: number
  records: string[]
  work: Map<string, number>
  equivalent?: Equivalent
  sex: Sex
  units: Settings['units']
  lang: Settings['lang']
  appUrl: string
}

const W = 1080
const H = 1920
const DISPLAY = "'Geist Variable', system-ui, sans-serif"
const TEXT = DISPLAY
/** flat violet, no glow (like the app's week card, without its gradient) */
const BG = '#5b34e0'
const GOLD = '#ffcf5a'

/** The app's address without the protocol, e.g. "nico-ospitia.github.io/amethyst". */
export function appAddress(href = location.href): string {
  const u = new URL('.', href.split('#')[0])
  return (u.host + u.pathname).replace(/\/$/, '')
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (ctx.measureText(next).width <= maxWidth || !cur) cur = next
    else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    let last = kept[maxLines - 1]
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 1) last = last.slice(0, -1)
    kept[maxLines - 1] = `${last}…`
    return kept
  }
  return lines
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function gem(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const g = ctx.createLinearGradient(x, y, x + size, y + size)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(1, '#c9b8ff')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(x + size * 0.2, y + size * 0.12)
  ctx.lineTo(x + size * 0.8, y + size * 0.12)
  ctx.lineTo(x + size, y + size * 0.38)
  ctx.lineTo(x + size / 2, y + size * 0.95)
  ctx.lineTo(x, y + size * 0.38)
  ctx.closePath()
  ctx.fill()
}

export async function drawWorkoutCard(d: CardData): Promise<HTMLCanvasElement> {
  await document.fonts.load(`500 80px ${DISPLAY}`).catch(() => {})
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  // background: one flat violet
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, W, H)
  // tight tracking for the big type, where the browser supports it
  const track = (px: number) => {
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`
  }

  // header
  gem(ctx, 72, 82, 52)
  ctx.fillStyle = '#ffffff'
  ctx.font = `600 40px ${DISPLAY}`
  track(-0.5)
  ctx.textBaseline = 'middle'
  ctx.fillText('Amethyst', 140, 112)
  track(0)
  ctx.font = `500 32px ${TEXT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)'
  ctx.textAlign = 'right'
  ctx.fillText(fmtDate(d.start), W - 72, 112)
  ctx.textAlign = 'left'

  // workout name
  ctx.font = `500 92px ${DISPLAY}`
  track(-3)
  ctx.fillStyle = '#ffffff'
  ctx.textBaseline = 'alphabetic'
  const title = wrap(ctx, d.name, W - 144, 2)
  title.forEach((line, i) => ctx.fillText(line, 72, 268 + i * 92))
  track(0)
  const top = 268 + (title.length - 1) * 92

  // the 3D body, standing on a soft floor shadow
  const bodyTop = top + 40
  const bodyH = 1180 - bodyTop + 200
  // the renderer leaves ~6% margin under the feet
  const floor = bodyTop + bodyH * 0.92
  const shadow = ctx.createRadialGradient(W / 2, floor, 10, W / 2, floor, 260)
  shadow.addColorStop(0, 'rgba(20, 8, 70, 0.45)')
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.save()
  ctx.translate(W / 2, floor)
  ctx.scale(1, 0.16)
  ctx.translate(-W / 2, -floor)
  ctx.fillStyle = shadow
  ctx.fillRect(0, floor - 300, W, 600)
  ctx.restore()
  const body = await renderBodySnapshot(d.work, d.sex, 980, bodyH).catch(() => null)
  if (body) ctx.drawImage(body, (W - 980) / 2, bodyTop)

  // stats
  const wu = weightUnit(d.units)
  const tiles: [string, string][] = [
    [tr('Duration'), fmtLength(d.durationMs)],
    [tr('Sets'), String(d.sets)],
    [tr('Volume'), `${compact(kgTo(d.volumeKg, d.units))} ${wu}`],
    [tr('Records'), String(d.records.length)],
  ]
  const ty = 1400
  const tw = (W - 144 - 3 * 20) / 4
  tiles.forEach(([k, v], i) => {
    const x = 72 + i * (tw + 20)
    roundRect(ctx, x, ty, tw, 150, 32)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)'
    ctx.font = `500 28px ${TEXT}`
    ctx.fillText(k, x + 24, ty + 52)
    ctx.fillStyle = i === 3 && d.records.length ? GOLD : '#ffffff'
    let size = 56
    ctx.font = `400 ${size}px ${DISPLAY}`
    track(-1.5)
    while (ctx.measureText(v).width > tw - 40 && size > 30) ctx.font = `400 ${(size -= 2)}px ${DISPLAY}`
    ctx.fillText(v, x + 24, ty + 118)
    track(0)
  })

  // what the volume weighs
  let y = 1620
  if (d.equivalent) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)'
    ctx.font = `500 34px ${TEXT}`
    ctx.fillText(tr("That's the weight of"), 72, y)
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 56px ${DISPLAY}`
    track(-1.5)
    const lines = wrap(ctx, d.equivalent.text, W - 144, 2)
    lines.forEach((line, i) => ctx.fillText(line, 72, y + 68 + i * 62))
    track(0)
    y += 68 + (lines.length - 1) * 62 + 48
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.font = `400 28px ${TEXT}`
    wrap(ctx, d.equivalent.about, W - 144, 1).forEach((line) => ctx.fillText(line, 72, y))
  } else {
    const top3 = [...d.work].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m]) => label(MUSCLE_LABEL, m, d.lang))
    ctx.fillStyle = '#ffffff'
    ctx.font = `600 44px ${DISPLAY}`
    if (top3.length) ctx.fillText(tr('Most worked: {muscles}', { muscles: top3.join(', ') }), 72, y + 40)
  }

  // records and where to get the app
  if (d.records.length) {
    ctx.fillStyle = GOLD
    ctx.font = `600 30px ${TEXT}`
    const rec = d.records.length > 1 ? `${plural(d.records.length, 'new record')}: ${d.records[0]}` : tr('New record: {record}', { record: d.records[0] })
    wrap(ctx, rec, W - 144, 1).forEach((line) => ctx.fillText(line, 72, 1800))
  }
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
  ctx.font = `500 28px ${TEXT}`
  ctx.fillText(tr('Logged with Amethyst · {url}', { url: d.appUrl }), 72, 1860)
  return canvas
}

export function cardBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tr('Could not make the image')))), 'image/png'))
}
