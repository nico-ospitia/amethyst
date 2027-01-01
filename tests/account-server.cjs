/*
 * The whole server on a real Postgres inside Node (PGlite), answering like Supabase does to the browser: the SQL files as
 * they are, the functions run as `anon`, and the Edge Function's door (supabase/functions/amethyst-account/door.ts) with
 * a stand-in for Supabase Auth. Used by the phone tests and the unit tests: never the real one.
 */
const fs = require('fs')
const path = require('path')
const { createHash, randomUUID } = require('crypto')

const SQL = (name) => fs.readFileSync(path.join(__dirname, '../supabase', name), 'utf8')
const RPC = '/rest/v1/rpc/'
const DOOR = '/functions/v1/amethyst-account'

/** What Supabase brings of its own: its roles, its Auth and what new functions let everybody do. */
const SUPABASE = `
  create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth authorization supabase_auth_admin;
  create table auth.users (id uuid primary key default gen_random_uuid(), email varchar(255) unique, encrypted_password text, created_at timestamptz default now());
  alter table auth.users owner to supabase_auth_admin;
`

async function createServer() {
  const { PGlite } = require('@electric-sql/pglite')
  const { answer, No } = await import('../supabase/functions/amethyst-account/door.ts')
  const db = new PGlite()
  await db.exec(SUPABASE)
  for (const file of ['cloud-backup.sql', 'friends.sql', 'accounts.sql']) await db.exec(SQL(file))

  /** Calls a function by its name and arguments, as one of the roles. */
  async function run(role, fn, args) {
    const keys = Object.keys(args)
    const values = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]))
    const { rows } = await db.transaction(async (tx) => {
      await tx.exec(`set local role ${role}`)
      return tx.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, values)
    })
    return rows[0].r === '' ? null : rows[0].r
  }
  /** Looks inside, or changes something, as the owner of the database. */
  const query = async (sql, values) => (await db.query(sql, values)).rows

  const letters = []
  const state = { mail: true, authDown: false, google: true }
  /** Who has been through Google's page, by the code it sent them back with: { sub, email, email_verified, hd… }. */
  const guests = new Map()
  const hash = (password) => createHash('sha256').update(password).digest('hex')
  const asAuth = (sql, values) =>
    db.transaction(async (tx) => {
      if (state.authDown) throw new Error('auth 500')
      await tx.exec('set local role supabase_auth_admin')
      return (await tx.query(sql, values)).rows
    })
  const taken = (e) => {
    throw e.code === '23505' ? new No('email_taken', 422) : e
  }
  const outside = (rest) => ({
    auth: {
      create: async (email, password = randomUUID()) => (await asAuth('insert into auth.users (email, encrypted_password) values ($1, $2) returning id', [email, hash(password)]).catch(taken))[0].id,
      check: async (email, password) => (await asAuth('select 1 from auth.users where email = $1 and encrypted_password = $2', [email, hash(password)])).length > 0,
      change: async (id, to) => {
        // (as the real one, that doesn't say it's somebody else's: it breaks)
        if (to.email) await asAuth('update auth.users set email = $2 where id = $1', [id, to.email])
        if (to.password) await asAuth('update auth.users set encrypted_password = $2 where id = $1', [id, hash(to.password)])
      },
      remove: async (id) => void (await asAuth('delete from auth.users where id = $1', [id])),
    },
    db: (fn, args) =>
      run('service_role', fn, args).catch((e) => {
        throw e.code === 'P0001' ? new No(e.message) : e
      }),
    ...(state.mail && { mail: async (to, letter) => void letters.push({ to, ...letter }) }),
    // (it gives each code once, and only to who has what its challenge was made from)
    ...(state.google && {
      google: {
        client: 'the app',
        token: async (code, verifier, redirect) => {
          const guest = guests.get(code)
          guests.delete(code)
          if (!guest || redirect !== guest.redirect || createHash('sha256').update(verifier).digest('base64url') !== guest.challenge) return null
          const says = { iss: 'https://accounts.google.com', aud: 'the app', exp: Date.now() / 1000 + 3600, email_verified: true, ...guest.says }
          return `e30.${Buffer.from(JSON.stringify(says)).toString('base64url')}.signed`
        },
      },
    }),
    code: () => String(Math.floor(Math.random() * 1e8)).padStart(8, '0'),
    key: 'the server’s key',
    later: (more) => void rest.push(more),
  })

  const calls = []
  /** A request to the Edge Function. `ip`: where it comes from. */
  const door = async (body, ip = 'somewhere') => {
    calls.push({ fn: `door:${body?.do}`, args: body })
    const rest = []
    const said = await answer(body, ip, outside(rest))
    // (the real one answers first; here, the mail is already there to be looked at)
    await Promise.all(rest)
    return said
  }
  /** A function of the database, called by the app. */
  async function rpc(fn, args) {
    calls.push({ fn, args })
    try {
      const body = await run('anon', fn, args)
      return body === null ? { status: 204, body: undefined } : { status: 200, body }
    } catch (e) {
      if (/^function public\..* does not exist/.test(e.message)) return { status: 404, body: { code: 'PGRST202', message: `Could not find the function public.${fn}` } }
      return { status: e.code === '28000' ? 403 : 400, body: { code: e.code, message: e.message, details: e.detail ?? null, hint: null } }
    }
  }
  /** Any request of the app, by its address after the project's. */
  const handle = (url, body) => (url === DOOR ? door(body) : url.startsWith(RPC) ? rpc(url.slice(RPC.length), body) : Promise.resolve({ status: 404, body: { message: 'Not found' } }))

  /** Google's page: whoever is there says who they are, and this is the address it sends them back to. */
  function atGoogle(url, says) {
    const q = new URL(url).searchParams
    const code = `4/0A.${randomUUID()}`
    guests.set(code, { redirect: q.get('redirect_uri'), challenge: q.get('code_challenge'), says })
    return `${q.get('redirect_uri')}?${new URLSearchParams({ state: q.get('state'), code, scope: 'email openid', authuser: '0', prompt: 'none' })}`
  }

  return { handle, door, rpc, run, query, asAuth, calls, letters, state, atGoogle, exec: (sql) => db.exec(sql), close: () => db.close() }
}

module.exports = { createServer, SUPABASE }
