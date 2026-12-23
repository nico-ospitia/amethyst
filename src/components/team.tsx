import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { type Look, lookKey } from '../lib/avatar'
import { onLost } from '../lib/body-gl'
import { tr } from '../lib/i18n'
import { reducedMotion } from '../lib/motion'
import type { Stage, Stand, View } from '../lib/reel'
import { useTurn } from './move3d'

/*
 * “Trained together” on a workout: the avatars of everybody who was there, moving (lib/team.ts), and who they are.
 */

/** The width of the picture over its height. */
const SHAPE = 4 / 3

interface Show {
  team: Stand[]
  stage: Stage
  view: (angle: number) => View
  angle: number
  pose: number
  dirty: boolean
}

/** They jump and show off while they're on the screen; a finger turns them. With reduced motion they only show off. */
function TeamPlayer({ looks, work, label }: { looks: Look[]; work: Map<string, number>; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const show = useRef<Show | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  /** a new canvas when the phone took the last one's context away */
  const [round, setRound] = useState(0)
  const { finger } = useTurn((by) => {
    if (!show.current) return
    show.current.angle += by
    show.current.dirty = true
  })

  useEffect(() => {
    const cv = canvas.current!
    const calm = reducedMotion()
    let alive = true
    let raf = 0
    let stage: Stage | null = null
    let io: IntersectionObserver | null = null
    let stop: (() => void) | undefined
    let visible = true
    const start = async () => {
      const [{ frameUp, stageOn, STEPS }, { meshesOf, TEAM_POSES, teamAt, teamOf }] = await Promise.all([import('../lib/reel'), import('../lib/team')])
      const meshes = await meshesOf(looks)
      if (!alive) return
      const team = teamOf(meshes, work)
      let since = performance.now()
      /** Works out these frames of everybody, a few at a time, so nothing else waits for them. */
      const prepare = async (frames: number[]) => {
        for (const i of frames)
          for (const { reel } of team) {
            reel.frame(i)
            if (performance.now() - since < 8) continue
            await new Promise((r) => setTimeout(r))
            if (!alive) return false
            since = performance.now()
          }
        return true
      }
      // first what it takes to see them, and then the rest of the way from one pose to the next
      const poses = TEAM_POSES.map((p) => p * STEPS)
      if (!(await prepare(poses))) return
      stage = stageOn(cv)
      if (!stage) return setFailed(true)
      stop = onLost(cv, () => setRound((r) => r + 1))
      const s: Show = (show.current = { team, stage, view: frameUp(team, TEAM_POSES, SHAPE), angle: show.current?.angle ?? 0, pose: 0, dirty: true })
      setReady(true)
      let moving = false
      let seconds = 0
      let size = 0
      let last = performance.now()
      const frame = (now: number) => {
        raf = requestAnimationFrame(frame)
        const dt = Math.min(now - last, 64)
        last = now
        if (!visible) return
        if (moving) {
          s.pose = teamAt((seconds += dt / 1000))
          s.dirty = true
        }
        const fits = cv.clientWidth * 10_000 + cv.clientHeight
        if (s.dirty || fits !== size) paint(cv, s)
        size = fits
      }
      raf = requestAnimationFrame(frame)
      if (calm) return
      moving = await prepare(Array.from({ length: poses[poses.length - 1] + 1 }, (_, i) => i).filter((i) => !poses.includes(i)))
    }
    io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(cv)
    start().catch(() => alive && setFailed(true))
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      io?.disconnect()
      stop?.()
      stage?.dispose()
    }
  }, [looks.map(lookKey).join(), work, round])

  if (failed) return null
  return (
    <div class="player in-3d team" role="img" aria-label={label} {...finger}>
      <canvas key={round} ref={canvas} class={ready ? 'on' : ''} aria-hidden="true" />
    </div>
  )
}

function paint(cv: HTMLCanvasElement, s: Show) {
  const dpr = Math.min(devicePixelRatio || 1, 2)
  const w = Math.round(cv.clientWidth * dpr)
  const h = Math.round(cv.clientHeight * dpr)
  if (cv.width !== w || cv.height !== h) {
    cv.width = w
    cv.height = h
  }
  s.dirty = false
  s.stage.draw(s.team, s.pose, s.view(s.angle))
}

/** The card that says it, with their names. `looks`: whose workout it is first; alone, there's only the text. */
export function TeamCard({ looks, work, who, children }: { looks: Look[]; work: Map<string, number>; who: string; children?: ComponentChildren }) {
  return (
    <section class="card team-card">
      <div class="team-head">
        <div class="grow">
          <h2>{tr('Trained together')}</h2>
          <p class="muted small-text">{who}</p>
        </div>
        {children}
      </div>
      {looks.length > 1 && <TeamPlayer looks={looks} work={work} label={`${tr('Trained together')}, ${who}`} />}
    </section>
  )
}
