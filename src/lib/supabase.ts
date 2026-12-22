import { CLOUD_API_KEY, CLOUD_URL } from './cloud-config'

/*
 * Calls to the functions of the Supabase project (supabase/*.sql). The cloud backup and Friends share this and put
 * their own words to what goes wrong.
 */

export class RpcError extends Error {
  constructor(
    /** no connection · no answer (a timeout, or the server is unreachable) · it answered with an error */
    readonly kind: 'offline' | 'unreachable' | 'refused',
    readonly status = 0,
    /** the word the function failed with, e.g. wrong_key */
    readonly code = '',
  ) {
    super(code || kind)
  }
}

export async function rpc<T>(fn: string, args: Record<string, unknown>, timeoutMs = 45_000): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new RpcError('offline')
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  let res: Response
  let text: string
  try {
    res = await fetch(`${CLOUD_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: CLOUD_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: ctl.signal,
      cache: 'no-store',
    })
    text = await res.text()
  } catch {
    throw new RpcError('unreachable')
  } finally {
    clearTimeout(timer)
  }
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    /* not JSON */
  }
  if (res.ok) return body as T
  throw new RpcError('refused', res.status, (body as { message?: string } | null)?.message ?? '')
}
