/** How things move, shared by every screen: quick, and never in the way of the next tap. */

/** The same curves as --ease-* in app.css. */
export const EASE = {
  /** arriving: fast, then settles */
  out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  /** going from one place to another */
  std: 'cubic-bezier(0.2, 0, 0, 1)',
  /** arriving with a small bounce */
  back: 'cubic-bezier(0.34, 1.45, 0.64, 1)',
  leave: 'cubic-bezier(0.4, 0, 1, 1)',
} as const

export const reducedMotion = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Plays `frames` on an element and leaves it as its styles say. With reduced motion only the fades are kept:
 * keyframes without opacity don't play at all. Null when nothing plays.
 */
export function move(el: Element | null | undefined, frames: Keyframe[], ms: number, ease: string = EASE.out, delay = 0): Animation | null {
  if (!el?.animate) return null
  let play = frames
  if (reducedMotion()) {
    play = frames.filter((f) => f.opacity != null).map((f) => ({ opacity: f.opacity, ...(f.offset != null ? { offset: f.offset } : {}) }))
    if (play.length < 2) return null
  }
  return el.animate(play, { duration: ms, delay, easing: ease, fill: 'backwards' })
}

export const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x))
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t
/** 0 before `a`, 1 after `b`, and an S curve in between. */
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
