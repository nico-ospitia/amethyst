import { renderBodySnapshot } from '../components/body3d'
import { isLight, type Look } from './avatar'
import type { Equivalent } from './equivalents'
import { label, MUSCLE_LABEL } from './exercises'
import { tr } from './i18n'
import { drawCrystal } from './share-bg'
import type { Settings } from './types'
import { compact, kgTo, weightUnit } from './units'
import { fmtDate, fmtLength, plural } from './util'

/*
 * The image shared at the end of a workout: 1080 × 1920 (a phone story), drawn on a canvas.
 * Name and date, the 3D body as it ended up, duration / sets / volume / records, what the volume
 * weighs, the most worked muscles, and where to get the app. The share video (share-video.ts) draws
 * the same card frame by frame, with the parts in front of the body animated in.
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
  /** the body and how it's dressed */
  look: Look
  /** #rrggbb background */
  bg: string
  units: Settings['units']
  lang: Settings['lang']
  appUrl: string
}

const W = 1080
const H = 1920
const DISPLAY = "'Geist Variable', system-ui, sans-serif"
const TEXT = DISPLAY

/** The card's colours for its background: white type on dark colours, ink on light ones. */
export interface CardTheme {
  bg: string
  ink: string
  /** secondary text */
  ink2: string
  tile: string
  tileLine: string
  /** under the body's feet */
  shadow: string
  /** records */
  gold: string
  gem: [string, string]
  confetti: string[]
}

export function cardTheme(bg: string): CardTheme {
  if (isLight(bg))
    return {
      bg,
      ink: '#16112b',
      ink2: 'rgba(22, 17, 43, 0.72)',
      tile: 'rgba(22, 17, 43, 0.06)',
      tileLine: 'rgba(22, 17, 43, 0.13)',
      shadow: 'rgba(22, 17, 43, 0.3)',
      gold: '#7a4d00',
      gem: ['#9a7bff', '#4a25c9'],
      confetti: ['#ffb400', '#7c5cff', '#4a25c9', '#ff5fa2', '#ffb400'],
    }
  // the floor shadow: the background, much darker
  const n = parseInt(bg.slice(1), 16)
  const dark = (c: number) => Math.round(c * 0.25)
  return {
    bg,
    ink: '#ffffff',
    ink2: 'rgba(255, 255, 255, 0.75)',
    tile: 'rgba(255, 255, 255, 0.12)',
    tileLine: 'rgba(255, 255, 255, 0.2)',
    shadow: `rgba(${dark((n >> 16) & 255)}, ${dark((n >> 8) & 255)}, ${dark(n & 255)}, 0.5)`,
    gold: '#ffcf5a',
    gem: ['#ffffff', '#c9b8ff'],
    confetti: ['#ffcf5a', '#ffffff', '#c9b8ff', '#ffe7a3', '#ffcf5a'],
  }
}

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

function gem(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, colors: [string, string]) {
  const g = ctx.createLinearGradient(x, y, x + size, y + size)
  g.addColorStop(0, colors[0])
  g.addColorStop(1, colors[1])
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

/** Where the parts of the card go. */
export interface CardLayout {
  bodyX: number
  bodyTop: number
  bodyW: number
  bodyH: number
}

/**
 * How far along each part of the card is, 0–1, for the share video; the image is the end state (STILL).
 * The tiles slide in, their numbers count up, then what the volume weighs and the records land.
 */
export interface CardAnim {
  /** per stats tile: fades and slides in */
  tiles: number[]
  /** the numbers in the tiles count up */
  count: number
  /** what the volume weighs (or the most worked muscles) slides in */
  equiv: number
  /** the records land: the number in their tile and the line at the bottom */
  records: number
  /** a gold light sweeping over the Records tile, while between 0 and 1 */
  sweep: number
}

export const STILL: CardAnim = { tiles: [1, 1, 1, 1], count: 1, equiv: 1, records: 1, sweep: 0 }
export const CARD_W = W
export const CARD_H = H

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
export const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3)
/** progress of `x` through [a, b], 0–1 */
export const span = (x: number, a: number, b: number) => clamp01((x - a) / (b - a))

/** tight tracking for the big type, where the browser supports it */
function track(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`
}

/** Draw `fn` faded and slid up by how far along `p` is (nothing at 0, in place at 1). */
function reveal(ctx: CanvasRenderingContext2D, p: number, fn: () => void) {
  if (p <= 0) return
  if (p >= 1) return fn()
  ctx.save()
  ctx.globalAlpha *= p
  ctx.translate(0, (1 - easeOutCubic(p)) * 32)
  fn()
  ctx.restore()
}

export async function cardFonts(): Promise<void> {
  await document.fonts.load(`500 80px ${DISPLAY}`).catch(() => {})
}

/** Everything behind the body: background, header, the workout's name and the floor shadow. */
export function drawCardBase(ctx: CanvasRenderingContext2D, d: CardData): CardLayout {
  const th = cardTheme(d.bg)
  // the workout's name takes one or two lines; the body goes under it
  ctx.font = `500 92px ${DISPLAY}`
  track(ctx, -3)
  const title = wrap(ctx, d.name, W - 144, 2)
  track(ctx, 0)
  const top = 268 + (title.length - 1) * 92
  const bodyTop = top + 40
  const bodyH = 1180 - bodyTop + 200

  // background: crystal facets in shades of the colour picked in the share sheet (violet unless chosen),
  // catching the light behind the body's chest
  drawCrystal(ctx, th.bg, W, H, W / 2, bodyTop + bodyH * 0.4)

  // header
  gem(ctx, 72, 82, 52, th.gem)
  ctx.fillStyle = th.ink
  ctx.font = `600 40px ${DISPLAY}`
  track(ctx, -0.5)
  ctx.textBaseline = 'middle'
  ctx.fillText('Amethyst', 140, 112)
  track(ctx, 0)
  ctx.font = `500 32px ${TEXT}`
  ctx.fillStyle = th.ink2
  ctx.textAlign = 'right'
  ctx.fillText(fmtDate(d.start), W - 72, 112)
  ctx.textAlign = 'left'

  // workout name
  ctx.font = `500 92px ${DISPLAY}`
  track(ctx, -3)
  ctx.fillStyle = th.ink
  ctx.textBaseline = 'alphabetic'
  title.forEach((line, i) => ctx.fillText(line, 72, 268 + i * 92))
  track(ctx, 0)

  // the 3D body stands on a soft floor shadow
  // the renderer leaves ~6% margin under the feet
  const floor = bodyTop + bodyH * 0.92
  const shadow = ctx.createRadialGradient(W / 2, floor, 10, W / 2, floor, 260)
  shadow.addColorStop(0, th.shadow)
  shadow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.save()
  ctx.translate(W / 2, floor)
  ctx.scale(1, 0.16)
  ctx.translate(-W / 2, -floor)
  ctx.fillStyle = shadow
  ctx.fillRect(0, floor - 300, W, 600)
  ctx.restore()
  return { bodyX: (W - 980) / 2, bodyTop, bodyW: 980, bodyH }
}

/** Everything in front of the body: the stats, what the volume weighs, records and where to get the app. */
export function drawCardInfo(ctx: CanvasRenderingContext2D, d: CardData, a: CardAnim = STILL) {
  const th = cardTheme(d.bg)
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  const wu = weightUnit(d.units)
  const records = d.records.length
  const volume = (kg: number) => `${compact(kgTo(kg, d.units))} ${wu}`
  const labels = [tr('Duration'), tr('Sets'), tr('Volume'), tr('Records')]
  const final = [fmtLength(d.durationMs), String(d.sets), volume(d.volumeKg), String(records)]
  const now = [fmtLength(d.durationMs * a.count), String(Math.round(d.sets * a.count)), volume(d.volumeKg * a.count), String(a.records > 0 ? records : 0)]
  const ty = 1400
  const tw = (W - 144 - 3 * 20) / 4
  labels.forEach((k, i) => {
    const x = 72 + i * (tw + 20)
    reveal(ctx, a.tiles[i] ?? 1, () => {
      roundRect(ctx, x, ty, tw, 150, 32)
      ctx.fillStyle = th.tile
      ctx.fill()
      ctx.strokeStyle = th.tileLine
      ctx.lineWidth = 2
      ctx.stroke()
      if (i === 3 && records && a.sweep > 0 && a.sweep < 1) {
        // a gold light passing over the tile as the records land
        ctx.save()
        roundRect(ctx, x, ty, tw, 150, 32)
        ctx.clip()
        const cx = x - 140 + (tw + 280) * a.sweep
        const g = ctx.createLinearGradient(cx - 110, ty, cx + 110, ty + 150)
        g.addColorStop(0, 'rgba(255, 207, 90, 0)')
        g.addColorStop(0.5, 'rgba(255, 226, 150, 0.6)')
        g.addColorStop(1, 'rgba(255, 207, 90, 0)')
        ctx.fillStyle = g
        ctx.fillRect(x, ty, tw, 150)
        ctx.restore()
      }
      ctx.fillStyle = th.ink2
      ctx.font = `500 28px ${TEXT}`
      ctx.fillText(k, x + 24, ty + 52, tw - 40)
      // the size that fits the final number, so it doesn't jump while counting up
      let size = 56
      ctx.font = `400 ${size}px ${DISPLAY}`
      track(ctx, -1.5)
      while (ctx.measureText(final[i]).width > tw - 40 && size > 30) ctx.font = `400 ${(size -= 2)}px ${DISPLAY}`
      ctx.fillStyle = i === 3 && records && a.records > 0 ? th.gold : th.ink
      // the records number lands with a little bounce
      const pop = i === 3 && records && a.records > 0 && a.records < 1 ? 1 + 0.45 * Math.pow(1 - easeOutCubic(a.records), 2) : 1
      if (pop === 1) ctx.fillText(now[i], x + 24, ty + 118, tw - 40)
      else {
        ctx.save()
        ctx.translate(x + 24, ty + 118)
        ctx.scale(pop, pop)
        ctx.fillText(now[i], 0, 0)
        ctx.restore()
      }
      track(ctx, 0)
    })
  })

  // what the volume weighs
  const y = 1620
  if (d.equivalent) {
    const eq = d.equivalent
    reveal(ctx, span(a.equiv, 0, 0.6), () => {
      ctx.fillStyle = th.ink2
      ctx.font = `500 34px ${TEXT}`
      ctx.fillText(tr("That's the weight of"), 72, y)
    })
    ctx.font = `600 56px ${DISPLAY}`
    track(ctx, -1.5)
    const lines = wrap(ctx, eq.text, W - 144, 2)
    track(ctx, 0)
    reveal(ctx, span(a.equiv, 0.2, 0.8), () => {
      ctx.fillStyle = th.ink
      ctx.font = `600 56px ${DISPLAY}`
      track(ctx, -1.5)
      lines.forEach((line, i) => ctx.fillText(line, 72, y + 68 + i * 62))
      track(ctx, 0)
    })
    const about = y + 68 + (lines.length - 1) * 62 + 48
    reveal(ctx, span(a.equiv, 0.4, 1), () => {
      ctx.fillStyle = th.ink2
      ctx.font = `400 28px ${TEXT}`
      wrap(ctx, eq.about, W - 144, 1).forEach((line) => ctx.fillText(line, 72, about))
    })
  } else {
    const top3 = [...d.work].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m]) => label(MUSCLE_LABEL, m, d.lang))
    if (top3.length)
      reveal(ctx, a.equiv, () => {
        ctx.fillStyle = th.ink
        ctx.font = `600 44px ${DISPLAY}`
        ctx.fillText(tr('Most worked: {muscles}', { muscles: top3.join(', ') }), 72, y + 40, W - 144)
      })
  }

  // records and where to get the app
  if (records)
    reveal(ctx, a.records, () => {
      ctx.fillStyle = th.gold
      ctx.font = `600 30px ${TEXT}`
      const rec = records > 1 ? `${plural(records, 'new record')}: ${d.records[0]}` : tr('New record: {record}', { record: d.records[0] })
      wrap(ctx, rec, W - 144, 1).forEach((line) => ctx.fillText(line, 72, 1800))
    })
  ctx.fillStyle = th.ink2
  ctx.font = `500 28px ${TEXT}`
  ctx.fillText(tr('Logged with Amethyst · {url}', { url: d.appUrl }), 72, 1860)
}

export async function drawWorkoutCard(d: CardData): Promise<HTMLCanvasElement> {
  await cardFonts()
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const at = drawCardBase(ctx, d)
  const body = await renderBodySnapshot(d.work, d.look, at.bodyW, at.bodyH).catch(() => null)
  if (body) {
    ctx.drawImage(body, at.bodyX, at.bodyTop)
    // free the WebGL context now: phones only allow a few at a time
    body.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  drawCardInfo(ctx, d)
  return canvas
}

export function cardBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(tr('Could not make the image')))), 'image/png'))
}
