/*
 * End-to-end run-through on an emulated phone.
 *   BASE=http://127.0.0.1:4173/amethyst/ SHOTS=/tmp/shots DPR=1 node tests/e2e.cjs
 * Uses the globally installed Playwright (require('playwright')).
 */
const { chromium, devices } = require('playwright')
const fs = require('fs')
const path = require('path')

const BASE = process.env.BASE || 'http://127.0.0.1:4173/amethyst/'
const SHOTS = process.env.SHOTS || ''
const DPR = Number(process.env.DPR || 1)

let step = 0
function assert(cond, msg) {
  if (!cond) throw new Error('ASSERTION FAILED: ' + msg)
  console.log('  ✓ ' + msg)
}
async function shot(page, name, full = false) {
  if (!SHOTS) return
  fs.mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: path.join(SHOTS, `${String(++step).padStart(2, '0')}-${name}.png`), fullPage: full })
}

async function pick(page, query, rowText) {
  const box = page.getByRole('searchbox', { name: 'Search exercises in English or Spanish' })
  await box.fill(query)
  await page.waitForTimeout(150)
  const row = page.locator('.sheet .ex-row', { hasText: rowText }).first()
  await row.waitFor()
  await row.click()
}

const entry = (page, name) => page.getByRole('region', { name })
const rows = (sec) => sec.locator('.set-row:not(.set-head)')

async function logSet(sec, i, w, r) {
  const row = rows(sec).nth(i)
  const inputs = row.locator('input.num-in')
  if (w != null) await inputs.nth(0).fill(String(w))
  if (r != null) await inputs.nth(1).fill(String(r))
  await row.getByRole('button', { name: 'Mark set done' }).click()
}

async function confirmDialog(page, ok) {
  const dlg = page.locator('.sheet .confirm')
  await dlg.waitFor()
  await dlg.getByRole('button', { name: ok }).click()
}

;(async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: DPR, colorScheme: process.env.SCHEME || 'light', acceptDownloads: true })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  console.log('1. Home')
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Start empty workout' }).waitFor()
  await shot(page, 'home-empty')

  console.log('2. Start a workout and add exercises by searching in Spanish')
  await page.getByRole('button', { name: 'Start empty workout' }).click()
  await page.getByRole('button', { name: 'Add exercises' }).first().click()
  await pick(page, 'press banca', 'Barbell Bench Press')
  await pick(page, 'jalón', 'Lat Pulldown')
  await shot(page, 'picker-selected')
  await page.getByRole('button', { name: 'Add 2 exercises' }).click()
  const bench = entry(page, 'Barbell Bench Press')
  const pull = entry(page, 'Lat Pulldown')
  await bench.waitFor()
  assert((await rows(bench).count()) === 3, 'new exercise starts with 3 sets')

  console.log('3. Log sets, warm-up, RPE, placeholder reuse')
  await logSet(bench, 0, 60, 10)
  await logSet(bench, 1, 65, 8)
  await logSet(bench, 2) // empty: takes the row above (65 × 8)
  assert((await rows(bench).nth(2).getAttribute('class')).includes('done'), 'empty set is completed from the row above')
  await rows(bench).nth(0).locator('.set-tag').click()
  await page.locator('.sheet .menu-item', { hasText: 'Warm-up' }).click()
  assert((await rows(bench).nth(0).locator('.set-tag').innerText()).trim() === 'W', 'set 1 marked as warm-up')
  await rows(bench).nth(1).locator('.set-rpe').click()
  await page.locator('.rpe-opt', { hasText: '8' }).first().click()
  assert((await rows(bench).nth(1).locator('.set-rpe').innerText()).trim() === '8', 'RPE 8 saved on set 2')

  console.log('4. Superset')
  await page.getByRole('button', { name: 'Options for Barbell Bench Press' }).click()
  await page.locator('.sheet .menu-item', { hasText: 'Superset with next exercise' }).click()
  assert((await page.locator('.superset').count()) === 1, 'superset block shown')
  await logSet(pull, 0, 50, 12)
  await logSet(pull, 1, 50, 10)
  await logSet(pull, 2, 55, 8)
  await shot(page, 'workout-in-progress')

  console.log('5. Finish and check the Strava text')
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await confirmDialog(page, 'Finish')
  await page.getByRole('heading', { name: 'Workout complete' }).waitFor()
  const text = await page.locator('pre.strava-text').innerText()
  const expected = 'Barbell Bench Press\nSet 1: 8 reps, 65 kg\nSet 2: 8 reps, 65 kg\n\nLat Pulldown\nSet 1: 12 reps, 50 kg\nSet 2: 10 reps, 50 kg\nSet 3: 8 reps, 55 kg'
  assert(text.trim() === expected, 'Strava text matches (warm-ups excluded)')
  await page.getByRole('button', { name: 'Copy' }).click()
  const clip = await page.evaluate(() => navigator.clipboard.readText())
  assert(clip.trim() === expected, 'Copy puts the text on the clipboard')
  await shot(page, 'summary', true)
  await page.getByRole('button', { name: 'Done', exact: true }).click()

  console.log('6. Second workout: a personal record')
  await page.getByRole('button', { name: 'Start empty workout' }).click()
  await page.getByRole('button', { name: 'Add exercises' }).first().click()
  await pick(page, 'bench press barbell', 'Barbell Bench Press')
  await page.getByRole('button', { name: 'Add 1 exercise' }).click()
  const bench2 = entry(page, 'Barbell Bench Press')
  await bench2.waitFor()
  const ph = await rows(bench2).nth(1).locator('input.num-in').nth(0).getAttribute('placeholder')
  assert(ph === '65', `"last time" placeholder shows 65 (got ${ph})`)
  await logSet(bench2, 0, 40, 10)
  await logSet(bench2, 1, 72.5, 8)
  await page.locator('.toast-record').last().waitFor({ timeout: 4000 })
  assert((await page.locator('.toast-record').count()) === 1, 'one record toast: ' + (await page.locator('.toast-record').last().innerText()))
  await shot(page, 'record-toast')
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await confirmDialog(page, 'Finish')
  await page.getByRole('heading', { name: 'Workout complete' }).waitFor()
  await page.getByRole('button', { name: 'Done', exact: true }).click()

  console.log('7. History')
  await page.getByRole('button', { name: 'History' }).click()
  assert((await page.locator('.card.hist').count()) === 2, 'two workouts in history')
  await shot(page, 'history')

  console.log('8. Exercise library: Spanish names, filters')
  await page.getByRole('button', { name: 'Exercises' }).click()
  await page.getByRole('radio', { name: 'ES' }).click()
  await page.getByRole('searchbox', { name: 'Search exercises in English or Spanish' }).fill('sentadilla bulgara')
  await page.waitForTimeout(150)
  const first = await page.locator('.ex-row .ex-row-name').first().innerText()
  assert(/búlgara/i.test(first), `Spanish search finds "${first}"`)
  await shot(page, 'library-es')
  await page.getByRole('searchbox', { name: 'Search exercises in English or Spanish' }).fill('')
  await page.getByRole('button', { name: /Filters/ }).click()
  await page.locator('.sheet .chip', { hasText: 'Espalda' }).click()
  await page.locator('.sheet .chip', { hasText: 'Polea' }).first().click()
  await page.getByRole('button', { name: 'Show results' }).click()
  const names = await page.locator('.ex-row .ex-row-name').allInnerTexts()
  assert(names.some((n) => /Jalón al pecho/.test(n)), `back + cable filter includes "Jalón al pecho" (${names.length} results)`)
  await shot(page, 'library-filtered')
  await page.locator('.result-count').getByRole('button', { name: 'Clear' }).click()
  await page.getByRole('radio', { name: 'EN' }).click()

  console.log('9. Exercise detail')
  await page.getByRole('searchbox', { name: 'Search exercises in English or Spanish' }).fill('barbell bench press')
  await page.locator('.ex-row', { hasText: 'Barbell Bench Press' }).first().click()
  await page.locator('.photos img').first().waitFor()
  assert((await page.locator('.stat').count()) >= 2, 'record tiles shown')
  assert((await page.locator('.fig svg').count()) >= 1, 'progress chart drawn')
  await shot(page, 'exercise-detail', true)

  console.log('10. Progress')
  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('button', { name: 'Progress' }).click()
  await page.locator('.rank li').first().waitFor()
  await page.getByRole('button', { name: 'Log' }).click()
  await page.locator('.sheet input.num-in').first().fill('80.5')
  await page.locator('.sheet').getByRole('button', { name: 'Save' }).click()
  await page.locator('.stat', { hasText: 'Body weight' }).waitFor()
  assert(true, 'body weight logged')
  await shot(page, 'progress', true)

  console.log('11. Routine')
  await page.getByRole('button', { name: 'Workout' }).click()
  await page.getByRole('button', { name: 'Create routine' }).click()
  await page.getByPlaceholder('Push day, Legs, Full body…').fill('Push day')
  await page.getByRole('button', { name: 'Add exercises' }).click()
  await pick(page, 'press banca', 'Barbell Bench Press')
  await pick(page, 'elevacion lateral', 'Lateral Raise')
  await page.getByRole('button', { name: 'Add 2 exercises' }).click()
  await shot(page, 'routine-editor')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Start Push day' }).first().click()
  const benchR = entry(page, 'Barbell Bench Press')
  await benchR.waitFor()
  const tags = (await rows(benchR).locator('.set-tag').allInnerTexts()).map((t) => t.trim())
  assert(tags.join(',') === 'W,1', `routine workout: last time's warm-up + 1 working set (${tags.join(',')})`)
  const ph2 = await rows(benchR).nth(1).locator('input.num-in').nth(0).getAttribute('placeholder')
  assert(ph2 === '72.5', `routine workout shows last weight as placeholder (${ph2})`)
  await page.getByRole('button', { name: 'Workout options' }).click()
  await page.locator('.sheet .menu-item', { hasText: 'Discard workout' }).click()
  await confirmDialog(page, 'Discard')

  console.log('12. Settings + backup')
  await page.getByRole('button', { name: 'Settings' }).click()
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save backup file' }).click()])
  const file = await dl.path()
  const data = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert(data.app === 'amethyst' && data.sessions.length === 2 && data.routines.length === 1, 'backup contains 2 workouts and 1 routine')
  await shot(page, 'settings', true)

  console.log('13. Offline')
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready
    return !!reg.active
  })
  await page.reload({ waitUntil: 'networkidle' })
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller)
  assert(controlled, 'service worker controls the page')
  await ctx.setOffline(true)
  await page.reload({ waitUntil: 'load' })
  await page.getByRole('button', { name: 'Exercises' }).click()
  await page.getByRole('searchbox', { name: 'Search exercises in English or Spanish' }).fill('remo mancuerna')
  await page.waitForTimeout(200)
  const offlineFirst = await page.locator('.ex-row .ex-row-name').first().innerText()
  assert(/row/i.test(offlineFirst), `offline: app loads and search works ("${offlineFirst}")`)
  const thumbOk = await page.locator('.ex-row img').first().evaluate((img) => img.complete && img.naturalWidth > 0)
  assert(thumbOk, 'offline: thumbnails load from the precache')
  await ctx.setOffline(false)

  assert(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''))
  await browser.close()
  console.log('\nALL STEPS PASSED')
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
