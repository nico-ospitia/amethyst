import { CloudAlert, CloudCheck, CloudOff, History, LoaderCircle } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { accountErrorText, signedIn } from '../lib/account'
import { cloud, type CloudCopy, cloudMessage, cloudStatus, listCopies, restoreCopy } from '../lib/cloud'
import { tr } from '../lib/i18n'
import { capitalize, fmtShortDate, fmtTime, plural, relativeDay } from '../lib/util'
import { toast } from './ui'

const when = (ts: number) => tr('{day} at {time}', { day: relativeDay(ts), time: fmtTime(ts) })
const fmtSize = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)

/** One line about how the copy in the account is doing (nothing without an account). */
export function CloudStatusText() {
  const c = cloud.value
  const st = cloudStatus.value
  if (!signedIn.value) return null
  if (st === 'waiting')
    return (
      <span class="cloud-line warn">
        <CloudOff size={16} aria-hidden="true" /> {cloudMessage.value}
      </span>
    )
  if (st === 'error')
    return (
      <span class="cloud-line bad">
        <CloudAlert size={16} aria-hidden="true" /> {cloudMessage.value}
      </span>
    )
  if (st === 'uploading' || c.dirty)
    return (
      <span class="cloud-line">
        <LoaderCircle size={16} class="spin" aria-hidden="true" /> {tr('Backing up…')}
      </span>
    )
  return (
    <span class="cloud-line good">
      <CloudCheck size={16} aria-hidden="true" />
      {c.lastUpload ? tr('Backed up {when}', { when: when(c.lastUpload) }) : tr('Backed up')}
      {c.lastWorkouts != null ? ` · ${plural(c.lastWorkouts, 'workout')}` : ''}
    </span>
  )
}

/** What a copy or a file brought. */
export function toastRestored(r: { sessions: number; routines: number }): void {
  const [workouts, routines] = [plural(r.sessions, 'workout'), plural(r.routines, 'routine')]
  toast(r.sessions && r.routines ? tr('Restored {workouts} and {routines}', { workouts, routines }) : tr('Restored {what}', { what: r.routines ? routines : workouts }))
}

/** The account's copies, to bring back what one of them has. */
export function RestoreCopy({ onDone }: { onDone: () => void }) {
  const [copies, setCopies] = useState<CloudCopy[] | null>(null)
  const [pick, setPick] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const attempt = async (run: () => Promise<void>) => {
    setBusy(true)
    setErr('')
    try {
      await run()
    } catch (e) {
      setErr(accountErrorText(e))
    } finally {
      setBusy(false)
    }
  }
  const find = () =>
    attempt(async () => {
      const all = await listCopies()
      setCopies(all)
      setPick(all[0]?.id ?? null)
    })
  useEffect(() => void find(), [])
  const wrong = err && (
    <p class="form-error" role="alert">
      {err}
    </p>
  )

  if (!copies)
    return busy ? (
      <p class="cloud-line">
        <LoaderCircle size={18} class="spin" aria-hidden="true" /> {tr('Looking for your copies…')}
      </p>
    ) : (
      <>
        {wrong}
        <button class="btn btn-primary wide" onClick={find}>
          {tr('Try again')}
        </button>
      </>
    )
  if (!copies.length) return <p class="muted">{tr("There aren't any copies in your account yet.")}</p>

  return (
    <div>
      <p class="muted small-text">{tr('Restoring adds the copy\'s workouts, routines, body stats and settings to this phone. Nothing on this phone is deleted.')}</p>
      <ul class="copy-list" role="radiogroup" aria-label={tr('Copies')}>
        {copies.map((c, i) => (
          <li key={c.id}>
            <button role="radio" aria-checked={pick === c.id} class={`copy-row ${pick === c.id ? 'on' : ''}`} onClick={() => setPick(c.id)}>
              <span class="radio-dot" aria-hidden="true" />
              <span class="grow">
                <strong>{capitalize(when(Date.parse(c.created_at)))}</strong>
                {i === 0 && <span class="badge badge-strava">{tr('Newest')}</span>}
                <small class="muted block">
                  {plural(c.workouts, 'workout')}
                  {c.last_workout ? ` · ${tr('last {date}', { date: fmtShortDate(Date.parse(c.last_workout)) })}` : ''} · {fmtSize(c.bytes)}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {wrong}
      <button
        class="btn btn-primary wide"
        disabled={busy || pick == null}
        onClick={() =>
          attempt(async () => {
            const r = await restoreCopy(pick!)
            // another phone saved a new one meanwhile, and that one was the oldest
            if (!r) return setErr(tr('That copy is no longer there.'))
            toastRestored(r)
            onDone()
          })
        }
      >
        {busy ? <LoaderCircle size={18} class="spin" /> : <History size={18} />} {tr('Restore this copy')}
      </button>
    </div>
  )
}
