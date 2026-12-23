import { type Look, lookKey } from './avatar'
import { getKV, remove, setKV } from './db'
import { REACTION_KINDS, type ReactionKind } from './friend-data'
import { reducedMotion } from './motion'
import type { Stage } from './reel'
import { calm, meshOf } from './stills'

/*
 * The reactions of Friends, moving: the avatar of whoever reacts acts each one out (acts.ts). Live, each would need a
 * WebGL context of its own, so every one is drawn only once, all its pictures on a single sheet that the phone keeps,
 * and small canvases show them in turns. They're drawn picture by picture, never while the page moves.
 */

/** pixels of each picture: the largest are 115 points wide */
const SIZE = 240
/** part of the key they're kept with: a new number draws them all again (after a change in acts.ts or in the body) */
const VERSION = 1
/** how many the phone keeps: three avatars with all of them */
const KEEP = 42

const keyOf = (look: Look, kind: ReactionKind) => `${VERSION}:${kind}:${lookKey(look)}`
const loadActs = () => import('./acts')

/** One reaction by one avatar, ready to be shown. */
interface Strip {
  image: ImageBitmap
  columns: number
  steps: { cell: number; ms: number }[]
  still: number
}
/** The ones in use, and for a while the ones that just were. */
const strips = new Map<string, { strip: Promise<Strip | null>; users: number }>()

/** What the phone keeps of each: bytes, because Safari has lost pictures saved as such. */
interface Kept {
  type: string
  data: ArrayBuffer
}
/** the keys of the ones that are kept, the last one used at the end */
let kept: Promise<string[]> | undefined
const keptKeys = () => (kept ??= getKV<string[]>('stickers').then((k) => k ?? []))

async function save(key: string, picture: Blob) {
  await setKV<Kept>(`sticker:${key}`, { type: picture.type, data: await picture.arrayBuffer() })
  const all = await keptKeys()
  all.push(key)
  for (const old of all.splice(0, Math.max(0, all.length - KEEP))) void remove('kv', `sticker:${old}`)
  await setKV('stickers', all)
}
async function saved(key: string): Promise<Blob | undefined> {
  const have = await getKV<Kept>(`sticker:${key}`)
  if (!have) return
  const all = await keptKeys()
  const i = all.indexOf(key)
  if (i >= 0) all.push(...all.splice(i, 1))
  return new Blob([have.data], { type: have.type })
}

// ------------------------------------------------------------------ drawing them
interface Job {
  look: Look
  kind: ReactionKind
  done: Promise<Blob | null>
  end: (picture: Blob | null) => void
  /** somebody is looking at where it goes */
  now: boolean
}
const jobs = new Map<string, Job>()
let working = false
let stage: Stage | null = null
let rest: ReturnType<typeof setTimeout> | undefined

function order(look: Look, kind: ReactionKind, now: boolean): Promise<Blob | null> {
  const key = keyOf(look, kind)
  let job = jobs.get(key)
  if (!job) {
    let end: Job['end'] = () => {}
    const done = new Promise<Blob | null>((r) => (end = r))
    jobs.set(key, (job = { look, kind, done, end, now }))
  }
  job.now ||= now
  void work()
  return job.done
}

async function work() {
  if (working) return
  working = true
  clearTimeout(rest)
  await calm(true)
  let last = ''
  while (jobs.size) {
    // first what's on the screen, and there the avatar that's already built
    const [key, job] = [...jobs].sort(([, a], [, b]) => Number(b.now) - Number(a.now) || Number(lookKey(b.look) === last) - Number(lookKey(a.look) === last))[0]
    last = lookKey(job.look)
    const picture = await draw(job).catch(() => null)
    if (picture) await save(key, picture).catch(() => {})
    jobs.delete(key)
    job.end(picture)
  }
  working = false
  rest = setTimeout(() => {
    stage?.dispose()
    stage = null
  }, 4000)
}

/** Null when it can't be drawn: no WebGL, or its hair isn't on the phone yet and there's no connection. */
async function draw({ look, kind }: Job): Promise<Blob | null> {
  const [{ ACTS, planOf, viewOf }, { FOV, reelOf, stageOn }] = await Promise.all([loadActs(), import('./reel')])
  const { mesh, whole } = await meshOf(look)
  if (!whole) return null
  const act = ACTS[kind]
  const { whens } = planOf(act)
  const columns = Math.ceil(Math.sqrt(whens.length))
  const reel = reelOf(mesh, act.move, act.extra(look))
  for (let tries = 0; tries < 3; tries++) {
    const sheet = document.createElement('canvas')
    sheet.width = columns * SIZE
    sheet.height = Math.ceil(whens.length / columns) * SIZE
    const g = sheet.getContext('2d')!
    if (!stage) {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = SIZE
      stage = stageOn(canvas, true)
    }
    if (!stage) return null
    for (const [i, when] of whens.entries()) {
      await calm()
      stage.draw(reel, when, viewOf(act, reel.rig.scale, when, FOV))
      g.drawImage(stage.gl.canvas as HTMLCanvasElement, (i % columns) * SIZE, Math.floor(i / columns) * SIZE)
      await new Promise((r) => setTimeout(r))
    }
    // the phone took the context away (too many, or the app went to the background): there are empty pictures
    if (stage.gl.isContextLost()) {
      stage = null
      continue
    }
    return new Promise((r) => sheet.toBlob(r, 'image/webp', 0.9))
  }
  return null
}

async function strip(look: Look, kind: ReactionKind): Promise<Strip | null> {
  const picture = (await saved(keyOf(look, kind)).catch(() => undefined)) ?? (await order(look, kind, true))
  if (!picture) return null
  const { ACTS, planOf } = await loadActs()
  const image = await createImageBitmap(picture)
  return { image, columns: Math.round(image.width / SIZE), ...planOf(ACTS[kind]) }
}

/** Draws what this avatar doesn't have yet, after everything somebody is waiting for. */
export async function drawAhead(look: Look): Promise<void> {
  const have = new Set(await keptKeys().catch(() => []))
  for (const kind of REACTION_KINDS) if (!have.has(keyOf(look, kind))) void order(look, kind, false)
}

// ------------------------------------------------------------------ showing them
interface Show {
  g: CanvasRenderingContext2D
  strip: Strip
  step: number
  until: number
  seen: boolean
}
const shows = new Map<Element, Show>()
let timer: ReturnType<typeof setTimeout> | undefined

function paint({ g, strip: { image, columns } }: Show, cell: number) {
  const { width, height } = g.canvas
  g.clearRect(0, 0, width, height)
  g.drawImage(image, (cell % columns) * SIZE, Math.floor(cell / columns) * SIZE, SIZE, SIZE, 0, 0, width, height)
}
/** Changes the pictures whose time is over, and sleeps until the next one's is. */
function tick() {
  clearTimeout(timer)
  const now = performance.now()
  let soon = Infinity
  for (const s of shows.values()) {
    if (!s.seen) continue
    if (now >= s.until - 4) {
      s.step = (s.step + 1) % s.strip.steps.length
      const { cell, ms } = s.strip.steps[s.step]
      paint(s, cell)
      s.until = (now - s.until > 120 ? now : s.until) + ms
    }
    soon = Math.min(soon, s.until)
  }
  if (soon < Infinity) timer = setTimeout(() => requestAnimationFrame(tick), Math.max(0, soon - performance.now() - 8))
}
const eyes =
  typeof IntersectionObserver === 'undefined'
    ? null
    : new IntersectionObserver((all) => {
        for (const { target, isIntersecting } of all) {
          const s = shows.get(target)
          if (s) s.seen = isIntersecting
        }
        tick()
      })

/**
 * A reaction on a canvas, moving while it's on the screen (or still, for who wants no movement). `on` says that there's
 * something to see, or that there won't be. Returns how to stop.
 */
export function playSticker(canvas: HTMLCanvasElement, look: Look, kind: ReactionKind, on: (there: boolean) => void): () => void {
  const key = keyOf(look, kind)
  const own = strips.get(key) ?? { strip: strip(look, kind).catch(() => null), users: 0 }
  strips.set(key, own)
  own.users++
  let gone = false
  void own.strip.then((strip) => {
    if (!strip && strips.get(key) === own) strips.delete(key)
    if (gone) return
    const g = strip && canvas.getContext('2d')
    if (!g) return on(false)
    canvas.width = canvas.height = Math.min(SIZE * 1.5, Math.round((canvas.clientWidth || 48) * Math.min(3, devicePixelRatio || 1)))
    g.imageSmoothingQuality = 'high'
    const s: Show = { g, strip, step: -1, until: 0, seen: !eyes }
    paint(s, reducedMotion() ? strip.still : strip.steps[0].cell)
    on(true)
    if (reducedMotion()) return
    shows.set(canvas, s)
    if (eyes) eyes.observe(canvas)
    else tick()
  })
  return () => {
    gone = true
    shows.delete(canvas)
    eyes?.unobserve(canvas)
    own.users--
    setTimeout(() => {
      if (own.users || strips.get(key) !== own) return
      strips.delete(key)
      void own.strip.then((s) => s?.image.close())
    }, 8000)
  }
}
