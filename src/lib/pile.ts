/*
 * How many of something to put on the scale, and where each one lands (components/balance.tsx). Up to MAX of them fall
 * one by one; more are grouped, each one standing for a round number of them.
 */

export const MAX = 24

export interface Load {
  /** how many things each one drawn stands for */
  each: number
  /** the ones that fall, whole */
  whole: number
  /** and one more of which only this share counts (0 = none) */
  part: number
}

/** What falls for `count` things: "3.4" is three and four tenths of another, 156 is sixteen that stand for 10 each. */
export function loadOf(count: number): Load {
  if (count < 10) {
    // as it's written: with one decimal
    const n = count < 1 ? count : Math.round(count * 10) / 10
    const whole = Math.floor(n + 1e-9)
    return { each: 1, whole, part: n - whole < 1e-6 ? 0 : n - whole }
  }
  let each = 1
  for (let step = 0; count / each > MAX + 0.5; step++) each = [1, 2, 5][(step + 1) % 3] * 10 ** Math.floor((step + 1) / 3)
  return { each, whole: Math.round(count / each), part: 0 }
}

export interface Spot {
  /** px from the middle of the pan, and up from it */
  x: number
  y: number
  /** a slight lean (degrees) */
  turn: number
}

/** `n` things of w × h piled on a pan, as big as they fit in `width` × `height`. In the order they fall, from the bottom up. */
export function pile(n: number, w: number, h: number, width: number, height: number): { scale: number; spots: Spot[] } {
  if (n < 1) return { scale: 0, spots: [] }
  for (let scale = 1.1; ; scale *= 0.985) {
    // things in a pile sink a little between the ones below
    const [cw, ch] = [w * scale * 0.96, h * scale * 0.8]
    const room = Math.max(1, Math.floor((width - w * scale) / cw + 1e-9) + 1)
    if (w * scale > width && scale > 0.05) continue
    for (let base = 1; base <= Math.min(n, room); base++) {
      // a pyramid; if that isn't enough, rows of `base` and one less, like bricks
      for (const step of [1, 0]) {
        const rows: number[] = []
        let left = n
        for (let r = 0; left > 0; r++) {
          const fit = Math.max(1, step ? base - r : base - (r % 2))
          rows.push(Math.min(fit, left))
          left -= rows[r]
        }
        if ((rows.length - 1) * ch + h * scale > height && scale > 0.05) continue
        // a column of single ones is no pile
        if (n > 2 && rows.length > 1 && rows.filter((k) => k === 1).length > 2) continue
        return { scale, spots: place(rows, cw, ch, n) }
      }
    }
  }
}

function place(rows: number[], cw: number, ch: number, n: number): Spot[] {
  const out: Spot[] = []
  for (const [r, k] of rows.entries()) {
    const row = Array.from({ length: k }, (_, i) => (i - (k - 1) / 2) * cw)
    // from the middle outwards
    row.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)
    for (const x of row) {
      const rand = Math.sin((out.length + 1) * 12.9898) * 43758.5453
      const turn = n > 3 ? ((rand - Math.floor(rand)) * 2 - 1) * 5 : 0
      out.push({ x, y: r * ch, turn })
    }
  }
  return out
}
