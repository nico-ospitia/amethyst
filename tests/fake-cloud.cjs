/*
 * In-memory stand-in for the Supabase backup functions in supabase/cloud-backup.sql,
 * used by the unit tests and the phone test. Same rules: key format, first key claims,
 * other keys refused, newest 30 copies kept (plus the newest of each month), delete releases.
 */
const KEY = /^[0-9A-HJKMNP-TV-Z]{24}$/

function createFakeCloud() {
  let owner = null
  let copies = [] // newest last
  let nextId = 1
  const calls = []
  const err = (status, message) => ({ status, body: { code: 'P0001', details: null, hint: null, message } })
  const meta = (c) => ({ id: c.id, created_at: c.created_at, workouts: c.workouts, last_workout: c.last_workout, bytes: c.bytes })

  function handle(fn, args) {
    calls.push({ fn, args })
    const key = args.p_key
    const status = typeof key !== 'string' || !KEY.test(key) ? 'bad' : owner === null ? 'none' : owner === key ? 'owner' : 'wrong'
    if (status === 'bad') return err(400, 'bad_key')
    if (status === 'wrong') return err(403, 'wrong_key')
    switch (fn) {
      case 'amethyst_backup_save': {
        const data = args.p_data
        if (!data || typeof data !== 'object' || data.app !== 'amethyst') return err(400, 'bad_data')
        const claimed = status === 'none'
        if (claimed) owner = key
        const c = {
          id: nextId++,
          created_at: new Date().toISOString(),
          workouts: Math.max(0, args.p_workouts || 0),
          last_workout: args.p_last_workout ?? null,
          bytes: JSON.stringify(data).length,
          data,
        }
        copies.push(c)
        const newest = copies.slice(-30).map((x) => x.id)
        const monthly = new Map()
        for (const x of copies) monthly.set(x.created_at.slice(0, 7), x.id)
        const keep = new Set([...newest, ...monthly.values()])
        copies = copies.filter((x) => keep.has(x.id))
        return { status: 200, body: { id: c.id, created_at: c.created_at, workouts: c.workouts, bytes: c.bytes, claimed } }
      }
      case 'amethyst_backup_list':
        return { status: 200, body: { claimed: status === 'owner', copies: status === 'owner' ? copies.slice().reverse().map(meta) : [] } }
      case 'amethyst_backup_get': {
        if (status === 'none') return { status: 200, body: null }
        const c = args.p_id == null ? copies[copies.length - 1] : copies.find((x) => x.id === args.p_id)
        return { status: 200, body: c ? { id: c.id, created_at: c.created_at, workouts: c.workouts, data: c.data } : null }
      }
      case 'amethyst_backup_delete_all': {
        const n = status === 'owner' ? copies.length : 0
        if (status === 'owner') {
          copies = []
          owner = null
        }
        return { status: 200, body: { deleted: n } }
      }
      default:
        return { status: 404, body: { message: `Could not find the function public.${fn}` } }
    }
  }

  return {
    handle,
    calls,
    state: () => ({ owner, copies }),
  }
}

module.exports = { createFakeCloud }
