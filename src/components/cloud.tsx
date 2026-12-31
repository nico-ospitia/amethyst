import { CloudAlert, CloudCheck, CloudOff, LoaderCircle } from 'lucide-preact'
import { signedIn } from '../lib/account'
import { cloud, cloudMessage, cloudStatus } from '../lib/cloud'
import { tr } from '../lib/i18n'
import { fmtTime, plural, relativeDay } from '../lib/util'
import { toast } from './ui'

const when = (ts: number) => tr('{day} at {time}', { day: relativeDay(ts), time: fmtTime(ts) })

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

/** What the account's copy brought. */
export function toastRestored(r: { sessions: number; routines: number }): void {
  const [workouts, routines] = [plural(r.sessions, 'workout'), plural(r.routines, 'routine')]
  toast(r.sessions && r.routines ? tr('Restored {workouts} and {routines}', { workouts, routines }) : tr('Restored {what}', { what: r.routines ? routines : workouts }))
}
