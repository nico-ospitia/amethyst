import { signal } from '@preact/signals'
import { clamp, lerp, smooth } from './motion'

/** When everything is still again (s). */
const OVER = 4.4
/** After a tap, how much faster the rest plays. */
export const HURRY = 14

/**
 * The end of a workout, told in about three seconds: the body grows into what you trained, the numbers count up and
 * the records fall in gold. One clock for all of it, which starts when the body is ready to be drawn. A tap plays what's
 * left in a moment.
 */
export class Finale {
  /** when it began (ms), null until the body is there */
  readonly began = signal<number | null>(null)
  private tapped: number | null = null

  start(): void {
    this.began.value ??= performance.now()
  }
  hurry(): void {
    this.start()
    this.tapped ??= performance.now()
  }
  get hurried(): boolean {
    return this.tapped != null
  }
  /** seconds since it began */
  get t(): number {
    const from = this.began.peek()
    if (from == null) return 0
    const now = performance.now()
    return (this.tapped == null ? now - from : this.tapped - from + (now - this.tapped) * HURRY) / 1000
  }
  get over(): boolean {
    return this.t >= OVER
  }
}

/** The body at `t` seconds: how much of the workout it shows (a little too much for a moment, like a pump), where it looks and how much its muscles glow. */
export function bodyAt(t: number): { amount: number; angle: number; glow: number } {
  const x = clamp((t - 0.45) / 1.9) - 1
  return {
    amount: 1 + 2.1 * x ** 3 + 1.1 * x ** 2,
    angle: lerp(-0.75, 0.5, smooth(0.2, 2.7, t)),
    glow: smooth(0.7, 1.7, t) * (1 - smooth(3.1, OVER, t)),
  }
}

/** 0–1: how far the numbers have counted. */
export const countAt = (t: number): number => 1 - (1 - clamp((t - 0.5) / 1.35)) ** 3

/** When record `i` of `n` lands (s): one after the other, all of them within a second. */
export const recordAt = (i: number, n: number): number => 2 + i * Math.min(0.18, 0.9 / Math.max(1, n))
