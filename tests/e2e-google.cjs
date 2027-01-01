/*
 * Continue with Google on emulated phones: saying no there, somebody new, their second phone, an account that was there,
 * an iPhone that comes back to Safari instead of the app, and what's done in Settings without a password.
 *
 *   BASE=http://127.0.0.1:4173/amethyst/ SHOTS=/tmp/shots node tests/e2e-google.cjs
 *
 * Neither the server (tests/account-server.cjs) nor Google's page is the real one: this one says who they are and sends them
 * back at once.
 */
const { chromium, devices } = require('playwright')
const fs = require('fs')
const path = require('path')
const { createServer } = require('./account-server.cjs')
const { answer, begin, field, PASSWORD, press, serve } = require('./phone.cjs')

const BASE = process.env.BASE || 'http://127.0.0.1:4173/amethyst/'
const SHOTS = process.env.SHOTS || ''
const DPR = Number(process.env.DPR || 1)
const THERE = 'https://accounts.google.com/**'

let step = 0
function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg)
  console.log('  ✓ ' + msg)
}
async function until(cond, msg, ms = 12_000) {
  for (const end = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 150))) {
    if (await cond()) return assert(true, msg)
    if (Date.now() > end) assert(false, msg)
  }
}
async function shot(page, name) {
  if (!SHOTS) return
  fs.mkdirSync(SHOTS, { recursive: true })
  await page.waitForTimeout(600)
  await page.screenshot({ path: path.join(SHOTS, `google-${String(++step).padStart(2, '0')}-${name}.png`) })
}

let server
const errors = []

async function phone(browser, setUp, at = '') {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: DPR })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin })
  await serve(ctx, server)
  await setUp?.(ctx)
  const page = await ctx.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text()) && errors.push(m.text()))
  await page.goto(BASE + at, { waitUntil: 'networkidle' })
  return { ctx, page }
}
/** Who that phone is at Google's page. Nobody: they say no there. */
const google = (who, email = `${who}@gmail.com`) => (ctx) =>
  ctx.route(THERE, (route) => {
    const url = route.request().url()
    const back = who ? new URL(server.atGoogle(url, { sub: who, email })).search : `?error=access_denied&state=${new URL(url).searchParams.get('state')}`
    return route.fulfill({ status: 302, headers: { location: BASE + back } })
  })

const btn = (page, name) => page.getByRole('button', { name, exact: true })
const title = (page, name) => page.getByRole('heading', { name }).waitFor()
const says = (page, text) => page.getByText(text).first().waitFor()
const toast = (page, text) => page.locator('.toast', { hasText: text }).first().waitFor()
const options = async (page) => {
  await page.evaluate(() => void (location.hash = '#/settings'))
  await btn(page, 'Account options').click()
}
const option = (page, name) => page.locator('.sheet .menu-item', { hasText: name })
const code = (who) => server.letters.filter((l) => l.to === `${who}@gmail.com`).at(-1).text.match(/\b\d{8}\b/)[0]
const phones = async (who) => (await server.query('select 1 from private.account_phones p join private.accounts a on a.id = p.account where a.username = $1', [who])).length

;(async () => {
  server = await createServer()
  const browser = await chromium.launch()

  console.log('1. Somebody new')
  const a = await phone(browser, google(), '#/friends/eva')
  await answer(a.page, 'account')
  await shot(a.page, 'first-run')
  await press(a.page, 'Continue with Google')
  await a.page.waitForURL(BASE + '#/friends/eva')
  await field(a.page, 'Username').waitFor()
  assert(!server.calls.some((c) => c.do === 'google'), 'whoever says no at its page is back where they were')
  await a.ctx.unroute(THERE)
  await google('mia')(a.ctx)
  await press(a.page, 'Continue with Google')
  await title(a.page, 'Choose your username')
  await says(a.page, 'mia@gmail.com')
  assert(!/code|state/.test(a.page.url()), 'what Google says leaves the address')
  await field(a.page, 'Username').fill('m')
  await press(a.page, 'Create my account')
  await says(a.page, 'Between 3 and 20 characters, ending in a letter or a number.')
  await shot(a.page, 'username')
  await field(a.page, 'Username').fill('mia')
  await press(a.page, 'Create my account')
  await btn(a.page, 'Start').waitFor()
  assert(true, 'only a username is missing, and the questions go on')
  await begin(a.page)

  console.log('2. Their second phone')
  const b = await phone(browser, google('mia'))
  await press(b.page, 'I already have an account')
  await shot(b.page, 'log-in')
  await press(b.page, 'Continue with Google')
  await until(async () => (await phones('mia')) === 2, 'it is in at once')

  console.log('3. An account that was there, whose Gmail Google writes with a dot')
  await server.door({ do: 'signup', username: 'ana', email: 'ana@gmail.com', password: PASSWORD, secret: 'A'.repeat(24) })
  const c = await phone(browser, google('ana', 'a.na@gmail.com'))
  await press(c.page, 'I already have an account')
  await press(c.page, 'Continue with Google')
  await title(c.page, 'You already have an account')
  await press(c.page, 'I forgot my password')
  assert((await field(c.page, 'Username or email').inputValue()) === 'a.na@gmail.com', 'who forgot the password goes on with that email')
  await press(c.page, 'Back')
  await title(c.page, 'You already have an account')
  await field(c.page, 'Your password').fill('nope1234')
  await press(c.page, 'Log in')
  await says(c.page, "That's not your password.")
  await shot(c.page, 'once')
  await field(c.page, 'Your password').fill(PASSWORD)
  await press(c.page, 'Log in')
  await answer(c.page, 'ready')
  assert((await phones('ana')) === 2 && (await server.query("select google from private.accounts where username = 'ana'"))[0].google === 'ana', 'it asks for its password, once')

  console.log('4. An iPhone that comes back to Safari')
  let asked
  const app = await phone(browser, async (ctx) => {
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
    // the app stays as it was
    await ctx.route(THERE, (route) => ((asked = route.request().url()), route.fulfill({ status: 204 })))
  })
  await answer(app.page, 'account')
  const paste = field(app.page, 'Did Safari give you a code? Paste it here')
  assert(!(await paste.isVisible()), 'there is no code to paste yet')
  await press(app.page, 'Continue with Google')
  await until(() => asked, 'Google opens apart')
  await app.page.reload({ waitUntil: 'networkidle' })
  await paste.fill('hello')
  await says(app.page, "That isn't the code.")
  await shot(app.page, 'paste')
  const safari = await phone(browser, undefined, new URL(server.atGoogle(asked, { sub: 'teo', email: 'teo@gmail.com' })).search)
  await title(safari.page, 'Go back to Amethyst')
  await shot(safari.page, 'safari')
  await press(safari.page, 'Copy the code')
  await toast(safari.page, 'Copied')
  await paste.fill(await safari.page.evaluate(() => navigator.clipboard.readText()))
  await title(app.page, 'Choose your username')
  await field(app.page, 'Username').fill('teo')
  await press(app.page, 'Create my account')
  await begin(app.page)
  assert((await phones('teo')) === 1, 'the code it gives there gets into the app')
  await press(safari.page, 'Back')
  await btn(safari.page, 'Continue').waitFor()
  assert(true, 'and Safari begins as on any phone')

  console.log('5. Without a password')
  await options(a.page)
  assert(!(await option(a.page, 'Change my email').isVisible()), 'the email stays')
  await option(a.page, 'Create a password').click()
  await press(a.page, 'Send me the code')
  await says(a.page, 'We sent it to mia@gmail.com.')
  await field(a.page, 'New password').fill(PASSWORD)
  await field(a.page, 'Repeat it').fill(PASSWORD)
  await field(a.page, 'Code').fill(code('mia') === '12345678' ? '87654321' : '12345678')
  await press(a.page, 'Save')
  await says(a.page, 'That code is wrong or has expired.')
  await shot(a.page, 'password')
  await field(a.page, 'Code').fill(code('mia'))
  await press(a.page, 'Save')
  await toast(a.page, 'Password saved')
  await options(a.page)
  assert((await option(a.page, 'Change my password').isVisible()) && (await option(a.page, 'Change my email').isVisible()) && (await phones('mia')) === 1, 'one is made with a code from the email')

  await options(app.page)
  await option(app.page, 'Delete my account').click()
  await press(app.page, 'Send me the code')
  await field(app.page, 'Code').fill(code('teo'))
  await field(app.page, 'Type DELETE to confirm').fill('delete')
  await shot(app.page, 'delete')
  await press(app.page, 'Delete my account')
  await toast(app.page, 'Your account is deleted')
  assert((await server.query("select 1 from auth.users where email = 'teo@gmail.com'")).length === 0, 'and with another, the account is deleted')

  assert(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await browser.close()
  await server.close()
  console.log('ALL GOOGLE STEPS PASSED')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
