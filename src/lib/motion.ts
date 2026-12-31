/** How things move, shared by every screen: quick, and never in the way of the next tap. */

/** The same curves as --ease-* in app.css. */
export const EASE = {
  /** arriving: fast, then settles */
  out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  /** going from one place to another */
  std: 'cubic-bezier(0.2, 0, 0, 1)',
  /** arriving with a small bounce */
  back: 'cubic-bezier(0.34, 1.45, 0.64, 1)',
  /** something big, without hurry */
  calm: 'cubic-bezier(0.3, 0.5, 0, 1)',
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

const gliding = new WeakMap<Element, Animation>()
/**
 * Changes the layout at once and plays the difference: every element of `list()` glides from where it was to where the
 * change leaves it, with transforms only (what's inside another of them moves along with it). What wasn't there fades
 * in, after `wait` of the way (the others have made room by then). Safe to call again midway.
 */
export function glide(list: () => Iterable<HTMLElement>, change: () => void, ms = 320, ease: string = EASE.std, wait = 0.5) {
  const was = new Map<Element, number>()
  for (const el of list()) if (el.offsetHeight) was.set(el, el.getBoundingClientRect().top)
  for (const el of was.keys()) gliding.get(el)?.cancel()
  change()
  const now = [...list()].map((el) => ({ el, top: el.getBoundingClientRect().top, h: el.offsetHeight })).filter((x) => x.h)
  const by = new Map<Element, number>()
  for (const { el, top, h } of now) {
    const from = was.get(el)
    if (from == null) {
      if (top < innerHeight && top + h > 0) move(el, [{ opacity: 0 }, { opacity: 0, offset: wait }, { opacity: 1 }], ms + 80, EASE.std)
      continue
    }
    const dy = from - top
    by.set(el, dy)
    let up = el.parentElement
    while (up && !by.has(up)) up = up.parentElement
    const own = dy - (up ? by.get(up)! : 0)
    // out of sight before and after: nothing to play
    if (Math.abs(own) < 0.5 || (Math.min(top, top + dy) > innerHeight) || Math.max(top, top + dy) + h < 0) continue
    const a = move(el, [{ transform: `translateY(${own}px)` }, { transform: 'none' }], ms, ease)
    if (a) gliding.set(el, a)
  }
}

/** A card (24px corners) that just opened unrolls from the height it had, `under` px less than now. */
export const unroll = (card: Element, under: number) =>
  reducedMotion() ? null : move(card, [{ clipPath: `inset(0 0 ${under}px 0 round 24px)` }, { clipPath: 'inset(0 0 0 0 round 24px)' }], 320, EASE.std)

/** What was under a card's first line rolls up. Its styles already take it out of the way: under that line, over nothing. */
export const rollUp = (body: Element | null) =>
  move(body, [{ clipPath: 'inset(0 0 0 0 round 0 0 24px 24px)', opacity: 1 }, { clipPath: 'inset(0 0 100% 0 round 0 0 24px 24px)', opacity: 0.5 }], 320, EASE.std)

/** The page shakes: somebody screamed. */
export function quake() {
  const jolts = Array.from({ length: 12 }, (_, i): Keyframe => {
    const k = i ? 1 - i / 11 : 0
    return { transform: `translate(${(i % 2 ? 9 : -9) * k}px, ${(((i * 7) % 5) - 2) * 3 * k}px) rotate(${(i % 2 ? 0.6 : -0.6) * k}deg)` }
  })
  move(document.querySelector('main.screen'), jolts, 420, 'linear')
}

/** A burst of small gold shards from the middle of `el`: a record. Only a picture, over everything, and gone in a second. */
export function shards(el: Element | null | undefined, n = 12) {
  if (!el || reducedMotion()) return
  const r = el.getBoundingClientRect()
  for (let i = 0; i < n; i++) {
    const bit = document.createElement('i')
    bit.className = 'shard'
    bit.style.left = `${r.left + r.width / 2}px`
    bit.style.top = `${r.top + r.height / 2}px`
    document.body.append(bit)
    const a = -Math.PI * (0.08 + (0.84 * i) / (n - 1))
    const far = 34 + ((i * 37) % 30)
    const [x, y] = [Math.cos(a) * far, Math.sin(a) * far]
    const spin = (i % 2 ? 1 : -1) * (180 + i * 24)
    const fly = bit.animate(
      [
        { transform: 'scale(0.3)', opacity: 1 },
        { transform: `translate(${x}px, ${y}px) rotate(${spin / 2}deg) scale(1)`, opacity: 1, offset: 0.45, easing: 'cubic-bezier(0.4, 0, 0.8, 1)' },
        { transform: `translate(${x * 1.25}px, ${y + 46}px) rotate(${spin}deg) scale(0.7)`, opacity: 0 },
      ],
      { duration: 900, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)' },
    )
    fly.onfinish = fly.oncancel = () => bit.remove()
  }
}
