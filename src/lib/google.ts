import { signal } from '@preact/signals'
import { toText } from '../../supabase/functions/amethyst-account/seal'
import { isInstalled, onIPhone } from './device'
import { door } from './supabase'

/*
 * Continue with Google: the phone goes to Google's page, which sends it back to the app's address with a code. The Edge
 * Function changes the code for who they are (door.ts), and enter.ts does the rest. The code is no good without its verifier,
 * that waits here meanwhile.
 *
 * main.tsx begins with this file: what comes in the address is read, and taken out of it, before the router looks.
 */

/** What's kept while they're at Google's page. */
interface Trip {
  /** goes there and comes back: with another one, it isn't an answer to this phone */
  state: string
  verifier: string
  /** where they were: whoever came with an invitation to Friends still has it */
  hash: string
  at: number
}

/** What they came back with. `stray`: the app that asked isn't this one, see `inSafari`. */
export type Answer = { code: string; verifier: string } | { stray: string }

const KEY = 'google'
const HOUR = 3_600_000

function trip(): Trip | null {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY)!) as Trip | null
    return kept && Date.now() - kept.at < HOUR ? kept : null
  } catch {
    return null
  }
}

function arrive(): Answer | null {
  const said = new URLSearchParams(location.search)
  const [state, code] = [said.get('state'), said.get('code')]
  if (!state) return null
  const kept = trip()
  const mine = kept?.state === state ? kept : null
  if (mine) localStorage.removeItem(KEY)
  history.replaceState(null, '', location.pathname + (mine?.hash ?? ''))
  // (without a code, they said no there: they're back where they were)
  if (!code) return null
  if (mine) return { code, verifier: mine.verifier }
  return onIPhone() && !isInstalled() ? { stray: `${state}.${code}` } : null
}
export const answer = signal<Answer | null>(typeof location === 'undefined' ? null : arrive())

const random = () => toText(crypto.getRandomValues(new Uint8Array(32)))

/** Leaves for Google's page. It's done when that page is there, or when they come back from it with nothing. */
export async function toGoogle(): Promise<void> {
  const [state, verifier] = [random(), random()]
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const { url } = await door<{ url: string }>({ do: 'ask_google', state, challenge: toText(new Uint8Array(sum)) })
  localStorage.setItem(KEY, JSON.stringify({ state, verifier, hash: location.hash, at: Date.now() } satisfies Trip))
  location.assign(url)
  await new Promise((done) => {
    addEventListener('pageshow', done, { once: true })
    setTimeout(done, 8000)
  })
}

/**
 * They left for Google and nothing has come back. The app on an iPhone's Home Screen may have opened it in Safari, which shares
 * nothing with it: what Google said ended there, and it's copied there (`stray`) and pasted here.
 */
export const inSafari = (): boolean => onIPhone() && isInstalled() && !!trip()

/** What was pasted. False if it isn't what this phone is waiting for. */
export function fromSafari(pasted: string): boolean {
  // (the state has no dots, and Google's code may)
  const [, state, code] = /^([\w-]+)\.(.+)$/.exec(pasted.trim()) ?? []
  const kept = trip()
  if (!code || kept?.state !== state) return false
  localStorage.removeItem(KEY)
  answer.value = { code, verifier: kept.verifier }
  return true
}
