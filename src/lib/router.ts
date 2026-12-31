import { signal } from '@preact/signals'
import { flushSync } from 'preact/compat'
import { BODY, bodyAfter, fly } from './flight'
import { pageTo, pageTop } from './page'

/**
 * Hash routes, so the app works from any sub-path (GitHub Pages) and the phone's back button works.
 *   #/            workout (tab)       #/history   #/exercises   #/progress
 *   #/session/ID  edit a session      #/summary/ID  after finishing
 *   #/exercise/ID exercise detail     #/routine/ID  routine editor   #/settings
 *   #/body        how the body is doing now
 *   #/friends     friends (#/friends/USERNAME: an invitation)   #/friend/ID   #/friend-workout/PERSON/ID
 *   #/templates   the library of routines   #/preview/ID   what a routine has (ID: one of mine, or one of the library)
 */
export const TABS = ['workout', 'history', 'exercises', 'progress'] as const
export type Tab = (typeof TABS)[number]
export interface Route {
  name: Tab | 'session' | 'summary' | 'exercise' | 'routine' | 'settings' | 'body' | 'friends' | 'friend' | 'friend-workout' | 'templates' | 'preview'
  id?: string
}

function parse(hash: string): Route {
  const [name, ...rest] = hash.replace(/^#\/?/, '').split('/')
  const id = rest.length ? decodeURIComponent(rest.join('/')) : undefined
  switch (name) {
    case 'history':
    case 'exercises':
    case 'progress':
    case 'settings':
    case 'body':
    case 'templates':
      return { name }
    case 'friends':
      return { name, id }
    case 'session':
    case 'summary':
    case 'exercise':
    case 'routine':
    case 'preview':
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

/** The page in view, how far down each one before it was left, and their addresses (since the app was opened). */
let at = idx()
const tops = new Map<number, number>()
const trail = new Map([[at, location.hash || '#/']])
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
/** What flies between a page and the one it was opened from: the photo of an exercise, the body on Home, the one of a past workout. */
const flies = ({ name, id }: Route) => (name === 'exercise' ? id! : name === 'body' ? BODY : name === 'summary' ? bodyAfter(id!) : null)
/** `instead`: it takes the place of the page in view, as the summary does when a workout ends. */
const change = (next: Route, back: boolean, top: number, instead = false) => {
  wanted = next
  const photo = instead ? null : flies(back ? route.peek() : next)
  // it takes off a moment later: someone in a hurry may have gone back by then
  if (photo) fly(photo, back, () => wanted === next && show(next, top))
  else show(next, top)
}

addEventListener('popstate', (e) => {
  const to = idx()
  if (leap) {
    const then = leap
    leap = null
    at = to
    return then()
  }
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
  trail.set(at, hash)
  cameBack = false
  change(parse(hash), false, 0, replace)
}

/** How many pages back the last one like that is, 0 if there's none behind this one. */
function stepsTo(like: (hash: string) => boolean): number {
  for (let i = at - 1; i >= 0; i--) if (like(trail.get(i) ?? '?')) return at - i
  return 0
}
const tabs = TABS.map((t) => hashFor(t))
const isTab = (hash: string) => tabs.includes(hash)

/** What to do when the browser gets back to where it was sent, instead of showing that page. */
let leap: (() => void) | null = null

/** Back to a page opened before, however many there are in between; if there's none, there in place of this one. */
export function backTo(name: Route['name'], id?: string): void {
  const n = stepsTo((hash) => hash === hashFor(name, id))
  if (n) history.go(-n)
  else go(name, id, true)
}

/** Back to the tab all this was opened from; if there's none, to Home in place of this page. */
export function backToTab(): void {
  const n = stepsTo(isTab)
  if (n) history.go(-n)
  else go('workout', undefined, true)
}

/** A new page that closes the ones opened since the last tab: going back from it goes there. */
export function goOver(name: Route['name'], id?: string): void {
  const n = stepsTo(isTab)
  if (!n) return go(name, id, true)
  const [here, top] = [at - n, tops.get(at - n) ?? 0]
  leap = () => {
    go(name, id)
    tops.set(here, top)
  }
  history.go(-n)
}

/** Back within the app; when there is nothing to go back to, replace with a tab. */
export function back(fallback: Route['name'] = 'workout'): void {
  if (idx() > 0) history.back()
  else go(fallback, undefined, true)
}
