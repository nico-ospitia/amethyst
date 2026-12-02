import { signal } from '@preact/signals'
import { CloudAlert, CloudCheck, CloudOff, CloudUpload, Copy, History, KeyRound, LoaderCircle, RefreshCw, Share, Trash2 } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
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
import { fmtShortDate, fmtTime, plural, relativeDay } from '../lib/util'
import { confirm, openMenu, Sheet, toast } from './ui'

/** Set before going to Settings to open the restore sheet there. */
export const cloudRestoreRequested = signal(false)

const when = (ts: number) => `${relativeDay(ts)} at ${fmtTime(ts)}`
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const fmtSize = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`)

/** One line about the state of the cloud backup (nothing when it's off). */
export function CloudStatusText() {
  const c = cloud.value
  const st = cloudStatus.value
  if (!c.key) return null
  if (st === 'uploading' || (st === 'idle' && c.dirty))
    return (
      <span class="cloud-line">
        <LoaderCircle size={16} class="spin" aria-hidden="true" /> Backing up…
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
      {c.lastUpload ? `Backed up ${when(c.lastUpload)}` : 'Backed up'}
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
  useEffect(() => {
    if (cloudRestoreRequested.value) {
      cloudRestoreRequested.value = false
      setRestore({})
    }
  }, [])

  const start = async () => {
    setBusy(true)
    try {
      const r = await turnOn()
      if ('taken' in r) setRestore({ intro: 'You already have a cloud backup. Enter its backup key to connect this phone.' })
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
          label: 'Turn off on this phone',
          hint: 'Your cloud copies stay. To turn it back on you need your backup key.',
          icon: <CloudOff size={18} />,
          run: async () => {
            await turnOff(false)
            toast('Cloud backup is off')
          },
        },
        {
          label: 'Turn off and delete cloud copies',
          danger: true,
          icon: <Trash2 size={18} />,
          run: async () => {
            if (!(await confirm('Delete all cloud copies?', { body: 'Every copy in the cloud is deleted. The data on this phone stays.', ok: 'Delete copies', danger: true }))) return
            try {
              await turnOff(true)
              toast('Cloud copies deleted')
            } catch (e) {
              toast(cloudErrorText(e), 'error')
            }
          },
        },
      ],
      'Cloud backup',
    )

  return (
    <section class="card cloud-card" aria-labelledby="cloud-title">
      <div class="row-between">
        <h2 id="cloud-title">Cloud backup</h2>
        {c.key && <span class="badge badge-strava">On</span>}
      </div>
      {c.key ? (
        <>
          <p class="cloud-status">
            <CloudStatusText />
          </p>
          <p class="muted small-text">A copy of all your data is saved after every workout and whenever you change something. The newest 30 copies are kept, plus one per month.</p>
          <div class="btn-col">
            <button
              class="btn btn-ghost"
              disabled={cloudStatus.value === 'uploading'}
              onClick={async () => {
                await backUpNow(true)
                if (cloudStatus.value === 'idle') toast('Backed up')
                else toast(cloudMessage.value, 'error')
              }}
            >
              <RefreshCw size={18} /> Back up now
            </button>
            <button class="btn btn-ghost" onClick={() => setShownKey(c.key!)}>
              <KeyRound size={18} /> Show backup key
            </button>
            <button class="btn btn-ghost" onClick={() => setRestore({})}>
              <History size={18} /> Restore a cloud copy
            </button>
            <button class="btn btn-ghost danger" onClick={offMenu}>
              <CloudOff size={18} /> Turn off
            </button>
          </div>
        </>
      ) : (
        <>
          <p class="muted small-text">Keep a copy of all your data online. It's saved automatically after every workout, so you can get everything back on a new phone with your backup key.</p>
          <div class="btn-col">
            <button class="btn btn-primary" disabled={busy} onClick={start}>
              {busy ? <LoaderCircle size={18} class="spin" /> : <CloudUpload size={18} />} Turn on cloud backup
            </button>
            <button class="btn btn-ghost" onClick={() => setRestore({})}>
              <KeyRound size={18} /> I have a backup key
            </button>
          </div>
        </>
      )}
      <KeySheet keyText={shownKey} onClose={() => setShownKey(null)} />
      <Sheet open={!!restore} onClose={() => setRestore(null)} title="Restore from the cloud">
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
    <Sheet open={!!keyText} onClose={onClose} title="Your backup key">
      <p>Save this key somewhere safe, like the Notes or Passwords app. You need it to get your data back on a new phone or after reinstalling the app.</p>
      <p class="key-box" aria-label={`Backup key ${pretty}`}>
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
            toast(ok ? 'Key copied' : "Couldn't copy — write it down instead", ok ? 'info' : 'error')
          }}
        >
          <Copy size={18} /> {copied ? 'Copied' : 'Copy'}
        </button>
        {canShare && (
          <button
            class="btn btn-ghost grow"
            onClick={() => navigator.share({ title: 'Amethyst backup key', text: `Amethyst backup key: ${pretty}` }).catch(() => {})}
          >
            <Share size={18} /> Share
          </button>
        )}
      </div>
      <p class="muted small-text">You can see it again in Settings → Cloud backup. Anyone with this key can read your backups, so keep it private.</p>
      <button class="btn btn-primary wide" onClick={onClose}>
        Done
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
      setErr('A backup key has 24 letters and numbers, like K7QM-3XRA-PZ9D-H2VW-T6NB-EJ4C.')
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
        <p class="muted">{intro ?? 'Enter the backup key you saved when you turned on cloud backup.'}</p>
        <label class="field">
          <span>Backup key</span>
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
          {busy ? <LoaderCircle size={18} class="spin" /> : <KeyRound size={18} />} Find my backups
        </button>
      </form>
    )

  if (!found.claimed || !found.copies.length)
    return (
      <div class="restore-empty">
        <p>There are no cloud copies for this key yet.</p>
        {found.key !== saved && (
          <button
            class="btn btn-primary wide"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await useKey(found.key)
              setBusy(false)
              toast('Cloud backup is on')
              onDone()
            }}
          >
            <CloudUpload size={18} /> Back up this phone with this key
          </button>
        )}
      </div>
    )

  return (
    <div>
      <p class="muted small-text">Restoring adds the copy's workouts, routines, body stats and settings to this phone. Nothing on this phone is deleted.</p>
      <ul class="copy-list" role="radiogroup" aria-label="Cloud copies">
        {found.copies.map((c, i) => {
          const at = Date.parse(c.created_at)
          return (
            <li key={c.id}>
              <button role="radio" aria-checked={pick === c.id} class={`copy-row ${pick === c.id ? 'on' : ''}`} onClick={() => setPick(c.id)}>
                <span class="radio-dot" aria-hidden="true" />
                <span class="grow">
                  <strong>{cap(when(at))}</strong>
                  {i === 0 && <span class="badge badge-strava">Newest</span>}
                  <small class="muted block">
                    {plural(c.workouts, 'workout')}
                    {c.last_workout ? ` · last ${fmtShortDate(Date.parse(c.last_workout))}` : ''} · {fmtSize(c.bytes)}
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
            toast(`Restored ${plural(r.workouts, 'workout')} and ${plural(r.routines, 'routine')}`)
            onDone()
          } catch (e) {
            setErr(cloudErrorText(e))
          } finally {
            setBusy(false)
          }
        }}
      >
        {busy ? <LoaderCircle size={18} class="spin" /> : <History size={18} />} Restore this copy
      </button>
    </div>
  )
}
