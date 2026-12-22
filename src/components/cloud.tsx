import { signal } from '@preact/signals'
import { CloudAlert, CloudCheck, CloudOff, CloudUpload, Copy, History, KeyRound, LoaderCircle, RefreshCw, Share, Trash2, X } from 'lucide-preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { copyText } from '../lib/clipboard'
import {
  backUpNow,
  cloud,
  type CloudCopy,
  cloudErrorText,
  cloudMessage,
  cloudStatus,
  listCopies,
  restoreCopy,
  turnOff,
  turnOn,
  useKey,
} from '../lib/cloud'
import { extractKey, formatKey, isValidKey } from '../lib/cloud-key'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { history, ready, settings, updateSettings } from '../lib/state'
import { capitalize, fmtShortDate, fmtTime, plural, relativeDay } from '../lib/util'
import { offerFriends } from './friends-ui'
import { confirm, openMenu, Sheet, toast } from './ui'

/** Set before going to Settings to open the restore sheet there. */
export const cloudRestoreRequested = signal(false)
/** Set before going to Settings to scroll to the cloud backup card. */
const cloudCardRequested = signal(false)

const WEEK = 7 * 86_400_000

/** Whether Home shows the cloud backup banner: backup off, some progress to lose, and a week since it was last closed. */
export function cloudNudgeDue(now = Date.now()): boolean {
  const last = settings.value.cloudNudge
  return ready.value && !cloud.value.key && history.value.length > 0 && (!last || now - last >= WEEK)
}

/** Home: once a week, while cloud backup is off, a banner saying the progress can be backed up. */
export function CloudNudge() {
  if (!cloudNudgeDue()) return null
  // closing it or following it both count: it comes back a week later if backup is still off
  const later = () => updateSettings({ cloudNudge: Date.now() })
  return (
    <section class="card install cloud-nudge" aria-labelledby="cloud-nudge-title">
      <span class="tile-icon" aria-hidden="true">
        <CloudUpload size={20} />
      </span>
      <div class="grow">
        <h2 id="cloud-nudge-title">{tr('Back up your progress')}</h2>
        <p class="muted small-text">{tr('Your workouts are only on this phone. Turn on cloud backup and get them all back if you lose or change your phone.')}</p>
        <button
          class="btn btn-primary btn-sm"
          onClick={() => {
            later()
            cloudCardRequested.value = true
            go('settings')
          }}
        >
          <CloudUpload size={16} /> {tr('Set up cloud backup')}
        </button>
      </div>
      <button class="icon-btn small" aria-label={tr('Remind me next week')} onClick={later}>
        <X size={18} />
      </button>
    </section>
  )
}

const when = (ts: number) => tr('{day} at {time}', { day: relativeDay(ts), time: fmtTime(ts) })
const fmtSize = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)

/** One line about the state of the cloud backup (nothing when it's off). */
export function CloudStatusText() {
  const c = cloud.value
  const st = cloudStatus.value
  if (!c.key) return null
  if (st === 'uploading' || (st === 'idle' && c.dirty))
    return (
      <span class="cloud-line">
        <LoaderCircle size={16} class="spin" aria-hidden="true" /> {tr('Backing up…')}
      </span>
    )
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
  return (
    <span class="cloud-line good">
      <CloudCheck size={16} aria-hidden="true" />
      {c.lastUpload ? tr('Backed up {when}', { when: when(c.lastUpload) }) : tr('Backed up')}
      {c.lastWorkouts != null ? ` · ${plural(c.lastWorkouts, 'workout')}` : ''}
    </span>
  )
}

/** Settings card: turn on, status, key, restore, turn off. */
export function CloudCard() {
  const c = cloud.value
  const [shownKey, setShownKey] = useState<string | null>(null)
  const [restore, setRestore] = useState<{ intro?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const card = useRef<HTMLElement>(null)
  useEffect(() => {
    if (cloudRestoreRequested.value) {
      cloudRestoreRequested.value = false
      setRestore({})
    }
    if (cloudCardRequested.value) {
      cloudCardRequested.value = false
      card.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }, [])

  const start = async () => {
    setBusy(true)
    try {
      const r = await turnOn()
      if ('taken' in r) setRestore({ intro: tr('You already have a cloud backup. Enter its backup key to connect this phone.') })
      else setShownKey(r.key)
    } catch (e) {
      toast(cloudErrorText(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const offMenu = () =>
    openMenu(
      [
        {
          label: tr('Turn off on this phone'),
          hint: tr('Your cloud copies stay. To turn it back on you need your backup key.'),
          icon: <CloudOff size={18} />,
          run: async () => {
            await turnOff(false)
            toast(tr('Cloud backup is off'))
          },
        },
        {
          label: tr('Turn off and delete cloud copies'),
          danger: true,
          icon: <Trash2 size={18} />,
          run: async () => {
            if (!(await confirm(tr('Delete all cloud copies?'), { body: tr('Every copy in the cloud is deleted. The data on this phone stays.'), ok: tr('Delete copies'), danger: true }))) return
            try {
              await turnOff(true)
              toast(tr('Cloud copies deleted'))
            } catch (e) {
              toast(cloudErrorText(e), 'error')
            }
          },
        },
      ],
      tr('Cloud backup'),
    )

  return (
    <section ref={card} class="card cloud-card" aria-labelledby="cloud-title">
      <div class="row-between">
        <h2 id="cloud-title">{tr('Cloud backup')}</h2>
        {c.key && <span class="badge badge-strava">{tr('On')}</span>}
      </div>
      {c.key ? (
        <>
          <p class="cloud-status">
            <CloudStatusText />
          </p>
          <p class="muted small-text">{tr('A copy of all your data is saved after every workout and whenever you change something. The newest 30 copies are kept, plus one per month.')}</p>
          <div class="btn-col">
            <button
              class="btn btn-ghost"
              disabled={cloudStatus.value === 'uploading'}
              onClick={async () => {
                await backUpNow(true)
                if (cloudStatus.value === 'idle') toast(tr('Backed up'))
                else toast(cloudMessage.value, 'error')
              }}
            >
              <RefreshCw size={18} /> {tr('Back up now')}
            </button>
            <button class="btn btn-ghost" onClick={() => setShownKey(c.key!)}>
              <KeyRound size={18} /> {tr('Show backup key')}
            </button>
            <button class="btn btn-ghost" onClick={() => setRestore({})}>
              <History size={18} /> {tr('Restore a cloud copy')}
            </button>
            <button class="btn btn-ghost danger" onClick={offMenu}>
              <CloudOff size={18} /> {tr('Turn off')}
            </button>
          </div>
        </>
      ) : (
        <>
          <p class="muted small-text">{tr('Keep a copy of all your data online. It\'s saved automatically after every workout, so you can get everything back on a new phone with your backup key.')}</p>
          <div class="btn-col">
            <button class="btn btn-primary" disabled={busy} onClick={start}>
              {busy ? <LoaderCircle size={18} class="spin" /> : <CloudUpload size={18} />} {tr('Turn on cloud backup')}
            </button>
            <button class="btn btn-ghost" onClick={() => setRestore({})}>
              <KeyRound size={18} /> {tr('I have a backup key')}
            </button>
          </div>
        </>
      )}
      <KeySheet keyText={shownKey} onClose={() => setShownKey(null)} />
      <Sheet open={!!restore} onClose={() => setRestore(null)} title={tr('Restore from the cloud')}>
        {restore && <RestoreBody intro={restore.intro} onDone={() => setRestore(null)} />}
      </Sheet>
    </section>
  )
}

function KeySheet({ keyText, onClose }: { keyText: string | null; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const pretty = keyText ? formatKey(keyText) : ''
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator
  return (
    <Sheet open={!!keyText} onClose={onClose} title={tr('Your backup key')}>
      <p>{tr('Save this key somewhere safe, like the Notes or Passwords app. You need it to get your data back on a new phone or after reinstalling the app.')}</p>
      <p class="key-box" aria-label={tr('Backup key {key}', { key: pretty })}>
        {/* two lines of three groups; pasted together they still read as one key */}
        <span>{pretty.slice(0, 14)}</span>
        <span>{pretty.slice(15)}</span>
      </p>
      <div class="row-gap">
        <button
          class="btn btn-ghost grow"
          onClick={async () => {
            const ok = await copyText(pretty)
            setCopied(ok)
            toast(ok ? tr('Key copied') : tr("Couldn't copy — write it down instead"), ok ? 'info' : 'error')
          }}
        >
          <Copy size={18} /> {copied ? tr('Copied') : tr('Copy')}
        </button>
        {canShare && (
          <button
            class="btn btn-ghost grow"
            onClick={() => navigator.share({ title: tr('Amethyst backup key'), text: `${tr('Amethyst backup key')}: ${pretty}` }).catch(() => {})}
          >
            <Share size={18} /> {tr('Share')}
          </button>
        )}
      </div>
      <p class="muted small-text">{tr('You can see it again in Settings → Cloud backup. Anyone with this key can read your backups, so keep it private.')}</p>
      <button class="btn btn-primary wide" onClick={onClose}>
        {tr('Done')}
      </button>
    </Sheet>
  )
}

function RestoreBody({ intro, onDone }: { intro?: string; onDone: () => void }) {
  const saved = cloud.value.key
  const [input, setInput] = useState('')
  const [found, setFound] = useState<{ key: string; claimed: boolean; copies: CloudCopy[] } | null>(null)
  const [pick, setPick] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const find = async (key: string) => {
    if (!isValidKey(key)) {
      setErr(tr('A backup key has 24 letters and numbers, like K7QM-3XRA-PZ9D-H2VW-T6NB-EJ4C.'))
      return
    }
    setBusy(true)
    setErr('')
    try {
      const r = await listCopies(key)
      setFound({ key, ...r })
      setPick(r.copies[0]?.id ?? null)
    } catch (e) {
      setErr(cloudErrorText(e))
    } finally {
      setBusy(false)
    }
  }
  // this phone already has the key: list its copies right away
  useEffect(() => void (saved && !intro && find(saved)), [])

  if (!found)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void find(extractKey(input))
        }}
      >
        <p class="muted">{intro ?? tr('Enter the backup key you saved when you turned on cloud backup.')}</p>
        <label class="field">
          <span>{tr('Backup key')}</span>
          <input
            class="key-input"
            value={input}
            onInput={(e) => setInput(e.currentTarget.value)}
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            autocapitalize="characters"
            autocomplete="off"
            autocorrect="off"
            spellcheck={false}
            autofocus={!saved || !!intro}
          />
        </label>
        {err && <p class="form-error">{err}</p>}
        <button class="btn btn-primary wide" type="submit" disabled={busy || !input.trim()}>
          {busy ? <LoaderCircle size={18} class="spin" /> : <KeyRound size={18} />} {tr('Find my backups')}
        </button>
      </form>
    )

  if (!found.claimed || !found.copies.length)
    return (
      <div class="restore-empty">
        <p>{tr('There are no cloud copies for this key yet.')}</p>
        {found.key !== saved && (
          <button
            class="btn btn-primary wide"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await useKey(found.key)
              setBusy(false)
              toast(tr('Cloud backup is on'))
              onDone()
            }}
          >
            <CloudUpload size={18} /> {tr('Back up this phone with this key')}
          </button>
        )}
      </div>
    )

  return (
    <div>
      <p class="muted small-text">{tr('Restoring adds the copy\'s workouts, routines, body stats and settings to this phone. Nothing on this phone is deleted.')}</p>
      <ul class="copy-list" role="radiogroup" aria-label={tr('Cloud copies')}>
        {found.copies.map((c, i) => {
          const at = Date.parse(c.created_at)
          return (
            <li key={c.id}>
              <button role="radio" aria-checked={pick === c.id} class={`copy-row ${pick === c.id ? 'on' : ''}`} onClick={() => setPick(c.id)}>
                <span class="radio-dot" aria-hidden="true" />
                <span class="grow">
                  <strong>{capitalize(when(at))}</strong>
                  {i === 0 && <span class="badge badge-strava">{tr('Newest')}</span>}
                  <small class="muted block">
                    {plural(c.workouts, 'workout')}
                    {c.last_workout ? ` · ${tr('last {date}', { date: fmtShortDate(Date.parse(c.last_workout)) })}` : ''} · {fmtSize(c.bytes)}
                  </small>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {err && <p class="form-error">{err}</p>}
      <button
        class="btn btn-primary wide"
        disabled={busy || pick == null}
        onClick={async () => {
          setBusy(true)
          setErr('')
          try {
            const r = await restoreCopy(found.key, pick)
            toast(tr('Restored {workouts} and {routines}', { workouts: plural(r.workouts, 'workout'), routines: plural(r.routines, 'routine') }))
            onDone()
            void offerFriends(r.friends)
          } catch (e) {
            setErr(cloudErrorText(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <LoaderCircle size={18} class="spin" /> : <History size={18} />} {tr('Restore this copy')}
      </button>
    </div>
  )
}
