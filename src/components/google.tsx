import { LoaderCircle } from 'lucide-preact'
import { fromSafari, inSafari, toGoogle } from '../lib/google'
import { tr } from '../lib/i18n'
import { Field, type Form, PLAIN } from './fields'

/** Google's own mark: its rules don't let its colours change. */
const Mark = () => (
  <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
)

/** Over a form, for who would rather not fill it in. `onBack`: what Google said has been pasted here. */
export function WithGoogle({ form, onBack }: { form: Form; onBack: () => void }) {
  const wrong = form.at('google')
  return (
    <div class="google">
      <button type="button" class="btn wide" disabled={form.busy} onClick={() => form.send(toGoogle, 'google')}>
        {form.by === 'google' ? <LoaderCircle size={20} class="spin" /> : <Mark />} {tr('Continue with Google')}
      </button>
      {wrong && (
        <p class="form-error" role="alert">
          {wrong}
        </p>
      )}
      {inSafari() && (
        <Field label={tr('Did Safari give you a code? Paste it here')} error={form.at('pasted')}>
          {(a) => (
            <input
              {...a}
              {...PLAIN}
              autocomplete="off"
              onInput={(e) => {
                const pasted = e.currentTarget.value.trim()
                if (pasted && fromSafari(pasted)) onBack()
                else form.setWrong(pasted ? { at: 'pasted', text: tr("That isn't the code.") } : null)
              }}
            />
          )}
        </Field>
      )}
      <p class="or" aria-hidden="true">
        {tr('or')}
      </p>
    </div>
  )
}
