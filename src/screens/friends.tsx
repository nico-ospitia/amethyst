import { CloudOff, Dumbbell, Ellipsis, Eye, EyeOff, LoaderCircle, LogIn, LogOut, Pencil, UserCheck, UserPlus, UserRound, Users } from 'lucide-preact'
import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { Face, PersonFace } from '../components/face'
import { nameRule, NameField } from '../components/fields'
import { AddFriend, FriendWorkoutCard, OpenInApp, Said } from '../components/friends-ui'
import { Glint } from '../components/glint'
import { TaggedCards } from '../components/together'
import { confirm, InfoHeading, openMenu, Sheet, toast, Toggle, TopBar } from '../components/ui'
import { signedIn } from '../lib/account'
import { isInstalled, onIPhone } from '../lib/device'
import { gate } from '../lib/enter'
import { isName, type Person, thisWeek, tidyName, workoutKey } from '../lib/friend-data'
import {
  acceptFriend,
  at,
  friends,
  type FriendsData,
  friendsErrorText,
  friendsOn,
  friendsStatus,
  isNewReaction,
  joinFriends,
  leaveFriends,
  markSeen,
  newIn,
  reactionsTo,
  readFriend,
  refreshFriends,
  removeFriend,
  renameMe,
  resumeFriends,
  setSharing,
} from '../lib/friends'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { account, history, settings } from '../lib/state'
import { fmtDate, fmtTime, relativeDay, startOfWeek, WEEK_START, workoutName } from '../lib/util'

/** Something that asks the server: true if it worked, and says what went wrong if not. */
async function attempt(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run()
    return true
  } catch (e) {
    toast(friendsErrorText(e), 'error')
    return false
  }
}

/** Their name for me. It's said that it's too short only when it's sent. */
function MyName({ start, label, icon, onSend }: { start: string; label: string; icon?: JSX.Element; onSend: (name: string) => Promise<unknown> }) {
  const [name, setName] = useState(start)
  const [busy, setBusy] = useState(false)
  const [short, setShort] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        if (!isName(tidyName(name))) return setShort(true)
        setBusy(true)
        await attempt(() => onSend(tidyName(name)))
        setBusy(false)
      }}
    >
      <NameField
        label={tr('Your name for your friends')}
        value={name}
        onChange={(v) => (setName(v), setShort(false))}
        error={short ? nameRule() : undefined}
      />
      <button class="btn btn-primary wide" type="submit" disabled={busy || !name.trim()}>
        {busy ? <LoaderCircle size={18} class="spin" /> : icon} {label}
      </button>
    </form>
  )
}

/** Friends goes with the account. */
function LogInFirst() {
  return (
    <section class="card">
      <h2>{tr('See how your friends train')}</h2>
      <p class="muted small-text">{account.value.username ? tr('Log in to your account to see them.') : tr('Your friends find you by the username of your account.')}</p>
      <button class="btn btn-primary wide" onClick={() => (gate.value = true)}>
        <LogIn size={18} /> {account.value.username ? tr('Log in') : tr('Create my account')}
      </button>
    </section>
  )
}

/** Before turning it on: what it is, what they'll see and what they won't. */
function Join({ invite }: { invite: string }) {
  return (
    <section class="card fr-join">
      <InfoHeading title={tr('See how your friends train')}>{tr('Friends goes with your account: it will be there on any phone you log in to. Your friends find you as @{username}.', { username: account.value.username ?? '' })}</InfoHeading>
      <ul class="fr-terms">
        <li>
          <Eye size={20} aria-hidden="true" />
          {tr('Your friends see your avatar, your finished workouts and who was there, your records and your streak.')}
        </li>
        <li>
          <EyeOff size={20} aria-hidden="true" />
          {tr('They never see your weight, your measurements, your notes or your tags.')}
        </li>
        <li>
          <UserCheck size={20} aria-hidden="true" />
          {tr('Only the people you accept. You can stop at any time, and what you shared is deleted.')}
        </li>
      </ul>
      {invite && <p class="muted small-text">{tr('Then you can send your request to {who}.', { who: at(invite) })}</p>}
      <MyName start={tidyName(settings.value.name ?? '').split(' ')[0]} label={tr('Turn on and share')} icon={<Users size={18} />} onSend={joinFriends} />
    </section>
  )
}

/** Everybody's week on the violet card: a head each, with the workouts so far. Those who haven't answered yet are faded. */
function WeekOfAll() {
  const f = friends.value
  const from = startOfWeek(Date.now(), WEEK_START)
  const mine = history.value.filter((s) => s.start >= from).length
  const all = f.friends.map((p) => ({ p, n: thisWeek(p.board).workouts })).sort((a, b) => b.n - a.n)
  const count = (n: number) => (
    <span class="fr-n tnum" aria-hidden="true">
      <Dumbbell size={13} /> {n}
    </span>
  )
  const said = (name: string, n: number) => (n === 1 ? tr('{name}: 1 workout this week', { name }) : tr('{name}: {n} workouts this week', { name, n }))
  const waiting = (p: Person) =>
    openMenu(
      [
        {
          label: tr('Take back the request'),
          danger: true,
          icon: <EyeOff size={18} />,
          run: () => void attempt(() => removeFriend(p.id)),
        },
      ],
      tr('Waiting for {name}', { name: p.name }),
    )
  return (
    <section class="week-card fr-week" aria-labelledby="fr-week-label">
      <Glint />
      <div class="row-between">
        <h2 id="fr-week-label" class="week-label">
          {tr('This week')}
        </h2>
        {friendsStatus.value === 'busy' && <LoaderCircle size={16} class="spin" aria-hidden="true" />}
      </div>
      <ul class="fr-row">
        <li>
          <span class="fr-pal" role="img" aria-label={said(tr('You'), mine)}>
            <span class="fr-head" style={{ width: '58px', height: '58px' }}>
              <Face>
                <span class="fr-initial">
                  <UserRound size={24} />
                </span>
              </Face>
            </span>
            <b>{tr('You')}</b>
            {count(mine)}
          </span>
        </li>
        {all.map(({ p, n }) => (
          <li key={p.id}>
            <button class="fr-pal" aria-label={p.sharing ? said(p.name, n) : tr("{name} isn't sharing right now", { name: p.name })} onClick={() => go('friend', String(p.id))}>
              <PersonFace who={p} size={58} />
              <b>{p.name}</b>
              {p.sharing ? count(n) : <EyeOff class="fr-n" size={14} aria-hidden="true" />}
            </button>
          </li>
        ))}
        {f.iAsked.map((p) => (
          <li key={p.id}>
            <button class="fr-pal waiting" aria-label={tr('Waiting for {name}', { name: p.name })} onClick={() => waiting(p)}>
              <PersonFace who={p} size={58} />
              <b>{p.name}</b>
              <span class="fr-n">{tr('Waiting')}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Somebody who wants to be your friend. */
function Request({ p }: { p: Person }) {
  const [busy, setBusy] = useState(false)
  const answer = async (yes: boolean) => {
    setBusy(true)
    const ok = await attempt(() => (yes ? acceptFriend(p.id) : removeFriend(p.id)))
    if (ok && yes) toast(tr('{name} is now in your friends', { name: p.name }))
    setBusy(false)
  }
  return (
    <section class="card fr-ask">
      <PersonFace who={p} size={48} />
      <div class="grow">
        <strong>{p.name}</strong>
        {p.username && <span class="muted block small-text">@{p.username}</span>}
        <span class="muted block small-text">{tr('Wants to be your friend')}</span>
      </div>
      <div class="row-gap fr-answer">
        <button class="btn btn-primary btn-sm" disabled={busy} onClick={() => answer(true)}>
          {tr('Accept')}
        </button>
        <button class="btn btn-ghost btn-sm" disabled={busy} onClick={() => answer(false)}>
          {tr('Decline')}
        </button>
      </div>
    </section>
  )
}

/** The latest of my workouts that got a reaction lately, and from whom. `seen`: until when they had been seen before coming here. */
function MyReactions({ seen }: { seen?: number }) {
  const list = [...reactionsTo.value].filter(([, all]) => isNewReaction(all[0])).slice(0, 3)
  if (!list.length) return null
  return (
    <section class="card">
      <h2>{tr('Reactions to your workouts')}</h2>
      {list.map(([id, all]) => {
        const s = history.value.find((x) => x.id === id)!
        return (
          <button key={id} class="hist-row" onClick={() => go('summary', id)}>
            <span class="row-between">
              <strong>{workoutName(s.name)}</strong>
              <span class="muted small-text">
                {fmtDate(s.start)}
                {isNewReaction(all[0], seen) && <i class="fr-dot" role="img" aria-label={tr('New')} />}
              </span>
            </span>
            <span class="fr-said">
              {all.slice(0, 4).map((r) => (
                <Said key={r.who} r={r} />
              ))}
              {all.length > 4 && <span class="muted">{tr('+{n} more', { n: all.length - 4 })}</span>}
            </span>
          </button>
        )
      })}
    </section>
  )
}

function Sharing() {
  const { sharing } = friends.value.me!
  // where the switch is going, until the server knows
  const [next, setNext] = useState<boolean | null>(null)
  return (
    <section class="card">
      <InfoHeading title={tr('What you share')}>
        {tr('Your friends see your avatar, your finished workouts and who was there, your records and your streak.')}{' '}
        {tr('They never see your weight, your measurements, your notes or your tags.')} {tr('Whoever tags you in a workout shows your name and your avatar there to their friends.')}{' '}
        {tr('Turning it off deletes what you shared.')}
      </InfoHeading>
      <Toggle
        label={tr('Share my workouts')}
        checked={next ?? sharing}
        onChange={async (v) => {
          setNext(v)
          await attempt(() => setSharing(v))
          setNext(null)
        }}
      />
    </section>
  )
}

/** How many of the newest workouts show at first. */
const FEW = 8

/** Nobody yet: the form to add somebody is on the page, not in a sheet. */
const isAlone = (f: FriendsData) => !f.friends.length && !f.iAsked.length

export function FriendsScreen({ invite }: { invite?: string }) {
  const f = friends.value
  const on = friendsOn.value
  // who an invitation is from: waits in the form
  const [from, setFrom] = useState('')
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [all, setAll] = useState(false)
  // what had been seen before coming here: the rest is marked while the screen is open
  const [known, setKnown] = useState(() => new Set(friends.peek().known))
  const news = newIn(f, known)
  const [seen] = useState(() => friends.peek().reactionsSeen)

  useEffect(() => {
    if (!invite) return
    window.history.replaceState(window.history.state, '', '#/friends')
    setFrom(readFriend(invite))
    if (friendsOn.peek() && !isAlone(friends.peek())) setAdding(true)
  }, [invite])
  useEffect(() => {
    if (on) return void refreshFriends()
    setKnown(new Set())
    // it may be on in the account, from another phone
    if (signedIn.peek()) resumeFriends().catch(() => {})
  }, [on])
  useEffect(() => {
    if (!on) return
    for (const p of f.friends.filter((x) => f.accepted.includes(x.id)).slice(0, 3)) toast(tr('{name} is now in your friends', { name: p.name }))
    markSeen()
  }, [on, f.feed, f.accepted, f.toMe])

  if (!on)
    return (
      <div>
        <TopBar large back title={tr('Friends')} />
        <div class="page">
          {from && onIPhone() && !isInstalled() && <OpenInApp who={from} />}
          {signedIn.value ? <Join invite={from} /> : <LogInFirst />}
        </div>
      </div>
    )

  const menu = () =>
    openMenu([
      { label: tr('Change my name'), icon: <Pencil size={18} />, run: () => setRenaming(true) },
      {
        label: tr('Turn off Friends'),
        danger: true,
        icon: <LogOut size={18} />,
        run: async () => {
          const body = tr('What you shared and your list of friends are deleted for good. Your workouts stay on this phone.')
          if (!(await confirm(tr('Turn off Friends?'), { body, ok: tr('Turn off'), danger: true }))) return
          if (await attempt(leaveFriends)) toast(tr('Friends is off'))
        },
      },
    ])
  const alone = isAlone(f)
  return (
    <div>
      <TopBar
        large
        back
        title={tr('Friends')}
        right={
          <>
            {!alone && (
              <button class="icon-btn" aria-label={tr('Add a friend')} onClick={() => (setFrom(''), setAdding(true))}>
                <UserPlus size={20} />
              </button>
            )}
            <button class="icon-btn" aria-label={tr('Friends options')} onClick={menu}>
              <Ellipsis size={22} />
            </button>
          </>
        }
      />
      <div class="page">
        {!signedIn.value && !f.secret && <LogInFirst />}
        {signedIn.value && friendsStatus.value === 'offline' && (
          <p class="cloud-line warn fr-offline">
            <CloudOff size={16} aria-hidden="true" />
            {f.checked ? tr('No connection. This is from {when}.', { when: `${relativeDay(f.checked)}, ${fmtTime(f.checked)}` }) : tr("Can't reach the server right now. Try again in a while.")}
          </p>
        )}
        {f.askedMe.map((p) => (
          <Request key={p.id} p={p} />
        ))}
        <TaggedCards />
        {!f.me!.sharing && <Sharing />}
        {alone ? (
          <section class="card">
            <h2>{tr('Add your first friend')}</h2>
            <p class="muted small-text">{tr('Send them your username, or enter theirs. You see each other once one accepts the other.')}</p>
            <AddFriend key={from} who={from} />
          </section>
        ) : (
          <>
            <WeekOfAll />
            <MyReactions seen={seen} />
            <h2 class="fr-latest">{tr('Latest workouts')}</h2>
            {f.feed.length ? (
              f.feed.slice(0, all ? undefined : FEW).map((w) => <FriendWorkoutCard key={workoutKey(w)} f={w} who={f.friends.find((p) => p.id === w.person)} isNew={news.has(workoutKey(w))} />)
            ) : (
              <p class="muted">{tr('Nothing yet: their next workout shows up here.')}</p>
            )}
            {!all && f.feed.length > FEW && (
              <button class="btn btn-ghost" onClick={() => setAll(true)}>
                {tr('Show more')}
              </button>
            )}
          </>
        )}
        {f.me!.sharing && <Sharing />}
      </div>
      <Sheet open={adding} onClose={() => setAdding(false)} title={tr('Add a friend')}>
        <AddFriend key={from} who={from} onDone={() => setAdding(false)} />
      </Sheet>
      <Sheet open={renaming} onClose={() => setRenaming(false)} title={tr('Change my name')}>
        <MyName start={f.me!.name} label={tr('Save')} onSend={(name) => renameMe(name).then(() => setRenaming(false))} />
      </Sheet>
    </div>
  )
}
