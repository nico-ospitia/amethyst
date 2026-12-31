import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { type Look, lookKey } from '../lib/avatar'
import { looksKey, type MuscleLooks, regionScales, vertexLevels } from '../lib/body3d'
import { breathe, buildMesh, cameraOf, draw, type Framing, free, type GLState, type Mesh, onLost, setup, upload, uploadShape, uploadStance, uploadStatic } from '../lib/body-gl'
import { type Hit, hitPoint, muscleLevels, pickMuscle, project, type Spot, spotsOf } from '../lib/body-pick'
import { bodyAt, type Finale } from '../lib/finale'
import type { HairStyle } from '../lib/hair'
import { tr } from '../lib/i18n'
import { clamp, reducedMotion } from '../lib/motion'
import type { Stance } from '../lib/stance'

/*
 * The 3D body on the screen (body-gl.ts draws it): drag to turn it, tap a muscle to light it up and read about it,
 * slow turntable when idle (unless the phone asks for reduced motion). Its still pictures, and the frames of the
 * share video, come from here too.
 */

/** How it stands when it's `alive`: comes with all the poses, so only then. */
const stances = () => import('../lib/stance')

/**
 * The body drawn once into an offscreen canvas of `w` × `h` pixels (for the share image). `amount` as in regionScales;
 * with `looks`, the body as its muscles are now instead of the workout, and `alive`, as it stands on Home.
 */
export async function renderBodySnapshot(
  work: Map<string, number>,
  look: Look,
  w: number,
  h: number,
  angle = 0.5,
  amount = 1,
  looks?: MuscleLooks,
  framing: Framing = 'body',
  alive = false,
): Promise<HTMLCanvasElement | null> {
  const mesh = await buildMesh(look)
  const stance = alive && looks ? await (await stances()).stanceOf(mesh, looks) : null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const st = setup(canvas, true)
  if (!st) return null
  if (stance) uploadStance(st, mesh, looks!, stance)
  else upload(st, mesh, work, amount, looks)
  draw(st, angle, true, framing)
  // the phone took the context away: the picture is empty
  return st.gl.isContextLost() ? null : canvas
}

/**
 * The body frame by frame, for the share video: `frame(amount, angle, glow)` grows it from untrained (0) to
 * the whole workout (1), turns it and lights up the worked muscles (glow 0–1). The camera stays framed for the
 * finished body, so it visibly grows. Call `dispose()` at the end to free the WebGL context.
 */
export async function bodyAnimator(work: Map<string, number>, look: Look, w: number, h: number) {
  const mesh = await buildMesh(look)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const st = setup(canvas, true)
  if (!st) return null
  uploadStatic(st, mesh, vertexLevels(mesh.body, work))
  uploadShape(st, regionScales(work))
  const fit = { height: st.height, width: st.width }
  let shape = 1
  return {
    frame(amount: number, angle: number, glow: number): HTMLCanvasElement {
      if (amount !== shape) {
        uploadShape(st, regionScales(work, amount))
        shape = amount
      }
      st.height = fit.height
      st.width = fit.width
      st.glow = glow
      draw(st, angle, true)
      return canvas
    },
    dispose() {
      free(st.gl)
    },
  }
}

/** Where the body on a card faces: its still picture, and the live one that takes its place when it's touched. */
const CARD_ANGLE = 0.5

/** A still picture of the body for a card (Body3D's `poster`), as a PNG data URL. The WebGL context is freed right away. */
export async function bodyPoster(work: Map<string, number>, look: Look, w: number, h: number, o: { looks?: MuscleLooks; angle?: number; amount?: number; alive?: boolean } = {}): Promise<string | null> {
  const canvas = await renderBodySnapshot(work, look, w, h, o.angle ?? CARD_ANGLE, o.amount, o.looks, 'card', o.alive)
  if (!canvas) return null
  try {
    return canvas.toDataURL('image/png')
  } finally {
    const gl = canvas.getContext('webgl')
    if (gl) free(gl)
  }
}

export interface HeadShots {
  /** square, in pixels */
  size: number
  /** the body under the head, as in regionScales (the head gets smaller as the body grows) */
  work: Map<string, number>
  amount: number
  /** default: nearly from the side, so a ponytail shows */
  angle?: number
  signal?: AbortSignal
}

/**
 * Close-ups of the head wearing each of `styles`, one WebGL context for all of them, as PNG data URLs.
 * `onEach` gets them as they're made; stops early when `signal` aborts.
 */
export async function hairThumbnails(look: Look, styles: readonly HairStyle[], o: HeadShots, onEach: (style: HairStyle, url: string) => void): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = o.size
  canvas.height = o.size
  const st = setup(canvas, true)
  if (!st) return
  try {
    for (const style of styles) {
      const mesh = await buildMesh({ ...look, hair: style })
      if (o.signal?.aborted) return
      upload(st, mesh, o.work, o.amount)
      draw(st, o.angle ?? 0.95, true, 'head')
      const url = canvas.toDataURL('image/png')
      // the phone took the context away: the picture is empty
      if (st.gl.isContextLost()) return
      onEach(style, url)
      // let the page breathe between pictures
      await new Promise((r) => setTimeout(r, 0))
    }
  } finally {
    free(st.gl)
  }
}

/** Where some muscles are in the picture now, at the left and at the right of the body. */
export type Where = (muscles: string[]) => [Spot | null, Spot | null]

/** What stands in for the body until it's drawn: the same body from the same side. */
export interface First {
  /** as big as the body, or a small one */
  pic: HTMLCanvasElement | string
  angle: number
}

/** How long after its picture the body takes its place, and, for the one who breathes, between two frames of it (ms). */
const WAKE = 450
const FRAME = 30

/** How long a touch can last and still be a tap (ms), and how far it can go (px). */
const TAP = 500
const SLOP = 7

/**
 * The body, bulked up where `work` (sets per muscle) says, wearing `look`. Drag to turn it.
 * `amount` (0–1) grows it only part of the way, like regionScales. With `looks`, the body as its muscles are now.
 * With `finale`, it grows into the workout as you watch, once.
 * With `tip`, tapping a muscle lights it up and shows what `tip` says about it in a bubble, which follows it as it turns.
 * With `poster`, that picture (bodyPoster) stands in for it until it's touched, and it doesn't turn by itself. If it's
 * also `alive`, it stands like somebody alive, and takes the place of its picture by itself to breathe (stance.ts).
 * With `first`, that picture is there until the body is, which waits for it to get to its place (flight.ts).
 * `onTap`, in place of `tip`, gets a tap anywhere. `onTurn` is told when a finger starts to turn it, and `onStill` when
 * it's drawn and each time it stops turning, with how to find the muscles in the picture (null: there's no 3D).
 */
export function Body3D(props: {
  work: Map<string, number>
  look: Look
  label: string
  amount?: number
  looks?: MuscleLooks
  finale?: Finale | null
  tip?: (muscle: string) => ComponentChildren
  poster?: string | null
  alive?: boolean
  first?: First | null
  /** what it's called when it flies from one page to another */
  photo?: string
  onTap?: () => void
  onTurn?: () => void
  onStill?: (where: Where | null) => void
}) {
  const latest = useRef(props)
  latest.current = props
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const st = useRef<GLState | null>(null)
  const card = props.poster !== undefined
  const framing: Framing = card ? 'card' : 'body'
  const angle = useRef(props.first?.angle ?? (card ? CARD_ANGLE : 0.35))
  /** the finale is on: the size of the finished body, which the camera keeps, and how much of it is drawn now */
  const growing = useRef<{ height: number; width: number; amount: number } | null>(null)
  /** the muscle under the finger, where it was touched and how lit it is */
  const pick = useRef<{ hit: Hit | null; light: number; at: number }>({ hit: null, light: 0, at: 0 })
  const [muscle, setMuscle] = useState<string | null>(null)
  /** a tap that came before the body was ready */
  const early = useRef<[number, number] | null>(null)
  /** the body `onStill` was told about: it doesn't move when only its muscles change */
  const told = useRef<Mesh | null>(null)
  /** something changed since the last frame */
  const dirty = useRef(true)
  /** when it may go on turning by itself */
  const idleUntil = useRef(0)
  const dragging = useRef(false)
  const [live, setLive] = useState((!card && !props.first) || !!props.onStill)
  /** it's breathing by itself */
  const breathes = props.alive && !reducedMotion()
  const wakes = props.poster ? breathes : !!props.first
  useEffect(() => {
    if (!wakes) return
    const t = setTimeout(setLive, WAKE, true)
    return () => clearTimeout(t)
  }, [wakes])
  const [failed, setFailed] = useState<string | null>(null)
  const fail = (why: string) => {
    setFailed(why)
    latest.current.onStill?.(null)
  }
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)
  /** a new canvas when the phone took the last one's context away */
  const [round, setRound] = useState(0)
  const workKey = [...props.work].map(([k, v]) => `${k}:${v}`).join() + looksKey(props.looks)
  const key = lookKey(props.look)

  // start WebGL
  useEffect(() => {
    const cv = canvas.current
    if (!live || !cv) return
    let s: GLState | null = null
    try {
      s = setup(cv, false, breathes)
    } catch {
      s = null
    }
    if (!s) {
      fail(tr("This phone can't draw 3D right now."))
      return
    }
    st.current = s
    setReady(true)
    const stop = onLost(cv, () => {
      pick.current = { hit: null, light: 0, at: 0 }
      setMuscle(null)
      setRound((r) => r + 1)
    })
    return () => {
      stop()
      if (st.current) free(st.current.gl)
      st.current = null
    }
  }, [live, round])

  /** The camera now, for what's in the picture. */
  const camera = (s: GLState, el: HTMLElement) => cameraOf(s, angle.current, el.clientWidth / Math.max(1, el.clientHeight), framing)
  const still = () => {
    const s = st.current
    const el = box.current
    if (!s?.mesh || !el) return
    const { body, look } = s.mesh
    const cam = camera(s, el)
    latest.current.onStill?.((muscles) => spotsOf(body, look.sex, s.shape, cam, muscles))
  }
  const tap = (x: number, y: number) => {
    const s = st.current
    const el = box.current
    const p = latest.current
    if (p.onTap) {
      // drawn again in the frame that's kept while the next page comes
      dirty.current = true
      return p.onTap()
    }
    if (!el || !p.tip) return
    if (!s?.mesh) {
      early.current = [x, y]
      return
    }
    const { clientWidth: w, clientHeight: h } = el
    const { body, look } = s.mesh
    const cam = camera(s, el)
    const got = pickMuscle(body, look.sex, s.shape, cam, x, y, w, h)
    if (!got || got.muscle === muscleNow.current) return setMuscle(null)
    s.gl.bindBuffer(s.gl.ARRAY_BUFFER, s.lit)
    s.gl.bufferData(s.gl.ARRAY_BUFFER, muscleLevels(body, look.sex, got.muscle), s.gl.DYNAMIC_DRAW)
    pick.current = { hit: got.hit, light: Math.min(pick.current.light, 0.35), at: performance.now() }
    setMuscle(got.muscle)
  }
  const muscleNow = useRef(muscle)
  muscleNow.current = muscle
  dirty.current = true

  // a tap anywhere else puts the bubble away
  useEffect(() => {
    if (!muscle) return
    const away = (e: Event) => box.current?.contains(e.target as Node) || setMuscle(null)
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [muscle])

  // reshape when the workout, the body or its look changes (the newest wins if a hairstyle is still loading)
  useEffect(() => {
    if (!ready) return
    let alive = true
    const reshape = (mesh: Mesh, stance?: Stance) => {
      const s = st.current
      if (!alive || !s) return
      if (stance) uploadStance(s, mesh, props.looks!, stance)
      else upload(s, mesh, props.work, props.amount ?? 1, props.looks)
      if (props.finale && !props.finale.over) {
        growing.current = { height: s.height, width: s.width, amount: 1 }
        props.finale.start()
      } else draw(s, angle.current, false, framing)
      dirty.current = true
      setShown(true)
      if (told.current !== mesh) still()
      told.current = mesh
      if (early.current) tap(...early.current)
      early.current = null
    }
    const have = st.current?.mesh
    const same = have && lookKey(have.look) === key
    if (same && !props.alive) reshape(have)
    else
      Promise.resolve(same ? have : buildMesh(props.look))
        .then(async (mesh) => reshape(mesh, props.alive && props.looks ? await (await stances()).stanceOf(mesh, props.looks) : undefined))
        .catch(() => alive && fail(tr("Couldn't load the 3D body.")))
    return () => {
      alive = false
    }
  }, [ready, round, workKey, key, props.amount])

  // drag it to turn it, tap a muscle
  useEffect(() => {
    const el = box.current!
    let down: { x: number; y: number; t: number; id: number } | null = null
    let lastX = 0
    let held = 0
    const start = (e: PointerEvent) => {
      if (!e.isPrimary) return
      dragging.current = false
      // its picture gives way to the real one as soon as a finger lands on it, unless that may be a tap to leave
      if (latest.current.onTap) held = window.setTimeout(setLive, 110, true)
      else setLive(true)
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId }
      lastX = e.clientX
      el.setPointerCapture(e.pointerId)
      idleUntil.current = Infinity
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== down?.id) return
      if (!dragging.current) {
        if (Math.abs(e.clientX - down.x) < SLOP) return
        dragging.current = true
        lastX = e.clientX
        setLive(true)
        latest.current.onTurn?.()
      }
      angle.current += (e.clientX - lastX) * 0.012
      lastX = e.clientX
      dirty.current = true
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== down?.id) return
      clearTimeout(held)
      if (dragging.current) still()
      const tapped = !dragging.current && Math.hypot(e.clientX - down.x, e.clientY - down.y) < SLOP && e.timeStamp - down.t < TAP
      down = null
      dragging.current = false
      idleUntil.current = performance.now() + 2500
      if (e.type === 'pointerup' && tapped && !growing.current) {
        const r = el.getBoundingClientRect()
        tap(e.clientX - r.left, e.clientY - r.top)
      }
    }
    el.addEventListener('pointerdown', start)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
    return () => {
      clearTimeout(held)
      el.removeEventListener('pointerdown', start)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
    }
  }, [])

  // turntable, and the bubble that follows its muscle
  useEffect(() => {
    if (!ready) return
    const el = box.current!
    const calm = reducedMotion()
    let raf = 0
    let visible = true
    let last = performance.now()
    let size = 0
    /** how long it has been breathing (s), and when it was last drawn */
    let lived = 0
    let drawn = 0
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(t - last, 64)
      last = t
      const s = st.current
      if (!s?.mesh || !visible) return
      const p = pick.current
      const on = muscleNow.current != null
      const idle = t > idleUntil.current && !on
      const g = growing.current
      if (g && latest.current.finale) {
        const at = bodyAt(latest.current.finale.t)
        if (at.amount !== g.amount) {
          uploadShape(s, regionScales(latest.current.work, at.amount))
          Object.assign(s, { height: g.height, width: g.width })
          g.amount = at.amount
        }
        s.glow = at.glow
        if (idle) angle.current = at.angle
        if (latest.current.finale.over) growing.current = null
        dirty.current = true
      } else if (!calm && !card && idle) {
        angle.current += dt * 0.00045
        dirty.current = true
      }
      // half of the frames are enough to breathe, and none under a sheet: then it goes on from there
      const since = t - drawn
      if (s.life && since > FRAME && !document.querySelector('[aria-modal="true"]')) {
        lived += (since < 100 ? since : FRAME) / 1000
        drawn = t
        breathe(s.life, lived)
        dirty.current = true
      }
      // the light comes on fast, breathes while the bubble is open and goes out
      if (on || p.light) {
        p.light += ((on ? 1 : 0) - p.light) * (1 - Math.exp(-dt / 55))
        if (!on && p.light < 0.02) p.light = 0
        s.light = p.light * (calm ? 1 : 0.88 + 0.12 * Math.cos((t - p.at) / 420))
        dirty.current = true
      }
      const fits = el.clientWidth * 10_000 + el.clientHeight
      if (fits !== size) dirty.current = true
      size = fits
      if (!dirty.current) return
      dirty.current = false
      draw(s, angle.current, false, framing)
      if (!on || !p.hit || !bubble.current) return
      follow(bubble.current, el, project(camera(s, el), hitPoint(s.shape, s.mesh.body.tris, p.hit)))
    }
    raf = requestAnimationFrame(frame)
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      dirty.current = true
    })
    io.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [ready])

  return (
    <div ref={box} class={`body3d ${card ? 'on-card' : ''}`} data-photo={props.photo}>
      {card && !shown && props.poster && <img src={props.poster} alt="" draggable={false} />}
      {!shown && props.first && <FirstPicture pic={props.first.pic} />}
      {live && <canvas key={round} ref={canvas} role="img" aria-label={props.label} />}
      {!shown && !failed && !card && !props.first && <p class="body3d-msg muted small-text">{tr('Loading the 3D body…')}</p>}
      {failed && !card && !props.first && <p class="body3d-msg muted small-text">{failed}</p>}
      {muscle && props.tip && (
        <div ref={bubble} class="muscle-tip" key={muscle}>
          <div role="status">{props.tip(muscle)}</div>
        </div>
      )}
    </div>
  )
}

/** That picture as it is: a canvas goes in by hand. */
const FirstPicture = ({ pic }: { pic: First['pic'] }) =>
  typeof pic === 'string' ? <img class="body3d-first small" src={pic} alt="" draggable={false} /> : <span class="body3d-first" ref={(el) => void el?.replaceChildren(pic)} />

/** Puts the bubble's pin at `at` (0–1 of the picture), with the bubble over it, or under it when there's no room above. */
function follow(tip: HTMLElement, el: HTMLElement, at: [number, number]) {
  const [w, h] = [el.clientWidth, el.clientHeight]
  const [x, y] = [clamp(at[0]) * w, clamp(at[1]) * h]
  const said = tip.firstElementChild as HTMLElement
  const r = el.getBoundingClientRect()
  const wide = said.offsetWidth
  // inside the screen, and the pin never past its corners
  const left = clamp(r.left + x - wide / 2, 12, innerWidth - 12 - wide) - r.left - x
  tip.classList.toggle('below', r.top + y - said.offsetHeight - 24 < 60)
  tip.style.transform = `translate(${x}px, ${y}px)`
  tip.style.setProperty('--tl', `${clamp(left, 22 - wide, -22)}px`)
}
