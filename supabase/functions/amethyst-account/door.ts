import { codeLetter, langOf, linkLetter, type Letter } from './letter.ts'
import { cleanCode, cleanEmail, cleanUsername, CODE_LENGTH, isEmail, isPassword, isUsername } from './rules.ts'
import { seal, unseal } from './seal.ts'

/*
 * What the function does with each request. Nothing of Deno's or Supabase's is here (index.ts puts it), so that
 * tests/accounts-sql.test.ts can run it on the real SQL.
 *
 * A request is { do, … } and says no with { error: a word }. Whoever gets in sends the secret that their phone made up,
 * and from then on the phone goes with it to the functions of the database.
 */

interface Person {
  id: string
  email: string
  /** without one, an account that was left half done: a person in Supabase Auth and nothing else */
  username: string | null
  /** whether they've proved that the email is theirs (amethyst_admin_find doesn't say it) */
  proved?: boolean
}

export interface Outside {
  /** Supabase Auth: it keeps the emails and the passwords */
  auth: {
    /** says their id. No('email_taken') if somebody has it */
    create(email: string, password: string): Promise<string>
    /** whether it's their password */
    check(email: string, password: string): Promise<boolean>
    change(id: string, to: { email?: string; password?: string }): Promise<void>
    remove(id: string): Promise<void>
  }
  /** an amethyst_admin_… function. What it fails with comes as a No */
  db<T>(fn: string, args: Record<string, unknown>): Promise<T>
  /** missing while there's no address to send from */
  mail?(to: string, letter: Letter): Promise<void>
  /** eight digits */
  code(): string
  /** the server's, to sign what goes out and has to come back */
  key: string
  /** what's still to be done once it has answered */
  later(rest: Promise<unknown>): void
}

/** Where the app is. The links of the emails open its verify.html (src/verify.ts). */
const APP = 'https://nico-ospitia.github.io/amethyst/'
/** in minutes */
const WEEK = 7 * 24 * 60

/** Something the person can be told. */
export class No extends Error {
  readonly word: string
  readonly status: number
  constructor(word: string, status = 400) {
    super(word)
    this.word = word
    this.status = status
  }
}

type Ask = Record<string, unknown>
const text = (v: unknown, max = 300) => (typeof v === 'string' ? v.slice(0, max) : '')
/** A code is only good for the address it went to: if the account's is another by then, it isn't its code. */
const sent = (code: string, u: Person) => `${code} ${u.email}`

function secretOf(ask: Ask): string {
  const secret = text(ask.secret)
  if (!/^[0-9A-HJKMNP-TV-Z]{24}$/.test(secret)) throw new No('bad_secret')
  return secret
}

export async function answer(raw: unknown, ip: string, out: Outside): Promise<{ status: number; body: unknown }> {
  const ask = (raw && typeof raw === 'object' ? raw : {}) as Ask

  const may = async (what: string, who = '') => {
    const why = await out.db<string | null>('amethyst_admin_allow', { p_what: what, p_ip: ip, p_who: who })
    if (why) throw new No(why, 429)
  }
  const find = (who: string) => out.db<Person | null>('amethyst_admin_find', { p_who: who })
  const open = (id: string, username?: string) => out.db<Person>('amethyst_admin_open', { p_user: id, p_secret: secretOf(ask), ...(username && { p_username: username }) })
  const right = async (u: Person, password: string) => {
    await may('login', u.id)
    return out.auth.check(u.email, password)
  }
  /** Whose phone it is. */
  const phone = async () => {
    const u = await out.db<Person | null>('amethyst_admin_phone', { p_secret: secretOf(ask) })
    if (!u) throw new No('unknown_secret')
    return u
  }
  /** The same, for what also asks for the password. */
  const me = async (password: string) => {
    const u = await phone()
    if (!(await right(u, password))) throw new No('wrong')
    return u
  }
  /** They have that address: they opened its link, or typed its code. Null if it isn't their account's any more. */
  const prove = (id: string, email: string) => out.db<Person | null>('amethyst_admin_prove', { p_user: id, p_email: email })
  /** The link that says it. It's counted with the codes, but apart from those of whoever asks for one. */
  const sendLink = async (u: Person) => {
    if (!out.mail) throw new No('no_mail', 503)
    await may('forgot', `link ${u.id}`)
    await may('mail')
    // (after the #, so that it isn't in the records of whoever serves the page)
    const link = `${APP}verify.html#${langOf(ask.lang)}.${await seal(out.key, 'email', { id: u.id, email: u.email }, WEEK)}`
    await out.mail(u.email, linkLetter(link, u.username!, ask.lang))
  }
  /** On its way while they go on: if it can't be sent, there's a button in Settings. An app from before links doesn't say
   *  its language, and doesn't have the page they open either. */
  const linkLater = (u: Person) => {
    if (ask.lang && !u.proved) out.later(sendLink(u).catch((e) => console.error('link', e instanceof Error ? e.message : e)))
    return u
  }

  const does: Record<string, () => Promise<unknown>> = {
    async signup() {
      const [username, email, password] = [cleanUsername(text(ask.username)), cleanEmail(text(ask.email)), text(ask.password)]
      secretOf(ask)
      if (!isUsername(username)) throw new No('bad_username')
      if (!isEmail(email)) throw new No('bad_email')
      if (!isPassword(password)) throw new No('weak_password')
      const [there, named] = await Promise.all([find(email), find(username)])
      if (there?.username) {
        // all of it the same: the answer got lost, or they had already signed up
        if (there.username === username && (await right(there, password))) return open(there.id)
        throw new No('email_taken')
      }
      if (named) throw new No('username_taken')
      await may('signup')
      // one left half done has nothing in it: it's this person's from now on
      const id = there ? there.id : await out.auth.create(email, password)
      if (there) await out.auth.change(id, { email, password })
      try {
        return linkLater(await open(id, username))
      } catch (e) {
        // somebody took the username meanwhile
        if (!there) await out.auth.remove(id).catch(() => {})
        throw e
      }
    },

    async login() {
      const who = cleanUsername(text(ask.who))
      secretOf(ask)
      const u = await find(who)
      if (!u?.username) {
        await may('login', who)
        throw new No('wrong')
      }
      if (!(await right(u, text(ask.password)))) throw new No('wrong')
      return open(u.id)
    },

    /** The answer is the same whether somebody has that name or not. */
    async forgot() {
      if (!out.mail) throw new No('no_mail', 503)
      const who = cleanUsername(text(ask.who))
      const u = await find(who)
      await may('forgot', u?.id ?? who)
      if (u?.username) {
        await may('mail')
        const code = out.code()
        await out.db('amethyst_admin_code', { p_user: u.id, p_code: sent(code, u) })
        await out.mail(u.email, codeLetter(code, u.username, ask.lang))
      }
      return { sent: true }
    },

    async reset() {
      const [who, code, password] = [cleanUsername(text(ask.who)), cleanCode(text(ask.code)), text(ask.password)]
      secretOf(ask)
      if (!isPassword(password)) throw new No('weak_password')
      const u = await find(who)
      if (!u?.username || code.length !== CODE_LENGTH || !(await out.db<boolean>('amethyst_admin_check', { p_user: u.id, p_code: sent(code, u) }))) throw new No('wrong_code')
      await out.auth.change(u.id, { password })
      await prove(u.id, u.email)
      await out.db('amethyst_admin_shut', { p_user: u.id })
      return open(u.id)
    },

    /** A new password, from inside: the other phones have to log in again. */
    async password() {
      const [current, password] = [text(ask.current), text(ask.password)]
      if (!isPassword(password)) throw new No('weak_password')
      if (current === password) throw new No('same_password')
      const u = await me(current)
      await out.auth.change(u.id, { password })
      await out.db('amethyst_admin_shut', { p_user: u.id, p_secret: secretOf(ask) })
      return u
    },

    async email() {
      const email = cleanEmail(text(ask.email))
      if (!isEmail(email)) throw new No('bad_email')
      const u = await me(text(ask.password))
      if (email !== u.email) {
        const there = await find(email)
        if (there?.username) throw new No('email_taken')
        // (one left half done, as in signup)
        if (there) await out.auth.remove(there.id)
        await out.auth.change(u.id, { email })
        return linkLater({ ...u, email, proved: false })
      }
      return u
    },

    /** The link again, or for the first time to whoever had the account from before. */
    async link() {
      const u = await phone()
      if (!u.proved) await sendLink(u)
      return u
    },

    /** Whoever opens it: on this phone, or on any other. */
    async verify() {
      const it = await unseal<{ id: string; email: string }>(out.key, 'email', text(ask.token, 1000))
      const u = it && (await prove(it.id, it.email))
      if (!u) throw new No('bad_link')
      return { username: u.username }
    },

    /** Everything of theirs goes with them: copies, phones and their place in Friends. */
    async delete() {
      const u = await me(text(ask.password))
      await out.auth.remove(u.id)
      return { deleted: true }
    },
  }

  try {
    const run = Object.hasOwn(does, text(ask.do)) ? does[text(ask.do)] : undefined
    if (!run) throw new No('bad_request')
    await may('call')
    return { status: 200, body: await run() }
  } catch (e) {
    if (e instanceof No) return { status: e.status, body: { error: e.word } }
    // what failed and where, never what they sent
    console.error(text(ask.do), e instanceof Error ? e.message : e)
    return { status: 500, body: { error: 'server' } }
  }
}
