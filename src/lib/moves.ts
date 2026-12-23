import { library } from './exercises'
import type { Move } from './reel'
import type { Exercise } from './types'

/*
 * How the exercises without a photo are done, as poses of the 3D body (data/poses.json, made by tools/build_poses.py
 * from tools/curation/poses.txt). reel.ts turns them into something to draw.
 */

let moves: Promise<Record<string, Move>> | null = null
export function loadMoves(): Promise<Record<string, Move>> {
  moves ??= fetch('data/poses.json')
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<Record<string, Move>>
    })
    .catch((e) => {
      moves = null
      throw e
    })
  return moves
}

/** The move that shows how an exercise without a photo is done: its own, or that of the one from Strava's list yours is based on. */
export function moveOf(ex: Exercise): string | undefined {
  if (ex.img || ex.id === '?') return
  if (!ex.custom) return ex.id
  return library.value.find((x) => x.sx && x.st === ex.st && !x.img)?.id
}
