/*
 * The clock and the swing of the scale in the Summary (components/balance.tsx): what you lifted waits on the left, the
 * things fall on the right one after another, and the beam comes level as they land.
 */

/** Seconds a thing takes to fall. */
export const FALL = 0.3
/** How far it leans at the start, to the side of what you lifted (degrees). */
export const LEAN = 8.5
/** Seconds a share of a single big thing takes to fill up. */
const FILL = 0.8

export class Scale {
  /** when each thing lands (s) */
  readonly lands: number[]
  /** when everything is still (s) */
  readonly end: number
  /** degrees, negative = what you lifted is lower */
  angle = -LEAN
  private speed = 0
  private t = 0
  private landed = 0

  /** `n` things fall. `fills`: it's one thing, of which only a share counts, and it fills up to it after landing. */
  constructor(
    readonly n: number,
    readonly fills = false,
  ) {
    // all of them in about a second and a half, however many they are
    const gap = Math.min(0.17, 1.25 / Math.max(1, n - 1))
    this.lands = Array.from({ length: n }, (_, i) => 0.12 + FALL + i * gap)
    this.end = this.lands[n - 1] + (fills ? FILL : 0) + 1.1
  }

  /** How much of the share has filled up at `t` (0–1). */
  filled(t: number): number {
    if (!this.fills) return 1
    const k = Math.min(1, Math.max(0, (t - this.lands[0] - 0.05) / FILL))
    return k * k * (3 - 2 * k)
  }

  /** Where the number is on its way up at `t` (0–1): it gets there with the last one. */
  count(t: number): number {
    if (this.fills) return this.filled(t)
    const from = this.lands[0] - 0.1
    const k = Math.min(1, Math.max(0, (t - from) / Math.max(0.5, this.lands[this.n - 1] + 0.12 - from)))
    return k * (2 - k)
  }

  /** How high above its place thing `i` is at `t`, in shares of the whole fall; null before it shows up. */
  height(i: number, t: number): number | null {
    const k = (t - this.lands[i] + FALL) / FALL
    if (k < 0) return null
    if (k < 1) return 1 - k * k
    // one small bounce
    const b = (t - this.lands[i]) / 0.16
    return b < 1 ? 0.05 * 4 * b * (1 - b) : 0
  }

  /** The beam at `t`. Call it with times that go up. */
  swing(t: number): number {
    if (t >= this.end) return (this.angle = 0)
    const step = 1 / 240
    while (this.t + step <= t) {
      this.t += step
      while (this.landed < this.n && this.lands[this.landed] <= this.t) {
        this.landed++
        // it gives a little under each one
        this.speed += 24 / Math.sqrt(this.n)
      }
      const share = this.fills ? this.filled(this.t) : this.landed / this.n
      const pull = 120 * (-LEAN * (1 - share) - this.angle) - 8.5 * this.speed
      this.speed += pull * step
      this.angle += this.speed * step
    }
    return this.angle
  }
}
