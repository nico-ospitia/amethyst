/*
 * What the phone tests share: what the app asks Supabase is answered by the server inside the test (account-server.cjs),
 * and the way into an account, as somebody would do it.
 */
const PROJECT = 'https://hqbixzagwbttxqropqgr.supabase.co'
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,content-type', 'access-control-allow-methods': 'POST,OPTIONS' }

/** For the phones of that browser context. The opening would only make each page wait: as if it reloaded, unless it's being tested (`e2e-opening`). */
const serve = async (ctx, server) => {
  await ctx.addInitScript(() => {
    if (location.protocol === 'about:' || sessionStorage.getItem('e2e-opening')) return
    localStorage.setItem('closed', Date.now())
  })
  await ctx.route(`${PROJECT}/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (server.state.down) return route.abort()
    const { status, body } = await server.handle(req.url().slice(PROJECT.length), JSON.parse(req.postData() || '{}'))
    await route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: body === undefined ? '' : JSON.stringify(body) })
  })
}

const PASSWORD = 'gym12345'
const field = (page, label) => page.getByLabel(label, { exact: true })
const press = (page, name) => page.getByRole('button', { name, exact: true }).click()

/** The page of the first run that's up (the one before may still be leaving). */
const asked = (page) => page.locator('.first-page:not([inert])')
/** Through the first run, from the page it's on to that one: in kilos, and leaving out what can be. */
async function answer(page, until) {
  let q = await asked(page).getAttribute('data-page')
  while (q !== until) {
    if (q === 'units') await page.getByRole('radio', { name: 'kg' }).click()
    const skip = page.getByRole('button', { name: 'Skip', exact: true })
    await ((await skip.isVisible()) ? skip : page.getByRole('button', { name: 'Continue', exact: true })).click()
    const next = await page.waitForFunction((was) => ((is) => is !== was && is)(document.querySelector('.first-page:not([inert])')?.dataset.page), q)
    q = await next.jsonValue()
  }
}
/** Its last page, and the app. */
async function begin(page) {
  await press(page, 'Start')
  await page.locator('.first').waitFor({ state: 'detached' })
}
/** From the first screen to inside a new account. */
async function signUp(page, username, password = PASSWORD) {
  const first = await page.locator('.first').isVisible()
  if (first) await answer(page, 'account')
  else await press(page, 'Create my account')
  await field(page, 'Username').fill(username)
  await field(page, 'Email').fill(`${username}@example.com`)
  await field(page, 'Password').fill(password)
  await press(page, first ? 'Create account' : 'Create my account')
  if (first) await begin(page)
  else await page.locator('.enter').waitFor({ state: 'detached' })
}
/** The same, into one there is. */
async function logIn(page, who, password = PASSWORD) {
  const already = page.getByRole('button', { name: 'I already have an account' })
  if (await already.isVisible()) await already.click()
  await field(page, 'Username or email').fill(who)
  await field(page, 'Password').fill(password)
  await press(page, 'Log in')
  await page.locator('.enter').waitFor({ state: 'detached' })
}

/** From Home, a workout with nothing in it. */
async function startEmpty(page) {
  await press(page, 'Start workout')
  await press(page, 'From scratch')
}

/** What the page complains about, but not when it's the server saying no: that has an answer in the app. */
const complaint = (m) => m.type() === 'error' && !m.location().url.startsWith(PROJECT) && m.text()

module.exports = { serve, asked, answer, begin, signUp, logIn, field, press, startEmpty, complaint, PASSWORD }
