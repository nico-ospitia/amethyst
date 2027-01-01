import { Check, ChevronLeft, Ellipsis, Share, SquarePlus } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { cleanEmail, isEmail, isPassword, isUsername } from '../../supabase/functions/amethyst-account/rules'
import { usernameRule } from '../components/account'
import { drawHead } from '../components/face'
import { EmailField, NameField, nameRule, PasswordField, passwordRule, Submit, useForm, UsernameField } from '../components/fields'
import { WithGoogle } from '../components/google'
import { fmtHeight } from '../components/health'
import { Logo } from '../components/logo'
import { sexOptions } from '../components/profile'
import { Ruler } from '../components/ruler'
import { Sky, Stars } from '../components/sky'
import { SmallBody } from '../components/small-body'
import { Bunch, Stones } from '../components/stones'
import { Segmented } from '../components/ui'
import { lookOf } from '../lib/avatar'
import { later, settle, signUp } from '../lib/enter'
import { EQUIPMENT_LABEL, label } from '../lib/exercises'
import { type Answers, answers, type Ask, bulkOf, endFirstRun, entering, GEAR, GEAR_OF, heightOf, pageOf, pages, pointsAt, saveAnswers, say, SKIP, turn, weightOf } from '../lib/first-run'
import { crossFade } from '../lib/flight'
import { isName, tidyName } from '../lib/friend-data'
import type { Sex } from '../lib/health'
import { LANGUAGES, msg, tr, trIn } from '../lib/i18n'
import { install, offer } from '../lib/install'
import { EASE, move } from '../lib/motion'
import { pageTo } from '../lib/page'
import { PLACE_LABEL } from '../lib/plan'
import { settings, updateSettings } from '../lib/state'
import { LEVELS, PLACES } from '../lib/templates'
import { CM_PER_IN, kgTo, toKg, weightUnit } from '../lib/units'
import { isSign, OLDEST, SIGN_LABEL, SIGNS, YOUNGEST } from '../lib/zodiac'
import { EnterScreen, Invited, Later } from './enter'

/**
 * The first time the app opens on a phone: a question on each page, over a geode that gets a crystal from each answer.
 * What's asked and what it sets is in lib/first-run.ts.
 */
export function FirstRun() {
  const a = answers.value
  if (entering.value) return <EnterScreen />
  return a ? <Pages a={a} /> : <div class="violet" />
}

const TITLE: Record<Ask, string> = {
  lang: msg('Choose your language'),
  home: msg('Keep it on your Home Screen'),
  name: msg("What's your name?"),
  avatar: msg('Choose your avatar'),
  units: msg('Kilos or pounds?'),
  height: msg('How tall are you?'),
  weight: msg('How much do you weigh?'),
  age: msg('How old are you?'),
  sign: msg("What's your sign?"),
  level: msg('How long have you trained?'),
  days: msg('How many days a week?'),
  place: msg('Where do you train?'),
  account: msg('Create your account'),
  ready: msg('Ready'),
}
const LEVEL_LABEL = { 1: msg('Just starting'), 2: msg('A few months'), 3: msg('Over a year') } as const

/** What the avatar says to whoever is under each age. */
const SAYS: [age: number, text: string][] = [
  [20, msg('Brand new knees')],
  [30, msg('Recovers overnight')],
  [40, msg('Warms up now')],
  [50, msg('Even stretches')],
  [65, msg('Seen every machine')],
  [Infinity, msg('Legend')],
]
const saysAt = (age: number) => tr(SAYS.find(([under]) => age < under)![1])

function Pages({ a }: { a: Answers }) {
  const list = pages.value
  const page = pageOf(a, list)
  const i = list.indexOf(page)
  const after = (q: Ask) => i >= list.indexOf(q)
  const sheet = useRef<HTMLElement>(null)
  const ghosts = useRef<HTMLDivElement>(null)
  const was = useRef<{ el: HTMLElement; i: number } | null>(null)
  // what was wrong when it was sent, and what's typed to make the account
  const form = useForm({ bad_username: 'username', username_taken: 'username', bad_email: 'email', email_taken: 'email', weak_password: 'password' })
  const [who, setWho] = useState({ username: '', email: '', password: '' })
  const type = (more: Partial<typeof who>) => form.typed(setWho)({ ...who, ...more })

  // the page that's done goes up and the next one comes from under it; going back, the other way
  useLayoutEffect(() => {
    const old = was.current
    const el = sheet.current!
    was.current = { el, i }
    if (!old || old.el === el) return
    pageTo(0)
    form.setWrong(null)
    const by = i >= old.i ? 26 : -26
    old.el.inert = true
    ghosts.current!.replaceChildren(old.el)
    const gone = move(old.el, [{ transform: 'none', opacity: 1 }, { transform: `translateY(${-by}px)`, opacity: 0 }], 180, EASE.leave)
    if (gone) gone.onfinish = gone.oncancel = () => old.el.remove()
    else old.el.remove()
    move(el, [{ transform: `translateY(${by}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 380, EASE.out, 140)
    // what's read next
    el.querySelector('h1')!.focus({ preventScroll: true })
  }, [page])

  const out = pointsAt(page, list)
  const glow = useRef<HTMLElement>(null)
  const light = 0.3 + out * 0.055
  useLayoutEffect(() => {
    if (was.current && out) move(glow.current, [{ opacity: light - 0.05, transform: 'none' }, { opacity: Math.min(1, light + 0.25), transform: 'scale(1.1)', offset: 0.4 }, { opacity: light, transform: 'none' }], 700, 'ease-out', 60)
  }, [out])

  /** On to the next page. After the last question, everything is saved. */
  const next = async (more: Partial<Answers> = {}) => {
    const rest = { skipped: a.skipped.filter((q) => q !== page), ...more }
    if (list[i + 1] !== 'ready') return turn(1, rest)
    say(rest)
    await saveAnswers()
    turn(1)
  }
  const send = async () => {
    switch (page) {
      case 'home':
        // (once it's answered there's no offer any more, and this page goes by itself)
        return offer.peek() ? install() : next()
      case 'name':
        return isName(tidyName(a.name)) ? next() : form.setWrong({ at: 'name', text: nameRule() })
      // left as it was, it's also an answer
      case 'height':
        return next({ height: heightOf(a) })
      case 'weight':
        return next({ weight: weightOf(a) })
      case 'account':
        if (!isUsername(who.username)) return form.setWrong({ at: 'username', text: usernameRule() })
        if (!isEmail(cleanEmail(who.email))) return form.setWrong({ at: 'email', text: tr("That email doesn't look right.") })
        if (!isPassword(who.password)) return form.setWrong({ at: 'password', text: passwordRule() })
        if (!(await form.send(() => signUp(who.username, who.email, who.password)))) return
        await next()
        // nobody has to wait for the first copy
        return void settle().catch(() => {})
      case 'ready':
        return crossFade(endFirstRun)
      default:
        return next()
    }
  }
  const missing = page === 'name' ? !a.name.trim() : page === 'sign' ? !a.sign : page === 'account' && Object.values(who).some((v) => !v)
  const name = tidyName(a.name)
  const known = !a.skipped.includes('name') && isName(name)
  const cm = heightOf(a)

  return (
    <form
      class={`first violet ${form.wrong?.away ? 'away' : ''}`}
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (!missing && !form.busy) void send()
      }}
    >
      <header class="first-bar">
        {i > 0 && page !== 'ready' ? (
          <button type="button" class="icon-btn first-back" aria-label={tr('Back')} onClick={() => turn(-1)}>
            <ChevronLeft size={24} />
          </button>
        ) : (
          <span />
        )}
        <div class="first-way" aria-hidden="true">
          <i style={{ transform: `scaleX(${Math.max(0.06, i / (list.length - 1))})` }} />
        </div>
        {SKIP.includes(page) && (
          <button type="button" class="btn-text first-skip" onClick={() => next({ skipped: [...a.skipped, page] })}>
            {tr('Skip')}
          </button>
        )}
        {page === 'account' && (
          <button type="button" class="btn-text first-skip" disabled={form.busy} onClick={() => (entering.value = true)}>
            {tr('Log in')}
          </button>
        )}
      </header>
      <div class={`first-art ${page === 'sign' && a.sign ? 'night' : ''} ${page === 'ready' ? 'whole' : ''}`}>
        <i ref={glow} class="first-glow" style={{ opacity: Math.min(1, light) }} />
        <Stones out={out} level={after('level') ? a.level : 0} days={after('days') ? a.days : 0} wait={page === 'level' ? 320 : 60} />
        {page === 'sign' && a.sign && <Sky sign={a.sign} />}
      </div>
      <div class="first-pages">
        <section key={page} ref={sheet} class="first-page" data-page={page}>
          <h1 id="first-q" tabIndex={-1}>
            {page === 'ready' && known ? tr('Ready, {name}', { name }) : tr(TITLE[page])}
          </h1>
          {page === 'account' ? (
            <>
              <WithGoogle form={form} onBack={() => (entering.value = true)} />
              <UsernameField value={who.username} onChange={(username) => type({ username })} error={form.at('username')} />
              <EmailField value={who.email} onChange={(email) => type({ email })} error={form.at('email')} hint={tr("Only to get back in if you forget your password. You'll get a link to verify it.")} />
              <PasswordField fresh label={tr('Password')} value={who.password} onChange={(password) => type({ password })} error={form.at('password')} hint={passwordRule()} />
            </>
          ) : page === 'name' ? (
            <NameField label={tr('First name')} value={a.name} onChange={form.typed((v: string) => say({ name: v }))} error={form.at('name')} />
          ) : (
            <Question page={page} a={a} />
          )}
        </section>
        <div ref={ghosts} class="first-gone" aria-hidden="true" />
      </div>
      <footer class="first-foot">
        {after('avatar') && !after('level') && (
          <SmallBody sex={a.sex} height={cm} bulk={a.skipped.includes('weight') ? 0 : bulkOf(weightOf(a), cm)} on={page === 'height' || page === 'weight' || page === 'age'} says={page === 'age' ? saysAt(a.age) : undefined} />
        )}
        <Submit form={form} disabled={missing}>
          {page === 'home' && offer.value ? tr('Install') : page === 'account' ? tr('Create account') : page === 'ready' ? trIn('first', msg('Start')) : tr('Continue')}
        </Submit>
        <Later form={form} onLeave={() => (later(), next())} />
      </footer>
    </form>
  )
}

/** One of several: the one that's picked goes white. */
function Options<T extends string | number>(props: { value?: T; options: readonly { value: T; label: ComponentChildren; lang?: string }[]; onPick: (v: T) => void; class?: string }) {
  return (
    <div class={`first-options ${props.class ?? ''}`} role="radiogroup" aria-labelledby="first-q">
      {props.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={props.value === o.value} lang={o.lang} onClick={() => props.onPick(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** The number a ruler is on. */
const Figure = ({ children, unit }: { children: ComponentChildren; unit?: string }) => (
  <p class="first-figure" aria-hidden="true">
    <b>{children}</b>
    {unit}
  </p>
)

/** The heads of the two avatars there are to choose from, as they come. */
function Heads({ sex }: { sex: Sex }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const stop = new AbortController()
    // (from the side, for the ponytail)
    void drawHead(lookOf({ sex }), setUrl, { size: 360, angle: sex === 'female' ? 1.1 : 0.72, signal: stop.signal }).catch(() => {})
    return () => stop.abort()
  }, [])
  return <span class="first-head">{url && <img src={url} alt="" />}</span>
}

/** Safari puts its share button behind three dots since iOS 26. */
const behindDots = () => /Version\/(2[6-9]|[3-9]\d)\./.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(navigator.userAgent)

function Question({ page, a }: { page: Ask; a: Answers }) {
  const feet = a.units === 'imperial'
  switch (page) {
    case 'lang':
      return (
        <>
          <Options
            class="with-check"
            value={settings.value.lang}
            options={LANGUAGES.map((l) => ({
              value: l.value,
              lang: l.value,
              label: (
                <>
                  {l.label} <Check size={20} aria-hidden="true" />
                </>
              ),
            }))}
            onPick={(lang) => void updateSettings({ lang })}
          />
          <button type="button" class="link-like first-link" onClick={() => (entering.value = true)}>
            {tr('I already have an account')}
          </button>
          <Invited />
        </>
      )
    case 'home':
      return offer.value ? (
        <div class="first-install">
          <Logo size={80} />
          <p>{tr('Opens full screen, like any other app')}</p>
        </div>
      ) : (
        <ol class="first-steps">
          {behindDots() && (
            <li>
              <span aria-hidden="true">
                <Ellipsis size={22} />
              </span>
              {tr('Tap the three dots')}
            </li>
          )}
          <li>
            <span aria-hidden="true">
              <Share size={21} />
            </span>
            {tr('Share')}
          </li>
          <li>
            <span aria-hidden="true">
              <SquarePlus size={21} />
            </span>
            {tr('Add to Home Screen')}
          </li>
        </ol>
      )
    case 'avatar':
      return (
        <Options
          class="across"
          value={a.sex}
          options={sexOptions().map((o) => ({
            value: o.value,
            label: (
              <>
                <Heads sex={o.value} />
                {o.label}
              </>
            ),
          }))}
          onPick={(sex) => say({ sex })}
        />
      )
    case 'units':
      return (
        <Options
          class="across big"
          value={a.units}
          options={[
            { value: 'metric', label: <><b>kg</b> {tr('and centimetres')}</> },
            { value: 'imperial', label: <><b>lb</b> {tr('and feet')}</> },
          ]}
          onPick={(units) => say({ units })}
        />
      )
    case 'height': {
      const cm = heightOf(a)
      const inches = Math.round(cm / CM_PER_IN)
      return feet ? (
        <>
          <Figure>
            {Math.floor(inches / 12)}′{inches % 12}″
          </Figure>
          <Ruler label={tr(TITLE.height)} min={51} max={85} value={inches} onChange={(v) => say({ height: v * CM_PER_IN })} say={(v) => fmtHeight(v * CM_PER_IN, 'imperial')} gap={20} mid={6} big={12} text={(v) => `${v / 12}′`} />
        </>
      ) : (
        <>
          <Figure unit="cm">{Math.round(cm)}</Figure>
          <Ruler label={tr(TITLE.height)} min={130} max={215} value={cm} onChange={(height) => say({ height })} say={(v) => fmtHeight(v, 'metric')} />
        </>
      )
    }
    case 'weight': {
      const unit = weightUnit(a.units)
      const now = kgTo(weightOf(a), a.units)
      return (
        <>
          <Figure unit={unit}>{Math.round(now)}</Figure>
          <Ruler label={tr(TITLE.weight)} min={feet ? 88 : 40} max={feet ? 397 : 180} value={now} onChange={(v) => say({ weight: toKg(v, a.units) })} say={(v) => `${v} ${unit}`} gap={feet ? 9 : 10} />
        </>
      )
    }
    case 'age':
      return (
        <>
          <Figure>{a.age}</Figure>
          <Ruler label={tr(TITLE.age)} min={YOUNGEST} max={OLDEST} value={a.age} onChange={(age) => say({ age })} say={String} gap={13} />
        </>
      )
    case 'sign':
      return (
        <Options
          class="signs"
          value={a.sign}
          options={SIGNS.map((s) => ({
            value: s,
            label: (
              <>
                <Stars sign={s} />
                {tr(SIGN_LABEL[s])}
              </>
            ),
          }))}
          onPick={(sign) => say({ sign: isSign(sign) ? sign : undefined })}
        />
      )
    case 'level':
      return (
        <Options
          class="across levels"
          value={a.level}
          options={LEVELS.map((n) => ({
            value: n,
            label: (
              <>
                <Bunch n={n} />
                {tr(LEVEL_LABEL[n])}
              </>
            ),
          }))}
          onPick={(level) => say({ level })}
        />
      )
    case 'days':
      return (
        <div class="first-days" role="radiogroup" aria-labelledby="first-q">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={n === a.days} class={n <= a.days ? 'on' : ''} onClick={() => say({ days: n })}>
              {n}
            </button>
          ))}
        </div>
      )
    case 'place':
      return (
        <>
          <Segmented wide label={tr(TITLE.place)} value={a.place} options={PLACES.map((p) => ({ value: p, label: tr(PLACE_LABEL[p]) }))} onChange={(place) => say({ place, gear: GEAR_OF[place] })} />
          <div class="first-gear" role="group" aria-label={tr('Your equipment')}>
            {Object.keys(GEAR).map((g) => {
              const has = a.gear.includes(g)
              return (
                <button key={g} type="button" aria-pressed={has} onClick={() => say({ gear: has ? a.gear.filter((x) => x !== g) : [...a.gear, g] })}>
                  {label(EQUIPMENT_LABEL, g, settings.value.lang)}
                </button>
              )
            })}
          </div>
        </>
      )
    case 'ready':
      return (
        <>
          <p class="first-week">{a.days === 1 ? tr('1 workout a week') : tr('{n} workouts a week', { n: a.days })}</p>
          <Bunch grow n={a.days} class="week" />
        </>
      )
    default:
      return null
  }
}
