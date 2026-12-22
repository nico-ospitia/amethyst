/*
 * Friends on emulated phones: turning it on, an invitation, the request and the yes, seeing each other's workouts and
 * records, what isn't shared, news, offline, stopping, a restored phone, and leaving.
 *
 *   BASE=http://127.0.0.1:4173/amethyst/ SHOTS=/tmp/shots node tests/e2e-friends.cjs
 *
 * The server is supabase/friends.sql on a Postgres inside this process (tests/friends-server.cjs): never the real one.
 */
const { chromium, devices } = require('playwright')
const fs = require('fs')
const path = require('path')
const { createFriendsServer } = require('./friends-server.cjs')

const BASE = process.env.BASE || 'http://127.0.0.1:4173/amethyst/'
const SHOTS = process.env.SHOTS || ''
const DPR = Number(process.env.DPR || 1)
const API = 'https://hqbixzagwbttxqropqgr.supabase.co/rest/v1/rpc/'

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
  await page.waitForTimeout(700)
  await page.screenshot({ path: path.join(SHOTS, `friends-${String(++step).padStart(2, '0')}-${name}.png`) })
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,content-type', 'access-control-allow-methods': 'POST,OPTIONS' }
let server

async function phone(browser, errors, hash = '') {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: DPR, colorScheme: process.env.SCHEME || 'light' })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin })
  await ctx.route(API + '*', async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const r = await server.handle(req.url().slice(API.length), JSON.parse(req.postData() || '{}'))
    await route.fulfill({ status: r.status, headers: { ...cors, 'content-type': 'application/json' }, body: r.body === undefined ? '' : JSON.stringify(r.body) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(10_000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text()) && errors.push(m.text()))
  await page.goto(BASE + hash, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Skip' }).click()
  return { ctx, page }
}

const btn = (page, name, exact = true) => page.getByRole('button', { name, exact })
const toast = (page, text) => page.locator('.toast', { hasText: text }).first().waitFor()

async function finishWorkout(page, exercise, w, r, tag) {
  await btn(page, 'Start empty workout').click()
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
  await page.getByText('Workout complete', { exact: true }).waitFor()
  if (tag) {
    await page.getByRole('button', { name: /Add tags: trainer/ }).first().click()
    const search = page.getByRole('textbox', { name: 'Search or create a tag' })
    await search.fill(tag)
    await search.press('Enter')
    await page.locator('.sheet').getByRole('button', { name: 'Done' }).click()
  }
  await btn(page, 'Done').last().click()
  await btn(page, 'Start empty workout').waitFor()
}
const openFriends = async (page) => {
  await btn(page, 'Friends', false).first().click()
  await page.getByRole('heading', { name: 'Friends', level: 1 }).waitFor()
}
const goBack = (page) => btn(page, 'Back').click()
/** The app closed and opened again. */
async function reopen(page) {
  await page.goto('about:blank')
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await btn(page, 'Start empty workout').waitFor()
}
const row = async (name) => (await server.query(`select p.*, (select count(*)::int from private.friend_workouts w where w.person = p.id) as shared from private.friend_people p where name = '${name}'`))[0]

;(async () => {
  server = await createFriendsServer()
  const browser = await chromium.launch()
  const errors = []

  console.log('1. Eva turns it on')
  const eva = await phone(browser, errors)
  await finishWorkout(eva.page, 'Barbell Bench Press', 80, 5)
  await openFriends(eva.page)
  assert(await eva.page.getByText('They never see your weight, your measurements, your notes or your tags.').isVisible(), 'it says what is shared and what never is')
  await shot(eva.page, 'off')
  await eva.page.waitForTimeout(1500)
  assert(server.calls.length === 0, 'nothing is sent before turning it on')
  assert(await btn(eva.page, 'Turn on and share').isDisabled(), 'it asks for a name')
  await eva.page.getByRole('textbox', { name: 'Your name for your friends' }).fill('Eva')
  await btn(eva.page, 'Turn on and share').click()
  const box = eva.page.locator('.key-box')
  await box.waitFor()
  const code = (await box.innerText()).trim()
  assert(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(code), `Eva has a code (${code})`)
  await until(async () => (await row('Eva')).shared === 1, 'and her workout is shared')
  await shot(eva.page, 'alone')
  await btn(eva.page, 'Copy').click()
  assert((await eva.page.evaluate(() => navigator.clipboard.readText())) === code, 'Copy puts the code on the clipboard')
  await eva.page.getByRole('textbox', { name: "Your friend's code" }).fill('zzzz zzzz')
  await btn(eva.page, 'Send request').click()
  await eva.page.getByText('Nobody has that code. Check it with your friend.').waitFor()
  assert(true, 'a code nobody has says so')

  console.log('2. Leo comes with an invitation')
  const leo = await phone(browser, errors, `#/friends/${code.replace('-', '')}`)
  assert(await leo.page.getByText('Is Amethyst on your home screen?').isVisible(), 'in Safari, it says how to use the code in the app')
  assert(await leo.page.getByText(`Then you can send your request to ${code}.`).isVisible(), 'the code of the invitation waits')
  await shot(leo.page, 'invited')
  await leo.page.getByRole('textbox', { name: 'Your name for your friends' }).fill('Leo')
  await btn(leo.page, 'Turn on and share').click()
  const field = leo.page.getByRole('textbox', { name: "Your friend's code" })
  await field.waitFor()
  assert((await field.inputValue()) === code, 'then it is in the form')
  await btn(leo.page, 'Send request').click()
  await toast(leo.page, 'Request sent to Eva')
  assert(await btn(leo.page, 'Waiting for Eva').isVisible(), 'Leo waits for Eva')
  assert(!(await leo.page.getByText('Barbell Bench Press').count()), 'and sees nothing of her yet')
  await shot(leo.page, 'waiting')

  console.log('3. Eva says yes')
  await reopen(eva.page)
  await btn(eva.page, 'Friends, 1 new').waitFor()
  assert(true, 'Home says there is something new')
  await shot(eva.page, 'home')
  await openFriends(eva.page)
  await eva.page.getByText('Wants to be your friend').waitFor()
  await shot(eva.page, 'request')
  await btn(eva.page, 'Accept').click()
  await toast(eva.page, 'Leo is now in your friends')
  assert(await btn(eva.page, 'Leo: 0 workouts this week').isVisible(), 'Leo is in her week')
  assert(!(await eva.page.getByText('Wants to be your friend').count()), 'the request is gone')

  console.log('4. Leo trains, and Eva sees it')
  await goBack(leo.page)
  await finishWorkout(leo.page, 'Barbell Bench Press', 100, 3, 'Secret place')
  await finishWorkout(leo.page, 'Barbell Bench Press', 110, 3)
  await finishWorkout(leo.page, 'Barbell Squat', 120, 5)
  await until(async () => (await row('Leo')).shared === 3, 'his workouts are shared by themselves')
  assert(!JSON.stringify(await server.query('select data from private.friend_workouts')).includes('Secret'), 'without his tags')
  await reopen(eva.page)
  await btn(eva.page, 'Friends, 3 new').waitFor()
  await openFriends(eva.page)
  assert(await btn(eva.page, 'Leo: 3 workouts this week').isVisible(), 'three workouts this week')
  const card = eva.page.locator('.card.hist', { hasText: 'Squat' })
  assert((await card.locator('.fr-dot').count()) === 1 && (await card.innerText()).includes('1 set'), 'his squats are the news')
  await shot(eva.page, 'friends')
  await card.click()
  await eva.page.locator('.sum-set', { hasText: '120 × 5' }).waitFor()
  assert(true, 'his workout has its sets')
  await shot(eva.page, 'workout')
  await goBack(eva.page)
  await btn(eva.page, 'Leo: 3 workouts this week').click()
  await eva.page.getByRole('heading', { name: 'Leo', level: 1 }).waitFor()
  const bench = eva.page.locator('.hist-row', { hasText: 'Barbell Bench Press' })
  assert((await bench.locator('.fr-vs').innerText()).replace(/\s+/g, ' ') === 'Leo 110 kg × 3 You 80 kg × 5', 'his best set next to hers')
  assert((await bench.locator('.better').innerText()).startsWith('Leo'), 'and who is ahead')
  await shot(eva.page, 'friend')
  await goBack(eva.page)
  await goBack(eva.page)
  await btn(eva.page, 'Friends').waitFor()
  assert(true, 'once seen, nothing is new')

  console.log('5. Leo sees the yes, and Eva’s workout')
  await openFriends(leo.page)
  await btn(leo.page, 'Eva: 1 workout this week').waitFor()
  await leo.page.locator('.card.hist', { hasText: 'Eva' }).waitFor()
  assert(!(await leo.page.locator('.fr-dot').count()), 'what she did before being friends is not news')

  console.log('6. Without a connection')
  await leo.ctx.setOffline(true)
  await goBack(leo.page)
  await openFriends(leo.page)
  await leo.page.getByText('No connection. This is from today').waitFor()
  assert(await leo.page.locator('.card.hist', { hasText: 'Eva' }).isVisible(), 'the last thing seen is still there')
  await shot(leo.page, 'offline')
  await goBack(leo.page)
  await btn(leo.page, 'History').click()
  await leo.page.locator('.card.hist', { hasText: 'Squat' }).click()
  await btn(leo.page, 'Workout options').click()
  await btn(leo.page, 'Delete workout').click()
  await leo.page.locator('.sheet .confirm').getByRole('button', { name: 'Delete' }).click()
  await leo.page.waitForTimeout(4500)
  assert((await row('Leo')).shared === 3, 'a workout deleted offline waits')
  await leo.ctx.setOffline(false)
  await until(async () => (await row('Leo')).shared === 2, 'and is deleted for the others with the connection')

  console.log('7. Leo stops sharing')
  await btn(leo.page, 'Workout').click()
  await openFriends(leo.page)
  const share = leo.page.getByRole('switch', { name: 'Share my workouts' })
  await leo.page.locator('.toggle-row', { hasText: 'Share my workouts' }).click()
  await until(async () => (await row('Leo')).shared === 0 && (await row('Leo')).board === null, 'everything he shared is deleted')
  assert(!(await share.isChecked()), 'and the switch is off')
  await reopen(eva.page)
  await openFriends(eva.page)
  await btn(eva.page, "Leo isn't sharing right now").waitFor()
  assert(!(await eva.page.locator('.card.hist').count()), 'Eva sees nothing of his')
  await btn(eva.page, "Leo isn't sharing right now").click()
  await eva.page.locator('.empty', { hasText: "Leo isn't sharing right now" }).waitFor()
  await shot(eva.page, 'not-sharing')
  await leo.page.locator('.toggle-row', { hasText: 'Share my workouts' }).click()
  await until(async () => (await row('Leo')).shared === 2, 'on again, it is all back')

  console.log('8. A backup keeps his place')
  await goBack(leo.page)
  await btn(leo.page, 'Settings').click()
  const [file] = await Promise.all([leo.page.waitForEvent('download'), btn(leo.page, 'Save backup file').click()])
  const backup = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'amethyst-')), 'backup.json')
  await file.saveAs(backup)
  const third = await phone(browser, errors)
  await btn(third.page, 'Settings').click()
  await third.page.locator('input[type=file]').setInputFiles(backup)
  await third.page.getByText('Stay in Friends as Leo?').waitFor()
  await btn(third.page, 'Stay').click()
  await toast(third.page, 'You are back in Friends')
  await goBack(third.page)
  await openFriends(third.page)
  assert(await btn(third.page, 'Eva: 1 workout this week').isVisible(), 'a restored phone is still Leo, with his friends')

  console.log('9. Eva removes Leo')
  await btn(eva.page, 'Options for Leo').click()
  await btn(eva.page, 'Remove from friends').click()
  await btn(eva.page, 'Remove').click()
  await toast(eva.page, 'Leo is no longer in your friends')
  await eva.page.getByText('Add your first friend').waitFor()
  await reopen(leo.page)
  await openFriends(leo.page)
  await leo.page.getByText('Add your first friend').waitFor()
  assert(!(await leo.page.getByText('Eva').count()), 'they no longer see each other')

  console.log('10. Leaving')
  await btn(eva.page, 'Friends options').click()
  await btn(eva.page, 'Get a new code', false).click()
  await until(async () => (await box.innerText()).trim() !== code, 'a new code')
  await btn(eva.page, 'Friends options').click()
  await btn(eva.page, 'Turn off Friends').click()
  await btn(eva.page, 'Turn off').click()
  await btn(eva.page, 'Turn on and share').waitFor()
  assert(!(await row('Eva')), 'Eva is gone from the server')
  await goBack(leo.page)
  await btn(leo.page, 'Settings').click()
  await btn(leo.page, 'Delete all data').click()
  assert(await leo.page.getByText('You also leave Friends, and what you shared is deleted.').isVisible(), 'deleting all data says it leaves Friends')
  await btn(leo.page, 'Delete everything').click()
  await btn(leo.page, 'Get started').waitFor()
  assert((await server.query('select count(*)::int as n from private.friend_people'))[0].n === 0, 'and nothing is left on the server')
  await reopen(third.page)
  await openFriends(third.page)
  await btn(third.page, 'Turn on and share').waitFor()
  assert(true, 'his other phone is out too')

  if (errors.length) throw new Error('Errors on the page:\n' + errors.join('\n'))
  console.log('\nFriends: all good')
  await browser.close()
  await server.close()
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
