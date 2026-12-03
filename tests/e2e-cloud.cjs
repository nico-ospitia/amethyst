/*
 * Cloud backup on emulated phones: turn on, automatic upload after a workout, offline retry,
 * restore on a second phone with the key, wrong key, backup already taken, turn off and delete.
 *
 *   BASE=http://127.0.0.1:4173/amethyst/ SHOTS=/tmp/shots node tests/e2e-cloud.cjs
 *
 * By default the backup server is faked in the browser (tests/fake-cloud.cjs).
 * LIVE=1 uses the real Supabase project instead. Only do that while nobody uses cloud backup:
 * the test claims the backup and deletes every copy at the end.
 */
const { chromium, devices } = require('playwright')
const fs = require('fs')
const path = require('path')
const { createFakeCloud } = require('./fake-cloud.cjs')

const BASE = process.env.BASE || 'http://127.0.0.1:4173/amethyst/'
const SHOTS = process.env.SHOTS || ''
const DPR = Number(process.env.DPR || 1)
const LIVE = process.env.LIVE === '1'
const API = 'https://hqbixzagwbttxqropqgr.supabase.co/rest/v1/rpc/'

let step = 0
function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg)
  console.log('  ✓ ' + msg)
}
async function shot(page, name) {
  if (!SHOTS) return
  fs.mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: path.join(SHOTS, `cloud-${String(++step).padStart(2, '0')}-${name}.png`) })
}

const server = createFakeCloud()
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,content-type', 'access-control-allow-methods': 'POST,OPTIONS' }

async function phone(browser, errors, firstRun = 'skip') {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: DPR, colorScheme: process.env.SCHEME || 'light' })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin })
  if (!LIVE)
    await ctx.route(API + '*', async (route) => {
      const req = route.request()
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
      if (req.headers()['apikey'] !== 'sb_publishable_zfyn3wB0KWB7op0DLpq7ew_YkYfW6jN') return route.fulfill({ status: 401, headers: cors, body: '{}' })
      const r = server.handle(req.url().slice(API.length), JSON.parse(req.postData() || '{}'))
      await route.fulfill({ status: r.status, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(r.body) })
    })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text()) && errors.push(m.text()))
  await page.goto(BASE, { waitUntil: 'networkidle' })
  if (firstRun === 'restore') {
    await page.getByRole('button', { name: 'I have a backup key' }).click()
    return { ctx, page }
  }
  await page.getByRole('button', { name: 'Skip' }).click()
  await page.getByRole('button', { name: 'Start empty workout' }).waitFor()
  return { ctx, page }
}

const status = (page) => page.locator('.cloud-card .cloud-line')

async function openSettings(page) {
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.locator('.cloud-card').waitFor()
}

async function finishWorkout(page, exercise, w, r) {
  await page.getByRole('button', { name: 'Start empty workout' }).click()
  await page.getByRole('button', { name: 'Add exercises' }).first().click()
  await page.getByRole('searchbox', { name: 'Search exercises in English or Spanish' }).fill(exercise)
  await page.waitForTimeout(150)
  await page.locator('.sheet .ex-row', { hasText: exercise }).first().click()
  await page.getByRole('button', { name: 'Add 1 exercise' }).click()
  const card = page.getByRole('region', { name: exercise })
  const row = card.locator('.set-row:not(.set-head)').first()
  const inputs = row.locator('input.num-in')
  await inputs.nth(0).fill(String(w))
  await inputs.nth(1).fill(String(r))
  await row.getByRole('button', { name: 'Mark set done' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await page.locator('.sheet .confirm').getByRole('button', { name: 'Finish' }).click()
  await page.getByRole('heading', { name: 'Workout complete' }).waitFor()
}

;(async () => {
  // live runs reach Supabase through the environment's HTTPS proxy, if there is one
  const proxy = LIVE && process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1,localhost' } : undefined
  const browser = await chromium.launch({ proxy })
  const errors = []
  console.log(LIVE ? 'Using the REAL backup server' : 'Using the fake backup server')

  console.log('1. Phone A: turn on cloud backup')
  const a = await phone(browser, errors)
  assert(await a.page.getByText('New phone? Get your data back').isVisible(), 'a brand-new phone offers to restore from the cloud')
  await openSettings(a.page)
  await shot(a.page, 'settings-off')
  await a.page.getByRole('button', { name: 'Turn on cloud backup' }).click()
  const keyBox = a.page.locator('.sheet .key-box')
  await keyBox.waitFor()
  const key = (await keyBox.innerText()).trim().replace(/\s+/g, '-')
  assert(/^([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}$/.test(key), `backup key shown (${key.slice(0, 4)}-…)`)
  await a.page.waitForTimeout(400) // let the sheet finish sliding in
  await shot(a.page, 'key')
  await a.page.locator('.sheet').getByRole('button', { name: 'Copy' }).click()
  assert((await a.page.evaluate(() => navigator.clipboard.readText())) === key, 'Copy puts the key on the clipboard')
  await a.page.locator('.sheet').getByRole('button', { name: 'Done' }).click()
  await status(a.page).filter({ hasText: 'Backed up today' }).waitFor()
  assert((await status(a.page).innerText()).includes('0 workouts'), 'status: backed up today, 0 workouts')
  await shot(a.page, 'settings-on')
  if (!LIVE) assert(server.state().copies.length === 1, 'first copy saved on the server')

  console.log('2. Finishing a workout uploads by itself')
  await a.page.getByRole('button', { name: 'Back', exact: true }).click()
  await finishWorkout(a.page, 'Barbell Bench Press', 80, 5)
  const line = a.page.locator('.cloud-summary .cloud-line')
  await line.filter({ hasText: 'Backed up today' }).waitFor({ timeout: 15_000 })
  assert((await line.innerText()).includes('1 workout'), 'summary: "Backed up today · 1 workout"')
  await shot(a.page, 'summary')
  if (!LIVE) assert(server.state().copies.at(-1).workouts === 1, 'the new copy has the workout')
  await a.page.getByRole('button', { name: 'Done', exact: true }).click()

  console.log('3. Offline at the gym: waits, then uploads')
  await a.ctx.setOffline(true)
  await finishWorkout(a.page, 'Barbell Squat', 100, 5)
  await line.filter({ hasText: 'offline' }).waitFor({ timeout: 10_000 })
  assert(true, 'summary says it will back up when online')
  await shot(a.page, 'summary-offline')
  await a.ctx.setOffline(false)
  await line.filter({ hasText: '2 workouts' }).waitFor({ timeout: 15_000 })
  assert(true, 'uploaded as soon as the connection came back')
  await a.page.getByRole('button', { name: 'Done', exact: true }).click()

  console.log('4. Phone B: restore with the key')
  const b = await phone(browser, errors, 'restore') // a new phone: "I have a backup key" on the welcome screen
  const input = b.page.getByRole('textbox', { name: 'Backup key' })
  await input.waitFor()
  await input.fill('ABCD')
  await b.page.getByRole('button', { name: 'Find my backups' }).click()
  assert((await b.page.locator('.sheet .form-error').innerText()).includes('24 letters'), 'a short key is explained')
  await input.fill(key.toLowerCase().replace(/-/g, ' '))
  await b.page.getByRole('button', { name: 'Find my backups' }).click()
  const rowsB = b.page.locator('.sheet .copy-row')
  await rowsB.first().waitFor()
  assert((await rowsB.count()) >= 3, `copies listed newest first (${await rowsB.count()})`)
  assert((await rowsB.first().innerText()).includes('2 workouts'), 'newest copy has both workouts')
  await shot(b.page, 'restore-list')
  await b.page.getByRole('button', { name: 'Restore this copy' }).click()
  await b.page.locator('.toast', { hasText: 'Restored 2 workouts' }).waitFor()
  assert(true, 'restored 2 workouts')
  await status(b.page).filter({ hasText: 'Backed up' }).waitFor({ timeout: 15_000 })
  assert(true, 'phone B now backs up with the same key')
  await b.page.getByRole('button', { name: 'Back', exact: true }).click()
  await b.page.getByRole('button', { name: 'History', exact: true }).click()
  await b.page.locator('.card.hist').first().waitFor()
  assert((await b.page.locator('.card.hist').count()) === 2, 'history shows the 2 restored workouts')

  console.log('5. Phone C: wrong key, and a new key when the backup is taken')
  const c = await phone(browser, errors)
  await openSettings(c.page)
  await c.page.getByRole('button', { name: 'I have a backup key' }).click()
  await c.page.getByRole('textbox', { name: 'Backup key' }).fill(key.startsWith('Z') ? 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01' : 'ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ')
  await c.page.getByRole('button', { name: 'Find my backups' }).click()
  await c.page.locator('.sheet .form-error', { hasText: "doesn't match" }).waitFor()
  assert(true, 'a wrong key is refused')
  await c.page.locator('.sheet').getByRole('button', { name: 'Close' }).click()
  await c.page.getByRole('button', { name: 'Turn on cloud backup' }).click()
  await c.page.getByText('You already have a cloud backup').waitFor()
  assert(true, 'turning on asks for the existing key when the backup is taken')
  await c.page.locator('.sheet').getByRole('button', { name: 'Close' }).click()

  console.log('6. Turn off and delete the cloud copies')
  await b.page.getByRole('button', { name: 'Workout', exact: true }).click()
  await openSettings(b.page)
  await b.page.getByRole('button', { name: 'Turn off' }).click()
  await b.page.locator('.sheet .menu-item', { hasText: 'Turn off and delete cloud copies' }).click()
  await b.page.locator('.sheet .confirm').getByRole('button', { name: 'Delete copies' }).click()
  await b.page.locator('.toast', { hasText: 'Cloud copies deleted' }).waitFor()
  assert(await b.page.getByRole('button', { name: 'Turn on cloud backup' }).isVisible(), 'cloud backup is off on phone B')
  if (!LIVE) assert(server.state().owner === null && server.state().copies.length === 0, 'server is empty and released')
  await c.page.getByRole('button', { name: 'Turn on cloud backup' }).click()
  await c.page.locator('.sheet .key-box').waitFor()
  assert(true, 'after deleting, a new key can turn it on again')
  // leave nothing behind
  await c.page.locator('.sheet').getByRole('button', { name: 'Done' }).click()
  await c.page.getByRole('button', { name: 'Turn off' }).click()
  await c.page.locator('.sheet .menu-item', { hasText: 'Turn off and delete cloud copies' }).click()
  await c.page.locator('.sheet .confirm').getByRole('button', { name: 'Delete copies' }).click()
  await c.page.locator('.toast', { hasText: 'Cloud copies deleted' }).waitFor()
  assert(true, 'cleaned up')

  assert(errors.length === 0, `no console errors${errors.length ? ': ' + errors.join(' | ') : ''}`)
  await browser.close()
  console.log('ALL CLOUD STEPS PASSED')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
