import { cleanEmail, isEmail } from './rules.ts'
import { fromText } from './seal.ts'

/*
 * What's asked of Google and what it answers: OpenID Connect, with a code that only whoever began can use (PKCE). The app
 * goes to askUrl and comes back with the code; index.ts changes it for Google's word on who they are, and whoIs reads it.
 */

export interface Google {
  /** the number it knows them by: it never changes, and the email may */
  google: string
  email: string
  /** The address is Google's own (Gmail, or a company's with its mail there), so it's theirs for sure. Of any other, it only
   *  knows that it was theirs once. */
  sure: boolean
}

export const askUrl = (client: string, redirect: string, state: string, challenge: string): string =>
  `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: client,
    redirect_uri: redirect,
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  })}`

/** Null if it isn't what Google says to us, or not any more. It has come from Google itself, so nobody else can have written it. */
export function whoIs(token: string | null, client: string): Google | null {
  try {
    const says = JSON.parse(new TextDecoder().decode(fromText(token!.split('.')[1])))
    const email = cleanEmail(says.email)
    if (!/^(https:\/\/)?accounts\.google\.com$/.test(says.iss) || says.aud !== client || !(says.exp * 1000 > Date.now())) return null
    if (typeof says.sub !== 'string' || !says.sub || says.email_verified !== true || !isEmail(email)) return null
    return { google: says.sub, email, sure: /@(gmail|googlemail)\.com$/.test(email) || !!says.hd }
  } catch {
    return null
  }
}
