import { batch, computed, effect, signal } from '@preact/signals'
import * as db from './db'
import { allExercises, customExercises, reindex, twinOf } from './exercises'
import { uiLang } from './i18n'
import type { Account, BodyEntry, Exercise, Routine, Session, Settings } from './types'
import { DEFAULT_SETTINGS } from './types'
import { clone } from './util'

export const ready = signal(false)
export const persistent = signal<boolean | null>(null)
export const memoryOnly = signal(false)

export const settings = signal<Settings>({ ...DEFAULT_SETTINGS })
export const sessions = signal<Session[]>([])
export const routines = signal<Routine[]>([])
export const body = signal<BodyEntry[]>([])
/** Who this phone is (account.ts). Never in the backups. */
export const account = signal<Account>({})
/** The picture of the avatar's head and what it shows (components/face.tsx). Made on this phone, so it isn't in the backups. */
export const avatarFace = signal<{ key: string; url: string } | undefined>(undefined)
/** Weeks of the geode already shown on Home, so only a new point is seen growing (this phone's, not in backups). */
export const geodeSeen = signal(0)

/**
 * Bumped whenever saved data changes. Typing in a workout in progress doesn't count; finishing it does.
 * Cloud backup watches it.
 */
export const dataVersion = signal(0)
export const markChanged = () => void dataVersion.value++

// the app speaks the language chosen in Settings (exercise names included)
effect(() => {
  const lang = settings.value.lang
  uiLang.value = lang
  globalThis.document?.documentElement?.setAttribute('lang', lang)
})

/** The workout in progress: not finished, and not a friend's one that you haven't saved as yours yet. */
export const isLive = (s: Session) => !s.end && !s.copy
export const activeSession = computed(() => sessions.value.find(isLive))
/** Finished sessions, newest first. */
export const history = computed(() => sessions.value.filter((s) => s.end).sort((a, b) => b.start - a.start))
export const bodySorted = computed(() => [...body.value].sort((a, b) => a.date - b.date))
/** Latest logged body weight (kg). */
export const latestWeight = computed(() => [...bodySorted.value].reverse().find((b) => b.weight != null)?.weight)
/** Latest logged body fat (%). */
export const latestFat = computed(() => [...bodySorted.value].reverse().find((b) => b.fat != null)?.fat)

/** How often each exercise was used — boosts search ranking. */
export const usage = computed(() => {
  const m = new Map<string, number>()
  for (const s of sessions.value) for (const e of s.entries) m.set(e.ex, (m.get(e.ex) ?? 0) + 1)
  return m
})

/** What the lists show: without the library's exercises that you had already made yourself, unless you've done those too. */
export const listed = computed(() => {
  const yours = new Set(customExercises.value.map((x) => twinOf(x, false)?.id))
  return yours.size ? allExercises.value.filter((x) => !yours.has(x.id) || usage.value.has(x.id)) : allExercises.value
})

export async function loadAll(): Promise<void> {
  const ok = await db.initStorage()
  memoryOnly.value = !ok
  const [s, r, b, x, st, who, face, grown] = await Promise.all([
    db.getAll<Session>('sessions'),
    db.getAll<Routine>('routines'),
    db.getAll<BodyEntry>('body'),
    db.getAll<Exercise>('exercises'),
    db.getKV<Settings>('settings'),
    db.getKV<Account>('account'),
    db.getKV<typeof avatarFace.value>('face'),
    db.getKV<number>('geode'),
  ])
  x.forEach(reindex)
  batch(() => {
    sessions.value = s
    routines.value = r
    body.value = b
    customExercises.value = x
    settings.value = { ...DEFAULT_SETTINGS, ...(st ?? {}) }
    account.value = who ?? {}
    avatarFace.value = face
    geodeSeen.value = grown ?? 0
    ready.value = true
  })
  if (navigator.storage?.persist) {
    try {
      persistent.value = (await navigator.storage.persisted()) || (await navigator.storage.persist())
    } catch {
      persistent.value = false
    }
  }
}

// ------------------------------------------------------------------ writes
// Session edits happen on every keystroke during a workout, so writes are coalesced per session
// and flushed when the app is hidden.
const pending = new Map<string, Session>()
let timer: ReturnType<typeof setTimeout> | undefined

function schedule(s: Session) {
  pending.set(s.id, s)
  if (timer) clearTimeout(timer)
  timer = setTimeout(flush, 350)
}

export async function flush(): Promise<void> {
  if (timer) clearTimeout(timer)
  timer = undefined
  const items = [...pending.values()]
  pending.clear()
  if (items.length) await db.putMany('sessions', items)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush()
  })
  addEventListener('pagehide', () => void flush())
}

export function upsertSession(s: Session, immediate = false): void {
  const list = sessions.value
  const i = list.findIndex((x) => x.id === s.id)
  sessions.value = i === -1 ? [...list, s] : list.map((x) => (x.id === s.id ? s : x))
  if (s.end) markChanged()
  if (immediate) {
    pending.delete(s.id)
    void db.put('sessions', s)
  } else schedule(s)
}

/** Apply a change to a session copy and save it. */
export function editSession(id: string, fn: (draft: Session) => void, immediate = false): void {
  const cur = sessions.value.find((s) => s.id === id)
  if (!cur) return
  const draft = clone(cur)
  fn(draft)
  upsertSession(draft, immediate)
}

/** Save several changed sessions and routines at once (tag rename / delete). */
export async function saveMany(changed: Session[], changedRoutines: Routine[] = []): Promise<void> {
  markChanged()
  if (changed.length) {
    const byId = new Map(changed.map((s) => [s.id, s]))
    sessions.value = sessions.value.map((s) => byId.get(s.id) ?? s)
    for (const s of changed) pending.delete(s.id)
    await db.putMany('sessions', changed)
  }
  if (changedRoutines.length) {
    const byId = new Map(changedRoutines.map((r) => [r.id, r]))
    routines.value = routines.value.map((r) => byId.get(r.id) ?? r)
    await db.putMany('routines', changedRoutines)
  }
}

export async function deleteSession(id: string): Promise<void> {
  pending.delete(id)
  markChanged()
  sessions.value = sessions.value.filter((s) => s.id !== id)
  await db.remove('sessions', id)
}

export async function saveRoutine(r: Routine): Promise<void> {
  const list = routines.value
  markChanged()
  routines.value = list.some((x) => x.id === r.id) ? list.map((x) => (x.id === r.id ? r : x)) : [...list, r]
  await db.put('routines', r)
}

export async function deleteRoutine(id: string): Promise<void> {
  routines.value = routines.value.filter((r) => r.id !== id)
  markChanged()
  await db.remove('routines', id)
}

export async function saveBody(e: BodyEntry): Promise<void> {
  const list = body.value
  markChanged()
  body.value = list.some((x) => x.id === e.id) ? list.map((x) => (x.id === e.id ? e : x)) : [...list, e]
  await db.put('body', e)
}

export async function deleteBody(id: string): Promise<void> {
  body.value = body.value.filter((b) => b.id !== id)
  markChanged()
  await db.remove('body', id)
}

export async function saveCustomExercise(e: Exercise): Promise<void> {
  reindex(e)
  markChanged()
  const list = customExercises.value
  customExercises.value = list.some((x) => x.id === e.id) ? list.map((x) => (x.id === e.id ? e : x)) : [e, ...list]
  await db.put('exercises', e)
}

export async function deleteCustomExercise(id: string): Promise<void> {
  customExercises.value = customExercises.value.filter((x) => x.id !== id)
  markChanged()
  await db.remove('exercises', id)
}

/** Settings that change on their own and aren't worth a cloud backup. */
const VOLATILE_SETTINGS = new Set<keyof Settings>(['lastBackup', 'installDismissed', 'onboarded'])

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  settings.value = { ...settings.value, ...patch }
  if ((Object.keys(patch) as (keyof Settings)[]).some((k) => !VOLATILE_SETTINGS.has(k))) markChanged()
  await db.setKV('settings', settings.value)
}

export async function saveAccount(who: Account): Promise<void> {
  account.value = who
  await db.setKV('account', who)
}

export function saveFace(face: { key: string; url: string }): void {
  avatarFace.value = face
  void db.setKV('face', face)
}

export function saveGeodeSeen(weeks: number): void {
  geodeSeen.value = weeks
  void db.setKV('geode', weeks)
}

/** Everything of the person goes; the language and the theme are the phone's. */
export async function wipeAll(): Promise<void> {
  pending.clear()
  const { lang, theme } = settings.value
  const fresh = { ...DEFAULT_SETTINGS, lang, theme }
  await db.clearAll()
  await db.setKV('settings', fresh)
  batch(() => {
    sessions.value = []
    routines.value = []
    body.value = []
    customExercises.value = []
    settings.value = fresh
    account.value = {}
    avatarFace.value = undefined
    geodeSeen.value = 0
  })
}

/** Whether there's something on this phone that somebody made. */
export const hasData = (): boolean => [sessions, routines, body, customExercises].some((list) => list.peek().length > 0)
