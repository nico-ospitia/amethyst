import { computed, effect, signal } from '@preact/signals'
import { cleanUsername, isUsername } from '../../supabase/functions/amethyst-account/rules'
import { accountClosed } from './account'
import { lookKey, lookOf } from './avatar'
import * as db from './db'
import { exById, library } from './exercises'
import {
  type Friend,
  type FriendWorkout,
  makeBoard,
  type Person,
  type Reaction,
  type ReactionKind,
  reactionOf,
  readFeed,
  readPhotos,
  readReactions,
  readState,
  readTags,
  shareWorkout,
  SHARED_WORKOUTS,
  sharedLook,
  type TaggedMe,
  theirWorkout,
  type Together,
  workoutKey,
} from './friend-data'
import { msg, tr } from './i18n'
import { photoData } from './photo'
import { account, dataVersion, editSession, history, saveCustomExercise, sessions, settings, upsertSession } from './state'
import { recordSets } from './stats'
import { rpc, RpcError } from './supabase'
import type { Exercise, Partner, Session } from './types'

/*
 * Friends: seeing each other's finished workouts and records (the server's side is in supabase/friends.sql, and what
 * accounts changed of it in accounts.sql).
 *
 * It's for whoever turns it on in their account, and friends find each other by their usernames. While sharing is on,
 * what changed since last time is sent after every change to the data; what doesn't get through goes with the next one.
 * The last thing seen of the others is kept, to look at it offline.
 *
 * A friend's workout takes a reaction, and only whose workout it is gets to know who left which. The photo of whoever
 * has one goes apart from the rest: each phone asks only for those that changed.
 *
 * On a workout of mine I can say which friends were there. They're told, and can copy it to change it to what they did.
 */

export interface FriendsData {
  /** from before accounts: what this phone was here with, until the account has its place (enter.ts) */
  secret?: string
  me?: { name: string; sharing: boolean }
  friends: Friend[]
  askedMe: Person[]
  iAsked: Person[]
  /** the newest workouts of all of them */
  feed: FriendWorkout[]
  /** the ones the Friends screen has shown */
  known: string[]
  /** people who said yes since the last visit to that screen */
  accepted: number[]
  /** reactions to my workouts, newest first */
  toMe: Reaction[]
  /** mine to theirs, by workoutKey */
  mine: Record<string, ReactionKind>
  /** when the newest reaction that screen has shown was left */
  reactionsSeen?: number
  /** who trained with whom */
  together: Together
  /** the workouts I was at that I don't want to copy, by workoutKey */
  passed: string[]
  /** what was sent, to send only what changes: a hash of each workout, of the board and of who was there. Unset = all again */
  sent?: { workouts: Record<string, number>; board: number; tags?: number }
  /** the avatar they have of me */
  look?: string
  /** …and the photo: a hash of it, 0 = none, -1 = no idea */
  photo?: number
  /** the last time the server answered */
  checked?: number
}
/** How many friends can be at one workout. */
export const MAX_PARTNERS = 10

const NOBODY: FriendsData = { friends: [], askedMe: [], iAsked: [], feed: [], known: [], accepted: [], toMe: [], mine: {}, together: { me: 0, toMe: [], theirs: {}, people: [] }, passed: [] }

export const friends = signal<FriendsData>(NOBODY)
/** The photos of the others, by person. Kept on the phone, to see them offline. */
export const photos = signal<Record<number, { v: string; url: string }>>({})
export const friendsOn = computed(() => !!friends.value.me)
/** asking the server now · it couldn't be reached last time */
export const friendsStatus = signal<'idle' | 'busy' | 'offline'>('idle')

/** Older than this, nothing is news. */
const recent = () => Date.now() - 14 * 86_400_000

/** The workouts in the feed that are news to who has seen the `known` ones: recent, and done since you're friends. */
export function newIn(f: FriendsData, known: ReadonlySet<string>): Set<string> {
  const since = new Map(f.friends.map((p) => [p.id, p.since]))
  const from = recent()
  return new Set(f.feed.filter((w) => !known.has(workoutKey(w)) && w.w.end > Math.max(from, since.get(w.person) ?? 0)).map(workoutKey))
}

/** Reactions to the workouts on this phone, by workout, newest first. */
export const reactionsTo = computed(() => {
  const out = new Map<string, (Reaction & { p: Person })[]>()
  const { toMe, friends: list } = friends.value
  if (!toMe.length) return out
  const people = new Map(list.map((p) => [p.id, p]))
  const here = new Set(history.value.map((s) => s.id))
  for (const r of toMe) {
    const p = people.get(r.who)
    if (p && here.has(r.workout)) out.set(r.workout, [...(out.get(r.workout) ?? []), { ...r, p }])
  }
  return out
})
/** Whether it's news to who has seen the ones until `seen`. */
export const isNewReaction = (r: Reaction, seen = 0) => r.at > Math.max(seen, recent())

// ------------------------------------------------------------------ who was there
/** Somebody who was at a workout: without `p` if they aren't my friend any more, or if it's me. */
export interface Mate {
  id: number
  name: string
  p?: Person
  me?: true
}

/** The friends I said were at a workout of mine, by the name and the avatar they have now. */
export function matesOf(s: Pick<Session, 'with'>): Mate[] {
  const all = new Map(friends.value.friends.map((p) => [p.id, p]))
  return (s.with ?? []).map(({ id, name }) => ({ id, name: all.get(id)?.name ?? name, p: all.get(id) }))
}

/** Who was at a friend's workout. */
export function matesAt(f: Pick<FriendWorkout, 'person' | 'id'>): Mate[] {
  const { friends: list, together } = friends.value
  return (together.theirs[workoutKey(f)] ?? []).flatMap((id): Mate[] => {
    if (id === together.me) return [{ id, name: '', me: true }]
    const p = [...list, ...together.people].find((x) => x.id === id)
    return p ? [{ id, name: p.name, p }] : []
  })
}

const overlaps = (s: Session, f: FriendWorkout) => s.start < f.w.end && (s.end ?? s.start) > f.w.start

/**
 * What I have of a friend's workout that I was at: the copy still to be saved, the workout it became (or one of mine at
 * the same time that already says they were there), or else one of mine at the same time, which may be the same one.
 */
export function mineOf(f: FriendWorkout): { copy?: Session; done?: Session; same?: Session } {
  const key = workoutKey(f)
  const from = sessions.value.find((s) => s.from === key)
  if (from) return from.end ? { done: from } : { copy: from }
  const same = history.value.filter((s) => overlaps(s, f))
  const done = same.find((s) => s.with?.some((p) => p.id === f.person))
  return done ? { done } : { same: same[0] }
}

/** My friends' workouts that I was at and still have to answer to: I haven't saved mine nor said no. */
export const taggedIn = computed((): TaggedMe[] => {
  const { friends: list, together, passed } = friends.value
  return together.toMe.filter((t) => list.some((p) => p.id === t.person) && !passed.includes(workoutKey(t)) && !mineOf(t).done)
})

/** How many things happened since the last visit to the Friends screen: requests, people who said yes, workouts, reactions; and the ones I was at. */
export const friendNews = computed(() => {
  const f = friends.value
  const reactions = [...reactionsTo.value.values()].flat().filter((r) => isNewReaction(r, f.reactionsSeen))
  const asked = new Set(taggedIn.value.map(workoutKey))
  return f.askedMe.length + f.accepted.length + asked.size + [...newIn(f, new Set(f.known))].filter((k) => !asked.has(k)).length + reactions.length
})

// ------------------------------------------------------------------ errors
/** English; shown with tr() */
const SAYS: Record<string, string> = {
  no_such_code: msg('Nobody has that username. Check it with your friend.'),
  own_code: msg("That's your own username. Your friend has to enter it."),
  not_in_friends: msg("They have an account, but Friends isn't on. Ask them to turn it on."),
  too_many: msg('Too many requests waiting. Try again later.'),
  bad_name: msg('Only letters, numbers, spaces, hyphens and apostrophes, and it starts with a letter.'),
  unknown_secret: msg('Log in to your account first.'),
  full: msg("There's no more room right now. Try again tomorrow."),
  no_such_workout: msg('That workout is no longer shared.'),
}

export function friendsErrorText(e: unknown): string {
  if (e instanceof RpcError) {
    if (e.kind === 'offline') return tr("You're offline. Friends needs a connection.")
    if (e.kind === 'unreachable' || e.status >= 500) return tr("Can't reach the server right now. Try again in a while.")
    if (SAYS[e.code]) return tr(SAYS[e.code])
  }
  return tr('Something went wrong. Try again.')
}

// ------------------------------------------------------------------ the server
/** Goes up when this phone starts or stops being somebody here: an answer from before it is no longer for who it is now. */
let turn = 0

function nextTurn() {
  turn++
  refreshing = null
  clearTimeout(timer)
}

/** Asks as who this phone was here before accounts, while that hasn't gone to one, or else as the account. */
async function call<T>(fn: string, args: Record<string, unknown> = {}, secret = friends.peek().secret ?? account.peek().secret): Promise<T> {
  if (!secret) throw new RpcError('refused', 0, 'unknown_secret')
  const now = turn
  try {
    return await rpc<T>(`amethyst_friends_${fn}`, { p_secret: secret, ...args }, 20_000)
  } catch (e) {
    if (e instanceof RpcError && now === turn) {
      const { secret: mine } = account.peek()
      if (e.code === 'unknown_secret' && secret === mine) await accountClosed(secret)
      // turned off from another phone (with an account, what it was before may have just gone to it)
      else if (e.code === 'not_in' || (e.code === 'unknown_secret' && !mine)) await forgetFriends()
      if (e.code === 'not_sharing') await persist({ me: { ...friends.peek().me!, sharing: false }, sent: undefined })
    }
    throw e
  }
}

async function persist(patch: Partial<FriendsData>) {
  friends.value = { ...friends.value, ...patch }
  await db.setKV('friends', friends.value)
}

/** Takes the state the server answered with. */
async function take(raw: unknown, patch: Partial<FriendsData> = {}) {
  const { shared, ...st } = readState(raw)
  const before = friends.peek()
  const ids = new Set(st.friends.map((p) => p.id))
  const waiting = new Set(before.iAsked.map((p) => p.id))
  const faces = new Set([...st.friends, ...st.askedMe].map((p) => p.id))
  if (Object.keys(photos.peek()).some((id) => !faces.has(Number(id)))) await savePhotos(Object.fromEntries(Object.entries(photos.peek()).filter(([id]) => faces.has(Number(id)))))
  await persist({
    ...st,
    // nothing of who is no longer a friend stays on the phone
    feed: before.feed.filter((w) => ids.has(w.person)),
    accepted: [...before.accepted.filter((id) => ids.has(id)), ...st.friends.filter((p) => waiting.has(p.id)).map((p) => p.id)],
    toMe: before.toMe.filter((r) => ids.has(r.who)),
    mine: Object.fromEntries(Object.entries(before.mine).filter(([key]) => ids.has(parseInt(key)))),
    together: {
      ...before.together,
      toMe: before.together.toMe.filter((t) => ids.has(t.person)),
      theirs: Object.fromEntries(Object.entries(before.together.theirs).filter(([key]) => ids.has(parseInt(key)))),
    },
    checked: Date.now(),
    ...patch,
  })
  return shared
}

let refreshing: Promise<void> | null = null
/** Ask for what's new: friends, requests, the newest workouts, who was at them and the reactions. */
export function refreshFriends(): Promise<void> {
  if (!friends.peek().me) return Promise.resolve()
  const now = turn
  return (refreshing ??= (async () => {
    friendsStatus.value = 'busy'
    // a reaction of mine on its way, or left meanwhile: the answer may be from before it, so what's here stays
    const tapped = reacting.size ? -1 : taps
    try {
      // without the reactions or who was there the rest goes on: they come next time
      const [st, feed, reactions, tags] = await Promise.all([call('state'), call('feed'), call('reactions').then(readReactions, () => null), call('tags').then(readTags, () => null)])
      if (now !== turn) return
      const { off, ...together } = tags ?? { off: [] }
      const shared = await take(st, {
        feed: readFeed(feed),
        ...(reactions && { toMe: reactions.toMe }),
        ...(reactions && tapped === taps && { mine: reactions.mine }),
        ...('me' in together && { together }),
      })
      for (const { workout, who } of off) takeOff(workout, who)
      const f = friends.peek()
      // the server has something else than what this phone sent (a restored phone…): from the start
      if (f.me!.sharing && f.sent && shared !== Object.keys(f.sent.workouts).length) await persist({ sent: undefined })
      friendsStatus.value = 'idle'
      schedule(500)
      // these weigh more, so they come after the rest; without them there are the avatars
      await loadPhotos().catch(() => {})
    } catch {
      friendsStatus.value = friends.peek().me ? 'offline' : 'idle'
    }
  })().finally(() => (refreshing = null)))
}

/** Somebody says they weren't at a workout of mine. */
function takeOff(workout: string, who: number) {
  const s = history.peek().find((x) => x.id === workout)
  if (s?.with?.some((p) => p.id === who)) editSession(workout, (d) => tagPartners(d, d.with!.filter((p) => p.id !== who)), true)
}

async function savePhotos(now: typeof photos.value) {
  photos.value = now
  await db.setKV('photos', now)
}

/** Ask for the photos that this phone doesn't have, and forget the ones that were taken away. */
async function loadPhotos() {
  const now = turn
  // they come 30 at a time
  for (let page = 0; page < 10; page++) {
    const here = photos.peek()
    const list = readPhotos(await call('photos', { p_have: Object.fromEntries(Object.entries(here).map(([id, p]) => [id, p.v])) }))
    if (now !== turn) return
    const all: typeof here = {}
    for (const { person, v, url } of list) {
      if (url) all[person] = { v, url }
      else if (here[person]?.v === v) all[person] = here[person]
    }
    const news = list.some((p) => p.url)
    if (news || Object.keys(all).length < Object.keys(here).length) await savePhotos(all)
    if (!news || list.every((p) => all[p.person])) return
  }
}

// ------------------------------------------------------------------ sharing
/** A 53-bit hash of a text: enough to tell whether it changed. */
export function textHash(s: string): number {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return 4294967296 * (2097151 & b) + (a >>> 0)
}

const BATCH = 40
let sending: Promise<void> | null = null
let again = false
let timer: ReturnType<typeof setTimeout> | undefined

function schedule(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void shareNow(), ms)
}

/** Send what changed since last time. What fails goes with the next change, or when the app is opened again. */
export function shareNow(): Promise<void> {
  if (sending) {
    again = true
    return sending
  }
  return (sending = (async () => {
    do {
      again = false
      try {
        await send()
      } catch {
        /* no connection, or sharing was turned off elsewhere: `sent` says what's left */
      }
    } while (again)
  })().finally(() => (sending = null)))
}

const myLook = () => lookKey(lookOf(settings.peek()))

async function send() {
  const f = friends.peek()
  const now = turn
  // the exercises say what's a record
  if (!f.me || !library.peek().length) return
  const look = myLook()
  if (f.look !== look) {
    await call('edit', { p_look: sharedLook(settings.peek()) })
    if (now !== turn) return
    await persist({ look })
  }
  const { photo } = settings.peek()
  const face = photo ? textHash(photo) : 0
  if ((f.photo ?? 0) !== face) {
    try {
      await call('photo', { p_photo: photo ? photoData(photo) : null })
      if (now !== turn) return
      await persist({ photo: face })
    } catch (e) {
      // it isn't taken (there's no room…): the rest goes on without it
      if (!(e instanceof RpcError && e.kind === 'refused') || now !== turn) throw e
    }
  }
  let sent: NonNullable<FriendsData['sent']> = f.sent ?? { workouts: {}, board: 0, tags: -1 }
  if (!friends.peek().me?.sharing) return
  const list = history.peek()
  const records = recordSets(list, exById.peek())
  const all = list.slice(0, SHARED_WORKOUTS).map((s) => {
    const data = shareWorkout(s, records, exById.peek())
    return { id: s.id, start: s.start, data, hash: textHash(JSON.stringify(data)) }
  })
  const board = makeBoard(list, exById.peek())
  const boardHash = textHash(JSON.stringify(board))
  const restart = !f.sent
  const changed = all.filter((w) => sent.workouts[w.id] !== w.hash)
  const here = new Set(all.map((w) => w.id))
  const gone = Object.keys(sent.workouts).filter((id) => !here.has(id))
  const news = restart || changed.length || gone.length || sent.board !== boardHash
  for (let i = 0; news && (i === 0 || i < changed.length); i += BATCH) {
    const part = changed.slice(i, i + BATCH)
    await call('share', {
      p_board: board,
      p_workouts: part.map(({ id, start, data }) => ({ id, start, data })),
      p_gone: i === 0 ? gone : [],
      p_restart: restart && i === 0,
    })
    if (now !== turn || !friends.peek().me?.sharing) return
    const workouts = { ...sent.workouts }
    if (i === 0) for (const id of gone) delete workouts[id]
    for (const w of part) workouts[w.id] = w.hash
    sent = { ...sent, workouts, board: boardHash }
    await persist({ sent })
  }
  // who was there, once the workouts are
  const ids = new Set(friends.peek().friends.map((p) => p.id))
  const tags = Object.fromEntries(
    list.slice(0, SHARED_WORKOUTS).flatMap((s): [string, number[]][] => {
      const who = (s.with ?? []).map((p) => p.id).filter((id) => ids.has(id))
      return who.length ? [[s.id, who.slice(0, MAX_PARTNERS).sort((a, b) => a - b)]] : []
    }),
  )
  const tagsHash = Object.keys(tags).length ? textHash(JSON.stringify(tags)) : 0
  if ((sent.tags ?? 0) === tagsHash) return
  await call('tag', { p_tags: tags })
  // (unset meanwhile: everything goes again, this too)
  const after = friends.peek()
  if (now === turn && after.me?.sharing && after.sent) await persist({ sent: { ...after.sent, tags: tagsHash } })
}

// ------------------------------------------------------------------ actions
/** Turn Friends on, sharing. If the account already had it on from another phone, it stays as it was there. */
export async function joinFriends(name: string): Promise<void> {
  const look = myLook()
  const st = await call('join', { p_name: name, p_look: sharedLook(settings.peek()), p_sharing: true })
  nextTurn()
  friends.value = { ...NOBODY, look }
  await take(st)
  await shareNow()
}

/** Goes on as who the account is in Friends. Fails with not_in if it isn't on there. */
export async function resumeFriends(): Promise<void> {
  const was = friends.peek()
  if (!was.me || was.secret) {
    const st = await call('state', {}, account.peek().secret)
    nextTurn()
    // what this phone had seen is seen; what it had sent may have been as somebody else
    friends.value = { ...NOBODY, known: was.known, passed: was.passed, reactionsSeen: was.reactionsSeen, photo: -1 }
    await take(st)
  }
  await Promise.all([refreshFriends(), shareNow()])
}

export async function setSharing(on: boolean): Promise<void> {
  await take(await call('edit', { p_sharing: on }), { sent: undefined })
  if (on) await shareNow()
}

export const renameMe = async (name: string): Promise<void> => void (await take(await call('edit', { p_name: name })))

/** Ask somebody by their username, or by a code of theirs from before accounts. Friends already if they had asked first. */
export async function askFriend(who: string): Promise<{ person: Person; friends: boolean }> {
  const st = await call<{ person?: number }>('ask', { p_code: who })
  // it was me who said yes: no news
  await persist({ iAsked: friends.peek().iAsked.filter((p) => p.id !== st.person) })
  await take(st)
  const f = friends.peek()
  const friend = f.friends.find((p) => p.id === st.person)
  if (friend) void refreshFriends()
  return { person: friend ?? f.iAsked.find((p) => p.id === st.person)!, friends: !!friend }
}

export async function acceptFriend(id: number): Promise<void> {
  await take(await call('accept', { p_person: id }))
  void refreshFriends()
}

/** Stop being friends, decline a request, or take back mine. */
export async function removeFriend(id: number): Promise<void> {
  await take(await call('remove', { p_person: id }))
}

/** How many times I reacted to something since the app was opened. */
let taps = 0
/** Reactions on their way: the last request of each workout, and what the server has until it answers. */
const reacting = new Map<string, { last: Promise<void>; there?: ReactionKind }>()

/** The reactions kept on the phone as they are now: an earlier version had others. */
const nowadays = ({ mine = {}, toMe = [] }: Partial<FriendsData>): Pick<FriendsData, 'mine' | 'toMe'> => ({
  mine: Object.fromEntries(Object.entries(mine).flatMap(([key, kind]) => (reactionOf(kind) ? [[key, reactionOf(kind)!]] : []))),
  toMe: toMe.flatMap((r) => (reactionOf(r.kind) ? [{ ...r, kind: reactionOf(r.kind)! }] : [])),
})

const putMine = (key: string, kind: ReactionKind | undefined) => {
  const { [key]: _, ...mine } = friends.peek().mine
  return persist({ mine: kind ? { ...mine, [key]: kind } : mine })
}

/** React to a friend's workout; the reaction it already has takes it back. Shown at once, and undone if it doesn't get through. */
export async function react({ person, id }: Pick<FriendWorkout, 'person' | 'id'>, kind: ReactionKind): Promise<void> {
  const { mine } = friends.peek()
  const era = turn
  const key = workoutKey({ person, id })
  const now = mine[key] === kind ? undefined : kind
  const way = reacting.get(key) ?? { last: Promise.resolve(), there: mine[key] }
  reacting.set(key, way)
  taps++
  // one after the other, so the last tap is what stays
  const sent = way.last.then(async () => {
    await call('react', { p_person: person, p_workout: id, p_kind: now ?? null })
    way.there = now
  })
  const settled = (way.last = sent.catch(() => {}))
  await putMine(key, now)
  try {
    await sent
  } finally {
    if (way.last === settled) {
      reacting.delete(key)
      if (era === turn && friends.peek().mine[key] !== way.there) await putMine(key, way.there)
    }
  }
}

export function tagPartners(d: Session, all: Partner[]): void {
  if (all.length) d.with = all.slice(0, MAX_PARTNERS)
  else delete d.with
}

/**
 * Copy a friend's workout that I was at, to change it to what I did. Nobody sees it, nor does it count, until it's
 * saved. Everybody who was there is in it, as far as they're my friends. `left`: what this version of the app doesn't have.
 */
export async function copyWorkout(f: FriendWorkout): Promise<{ session: Session; left: Exercise[] }> {
  const all = new Map(friends.peek().friends.map((p) => [p.id, p]))
  const mates = [f.person, ...(friends.peek().together.theirs[workoutKey(f)] ?? [])].flatMap((id): Partner[] => (all.has(id) ? [{ id, name: all.get(id)!.name }] : []))
  const { session, made, left } = theirWorkout(f, mates.slice(0, MAX_PARTNERS), exById.peek())
  for (const x of made) await saveCustomExercise(x)
  upsertSession(session, true)
  return { session, left }
}

/** The notice of a workout I was at is answered, and that workout is no news either. It can still be copied from its page. */
export function passOn(key: string): Promise<void> {
  const first = (list: string[], max: number) => [key, ...list.filter((k) => k !== key)].slice(0, max)
  return persist({ passed: first(friends.peek().passed, 100), known: first(friends.peek().known, 300) })
}

/** I wasn't there: takes me off a friend's workout, for everybody. */
export async function untagMe(f: FriendWorkout): Promise<void> {
  await call('untag', { p_person: f.person, p_workout: f.id })
  const { together } = friends.peek()
  const key = workoutKey(f)
  const who = (together.theirs[key] ?? []).filter((id) => id !== together.me)
  const { [key]: _, ...theirs } = together.theirs
  await persist({ together: { ...together, toMe: together.toMe.filter((t) => workoutKey(t) !== key), theirs: who.length ? { ...theirs, [key]: who } : theirs } })
}

/** Turn Friends off: everything of mine is deleted from the server. */
export async function leaveFriends(): Promise<void> {
  await call('leave').catch((e) => {
    // (it was already gone, and forgotten)
    if (friends.peek().me) throw e
  })
  await forgetFriends()
}

/** Forget it on this phone only. */
export async function forgetFriends(): Promise<void> {
  nextTurn()
  friends.value = NOBODY
  friendsStatus.value = 'idle'
  personFeed.value = new Map()
  await Promise.all([db.setKV('friends', NOBODY), savePhotos({})])
}

/** The Friends screen is open: nothing is new any more. */
export function markSeen(): void {
  const f = friends.peek()
  const news = f.feed.map(workoutKey).filter((k) => !f.known.includes(k))
  const reactionsSeen = Math.max(f.reactionsSeen ?? 0, ...f.toMe.map((r) => r.at))
  if (news.length || f.accepted.length || reactionsSeen > (f.reactionsSeen ?? 0)) void persist({ known: [...news, ...f.known].slice(0, 300), accepted: [], reactionsSeen })
}

// ------------------------------------------------------------------ one person's workouts
/** What was asked for on somebody's page, newest first (only while the app is open). */
export const personFeed = signal<Map<number, FriendWorkout[]>>(new Map())

/** Workouts of one person: the ones asked for, or else those in the feed. */
export const workoutsOf = (id: number): FriendWorkout[] => personFeed.value.get(id) ?? friends.value.feed.filter((w) => w.person === id)

/** Get a page of somebody's workouts: the newest, or the ones after those already here. False = there are no more. */
export async function loadWorkouts(id: number, more = false): Promise<boolean> {
  const here = more ? workoutsOf(id) : []
  const last = here[here.length - 1]
  const page = readFeed(await call('feed', { p_person: id, ...(last ? { p_before: new Date(last.w.start).toISOString() } : {}) }))
  const old = new Set(here.map((w) => w.id))
  personFeed.value = new Map(personFeed.peek()).set(id, [...here, ...page.filter((w) => !old.has(w.id))])
  return page.length >= 40
}

// ------------------------------------------------------------------ usernames
/** The codes from before accounts, still in some invitations: 8 letters and numbers, in capitals. */
const isOldCode = (v: string) => /^[0-9A-HJKMNP-TV-Z]{8}$/.test(v)

/** What a person types or pastes → a username, or an old code: alone, in a message (“Add me on Amethyst: @nico…”) or in an invitation link. */
export function readFriend(text: string): string {
  const inside = text.match(/friends\/([^\s/?#]+)/i) ?? text.match(/(?:^|[^\w.-])@([\w.-]+)/) ?? text.match(/(?:^|[^\w-])([0-9A-Z]{4}-[0-9A-Z]{4})(?![\w-])/)
  // what ends the sentence isn't part of it
  const word = (inside ? inside[1] : text).trim().replace(/[.,:;!?)]+$/, '')
  return isOldCode(word.replace('-', '')) ? word.replace('-', '') : cleanUsername(word)
}
export const isFriendName = (v: string) => isOldCode(v) || isUsername(v)
/** How it's shown. */
export const at = (who: string) => (isOldCode(who) ? who.replace(/(.{4})(?=.)/, '$1-') : `@${who}`)

// ------------------------------------------------------------------ start
let started = false
export async function startFriends(): Promise<void> {
  if (started) return
  started = true
  const [was, faces] = await Promise.all([db.getKV<FriendsData>('friends'), db.getKV<typeof photos.value>('photos')])
  photos.value = faces ?? {}
  friends.value = { ...NOBODY, ...was, ...nowadays(was ?? {}) }
  // after the end of a workout has played out
  effect(() => {
    if (dataVersion.value > 0 && friends.peek().me) schedule(4000)
  })
  const wake = () => {
    if (!friendsOn.peek()) return
    // going back and forth between apps doesn't ask every time
    if (Date.now() - (friends.peek().checked ?? 0) > 60_000) void refreshFriends()
    else schedule(1500)
  }
  addEventListener('online', wake)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && wake())
  // once the app is up and has its exercises
  setTimeout(() => void refreshFriends(), 1000)
}
