import { computed } from '@preact/signals'
import { msg, tr } from './i18n'
import { account, saveAccount, settings } from './state'
import { door, rpc, RpcError } from './supabase'

/*
 * The account: a username, an email and a password, for the backup and Friends (supabase/accounts.sql). The password
 * stays in Supabase; what the phone keeps is a secret of its own, which stops working when the password is changed on
 * another phone or the account is deleted. What getting in and out does to the data on this phone is in enter.ts.
 */

export interface Who {
  id: string
  username: string
  email: string
  proved?: boolean
  password?: boolean
}

export const signedIn = computed(() => !!account.value.secret)

// ------------------------------------------------------------------ errors
/** English; shown with tr() */
const SAYS: Record<string, string> = {
  bad_username: msg("That username can't be used."),
  username_taken: msg('Somebody already has that username.'),
  bad_email: msg("That email doesn't look right."),
  email_taken: msg("There's already an account with that email."),
  weak_password: msg('At least 8 characters, with letters and numbers.'),
  same_password: msg("That's the password you already have."),
  wrong: msg("That username and password don't match."),
  wrong_code: msg('That code is wrong or has expired.'),
  too_many: msg('Too many tries. Wait a while and try again.'),
  full: msg("There's no room for new accounts right now. Try again tomorrow."),
  no_mail: msg("Emails can't be sent yet. Try again another day."),
  mail_failed: msg("The email couldn't be sent. Try again in a while."),
  no_google: msg("Google isn't ready yet. Use your email."),
  bad_google: msg("Google's answer is no longer good. Try again."),
  unknown_secret: msg('This phone is no longer in your account. Log in again.'),
}

/** Whether the server is there and says no for a reason: otherwise it has nothing to do with what was typed. */
export const saysNo = (e: unknown): e is RpcError => e instanceof RpcError && !!SAYS[e.code]

export function accountErrorText(e: unknown): string {
  if (saysNo(e)) return tr(SAYS[e.code])
  if (e instanceof RpcError) {
    if (e.kind === 'offline') return tr("You're offline. Your account needs a connection.")
    if (e.kind === 'unreachable' || e.status >= 500) return tr("Can't reach the server right now. Try again in a while.")
  }
  return tr('Something went wrong. Try again.')
}

// ------------------------------------------------------------------ the server
/** The server doesn't know this phone any more. Its data stays, and it's asked to log in again when the app is next opened. */
export async function accountClosed(secret: string): Promise<void> {
  if (account.peek().secret === secret) await saveAccount({ ...account.peek(), secret: undefined })
}

/** Asks for something as this phone. */
async function asMe<T>(run: (secret: string) => Promise<T>): Promise<T> {
  const { secret } = account.peek()
  if (!secret) throw new RpcError('refused', 0, 'unknown_secret')
  try {
    return await run(secret)
  } catch (e) {
    if (e instanceof RpcError && e.code === 'unknown_secret') await accountClosed(secret)
    throw e
  }
}
export const accountCall = <T>(fn: string, args: Record<string, unknown> = {}): Promise<T> => asMe((p_secret) => rpc<T>(`amethyst_${fn}`, { p_secret, ...args }))
const fromInside = <T>(request: { do: string } & Record<string, unknown>): Promise<T> => asMe((secret) => door<T>({ ...request, secret }))

/** What the server says of the account, and whether it has just sent the link for its email. */
const take = ({ id, username, email, proved, password }: Who, sent = false) =>
  saveAccount({ ...account.peek(), id, username, email, proved, password, checked: Date.now(), ...(proved ? { link: undefined } : sent && { link: Date.now() }) })

// ------------------------------------------------------------------ actions
/** Sends a code to whoever forgot the password, or never had one. It says the same whether that account exists or not. */
export const forgot = (who: string): Promise<unknown> => door({ do: 'forgot', who, lang: settings.peek().lang })

export const changeUsername = async (username: string): Promise<void> => take(await accountCall<Who>('account_rename', { p_username: username }))
/** The new one gets its link. */
export const changeEmail = async (email: string, password: string): Promise<void> => take(await fromInside<Who>({ do: 'email', email, password, lang: settings.peek().lang }), true)
/** Sends the link that says that the email is theirs, unless it's been said already. */
export const sendLink = async (): Promise<void> => take(await fromInside<Who>({ do: 'link', lang: settings.peek().lang }), true)
/** Whoever came with Google may have no password: what's asked for in its place is the code that was sent to their email. */
export const hasPassword = (): boolean => account.value.password !== false
/** The other phones have to log in again. */
export const changePassword = async (proof: string, password: string): Promise<void> => take(await fromInside<Who>({ do: 'password', [hasPassword() ? 'current' : 'code']: proof, password }))
export const removeAccount = (proof: string): Promise<unknown> => fromInside({ do: 'delete', [hasPassword() ? 'password' : 'code']: proof })

/** What a phone had from before accounts goes to the account: the copies of its backup key, and its place in Friends. */
export const bring = (old: { key?: string; friends?: string }): Promise<{ copies: number; friends: boolean }> =>
  accountCall('account_bring', { p_key: old.key ?? null, p_friends: old.friends ?? null })

/** A light request now and then: what changed on another phone, and a sign of life so that Supabase doesn't pause a free project. */
export async function checkAccount(now = false): Promise<void> {
  const { secret, checked = 0 } = account.peek()
  if (!secret || (!now && Date.now() - checked < 6 * 3_600_000)) return
  const who = await accountCall<Who>('account_me')
  if (account.peek().secret === secret) await take(who)
}
