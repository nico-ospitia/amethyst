import nodemailer from 'npm:nodemailer@10.6.7'
import { answer, No, type Outside } from './door.ts'

/*
 * Edge Function `amethyst-account`: the only door for passwords (../../accounts.sql says how accounts work, door.ts what
 * it does with each request). It's deployed without the JWT check: whoever calls it isn't in yet.
 *
 * Its secrets, in the project's settings. Without them everything else works, and who needs them is told that it isn't ready:
 * - MAIL_USER and MAIL_PASSWORD, the address that sends the emails and its password (in Gmail an app password, never the
 *   account's own), and MAIL_HOST if it isn't Gmail.
 * - GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, the app's own at Google (Google Auth Platform → Clients), for whoever
 *   continues with Google.
 */

/** Supabase's. */
declare const EdgeRuntime: { waitUntil(rest: Promise<unknown>): void }

const env = (name: string) => Deno.env.get(name) ?? ''
const BASE = env('SUPABASE_URL')
/** The project's secret key: the new kind, or else the old one, that also goes as a token. */
const KEY: string = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default ?? env('SUPABASE_SERVICE_ROLE_KEY')
const KEYS: Record<string, string> = { apikey: KEY, ...(KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${KEY}` }) }

async function call(path: string, body: unknown, method = 'POST', headers: Record<string, string> = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...KEYS, 'Content-Type': 'application/json', ...headers },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    /* not JSON */
  }
  return { ok: res.ok, status: res.status, data }
}

/** What Supabase Auth says no with that the person can do something about. */
const AUTH_SAYS: Record<string, string> = {
  email_exists: 'email_taken',
  user_already_exists: 'email_taken',
  // the database's own: somebody took it in between
  '23505': 'email_taken',
  email_address_invalid: 'bad_email',
  validation_failed: 'bad_email',
  weak_password: 'weak_password',
  same_password: 'same_password',
  over_request_rate_limit: 'too_many',
}

async function auth(path: string, body?: unknown, method?: string) {
  const r = await call(`/auth/v1/${path}`, body, method)
  if (r.ok) return r.data
  const says = String(r.data?.error_code ?? r.data?.code ?? '')
  if (AUTH_SAYS[says]) throw new No(AUTH_SAYS[says], r.status < 500 ? r.status : 409)
  throw new Error(`auth ${r.status} ${says}`)
}

const [MAIL_USER, MAIL_PASSWORD, MAIL_HOST] = [env('MAIL_USER').trim(), env('MAIL_PASSWORD').replace(/\s/g, ''), env('MAIL_HOST').trim() || 'smtp.gmail.com']
const [GOOGLE_ID, GOOGLE_SECRET] = [env('GOOGLE_CLIENT_ID').trim(), env('GOOGLE_CLIENT_SECRET').trim()]

const outside: Outside = {
  auth: {
    async create(email, password = crypto.randomUUID() + crypto.randomUUID()) {
      return (await auth('admin/users', { email, password, email_confirm: true })).id
    },
    async check(email, password) {
      const r = await call('/auth/v1/token?grant_type=password', { email, password })
      if (r.ok) {
        // the phone has its own way in: this one isn't left open
        outside.later(call('/auth/v1/logout?scope=local', undefined, 'POST', { Authorization: `Bearer ${r.data.access_token}` }).catch(() => {}))
        return true
      }
      if (r.status === 429) throw new No('too_many', 429)
      if (r.data?.error_code === 'invalid_credentials') return false
      throw new Error(`auth ${r.status} ${r.data?.error_code ?? ''}`)
    },
    async change(id, to) {
      await auth(`admin/users/${id}`, { ...to, ...(to.email && { email_confirm: true }) }, 'PUT')
    },
    async remove(id) {
      await auth(`admin/users/${id}`, undefined, 'DELETE')
    },
  },

  async db(fn, args) {
    const r = await call(`/rest/v1/rpc/${fn}`, args)
    if (r.ok) return r.data
    // what the function itself said no with
    if (r.data?.code === 'P0001') throw new No(r.data.message)
    throw new Error(`${fn} ${r.status} ${r.data?.code ?? ''} ${r.data?.message ?? ''}`)
  },

  ...(MAIL_USER && MAIL_PASSWORD && {
    async mail(to, { subject, text, html }) {
      // (the other ports for mail are closed for functions)
      const post = nodemailer.createTransport({
        host: MAIL_HOST,
        port: 465,
        secure: true,
        auth: { user: MAIL_USER, pass: MAIL_PASSWORD },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      })
      try {
        await post.sendMail({ from: { name: 'Amethyst', address: MAIL_USER }, to, subject, text, html })
      } catch (e) {
        console.error('mail', (e as { code?: string }).code, (e as { responseCode?: number }).responseCode)
        throw new No('mail_failed', 502)
      } finally {
        post.close()
      }
    },
  }),

  ...(GOOGLE_ID && GOOGLE_SECRET && {
    google: {
      client: GOOGLE_ID,
      async token(code, verifier, redirect) {
        const res = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect, client_id: GOOGLE_ID, client_secret: GOOGLE_SECRET }),
          signal: AbortSignal.timeout(10_000),
        })
        const says = await res.json().catch(() => null)
        if (res.ok) return says?.id_token ?? null
        // too old, used already or made up. Anything else is ours to put right
        if (says?.error === 'invalid_grant') return null
        throw new Error(`google ${res.status} ${says?.error ?? ''}`)
      },
    },
  }),

  key: KEY,
  later: (rest) => EdgeRuntime.waitUntil(rest),

  code() {
    let code = ''
    // (from 250 on they would favour some digits)
    while (code.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(8))) if (b < 250 && code.length < 8) code += b % 10
    return code
  },
}

/** Where somebody comes from, only to count tries: hashed with the key, so that nobody gets the address back out of it. */
async function hashIp(req: Request): Promise<string> {
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? ''
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sum = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip)))
  return [...sum.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (req.method !== 'POST') return Response.json({ error: 'bad_request' }, { status: 405, headers: CORS })
  const body = await req.text().catch(() => '')
  let ask: unknown = null
  try {
    ask = body.length < 10_000 ? JSON.parse(body) : null
  } catch {
    /* not JSON: a bad request */
  }
  const r = await answer(ask, await hashIp(req), outside)
  return Response.json(r.body, { status: r.status, headers: { ...CORS, 'Cache-Control': 'no-store' } })
})
