import { createHash, randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
// eslint-disable-next-line @typescript-eslint/no-require-imports
import servers from './account-server.cjs'

/* supabase/accounts.sql on a real Postgres, with the two files before it, and the Edge Function's door in front. */

let server: Awaited<ReturnType<typeof servers.createServer>>
beforeAll(async () => {
  server = await servers.createServer()
}, 60_000)
afterAll(() => server.close())

let made = 0
/** The secret of a new phone. */
const secret = () => String(++made).padStart(4, '0') + 'A'.repeat(20)

interface Account {
  id: string
  username: string
  email: string
}
/** A function of the app's, or the word it fails with. */
const call = async <T = unknown>(fn: string, args: Record<string, unknown>): Promise<T | string> => {
  const r = await server.rpc(`amethyst_${fn}`, Object.fromEntries(Object.entries(args).map(([k, v]) => [`p_${k}`, v])))
  return r.status < 300 ? (r.body as T) : (r.body as { message: string }).message
}
const door = async (body: Record<string, unknown>, ip?: string) => {
  const r = await server.door(body, ip)
  return r.status === 200 ? (r.body as Account) : (r.body as { error: string }).error
}
const PASSWORD = 'press banca 80'
let ips = 0
/** Somebody new, on a phone of theirs. */
async function person(username: string, s = secret()) {
  const r = await door({ do: 'signup', username, email: `${username}@example.com`, password: PASSWORD, secret: s }, `ip ${++ips}`)
  expect(r).toMatchObject({ username })
  return { ...(r as Account), s }
}
const count = async (table: string, where = 'true') => Number((await server.query(`select count(*) as n from private.${table} where ${where}`))[0].n)
const copy = (workouts: number, more = {}) => ({ app: 'amethyst', version: 1, sessions: Array.from({ length: workouts }, (_, i) => ({ id: String(i) })), ...more })
const save = (s: string, workouts: number) => call<{ id: number }>('copy_save', { secret: s, data: copy(workouts), workouts, last_workout: null })
/** As if there was no room left for copies. */
const crowded = (yes: boolean) => server.exec(`create or replace function private.account_crowded() returns boolean language sql stable set search_path = '' as $$ select ${yes} $$`)
type Copies = { id: number; workouts: number; created_at: string }[]

describe('accounts: getting in', () => {
  it('signs up, and logs in with the username or the email, in any case', async () => {
    const s = secret()
    const r = await door({ do: 'signup', username: ' Nico.01 ', email: 'Nico@Example.com', password: PASSWORD, secret: s })
    expect(r).toEqual({ id: expect.any(String), username: 'nico.01', email: 'nico@example.com', proved: false, password: true })
    expect(await call('account_me', { secret: s })).toEqual(r)
    for (const who of ['nico.01', '@Nico.01', 'NICO@example.com '])
      expect(await door({ do: 'login', who, password: PASSWORD, secret: secret() })).toEqual(r)
    expect(await door({ do: 'login', who: 'nico.01', password: 'press banca 81', secret: secret() })).toBe('wrong')
    expect(await door({ do: 'login', who: 'nobody', password: PASSWORD, secret: secret() })).toBe('wrong')
    // neither the password nor the secret is in the database
    const all = JSON.stringify([await server.query('select * from auth.users'), await server.query('select * from private.account_phones')])
    expect(all).not.toContain(PASSWORD)
    expect(all).not.toContain(s)
  })

  it('each username and each email are only one person', async () => {
    const eva = await person('eva')
    const other = { do: 'signup', password: PASSWORD, secret: secret() }
    expect(await door({ ...other, username: 'EVA', email: 'eva2@example.com' })).toBe('username_taken')
    expect(await door({ ...other, username: 'eva2', email: 'EVA@example.com' })).toBe('email_taken')
    // the same again, from the same person: the answer got lost
    expect(await door({ ...other, username: 'eva', email: 'eva@example.com' })).toMatchObject({ id: eva.id })
    expect(await door({ ...other, username: 'eva', email: 'eva@example.com', password: 'press banca 81' })).toBe('email_taken')
    expect(await count('accounts', `username like 'eva%'`)).toBe(1)
  })

  it('a Gmail is the same one with its dots or without them', async () => {
    const perla = (await door({ do: 'signup', username: 'perla', email: 'perla.gem@gmail.com', password: PASSWORD, secret: secret() }, 'perla')) as Account
    const again = { do: 'signup', username: 'perla2', password: PASSWORD, secret: secret() }
    for (const email of ['perlagem@gmail.com', 'P.e.r.l.a.Gem@gmail.com', 'perlagem@googlemail.com']) {
      expect(await door({ ...again, email }), email).toBe('email_taken')
      expect(await door({ do: 'login', who: email, password: PASSWORD, secret: secret() }), email).toMatchObject({ id: perla.id, email: 'perla.gem@gmail.com' })
    }
    // the code goes to the address as they wrote it, whichever way they ask for it
    await door({ do: 'forgot', who: 'perlagem@gmail.com' })
    const mail = server.letters.at(-1)!
    expect(mail.to).toBe('perla.gem@gmail.com')
    expect(await door({ do: 'reset', who: 'p.erlagem@gmail.com', code: mail.text.match(/\b\d{8}\b/)![0], password: 'zancadas 40', secret: secret() })).toMatchObject({ id: perla.id })
    // one that was left half done is whoever's comes with it, however it was written
    await server.asAuth(`insert into auth.users (email, encrypted_password) values ('opal.gem@gmail.com', 'x')`)
    expect(await door({ ...again, username: 'opal', email: 'opalgem@gmail.com' }, 'opal')).toMatchObject({ username: 'opal', email: 'opalgem@gmail.com' })
    expect(await server.query(`select email from auth.users where email like 'opal%gem@gmail.com'`)).toEqual([{ email: 'opalgem@gmail.com' }])
    // with a + it's another one on purpose, and everywhere else a dot is a letter like any other
    expect(await door({ ...again, email: 'perla.gem+2@gmail.com' }, 'perla2')).toMatchObject({ username: 'perla2' })
    await door({ ...again, username: 'perla3', email: 'perla.gem@example.com' }, 'perla3')
    expect(await door({ ...again, username: 'perla4', email: 'perlagem@example.com' }, 'perla4')).toMatchObject({ username: 'perla4' })
    for (const who of ['per.lagem@example.com', 'perla@gem@gmail.com', '.@gmail.com']) expect(await door({ do: 'login', who, password: PASSWORD, secret: secret() }), who).toBe('wrong')
  })

  it('says what is wrong with a username, an email or a password', async () => {
    const ask = { do: 'signup', username: 'marta', email: 'marta@example.com', password: PASSWORD, secret: secret() }
    for (const username of ['ma', '', 'marta perez', 'márta', '1marta', '_marta', 'marta_', 'mar__ta', 'marta😀', 'a'.repeat(21), "mar'ta"])
      expect(await door({ ...ask, username }), username).toBe('bad_username')
    for (const email of ['', 'marta', 'marta@', '@example.com', 'marta@example', 'mar ta@example.com', 'a@b.com,c@d.com']) expect(await door({ ...ask, email }), email).toBe('bad_email')
    for (const password of ['', 'corta1', 'sinnumeros', '1234567890', `a1${'x'.repeat(71)}`]) expect(await door({ ...ask, password }), password).toBe('weak_password')
    expect(await door({ ...ask, secret: 'mine' })).toBe('bad_secret')
    expect(await door({ do: 'constructor' })).toBe('bad_request')
    expect(await door(null as never)).toBe('bad_request')
    // the database has the username's rule too
    for (const u of ['ma', 'márta', 'marta_', 'mar..ta']) await expect(server.query('insert into private.accounts (id, username) select id, $1 from auth.users limit 1', [u])).rejects.toThrow()
    expect(await count('accounts', `username like 'mar%'`)).toBe(0)
  })

  it('an account that was left half done belongs to whoever signs up with that email', async () => {
    await server.asAuth(`insert into auth.users (email, encrypted_password) values ('half@example.com', 'x')`)
    expect(await door({ do: 'login', who: 'half@example.com', password: PASSWORD, secret: secret() })).toBe('wrong')
    const half = await person('half')
    expect(await door({ do: 'login', who: 'half', password: PASSWORD, secret: secret() })).toMatchObject({ id: half.id })
    // the username was free when they asked and isn't any more: nothing is left behind
    const before = (await server.query('select count(*)::int as n from auth.users'))[0].n
    await server.exec(`create function private.late() returns trigger language plpgsql as $$ begin raise unique_violation; end $$;
      create trigger late before insert on private.accounts for each row execute function private.late()`)
    expect(await door({ do: 'signup', username: 'late', email: 'late@example.com', password: PASSWORD, secret: secret() })).toBe('username_taken')
    await server.exec('drop trigger late on private.accounts; drop function private.late()')
    expect((await server.query('select count(*)::int as n from auth.users'))[0].n).toBe(before)
  })

  it('stops whoever tries too much, and only them', async () => {
    const ana = await person('ana')
    const guess = (ip: string, who = 'ana') => door({ do: 'login', who, password: 'nope nope 1', secret: secret() }, ip)
    for (let i = 0; i < 10; i++) expect(await guess('thief', i % 2 ? 'ana' : 'ana@example.com')).toBe('wrong')
    expect(await guess('thief')).toBe('too_many')
    expect(await door({ do: 'login', who: 'ana', password: PASSWORD, secret: secret() }, 'thief')).toBe('too_many')
    // she gets in from her own connection
    expect(await door({ do: 'login', who: 'ana', password: PASSWORD, secret: secret() }, 'home')).toMatchObject({ id: ana.id })
    // a quarter of an hour later the other one can try again
    await server.query(`update private.account_tries set at = at - interval '16 minutes'`)
    expect(await guess('thief')).toBe('wrong')
    // from many places at once: sixty an hour
    await server.query('delete from private.account_tries')
    for (let i = 0; i < 60; i++) await guess(`place ${i}`)
    expect(await guess('one more')).toBe('too_many')
    // what's kept to count them doesn't say who they are, and goes away in a day
    expect(JSON.stringify(await server.query('select * from private.account_tries'))).not.toMatch(/ana|place/)
    await server.query(`update private.account_tries set at = at - interval '2 days'`)
    expect(await guess('thief')).toBe('wrong')
    expect(await count('account_tries')).toBeLessThan(5)
  })

  it('takes twenty new people a day from one place, and none when there is no room', async () => {
    for (let i = 0; i < 20; i++) await door({ do: 'signup', username: `crowd${i}`, email: `crowd${i}@example.com`, password: PASSWORD, secret: secret() }, 'gym')
    expect(await door({ do: 'signup', username: 'crowd20', email: 'crowd20@example.com', password: PASSWORD, secret: secret() }, 'gym')).toBe('too_many')
    await crowded(true)
    expect(await door({ do: 'signup', username: 'crowd20', email: 'crowd20@example.com', password: PASSWORD, secret: secret() }, 'other')).toBe('full')
    await crowded(false)
  })
})

describe('accounts: the password', () => {
  const code = () => server.letters.at(-1)!.text.match(/\b\d{8}\b/)![0]

  it('sends a code to whoever forgot it, and with it a new one gets in and the old phones get out', async () => {
    const leo = await person('leo')
    expect(await door({ do: 'forgot', who: 'leo', lang: 'es' })).toEqual({ sent: true })
    const mail = server.letters.at(-1)!
    expect(mail.to).toBe('leo@example.com')
    expect(mail.subject).toContain(code())
    expect(mail.text).toContain('@leo')
    expect(mail.text).toContain('Sirve durante una hora')
    expect(mail.html).toContain(code())
    expect(mail.text + mail.html).not.toMatch(/https?:/)
    const [now, s] = ['sentadilla 120', secret()]
    expect(await door({ do: 'reset', who: 'leo', code: '00000000', password: now, secret: s })).toBe('wrong_code')
    expect(await door({ do: 'reset', who: 'leo', code: code(), password: 'corta1', secret: s })).toBe('weak_password')
    expect(await door({ do: 'reset', who: 'leo@example.com', code: ` ${code().slice(0, 4)} ${code().slice(4)}`, password: now, secret: s })).toMatchObject({ id: leo.id })
    expect(await call('account_me', { secret: leo.s })).toBe('unknown_secret')
    expect(await call('account_me', { secret: s })).toMatchObject({ username: 'leo' })
    expect(await door({ do: 'login', who: 'leo', password: PASSWORD, secret: secret() })).toBe('wrong')
    // it was good for once
    expect(await door({ do: 'reset', who: 'leo', code: code(), password: now, secret: s })).toBe('wrong_code')
  })

  it('a code lasts an hour and five tries, and only the last one counts', async () => {
    await person('mia')
    const reset = (c: string) => door({ do: 'reset', who: 'mia', code: c, password: 'peso muerto 100', secret: secret() })
    await door({ do: 'forgot', who: 'mia' })
    const first = code()
    await server.query(`update private.account_codes set created_at = now() - interval '61 minutes'`)
    expect(await reset(first)).toBe('wrong_code')
    await door({ do: 'forgot', who: 'mia' })
    const wrong = code() === '11111111' ? '22222222' : '11111111'
    for (let i = 0; i < 5; i++) expect(await reset(wrong)).toBe('wrong_code')
    expect(await reset(code())).toBe('wrong_code')
    await door({ do: 'forgot', who: 'mia' })
    expect(await reset(code())).toMatchObject({ username: 'mia' })
    expect(server.letters.at(-1)!.text).toContain('It works for one hour')
  })

  it("doesn't say whether somebody exists, sends three an hour and says when there's nothing to send with", async () => {
    await person('zoe')
    const sent = server.letters.length
    for (const who of ['zoe', 'nobody-here'])
      for (let i = 0; i < 4; i++) expect(await door({ do: 'forgot', who }), who).toEqual(i < 3 ? { sent: true } : 'too_many')
    expect(server.letters.length).toBe(sent + 3)
    server.state.mail = false
    expect(await door({ do: 'forgot', who: 'zoe' })).toBe('no_mail')
    server.state.mail = true
  })

  it('changes it from inside with the one there was, and the other phones have to get in again', async () => {
    const max = await person('max')
    const other = secret()
    await door({ do: 'login', who: 'max', password: PASSWORD, secret: other })
    const change = (current: string, password: string) => door({ do: 'password', secret: max.s, current, password })
    expect(await change('nope nope 1', 'remo 60 kilos')).toBe('wrong')
    expect(await change(PASSWORD, 'corta1')).toBe('weak_password')
    expect(await change(PASSWORD, PASSWORD)).toBe('same_password')
    expect(await change(PASSWORD, 'remo 60 kilos')).toMatchObject({ username: 'max' })
    expect(await call('account_me', { secret: max.s })).toMatchObject({ username: 'max' })
    expect(await call('account_me', { secret: other })).toBe('unknown_secret')
    expect(await door({ do: 'password', secret: other, current: 'remo 60 kilos', password: 'otra vez 1' })).toBe('unknown_secret')
  })

  it('changes the username and the email, never to those of somebody else', async () => {
    const kai = await person('kai')
    expect(await call('account_rename', { secret: kai.s, username: 'max' })).toBe('username_taken')
    expect(await call('account_rename', { secret: kai.s, username: 'k' })).toBe('bad_username')
    expect(await call('account_rename', { secret: kai.s, username: 'Kai-2' })).toMatchObject({ username: 'kai-2' })
    const change = (email: string, password = PASSWORD) => door({ do: 'email', secret: kai.s, email, password })
    expect(await change('kai')).toBe('bad_email')
    expect(await change('new@example.com', 'nope nope 1')).toBe('wrong')
    expect(await change('max@example.com')).toBe('email_taken')
    expect(await change('New@example.com')).toMatchObject({ email: 'new@example.com', username: 'kai-2' })
    expect(await call('account_me', { secret: kai.s })).toEqual({ id: kai.id, username: 'kai-2', email: 'new@example.com', proved: false, password: true })
    // one that was left half done is nobody's
    await server.asAuth(`insert into auth.users (email, encrypted_password) values ('halfway@example.com', 'x')`)
    expect(await change('halfway@example.com')).toMatchObject({ id: kai.id, email: 'halfway@example.com' })
  })

  it('logs out one phone, and lets the twenty newest be in', async () => {
    const ivy = await person('ivy')
    const phones = Array.from({ length: 21 }, secret)
    for (const s of phones) await server.run('service_role', 'amethyst_admin_open', { p_user: ivy.id, p_secret: s })
    expect(await call('account_me', { secret: ivy.s })).toBe('unknown_secret')
    expect(await count('account_phones', `account = '${ivy.id}'`)).toBe(20)
    await call('account_close', { secret: phones[20] })
    expect(await call('account_me', { secret: phones[20] })).toBe('unknown_secret')
    expect(await call('account_me', { secret: phones[19] })).toMatchObject({ username: 'ivy' })
    // a phone that goes into another account leaves the one it was in
    const jon = await person('jon', phones[19])
    expect(await call('account_me', { secret: phones[19] })).toMatchObject({ id: jon.id })
    expect(await count('account_phones', `account = '${ivy.id}'`)).toBe(18)
  })
})

describe('accounts: the link that says the email is theirs', () => {
  const token = () => server.letters.at(-1)!.text.match(/verify\.html#(?:en|es)\.(\S+)/)![1]
  const open = (t: string) => door({ do: 'verify', token: t })
  const proved = async (s: string) => ((await call('account_me', { secret: s })) as { proved: boolean }).proved

  it('goes out on its own when somebody signs up, and nothing waits for it', async () => {
    const s = secret()
    const pia = { do: 'signup', username: 'pia', email: 'pia@example.com', password: PASSWORD, secret: s, lang: 'es' }
    expect(await door(pia)).toMatchObject({ username: 'pia', proved: false })
    const mail = server.letters.at(-1)!
    expect(mail.to).toBe('pia@example.com')
    expect(mail.subject).toBe('Verifica tu correo de Amethyst')
    expect(mail.text).toContain(`https://nico-ospitia.github.io/amethyst/verify.html#es.${token()}`)
    expect(mail.html).toContain(`href="https://nico-ospitia.github.io/amethyst/verify.html#es.${token()}"`)
    // the same sign up again (the answer got lost) doesn't send another
    const n = server.letters.length
    expect(await door(pia)).toMatchObject({ username: 'pia' })
    expect(server.letters.length).toBe(n)
    // whoever opens it doesn't have to be in; opening it again says the same
    expect(await proved(s)).toBe(false)
    expect(await open(token())).toEqual({ username: 'pia' })
    expect(await proved(s)).toBe(true)
    expect(await open(token())).toEqual({ username: 'pia' })
    // an app from before links gets none, and signing up works without mail too
    await person('quo')
    expect(server.letters.length).toBe(n)
    server.state.mail = false
    expect(await door({ ...pia, username: 'rui', email: 'rui@example.com', secret: secret() })).toMatchObject({ username: 'rui' })
    server.state.mail = true
  })

  it('is only good for that address, for a week and as it was sent', async () => {
    const gil = await person('gil')
    expect(await door({ do: 'link', secret: gil.s })).toMatchObject({ username: 'gil', proved: false })
    const first = token()
    expect(server.letters.at(-1)!.subject).toBe('Verify your email for Amethyst')
    const [body, sum] = first.split('.')
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), email: 'max@example.com' })).toString('base64url')
    for (const t of ['', 'nope', body, `${body}.`, `${forged}.${sum}`, `${body}.${sum.slice(0, -2)}AA`, first.slice(1)]) expect(await open(t), t).toBe('bad_link')
    vi.setSystemTime(Date.now() + 8 * 86_400_000)
    expect(await open(first)).toBe('bad_link')
    vi.useRealTimers()
    // the email is another one by now: that link says nothing about it, and the new one brings its own
    expect(await door({ do: 'email', secret: gil.s, email: 'gil2@example.com', password: PASSWORD, lang: 'en' })).toMatchObject({ email: 'gil2@example.com', proved: false })
    expect(server.letters.at(-1)!.to).toBe('gil2@example.com')
    expect(await open(first)).toBe('bad_link')
    expect(await open(token())).toEqual({ username: 'gil' })
    // already verified: there's nothing to send
    const n = server.letters.length
    expect(await door({ do: 'link', secret: gil.s })).toMatchObject({ proved: true })
    expect(server.letters.length).toBe(n)
    // the same address again keeps it; another one has to be verified
    expect(await door({ do: 'email', secret: gil.s, email: 'gil2@example.com', password: PASSWORD, lang: 'en' })).toMatchObject({ proved: true })
    expect(await door({ do: 'email', secret: gil.s, email: 'gil3@example.com', password: PASSWORD, lang: 'en' })).toMatchObject({ proved: false })
    expect(await proved(gil.s)).toBe(false)
    // the account is gone, and with it what its links say
    await door({ do: 'delete', secret: gil.s, password: PASSWORD })
    expect(await open(token())).toBe('bad_link')
  })

  it('is asked for from inside, three an hour, without taking the ones for a forgotten password', async () => {
    const hal = await person('hal')
    const ask = () => door({ do: 'link', secret: hal.s })
    for (let i = 0; i < 3; i++) expect(await ask()).toMatchObject({ username: 'hal' })
    expect(await ask()).toBe('too_many')
    expect(await door({ do: 'forgot', who: 'hal' })).toEqual({ sent: true })
    expect(await door({ do: 'link', secret: secret() })).toBe('unknown_secret')
    server.state.mail = false
    expect(await ask()).toBe('no_mail')
    server.state.mail = true
  })

  it('the code for a forgotten password says it too, but only of the address it went to', async () => {
    const code = () => server.letters.at(-1)!.text.match(/\b\d{8}\b/)![0]
    const iris = await person('iris')
    await door({ do: 'forgot', who: 'iris' })
    const old = code()
    await door({ do: 'email', secret: iris.s, email: 'iris2@example.com', password: PASSWORD })
    const reset = (c: string) => door({ do: 'reset', who: 'iris', code: c, password: 'dominadas 12', secret: iris.s })
    expect(await reset(old)).toBe('wrong_code')
    await door({ do: 'forgot', who: 'iris' })
    expect(await reset(code())).toMatchObject({ email: 'iris2@example.com', proved: true })
  })
})

describe('accounts: continue with Google', () => {
  const random = () => randomBytes(32).toString('base64url')
  type Says = Record<string, unknown> & { sub: string; email: string }
  type Missing = { ticket: string; email: string; account: boolean }
  /** To Google's page and back: what the phone asks for then. */
  async function trip(says: Says, more: Record<string, unknown> = {}) {
    const [state, verifier] = [random(), random()]
    const { url } = (await door({ do: 'ask_google', state, challenge: createHash('sha256').update(verifier).digest('base64url') })) as unknown as { url: string }
    const q = new URL(server.atGoogle(url, says)).searchParams
    expect(q.get('state')).toBe(state)
    return { do: 'google', code: q.get('code'), verifier, secret: secret(), ...more }
  }
  const google = async (says: Says, more = {}) => (await door(await trip(says, more))) as unknown as Account & Missing
  const code = () => server.letters.at(-1)!.text.match(/\b\d{8}\b/)![0]

  it('asks it only for the email, and its answer is good once and for whoever asked', async () => {
    const [state, challenge] = [random(), random()]
    const { url } = (await door({ do: 'ask_google', state, challenge })) as unknown as { url: string }
    expect(url).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/)
    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      client_id: 'the app',
      redirect_uri: 'https://nico-ospitia.github.io/amethyst/',
      response_type: 'code',
      scope: 'openid email',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    })
    for (const more of [{ state: 'short' }, { challenge: '' }, { state: `${'a'.repeat(42)}&` }]) expect(await door({ do: 'ask_google', state, challenge, ...more })).toBe('bad_request')
    const lia = { sub: 'lia', email: 'lia@gmail.com' }
    const mine = await trip(lia)
    expect(await door({ ...mine, verifier: random() })).toBe('bad_google')
    const again = await trip(lia)
    expect(await door(again)).toMatchObject({ email: 'lia@gmail.com', account: false })
    expect(await door(again)).toBe('bad_google')
    expect(await door({ ...(await trip(lia)), secret: 'mine' })).toBe('bad_secret')
    server.state.google = false
    expect(await door({ do: 'ask_google', state, challenge })).toBe('no_google')
    expect(await door(again)).toBe('no_google')
    server.state.google = true
  })

  it('believes only what Google says to us, now and of an email it has verified', async () => {
    const it = { sub: 'odd', email: 'odd@gmail.com' }
    for (const more of [{ aud: 'another app' }, { iss: 'https://example.com' }, { iss: 'https://accounts.google.com.example.com' }, { exp: Date.now() / 1000 - 1 }, { email_verified: false }, { email_verified: 'no' }, { sub: '' }, { sub: 7 }, { email: 'odd' }, { email: null }])
      expect(await google({ ...it, ...more } as Says), JSON.stringify(more)).toBe('bad_google')
  })

  it('asks somebody new only for a username', async () => {
    const [says, s] = [{ sub: '1001', email: 'Noa@Gmail.com' }, secret()]
    const { ticket, ...rest } = await google(says)
    expect(rest).toEqual({ email: 'noa@gmail.com', account: false })
    const n = server.letters.length
    const join = (username: string, more = {}) => door({ do: 'join', ticket, username, secret: s, lang: 'en', ...more })
    expect(await join('n')).toBe('bad_username')
    expect(await join('eva')).toBe('username_taken')
    expect(await join('noa', { secret: 'mine' })).toBe('bad_secret')
    const [body, sum] = ticket.split('.')
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), google: 'eva' })).toString('base64url')
    for (const t of ['', undefined, `${forged}.${sum}`]) expect(await join('noa', { ticket: t })).toBe('bad_google')
    vi.setSystemTime(Date.now() + 61 * 60_000)
    expect(await join('noa')).toBe('bad_google')
    vi.useRealTimers()
    const noa = (await join('Noa')) as Account
    expect(noa).toEqual({ id: expect.any(String), username: 'noa', email: 'noa@gmail.com', proved: true, password: false })
    expect(await call('account_me', { secret: s })).toEqual(noa)
    // the email is Google's own: there's nothing to verify
    expect(server.letters.length).toBe(n)
    // the answer got lost: the same again is still them
    expect(await join('other')).toMatchObject({ id: noa.id, username: 'noa' })
    // from then on Google is enough, even if the email there is another by then
    expect(await google(says)).toMatchObject({ id: noa.id })
    expect(await google({ ...says, email: 'noa.new@gmail.com' })).toMatchObject({ id: noa.id, email: 'noa@gmail.com' })
    expect(await door({ do: 'login', who: 'noa', password: PASSWORD, secret: secret() })).toBe('wrong')
    expect(await count('accounts', `username = 'other'`)).toBe(0)
  })

  it('takes nobody into an account that was there, until its password says that it is theirs', async () => {
    const [sol, says] = [await person('sol'), { sub: '1002', email: 'sol@gmail.com' }]
    await door({ do: 'email', secret: sol.s, email: 'sol@gmail.com', password: PASSWORD })
    const first = await google(says)
    expect(first).toMatchObject({ email: 'sol@gmail.com', account: true })
    expect(first).not.toHaveProperty('username')
    expect(await door({ do: 'join', ticket: first.ticket, username: 'sol2', secret: secret() })).toBe('email_taken')
    const login = (password: string, more = {}) => door({ do: 'login', who: 'sol@gmail.com', password, ticket: first.ticket, secret: secret(), ...more })
    expect(await login('nope nope 1')).toBe('wrong')
    expect(await google(says)).toMatchObject({ account: true })
    // the ticket is of that email: it opens no other account
    const max = await person('max2')
    expect(await login(PASSWORD, { who: 'max2' })).toMatchObject({ id: max.id })
    expect(await google(says)).toMatchObject({ account: true })
    expect(await login(PASSWORD)).toMatchObject({ id: sol.id, proved: true, password: true })
    expect(await google(says)).toMatchObject({ id: sol.id })
    // somebody else has that address now: it isn't the same Google
    expect(await google({ ...says, sub: '1003' })).toMatchObject({ account: true })
    // when they change the email, the Google of the one before gets in no more
    await door({ do: 'email', secret: sol.s, email: 'sol@example.com', password: PASSWORD })
    expect(await google(says)).toMatchObject({ account: false })
  })

  it('or until the code that goes to their email does, if they forgot it', async () => {
    const says = { sub: '1004', email: 'uma@gmail.com' }
    await door({ do: 'signup', username: 'uma', email: 'uma@gmail.com', password: PASSWORD, secret: secret() })
    const { ticket } = await google(says)
    await door({ do: 'forgot', who: 'uma@gmail.com' })
    expect(await door({ do: 'reset', who: 'uma@gmail.com', code: code(), password: 'zancadas 40', ticket, secret: secret() })).toMatchObject({ username: 'uma', proved: true })
    expect(await google(says)).toMatchObject({ username: 'uma' })
  })

  it('takes them in at once when the email was verified, if it is of Google itself', async () => {
    const make = async (username: string, email: string) => {
      const r = (await door({ do: 'signup', username, email, password: PASSWORD, secret: secret(), lang: 'en' }, username)) as Account
      await door({ do: 'verify', token: server.letters.at(-1)!.text.match(/#en\.(\S+)/)![1] })
      return r.id
    }
    expect(await google({ sub: '1005', email: 'axel@gmail.com' })).toMatchObject({ account: false })
    const axel = await make('axel', 'axel@gmail.com')
    expect(await google({ sub: '1005', email: 'axel@gmail.com' })).toMatchObject({ id: axel, proved: true, password: true })
    // of any other address, Google only knows whose it was once: unless the company has its mail there
    const [lea, tom] = [await make('lea', 'lea@company.com'), await make('tom', 'tom@company.com')]
    expect(await google({ sub: '1006', email: 'lea@company.com' })).toMatchObject({ account: true })
    expect(await google({ sub: '1006', email: 'lea@company.com', hd: 'company.com' })).toMatchObject({ id: lea })
    expect(await google({ sub: '1007', email: 'tom@company.com' })).toMatchObject({ account: true })
    expect((await server.query('select google from private.accounts where id = $1', [tom]))[0].google).toBeNull()
    // and somebody new with one of those gets the link, as everybody
    const { ticket } = await google({ sub: '1008', email: 'ada@company.com' })
    expect(await door({ do: 'join', ticket, username: 'ada', secret: secret(), lang: 'en' })).toMatchObject({ proved: false })
    expect(server.letters.at(-1)!).toMatchObject({ to: 'ada@company.com', subject: 'Verify your email for Amethyst' })
  })

  it('knows the Gmail of an account, whoever of the two left the dots out', async () => {
    const s = secret()
    const nora = (await door({ do: 'signup', username: 'nora', email: 'noragem@gmail.com', password: PASSWORD, secret: s }, 'nora')) as Account
    const says = { sub: '1020', email: 'nora.gem@gmail.com' }
    const first = await google(says)
    expect(first).toMatchObject({ email: 'nora.gem@gmail.com', account: true })
    expect(await door({ do: 'join', ticket: first.ticket, username: 'nora2', secret: secret() })).toBe('email_taken')
    expect(await door({ do: 'login', who: first.email, password: PASSWORD, ticket: first.ticket, secret: secret() })).toMatchObject({ id: nora.id, email: 'noragem@gmail.com', proved: true })
    expect(await google(says)).toMatchObject({ id: nora.id })
    // it can be written as Google does, and it goes on being verified and getting in
    expect(await door({ do: 'email', secret: s, email: 'nora.gem@gmail.com', password: PASSWORD })).toEqual({ id: nora.id, username: 'nora', email: 'nora.gem@gmail.com', proved: true, password: true })
    expect(await google(says)).toMatchObject({ id: nora.id, email: 'nora.gem@gmail.com', proved: true })
    // once it's verified, whoever comes with Google gets in at once
    const jade = (await door({ do: 'signup', username: 'jade', email: 'jade.gem@gmail.com', password: PASSWORD, secret: secret(), lang: 'en' }, 'jade')) as Account
    await door({ do: 'verify', token: server.letters.at(-1)!.text.match(/#en\.(\S+)/)![1] })
    expect(await google({ sub: '1021', email: 'jadegem@googlemail.com' })).toMatchObject({ id: jade.id, email: 'jade.gem@gmail.com', proved: true })
    // and if it wasn't, writing it another way sends the link again, to that one
    const ruth = secret()
    await door({ do: 'signup', username: 'ruth', email: 'ruthgem@gmail.com', password: PASSWORD, secret: ruth }, 'ruth')
    expect(await door({ do: 'email', secret: ruth, email: 'ruth.gem@gmail.com', password: PASSWORD, lang: 'en' })).toMatchObject({ email: 'ruth.gem@gmail.com', proved: false })
    expect(server.letters.at(-1)!).toMatchObject({ to: 'ruth.gem@gmail.com', subject: 'Verify your email for Amethyst' })
  })

  it('starts clean where an account was left half done, and leaves nothing behind when it fails', async () => {
    await server.asAuth(`insert into auth.users (email, encrypted_password) values ('mid@gmail.com', 'known to who began it')`)
    const half = (await server.query(`select id from auth.users where email = 'mid@gmail.com'`))[0].id
    const { ticket } = await google({ sub: '1009', email: 'mid@gmail.com' })
    await server.exec(`create function private.late() returns trigger language plpgsql as $$ begin raise unique_violation; end $$;
      create trigger late before insert on private.accounts for each row execute function private.late()`)
    expect(await door({ do: 'join', ticket, username: 'mid', secret: secret() })).toBe('username_taken')
    await server.exec('drop trigger late on private.accounts; drop function private.late()')
    expect(await server.query(`select 1 from auth.users where email = 'mid@gmail.com'`)).toEqual([])
    const mid = (await door({ do: 'join', ticket, username: 'mid', secret: secret() })) as Account
    expect(mid).toMatchObject({ username: 'mid' })
    expect(mid.id).not.toBe(half)
  })

  it('who has no password makes one, or deletes the account, with a code from their email', async () => {
    const begin = async (username: string, sub: string) => {
      const { ticket } = await google({ sub, email: `${username}@gmail.com` })
      const s = secret()
      expect(await door({ do: 'join', ticket, username, secret: s }, username)).toMatchObject({ password: false })
      return s
    }
    const [s, other] = [await begin('abel', '1010'), secret()]
    expect(await google({ sub: '1010', email: 'abel@gmail.com' }, { secret: other })).toMatchObject({ username: 'abel' })
    expect(await door({ do: 'delete', secret: s, password: '' })).toBe('wrong_code')
    expect(await door({ do: 'password', secret: s, current: 'anything 1', password: 'gemelos 90' })).toBe('wrong_code')
    await door({ do: 'forgot', who: 'abel' })
    expect(server.letters.at(-1)!.to).toBe('abel@gmail.com')
    // without a password and without Google they'd have no way in
    expect(await door({ do: 'email', secret: s, email: 'abel@example.com', code: code() })).toBe('no_password')
    expect(await door({ do: 'password', secret: s, code: code(), password: 'corta1' })).toBe('weak_password')
    expect(await door({ do: 'password', secret: s, code: ` ${code()} `, password: 'gemelos 90' })).toMatchObject({ username: 'abel', password: true })
    expect(await call('account_me', { secret: s })).toMatchObject({ password: true })
    expect(await call('account_me', { secret: other })).toBe('unknown_secret')
    expect(await door({ do: 'login', who: 'abel', password: 'gemelos 90', secret: other })).toMatchObject({ username: 'abel' })
    // both get in, and from now on it's the password that's asked for
    expect(await google({ sub: '1010', email: 'abel@gmail.com' })).toMatchObject({ username: 'abel' })
    expect(await door({ do: 'delete', secret: s, code: code() })).toBe('wrong')

    const bea = await begin('bea', '1011')
    await door({ do: 'forgot', who: 'bea' })
    expect(await door({ do: 'delete', secret: bea, code: '00000000' })).toBe('wrong_code')
    expect(await door({ do: 'delete', secret: bea, code: code() })).toEqual({ deleted: true })
    expect(await google({ sub: '1011', email: 'bea@gmail.com' })).toMatchObject({ account: false })
  })
})

describe('accounts: the backup', () => {
  it('keeps the copies of each one apart', async () => {
    const [ann, bob] = [await person('ann'), await person('bob')]
    expect(await call('copy_list', { secret: ann.s })).toEqual([])
    expect(await call('copy_get', { secret: ann.s })).toBeUndefined()
    await save(ann.s, 1)
    const { id } = (await save(ann.s, 2)) as { id: number }
    await save(bob.s, 9)
    expect((await call<Copies>('copy_list', { secret: ann.s })) as Copies).toMatchObject([{ id, workouts: 2 }, { workouts: 1 }])
    expect(await call('copy_get', { secret: ann.s })).toMatchObject({ id, workouts: 2, data: copy(2) })
    expect(await call('copy_get', { secret: ann.s, id: id - 1 })).toMatchObject({ workouts: 1 })
    expect(await call('copy_get', { secret: bob.s, id })).toBeUndefined()
    expect(await call('copy_list', { secret: secret() })).toBe('unknown_secret')
    expect(await call('copy_save', { secret: ann.s, data: { app: 'other' }, workouts: 0, last_workout: null })).toBe('bad_data')
    expect(await call('copy_save', { secret: ann.s, data: null, workouts: 0, last_workout: null })).toBe('bad_data')
    expect(await call('copy_save', { secret: ann.s, data: copy(0, { pad: 'x'.repeat(10_000_000) }), workouts: 0, last_workout: null })).toBe('too_big')
  })

  it('keeps the newest 30 and one per month', async () => {
    const cat = await person('cat')
    await server.query(`insert into private.account_copies (account, created_at, workouts, bytes, data)
      select '${cat.id}', timestamptz '2026-11-30' - n * interval '1 day', 200 - n, 10, '{}' from generate_series(0, 99) n`)
    await save(cat.s, 201)
    const list = (await call<Copies>('copy_list', { secret: cat.s })) as Copies
    expect(list.slice(0, 30).map((c) => c.workouts)).toEqual([201, ...Array.from({ length: 29 }, (_, i) => 200 - i)])
    // the last ones of October, September and August
    expect(list.slice(30).map((c) => new Date(c.created_at).toISOString().slice(0, 10))).toEqual(['2026-10-31', '2026-09-30', '2026-08-31'])
  })

  it('as far as they fit in 4 MB, and always three', async () => {
    const dan = await person('dan')
    // text that can't be made much smaller, 2 MB each
    const noise = `(select string_agg(md5(random()::text || g), '') from generate_series(1, 62000) g)`
    const add = (n: number) =>
      server.query(`insert into private.account_copies (account, created_at, workouts, bytes, data) select '${dan.id}', now() - interval '1 hour' * ${10 - n}, ${n}, 1, jsonb_build_object('t', ${noise})`)
    for (let n = 1; n <= 5; n++) await add(n)
    await save(dan.s, 6)
    expect(((await call<Copies>('copy_list', { secret: dan.s })) as Copies).map((c) => c.workouts)).toEqual([6, 5, 4])
    // with no room left for anybody, three each
    const eli = await person('eli')
    for (let n = 1; n <= 5; n++) await save(eli.s, n)
    expect(await count('account_copies', `account = '${eli.id}'`)).toBe(5)
    await crowded(true)
    await save(eli.s, 6)
    await crowded(false)
    expect(((await call<Copies>('copy_list', { secret: eli.s })) as Copies).map((c) => c.workouts)).toEqual([6, 5, 4])
  })
})

describe('accounts: what there was before them', () => {
  const KEY = 'K7QM3XRAPZ9DH2VWT6NBEJ4C'

  it('takes the copies of the backup key, without touching them, once', async () => {
    const old = (workouts: number) => call('backup_save', { key: KEY, data: copy(workouts, { friends: { secret: 'old', name: 'Fay' } }), workouts, last_workout: '2026-12-20T10:00:00Z' })
    await old(1)
    await old(2)
    const fay = await person('fay')
    expect(await call('account_bring', { secret: fay.s, key: 'ABCDEFGHJKMNPQRSTVWXYZ01' })).toEqual({ copies: 0, friends: false })
    expect(await call('account_bring', { secret: fay.s, key: 'mine' })).toEqual({ copies: 0, friends: false })
    expect(await call('account_bring', { secret: secret(), key: KEY })).toBe('unknown_secret')
    expect(await call('account_bring', { secret: fay.s, key: KEY })).toEqual({ copies: 2, friends: false })
    const list = (await call<Copies>('copy_list', { secret: fay.s })) as Copies
    expect(list).toMatchObject([{ workouts: 2, last_workout: '2026-12-20T10:00:00+00:00' }, { workouts: 1 }])
    // the secret that was in them isn't there: it opens nothing now
    expect(await call('copy_get', { secret: fay.s })).toMatchObject({ data: copy(2) })
    // again: only what another phone, still with the old version, saved meanwhile
    await old(3)
    expect(await call('account_bring', { secret: fay.s, key: KEY })).toEqual({ copies: 1, friends: false })
    expect(await count('backups')).toBe(3)
    expect(await call('backup_list', { key: KEY })).toMatchObject({ claimed: true })
  })

  it('takes the place in Friends with everything it has, and its old secret opens nothing', async () => {
    const [was, pal] = [secret(), secret()]
    const me = (await call<{ me: { code: string } }>('friends_join', { secret: was, name: 'Gus', look: {}, sharing: true })) as { me: { code: string } }
    await call('friends_share', { secret: was, board: { v: 1 }, workouts: [{ id: 'w1', start: 1_700_000_000_000, data: { n: 1 } }] })
    await call('friends_join', { secret: pal, name: 'Hal', look: {}, sharing: true })
    await call('friends_ask', { secret: pal, code: me.me.code })
    const gus = await person('gus')
    // the account isn't in Friends yet, and the phone is in the account
    expect(await call('friends_state', { secret: gus.s })).toBe('not_in')
    expect(await call('account_bring', { secret: gus.s, friends: 'nope' })).toEqual({ copies: 0, friends: false })
    expect(await call('account_bring', { secret: gus.s, friends: was })).toEqual({ copies: 0, friends: true })
    expect(await call('account_bring', { secret: gus.s, friends: was })).toEqual({ copies: 0, friends: true })
    expect(await call('friends_state', { secret: gus.s })).toMatchObject({ me: { name: 'Gus', sharing: true, shared: 1 }, asked_me: [{ name: 'Hal', username: null }] })
    expect(await call('friends_state', { secret: was })).toBe('unknown_secret')
    // another account can't take it with the old secret, nor a second one of its own
    const ian = await person('ian')
    expect(await call('account_bring', { secret: ian.s, friends: was })).toEqual({ copies: 0, friends: false })
    expect(await call('account_bring', { secret: gus.s, friends: pal })).toEqual({ copies: 0, friends: true })
    // who hasn't updated the app goes on as before
    expect(await call('friends_state', { secret: pal })).toMatchObject({ i_asked: [{ name: 'Gus', username: 'gus' }] })
  })
})

describe('accounts: Friends', () => {
  type State = { me: { name: string }; friends: { id: number; name: string; username: string | null }[]; asked_me: { id: number; username: string }[]; i_asked: { username: string }[]; person?: number }

  it('is for whoever turns it on, and friends are found by their username', async () => {
    const [kim, lou, moe] = [await person('kim'), await person('lou'), await person('moe')]
    const join = (s: string, name: string) => call<State>('friends_join', { secret: s, name, look: {}, sharing: true })
    expect(await join(kim.s, 'Kim')).toMatchObject({ me: { name: 'Kim', sharing: true } })
    // from another phone of the same account it's the same person, as they left it
    const second = secret()
    await door({ do: 'login', who: 'kim', password: PASSWORD, secret: second })
    expect(await join(second, 'Kimberly')).toMatchObject({ me: { name: 'Kim' } })
    expect(await call('friends_ask', { secret: kim.s, code: 'lou' })).toBe('not_in_friends')
    expect(await call('friends_ask', { secret: kim.s, code: 'nobody' })).toBe('no_such_code')
    expect(await call('friends_ask', { secret: kim.s, code: 'Kim' })).toBe('own_code')
    await join(lou.s, 'Lou')
    const asked = (await call<State>('friends_ask', { secret: kim.s, code: ' LOU ' })) as State
    expect(asked.i_asked).toMatchObject([{ username: 'lou' }])
    const st = (await call<State>('friends_state', { secret: lou.s })) as State
    expect(st.asked_me).toMatchObject([{ username: 'kim' }])
    expect(await call('friends_accept', { secret: lou.s, person: st.asked_me[0].id })).toMatchObject({ friends: [{ name: 'Kim', username: 'kim' }] })
    // a code from before, in an old invitation, still finds its owner; a username that looks like one, too
    await server.query(`update private.friend_people set code = 'ABCDEFGH' where account = '${moe.id}'`)
    await join(moe.s, 'Moe')
    await server.query(`update private.friend_people set code = 'ABCDEFGH' where account = '${moe.id}'`)
    const twin = await person('abcdefgh')
    await join(twin.s, 'Twin')
    expect(((await call<State>('friends_ask', { secret: kim.s, code: 'ABCDEFGH' })) as State).i_asked).toMatchObject([{ username: 'moe' }])
    expect(((await call<State>('friends_ask', { secret: kim.s, code: 'abcdefgh' })) as State).i_asked).toMatchObject([{ username: 'abcdefgh' }, { username: 'moe' }])
    expect(((await call<State>('friends_ask', { secret: lou.s, code: 'TW1NTW1N' })) as unknown) as string).toBe('no_such_code')
  })

  it('takes only names of letters, as the app does', async () => {
    const nat = await person('nat')
    const join = (name: string) => call<State>('friends_join', { secret: nat.s, name, look: {} })
    for (const name of ['N', '', '  ', '😀 Nat', 'Nat!', '1Nat', '-Nat', 'Nat_', 'N'.repeat(31), 'Nat@home', '<b>Nat']) expect(await join(name), name).toBe('bad_name')
    expect(await join('  Ñusta  O’Neil-Ríos Jr. ')).toMatchObject({ me: { name: "Ñusta O'Neil-Ríos Jr." } })
    expect(await call('friends_edit', { secret: nat.s, name: 'Nat 2' })).toMatchObject({ me: { name: 'Nat 2' } })
  })

  it('leaving it keeps the account; deleting the account takes everything', async () => {
    const [ora, pam] = [await person('ora'), await person('pam')]
    for (const [p, name] of [[ora, 'Ora'], [pam, 'Pam']] as const) {
      await call('friends_join', { secret: p.s, name, look: {}, sharing: true })
      await call('friends_share', { secret: p.s, board: { v: 1 }, workouts: [{ id: 'w', start: 1_700_000_000_000, data: { n: 1 } }] })
      await save(p.s, 3)
    }
    const { person: pid } = (await call<State>('friends_ask', { secret: ora.s, code: 'pam' })) as State
    const oid = ((await call<State>('friends_state', { secret: pam.s })) as State).asked_me[0].id
    await call('friends_accept', { secret: pam.s, person: oid })
    await call('friends_react', { secret: ora.s, person: pid, workout: 'w', kind: 'horse' })
    await call('friends_react', { secret: pam.s, person: oid, workout: 'w', kind: 'horse' })
    await call('friends_tag', { secret: ora.s, tags: { w: [pid] } })
    await call('friends_photo', { secret: ora.s, photo: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(120)]).toString('base64') })

    await call('friends_leave', { secret: pam.s })
    expect(await call('friends_state', { secret: pam.s })).toBe('not_in')
    expect(await call('account_me', { secret: pam.s })).toMatchObject({ username: 'pam' })
    expect(await call('copy_list', { secret: pam.s })).toHaveLength(1)
    // friends again, to see that nothing of the other stays
    await call('friends_join', { secret: pam.s, name: 'Pam', look: {}, sharing: true })
    await call('friends_ask', { secret: pam.s, code: 'ora' })
    await call('friends_accept', { secret: ora.s, person: ((await call<State>('friends_state', { secret: ora.s })) as State).asked_me[0].id })
    await call('friends_react', { secret: pam.s, person: oid, workout: 'w', kind: 'horse' })

    expect(await door({ do: 'delete', secret: ora.s, password: 'nope nope 1' })).toBe('wrong')
    expect(await door({ do: 'delete', secret: ora.s, password: PASSWORD })).toEqual({ deleted: true })
    expect(await call('account_me', { secret: ora.s })).toBe('unknown_secret')
    expect(await server.query(`select 1 from auth.users where email = 'ora@example.com'`)).toEqual([])
    for (const t of ['account_copies', 'account_phones']) expect(await count(t, `account = '${ora.id}'`), t).toBe(0)
    for (const t of ['friend_workouts', 'friend_reactions', 'friend_photos', 'friend_tags']) expect(await count(t, `person = ${oid}`), t).toBe(0)
    expect(await call('friends_state', { secret: pam.s })).toMatchObject({ friends: [] })
    // the username is free again
    expect(await person('ora')).toMatchObject({ username: 'ora' })
  })
})

describe('accounts: who can do what', () => {
  it('the tables are out of reach, the app has its functions and only the server has the others', async () => {
    const tables = await server.query(`select c.relname as t, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'private' and c.relkind = 'r'`)
    expect(tables.length).toBeGreaterThan(12)
    for (const { t, rls } of tables) {
      expect(rls, t).toBe(true)
      for (const role of ['anon', 'authenticated', 'service_role'])
        expect((await server.query(`select has_table_privilege($1, $2, 'select, insert, update, delete') as ok`, [role, `private.${t}`]))[0].ok, `${role} on ${t}`).toBe(false)
    }
    const fns = await server.query(`select p.proname as f, n.nspname as schema, p.prosecdef as definer, p.proconfig as path,
        has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
        has_function_privilege('service_role', p.oid, 'execute') as server
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')`)
    for (const r of fns) {
      const admin = String(r.f).startsWith('amethyst_admin_')
      expect([r.anon, r.authenticated, r.server], String(r.f)).toEqual([r.schema === 'public' && !admin, false, admin])
      // the two of `private` that run as their owner do it when Supabase Auth deletes somebody (up to Postgres 17)
      expect(r.definer, String(r.f)).toBe(r.schema === 'public' || /_unfriended$/.test(String(r.f)))
      expect(r.path, String(r.f)).toEqual(['search_path=""'])
    }
    expect(fns.filter((r) => String(r.f).startsWith('amethyst_admin_'))).toHaveLength(11)
  })
})
