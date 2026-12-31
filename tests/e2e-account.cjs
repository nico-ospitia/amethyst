/*
 * The account on emulated phones: making one, the copies that are saved by themselves, without a connection and with
 * the server down, another phone that gets everything, a forgotten password, changing things, a phone that comes from
 * the backup key, one that somebody else used, logging out and deleting it.
 *
 *   BASE=http://127.0.0.1:4173/amethyst/ SHOTS=/tmp/shots node tests/e2e-account.cjs
 *
 * The server is the one inside this process (tests/account-server.cjs): never the real one.
 */
const { chromium, devices } = require('playwright')
const fs = require('fs')
const path = require('path')
const { createServer } = require('./account-server.cjs')
const { answer, begin, field, logIn, PASSWORD, press, serve, signUp, startEmpty } = require('./phone.cjs')

const BASE = process.env.BASE || 'http://127.0.0.1:4173/amethyst/'
const SHOTS = process.env.SHOTS || ''
const DPR = Number(process.env.DPR || 1)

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
  await page.screenshot({ path: path.join(SHOTS, `account-${String(++step).padStart(2, '0')}-${name}.png`) })
}

let server
const errors = []

async function phone(browser, before, at = '') {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: DPR })
  await serve(ctx, server)
  const page = await ctx.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text()) && errors.push(m.text()))
  await page.goto(BASE + at, { waitUntil: 'networkidle' })
  if (before) {
    await page.evaluate(before.run, before.with)
    await page.reload({ waitUntil: 'networkidle' })
  }
  return { ctx, page }
}

const btn = (page, name) => page.getByRole('button', { name, exact: true })
const says = (page, text) => page.getByText(text).first().waitFor()
const toast = (page, text) => page.locator('.toast', { hasText: text }).first().waitFor()
const card = (page) => page.locator('.account-card')
const status = (page) => page.locator('.account-card .cloud-line')
const openSettings = async (page) => {
  await btn(page, 'Settings').click()
  await page.getByRole('heading', { name: 'Your account' }).waitFor()
}
const option = async (page, name) => {
  await btn(page, 'Account options').click()
  await page.locator('.sheet .menu-item', { hasText: name }).click()
  await page.getByRole('dialog', { name }).waitFor()
}
const back = (page) => btn(page, 'Back').click()
/** The link of the newest email that has one, opened where the phone opens them: in its browser, that knows nothing of the app. */
async function openLink(browser, link = server.letters.map((l) => /verify\.html#\S+/.exec(l.text)?.[0]).filter(Boolean).at(-1)) {
  const { page } = await phone(browser, undefined, link)
  return page
}
/** The app closed and opened again. */
async function reopen(page) {
  await page.goto('about:blank')
  await page.goto(BASE, { waitUntil: 'networkidle' })
}
const copies = async (username) => (await server.query('select c.workouts from private.account_copies c join private.accounts a on a.id = c.account where a.username = $1 order by c.id', [username])).map((c) => c.workouts)
const workouts = async (page) => {
  await btn(page, 'History').click()
  await page.getByRole('heading', { name: 'History', level: 1 }).waitFor()
  await page.waitForTimeout(200)
  const n = await page.locator('.card.hist').count()
  await btn(page, 'Workout').click()
  return n
}

async function finishWorkout(page, exercise, w, r) {
  await startEmpty(page)
  await btn(page, 'Add exercises').first().click()
  await page.getByRole('searchbox', { name: 'Search exercises in English or Spanish' }).fill(exercise)
  await page.waitForTimeout(150)
  await page.locator('.sheet .ex-row', { hasText: exercise }).first().click()
  await btn(page, 'Add 1 exercise').click()
  const row = page.getByRole('region', { name: exercise }).locator('.set-row:not(.set-head)').first()
  await row.locator('input.num-in').nth(0).fill(String(w))
  await row.locator('input.num-in').nth(1).fill(String(r))
  await row.getByRole('button', { name: 'Mark set done' }).click()
  await btn(page, 'Finish').click()
  await page.locator('.sheet .confirm').getByRole('button', { name: 'Finish' }).click()
  await says(page, 'Workout complete')
}

;(async () => {
  server = await createServer()
  const browser = await chromium.launch()

  console.log('1. A new phone: some questions, and an account at the end')
  const a = await phone(browser)
  assert((await btn(a.page, 'Continue').isVisible()) && (await btn(a.page, 'I already have an account').isVisible()), 'it begins with the language, or with the account they have')
  await shot(a.page, 'hello')
  await answer(a.page, 'account')
  assert((await a.page.locator('.tabbar').count()) === 0 && server.calls.length === 0, 'the app waits behind the questions, and nothing is sent')
  await field(a.page, 'Username').fill('Eva Pérez!')
  await says(a.page, 'Only letters without accents, numbers, dots, hyphens and underscores, and it starts with a letter.')
  assert((await field(a.page, 'Username').inputValue()) === 'eva pérez!', 'odd characters are said as soon as they are typed')
  await shot(a.page, 'odd')
  await field(a.page, 'Username').fill('ev')
  await field(a.page, 'Email').fill('eva')
  await field(a.page, 'Password').fill('short')
  await press(a.page, 'Create account')
  await says(a.page, 'Between 3 and 20 characters, ending in a letter or a number.')
  await field(a.page, 'Username').fill('Eva')
  await press(a.page, 'Create account')
  await says(a.page, "That email doesn't look right.")
  await field(a.page, 'Email').fill('eva@example.com')
  await press(a.page, 'Create account')
  await until(async () => (await a.page.locator('.field.wrong').innerText()).includes('At least 8 characters'), 'and what is missing, under its field, when it is sent')
  await shot(a.page, 'wrong')
  await btn(a.page, 'Show the password').click()
  assert((await field(a.page, 'Password').getAttribute('type')) === 'text', 'the eye shows the password')
  await field(a.page, 'Password').fill(PASSWORD)
  server.state.down = true
  await press(a.page, 'Create account')
  await says(a.page, "Can't reach the server right now.")
  await shot(a.page, 'away')
  await btn(a.page, 'Continue without it for now').click()
  await begin(a.page)
  assert(await btn(a.page, 'Start workout').isVisible(), 'with the server down, the app opens without it')
  await openSettings(a.page)
  await says(a.page, 'What you log stays on this phone, without a copy, until you have an account.')
  await shot(a.page, 'nobody')
  server.state.down = false
  await btn(a.page, 'Create my account').click()
  await signUp(a.page, 'eva')
  await status(a.page).filter({ hasText: 'Backed up today' }).waitFor()
  const who = await card(a.page).innerText()
  assert(who.includes('@eva') && who.includes('eva@example.com') && who.includes('0 workouts'), 'Settings says who it is, and that it is backed up')
  assert(who.includes('Open the link in the email we sent you.') && server.letters.length === 1 && server.letters[0].to === 'eva@example.com', 'and that the email has to be verified: its link is on its way')
  await shot(a.page, 'settings')
  server.state.down = true
  const link = await openLink(browser)
  await says(link, "It couldn't be verified")
  await shot(link, 'link-away')
  server.state.down = false
  await press(link, 'Try again')
  await says(link, 'Your email is verified')
  assert((await link.locator('main').innerText()).includes('@eva, you can go back to Amethyst.'), 'the link opens a page that says it is verified, without being in')
  await shot(link, 'link')
  await a.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await a.page.getByLabel('Verified').waitFor()
  assert(!(await card(a.page).innerText()).includes('Open the link'), 'and back in the app, so does Settings')
  await shot(a.page, 'verified')

  console.log('2. Finishing a workout saves a copy by itself')
  await back(a.page)
  await finishWorkout(a.page, 'Barbell Bench Press', 80, 5)
  const line = a.page.locator('.cloud-summary .cloud-line')
  await line.filter({ hasText: 'Backed up today' }).filter({ hasText: '1 workout' }).waitFor({ timeout: 15_000 })
  assert((await copies('eva')).at(-1) === 1, 'the summary says so, and it has the workout')
  await btn(a.page, 'Done').click()

  console.log('3. Without a connection: it waits, then uploads')
  await a.ctx.setOffline(true)
  await finishWorkout(a.page, 'Barbell Squat', 100, 5)
  await line.filter({ hasText: 'offline' }).waitFor()
  assert(true, 'the summary says it will be backed up later')
  await a.ctx.setOffline(false)
  await line.filter({ hasText: '2 workouts' }).waitFor({ timeout: 15_000 })
  assert((await copies('eva')).at(-1) === 2, 'and it is, as soon as the connection is back')
  await btn(a.page, 'Done').click()

  console.log('4. Another phone')
  const b = await phone(browser)
  await answer(b.page, 'account')
  await field(b.page, 'Username').fill('eva')
  await field(b.page, 'Email').fill('other@example.com')
  await field(b.page, 'Password').fill(PASSWORD)
  await press(b.page, 'Create account')
  await says(b.page, 'Somebody already has that username.')
  assert((await b.page.locator('.field.wrong label').innerText()) === 'Username', 'a username can only be of one person')
  await press(b.page, 'Log in')
  await back(b.page)
  await b.page.getByRole('heading', { name: 'Create your account' }).waitFor()
  await press(b.page, 'Log in')
  await field(b.page, 'Username or email').fill('EVA@example.com')
  await field(b.page, 'Password').fill('nope1234')
  // the character iPhones hide it behind, and everybody else's
  const ours = await b.page.evaluate(() => Promise.all(['●', '•'].map(async (c) => (await document.fonts.load('16px Dots', c)).length)))
  assert(ours.join() === '1,1', "the password's dots are ours, on iPhones too")
  await b.page.evaluate(() => {
    const play = Element.prototype.animate
    window.moved = []
    Element.prototype.animate = function (...how) {
      window.moved.push(this.type || this.className)
      return play.apply(this, how)
    }
  })
  await press(b.page, 'Log in')
  await says(b.page, "That username and password don't match.")
  assert((await b.page.evaluate(() => window.moved.join())) === 'password', 'and when it is wrong they shake, but not their box')
  await shot(b.page, 'login-wrong')
  await logIn(b.page, 'EVA@example.com')
  await toast(b.page, 'Restored 2 workouts')
  assert((await workouts(b.page)) === 2, 'logging in, by username or by email, brings the workouts')
  await shot(b.page, 'home')

  console.log('5. A forgotten password')
  const c = await phone(browser)
  await press(c.page, 'I already have an account')
  await field(c.page, 'Username or email').fill('eva')
  await btn(c.page, 'I forgot my password').click()
  assert((await field(c.page, 'Username or email').inputValue()) === 'eva', 'the username comes along')
  server.state.mail = false
  await press(c.page, 'Send me the code')
  await c.page.locator('.form-error').waitFor()
  await shot(c.page, 'no-mail')
  server.state.mail = true
  await press(c.page, 'Send me the code')
  await c.page.getByRole('heading', { name: 'Check your email' }).waitFor()
  const letter = server.letters.at(-1)
  assert(letter.to === 'eva@example.com', 'a code goes to the email of the account')
  const code = letter.text.match(/\d{8}/)[0]
  await field(c.page, 'Code').fill(`${code.slice(0, 4)} ${code.slice(4)}`)
  assert((await field(c.page, 'Code').inputValue()) === code, 'the code can be pasted as it comes')
  await field(c.page, 'New password').fill('other1234')
  await field(c.page, 'Repeat it').fill('other123')
  await press(c.page, 'Save and log in')
  await says(c.page, "It isn't the same as the one above.")
  await shot(c.page, 'code')
  await field(c.page, 'Repeat it').fill('other1234')
  await press(c.page, 'Save and log in')
  await toast(c.page, 'Restored 2 workouts')
  assert((await workouts(c.page)) === 2, 'and with it, a new password and everything back')
  const saves = () => server.calls.filter((x) => x.fn === 'amethyst_copy_save').length
  const before = saves()
  await finishWorkout(b.page, 'Barbell Squat', 105, 5)
  await until(() => saves() > before, 'the other phones find out when they want to save something')
  await btn(b.page, 'Done').click()
  await btn(b.page, 'Start workout').waitFor()
  assert((await b.page.locator('.enter').count()) === 0, 'which does not stop whoever is using them')
  await reopen(b.page)
  await says(b.page, 'This phone is no longer in the account of @eva')
  assert((await field(b.page, 'Username or email').inputValue()) === 'eva', 'but opened again, they have to log in')
  await shot(b.page, 'out')
  await logIn(b.page, 'eva', 'other1234')
  assert((await workouts(b.page)) === 3, 'with what was logged meanwhile still there')
  await until(async () => (await copies('eva')).at(-1) === 3, 'and then in the account')

  console.log('6. Changing things')
  await openSettings(b.page)
  await btn(b.page, 'Account options').click()
  await shot(b.page, 'options')
  await b.page.waitForFunction(() => document.activeElement?.closest('.sheet'))
  await b.page.keyboard.press('Escape')
  await option(b.page, 'Change my username')
  await field(b.page, 'Username').fill('eva.lifts')
  await shot(b.page, 'username')
  await btn(b.page, 'Save').click()
  await toast(b.page, 'Now you are @eva.lifts')
  await option(b.page, 'Change my email')
  await field(b.page, 'New email').fill('eva.lifts@example.com')
  await field(b.page, 'Your password').fill('nope1234')
  await btn(b.page, 'Save').click()
  await says(b.page, "That's not your password.")
  await field(b.page, 'Your password').fill('other1234')
  await btn(b.page, 'Save').click()
  await toast(b.page, 'Email changed')
  assert((await card(b.page).innerText()).includes('eva.lifts@example.com'), 'the username and the email')
  const sent = server.letters.length
  await press(b.page, 'Send it again')
  await until(() => server.letters.length > sent, 'which has its own link, and another if it gets lost')
  const stale = await openLink(browser, /verify\.html#\S+/.exec(server.letters[0].text)[0].replace('#en', '#es'))
  await says(stale, 'Este enlace ya no sirve')
  await shot(stale, 'link-old')
  await option(b.page, 'Change my password')
  await field(b.page, 'Your password now').fill('other1234')
  await field(b.page, 'New password').fill(PASSWORD)
  await field(b.page, 'Repeat it').fill(PASSWORD)
  await shot(b.page, 'password')
  await btn(b.page, 'Save').click()
  await toast(b.page, 'Password changed')
  assert((await btn(b.page, 'Account options').isVisible()) && (await server.query('select 1 from private.account_phones')).length === 1, 'the password, and only this phone stays in')
  await btn(b.page, 'Back up now').click()
  await toast(b.page, 'Backed up')
  await b.page.clock.install()
  await reopen(b.page)
  await startEmpty(b.page)
  await b.page.clock.fastForward(50_000)
  await b.page.waitForTimeout(600)
  const training = async () => (await server.query("select data from private.account_copies c join private.accounts a on a.id = c.account where a.username = 'eva.lifts' order by c.id desc limit 1"))[0].data.sessions.some((s) => !s.end)
  assert(!(await training()), 'a workout in progress is not in the account yet')
  await b.page.clock.fastForward(11_000)
  await until(training, 'after a minute with the app open, it is')
  await btn(b.page, 'Workout options').click()
  await b.page.locator('.sheet .menu-item', { hasText: 'Discard' }).click()
  await b.page.locator('.sheet .confirm').getByRole('button', { name: 'Discard' }).click()
  await until(async () => !(await training()), 'and it leaves the account when it is discarded')

  console.log('7. Somebody else on a phone that was hers')
  await openSettings(a.page)
  await btn(a.page, 'Back up now').click()
  await says(a.page, 'This phone is no longer in the account of @eva. What you log stays here until you log in.')
  assert((await a.page.locator('.toast').count()) === 0, 'a phone that was taken out says so in its place')
  await shot(a.page, 'taken-out')
  await btn(a.page, 'Log in').click()
  await back(a.page)
  await press(a.page, 'Create my account')
  await field(a.page, 'Username').fill('leo')
  await field(a.page, 'Email').fill('leo@example.com')
  await field(a.page, 'Password').fill(PASSWORD)
  await press(a.page, 'Create my account')
  await a.page.getByRole('heading', { name: 'Whose workouts are these?' }).waitFor()
  await says(a.page, 'This phone has 2 workouts of @eva.')
  assert((await copies('leo')).length === 0, 'nothing of hers goes to his account before he says so')
  await shot(a.page, 'whose')
  await btn(a.page, "Somebody else's: delete them from here").click()
  await a.page.locator('.sheet .confirm').getByRole('button', { name: 'Delete' }).click()
  await a.page.locator('.first').waitFor()
  await answer(a.page, 'ready')
  await begin(a.page)
  assert((await workouts(a.page)) === 0, 'and they leave the phone, which asks him what it asks everybody, but the account')

  console.log('8. From before accounts: a phone with a backup key')
  const KEY = 'K7QM3XRAPZ9DH2VWT6NBEJ4C'
  const old = (id, name) => ({ id, name, start: Date.now() - 86_400_000, end: Date.now() - 86_000_000, entries: [] })
  await server.rpc('amethyst_backup_save', { p_key: KEY, p_data: { app: 'amethyst', version: 1, exportedAt: '2026-01-01', settings: {}, sessions: [old('lost', 'Legs')], routines: [], body: [], customExercises: [] }, p_workouts: 1, p_last_workout: null })
  const d = await phone(browser, {
    with: { key: KEY, session: old('here', 'Push') },
    run: ({ key, session }) =>
      new Promise((ok, no) => {
        const open = indexedDB.open('amethyst')
        open.onerror = () => no(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(['kv', 'sessions'], 'readwrite')
          tx.objectStore('kv').put({ key, lastUpload: Date.now(), lastWorkouts: 1, dirty: false }, 'cloud')
          tx.objectStore('sessions').put(session)
          tx.oncomplete = () => ok()
        }
      }),
  })
  await says(d.page, 'Amethyst now has accounts')
  await shot(d.page, 'before')
  await signUp(d.page, 'zoe')
  assert((await workouts(d.page)) === 2, 'what is on the phone and what was in the old copies are both in the account')
  await until(async () => (await copies('zoe')).join() === '1,2', 'with its copies')

  console.log('9. Logging out')
  await openSettings(d.page)
  await btn(d.page, 'Log out').click()
  const sure = d.page.locator('.sheet .confirm')
  await sure.getByText('Log out of @zoe?').waitFor()
  await shot(d.page, 'log-out')
  await sure.getByRole('button', { name: 'Log out' }).click()
  await btn(d.page, 'I already have an account').waitFor()
  await logIn(d.page, 'zoe')
  await toast(d.page, 'Restored 2 workouts')
  assert((await workouts(d.page)) === 2, 'empties the phone, and logging in brings it all back')

  console.log('10. Deleting it')
  await openSettings(d.page)
  await option(d.page, 'Delete my account')
  await field(d.page, 'Your password').fill(PASSWORD)
  assert(await btn(d.page, 'Delete my account').isDisabled(), 'the word has to be typed')
  await field(d.page, 'Type DELETE to confirm').fill('delete')
  await shot(d.page, 'delete')
  await btn(d.page, 'Delete my account').click()
  await btn(d.page, 'I already have an account').waitFor()
  await toast(d.page, 'Your account is deleted')
  assert((await copies('zoe')).length === 0 && (await server.query("select 1 from auth.users where email = 'zoe@example.com'")).length === 0, 'nothing is left of it')

  assert(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await browser.close()
  await server.close()
  console.log('ALL ACCOUNT STEPS PASSED')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
