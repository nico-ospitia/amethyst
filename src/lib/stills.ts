import { type Look, lookKey, lookOf } from './avatar'
import { buildMesh, draw, free, type GLState, type Mesh, setup, upload } from './body-gl'
import { bodyState, looksOf, sessionDose } from './body-state'
import { getKV, setKV, shelf } from './db'
import { exById } from './exercises'
import { loadHair } from './hair'
import { loadMoves } from './moves'
import type { Stage } from './reel'
import { settings } from './state'
import type { Session } from './types'

/*
 * The still pictures of your avatar in the lists: the moves, which stand in for the photo of an exercise (at the moment
 * that explains it best), and the body as a workout left it. Each one is drawn once, when it's first on the screen, and
 * kept in the phone; it's drawn again when the avatar or what it shows changes. They're drawn one at a time and never
 * while the page moves, each kind with a single WebGL context.
 */

/** A picture: where it's kept, what it shows and how it's drawn. */
export interface Shot {
  id: string
  /** kept with the last ones seen, and not forever */
  passing?: boolean
  /** another one, and it's drawn again; the avatar is already part of it */
  shows: () => Promise<unknown>
  /** On its own canvas. Undefined when it can't be. */
  draw: (mesh: Mesh) => Promise<WebGLRenderingContext | undefined>
}

/** part of the key they're kept with: a new number draws them all again (after a change in how the body is drawn) */
const VERSION = 2

interface Still {
  key: string
  url: string
}
const known = new Map<string, Still>()
/** Says how a picture is now: a different avatar, or something else to show, gives another key. */
async function keyOf(shot: Shot): Promise<string> {
  let mark = 5381
  for (const c of JSON.stringify((await shot.shows()) ?? 0)) mark = (mark * 33) ^ c.charCodeAt(0)
  return `${VERSION}:${lookKey(lookOf(settings.peek()))}:${(mark >>> 0).toString(36)}`
}

/** A canvas for one kind of picture, in pixels. */
const canvasOf = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h })

// ------------------------------------------------------------------ the moves
/** the lists show them about 52 points wide */
const [W, H] = [156, 122]
let stage: Stage | null = null

export const moveShot = (id: string): Shot => ({
  id,
  shows: async () => (await loadMoves())[id],
  draw: async (mesh) => {
    const [{ frameUp, reelOf, stageOn }, moves] = await Promise.all([import('./reel'), loadMoves()])
    const move = moves[id]
    if (!move || !(stage ??= stageOn(canvasOf(W, H), true))) return
    const reel = reelOf(mesh, move)
    const pose = move.still ?? move.p.length - 1
    stage.draw(reel, pose, frameUp(reel, [pose], W / H, 1.03)(((move.cam ?? 60) * Math.PI) / 180))
    return stage.gl
  },
})

// ------------------------------------------------------------------ the body after a workout
/** 84 × 112 points */
const [BW, BH] = [252, 336]
/** How far it's turned, so that it isn't flat (radians). */
const TURN = 0.3
let body: GLState | null = null

/** What's only seen from the front, and from behind; the arms, from both sides. */
const FRONT = ['chest', 'front delts', 'side delts', 'abdominals', 'obliques', 'quadriceps', 'hip flexors', 'adductors', 'shins']
const BEHIND = ['lats', 'middle back', 'lower back', 'traps', 'rear delts', 'glutes', 'hamstrings', 'calves']
/** Whether what a workout trained most is on the back. */
export function fromBehind(dose: Map<string, number>): boolean {
  const most = (of: string[]) => Math.max(0, ...of.map((m) => dose.get(m) ?? 0))
  return most(BEHIND) > most(FRONT) * 1.25
}

/** The body right after a workout: what it trained, red and swollen as on Home. */
export function afterShot(s: Session): Shot {
  const looks = () => looksOf(bodyState([s], exById.peek(), s.end, { idle: false }))
  return {
    id: `after:${s.id}`,
    passing: true,
    shows: async () => [...looks().pump].map(([m, v]) => `${m} ${v.toFixed(2)}`),
    draw: async (mesh) => {
      body ??= setup(canvasOf(BW, BH), true)
      if (!body) return
      upload(body, mesh, new Map(), 1, looks())
      // all of them as far from the camera, however wide the arms
      body.height = 1.78
      body.width = 0.5
      draw(body, fromBehind(sessionDose(s, exById.peek())) ? Math.PI - TURN : TURN, true, 'card')
      return body.gl
    },
  }
}

// ------------------------------------------------------------------ asking for them
/** This picture, if it was already shown (maybe with an older avatar). */
export const stillNow = (id: string): string | undefined => known.get(id)?.url
const lately = shelf('bodies', 120, (id) => `still:${id}`)
/** …and if it was ever drawn. */
export async function savedStill({ id, passing }: Shot): Promise<Still | undefined> {
  const have = known.get(id) ?? (await (passing ? lately.take<Still>(id) : getKV<Still>(`still:${id}`)).catch(() => undefined))
  if (have) known.set(id, have)
  return have
}

/** The pictures being asked for, in order, and who wants them. */
const wanted = new Map<string, { shot: Shot; shows: Set<(url: string) => void> }>()

/** Calls `show` with the picture as soon as there is one, and again if it changes. Returns how to stop waiting for it. */
export function askStill(shot: Shot, show: (url: string) => void): () => void {
  const { id } = shot
  let on = true
  void (async () => {
    const have = await savedStill(shot)
    if (!on) return
    if (have) {
      show(have.url)
      const now = await keyOf(shot).catch(() => have.key)
      if (!on || have.key === now) return
    }
    const all = wanted.get(id)
    if (all) all.shows.add(show)
    else wanted.set(id, { shot, shows: new Set([show]) })
    void work()
  })()
  return () => {
    on = false
    const all = wanted.get(id)
    all?.shows.delete(show)
    if (!all?.shows.size) wanted.delete(id)
  }
}

/** The 3D body in these looks, kept for the next picture. Without its hair (offline, not downloaded yet) it isn't kept. */
let kept: { key: string; mesh: Mesh } | null = null
export async function meshOf(look: Look): Promise<{ mesh: Mesh; whole: boolean }> {
  const key = lookKey(look)
  if (kept?.key === key) return { mesh: kept.mesh, whole: true }
  const whole = await loadHair(look.hair, look.sex).then(
    () => true,
    () => false,
  )
  const mesh = await buildMesh(look)
  if (whole) kept = { key, mesh }
  return { mesh, whole }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** when the page last moved */
let moved = 0
let watching = false
/** Waits until the page is on the screen and still. `came`: a screen that just came in settles first. */
export async function calm(came = false): Promise<void> {
  if (!watching) addEventListener('scroll', () => (moved = performance.now()), { capture: true, passive: true })
  watching = true
  if (came) moved = performance.now()
  while (document.hidden || performance.now() - moved < 160) await wait(60)
}

let working = false
let rest: ReturnType<typeof setTimeout> | undefined

async function work() {
  if (working) return
  working = true
  clearTimeout(rest)
  let blanks = 0
  try {
    await calm(true)
    while (wanted.size) {
      await calm()
      const [[id, { shot, shows }]] = wanted
      const key = await keyOf(shot)
      const { mesh, whole } = await meshOf(lookOf(settings.peek()))
      if (!whole) break
      if (!wanted.has(id)) continue
      const gl = await shot.draw(mesh)
      if (!gl) {
        wanted.delete(id)
        continue
      }
      const url = (gl.canvas as HTMLCanvasElement).toDataURL('image/png')
      // the phone took the context away (too many, or the app went to the background): that picture is empty
      if (gl.isContextLost()) {
        stage = body = null
        if (++blanks > 2) break
        continue
      }
      const still = { key, url }
      known.set(id, still)
      void (shot.passing ? lately.add(id, still) : setKV(`still:${id}`, still)).catch(() => {})
      wanted.delete(id)
      for (const show of shows) show(url)
      await wait(16)
    }
  } catch {
    // no data yet (offline the first time): next time
  }
  // whatever couldn't be drawn is asked for again the next time it's on the screen
  wanted.clear()
  working = false
  rest = setTimeout(() => {
    stage?.dispose()
    if (body) free(body.gl)
    stage = body = null
  }, 4000)
}
