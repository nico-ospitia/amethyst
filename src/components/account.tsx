import { AtSign, BadgeCheck, Ellipsis, KeyRound, LoaderCircle, LogIn, LogOut, Mail, RefreshCw, Trash2 } from 'lucide-preact'
import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { cleanEmail, isEmail, isUsername } from '../../supabase/functions/amethyst-account/rules'
import { accountErrorText, changeEmail, changePassword, changeUsername, checkAccount, sendLink, signedIn } from '../lib/account'
import { cloudMessage, cloudStatus } from '../lib/cloud'
import { deleteAccount, gate, logOut, saveNow } from '../lib/enter'
import { tr } from '../lib/i18n'
import { account } from '../lib/state'
import { CloudStatusText } from './cloud'
import { EmailField, Field, PasswordField, PLAIN, Submit, useForm, useNewPassword, UsernameField } from './fields'
import { confirm, InfoHeading, openMenu, Sheet, toast } from './ui'

const notMine = () => tr("That's not your password.")

function ChangeUsername({ onDone }: { onDone: () => void }) {
  const [username, setUsername] = useState(account.peek().username ?? '')
  const form = useForm({ bad_username: 'username', username_taken: 'username' })
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!isUsername(username)) return form.setWrong({ at: 'username', text: usernameRule() })
        if (!(await form.send(() => changeUsername(username)))) return
        toast(tr('Now you are @{username}', { username }))
        onDone()
      }}
    >
      <UsernameField value={username} onChange={form.typed(setUsername)} error={form.at('username')} hint={tr('The friends you have stay. Whoever adds you from now on needs the new one.')} />
      <Submit form={form} disabled={!username || username === account.value.username}>
        {tr('Save')}
      </Submit>
    </form>
  )
}
export const usernameRule = () => tr('Between 3 and 20 characters, ending in a letter or a number.')

function ChangeEmail({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const form = useForm({ bad_email: 'email', email_taken: 'email', wrong: 'password' })
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!isEmail(cleanEmail(email))) return form.setWrong({ at: 'email', text: tr("That email doesn't look right.") })
        if (!(await form.send(() => changeEmail(email, password)))) return
        toast(tr('Email changed'))
        onDone()
      }}
    >
      <EmailField label={tr('New email')} value={email} onChange={form.typed(setEmail)} error={form.at('email')} hint={tr('Now it is {email}', { email: account.value.email ?? '' })} />
      <PasswordField label={tr('Your password')} value={password} onChange={form.typed(setPassword)} error={form.at('password') && notMine()} />
      <Submit form={form} disabled={!email || !password}>
        {tr('Save')}
      </Submit>
    </form>
  )
}

function ChangePassword({ onDone }: { onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const form = useForm({ wrong: 'current', weak_password: 'password', same_password: 'password' })
  const fresh = useNewPassword(form)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        const no = fresh.wrong()
        if (no) return form.setWrong(no)
        if (!(await form.send(() => changePassword(current, fresh.password)))) return
        toast(tr('Password changed'))
        onDone()
      }}
    >
      {/* so that the phone knows whose password it's keeping */}
      <input type="text" hidden autocomplete="username" value={account.value.username} readOnly />
      <PasswordField label={tr('Your password now')} value={current} onChange={form.typed(setCurrent)} error={form.at('current') && notMine()} />
      {fresh.fields}
      <p class="muted small-text">{tr('Your other phones will have to log in again.')}</p>
      <Submit form={form} disabled={!current || fresh.empty}>
        {tr('Save')}
      </Submit>
    </form>
  )
}

function DeleteAccount() {
  const [password, setPassword] = useState('')
  const [typed, setTyped] = useState('')
  const form = useForm({ wrong: 'password' })
  const word = tr('DELETE')
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (await form.send(() => deleteAccount(password))) toast(tr('Your account is deleted'))
      }}
    >
      <p>{tr('Your account, its copies, your place in Friends and everything on this phone are deleted for good.')}</p>
      <PasswordField label={tr('Your password')} value={password} onChange={form.typed(setPassword)} error={form.at('password') && notMine()} />
      <Field label={tr('Type {word} to confirm', { word })}>
        {(a) => <input {...a} {...PLAIN} autocapitalize="characters" autocomplete="off" value={typed} onInput={(e) => setTyped(e.currentTarget.value)} />}
      </Field>
      <Submit form={form} danger icon={<Trash2 size={18} />} disabled={!password || typed.trim().toUpperCase() !== word}>
        {tr('Delete my account')}
      </Submit>
    </form>
  )
}

type Open = 'username' | 'email' | 'password' | 'delete'
const titleOf = (what: Open) =>
  ({
    username: tr('Change my username'),
    email: tr('Change my email'),
    password: tr('Change my password'),
    delete: tr('Delete my account'),
  })[what]

/** Settings, without an account yet, or with one that this phone was taken out of. */
function NobodyIn() {
  const { username } = account.value
  return (
    <section class="card" aria-labelledby="account-title">
      <h2 id="account-title">{tr('Your account')}</h2>
      <p class="muted small-text">
        {username
          ? tr('This phone is no longer in the account of @{username}. What you log stays here until you log in.', { username })
          : tr('What you log stays on this phone, without a copy, until you have an account.')}
      </p>
      <button class="btn btn-primary wide" onClick={() => (gate.value = true)}>
        <LogIn size={18} /> {username ? tr('Log in') : tr('Create my account')}
      </button>
    </section>
  )
}

/** It isn't known yet that the email is theirs. Nothing waits for it, so this is the only place that says so. */
function Unverified() {
  const [busy, setBusy] = useState(false)
  // (a link works for a week)
  const sent = Date.now() - (account.value.link ?? 0) < 7 * 86_400_000
  useEffect(() => {
    if (!sent) return
    // whoever comes back from opening it sees it done
    const look = () => void (document.visibilityState === 'visible' && checkAccount(true).catch(() => {}))
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [sent])
  const send = async () => {
    setBusy(true)
    try {
      await sendLink()
    } catch (e) {
      toast(accountErrorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <span class="verify small-text">
      {sent && tr('Open the link in the email we sent you.')}
      <button type="button" class="link-like" disabled={busy} onClick={send}>
        {sent ? tr('Send it again') : tr('Verify my email')} {busy && <LoaderCircle size={14} class="spin" />}
      </button>
    </span>
  )
}

/** Settings: who you are, how the backup is doing, and what can be done with the account. */
export function AccountCard() {
  const [open, setOpen] = useState<Open | null>(null)
  const [leaving, setLeaving] = useState(false)
  if (!signedIn.value) return <NobodyIn />
  const { username = '', email, proved } = account.value
  const done = () => setOpen(null)
  const leave = async () => {
    const body = tr('Your workouts leave this phone but stay in your account: log in to have them back.')
    if (!(await confirm(tr('Log out of @{username}?', { username }), { body, ok: tr('Log out') }))) return
    setLeaving(true)
    try {
      if (await logOut()) return
      const lost = tr("The last changes aren't in your account yet, and they can't be saved right now. If you log out, they're lost.")
      if (await confirm(tr('Not everything is saved'), { body: lost, ok: tr('Log out anyway'), danger: true, preferCancel: true })) await logOut(true)
    } finally {
      setLeaving(false)
    }
  }
  const menu = () => {
    const item = (what: Open, icon: JSX.Element) => ({ label: titleOf(what), icon, danger: what === 'delete', run: () => setOpen(what) })
    openMenu(
      [
        item('username', <AtSign size={18} />),
        item('email', <Mail size={18} />),
        item('password', <KeyRound size={18} />),
        item('delete', <Trash2 size={18} />),
      ],
      tr('Your account'),
    )
  }
  return (
    <section class="card account-card">
      <InfoHeading title={tr('Your account')}>
        {tr('Everything you log is saved in it by itself: log in on another phone and there it is.')} {tr("It isn't encrypted: whoever runs Amethyst could read it. Your friends only see what you share with them.")}
      </InfoHeading>
      <p class="account-who">
        <strong>@{username}</strong>
        <span class="muted small-text">
          {email} {proved && <BadgeCheck size={16} aria-label={tr('Verified')} />}
        </span>
        {!proved && <Unverified />}
      </p>
      <p class="cloud-status">
        <CloudStatusText />
      </p>
      <div class="btn-col">
        <button
          class="btn btn-ghost"
          disabled={cloudStatus.value === 'uploading'}
          onClick={async () => {
            if (await saveNow()) toast(tr('Backed up'))
            // (without a message, it's that this phone is no longer in, and the card says so)
            else if (cloudMessage.value) toast(cloudMessage.value, 'error')
          }}
        >
          <RefreshCw size={18} /> {tr('Back up now')}
        </button>
        <button class="btn btn-ghost" onClick={menu}>
          <Ellipsis size={18} /> {tr('Account options')}
        </button>
        <button class="btn btn-ghost" disabled={leaving} onClick={leave}>
          {leaving ? <LoaderCircle size={18} class="spin" /> : <LogOut size={18} />} {tr('Log out')}
        </button>
      </div>
      <Sheet open={!!open} onClose={done} title={open ? titleOf(open) : ''}>
        {open === 'username' && <ChangeUsername onDone={done} />}
        {open === 'email' && <ChangeEmail onDone={done} />}
        {open === 'password' && <ChangePassword onDone={done} />}
        {open === 'delete' && <DeleteAccount />}
      </Sheet>
    </section>
  )
}
