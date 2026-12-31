import { Check, Ellipsis, Eye, UserMinus, Users } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { type FriendWorkout, type TaggedMe, workoutKey } from '../lib/friend-data'
import { copyWorkout, friends, friendsErrorText, friendsOn, type Mate, matesOf, MAX_PARTNERS, mineOf, passOn, taggedIn, tagPartners, untagMe } from '../lib/friends'
import { exName } from '../lib/exercises'
import { listAnd, tr } from '../lib/i18n'
import { go } from '../lib/router'
import { editSession, sessions, settings } from '../lib/state'
import type { Partner, Session } from '../lib/types'
import { capitalize, plural, relativeDay, workoutName } from '../lib/util'
import { Face, PersonFace } from './face'
import { confirm, openMenu, Sheet, toast } from './ui'

/*
 * Training with friends: saying who was there on a workout of yours, seeing it on theirs, and the notice for whoever
 * was tagged, who can copy the workout to change it to what they did.
 */

function MateFace({ m, size }: { m: Mate; size: number }) {
  if (m.p) return <PersonFace who={m.p} size={size} />
  return (
    <span class="fr-head" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
      {m.me ? (
        <Face>
          <span class="fr-initial" />
        </Face>
      ) : (
        <span class="fr-initial">{([...m.name][0] ?? '').toUpperCase()}</span>
      )}
    </span>
  )
}

/** “with Leo and Ana”. */
export function withWho(all: Mate[]): string {
  const names = listAnd(all.filter((m) => !m.me).map((m) => m.name))
  if (!all.some((m) => m.me)) return tr('with {names}', { names })
  return names ? tr('with you and {names}', { names }) : tr('with you')
}

/** Their heads. */
export function WithHeads({ all }: { all: Mate[] }) {
  if (!all.length) return null
  return (
    <span class="with-heads" role="img" aria-label={withWho(all)}>
      {all.slice(0, 4).map((m) => (
        <MateFace key={m.id} m={m} size={24} />
      ))}
    </span>
  )
}

/** …and who they are. */
export function WithLine({ all }: { all: Mate[] }) {
  if (!all.length) return null
  return (
    <span class="with-line">
      <span aria-hidden="true">
        <WithHeads all={all} />
      </span>
      <span>{withWho(all)}</span>
    </span>
  )
}

/** Asks who trained with you. */
export function WhoSheet({ s, open, onClose }: { s: Session; open: boolean; onClose: () => void }) {
  const all = matesOf(s)
  const mine = friendsOn.value ? friends.value.friends : []
  // the ones that are no longer friends can still be taken off
  const list: Mate[] = [...mine.map((p) => ({ id: p.id, name: p.name, p })), ...all.filter((m) => !m.p)]
  const toggle = (m: Mate) => {
    const was = s.with ?? []
    const next: Partner[] = was.some((p) => p.id === m.id) ? was.filter((p) => p.id !== m.id) : [...was, { id: m.id, name: m.name }]
    editSession(s.id, (d) => tagPartners(d, next), !!s.end)
  }
  return (
    <Sheet open={open} onClose={onClose} title={tr('Who trained with you?')}>
      <p class="muted small-text">
        {friends.value.me?.sharing
          ? tr('Once the workout is finished they get a notice, and they can copy it to their own history.')
          : tr("You aren't sharing your workouts, so they won't be told. You can turn it on in Friends.")}
      </p>
      <ul class="tag-list">
        {list.map((m) => {
          const on = all.some((x) => x.id === m.id)
          return (
            <li key={m.id}>
              <button class={`tag-option ${on ? 'on' : ''}`} aria-pressed={on} disabled={!on && all.length >= MAX_PARTNERS} onClick={() => toggle(m)}>
                <MateFace m={m} size={36} />
                <span class="grow">
                  {m.name}
                  {!m.p && <span class="muted block small-text">{tr('Not in your friends')}</span>}
                </span>
                <span class="tag-check" aria-hidden="true">
                  {on && <Check size={16} strokeWidth={3} />}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <button class="btn btn-ghost wide" onClick={onClose}>
        {tr('Done')}
      </button>
    </Sheet>
  )
}

/** The way to tag them, on a workout with nobody. It only shows to who has friends. */
export function WhoChip({ onClick }: { onClick: () => void }) {
  if (!friendsOn.value || !friends.value.friends.length) return null
  return (
    <div class="tag-row">
      <button class="chip chip-add" onClick={onClick}>
        <Users size={14} /> <span class="chip-text">{tr('Tag friends who trained with you')}</span>
      </button>
    </div>
  )
}

/** Who trained with you, on a workout of yours that you're logging or changing. */
export function WithRow({ s }: { s: Session }) {
  const [open, setOpen] = useState(false)
  const all = matesOf(s)
  return (
    <>
      {all.length ? (
        <div class="tag-row">
          <button class="tag-row-btn" onClick={() => setOpen(true)} aria-label={tr('Trained with {names}. Edit', { names: listAnd(all.map((m) => m.name)) })}>
            <WithLine all={all} />
            <span class="tag-edit">{tr('Edit')}</span>
          </button>
        </div>
      ) : (
        <WhoChip onClick={() => setOpen(true)} />
      )}
      <WhoSheet s={s} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

/** Copies it and opens the copy, to go over it. One that is already there goes on. */
export async function startCopy(f: FriendWorkout): Promise<void> {
  const { copy } = mineOf(f)
  if (copy) return go('session', copy.id)
  const { session, left } = await copyWorkout(f)
  go('session', session.id)
  if (left.length) toast(tr('Without {list}: that needs a newer version of the app.', { list: left.map((x) => exName(x, settings.peek().lang)).join(', ') }))
}

/** A friend says you trained together: copy their workout, or say on yours that they were there. */
export function TaggedCard({ t }: { t: TaggedMe }) {
  const p = friends.value.friends.find((x) => x.id === t.person)
  if (!p) return null
  const { copy, same } = mineOf(t)
  const open = () => go('friend-workout', workoutKey(t))
  const away = async () => {
    const body = tr("You're taken off {name}'s workout, for everybody.", { name: p.name })
    if (!(await confirm(tr("You weren't there?"), { body, ok: tr('Take me off'), danger: true }))) return
    try {
      await untagMe(t)
    } catch (e) {
      toast(friendsErrorText(e), 'error')
    }
  }
  const menu = () =>
    openMenu(
      [
        { label: tr('See the workout'), icon: <Eye size={18} />, run: open },
        ...(same && !copy ? [{ label: tr('Copy it anyway'), hint: tr('As another workout of yours'), icon: <Users size={18} />, run: () => void startCopy(t) }] : []),
        { label: tr("I wasn't there"), hint: tr("Takes you off {name}'s workout", { name: p.name }), danger: true, icon: <UserMinus size={18} />, run: away },
      ],
      workoutName(t.w.name),
    )
  return (
    <section class="card fr-ask fr-tagged">
      <button class="fr-tagged-who grow" onClick={open}>
        <PersonFace who={p} size={48} />
        <span class="grow">
          <strong>{tr('{name} tagged you in a workout', { name: p.name })}</strong>
          <span class="muted block small-text">
            {workoutName(t.w.name)} · {capitalize(relativeDay(t.w.start))} · {plural(t.w.sets, 'set')}
          </span>
        </span>
      </button>
      <button class="icon-btn small" aria-label={tr('Options for {name}', { name: p.name })} onClick={menu}>
        <Ellipsis size={20} />
      </button>
      {same && !copy && <p class="muted small-text fr-same">{tr('You already have one at that time: {workout}.', { workout: workoutName(same.name) })}</p>}
      <div class="row-gap fr-answer">
        {copy ? (
          <button class="btn btn-primary btn-sm" onClick={() => go('session', copy.id)}>
            {tr('Go on with your copy')}
          </button>
        ) : (
          <>
            {same ? (
              <button
                class="btn btn-primary btn-sm"
                onClick={() => {
                  editSession(same.id, (d) => tagPartners(d, [...(d.with ?? []), { id: p.id, name: p.name }]), true)
                  void passOn(workoutKey(t))
                }}
              >
                {tr('Tag {name} in it', { name: p.name })}
              </button>
            ) : (
              <button class="btn btn-primary btn-sm" onClick={() => void startCopy(t)}>
                {tr('Copy it to mine')}
              </button>
            )}
            <button class="btn btn-ghost btn-sm" onClick={() => void passOn(workoutKey(t))}>
              {tr('Not now')}
            </button>
          </>
        )}
      </div>
    </section>
  )
}

/** The workouts I was at, still to answer, and any copy left halfway whose notice is gone. `few`: only the newest one. */
export function TaggedCards({ few }: { few?: boolean }) {
  const tagged = taggedIn.value
  const halfway = sessions.value.filter((s) => s.copy && !s.end && !tagged.some((t) => workoutKey(t) === s.from))
  return (
    <>
      {halfway.map((s) => (
        <button key={s.id} class="card active-card" onClick={() => go('session', s.id)}>
          <span class="grow">
            <strong>{workoutName(s.name)}</strong>
            <span class="muted block small-text">{tr("A friend's workout, copied and not saved yet")}</span>
          </span>
          <span class="btn btn-primary btn-sm">{tr('Go on')}</span>
        </button>
      ))}
      {tagged.slice(0, few ? 1 : undefined).map((t) => (
        <TaggedCard key={workoutKey(t)} t={t} />
      ))}
    </>
  )
}
