import { Eye, EyeOff, LoaderCircle } from 'lucide-preact'
import type { ComponentChildren, JSX } from 'preact'
import { useId, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { breaksUsername, cleanCode, cleanUsername, CODE_LENGTH, isPassword, USERNAME_MAX } from '../../supabase/functions/amethyst-account/rules'
import { accountErrorText, saysNo } from '../lib/account'
import { breaksName, NAME_MAX } from '../lib/friend-data'
import { tr } from '../lib/i18n'
import { move } from '../lib/motion'

/*
 * What's typed in the forms of the account and Friends. A field's rule shows in red as soon as what's typed breaks it;
 * what's only missing (too short, no number yet) is said when it's sent.
 */

/** What's wrong in a form: the field or the button it's about, and whether it's only that the server isn't there. */
export interface Wrong {
  at?: string
  text: string
  away?: boolean
}

/** Sends a form. What the server says no to is said under the field it's about: `places` says which, by its word. */
export function useForm(places: Record<string, string> = {}) {
  const [by, setBy] = useState<string | null>(null)
  const [wrong, setWrong] = useState<Wrong | null>(null)
  return {
    busy: by !== null,
    /** the button it's being sent with: '' is its own (`Submit`) */
    by,
    wrong,
    setWrong,
    /** what to say under that field */
    at: (field: string) => (wrong?.at === field ? wrong.text : undefined),
    /** something was typed: what was wrong may not be any more */
    typed:
      <T,>(set: (v: T) => void) =>
      (v: T) => {
        set(v)
        setWrong(null)
      },
    send: async (run: () => Promise<unknown>, button = ''): Promise<boolean> => {
      setBy(button)
      setWrong(null)
      try {
        await run()
        return true
      } catch (e) {
        setWrong({ at: (saysNo(e) && places[e.code]) || button || undefined, text: accountErrorText(e), away: !saysNo(e) })
        return false
      } finally {
        setBy(null)
      }
    },
  }
}
export type Form = ReturnType<typeof useForm>

interface FieldProps {
  value: string
  onChange: (v: string) => void
  error?: string
  hint?: string
}

/** A name over a field, and under it what's wrong with it or else what it's for. */
export function Field(props: { label: string; hint?: string; error?: string; children: (a: { id: string; 'aria-invalid': boolean; 'aria-describedby'?: string }) => JSX.Element }) {
  const [id, note] = [useId(), useId()]
  const { error, hint } = props
  return (
    <div class={`field ${error ? 'wrong' : ''}`}>
      <label for={id}>{props.label}</label>
      {props.children({ id, 'aria-invalid': !!error, ...((error || hint) && { 'aria-describedby': note }) })}
      {(error || hint) && (
        <p id={note} class={error ? 'form-error' : 'field-hint'} role={error ? 'alert' : undefined}>
          {error || hint}
        </p>
      )}
    </div>
  )
}

/** For what isn't words: no capitals, no corrections. */
export const PLAIN = { autocapitalize: 'none', autocorrect: 'off', spellcheck: false } as const

export const nameRule = () => tr('Between 2 and 30 characters, ending in a letter or a number.')

export function NameField({ label, value, onChange, onBlur, error, hint, placeholder }: FieldProps & { label: string; placeholder?: string; onBlur?: () => void }) {
  const rule = breaksName(value) ? tr('Only letters, numbers, spaces, hyphens and apostrophes, and it starts with a letter.') : undefined
  return (
    <Field label={label} hint={hint} error={rule ?? error}>
      {(a) => <input {...a} value={value} placeholder={placeholder} maxLength={NAME_MAX} autocomplete="given-name" onInput={(e) => onChange(e.currentTarget.value)} onBlur={onBlur} />}
    </Field>
  )
}

export function UsernameField({ value, onChange, error, hint }: FieldProps) {
  const rule = breaksUsername(value) ? tr('Only letters without accents, numbers, dots, hyphens and underscores, and it starts with a letter.') : undefined
  return (
    <Field label={tr('Username')} hint={hint} error={rule ?? error}>
      {(a) => <input {...a} {...PLAIN} value={value} maxLength={USERNAME_MAX} autocomplete="username" onInput={(e) => onChange(cleanUsername(e.currentTarget.value))} />}
    </Field>
  )
}

export function EmailField({ value, onChange, error, hint, label = tr('Email') }: FieldProps & { label?: string }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(a) => <input {...a} {...PLAIN} type="email" value={value} maxLength={254} autocomplete="email" onInput={(e) => onChange(e.currentTarget.value)} />}
    </Field>
  )
}

/** The username or the email of somebody who has an account. */
export function WhoField({ value, onChange, error }: FieldProps) {
  return (
    <Field label={tr('Username or email')} error={error}>
      {(a) => <input {...a} {...PLAIN} inputMode="email" value={value} maxLength={254} autocomplete="username" onInput={(e) => onChange(e.currentTarget.value)} />}
    </Field>
  )
}

/** As on a locked iPhone. With reduced motion they only blink. */
const SHAKE: Keyframe[] = [0, -9, 9, -8, 7, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)`, easing: 'ease-in-out' }))
const BLINK: Keyframe[] = [1, 0.25, 1].map((opacity) => ({ opacity }))

/** With an eye to see it. `fresh`: a new one, so the phone can suggest it. When it's wrong, its dots shake. */
export function PasswordField({ label, value, onChange, error, hint, fresh }: FieldProps & { label: string; fresh?: boolean }) {
  const [shown, setShown] = useState(false)
  const dots = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (error) move(dots.current, SHAKE, 350, 'linear') ?? move(dots.current, BLINK, 350)
  }, [error])
  return (
    <Field label={label} hint={hint} error={error}>
      {(a) => (
        <div class="pass">
          <input
            {...a}
            ref={dots}
            {...PLAIN}
            type={(shown ? 'text' : 'password') as 'password'}
            value={value}
            maxLength={200}
            autocomplete={fresh ? 'new-password' : 'current-password'}
            onInput={(e) => onChange(e.currentTarget.value)}
          />
          <button type="button" class="icon-btn" aria-label={shown ? tr('Hide the password') : tr('Show the password')} onClick={() => setShown(!shown)}>
            {shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>
      )}
    </Field>
  )
}

export const codeRule = () => tr('The code has {n} digits.', { n: CODE_LENGTH })
/** The one that was sent to their email: iPhones offer it over the keyboard. */
export function CodeField({ value, onChange, error, hint }: FieldProps) {
  return (
    <Field label={tr('Code')} hint={hint} error={error}>
      {(a) => (
        <input
          {...a}
          {...PLAIN}
          class="enter-code"
          inputMode="numeric"
          autocomplete="one-time-code"
          maxLength={CODE_LENGTH + 4}
          value={value}
          onInput={(e) => onChange((e.currentTarget.value = cleanCode(e.currentTarget.value).slice(0, CODE_LENGTH)))}
        />
      )}
    </Field>
  )
}

export const passwordRule = () => tr('At least 8 characters, with letters and numbers.')

/** A new password, twice. `wrong` looks at both before sending them. */
export function useNewPassword(form: Form) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  return {
    password,
    empty: !password || !again,
    wrong: (): Wrong | undefined => {
      if (!isPassword(password)) return { at: 'password', text: passwordRule() }
      if (password !== again) return { at: 'again', text: tr("It isn't the same as the one above.") }
    },
    fields: (
      <>
        <PasswordField fresh label={tr('New password')} value={password} onChange={form.typed(setPassword)} hint={passwordRule()} error={form.at('password')} />
        <PasswordField fresh label={tr('Repeat it')} value={again} onChange={form.typed(setAgain)} error={form.at('again')} />
      </>
    ),
  }
}

/** The button of a form, and over it what's wrong that isn't about one field. */
export function Submit(props: { form: Form; icon?: JSX.Element; children: ComponentChildren; danger?: boolean; disabled?: boolean }) {
  const { busy, by, wrong } = props.form
  return (
    <>
      {wrong && !wrong.at && (
        <p class="form-error" role="alert">
          {wrong.text}
        </p>
      )}
      <button class={`btn ${props.danger ? 'btn-danger' : 'btn-primary'} wide`} type="submit" disabled={busy || props.disabled}>
        {by === '' ? <LoaderCircle size={18} class="spin" /> : props.icon} {props.children}
      </button>
    </>
  )
}
