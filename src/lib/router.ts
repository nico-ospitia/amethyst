import { signal } from '@preact/signals'

/**
 * Hash routes, so the app works from any sub-path (GitHub Pages) and the phone's back button works.
 *   #/            workout (tab)       #/history   #/exercises   #/plates   #/progress
 *   #/session/ID  edit a session      #/summary/ID  after finishing
 *   #/exercise/ID exercise detail     #/routine/ID  routine editor   #/settings
 *   #/body        how the body is doing now
 */
export type Tab = 'workout' | 'history' | 'exercises' | 'plates' | 'progress'
export interface Route {
  name: Tab | 'session' | 'summary' | 'exercise' | 'routine' | 'settings' | 'body'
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
    case 'session':
    case 'summary':
    case 'exercise':
    case 'routine':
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
export const route = signal<Route>(parse(location.hash))

addEventListener('popstate', () => {
  route.value = parse(location.hash)
})

export function go(name: Route['name'], id?: string, replace = false): void {
  const hash = hashFor(name, id)
  if (replace) history.replaceState({ idx: idx() }, '', hash)
  else history.pushState({ idx: idx() + 1 }, '', hash)
  route.value = parse(hash)
  window.scrollTo(0, 0)
}

/** Back within the app; when there is nothing to go back to, replace with a tab. */
export function back(fallback: Route['name'] = 'workout'): void {
  if (idx() > 0) history.back()
  else go(fallback, undefined, true)
}
