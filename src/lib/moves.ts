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

/** The move that shows how an exercise without a photo is done: its own or, for one of yours, that of the one it's like. */
export function moveOf(ex: Exercise): string | undefined {
  if (ex.img || ex.id === '?') return
  return ex.custom ? ex.like : ex.id
}
