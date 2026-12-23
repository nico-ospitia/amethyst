/*
 * The share card's background, made from the one colour picked in the share sheet: amethyst
 * crystal facets, brighter behind the body and darker towards the edges, with a fine grain.
 * Everything is derived from that colour (in OKLCH, so lighter and darker shades keep its hue),
 * so there is nothing else to choose.
 */
import { isLight } from './avatar'

type LCH = { L: number; C: number; h: number }

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

/** #rrggbb → OKLCH */
export function oklch(hex: string): LCH {
  const n = parseInt(hex.slice(1), 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => toLin(c / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { L, C: Math.hypot(A, B), h: Math.atan2(B, A) }
}

/** OKLCH → an rgba() string, clipped into sRGB */
export function rgba(c: LCH, alpha = 1): string {
  const A = c.C * Math.cos(c.h)
  const B = c.C * Math.sin(c.h)
  const l = (c.L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (c.L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (c.L - 0.0894841775 * A - 1.291485548 * B) ** 3
  const to = (x: number) => Math.round(255 * clamp(toSrgb(clamp(x))))
  const r = to(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  const g = to(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  const b = to(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** the same colour, lighter/darker (dL) and more/less vivid (dC) */
const tone = (c: LCH, dL = 0, dC = 0): LCH => ({ L: clamp(c.L + dL), C: Math.max(0, c.C + dC), h: c.h })

/** small seeded random numbers, so every card gets the same crystal */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

const VIOLET = '#5b34e0'

let noise: HTMLCanvasElement | null = null
/** a 256 px tile of grey noise, made once */
function noiseTile(): HTMLCanvasElement {
  if (noise) return noise
  noise = document.createElement('canvas')
  noise.width = noise.height = 256
  const g = noise.getContext('2d')!
  const img = g.createImageData(256, 256)
  const rnd = mulberry32(7)
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(rnd() * 255)
    img.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  return noise
}

/**
 * Paint the whole `w` × `h` card with crystal facets in shades of `bg`.
 * (`cx`, `cy`) is about where the body's chest is: the facets there catch the most light.
 */
export function drawCrystal(ctx: CanvasRenderingContext2D, bg: string, w: number, h: number, cx: number, cy: number) {
  const base = oklch(bg)
  const light = isLight(bg)
  // near-greys (black, graphite, pearl) take on a hint of the app's violet in their shades
  const hue: LCH = base.C < 0.03 ? { ...base, h: oklch(VIOLET).h } : base
  ctx.save()

  // darker towards the bottom (and on light colours a little lighter at the top)
  const v = ctx.createLinearGradient(0, 0, 0, h)
  v.addColorStop(0, rgba(tone(base, light ? 0.02 : 0)))
  v.addColorStop(0.55, rgba(base))
  v.addColorStop(1, rgba(tone(base, light ? -0.045 : -0.12)))
  ctx.fillStyle = v
  ctx.fillRect(0, 0, w, h)

  // a jittered grid split into triangles, each one a facet with its own shade
  const rnd = mulberry32(11)
  const cols = 7
  const rows = Math.round(h / 160)
  const cw = (w + 200) / cols
  const rh = (h + 200) / rows
  const pt: [number, number][][] = []
  for (let r = 0; r <= rows; r++) {
    pt.push([])
    for (let c = 0; c <= cols; c++) {
      const edge = r === 0 || c === 0 || r === rows || c === cols
      const jx = edge ? 0 : (rnd() - 0.5) * cw * 0.8
      const jy = edge ? 0 : (rnd() - 0.5) * rh * 0.8
      pt[r].push([-100 + c * cw + jx, -100 + r * rh + jy])
    }
  }
  const line = rgba(tone(hue, light ? 0.06 : 0.2), light ? 0.25 : 0.12)
  const facet = (a: [number, number], b: [number, number], c: [number, number]) => {
    const x = (a[0] + b[0] + c[0]) / 3
    const y = (a[1] + b[1] + c[1]) / 3
    const near = 1 - clamp(Math.hypot(x - cx, (y - cy) * 0.8) / 1000)
    // facets mostly step away from the text's colour: darker under white type, lighter under ink
    const shade = light ? (rnd() - 0.3) * 0.055 : (rnd() - 0.8) * 0.08
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.lineTo(c[0], c[1])
    ctx.closePath()
    ctx.fillStyle = rgba(tone(hue, (light ? 0.05 : 0.15) * near * near + shade, light ? 0 : -0.01), 0.6 + 0.3 * near)
    ctx.fill()
    ctx.strokeStyle = line
    ctx.lineWidth = 1.5
    ctx.stroke()
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const [a, b, cc, d] = [pt[r][c], pt[r][c + 1], pt[r + 1][c + 1], pt[r + 1][c]]
      if (rnd() < 0.5) {
        facet(a, b, cc)
        facet(a, cc, d)
      } else {
        facet(a, b, d)
        facet(b, cc, d)
      }
    }

  // darker edges
  const vig = ctx.createRadialGradient(cx, cy + 120, 420, cx, cy + 120, 1400)
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vig.addColorStop(1, `rgba(0, 0, 0, ${light ? 0.08 : 0.3})`)
  ctx.fillStyle = vig
  ctx.fillRect(0, 0, w, h)

  // fine grain, so the gradients don't band
  ctx.globalAlpha = light ? 0.04 : 0.06
  ctx.globalCompositeOperation = 'overlay'
  ctx.fillStyle = ctx.createPattern(noiseTile(), 'repeat') ?? 'transparent'
  ctx.fillRect(0, 0, w, h)
  ctx.restore()
}
