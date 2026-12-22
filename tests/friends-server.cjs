/*
 * supabase/friends.sql on a real Postgres inside Node (PGlite), answering like Supabase's API does to the browser:
 * the functions run as `anon`. Used by the phone test.
 */
const fs = require('fs')
const path = require('path')

async function createFriendsServer() {
  const { PGlite } = require('@electric-sql/pglite')
  const db = new PGlite()
  await db.exec('create role anon; create role authenticated; create role service_role;')
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/friends.sql'), 'utf8'))
  const calls = []

  async function handle(fn, args) {
    calls.push({ fn, args })
    if (!/^amethyst_friends_[a-z]+$/.test(fn)) return { status: 404, body: { code: 'PGRST202', message: `Could not find the function public.${fn}` } }
    const keys = Object.keys(args)
    const values = keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]))
    try {
      const { rows } = await db.transaction(async (tx) => {
        await tx.exec('set local role anon')
        return tx.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, values)
      })
      return rows[0].r === null || rows[0].r === '' ? { status: 204, body: undefined } : { status: 200, body: rows[0].r }
    } catch (e) {
      return { status: 400, body: { code: e.code, message: e.message, details: e.detail ?? null, hint: null } }
    }
  }
  /** Looks inside, as the owner of the database. */
  const query = async (sql) => (await db.query(sql)).rows
  return { handle, query, calls, close: () => db.close() }
}

module.exports = { createFriendsServer }
