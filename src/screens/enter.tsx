import { ArrowRight, ChevronLeft, Copy, LoaderCircle, LogIn, Mail, Trash2 } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { cleanEmail, CODE_LENGTH, isEmail, isPassword, isUsername } from '../../supabase/functions/amethyst-account/rules'
import { notMine, usernameRule } from '../components/account'
import { toastRestored } from '../components/cloud'
import { CodeField, codeRule, EmailField, type Form, PasswordField, passwordRule, Submit, useForm, useNewPassword, UsernameField, WhoField } from '../components/fields'
import { OpenInApp } from '../components/friends-ui'
import { WithGoogle } from '../components/google'
import { Logo } from '../components/logo'
import { confirm, toast } from '../components/ui'
import { accountErrorText, forgot, saysNo } from '../lib/account'
import { copyText } from '../lib/clipboard'
import { isInstalled, onIPhone } from '../lib/device'
import { gate, joinGoogle, keepData, later, logIn, missing, resetPassword, settle, signUp, withGoogle } from '../lib/enter'
import { entered, entering } from '../lib/first-run'
import { at, readFriend } from '../lib/friends'
import { answer } from '../lib/google'
import { tr } from '../lib/i18n'
import { move } from '../lib/motion'
import { route } from '../lib/router'
import { account, hasData, history, settings } from '../lib/state'
import { plural } from '../lib/util'

/**
 * In place of the app while this phone isn't in an account: making one, getting into it, with Google or not, and getting
 * back in without the password. What each thing does to the data on the phone is in lib/enter.ts. A phone with nothing on it
 * begins with the first run (screens/first.tsx), which comes here only for who already has an account or is back from Google.
 */
type Step = 'hello' | 'create' | 'login' | 'forgot' | 'code' | 'google' | 'once' | 'name' | 'stray' | 'whose' | 'settle'

function begins(): Step {
  const { whose, secret, username } = account.peek()
  const back = answer.peek()
  if (back && 'stray' in back) return 'stray'
  if (whose) return 'whose'
  if (secret) return 'settle'
  if (back) return 'google'
  return username || entering.peek() ? 'login' : 'hello'
}

export function EnterScreen() {
  const [step, set] = useState<Step>(begins)
  const setStep = (s: Step) => {
    if (s !== 'hello') return set(s)
    // from the beginning: what Google said was for another way in
    missing.value = null
    // back to where they came from: the first run has its own hello
    if (entering.peek()) entering.value = false
    else set(s)
  }
  // the username or the email goes along from one step to the next
  const [who, setWho] = useState(account.peek().username ?? '')
  const inside = () => {
    const more = missing.peek()
    if (!more) return setStep(account.peek().whose ? 'whose' : 'settle')
    if (more.account) setWho(more.email)
    setStep(more.account ? 'once' : 'name')
  }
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
        {step === 'google' && <Google go={setStep} onDone={inside} />}
        {step === 'once' && <Once who={who} go={setStep} onDone={inside} />}
        {step === 'name' && <Name go={setStep} onDone={inside} />}
        {step === 'stray' && <Stray onLeave={() => (account.peek().secret ? (gate.value = false) : setStep('hello'))} />}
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
      <WithGoogle form={form} onBack={() => go('google')} />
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
      <WithGoogle form={form} onBack={() => go('google')} />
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
      <Head title={tr('Get back in')} back={() => go(missing.peek()?.account ? 'once' : 'login')}>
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
        if (code.length !== CODE_LENGTH) return form.setWrong({ at: 'code', text: codeRule() })
        const no = fresh.wrong()
        if (no) return form.setWrong(no)
        if (await form.send(() => resetPassword(who, code, fresh.password))) onDone()
      }}
    >
      <Head title={tr('Check your email')} back={() => go('forgot')}>
        {tr("If {who} has an account, a code is on its way. It can take a couple of minutes; if it doesn't arrive, look in spam.", { who: who.trim() })}
      </Head>
      <input type="text" hidden autocomplete="username" value={who} readOnly />
      <CodeField value={code} onChange={form.typed(setCode)} error={form.at('code')} />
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

/** They're back from Google's page, and what it said goes to the server. */
function Google({ go, onDone }: { go: (s: Step) => void; onDone: () => void }) {
  const form = useForm()
  const run = async () => (await form.send(withGoogle)) && onDone()
  useEffect(() => void run(), [])
  return form.wrong ? (
    <div class="ob-step ob-form">
      <Head title={tr('Continue with Google')} back={() => go('hello')}>
        {form.wrong.text}
      </Head>
      <button class="btn btn-primary wide" onClick={run}>
        {tr('Try again')}
      </button>
      <Later form={form} />
    </div>
  ) : (
    <Wait>{tr('Getting in with Google…')}</Wait>
  )
}

/** There's an account with that email, but nobody has shown yet that it's of who has that Google. */
function Once({ who, go, onDone }: { who: string; go: (s: Step) => void; onDone: () => void }) {
  const [password, setPassword] = useState('')
  const form = useForm({ wrong: 'password' })
  return (
    <form
      class="ob-step ob-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (await form.send(() => logIn(who, password))) onDone()
      }}
    >
      <Head title={tr('You already have an account')} back={() => go('hello')}>
        {tr('Type the password of {email} this once: next time, Google is enough.', { email: who })}
      </Head>
      <input type="text" hidden autocomplete="username" value={who} readOnly />
      <PasswordField label={tr('Your password')} value={password} onChange={form.typed(setPassword)} error={form.at('password') && notMine()} />
      <Submit form={form} icon={<LogIn size={18} />} disabled={!password}>
        {tr('Log in')}
      </Submit>
      <Later form={form} />
      <button type="button" class="link-like enter-link" onClick={() => go('forgot')}>
        {tr('I forgot my password')}
      </button>
    </form>
  )
}

/** Somebody new, with Google. */
function Name({ go, onDone }: { go: (s: Step) => void; onDone: () => void }) {
  const [username, setUsername] = useState('')
  const form = useForm({ bad_username: 'username', username_taken: 'username' })
  return (
    <form
      class="ob-step ob-form"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault()
        if (!isUsername(username)) return form.setWrong({ at: 'username', text: usernameRule() })
        // (they took so long that Google has to say it again)
        const again = (e: unknown) => {
          if (saysNo(e) && e.code === 'bad_google') go('google')
          throw e
        }
        if (await form.send(() => joinGoogle(username).catch(again))) onDone()
      }}
    >
      <Head title={tr('Choose your username')} back={() => go('hello')}>
        {missing.value?.email}
      </Head>
      <UsernameField value={username} onChange={form.typed(setUsername)} error={form.at('username')} />
      <Submit form={form} disabled={!username}>
        {tr('Create my account')}
      </Submit>
      <Later form={form} />
      <button type="button" class="link-like enter-link" onClick={() => go('login')}>
        {tr('I already have an account')}
      </button>
    </form>
  )
}

/** In Safari, with what Google said to the app on the Home Screen: they have to take it there. */
function Stray({ onLeave }: { onLeave: () => void }) {
  const [code] = useState(() => (answer.peek() as { stray: string }).stray)
  return (
    <div class="ob-step ob-form">
      <Head
        title={tr('Go back to Amethyst')}
        back={() => {
          answer.value = null
          onLeave()
        }}
      >
        {tr("Copy this code and paste it in Amethyst, on your Home Screen. Don't give it to anybody.")}
      </Head>
      <p class="card enter-stray">{code}</p>
      <button class="btn btn-primary wide" onClick={async () => ((await copyText(code)) ? toast(tr('Copied')) : toast(tr("Couldn't copy — write it down instead"), 'error'))}>
        <Copy size={18} /> {tr('Copy the code')}
      </button>
    </div>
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
  return err ? (
    <div class="ob-step enter-wait" role="status">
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
    </div>
  ) : (
    <Wait>{tr('Bringing your workouts…')}</Wait>
  )
}

const Wait = ({ children }: { children: ComponentChildren }) => (
  <div class="ob-step enter-wait" role="status">
    <LoaderCircle size={32} class="spin" aria-hidden="true" />
    <p class="ob-lead">{children}</p>
  </div>
)
