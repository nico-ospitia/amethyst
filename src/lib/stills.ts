import { type Look, lookKey, lookOf } from './avatar'
import { buildMesh, type Mesh } from './body-gl'
import { getKV, setKV } from './db'
import { loadHair } from './hair'
import { loadMoves } from './moves'
import type { Move, Stage } from './reel'
import { settings } from './state'

/*
 * The still pictures of the moves, which stand in for the photo in the lists: your avatar at the moment that explains
 * the exercise best. Each one is drawn once, when it's first on the screen, and kept in the phone; it's drawn again
 * when the avatar or the exercise's poses change. One WebGL context draws them all, one at a time and never while the
 * page moves.
 */

/** pixels: the lists show them about 52 points wide */
const W = 156
const H = 122
/** part of the key they're kept with: a new number draws them all again (after a change in how the body is drawn) */
const VERSION = 1

interface Still {
  key: string
  url: string
}
const known = new Map<string, Still>()
/** Says how the picture of a move is now: a different avatar or different poses give another key. */
function keyOf(move: Move | undefined): string {
  let mark = 5381
  for (const c of JSON.stringify(move ?? 0)) mark = (mark * 33) ^ c.charCodeAt(0)
  return `${VERSION}:${lookKey(lookOf(settings.peek()))}:${(mark >>> 0).toString(36)}`
}

/** The picture of this move, if it was already shown (maybe with an older avatar). */
export const stillNow = (id: string): string | undefined => known.get(id)?.url
/** …and if it was ever drawn. */
export async function savedStill(id: string): Promise<Still | undefined> {
  const have = known.get(id) ?? (await getKV<Still>(`still:${id}`).catch(() => undefined))
  if (have) known.set(id, have)
  return have
}

/** The pictures being asked for, in order, and who wants them. */
const wanted = new Map<string, Set<(url: string) => void>>()

/** Calls `show` with the picture as soon as there is one, and again if it changes. Returns how to stop waiting for it. */
export function askStill(id: string, show: (url: string) => void): () => void {
  let on = true
  void (async () => {
    const have = await savedStill(id)
    if (!on) return
    if (have) {
      show(have.url)
      const now = await loadMoves().then(
        (all) => keyOf(all[id]),
        () => have.key,
      )
      if (!on || have.key === now) return
    }
    const all = wanted.get(id) ?? new Set()
    wanted.set(id, all.add(show))
    void work()
  })()
  return () => {
    on = false
    const all = wanted.get(id)
    all?.delete(show)
    if (!all?.size) wanted.delete(id)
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
let stage: Stage | null = null
let rest: ReturnType<typeof setTimeout> | undefined

async function work() {
  if (working) return
  working = true
  clearTimeout(rest)
  let blanks = 0
  try {
    await calm(true)
    const [{ frameUp, reelOf, stageOn }, moves] = await Promise.all([import('./reel'), loadMoves()])
    while (wanted.size) {
      await calm()
      const [id] = wanted.keys()
      const move = moves[id]
      const key = keyOf(move)
      const { mesh, whole } = await meshOf(lookOf(settings.peek()))
      if (!whole) break
      if (!move || !wanted.has(id)) {
        wanted.delete(id)
        continue
      }
      if (!stage) {
        const canvas = document.createElement('canvas')
        canvas.width = W
        canvas.height = H
        stage = stageOn(canvas, true)
      }
      if (!stage) break
      const reel = reelOf(mesh, move)
      const pose = move.still ?? move.p.length - 1
      stage.draw(reel, pose, frameUp(reel, [pose], W / H, 1.03)(((move.cam ?? 60) * Math.PI) / 180))
      const url = (stage.gl.canvas as HTMLCanvasElement).toDataURL('image/png')
      // the phone took the context away (too many, or the app went to the background): that picture is empty
      if (stage.gl.isContextLost()) {
        stage = null
        if (++blanks > 2) break
        continue
      }
      const still = { key, url }
      known.set(id, still)
      void setKV(`still:${id}`, still).catch(() => {})
      const all = wanted.get(id)
      wanted.delete(id)
      for (const show of all ?? []) show(url)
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
    stage = null
  }, 4000)
}
