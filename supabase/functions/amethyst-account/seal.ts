/*
 * What the function hands out to get back later, such as the link of an email. It carries what it's about and until when
 * it's good, signed with the server's key: when it comes back it can be believed, and nothing had to be kept.
 */

const bytes = (s: string) => new TextEncoder().encode(s)
/** As addresses and Google's answers write bytes (base64url). */
export const toText = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
export const fromText = (s: string) => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const signer = (key: string) => crypto.subtle.importKey('raw', bytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])

/** `what` it's for goes in the signature, so that one is no good as another. */
export async function seal(key: string, what: string, says: object, minutes: number): Promise<string> {
  const body = toText(bytes(JSON.stringify({ ...says, until: Date.now() + minutes * 60_000 })))
  return `${body}.${toText(new Uint8Array(await crypto.subtle.sign('HMAC', await signer(key), bytes(`${what} ${body}`))))}`
}

/** What it says, or null if it isn't one of ours, was touched or is too old. */
export async function unseal<T>(key: string, what: string, sealed: string): Promise<T | null> {
  try {
    const [body, sum] = sealed.split('.')
    if (!(await crypto.subtle.verify('HMAC', await signer(key), fromText(sum), bytes(`${what} ${body}`)))) return null
    const { until, ...says } = JSON.parse(new TextDecoder().decode(fromText(body)))
    return until > Date.now() ? says : null
  } catch {
    return null
  }
}
