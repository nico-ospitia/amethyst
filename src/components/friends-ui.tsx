import { ChevronRight, Clock, Copy, LoaderCircle, Share, SmilePlus, Trophy, UserPlus, Users } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { bring, signedIn } from '../lib/account'
import { lookKey, lookOf } from '../lib/avatar'
import { copyText } from '../lib/clipboard'
import { exById, exName } from '../lib/exercises'
import { asSession, type FriendWorkout, type Person, type Reaction, REACTION_KINDS, type ReactionKind, REACTIONS, workoutKey } from '../lib/friend-data'
import { askFriend, at, friendNews, friends, friendsErrorText, friendsOn, isFriendName, matesAt, react, reactionsTo, readFriend, resumeFriends } from '../lib/friends'
import { tr } from '../lib/i18n'
import { move, quake } from '../lib/motion'
import { go } from '../lib/router'
import { account, settings } from '../lib/state'
import { drawAhead } from '../lib/stickers'
import { compact, kgTo, weightUnit } from '../lib/units'
import { capitalize, fmtDate, fmtLength, plural, relativeDay, workoutName } from '../lib/util'
import { PersonFace } from './face'
import { Field, PLAIN } from './fields'
import { Sheet } from './sheet'
import { Sticker } from './sticker'
import { Tick } from './tick'
import { WithLine } from './together'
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

/** A username to read aloud, to copy and to send. */
export function Handle({ who, children }: { who: string; children?: ComponentChildren }) {
  const [copied, setCopied] = useState(false)
  return (
    <>
      <p class="handle">{at(who)}</p>
      <div class="row-gap">
        <button
          class="btn btn-ghost grow"
          onClick={async () => {
            const ok = await copyText(at(who))
            setCopied(ok)
            toast(ok ? tr('Copied') : tr("Couldn't copy — write it down instead"), ok ? 'info' : 'error')
          }}
        >
          <Copy size={18} /> {copied ? tr('Copied') : tr('Copy')}
        </button>
        {children}
      </div>
    </>
  )
}

/** An invitation opened on an iPhone goes to Safari, which knows nothing of the app on the home screen. */
export function OpenInApp({ who }: { who: string }) {
  return (
    <section class="card">
      <h2>{tr('Is Amethyst on your home screen?')}</h2>
      <p class="muted small-text">{tr('Links open here, in Safari, apart from the app. Open the app, go to Friends and add:')}</p>
      <Handle who={who} />
    </section>
  )
}

/** Your username to hand out, and the field for somebody else's. `who`: whose invitation it came with. */
export function AddFriend({ who = '', onDone }: { who?: string; onDone?: () => void }) {
  const [input, setInput] = useState(who && at(who))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const mine = account.value.username
  const invite = async () => {
    const link = `${new URL('.', location.href.split('#')[0]).href}#/friends/${mine}`
    await navigator.share({ text: `${tr("Add me on Amethyst, I'm {who}", { who: at(mine!) })}: ${link}` }).catch(() => {})
  }
  const send = async () => {
    const theirs = readFriend(input)
    if (!isFriendName(theirs)) return setErr(tr("That isn't a username. It has letters, numbers, dots, hyphens and underscores."))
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
      {mine && (
        <>
          <p class="field-label">{tr('Your username')}</p>
          <Handle who={mine}>
            {'share' in navigator && (
              <button class="btn btn-ghost grow" onClick={invite}>
                <Share size={18} /> {tr('Invite')}
              </button>
            )}
          </Handle>
        </>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <Field label={tr("Your friend's username")} error={err}>
          {(a) => <input {...a} {...PLAIN} value={input} autocomplete="off" onInput={(e) => (setInput(e.currentTarget.value), setErr(''))} />}
        </Field>
        <button class="btn btn-primary wide" type="submit" disabled={busy || !input.trim()}>
          {busy ? <LoaderCircle size={18} class="spin" /> : <UserPlus size={18} />} {tr('Send request')}
        </button>
      </form>
    </div>
  )
}

const POP: Keyframe[] = [{ transform: 'none' }, { transform: 'scale(1.5) rotate(-10deg)', offset: 0.4 }, { transform: 'none' }]

/** What can be said about a friend's workout, acted out by your avatar. The one you left is lit, and tapping it takes it back. */
function Reactions({ f, open, onClose }: { f: FriendWorkout; open: boolean; onClose: () => void }) {
  const mine = friends.value.mine[workoutKey(f)]
  const look = lookOf(settings.value)
  const pick = (kind: ReactionKind) => {
    react(f, kind).catch((e) => toast(friendsErrorText(e), 'error'))
    if (kind === 'scream' && mine !== kind) quake()
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title={tr('React')}>
      <div class="reacts" role="group" aria-label={tr('React to this workout')}>
        {REACTION_KINDS.map((k) => (
          <button key={k} class={mine === k ? 'on' : ''} aria-pressed={mine === k} onClick={() => pick(k)}>
            <Sticker look={look} kind={k} />
            <span>{tr(REACTIONS[k])}</span>
            <Tick leaves />
          </button>
        ))}
      </div>
    </Sheet>
  )
}

/** Your reaction to a friend's workout, or the way to leave one. `corner`: small, over its card in a list. */
export function MyReaction({ f, corner }: { f: FriendWorkout; corner?: boolean }) {
  const mine = friends.value.mine[workoutKey(f)]
  const look = lookOf(settings.value)
  const [open, setOpen] = useState(false)
  const face = useRef<HTMLSpanElement>(null)
  const was = useRef(mine)
  useLayoutEffect(() => {
    if (was.current !== mine) move(face.current, POP, 340)
    was.current = mine
  }, [mine])
  // they're ready by the time somebody wants one
  useEffect(() => {
    const t = setTimeout(() => void drawAhead(look), 1500)
    return () => clearTimeout(t)
  }, [lookKey(look)])
  return (
    <div class={corner ? 'fr-react' : 'card'}>
      <button class={`${corner ? 'fr-mine' : 'avatar-row fr-answer'} ${mine ? 'on' : ''}`} aria-label={mine ? tr('Your reaction: {name}', { name: tr(REACTIONS[mine]) }) : tr('React')} onClick={() => setOpen(true)}>
        <span class="fr-mine-face" ref={face} aria-hidden="true">
          {mine ? <Sticker look={look} kind={mine} /> : <SmilePlus size={corner ? 20 : 24} />}
        </span>
        {!corner && (
          <>
            <span class="grow">
              <span class="avatar-row-title">{mine ? tr(REACTIONS[mine]) : tr('React to this workout')}</span>
              {mine && <span class="muted small-text">{tr('Your reaction')}</span>}
            </span>
            <ChevronRight size={18} class="chev" aria-hidden="true" />
          </>
        )}
      </button>
      <Reactions f={f} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}

/** On a workout of mine: who reacted to it, each acting it out. */
export function WhoReacted({ id }: { id: string }) {
  const list = reactionsTo.value.get(id)
  const loud = !!list?.some((r) => r.kind === 'scream')
  useEffect(() => {
    if (!loud) return
    const t = setTimeout(quake, 700)
    return () => clearTimeout(t)
  }, [loud])
  if (!list) return null
  return (
    <section class="card">
      <h2>{tr('Reactions')}</h2>
      <ul class="reacted">
        {list.map((r) => (
          <li key={r.who}>
            <Sticker look={r.p.look} kind={r.kind} />
            <strong>{r.p.name}</strong>
            <span class="muted">{tr(REACTIONS[r.kind])}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Somebody's reaction in one line: the avatar acting it out, and their name. */
export const Said = ({ r }: { r: Reaction & { p: Person } }) => (
  <span class="said">
    <span role="img" aria-label={tr(REACTIONS[r.kind])}>
      <Sticker look={r.p.look} kind={r.kind} />
    </span>
    {r.p.name}
  </span>
)

/** A friend's workout in a list, like the ones in History. `who`: said on top, where there are several people. */
export function FriendWorkoutCard({ f, who, isNew }: { f: FriendWorkout; who?: Person; isNew?: boolean }) {
  const { units: u, lang } = settings.value
  const { s, exercises } = asSession(f.w, f.id, exById.value)
  const recs = f.w.entries.reduce((n, e) => n + e.sets.filter((x) => x.rec).length, 0)
  return (
    <div class="fr-item">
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
        <WithLine all={matesAt(f)} />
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
      <MyReaction f={f} corner />
    </div>
  )
}

/** After restoring a file from before accounts, made while Friends was on: go on as that person, if this account isn't anybody there yet. */
export async function offerFriends(saved: { secret: string; name: string } | undefined): Promise<void> {
  if (!saved || friendsOn.peek() || !signedIn.peek()) return
  const yes = await confirm(tr('Stay in Friends as {name}?', { name: saved.name }), {
    body: tr('That backup has your place in Friends: your friends, and what you share with them.'),
    ok: tr('Stay'),
    cancel: tr('Not now'),
  })
  if (!yes) return
  try {
    await bring({ friends: saved.secret })
    await resumeFriends()
    toast(tr('You are back in Friends'))
  } catch (e) {
    toast(friendsErrorText(e), 'error')
  }
}
