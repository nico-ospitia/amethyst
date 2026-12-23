import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { bodyAnimator } from '../components/body3d'
import { CARD, type CardAnim, CARD_W, type CardData, cardFonts, cardTheme, drawCardBase, drawCardInfo, easeOutCubic, FLOOR, span } from './share-card'

/*
 * The share video: the workout card (share-card.ts), in either size, for 8 seconds. The body starts untrained
 * and pumps up into the workout while the worked muscles glow and the numbers count up; then what the
 * volume weighs slides in and the records land with a gold flash and confetti. It ends on the same picture
 * as the share image, facing front after one full turn. When friends were there, everybody grows and then jumps,
 * arm in arm (team.ts), instead of turning around.
 *
 * Made with WebCodecs (H.264 in an MP4, faster than real time) where the browser has it, otherwise
 * recorded in real time with MediaRecorder (MP4 or WebM, whichever the browser makes).
 */

export const VIDEO_SECONDS = 8
const FPS = 30
const FRAMES = VIDEO_SECONDS * FPS
const BITRATE = 6_000_000

export interface WorkoutVideo {
  blob: Blob
  ext: 'mp4' | 'webm'
}

const easeOutBack = (x: number) => 1 + 2.70158 * Math.pow(x - 1, 3) + 1.70158 * Math.pow(x - 1, 2)
const easeInOutSine = (x: number) => -(Math.cos(Math.PI * Math.min(1, Math.max(0, x))) - 1) / 2
const smooth = (a: number, b: number, x: number) => {
  const t = span(x, a, b)
  return t * t * (3 - 2 * t)
}

/** When the records land, in seconds. */
const RECORDS_AT = 3.05

/** Where everything is at `t` seconds. */
function timeline(t: number): { amount: number; grown: number; angle: number; glow: number; card: CardAnim } {
  const grow = span(t, 0.35, 2.35)
  return {
    // several bodies grow without the overshoot
    grown: easeOutCubic(grow),
    // a little overshoot, like a pump, then it settles
    amount: grow >= 1 ? 1 : easeOutBack(grow),
    angle: 0.5 + 2 * Math.PI * easeInOutSine(t / VIDEO_SECONDS),
    // rises with the pump, beats like a heart through most of the turn, then fades before the end
    glow: smooth(0.35, 1.2, t) * (1 - smooth(5.6, 7.2, t)) * (0.8 + 0.2 * Math.cos(2 * Math.PI * 1.6 * (t - 1.2))),
    card: {
      tiles: [0, 1, 2, 3].map((i) => span(t, 0.15 + i * 0.1, 0.65 + i * 0.1)),
      count: easeOutCubic(grow),
      equiv: span(t, 2.45, 3.25),
      records: span(t, RECORDS_AT, RECORDS_AT + 0.45),
      sweep: span(t, RECORDS_AT, RECORDS_AT + 0.8),
    },
  }
}

/** A small seeded random generator, so the confetti falls the same way every time. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let r = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

/** Confetti bursting out of the Records tile, as a function of time (no state, so any frame can be drawn). */
function confetti(x0: number, y0: number, bottom: number, colors: string[]) {
  const rnd = mulberry32(20)
  const g = 2300
  const bits = Array.from({ length: 110 }, () => {
    const dir = -Math.PI / 2 - 0.35 + (rnd() - 0.5) * 1.6
    const speed = 1500 + rnd() * 1300
    return {
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      k: 1.3 + rnd() * 0.7,
      w: 16 + rnd() * 14,
      h: 9 + rnd() * 6,
      rot: rnd() * Math.PI,
      spin: (rnd() - 0.5) * 14,
      flip: 6 + rnd() * 9,
      color: colors[Math.floor(rnd() * colors.length)],
      delay: rnd() * 0.12,
      life: 2.4 + rnd() * 0.9,
    }
  })
  return (ctx: CanvasRenderingContext2D, t: number) => {
    for (const b of bits) {
      const s = t - RECORDS_AT - b.delay
      if (s <= 0 || s > b.life) continue
      // drag and gravity, solved exactly
      const e = (1 - Math.exp(-b.k * s)) / b.k
      const x = x0 + b.vx * e
      const y = y0 + (g / b.k) * s + (b.vy - g / b.k) * e
      if (y > bottom + 40) continue
      ctx.save()
      ctx.globalAlpha = Math.min(1, (b.life - s) / 0.5)
      ctx.translate(x, y)
      ctx.rotate(b.rot + b.spin * s)
      ctx.scale(1, Math.cos(b.flip * s))
      ctx.fillStyle = b.color
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h)
      ctx.restore()
    }
  }
}

const aborted = () => new DOMException('Aborted', 'AbortError')
const breathe = (ms = 0) => new Promise((r) => setTimeout(r, ms))

/** Make the video of a workout. `onProgress` gets 0–1; `signal` stops it (rejects with an AbortError). */
export async function makeWorkoutVideo(d: CardData, onProgress: (p: number) => void, signal?: AbortSignal): Promise<WorkoutVideo> {
  await cardFonts()
  // what doesn't move is drawn once
  const base = document.createElement('canvas')
  base.width = CARD_W
  base.height = CARD[d.size].h
  const at = drawCardBase(base.getContext('2d')!, d)
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W
  canvas.height = CARD[d.size].h
  const ctx = canvas.getContext('2d', { alpha: false })!
  const team = d.mates?.looks.length
    ? await import('./team').then(({ teamAnimator }) => teamAnimator([d.look, ...d.mates!.looks], d.work, at.bodyW, at.bodyH, FLOOR, VIDEO_SECONDS)).catch(() => null)
    : null
  const body = team ? null : await bodyAnimator(d.work, d.look, at.bodyW, at.bodyH).catch(() => null)
  const tw = (CARD_W - 144 - 3 * 20) / 4
  const burst = d.records.length ? confetti(72 + 3 * (tw + 20) + tw / 2, CARD[d.size].stats + 30, canvas.height, cardTheme(d.bg).confetti) : null
  const paint = (t: number) => {
    const s = timeline(t)
    ctx.drawImage(base, 0, 0)
    if (team) ctx.drawImage(team.frame(t, s.grown, s.glow), at.bodyX, at.bodyTop)
    else if (body) ctx.drawImage(body.frame(s.amount, s.angle, s.glow), at.bodyX, at.bodyTop)
    drawCardInfo(ctx, d, s.card)
    burst?.(ctx, t)
  }
  try {
    if (signal?.aborted) throw aborted()
    const config = await h264(canvas)
    return config ? await encode(canvas, paint, config, onProgress, signal) : await record(canvas, paint, onProgress, signal)
  } finally {
    team?.dispose()
    body?.dispose()
  }
}

/** The best H.264 profile this browser can encode at the size of the card, if it has WebCodecs. */
async function h264({ width, height }: HTMLCanvasElement): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.420028']) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate: BITRATE, framerate: FPS, avc: { format: 'avc' } }
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config
    } catch {
      // try the next profile
    }
  }
  return null
}

/** Frame by frame with WebCodecs, as fast as the phone can go. */
async function encode(canvas: HTMLCanvasElement, paint: (t: number) => void, config: VideoEncoderConfig, onProgress: (p: number) => void, signal?: AbortSignal): Promise<WorkoutVideo> {
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: canvas.width, height: canvas.height, frameRate: FPS },
    fastStart: 'in-memory',
  })
  const failure: { error?: Error } = {}
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (failure.error = e),
  })
  encoder.configure(config)
  try {
    for (let i = 0; i < FRAMES; i++) {
      if (signal?.aborted) throw aborted()
      if (failure.error) throw failure.error
      paint(i / FPS)
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) })
      encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 })
      frame.close()
      onProgress((i + 1) / FRAMES)
      // let the encoder catch up, and the page update the progress
      while (encoder.encodeQueueSize > 4) await breathe(4)
      await breathe()
    }
    await encoder.flush()
    if (failure.error) throw failure.error
    muxer.finalize()
    return { blob: new Blob([muxer.target.buffer], { type: 'video/mp4' }), ext: 'mp4' }
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}

/** Without WebCodecs: play the animation in real time and record the canvas. */
async function record(canvas: HTMLCanvasElement, paint: (t: number) => void, onProgress: (p: number) => void, signal?: AbortSignal): Promise<WorkoutVideo> {
  const type = typeof MediaRecorder === 'undefined' ? undefined : ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t))
  if (!type || !canvas.captureStream) throw new Error('This browser cannot make videos')
  paint(0)
  const stream = canvas.captureStream(FPS)
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: BITRATE })
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const stopped = new Promise<void>((resolve, reject) => {
    rec.onstop = () => resolve()
    rec.onerror = () => reject(new Error('Recording failed'))
  })
  rec.start(250)
  const t0 = performance.now()
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000
      if (signal?.aborted || t >= VIDEO_SECONDS) return resolve()
      paint(t)
      onProgress(t / VIDEO_SECONDS)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  // hold the last frame for a moment so it isn't cut short
  paint(VIDEO_SECONDS)
  await breathe(120)
  rec.stop()
  stream.getTracks().forEach((t) => t.stop())
  await stopped
  if (signal?.aborted) throw aborted()
  onProgress(1)
  const mime = type.split(';')[0]
  return { blob: new Blob(chunks, { type: mime }), ext: mime === 'video/mp4' ? 'mp4' : 'webm' }
}
