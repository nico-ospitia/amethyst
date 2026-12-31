import { clamp, lerp, move, reducedMotion, smooth } from './motion'
import { seeded } from './util'

/**
 * The switches: a rock that breaks into an amethyst geode as the stone on it rolls to the other end, where it turns out
 * to be a cut gem. All of it is drawn from how open it is, 0 to 1, so it can wait half-way under a finger, stop and turn
 * back. The colours are the stone's, the same in light and dark.
 */
type P = readonly [number, number]
type RGB = readonly [number, number, number]

/** The switch, in px, and the room around it for what flies. */
const W = 60
const H = 31
const ROOM = 16
const R = H / 2
/** The stone that rolls: its radius, and where it stops at each end. */
const KNOB = 11
const FROM = 15
const TO = W - 15

/** Going from one end to the other takes this long (ms); then a crystal glints. */
const TIME = 900
const GLINT = 700
/** How far it opens, or closes, just with a finger on it. */
const TOUCH = 0.06
/** When the stone rolls, and when it breaks. */
const ROLL = [0.08, 0.72] as const
const BREAK = [0.7, 0.88] as const
/** What a piece of rock takes to fly away. */
const FLIGHT = 0.32

const rolled = (at: number) => lerp(FROM, TO, smooth(ROLL[0], ROLL[1], at))

// ------------------------------------------------------------------ colour and light
/** From above and a bit from the left, towards whoever looks. */
const LIGHT = [-0.34, -0.66, 0.67] as const
const css = (c: RGB, a = 1) => `rgb(${c.map(Math.round).join(' ')} / ${a})`
const blend = (a: RGB, b: RGB, u: number): RGB => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]
/** The colour of a scale at `u`, 0 to 1. */
const ramp = (scale: RGB[], u: number): RGB => {
  const at = clamp(u) * (scale.length - 1)
  const i = Math.min(scale.length - 2, Math.floor(at))
  return blend(scale[i], scale[i + 1], at - i)
}
const ROCK: RGB[] = [[62, 55, 73], [101, 94, 107], [143, 136, 143], [186, 181, 184]]
const STONE: RGB[] = [[134, 126, 128], [186, 178, 176], [226, 219, 215], [250, 246, 243]]
const GEM: RGB[] = [[96, 54, 224], [136, 104, 246], [186, 166, 255], [226, 215, 255], [255, 255, 255]]
const NIGHT: RGB = [27, 8, 74]
/** From the rock inwards: how far from the edge each layer starts, and its colour. */
const LAYERS: [number, RGB][] = [[0, [92, 85, 101]], [1.5, [233, 226, 250]], [2.45, [146, 118, 206]], [3.15, [246, 241, 255]], [4.15, [178, 154, 240]], [4.8, NIGHT]]

function fill(g: CanvasRenderingContext2D, pts: readonly P[], colour: string, seam = 0.3) {
  g.beginPath()
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  g.fillStyle = colour
  g.fill()
  // over the seam with the next one
  if (!seam) return
  g.strokeStyle = colour
  g.lineWidth = seam
  g.stroke()
}

// ------------------------------------------------------------------ its shape
/** A point of the pill's edge, `s` of the way round from its left end, `d` px inside it; and which way is out. */
function edge(s: number, d: number): { at: P; out: P } {
  const arc = (Math.PI * R) / 2
  const flat = W - H
  let l = (((s % 1) + 1) % 1) * (4 * arc + 2 * flat)
  let x = R
  let a = Math.PI / 2
  if (l < arc) a = Math.PI + l / R
  else if ((l -= arc) < flat) [x, a] = [R + l, 1.5 * Math.PI]
  else if ((l -= flat) < 2 * arc) [x, a] = [W - R, 1.5 * Math.PI + l / R]
  else if ((l -= 2 * arc) < flat) x = W - R - l
  else a += (l - flat) / R
  const out: P = [Math.cos(a), Math.sin(a)]
  return { at: [x + (R - d) * out[0], R + (R - d) * out[1]], out }
}

/** Joins points in triangles (Bowyer and Watson's way). */
function triangles(pts: P[]): number[][] {
  const n = pts.length
  const all: P[] = [...pts, [-999, -999], [999, -999], [0, 1999]]
  let tris = [[n, n + 1, n + 2]]
  for (let i = 0; i < n; i++) {
    const [x, y] = all[i]
    const near = tris.filter((t) => {
      const [a, b, c] = t.map((k) => [all[k][0] - x, all[k][1] - y])
      const sq = (p: number[]) => p[0] * p[0] + p[1] * p[1]
      const det = sq(a) * (b[0] * c[1] - c[0] * b[1]) - sq(b) * (a[0] * c[1] - c[0] * a[1]) + sq(c) * (a[0] * b[1] - b[0] * a[1])
      const turn = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
      return det * Math.sign(turn) > 0
    })
    const sides = near.flatMap(([a, b, c]) => [[a, b], [b, c], [c, a]])
    const rim = sides.filter(([a, b]) => !sides.some(([c, d]) => a === d && b === c))
    tris = tris.filter((t) => !near.includes(t)).concat(rim.map(([a, b]) => [a, b, i]))
  }
  return tris.filter((t) => t.every((k) => k < n))
}

interface Piece {
  /** drawn once, `size` px wide, with its middle in the middle */
  picture: HTMLCanvasElement
  size: number
  at: P
  /** when it comes loose, where to and how much it turns */
  when: number
  to: P
  spin: number
}
interface Art {
  scale: number
  inside: HTMLCanvasElement
  pieces: Piece[]
}

function canvasOf(w: number, h: number, scale: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const el = document.createElement('canvas')
  el.width = Math.ceil(w * scale)
  el.height = Math.ceil(h * scale)
  const g = el.getContext('2d')!
  g.scale(scale, scale)
  g.lineJoin = 'round'
  return [el, g]
}

/** What's under the rock: its layers, and the crystals that grow to the middle. */
function drawInside(g: CanvasRenderingContext2D, outline: P[]) {
  const rnd = seeded(7)
  LAYERS.forEach(([d, colour], i) => {
    const n = 34
    const ring = i ? Array.from({ length: n }, (_, k) => edge((k + (rnd() - 0.5) * 0.5) / n, d + (rnd() - 0.5) * 0.45).at) : outline
    fill(g, ring, css(colour), 0)
  })
  // from the longest and darkest, at the back, to the short pale ones at the edge
  const rows = [
    { n: 23, long: 11, wide: 4.7, colour: [66, 22, 168], from: 4.9 },
    { n: 26, long: 7.6, wide: 3.8, colour: [106, 52, 226], from: 5 },
    { n: 27, long: 4, wide: 3.1, colour: [176, 148, 248], from: 5 },
  ] as const
  rows.forEach(({ n, long, wide, colour, from }, row) => {
    for (let k = 0; k < n; k++) {
      const { at: [x, y], out } = edge((k + 0.5 * (row % 2) + (rnd() - 0.5) * 0.4) / n, from)
      const lean = Math.atan2(-out[1], -out[0]) + (rnd() - 0.5) * 0.36
      const [c, s] = [Math.cos(lean), Math.sin(lean)]
      const l = long * (0.8 + rnd() * 0.45)
      const w = wide * (0.8 + rnd() * 0.4)
      const p = (along: number, across: number): P => [x + c * along - s * across * w, y + s * along + c * across * w]
      const tip = p(l, (rnd() - 0.5) * 0.3)
      // the stone's own glints: red at its side, blue at its foot
      const own = blend(blend(colour, [255, 58, 130], 0.4 * smooth(R, 0, x) * rnd()), [58, 70, 255], 0.45 * smooth(H * 0.6, H * 0.9, y) * rnd())
      const cuts = [-0.5, -0.16 + (rnd() - 0.5) * 0.2, 0.2, 0.5]
      for (let i = 0; i < 3; i++) {
        const lit = [-0.75, 0.1, 0.75][i]
        const b = -s * lit * LIGHT[0] + c * lit * LIGHT[1]
        fill(g, [p(-0.4, cuts[i]), p(l - w * (0.95 - Math.abs(cuts[i]) * 0.2), cuts[i]), tip, p(l - w * (0.95 - Math.abs(cuts[i + 1]) * 0.2), cuts[i + 1]), p(-0.4, cuts[i + 1])], css(b > 0 ? blend(own, [255, 250, 255], b * 0.85) : blend(own, NIGHT, -b * 0.95)), 0.12)
      }
    }
  })
}

/** Everything that doesn't change, drawn once for every switch. */
let art: Art | undefined
function artFor(scale: number): Art {
  if (art?.scale === scale) return art
  const rnd = seeded(20)
  const n = 26
  const outline = Array.from({ length: n }, (_, k) => edge((k + (rnd() - 0.5) * 0.55) / n, rnd() * 0.9).at)
  const [inside, g] = canvasOf(W + 2 * ROOM, H + 2 * ROOM, scale)
  g.translate(ROOM, ROOM)
  drawInside(g, outline)

  // the rock: points at its edge and three rows inside, each with its height
  const pts = [...outline]
  for (const [row, y] of [0.27, 0.52, 0.76].entries())
    for (let x = row === 1 ? 4.5 : 7; x < W - 3.5; x += 5) pts.push([x + (rnd() - 0.5) * 2.4, H * y + (rnd() - 0.5) * 3.4])
  const high = pts.map((_, i) => (i < n ? 0 : 0.6 + rnd() * 3.8))
  const facets = triangles(pts).flatMap((t) => {
    const [a, b, c] = t.map((k) => [pts[k][0], pts[k][1], high[k]])
    const [u, v] = [b, c].map((p) => p.map((q, i) => q - a[i]))
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const len = Math.hypot(...normal) * Math.sign(normal[2])
    // between points of the edge there are only slivers
    if (Math.abs(normal[2]) < 1 || t.every((k) => k < n)) return []
    const lit = normal.reduce((sum, q, i) => sum + (q / len) * LIGHT[i], 0)
    const at: P = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3]
    return [{ pts: t.map((k) => pts[k]), at, colour: css(ramp(ROCK, (lit - 0.1) * 1.05 + 0.06 - (0.24 * at[1]) / H)) }]
  })
  const seeds = [4, 14, 24, 34, 44, 54].flatMap((x) => [0.18, 0.5, 0.82].map((y): P => [x + (rnd() - 0.5) * 5, H * y + (rnd() - 0.5) * 3]))
  const pieces = seeds.flatMap((seed): Piece[] => {
    const far = (p: P, q: P) => Math.hypot(p[0] - q[0], p[1] - q[1])
    const own = facets.filter((f) => seeds.every((s) => far(f.at, seed) <= far(f.at, s)))
    if (!own.length) return []
    const all = own.flatMap((f) => f.pts)
    const at: P = [0, 1].map((k) => (Math.min(...all.map((p) => p[k])) + Math.max(...all.map((p) => p[k]))) / 2) as unknown as P
    const size = 2 * Math.max(...all.map((p) => far(p, at))) + 2
    const [picture, pen] = canvasOf(size, size, scale)
    pen.translate(size / 2 - at[0], size / 2 - at[1])
    for (const f of own) fill(pen, f.pts, f.colour, 0.45)
    // outwards; from the middle, back where the stone came from. Loose once the stone has gone over it
    const out: P = [at[0] - clamp(at[0], R, W - R), at[1] - R]
    const [dx, dy] = Math.abs(out[1]) < 4 && !out[0] ? [-0.8, rnd() - 0.5] : [out[0] + (rnd() - 0.6) * 5, out[1]]
    const go = (9 + rnd() * 6) / Math.hypot(dx, dy)
    let when = 0
    while (when < 1 - FLIGHT && rolled(when) < Math.min(at[0], TO) - 1) when += 0.01
    return [{ picture, size, at, when: clamp(when - rnd() * 0.05, 0, 1 - FLIGHT), to: [dx * go, dy * go], spin: (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.9) }]
  })
  return (art = { scale, inside, pieces })
}

// ------------------------------------------------------------------ what moves
/** The stone, a low cone of nine sides; broken `gone`, 0 to 1, in as many slivers. */
function drawStone(g: CanvasRenderingContext2D, turn: number, gone: number) {
  const sides = 9
  g.globalAlpha = 1 - smooth(0.55, 1, gone)
  for (let i = 0; i < sides; i++) {
    const a = turn + ((i + 0.5) * 2 * Math.PI) / sides - Math.PI / 2
    const half = (Math.PI / sides) * (1 - gone) ** 0.7
    const on = (r: number, b: number): P => [Math.cos(b) * r, Math.sin(b) * r]
    const lit = 0.6 * (Math.cos(a) * LIGHT[0] + Math.sin(a) * LIGHT[1]) + 0.8 * LIGHT[2]
    const r = KNOB * (1 + 0.2 * gone)
    fill(g, [on(KNOB * 0.6 * gone, a), on(r, a - half), on(r, a + half)], css(ramp(STONE, (lit - 0.08) * 1.05)), 0.3 * (1 - gone))
  }
  g.globalAlpha = 1
}

/** The gem, cut as a round brilliant seen from above: its table, and the facets around it. */
function drawGem(g: CanvasRenderingContext2D) {
  const on = (k: number, r: number): P => [Math.cos((k * Math.PI) / 8 + 0.2) * KNOB * r, Math.sin((k * Math.PI) / 8 + 0.2) * KNOB * r]
  const face = (pts: P[], tilt: number, own = 0) => {
    const [x, y] = [0, 1].map((k) => pts.reduce((sum, p) => sum + p[k], 0) / pts.length)
    const far = Math.hypot(x, y) || 1
    const lit = Math.sin(tilt) * ((x / far) * LIGHT[0] + (y / far) * LIGHT[1]) + Math.cos(tilt) * LIGHT[2]
    fill(g, pts, css(ramp(GEM, (lit - 0.02) * 1.02 + own)), 0.2)
  }
  for (let k = 0; k < 16; k += 2) {
    face([on(k + 1, 0.72), on(k, 1), on(k + 1, 1)], 0.95, -0.08)
    face([on(k + 1, 0.72), on(k + 1, 1), on(k + 2, 1)], 0.95, 0.08)
    face([on(k, 0.56), on(k + 1, 0.72), on(k, 1), on(k - 1, 0.72)], 0.75, k % 4 ? 0 : 0.14)
    face([on(k, 0.56), on(k + 2, 0.56), on(k + 1, 0.72)], 0.45, k % 4 ? -0.02 : -0.16)
  }
  fill(g, [0, 2, 4, 6, 8, 10, 12, 14].map((k) => on(k, 0.56)), css([246, 240, 255]), 0)
}

/** A light with four points, over the crystals. */
function drawGlint(g: CanvasRenderingContext2D, u: number) {
  const size = 5 * Math.sin(Math.PI * u)
  const pts = Array.from({ length: 8 }, (_, i): P => {
    const a = (i * Math.PI) / 4 + 0.25 + u * 0.5
    const r = size * (i % 2 ? 0.2 : 1)
    return [15 + Math.cos(a) * r, 10.5 + Math.sin(a) * r]
  })
  fill(g, pts, 'white', 0)
}

function paint(g: CanvasRenderingContext2D, scale: number, at: number, glint: number) {
  const { inside, pieces } = artFor(scale)
  g.setTransform(scale, 0, 0, scale, 0, 0)
  g.clearRect(0, 0, W + 2 * ROOM, H + 2 * ROOM)
  if (at > 0) g.drawImage(inside, 0, 0, W + 2 * ROOM, H + 2 * ROOM)
  g.translate(ROOM, ROOM)
  g.lineJoin = 'round'
  const put = (p: Piece) => g.drawImage(p.picture, -p.size / 2, -p.size / 2, p.size, p.size)
  const loose = pieces.filter((p) => at > p.when)
  for (const p of pieces)
    if (at <= p.when) {
      g.translate(p.at[0], p.at[1])
      put(p)
      g.translate(-p.at[0], -p.at[1])
    }
  if (glint > 0 && glint < 1) drawGlint(g, glint)

  const x = rolled(at)
  const shade = g.createRadialGradient(x + 0.6, R + 1.6, KNOB * 0.8, x + 0.6, R + 1.6, KNOB * 1.36)
  shade.addColorStop(0, 'rgb(16 6 36 / 0.62)')
  shade.addColorStop(1, 'rgb(16 6 36 / 0)')
  g.fillStyle = shade
  g.beginPath()
  outlinePath(g)
  g.fill()

  for (const p of loose) {
    const u = (at - p.when) / FLIGHT
    if (u >= 1) continue
    const gone = 1 - (1 - u) ** 2
    g.save()
    g.globalAlpha = 1 - smooth(0.5, 1, u)
    g.translate(p.at[0] + p.to[0] * gone, p.at[1] + p.to[1] * gone + 4 * u * u)
    g.rotate(p.spin * gone)
    const s = 1 + 0.16 * Math.sin(Math.PI * Math.min(1, u * 1.4)) - 0.3 * u * u
    g.scale(s, s)
    put(p)
    g.restore()
  }

  g.translate(x, R)
  const broken = clamp((at - BREAK[0]) / (BREAK[1] - BREAK[0]))
  if (broken > 0) drawGem(g)
  if (broken < 1) drawStone(g, (x - FROM) / KNOB, broken)
}

/** The pill itself, where the stone's shadow falls. */
function outlinePath(g: CanvasRenderingContext2D) {
  g.arc(R, R, R - 0.6, Math.PI / 2, 1.5 * Math.PI)
  g.arc(W - R, R, R - 0.6, 1.5 * Math.PI, 2.5 * Math.PI)
  g.closePath()
}

export interface GeodeSwitch {
  /** On or off from now on; `held` while there's a finger on it. */
  aim: (on: boolean, held: boolean) => void
  stop: () => void
}

/** Draws a switch on that canvas, and moves it. */
export function geodeSwitch(canvas: HTMLCanvasElement, on: boolean): GeodeSwitch {
  const scale = Math.min(3, devicePixelRatio || 1)
  canvas.width = Math.ceil((W + 2 * ROOM) * scale)
  canvas.height = Math.ceil((H + 2 * ROOM) * scale)
  const g = canvas.getContext('2d')!
  let at = on ? 1 : 0
  let goal = at
  let glint = 1
  /** it has been closed, not just touched: the crystals glint when it opens */
  let shut = false
  let frame = 0
  let last = 0
  const step = (now: number) => {
    const ms = clamp(now - last, 0, 50)
    last = now
    if (at !== goal) {
      at = at < goal ? Math.min(goal, at + ms / TIME) : Math.max(goal, at - ms / TIME)
      if (at < 0.5) shut = true
      if (at === 1 && shut) {
        shut = false
        glint = 0
      }
    } else glint = Math.min(1, glint + ms / GLINT)
    paint(g, scale, at, glint)
    frame = at !== goal || glint < 1 ? requestAnimationFrame(step) : 0
  }
  paint(g, scale, at, glint)
  return {
    aim(on, held) {
      const calm = reducedMotion()
      goal = Math.abs((on ? 1 : 0) - (held && !calm ? TOUCH : 0))
      if (at === goal) return
      glint = 1
      if (calm) {
        at = goal
        paint(g, scale, at, glint)
        move(canvas, [{ opacity: 0.2 }, { opacity: 1 }], 150)
        return
      }
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(step)
    },
    stop: () => cancelAnimationFrame(frame),
  }
}
