/** The rest timer is a tank that drains: this draws the liquid left in it, as a clip-path. */

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/**
 * The part of `box` that a liquid fills, `p` from 0 (empty) to 1 (full), in the pixels of the element it clips.
 * `turn` 0: it drains from right to left (the bar); 1: from the top down (the whole screen); in between it tilts,
 * like water in a glass being turned. `amp` is the height of the waves in pixels, and `t` seconds, to move them.
 */
export function liquid(box: Box, p: number, turn: number, amp: number, t: number): string {
  if (p <= 0) return 'polygon(0 0)'
  const a = (-turn * Math.PI) / 2
  const [nx, ny] = [Math.cos(a), Math.sin(a)]
  const at = ([x, y]: number[]) => x * nx + y * ny
  let corners = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.h],
    [box.x, box.y + box.h],
  ]
  const px = (points: number[][]) => `polygon(${points.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`
  if (p >= 1) return px(corners)
  const depth = corners.map(at)
  const lo = Math.min(...depth)
  const cut = lo + p * (Math.max(...depth) - lo)
  // around the box from the corner that's always under the surface, with the waves where the surface crosses it
  const k = depth.indexOf(lo)
  corners = [...corners.slice(k), ...corners.slice(0, k)]
  const out: number[][] = []
  let from: number[] | null = null
  corners.forEach((c, i) => {
    const d = corners[(i + 1) % 4]
    const [u, v] = [at(c), at(d)]
    if (u <= cut) out.push(c)
    if (u <= cut === v <= cut) return
    const f = (cut - u) / (v - u)
    const x = [c[0] + (d[0] - c[0]) * f, c[1] + (d[1] - c[1]) * f]
    if (!from) {
      from = x
      return
    }
    const waves = Math.max(1.2, Math.hypot(x[0] - from[0], x[1] - from[1]) / 210)
    const steps = amp ? 28 : 1
    for (let j = 0; j <= steps; j++) {
      const q = j / steps
      const up = amp * (Math.sin(q * waves * 6.283 + t * 3.1) + 0.45 * Math.sin(q * waves * 13.2 - t * 2.3))
      out.push([from[0] + (x[0] - from[0]) * q + nx * up, from[1] + (x[1] - from[1]) * q + ny * up])
    }
  })
  return px(out)
}
