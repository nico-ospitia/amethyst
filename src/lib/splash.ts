import { EASE, move } from './motion'

/**
 * The app is ready: shows it at once under the gem from index.html, which finishes building itself and leaves.
 * Nothing waits for it, and taps go through to the app.
 */
export function endSplash(): void {
  const el = document.getElementById('splash')
  if (!el || el.classList.contains('out')) return
  el.classList.add('out')
  const gem = el.querySelector('svg')
  const building = (gem?.getAnimations?.({ subtree: true }) ?? []).filter((a) => (a as CSSAnimation).animationName === 'facet')
  const remove = () => el.remove()
  // whatever happens to the animations (app in the background, an old browser), it goes away
  setTimeout(remove, 2000)
  void Promise.allSettled(building.map((a) => a.finished)).then(() => {
    const leaving = move(gem, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.35)', opacity: 0 }], 220, EASE.leave)
    if (leaving) leaving.onfinish = remove
    else remove()
  })
}
