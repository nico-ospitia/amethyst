import { CLOUD_API_KEY, CLOUD_URL } from './cloud-config'

/*
 * Calls to the Supabase project: the functions of the database (supabase/*.sql) and the Edge Function that sees to
 * passwords. The account, the cloud backup and Friends share this and put their own words to what goes wrong.
 */

export class RpcError extends Error {
  constructor(
    /** no connection · no answer (a timeout, or the server is unreachable) · it answered with an error */
    readonly kind: 'offline' | 'unreachable' | 'refused',
    readonly status = 0,
    /** the word it failed with, e.g. unknown_secret */
    readonly code = '',
  ) {
    super(code || kind)
  }
}

async function ask<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new RpcError('offline')
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  let res: Response
  let text: string
  try {
    res = await fetch(`${CLOUD_URL}${path}`, {
      method: 'POST',
      headers: { apikey: CLOUD_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
      cache: 'no-store',
    })
    text = await res.text()
  } catch {
    throw new RpcError('unreachable')
  } finally {
    clearTimeout(timer)
  }
  let said: unknown = null
  try {
    said = text ? JSON.parse(text) : null
  } catch {
    /* not JSON */
  }
  if (res.ok) return said as T
  const { message, error } = (said ?? {}) as { message?: string; error?: string }
  throw new RpcError('refused', res.status, error ?? message ?? '')
}

/** A function of the database. */
export const rpc = <T>(fn: string, args: Record<string, unknown>, timeoutMs = 45_000): Promise<T> => ask<T>(`/rest/v1/rpc/${fn}`, args, timeoutMs)

/** The Edge Function `amethyst-account`: signing up, logging in and whatever needs a password (supabase/functions). */
export const door = <T>(request: { do: string } & Record<string, unknown>): Promise<T> => ask<T>('/functions/v1/amethyst-account', request, 30_000)
