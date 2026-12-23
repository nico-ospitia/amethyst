import { signal } from '@preact/signals'
import { flushSync } from 'preact/compat'
import { fly } from './flight'
import { pageTo, pageTop } from './page'

/**
 * Hash routes, so the app works from any sub-path (GitHub Pages) and the phone's back button works.
 *   #/            workout (tab)       #/history   #/exercises   #/plates   #/progress
 *   #/session/ID  edit a session      #/summary/ID  after finishing
 *   #/exercise/ID exercise detail     #/routine/ID  routine editor   #/settings
 *   #/body        how the body is doing now
 *   #/friends     friends (#/friends/CODE: an invitation)   #/friend/ID   #/friend-workout/PERSON/ID
 */
export type Tab = 'workout' | 'history' | 'exercises' | 'plates' | 'progress'
export interface Route {
  name: Tab | 'session' | 'summary' | 'exercise' | 'routine' | 'settings' | 'body' | 'friends' | 'friend' | 'friend-workout'
  id?: string
}

function parse(hash: string): Route {
  const [name, ...rest] = hash.replace(/^#\/?/, '').split('/')
  const id = rest.length ? decodeURIComponent(rest.join('/')) : undefined
  switch (name) {
    case 'history':
    case 'exercises':
    case 'plates':
    case 'progress':
    case 'settings':
    case 'body':
      return { name }
    case 'friends':
      return { name, id }
    case 'session':
    case 'summary':
    case 'exercise':
    case 'routine':
    case 'friend':
    case 'friend-workout':
      return id ? { name, id } : { name: 'workout' }
    default:
      return { name: 'workout' }
  }
}

const hashFor = (name: Route['name'], id?: string) =>
  `#/${name === 'workout' ? '' : name}${id ? '/' + encodeURIComponent(id) : ''}`

/** Position in the in-app history stack (0 = first page the app was opened on). */
const idx = () => (history.state as { idx?: number } | null)?.idx ?? 0

history.replaceState({ idx: idx() }, '', location.hash || '#/')
// going back finds each page where it was left; the browser would scroll before the page is there
history.scrollRestoration = 'manual'
export const route = signal<Route>(parse(location.hash))

/** The page in view, and how far down each one before it was left. */
let at = idx()
const tops = new Map<number, number>()
/** The page in view was reached by going back to it. */
export let cameBack = false

function show(next: Route, top: number) {
  flushSync(() => (route.value = next))
  pageTo(top)
  // a page that fills up in a moment gets there as it does
  let tries = 12
  const again = () => {
    if (pageTop() >= top - 1 || !tries-- || route.peek() !== next) return
    pageTo(top)
    requestAnimationFrame(again)
  }
  again()
}

/** The last page asked for. */
let wanted = route.peek()
/** Between the page of an exercise and where its photo was tapped, the photo flies. */
const change = (next: Route, back: boolean, top: number) => {
  wanted = next
  const ex = back ? route.peek() : next
  // it takes off a moment later: someone in a hurry may have gone back by then
  if (ex.name === 'exercise') fly(ex.id!, back, () => wanted === next && show(next, top))
  else show(next, top)
}

addEventListener('popstate', (e) => {
  const to = idx()
  const back = to < at
  tops.set(at, pageTop())
  at = to
  cameBack = back
  const next = parse(location.hash)
  // the phone already slid the pages itself (a swipe from the edge)
  if ((e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition) show((wanted = next), tops.get(to) ?? 0)
  else change(next, back, tops.get(to) ?? 0)
})

export function go(name: Route['name'], id?: string, replace = false): void {
  const hash = hashFor(name, id)
  tops.set(at, pageTop())
  if (replace) history.replaceState({ idx: idx() }, '', hash)
  else history.pushState({ idx: idx() + 1 }, '', hash)
  at = idx()
  cameBack = false
  change(parse(hash), false, 0)
}

/** Back within the app; when there is nothing to go back to, replace with a tab. */
export function back(fallback: Route['name'] = 'workout'): void {
  if (idx() > 0) history.back()
  else go(fallback, undefined, true)
}
