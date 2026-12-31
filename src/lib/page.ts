import { reducedMotion } from './motion'

/**
 * The page in view scrolls inside a frame of its own (`main.screen`), and the document never moves. On an iPhone, an app
 * opened from the home screen can lose track of how far the document has scrolled, and then everything held to the
 * screen (the tabs, the sheets, the bar at the top) sits where it would be with the page at its top: in the middle of
 * what you're reading. A document that can't scroll has nothing to lose track of.
 */
let frame: HTMLElement | null = null

/** The `ref` of the frame. */
export const holdPage = (el: HTMLElement | null) => void (frame = el)
/** For what goes between the page and the bar at its top. */
export const pageFrame = (): HTMLElement => frame ?? document.body

/** How far down the page is, and how far down it goes. */
export const pageTop = (): number => frame?.scrollTop ?? 0
export const pageEnd = (): number => (frame ? Math.max(0, frame.scrollHeight - frame.clientHeight) : 0)

export const pageTo = (top: number, smooth = false) => frame?.scrollTo({ top, behavior: smooth && !reducedMotion() ? 'smooth' : 'instant' })
export const pageBy = (dy: number) => pageTo(pageTop() + dy)

/** Runs `then` whenever the page moves; returns what stops it. */
export function onPageScroll(then: () => void): () => void {
  // a scroll doesn't bubble, but it can be caught on its way down
  const on = (e: Event) => e.target === frame && then()
  addEventListener('scroll', on, { capture: true, passive: true })
  return () => removeEventListener('scroll', on, { capture: true })
}

/**
 * To show what you're typing in, the phone slides everything up, and with the keyboard gone it goes back down. When it
 * doesn't, this does.
 */
if (typeof document !== 'undefined') {
  const settle = () => {
    if (document.activeElement?.matches('input, textarea, select')) return
    const v = window.visualViewport
    // zoomed in with two fingers, being somewhere else is on purpose
    if (v && v.scale > 1.01) return
    if (scrollY || (v && v.offsetTop > 0.5)) scrollTo(0, 0)
  }
  let late = 0
  const later = () => {
    clearTimeout(late)
    late = window.setTimeout(settle, 350)
  }
  addEventListener('focusout', later)
  window.visualViewport?.addEventListener('resize', later)
  // an iPhone's document can move until the app has grown to the whole screen (app.css)
  addEventListener('scroll', (e) => e.target === document && later(), { passive: true })
}
