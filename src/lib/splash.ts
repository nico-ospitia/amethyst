import { signal } from '@preact/signals'

/*
 * The opening: index.html puts it over everything, public/opening.js plays it, and it leaves by itself when it's over and the
 * app is under it. The app only says when it's ready.
 */

const cover = () => (typeof document === 'undefined' ? null : document.getElementById('splash'))

/** Nothing of the app is seen yet, so what moves by itself waits. */
export const covered = signal(!!cover())

/** There's something to show. `now`: somebody is in the middle of a workout, and doesn't wait for anything. */
export function endSplash(now: boolean): void {
  const el = cover()
  if (!el) return
  el.addEventListener('gone', () => (covered.value = false), { once: true })
  // nobody takes care of it: opening.js didn't load
  if (el.dispatchEvent(new CustomEvent('ready', { detail: now, cancelable: true }))) {
    el.remove()
    covered.value = false
  }
}
