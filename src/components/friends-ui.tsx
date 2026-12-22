import { Clock, Copy, LoaderCircle, Share, Trophy, UserPlus, Users } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { copyText } from '../lib/clipboard'
import { exById, exName } from '../lib/exercises'
import { asSession, type FriendWorkout, type Person } from '../lib/friend-data'
import { askFriend, formatCode, friendNews, friends, friendsErrorText, friendsOn, isCode, readCode, resumeFriends, workoutKey } from '../lib/friends'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { settings } from '../lib/state'
import { compact, kgTo, weightUnit } from '../lib/units'
import { capitalize, fmtDate, fmtLength, plural, relativeDay, workoutName } from '../lib/util'
import { PersonFace } from './face'
import { confirm, toast } from './ui'

/** Home: the way to Friends, with how much is new there. */
export function FriendsButton() {
  const n = friendNews.value
  return (
    <button class="avatar fr-open" aria-label={n ? tr('Friends, {n} new', { n }) : tr('Friends')} onClick={() => go('friends')}>
      <Users size={21} aria-hidden="true" />
      {n > 0 && <span class="fr-news tnum">{n > 9 ? '9+' : n}</span>}
    </button>
  )
}

/** Your code to hand out, and the field for somebody else's. `code`: the one an invitation came with. */
export function AddFriend({ code = '', onDone }: { code?: string; onDone?: () => void }) {
  const [input, setInput] = useState(code && formatCode(code))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(false)
  const mine = friends.value.me?.code ?? ''
  const pretty = formatCode(mine)
  const invite = async () => {
    const link = `${new URL('.', location.href.split('#')[0]).href}#/friends/${mine}`
    await navigator.share({ text: `${tr('Add me on Amethyst with my code {code}', { code: pretty })}: ${link}` }).catch(() => {})
  }
  const send = async () => {
    const theirs = readCode(input)
    if (!isCode(theirs)) return setErr(tr('A friend code has 8 letters and numbers, like K7QM-2XTP.'))
    setBusy(true)
    setErr('')
    try {
      const r = await askFriend(theirs)
      setInput('')
      toast(r.friends ? tr('{name} is now in your friends', { name: r.person.name }) : tr('Request sent to {name}', { name: r.person.name }))
      onDone?.()
    } catch (e) {
      setErr(friendsErrorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div class="fr-add">
      <p class="field-label">{tr('Your code')}</p>
      <p class="key-box">{pretty}</p>
      <div class="row-gap">
        <button
          class="btn btn-ghost grow"
          onClick={async () => {
            const ok = await copyText(pretty)
            setCopied(ok)
            toast(ok ? tr('Code copied') : tr("Couldn't copy — write it down instead"), ok ? 'info' : 'error')
          }}
        >
          <Copy size={18} /> {copied ? tr('Copied') : tr('Copy')}
        </button>
        {'share' in navigator && (
          <button class="btn btn-ghost grow" onClick={invite}>
            <Share size={18} /> {tr('Invite')}
          </button>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <label class="field">
          <span>{tr("Your friend's code")}</span>
          <input
            class="key-input"
            value={input}
            onInput={(e) => (setInput(e.currentTarget.value), setErr(''))}
            placeholder="K7QM-2XTP"
            autocapitalize="characters"
            autocomplete="off"
            autocorrect="off"
            spellcheck={false}
          />
        </label>
        {err && (
          <p class="form-error" role="alert">
            {err}
          </p>
        )}
        <button class="btn btn-primary wide" type="submit" disabled={busy || !input.trim()}>
          {busy ? <LoaderCircle size={18} class="spin" /> : <UserPlus size={18} />} {tr('Send request')}
        </button>
      </form>
    </div>
  )
}

/** A friend's workout in a list, like the ones in History. `who`: said on top, where there are several people. */
export function FriendWorkoutCard({ f, who, isNew }: { f: FriendWorkout; who?: Person; isNew?: boolean }) {
  const { units: u, lang } = settings.value
  const { s, exercises } = asSession(f.w, f.id, exById.value)
  const recs = f.w.entries.reduce((n, e) => n + e.sets.filter((x) => x.rec).length, 0)
  return (
    <button class={`card hist ${isNew ? 'fr-new' : ''}`} onClick={() => go('friend-workout', workoutKey(f))}>
      {who ? (
        <span class="fr-who">
          <PersonFace who={who} />
          <span class="grow">
            <strong>{who.name}</strong>
            <span class="muted block small-text">{workoutName(f.w.name)}</span>
          </span>
          <span class="muted small-text">
            {capitalize(relativeDay(f.w.start))}
            {isNew && <i class="fr-dot" role="img" aria-label={tr('New')} />}
          </span>
        </span>
      ) : (
        <span class="row-between">
          <strong>{workoutName(f.w.name)}</strong>
          <span class="muted small-text">{fmtDate(f.w.start)}</span>
        </span>
      )}
      <span class="hist-meta muted small-text">
        <span>
          <Clock size={14} aria-hidden="true" /> {fmtLength(f.w.end - f.w.start)}
        </span>
        <span>{plural(f.w.sets, 'set')}</span>
        {f.w.volume > 0 && (
          <span>
            {compact(kgTo(f.w.volume, u))} {weightUnit(u)}
          </span>
        )}
        {recs > 0 && (
          <span class="rec-count">
            <Trophy size={14} aria-hidden="true" /> {recs}
          </span>
        )}
      </span>
      <ul class="hist-ex">
        {s.entries.slice(0, 3).map((e) => (
          <li key={e.id}>
            {e.sets.filter((x) => x.type !== 'w').length} × {exName(exercises.get(e.ex)!, lang)}
          </li>
        ))}
        {s.entries.length > 3 && <li class="muted">{tr('+{n} more', { n: s.entries.length - 3 })}</li>}
      </ul>
    </button>
  )
}

/** After restoring a backup made while Friends was on: go on as that person, if this phone isn't anybody yet. */
export async function offerFriends(saved: { secret: string; name: string } | undefined): Promise<void> {
  if (!saved || friendsOn.peek()) return
  const yes = await confirm(tr('Stay in Friends as {name}?', { name: saved.name }), {
    body: tr('That backup has your place in Friends: your friends, and what you share with them.'),
    ok: tr('Stay'),
    cancel: tr('Not now'),
  })
  if (!yes) return
  try {
    await resumeFriends(saved.secret)
    toast(tr('You are back in Friends'))
  } catch (e) {
    toast(friendsErrorText(e), 'error')
  }
}
