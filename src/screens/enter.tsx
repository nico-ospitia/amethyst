import { ArrowRight, ChevronLeft, LoaderCircle, LogIn, Mail, Trash2 } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { cleanCode, cleanEmail, CODE_LENGTH, isEmail, isPassword, isUsername } from '../../supabase/functions/amethyst-account/rules'
import { usernameRule } from '../components/account'
import { toastRestored } from '../components/cloud'
import { EmailField, Field, type Form, PasswordField, passwordRule, PLAIN, Submit, useForm, useNewPassword, UsernameField, WhoField } from '../components/fields'
import { OpenInApp } from '../components/friends-ui'
import { Logo } from '../components/logo'
import { confirm, toast } from '../components/ui'
import { accountErrorText, forgot } from '../lib/account'
import { isInstalled, onIPhone } from '../lib/device'
import { keepData, later, logIn, resetPassword, settle, signUp } from '../lib/enter'
import { entered, entering } from '../lib/first-run'
import { at, readFriend } from '../lib/friends'
import { tr } from '../lib/i18n'
import { move } from '../lib/motion'
import { route } from '../lib/router'
import { account, hasData, history, settings } from '../lib/state'
import { plural } from '../lib/util'

/**
 * In place of the app while this phone isn't in an account: making one, getting into it, and getting back in without
 * the password. What each thing does to the data on the phone is in lib/enter.ts. A phone with nothing on it begins with
 * the first run (screens/first.tsx), which comes here only for who already has an account.
 */
type Step = 'hello' | 'create' | 'login' | 'forgot' | 'code' | 'whose' | 'settle'

export function EnterScreen() {
  const [step, set] = useState<Step>(() => (account.peek().whose ? 'whose' : account.peek().secret ? 'settle' : account.peek().username || entering.peek() ? 'login' : 'hello'))
  // back to where they came from: the first run has its own hello
  const setStep = (s: Step) => (s === 'hello' && entering.peek() ? void (entering.value = false) : set(s))
  // the username or the email goes along from one step to the next
  const [who, setWho] = useState(account.peek().username ?? '')
  const inside = () => setStep(account.peek().whose ? 'whose' : 'settle')
  const box = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) return void (first.current = false)
    move(box.current, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], 260)
  }, [step])
  return (
    <div class="enter violet">
      <div ref={box}>
        {step === 'hello' && <Hello go={setStep} />}
        {step === 'create' && <Create go={setStep} onDone={inside} />}
        {step === 'login' && <LogInForm who={who} setWho={setWho} go={setStep} onDone={inside} />}
        {step === 'forgot' && <Forgot who={who} setWho={setWho} go={setStep} />}
        {step === 'code' && <Code who={who} go={setStep} onDone={inside} />}
        {step === 'whose' && <Whose onDone={() => setStep('settle')} />}
        {step === 'settle' && <Settle />}
      </div>
    </div>
  )
}

function Head({ title, back, children }: { title: string; back?: () => void; children?: ComponentChildren }) {
  return (
    <>
      {back && (
        <button type="button" class="icon-btn enter-back" aria-label={tr('Back')} onClick={back}>
          <ChevronLeft size={24} />
        </button>
      )}
      <h1>{title}</h1>
      {children && <p class="ob-lead">{children}</p>}
    </>
  )
}

/** When it's the server that isn't there, nobody has to wait for it to use the app. */
export const Later = ({ form, onLeave = () => (later(), (entering.value = false)) }: { form: Form; onLeave?: () => void }) =>
  form.wrong?.away ? (
    <button type="button" class="btn btn-ghost wide" onClick={onLeave}>
      {tr('Continue without it for now')}
    </button>
  ) : null

/** The app was opened with somebody's invitation to Friends. */
export function Invited() {
  const invite = route.value.name === 'friends' && route.value.id ? readFriend(route.value.id) : ''
  if (!invite) return null
  return onIPhone() && !isInstalled() ? <OpenInApp who={invite} /> : <p class="card enter-invite">{tr('{who} invited you to Friends. Make your account and you can send them your request.', { who: at(invite) })}</p>
}

/** For who already uses the app on this phone. */
function Hello({ go }: { go: (s: Step) => void }) {
  // from before accounts, and not from a first run that left it for later
  const old = hasData() && !account.value.id && !settings.value.level
  return (
    <div class="ob-step">
      <Logo size={148} bare />
      <h1>Amethyst</h1>
      {old && <p class="ob-lead">{tr('Amethyst now has accounts')}</p>}
      <Invited />
      <div class="ob-actions">
        <button class="btn btn-primary wide" onClick={() => go('create')}>
          {tr('Create my account')} <ArrowRight size={18} />
        </button>
        <button class="btn btn-ghost wide" onClick={() => go('login')}>
          {tr('I already have an account')}
        </button>
      </div>
    </div>
  )
}

function Create({ go, onDone }: { go: (s: Step) => void; onDone: () => void }) {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const form = useForm({ bad_username: 'username', username_taken: 'username', bad_email: 'email', email_taken: 'email', weak_password: 'password' })
  return (
    <form
      class="ob-step ob-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (!isUsername(username)) return form.setWrong({ at: 'username', text: usernameRule() })
        if (!isEmail(cleanEmail(email))) return form.setWrong({ at: 'email', text: tr("That email doesn't look right.") })
        if (!isPassword(password)) return form.setWrong({ at: 'password', text: passwordRule() })
        if (await form.send(() => signUp(username, email, password))) onDone()
      }}
    >
      <Head title={tr('Create my account')} back={() => go('hello')} />
      <UsernameField value={username} onChange={form.typed(setUsername)} error={form.at('username')} />
      <EmailField value={email} onChange={form.typed(setEmail)} error={form.at('email')} hint={tr("Only to get back in if you forget your password. You'll get a link to verify it.")} />
      <PasswordField fresh label={tr('Password')} value={password} onChange={form.typed(setPassword)} error={form.at('password')} hint={passwordRule()} />
      <Submit form={form} disabled={!username || !email || !password}>
        {tr('Create my account')}
      </Submit>
      <Later form={form} />
    </form>
  )
}

interface WhoStep {
  who: string
  setWho: (v: string) => void
  go: (s: Step) => void
}

function LogInForm({ who, setWho, go, onDone }: WhoStep & { onDone: () => void }) {
  const [password, setPassword] = useState('')
  const form = useForm({ wrong: 'password' })
  const was = account.value.username
  return (
    <form
      class="ob-step ob-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (await form.send(() => logIn(who, password))) onDone()
      }}
    >
      <Head title={tr('Log in')} back={() => go('hello')}>
        {was && tr('This phone is no longer in the account of @{username}: its password was changed on another phone, or the account was deleted. Your workouts are still here.', { username: was })}
      </Head>
      <WhoField value={who} onChange={form.typed(setWho)} />
      <PasswordField label={tr('Password')} value={password} onChange={form.typed(setPassword)} error={form.at('password')} />
      <Submit form={form} icon={<LogIn size={18} />} disabled={!who.trim() || !password}>
        {tr('Log in')}
      </Submit>
      <Later form={form} />
      <button type="button" class="link-like enter-link" onClick={() => go('forgot')}>
        {tr('I forgot my password')}
      </button>
    </form>
  )
}

function Forgot({ who, setWho, go }: WhoStep) {
  const form = useForm()
  return (
    <form
      class="ob-step ob-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (await form.send(() => forgot(who))) go('code')
      }}
    >
      <Head title={tr('Get back in')} back={() => go('login')}>
        {tr('We send a code to the email of your account, to choose a new password.')}
      </Head>
      <WhoField value={who} onChange={form.typed(setWho)} />
      <Submit form={form} icon={<Mail size={18} />} disabled={!who.trim()}>
        {tr('Send me the code')}
      </Submit>
      <Later form={form} />
    </form>
  )
}

function Code({ who, go, onDone }: { who: string; go: (s: Step) => void; onDone: () => void }) {
  const [code, setCode] = useState('')
  const form = useForm({ wrong_code: 'code', weak_password: 'password' })
  const fresh = useNewPassword(form)
  return (
    <form
      class="ob-step ob-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (code.length !== CODE_LENGTH) return form.setWrong({ at: 'code', text: tr('The code has {n} digits.', { n: CODE_LENGTH }) })
        const no = fresh.wrong()
        if (no) return form.setWrong(no)
        if (await form.send(() => resetPassword(who, code, fresh.password))) onDone()
      }}
    >
      <Head title={tr('Check your email')} back={() => go('forgot')}>
        {tr("If {who} has an account, a code is on its way. It can take a couple of minutes; if it doesn't arrive, look in spam.", { who: who.trim() })}
      </Head>
      <input type="text" hidden autocomplete="username" value={who} readOnly />
      <Field label={tr('Code')} error={form.at('code')}>
        {(a) => (
          <input {...a} {...PLAIN} class="enter-code" inputMode="numeric" autocomplete="one-time-code" maxLength={CODE_LENGTH + 4} value={code} onInput={(e) => form.typed(setCode)((e.currentTarget.value = cleanCode(e.currentTarget.value).slice(0, CODE_LENGTH)))} />
        )}
      </Field>
      {fresh.fields}
      <Submit form={form} icon={<LogIn size={18} />} disabled={!code || fresh.empty}>
        {tr('Save and log in')}
      </Submit>
      <button type="button" class="link-like enter-link" disabled={form.busy} onClick={async () => (await form.send(() => forgot(who))) && toast(tr('Sent again. Only the last code works.'))}>
        {tr('Send it again')}
      </button>
    </form>
  )
}

/** The workouts on this phone are of another account: nothing goes to this one until its owner says so. */
function Whose({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const { whose, username } = account.value
  const n = history.value.length
  const choose = async (keep: boolean) => {
    setBusy(true)
    await keepData(keep)
    onDone()
  }
  return (
    <div class="ob-step">
      <Head title={tr('Whose workouts are these?')}>
        {n ? tr('This phone has {workouts} of @{username}.', { workouts: plural(n, 'workout'), username: whose ?? '' }) : tr('This phone has data of @{username}.', { username: whose ?? '' })}
      </Head>
      <div class="ob-actions">
        <button class="btn btn-primary wide" disabled={busy} onClick={() => choose(true)}>
          {tr('Mine: add them to @{username}', { username: username ?? '' })}
        </button>
        <button
          class="btn btn-ghost danger wide"
          disabled={busy}
          onClick={async () => {
            const body = tr("What wasn't in the other account yet is lost for good.")
            if (await confirm(tr('Delete them from this phone?'), { body, ok: tr('Delete'), danger: true })) await choose(false)
          }}
        >
          <Trash2 size={18} /> {tr("Somebody else's: delete them from here")}
        </button>
      </div>
    </div>
  )
}

/** Inside already: what the account has is on its way, and the app opens once it's here. */
function Settle() {
  const [err, setErr] = useState('')
  const run = async () => {
    setErr('')
    try {
      const came = await settle()
      if (came && (came.sessions || came.routines)) toastRestored(came)
      entered()
    } catch (e) {
      // it's no longer in: the password was changed just now
      if (!account.peek().secret) return entered()
      setErr(accountErrorText(e))
    }
  }
  useEffect(() => void run(), [])
  return (
    <div class="ob-step enter-wait" role="status">
      {err ? (
        <>
          <Head title={tr("Your data isn't here yet")}>
            {err} {tr("You're in @{username}, and what's missing comes by itself when there's a connection.", { username: account.value.username ?? '' })}
          </Head>
          <div class="ob-actions">
            <button class="btn btn-primary wide" onClick={run}>
              {tr('Try again')}
            </button>
            <button class="btn btn-ghost wide" onClick={entered}>
              {tr('Continue')}
            </button>
          </div>
        </>
      ) : (
        <>
          <LoaderCircle size={32} class="spin" aria-hidden="true" />
          <p class="ob-lead">{tr('Bringing your workouts…')}</p>
        </>
      )}
    </div>
  )
}
