import { effect, signal } from '@preact/signals'
import { accountCall, bring, checkAccount, removeAccount, saysNo, type Who } from './account'
import type { ImportResult } from './backup'
import { allSaved, backUpNow, catchUp, cloud, cloudStatus, couldNot, openCloud, resetCloud, saveCloud } from './cloud'
import { forgetFriends, friends, resumeFriends } from './friends'
import { answer, toGoogle } from './google'
import { go, route } from './router'
import { newSecret } from './secret'
import { account, activeSession, hasData, ready, saveAccount, settings, wipeAll } from './state'
import { door, RpcError } from './supabase'

/*
 * Getting into the account and out of it, and what that does to the data on this phone.
 *
 * The app isn't used without an account. But what's logged is always saved on the phone first, so nobody is stopped
 * in the middle of a workout, without a connection or while the server doesn't answer: it's asked for later.
 */

/** The account's screen is up, in place of everything else (screens/enter.tsx). */
export const gate = signal(false)
/** It was left for later until then, as the server wasn't there. */
let notBefore = 0

/** Whether to ask who this is. Only when the app opens or comes back: it doesn't show up in the middle of something. */
function look() {
  const { secret, whose } = account.peek()
  const back = answer.peek()
  if (whose || (back && (!secret || 'stray' in back)) || (!secret && !activeSession.peek() && navigator.onLine !== false && Date.now() > notBefore)) gate.value = true
}
export function later(): void {
  notBefore = Date.now() + 3_600_000
  gate.value = false
}

// ------------------------------------------------------------------ in
/** This phone's secret, kept until it works: if only the answer got lost, trying again is still this phone. */
let trying: string | undefined

/** Google has said who they are, and there's still something missing: the password, once, of the account that has that email, or
 *  a username if nobody has it. The ticket goes with it, whatever way they get in. */
export interface Missing {
  ticket: string
  email: string
  account: boolean
}
export const missing = signal<Missing | null>(null)

async function getIn(request: { do: string } & Record<string, unknown>): Promise<void> {
  const secret = (trying ??= newSecret())
  const said = await door<Who | Missing>({ ...request, ...(missing.peek() && { ticket: missing.peek()!.ticket }), secret, lang: settings.peek().lang })
  if ('ticket' in said) return void (missing.value = said)
  const { id, username, email, proved, password } = said
  trying = undefined
  missing.value = null
  const was = account.peek()
  const other = !!was.id && was.id !== id
  if (other) {
    // what it knew of the copies and of Friends was of the other account
    await forgetFriends()
    await resetCloud()
  }
  await openCloud()
  // (signing up sends the link that says that the email is theirs)
  await saveAccount({ id, username, email, proved, password, secret, checked: Date.now(), ...(/signup|join/.test(request.do) && !proved && { link: Date.now() }), ...(other && hasData() && { whose: was.username }) })
}
export const signUp = (username: string, email: string, password: string): Promise<void> => getIn({ do: 'signup', username, email, password })
export const logIn = (who: string, password: string): Promise<void> => getIn({ do: 'login', who, password })
/** With the code that was sent to whoever forgot the password. */
export const resetPassword = (who: string, code: string, password: string): Promise<void> => getIn({ do: 'reset', who, code, password })
/** Back from Google with its answer: they're in, or `missing` says what for. The answer is good once, but if it never got to
 *  the server it can go again; without one, it's asked for. */
export async function withGoogle(): Promise<void> {
  const back = answer.peek()
  if (!back || !('code' in back)) return toGoogle()
  missing.value = null
  try {
    await getIn({ do: 'google', ...back })
    answer.value = null
  } catch (e) {
    if (saysNo(e)) answer.value = null
    throw e
  }
}
/** Somebody new, once they have their username. */
export const joinGoogle = (username: string): Promise<void> => getIn({ do: 'join', username })

/** There was somebody else's data on this phone: it goes to this account, or it goes. */
export async function keepData(yes: boolean): Promise<void> {
  const { whose: _, ...me } = account.peek()
  if (!yes) {
    await wipeAll()
    await openCloud()
    // (the page it was on may have been of something that's gone)
    go('workout', undefined, true)
  }
  await saveAccount(me)
}

let settling: Promise<ImportResult | undefined> | null = null
/**
 * What's left once in: what this phone had from before accounts goes to it, and what the account has comes here. If the
 * connection fails halfway, the rest is done when the app comes back. Returns what came.
 */
export function settle(): Promise<ImportResult | undefined> {
  return (settling ??= (async () => {
    const { key, behind } = cloud.peek()
    const { secret: place } = friends.peek()
    if (!key && !place && !behind) return undefined
    try {
      if (key || place) {
        const r = await bring({ key, friends: place })
        if (key) await saveCloud({ key: undefined })
        if (place && !r.friends) await forgetFriends()
      }
      const came = behind ? await catchUp() : undefined
      void backUpNow()
      // (it isn't in Friends: there's nothing to go on with)
      await resumeFriends().catch((e) => {
        if (!(e instanceof RpcError && e.code === 'not_in')) throw e
      })
      return came
    } catch (e) {
      if (cloud.peek().behind) couldNot(e)
      throw e
    }
  })().finally(() => (settling = null)))
}

/** A copy now, whether there's something new or not. False if it couldn't be. */
export async function saveNow(): Promise<boolean> {
  await settle().catch(() => {})
  await backUpNow(true)
  return !!account.peek().secret && !cloud.peek().behind && cloudStatus.peek() === 'idle'
}

/** Picks up what was left halfway, and now and then asks whether everything is as it was. */
async function goOn() {
  const { secret, whose } = account.peek()
  if (!secret || whose) return
  await settle()
  await checkAccount()
}

// ------------------------------------------------------------------ out
async function emptyPhone() {
  await forgetFriends()
  await resetCloud()
  await wipeAll()
  gate.value = true
  go('workout', undefined, true)
}

/** Leaves the account, and with it goes everything on this phone. False, and nothing is done, if some of it isn't in the account and couldn't be saved now. */
export async function logOut(anyway = false): Promise<boolean> {
  if (!anyway && !(await allSaved())) return false
  // without a connection the server goes on thinking it's in, with a secret nobody has
  void accountCall('account_close').catch(() => {})
  await emptyPhone()
  return true
}

/** The account, its copies and its place in Friends are gone for good, and what's on this phone too. */
export async function deleteAccount(proof: string): Promise<void> {
  await removeAccount(proof)
  await emptyPhone()
}

// ------------------------------------------------------------------ start
// before the first screen is drawn
effect(() => {
  if (ready.value) look()
})

let started = false
export function startEnter(): void {
  if (started) return
  started = true
  const wake = () => void goOn().catch(() => {})
  addEventListener('online', wake)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    // (not over a routine that's being written)
    if (route.peek().name !== 'routine') look()
    wake()
  })
  wake()
}
