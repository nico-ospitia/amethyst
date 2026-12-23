import type { V3 } from './pose'
import type { Move } from './reel'

/*
 * Where a move (reel.ts) is at each moment. It stops for a moment at the ends, where it turns back; on the way it goes
 * through its poses without stopping, as far as the next step goes on where the last one was going.
 */

/** seconds from one pose to the next, unless the move says */
const STEP = 1.15
/** how long it stops at an end, compared with the step before it */
const REST = 0.3
/** a position to hold: getting there, staying, going back and starting over (seconds) */
const HOLD = [1.3, 2.6, 0.9, 0.5] as const

export interface Tempo {
  /** seconds until it starts over */
  length: number
  /** the number of the pose it's at, with decimals for on the way to the next one */
  at(seconds: number): number
}

/** From one pose to another in `time` seconds. The speeds it leaves and arrives with are in poses per second. */
interface Leg {
  time: number
  from: number
  to: number
  leaves: number
  arrives: number
}

/** `keys`: where the joints are at each pose, with the first one again at the end of a loop. */
export function tempoOf(move: Pick<Move, 'loop' | 'hold' | 't'>, keys: readonly { j: readonly V3[] }[]): Tempo {
  const last = keys.length - 1
  if (last < 1) return { length: 1, at: () => 0 }
  const stay = (at: number, time: number): Leg => ({ time, from: at, to: at, leaves: 0, arrives: 0 })
  const go = (from: number, to: number, time: number): Leg => ({ time, from, to, leaves: 0, arrives: 0 })
  if (move.hold) return play([go(0, last, HOLD[0]), stay(last, HOLD[1]), go(last, 0, HOLD[2]), stay(0, HOLD[3])])
  const time = keys.slice(1).map((_, k) => (Array.isArray(move.t) ? move.t[k] : move.t) ?? STEP)
  // how every joint moves in each step
  const way = keys.slice(1).map((key, k) => key.j.flatMap((p, a) => p.map((v, c) => v - keys[k].j[a][c])))
  const size = way.map((w) => Math.hypot(...w) || 1e-6)
  /** how much step `b` goes on in the direction of step `a`: 1 straight on, 0 it turns away or back */
  const onward = (a: number, b: number) => Math.max(0, way[a].reduce((sum, v, i) => sum + v * way[b][i], 0) / (size[a] * size[b]))
  /** the joints' speed through the pose between steps `a` and `b` */
  const through = (a: number, b: number) => {
    const [va, vb] = [size[a] / time[a], size[b] / time[b]]
    return (onward(a, b) * 2 * va * vb) / (va + vb)
  }
  const ends = move.loop ? through(last - 1, 0) : 0
  const legs = way.map(
    (_, k): Leg => ({
      time: time[k],
      from: k,
      to: k + 1,
      leaves: (k ? through(k - 1, k) : ends) / size[k],
      arrives: (k < last - 1 ? through(k, k + 1) : ends) / size[k],
    }),
  )
  if (move.loop) return play([stay(0, REST * time[0] * (1 - onward(last - 1, 0))), ...legs])
  const back = [...legs].reverse().map(({ time, from, to, leaves, arrives }): Leg => ({ time, from: to, to: from, leaves: -arrives, arrives: -leaves }))
  return play([stay(0, REST * time[0]), ...legs, stay(last, REST * time[last - 1]), ...back])
}

function play(legs: Leg[]): Tempo {
  const length = legs.reduce((sum, l) => sum + l.time, 0)
  return {
    length,
    at(seconds) {
      let t = ((seconds % length) + length) % length
      for (const l of legs) {
        if (t < l.time) {
          const u = t / l.time
          // a cubic with those speeds at its two ends
          return l.from + (l.to - l.from) * u * u * (3 - 2 * u) + l.time * u * (1 - u) * (l.leaves * (1 - u) - l.arrives * u)
        }
        t -= l.time
      }
      return legs[0].from
    },
  }
}
