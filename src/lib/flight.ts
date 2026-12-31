import { move, reducedMotion } from './motion'

/**
 * The photo of an exercise grows into its page, and goes back to its place in the list; so do the body on Home and the one
 * of a past workout. It's a view transition (iOS 18, Chrome 111); where there is none, the page fades in around it.
 * `data-photo` says what each one is: the id of the exercise, or one of these.
 */
export const BODY = 'body'
/** The body a workout left (stills.ts calls its picture the same). */
export const bodyAfter = (session: string) => `after:${session}`
/** app.css moves each kind in its own way. */
const kind = (id: string) => (id === BODY ? 'figure' : id.startsWith(bodyAfter('')) ? 'past' : 'photo')

let finger = { x: 0, y: 0 }
if (typeof addEventListener !== 'undefined') addEventListener('pointerdown', (e) => (finger = { x: e.clientX, y: e.clientY }), { capture: true, passive: true })

/** This photo on the screen: the big one of its page, or the small one nearest to `near`. */
function photoOf(id: string, near: { x: number; y: number }): HTMLElement | null {
  const seen = [...document.querySelectorAll<HTMLElement>(`main [data-photo=${JSON.stringify(id)}]`)]
    .map((el) => ({ el, r: el.getBoundingClientRect(), img: el instanceof HTMLImageElement ? el : null }))
    .filter(({ r, img }) => r.width > 0 && r.bottom > 30 && r.top < innerHeight - 30 && (!img || img.naturalWidth > 0))
  const far = (r: DOMRect) => Math.hypot(r.left + r.width / 2 - near.x, r.top + r.height / 2 - near.y)
  return seen.sort((a, b) => far(a.r) - far(b.r))[0]?.el ?? null
}

/** Where each photo took off from, to land there again. */
const from = new Map<string, { x: number; y: number }>()

type Doc = Document & { startViewTransition?: (run: () => unknown) => { finished: Promise<void>; ready: Promise<void> } }

/** Runs `change`, and the screen fades into what it leaves. */
export function crossFade(change: () => Promise<void>): void {
  const doc = document as Doc
  // what it changes is on the screen a moment later
  const run = () => change().then(() => new Promise((done) => setTimeout(done)))
  if (!doc.startViewTransition) return void run()
  const t = doc.startViewTransition(run)
  t.ready.catch(() => {})
  t.finished.catch(() => {})
}

const middle = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 })

/** The same without view transitions: the page fades in, and the photo comes from where it was. */
function glideTo(id: string, near: { x: number; y: number } | undefined, start: HTMLElement | null, change: () => void) {
  const was = start?.getBoundingClientRect()
  change()
  move(document.querySelector('main.screen'), [{ opacity: 0 }, { opacity: 1 }], 260)
  const end = was && near ? photoOf(id, near) : null
  if (!was || !end) return
  const is = end.getBoundingClientRect()
  const [a, b] = [middle(was), middle(is)]
  move(end, [{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(${was.height / is.height})` }, { transform: 'none' }], 400)
}

/**
 * Runs `change` (which changes the screen at once) while the photo `id` flies from where it is to where it ends up. If
 * it isn't in one of the two, the pages only fade.
 */
export function fly(id: string, back: boolean, change: () => void): void {
  const doc = document as Doc
  const near = back ? from.get(id) : finger
  const start = near ? photoOf(id, near) : null
  if (start && !back) from.set(id, middle(start.getBoundingClientRect()))
  if (!doc.startViewTransition) return glideTo(id, near, start, change)
  const calm = reducedMotion()
  const root = document.documentElement
  const way = back ? 'land' : 'fly'
  const name = (el: HTMLElement | null, on: boolean) => el && el.style.setProperty('view-transition-name', on ? kind(id) : 'none')
  if (!calm) name(start, true)
  root.dataset.flight = way
  let end: HTMLElement | null = null
  const t = doc.startViewTransition(() => {
    name(start, false)
    change()
    end = near ? photoOf(id, near) : null
    if (!calm) name(end, true)
  })
  // a tap on the way skips it, which isn't an error
  t.ready.catch(() => {})
  void t.finished
    .catch(() => {})
    .then(() => {
      name(end, false)
      if (root.dataset.flight === way) delete root.dataset.flight
    })
}
