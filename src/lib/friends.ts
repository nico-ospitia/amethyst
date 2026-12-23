import { computed, effect, signal } from '@preact/signals'
import { lookKey, lookOf } from './avatar'
import { generateKey, isValidKey, normalizeKey } from './cloud-key'
import * as db from './db'
import { exById, library } from './exercises'
import { type Friend, type FriendWorkout, makeBoard, type Person, type Reaction, type ReactionKind, reactionOf, readFeed, readPhotos, readReactions, readState, shareWorkout, SHARED_WORKOUTS, sharedLook, workoutKey } from './friend-data'
import { msg, tr } from './i18n'
import { photoData } from './photo'
import { dataVersion, history, markChanged, settings } from './state'
import { recordSets } from './stats'
import { rpc, RpcError } from './supabase'

/*
 * Friends: seeing each other's finished workouts and records (the server's side is in supabase/friends.sql).
 *
 * There are no accounts. Turning it on makes a secret that stays on this phone (and in its backups), and gives a
 * friend code to hand out. While sharing is on, what changed since last time is sent after every change to the data;
 * what doesn't get through goes with the next one. The last thing seen of the others is kept, to look at it offline.
 *
 * A friend's workout takes a reaction, and only whose workout it is gets to know who left which. The photo of whoever
 * has one goes apart from the rest: each phone asks only for those that changed.
 */

export interface FriendsData {
  secret?: string
  me?: { code: string; name: string; sharing: boolean }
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
  /** what was sent, to send only what changes: a hash of each workout and of the board. Unset = all again */
  sent?: { workouts: Record<string, number>; board: number }
  /** the avatar they have of me */
  look?: string
  /** …and the photo: a hash of it, 0 = none, -1 = no idea */
  photo?: number
  /** the last time the server answered */
  checked?: number
}
const NOBODY: FriendsData = { friends: [], askedMe: [], iAsked: [], feed: [], known: [], accepted: [], toMe: [], mine: {} }

export const friends = signal<FriendsData>(NOBODY)
/** The photos of the others, by person. Kept on the phone, to see them offline. */
export const photos = signal<Record<number, { v: string; url: string }>>({})
export const friendsOn = computed(() => !!friends.value.secret && !!friends.value.me)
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

/** How many things happened since the last visit to the Friends screen: requests, people who said yes, workouts, reactions. */
export const friendNews = computed(() => {
  const f = friends.value
  const reactions = [...reactionsTo.value.values()].flat().filter((r) => isNewReaction(r, f.reactionsSeen))
  return f.askedMe.length + f.accepted.length + newIn(f, new Set(f.known)).size + reactions.length
})

// ------------------------------------------------------------------ errors
/** English; shown with tr() */
const SAYS: Record<string, string> = {
  no_such_code: msg('Nobody has that code. Check it with your friend.'),
  own_code: msg("That's your own code. Your friend has to enter it."),
  too_many: msg('Too many requests waiting. Try again later.'),
  bad_name: msg('Write a name, up to 30 letters.'),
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
async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const secret = friends.peek().secret
  try {
    return await rpc<T>(`amethyst_friends_${fn}`, { p_secret: secret, ...args }, 20_000)
  } catch (e) {
    if (e instanceof RpcError && friends.peek().secret === secret) {
      // left from another phone with this same profile
      if (e.code === 'unknown_secret') await forgetFriends()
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
    checked: Date.now(),
    ...patch,
  })
  return shared
}

let refreshing: Promise<void> | null = null
/** Ask for what's new: friends, requests, the newest workouts and the reactions. */
export function refreshFriends(): Promise<void> {
  const secret = friends.peek().secret
  if (!secret || !friends.peek().me) return Promise.resolve()
  return (refreshing ??= (async () => {
    friendsStatus.value = 'busy'
    // a reaction of mine on its way, or left meanwhile: the answer may be from before it, so what's here stays
    const tapped = reacting.size ? -1 : taps
    try {
      // without the reactions the rest goes on: they come next time
      const [st, feed, reactions] = await Promise.all([call('state'), call('feed'), call('reactions').then(readReactions, () => null)])
      if (friends.peek().secret !== secret) return
      const shared = await take(st, { feed: readFeed(feed), ...(reactions && { toMe: reactions.toMe }), ...(reactions && tapped === taps && { mine: reactions.mine }) })
      const f = friends.peek()
      // the server has something else than what this phone sent (a restored phone…): from the start
      if (f.me!.sharing && f.sent && shared !== Object.keys(f.sent.workouts).length) await persist({ sent: undefined })
      friendsStatus.value = 'idle'
      schedule(500)
      // these weigh more, so they come after the rest; without them there are the avatars
      await loadPhotos(secret).catch(() => {})
    } catch {
      friendsStatus.value = friends.peek().secret ? 'offline' : 'idle'
    }
  })().finally(() => (refreshing = null)))
}

async function savePhotos(now: typeof photos.value) {
  photos.value = now
  await db.setKV('photos', now)
}

/** Ask for the photos that this phone doesn't have, and forget the ones that were taken away. */
async function loadPhotos(secret: string) {
  // they come 30 at a time
  for (let turn = 0; turn < 10; turn++) {
    const here = photos.peek()
    const list = readPhotos(await call('photos', { p_have: Object.fromEntries(Object.entries(here).map(([id, p]) => [id, p.v])) }))
    if (friends.peek().secret !== secret) return
    const now: typeof here = {}
    for (const { person, v, url } of list) {
      if (url) now[person] = { v, url }
      else if (here[person]?.v === v) now[person] = here[person]
    }
    const news = list.some((p) => p.url)
    if (news || Object.keys(now).length < Object.keys(here).length) await savePhotos(now)
    if (!news || list.every((p) => now[p.person])) return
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
  // the exercises say what's a record
  if (!f.secret || !f.me || !library.peek().length) return
  const look = myLook()
  if (f.look !== look) {
    await call('edit', { p_look: sharedLook(settings.peek()) })
    if (friends.peek().secret !== f.secret) return
    await persist({ look })
  }
  const { photo } = settings.peek()
  const face = photo ? textHash(photo) : 0
  if ((f.photo ?? 0) !== face) {
    try {
      await call('photo', { p_photo: photo ? photoData(photo) : null })
      if (friends.peek().secret !== f.secret) return
      await persist({ photo: face })
    } catch (e) {
      // it isn't taken (there's no room…): the rest goes on without it
      if (!(e instanceof RpcError && e.kind === 'refused') || friends.peek().secret !== f.secret) throw e
    }
  }
  let sent = f.sent ?? { workouts: {}, board: 0 }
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
  const now = new Set(all.map((w) => w.id))
  const gone = Object.keys(sent.workouts).filter((id) => !now.has(id))
  if (!restart && !changed.length && !gone.length && sent.board === boardHash) return
  for (let i = 0; i === 0 || i < changed.length; i += BATCH) {
    const part = changed.slice(i, i + BATCH)
    await call('share', {
      p_board: board,
      p_workouts: part.map(({ id, start, data }) => ({ id, start, data })),
      p_gone: i === 0 ? gone : [],
      p_restart: restart && i === 0,
    })
    if (friends.peek().secret !== f.secret || !friends.peek().me?.sharing) return
    const workouts = { ...sent.workouts }
    if (i === 0) for (const id of gone) delete workouts[id]
    for (const w of part) workouts[w.id] = w.hash
    sent = { ...sent, workouts, board: boardHash }
    await persist({ sent })
  }
}

// ------------------------------------------------------------------ actions
/** kept until it works: if only the answer got lost, trying again is the same person */
let trying: string | undefined

/** Turn Friends on, sharing. */
export async function joinFriends(name: string): Promise<void> {
  const secret = (trying ??= generateKey())
  const look = myLook()
  const st = await call('join', { p_secret: secret, p_name: name, p_look: sharedLook(settings.peek()), p_sharing: true })
  trying = undefined
  friends.value = { ...NOBODY, secret, look }
  await take(st)
  // the backups keep who I am here
  markChanged()
  await shareNow()
}

/** The person a backup says this phone was. Fails if they're no longer in Friends. */
export async function resumeFriends(secret: string): Promise<void> {
  const st = await call('state', { p_secret: secret })
  friends.value = { ...NOBODY, secret, photo: -1 }
  await take(st)
  await Promise.all([refreshFriends(), shareNow()])
}

export async function setSharing(on: boolean): Promise<void> {
  await take(await call('edit', { p_sharing: on }), { sent: undefined })
  if (on) await shareNow()
}

export async function renameMe(name: string): Promise<void> {
  await take(await call('edit', { p_name: name }))
  markChanged()
}
export const newCode = async (): Promise<void> => void (await take(await call('edit', { p_new_code: true })))

/** Ask somebody by their code. Friends already if they had asked first. */
export async function askFriend(code: string): Promise<{ person: Person; friends: boolean }> {
  const st = await call<{ person?: number }>('ask', { p_code: code })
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
  const { secret, mine } = friends.peek()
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
      if (friends.peek().secret === secret && friends.peek().mine[key] !== way.there) await putMine(key, way.there)
    }
  }
}

/** Turn Friends off: everything of mine is deleted from the server. */
export async function leaveFriends(): Promise<void> {
  try {
    await call('leave')
  } catch (e) {
    // already gone
    if (!(e instanceof RpcError && e.code === 'unknown_secret')) throw e
  }
  await forgetFriends()
  markChanged()
}

/** Forget it on this phone only. */
export async function forgetFriends(): Promise<void> {
  clearTimeout(timer)
  trying = undefined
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

// ------------------------------------------------------------------ friend codes
export const CODE_LENGTH = 8
/** What a person types or pastes → a bare code: alone, in a message (“…with my code K7QM-2XTP”) or in an invitation link. */
export function readCode(text: string): string {
  const alone = normalizeKey(text)
  if (alone.length <= CODE_LENGTH) return alone
  // (no lookbehind: Safari before iOS 16.4 can't read a page that has one)
  const inside = text.match(/friends\/([0-9a-z]{8})(?![0-9a-z])/i) ?? text.match(/(?:^|[^0-9a-z-])([0-9a-z]{4}-[0-9a-z]{4})(?![0-9a-z-])/i)
  return normalizeKey(inside ? inside[1] : text)
}
export const isCode = (code: string) => code.length === CODE_LENGTH && isValidKey(code.repeat(3))
export const formatCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-')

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
    if (dataVersion.value > 0 && friends.peek().secret) schedule(4000)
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
