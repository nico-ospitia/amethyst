import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { lookKey, lookOf } from '../lib/avatar'
import { onLost } from '../lib/body-gl'
import { exName } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { move as play, reducedMotion } from '../lib/motion'
import { loadMoves, moveOf } from '../lib/moves'
import type { Reel, Stage, View } from '../lib/reel'
import { askStill, meshOf, moveShot, savedStill, type Shot, stillNow } from '../lib/stills'
import { settings } from '../lib/state'
import { type Tempo, tempoOf } from '../lib/tempo'
import type { Exercise } from '../lib/types'

/*
 * The exercises without a photo, done by the 3D body: a still picture in the lists (stills.ts) and the body moving on
 * the exercise's page and in the preview. The engine (reel.ts) is only loaded when one is first seen.
 */

/** The width of the picture over its height. */
const SHAPE = 4 / 3
/** How far a finger goes before it turns the body (px), and how much it turns with each pixel. */
const SLOP = 7
const TURN = 0.012

/** A finger that goes sideways turns what's in 3D. `turned`: the tap that comes after it is only the end of the turn. */
export function useTurn(turn: (by: number) => void) {
  const drag = useRef<{ id: number; from: number; x: number; on: boolean } | null>(null)
  const turned = useRef(false)
  const end = () => void (drag.current = null)
  const finger = {
    onPointerDown: (e: PointerEvent) => {
      turned.current = false
      if (e.isPrimary) drag.current = { id: e.pointerId, from: e.clientX, x: e.clientX, on: false }
    },
    onPointerMove: (e: PointerEvent) => {
      const d = drag.current
      if (!d || e.pointerId !== d.id) return
      if (!d.on) {
        if (Math.abs(e.clientX - d.from) < SLOP) return
        d.on = turned.current = true
        d.x = e.clientX
        ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
      }
      turn((e.clientX - d.x) * TURN)
      d.x = e.clientX
    },
    onPointerUp: end,
    onPointerCancel: end,
  }
  return { finger, turned }
}

/** What's being shown, for the frame loop and the finger. */
interface Show {
  reel: Reel
  stage: Stage
  tempo: Tempo
  view: (angle: number) => View
  /** what the finger has turned it, and where it's seen from without it */
  angle: number
  seconds: number
  /** the pose on the screen */
  pose: number
  /** something changed since the last frame */
  dirty: boolean
}

/**
 * The body doing an exercise, there and back between its start and its end. Drag to turn it, tap to pause. With
 * reduced motion it starts paused and a tap fades to the next position. Until it's ready, its still picture is there,
 * out of focus. `big` as in PhotoPlayer.
 */
export function MovePlayer({ ex, big }: { ex: Exercise; big?: boolean }) {
  const id = moveOf(ex)!
  const look = lookOf(settings.value)
  const calm = reducedMotion()
  const canvas = useRef<HTMLCanvasElement>(null)
  const ghost = useRef<HTMLCanvasElement>(null)
  const show = useRef<Show | null>(null)
  const [poster, setPoster] = useState(() => stillNow(id))
  const [paused, setPaused] = useState(calm)
  const running = useRef(!paused)
  running.current = !paused
  /** the names of its two ends, once it's on the screen: none for what goes around */
  const [ends, setEnds] = useState<string[] | null>(null)
  const [second, setSecond] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  /** a new canvas when the phone took the last one's context away */
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (!poster) void savedStill(moveShot(id)).then((s) => s && setPoster(s.url))
  }, [id])

  useEffect(() => {
    const cv = canvas.current!
    let alive = true
    let raf = 0
    let stage: Stage | null = null
    let io: IntersectionObserver | null = null
    let stop: (() => void) | undefined
    const start = async () => {
      const [{ frameUp, reelOf, stageOn, STEPS }, moves, { mesh }] = await Promise.all([import('../lib/reel'), loadMoves(), meshOf(look)])
      if (!alive) return
      const move = moves[id]
      const reel = reelOf(mesh, move)
      // the picture has to fit all of it. Its poses are worked out a few at a time, so nothing else waits for them
      const poses = Array.from({ length: reel.last * 3 + 1 }, (_, i) => i / 3)
      let since = performance.now()
      for (const p of poses) {
        reel.frame(Math.round(p * STEPS))
        if (performance.now() - since < 8) continue
        await new Promise((r) => setTimeout(r))
        if (!alive) return
        since = performance.now()
      }
      stage = stageOn(cv)
      if (!stage) return setFailed(tr("This phone can't draw 3D right now."))
      stop = onLost(cv, () => setRound((r) => r + 1))
      const was = show.current
      const s: Show = (show.current = {
        reel,
        stage,
        tempo: tempoOf(move, reel.keys),
        view: frameUp(reel, poses, SHAPE),
        angle: was?.angle ?? ((move.cam ?? 60) * Math.PI) / 180,
        seconds: was?.seconds ?? 0,
        pose: was?.pose ?? 0,
        dirty: true,
      })
      setEnds(move.loop ? [] : [tr('Start'), move.hold ? tr('Hold') : tr('End')])
      let visible = true
      let size = 0
      let last = performance.now()
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame)
        const dt = Math.min(now - last, 64)
        last = now
        if (!visible) return
        if (running.current && !calm) {
          s.seconds += dt / 1000
          s.pose = s.tempo.at(s.seconds)
          s.dirty = true
        }
        const fits = cv.clientWidth * 10_000 + cv.clientHeight
        if (s.dirty || fits !== size) paint(cv, s)
        size = fits
        setSecond(s.pose > reel.last / 2)
      }
      raf = requestAnimationFrame(frame)
      io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
      io.observe(cv)
    }
    start().catch(() => alive && setFailed(tr("Couldn't load the 3D body.")))
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      io?.disconnect()
      stop?.()
      stage?.dispose()
    }
  }, [id, lookKey(look), round])

  /** Fades to the next position. */
  const next = (s: Show) => {
    const cv = canvas.current!
    const old = ghost.current!
    paint(cv, s)
    old.width = cv.width
    old.height = cv.height
    old.getContext('2d')!.drawImage(cv, 0, 0)
    // a loop ends where it starts
    s.pose = (Math.round(s.pose) + 1) % (s.reel.move.loop ? s.reel.last : s.reel.last + 1)
    paint(cv, s)
    play(old, [{ opacity: 1 }, { opacity: 0 }], 250, 'linear')
    play(cv, [{ opacity: 0 }, { opacity: 1 }], 250, 'linear')
  }

  const { finger, turned } = useTurn((by) => {
    const s = show.current
    if (!s) return
    s.angle += by
    s.dirty = true
  })
  const at = !ends?.length ? '' : `, ${second ? (ends[1] === tr('End') ? tr('end position') : tr('hold position')) : tr('start position')}`
  return (
    <button
      class={`player in-3d ${paused ? 'paused' : ''}`}
      data-photo={big ? ex.id : undefined}
      aria-label={`${exName(ex, settings.value.lang)}: ${tr('3D figure')}${paused ? at : ''}. ${paused ? tr('Tap to play') : tr('Tap to pause')}`}
      {...finger}
      onClick={() => {
        // the end of a turn isn't a tap
        if (turned.current) return void (turned.current = false)
        if (!calm) return setPaused((p) => !p)
        if (show.current) next(show.current)
      }}
    >
      {poster && <img class={`poster ${ends ? 'off' : ''}`} src={poster} alt="" />}
      <canvas key={round} ref={canvas} class={ends ? 'on' : ''} aria-hidden="true" />
      {calm && <canvas ref={ghost} class="ghost" aria-hidden="true" />}
      {failed && <span class="player-msg">{failed}</span>}
      {ends && (ends.length > 0 || paused) && (
        <span class="player-steps" aria-hidden="true">
          {ends.map((name, i) => (
            <span key={name} class={second === (i > 0) ? 'on' : ''}>
              {name}
            </span>
          ))}
          {paused && <span class="player-paused">{tr('Paused')}</span>}
        </span>
      )}
    </button>
  )
}

/** Draws the body as it is now, as sharp as the screen (up to 2 pixels per point). */
function paint(cv: HTMLCanvasElement, s: Show) {
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const w = Math.round(cv.clientWidth * dpr)
  const h = Math.round(cv.clientHeight * dpr)
  if (cv.width !== w || cv.height !== h) {
    cv.width = w
    cv.height = h
  }
  s.dirty = false
  s.stage.draw(s.reel, s.pose, s.view(s.angle))
}

// ------------------------------------------------------------------ in the lists
const near = new Map<Element, (seen: boolean) => void>()
/** one for each thing that scrolls: the page, or the sheet the list is in */
const eyes = new WeakMap<Element, IntersectionObserver>()
/** Tells whether an element is on the screen, or about to be. */
function watch(el: Element, tell: (seen: boolean) => void): () => void {
  const root = el.closest('.sheet-body, .screen') ?? document.body
  let eye = eyes.get(root)
  if (!eye) {
    eye = new IntersectionObserver((list) => list.forEach((e) => near.get(e.target)?.(e.isIntersecting)), { root, rootMargin: '120px' })
    eyes.set(root, eye)
  }
  near.set(el, tell)
  eye.observe(el)
  return () => {
    eye.unobserve(el)
    near.delete(el)
  }
}

/** One of the pictures of stills.ts, asked for when it's about to be on the screen. */
export function useStill(shot: Shot) {
  const box = useRef<HTMLSpanElement>(null)
  const [url, setUrl] = useState(() => stillNow(shot.id))
  /** it wasn't there from the start: it comes into focus, like the photos */
  const [fresh] = useState(!url)
  const key = lookKey(lookOf(settings.value))
  useEffect(() => {
    let stop: (() => void) | undefined
    const away = watch(box.current!, (seen) => {
      stop?.()
      stop = seen ? askStill(shot, setUrl) : undefined
    })
    return () => {
      away()
      stop?.()
    }
  }, [shot, key])
  return { box, url, fresh }
}

/** The picture of an exercise without a photo. `children` until it's drawn, or if this phone can't draw 3D. */
export function MoveStill({ id, ex, children }: { id: string; ex: Exercise; children: preact.ComponentChildren }) {
  const { box, url, fresh } = useStill(useMemo(() => moveShot(id), [id]))
  return (
    <span ref={box} class="thumb-3d">
      {url ? <img src={url} class={fresh ? 'fresh' : ''} alt="" draggable={false} data-photo={ex.id} /> : children}
    </span>
  )
}
