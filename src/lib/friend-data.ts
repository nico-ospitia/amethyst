import { isUsername } from '../../supabase/functions/amethyst-account/rules'
import { type Look, lookOf } from './avatar'
import { EQUIPMENT_LABEL, GROUPS, MUSCLE_LABEL, norm } from './exercises'
import { msg } from './i18n'
import { loadFactor, pairOf } from './pairs'
import { photoOf } from './photo'
import { asLoad, isWorking, type RecordKind, sessionTotals, topSet, weekStreak } from './stats'
import type { Entry, Exercise, Partner, Routine, Session, SetEntry, SetType, Settings, Tracking } from './types'
import { addDays, localStamp, startOfWeek, uid, WEEK_START } from './util'
import { routineFromSession } from './workout'

/*
 * What Friends shares, and reading what others share. What goes out is a closed list of fields, copied one by one:
 * never notes, tags or effort, and nothing about the body but the avatar. What comes in was written by another phone,
 * so it's checked and cut to size before anything shows it.
 */

// ------------------------------------------------------------------ what a friend sees

/** A done set, as logged: kg, reps, seconds, metres. */
export interface SharedSet {
  w?: number
  r?: number
  t?: number
  d?: number
  /** its type, when it isn't a normal set */
  y?: Exclude<SetType, 'n'>
  /** the records it was */
  rec?: RecordKind[]
}

/** An exercise they made up: what it takes to show it. */
export type OwnExercise = Pick<Exercise, 'en' | 'es' | 'g' | 'eq' | 'pm' | 'sm' | 't'>

interface SharedExercise {
  ex: string
  own?: OwnExercise
  /** two dumbbells: the weight is for both */
  both?: true
}
export interface SharedEntry extends SharedExercise {
  /** superset: the same number, together */
  ss?: string
  sets: SharedSet[]
}
export interface SharedWorkout {
  v: 1
  name: string
  start: number
  end: number
  sets: number
  volume: number
  entries: SharedEntry[]
}

/** The best set ever of an exercise. */
export interface Mark extends SharedExercise {
  set: SharedSet
  /** when (ms) */
  at: number
}

/** The summary next to the workouts: this week, the streak and the best marks. */
export interface Board {
  v: 1
  /** the Monday it's about, in their time: 2026-01-05 */
  week: string
  /** workouts and sets that week */
  workouts: number
  sets: number
  /** weeks in a row, counting that one or the one before */
  streak: number
  /** workouts of all time */
  total: number
  marks: Mark[]
}

export const SHARED_WORKOUTS = 100
export const SHARED_MARKS = 40
export const NAME_MIN = 2
export const NAME_MAX = 30

const weekOf = (ts: number) => localStamp(startOfWeek(ts, WEEK_START)).slice(0, 10)

const own = (ex: Exercise | undefined): OwnExercise | undefined => ex?.custom ? { en: ex.en, es: ex.es, g: ex.g, eq: ex.eq, pm: ex.pm, sm: ex.sm, t: ex.t } : undefined

function sharedSet(s: SetEntry, rec?: RecordKind[]): SharedSet {
  const out: SharedSet = {}
  if (s.w != null) out.w = s.w
  if (s.r != null) out.r = s.r
  if (s.t != null) out.t = s.t
  if (s.d != null) out.d = s.d
  if (s.type !== 'n') out.y = s.type
  if (rec?.length) out.rec = rec
  return out
}

const sharedExercise = (e: Pick<Entry, 'ex' | 'both'>, ex: Exercise | undefined): SharedExercise => ({
  ex: e.ex,
  ...(ex?.custom ? { own: own(ex) } : {}),
  ...(e.both ? { both: true as const } : {}),
})

export function shareWorkout(s: Session, records: Map<string, RecordKind[]>, exercises: Map<string, Exercise>): SharedWorkout {
  const t = sessionTotals(s)
  const groups = new Map<string, string>()
  return {
    v: 1,
    name: s.name,
    start: s.start,
    end: s.end ?? s.start,
    sets: t.sets,
    volume: Math.round(t.volume * 100) / 100,
    entries: s.entries
      .map((e) => {
        if (e.ss && !groups.has(e.ss)) groups.set(e.ss, String(groups.size + 1))
        return {
          ...sharedExercise(e, exercises.get(e.ex)),
          ...(e.ss ? { ss: groups.get(e.ss) } : {}),
          sets: e.sets.filter((x) => x.done).map((x) => sharedSet(x, records.get(x.id))),
        }
      })
      .filter((e) => e.sets.length),
  }
}

export interface BestSet {
  e: Pick<Entry, 'ex' | 'both'>
  set: SetEntry
  /** times the logged weight goes into the load */
  k: 1 | 2
  at: number
}

/** The best set ever of each exercise: the one worth most for its records, the first time it was done. */
export function bestSets(list: Session[], exercises: Map<string, Exercise>): Map<string, BestSet> {
  const out = new Map<string, BestSet>()
  for (const s of [...list].filter((x) => x.end).sort((a, b) => a.start - b.start))
    for (const e of s.entries) {
      const t = exercises.get(e.ex)?.t ?? 'wr'
      const k = loadFactor(e)
      for (const set of e.sets) {
        if (!isWorking(set)) continue
        const best = out.get(e.ex)
        const load = asLoad(set, k)
        if (!best || topSet(t, [asLoad(best.set, best.k), load]) === load) out.set(e.ex, { e: { ex: e.ex, both: e.both }, set, k, at: s.start })
      }
    }
  return out
}

export function makeBoard(list: Session[], exercises: Map<string, Exercise>, now = Date.now()): Board {
  const done = list.filter((s) => s.end)
  const from = startOfWeek(now, WEEK_START)
  const week = done.filter((s) => s.start >= from)
  return {
    v: 1,
    week: weekOf(now),
    workouts: week.length,
    sets: week.reduce((n, s) => n + sessionTotals(s).sets, 0),
    streak: weekStreak(done, WEEK_START, now),
    total: done.length,
    marks: [...bestSets(done, exercises).values()]
      .sort((a, b) => b.at - a.at)
      .slice(0, SHARED_MARKS)
      .map((b) => ({ ...sharedExercise(b.e, exercises.get(b.e.ex)), set: sharedSet(b.set), at: b.at })),
  }
}

/** Their week as it is today: what a board from another week says is no longer about this one. */
export function thisWeek(b: Board | null, now = Date.now()): { workouts: number; sets: number; streak: number } {
  if (!b) return { workouts: 0, sets: 0, streak: 0 }
  if (b.week >= weekOf(now)) return b
  const last = b.week === weekOf(addDays(startOfWeek(now, WEEK_START), -7))
  return { workouts: 0, sets: 0, streak: last && b.workouts ? b.streak : 0 }
}

/** The avatar, as it's sent. */
export const sharedLook = (st: Pick<Settings, 'sex' | 'avatar'>) => {
  const { sex, ...avatar } = lookOf(st)
  return { sex: sex === 'f' ? 'female' : 'male', avatar }
}

// ------------------------------------------------------------------ reading what others share

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : [])
/** One line, without marks that are invisible or turn the text around. */
const str = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? v
        .replace(/[\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, '')
        .replace(/[\s\p{Cc}]+/gu, ' ')
        .trim()
        .slice(0, max)
    : ''
const num = (v: unknown, max: number): number | undefined => (typeof v === 'number' && v >= 0 && v <= max ? v : undefined)
const int = (v: unknown, max: number): number => Math.round(num(v, max) ?? 0)
const time = (v: unknown): number => {
  const ms = typeof v === 'string' ? Date.parse(v) : v
  return num(ms, 4e12) ?? 0
}

export const cleanName = (v: unknown): string => [...str(v, 200)].slice(0, NAME_MAX).join('').trim()

// A name of mine: letters, with their accents, and numbers, and between them spaces, hyphens, apostrophes and full
// stops. The server has the same rule (accounts.sql).
const [L, SEP] = ['A-Za-zÀ-ÖØ-öø-ÿ', " '.-"]
const WORDS = `[${L}][${L}0-9]*(?:[${SEP}]+[${L}0-9]+)*`
const NAME = new RegExp(`^${WORDS}\\.?$`)
const NAME_SO_FAR = new RegExp(`^(?:${WORDS}[${SEP}]*)?$`)
/** As it's saved: one kind of apostrophe (phones put a curly one), no extra spaces. */
export const tidyName = (v: string): string =>
  v
    .normalize('NFC')
    .replace(/[’‘ʼ´`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
export const isName = (v: string): boolean => v.length >= NAME_MIN && v.length <= NAME_MAX && NAME.test(v)
/** It can't become a name any more, whatever comes after: too short, or ending in a hyphen, isn't that yet. */
export const breaksName = (v: string): boolean => !NAME_SO_FAR.test(tidyName(v))

const TRACKING: Tracking[] = ['wr', 'reps', 'time', 'dist', 'wdist', 'assist']
const KINDS: RecordKind[] = ['e1rm', 'weight', 'reps', 'volume', 'time', 'dist', 'assist']

function readSet(v: unknown): SharedSet {
  const s = obj(v)
  const out: SharedSet = { w: num(s.w, 5000), r: num(s.r, 100_000), t: num(s.t, 1e6), d: num(s.d, 1e7) }
  if (s.y === 'w' || s.y === 'd' || s.y === 'f') out.y = s.y
  const rec = arr(s.rec, 7).filter((k): k is RecordKind => KINDS.includes(k as RecordKind))
  if (rec.length) out.rec = rec
  return out
}

function readExercise(v: unknown): SharedExercise | null {
  const e = obj(v)
  const id = str(e.ex, 80)
  if (!id) return null
  const out: SharedExercise = { ex: id }
  if (e.both === true) out.both = true
  if (e.own) {
    const o = obj(e.own)
    const words = (x: unknown) => arr(x, 20).map((w) => str(w, 40)).filter(Boolean)
    const en = str(o.en, 80) || str(o.es, 80)
    if (en) out.own = { en, es: str(o.es, 80) || en, g: str(o.g, 40), eq: words(o.eq), pm: words(o.pm), sm: words(o.sm), t: TRACKING.includes(o.t as Tracking) ? (o.t as Tracking) : 'wr' }
  }
  return out
}

/** Somebody's workout, or null when there's nothing in it to show. */
export function readWorkout(v: unknown): SharedWorkout | null {
  const w = obj(v)
  const start = time(w.start)
  if (!start) return null
  const entries: SharedEntry[] = []
  for (const raw of arr(w.entries, 60)) {
    const e = readExercise(raw)
    const sets = arr(obj(raw).sets, 60).map(readSet)
    if (!e || !sets.length) continue
    const ss = str(obj(raw).ss, 8)
    entries.push({ ...e, ...(ss ? { ss } : {}), sets })
  }
  if (!entries.length) return null
  return { v: 1, name: str(w.name, 80), start, end: Math.min(Math.max(start, time(w.end)), start + 86_400_000), sets: int(w.sets, 1000), volume: num(w.volume, 1e7) ?? 0, entries }
}

export function readBoard(v: unknown): Board | null {
  if (!v) return null
  const b = obj(v)
  const marks: Mark[] = []
  for (const raw of arr(b.marks, SHARED_MARKS)) {
    const e = readExercise(raw)
    if (e) marks.push({ ...e, set: readSet(obj(raw).set), at: time(obj(raw).at) })
  }
  const week = str(b.week, 10)
  return { v: 1, week: /^\d{4}-\d\d-\d\d$/.test(week) ? week : '', workouts: int(b.workouts, 1000), sets: int(b.sets, 10_000), streak: int(b.streak, 5000), total: int(b.total, 100_000), marks }
}

export interface Person {
  id: number
  /** none for those who haven't made their account yet */
  username?: string
  name: string
  look: Look
}
export interface Friend extends Person {
  since: number
  sharing: boolean
  board: Board | null
}
export interface FriendWorkout {
  person: number
  id: string
  w: SharedWorkout
}
/** One workout of one person: ids are only unique on the phone they come from. */
export const workoutKey = (w: Pick<FriendWorkout, 'person' | 'id'>) => `${w.person}/${w.id}`

function readPerson(v: unknown): Person | null {
  const p = obj(v)
  if (typeof p.id !== 'number') return null
  const username = str(p.username, 40)
  return { id: p.id, name: cleanName(p.name) || '?', look: lookOf(obj(p.look)), ...(isUsername(username) && { username }) }
}
const people = <T extends Person>(v: unknown, more: (p: Person, raw: Raw) => T): T[] =>
  arr(v, 300).flatMap((raw) => {
    const p = readPerson(raw)
    return p ? [more(p, obj(raw))] : []
  })

// ------------------------------------------------------------------ reactions
/**
 * What can be said about a friend's workout: the avatar of whoever says it acts it out (acts.ts). The word is what
 * travels and is kept; what it says is in English, shown with tr().
 */
export const REACTIONS = {
  gorilla: msg('Gorilla mode'),
  chicken: msg('I love Cock'),
  legday: msg('Skipped leg day?'),
  dead: msg("I'm dead"),
  ambulance: msg('Call an ambulance'),
  egolift: msg('Ego lift detected'),
  melting: msg("I'm melting"),
  scream: msg('PR scream'),
  protein: msg('200 g of protein a day'),
  natty: msg('Natty? No way'),
  horse: msg('No nut allergies'),
  lowerback: msg('Lower back pain'),
  vomit: msg('Threw up'),
  injured: msg('Fully injured'),
} as const
export type ReactionKind = keyof typeof REACTIONS
export const REACTION_KINDS = Object.keys(REACTIONS) as ReactionKind[]
/** The first five were emojis, and some are still kept: each one shows as the reaction that is most like it. */
const BEFORE: Record<string, ReactionKind> = { strong: 'gorilla', fire: 'melting', clap: 'scream', wow: 'natty', love: 'dead' }
export const reactionOf = (word: unknown): ReactionKind | undefined => (typeof word !== 'string' ? undefined : REACTION_KINDS.includes(word as ReactionKind) ? (word as ReactionKind) : Object.hasOwn(BEFORE, word) ? BEFORE[word] : undefined)

/** Somebody's, to a workout of mine. */
export interface Reaction {
  who: number
  workout: string
  kind: ReactionKind
  at: number
}

/** The answer of amethyst_friends_reactions: to my workouts, newest first, and mine by the workout they're for (workoutKey). */
export function readReactions(v: unknown): { toMe: Reaction[]; mine: Record<string, ReactionKind> } {
  const mine = new Map<string, ReactionKind>()
  for (const raw of arr(obj(v).mine, 300)) {
    const { person, workout, kind } = obj(raw)
    const [id, k] = [str(workout, 64), reactionOf(kind)]
    if (typeof person === 'number' && id && k) mine.set(workoutKey({ person, id }), k)
  }
  return {
    toMe: arr(obj(v).to_me, 100).flatMap((raw): Reaction[] => {
      const r = obj(raw)
      const [workout, kind, at] = [str(r.workout, 64), reactionOf(r.kind), time(r.at)]
      return typeof r.who === 'number' && workout && kind && at ? [{ who: r.who, workout, kind, at }] : []
    }),
    mine: Object.fromEntries(mine),
  }
}

// ------------------------------------------------------------------ who was there
/** A friend's workout that I was at. */
export interface TaggedMe extends FriendWorkout {
  /** when they said so */
  at: number
}

/** Who was at whose workouts, as far as this phone is told. */
export interface Together {
  /** who I am among them */
  me: number
  /** the ones I was at, the last one said first */
  toMe: TaggedMe[]
  /** who was at my friends' workouts, by workoutKey */
  theirs: Record<string, number[]>
  /** the ones of them who aren't my friends */
  people: Person[]
}

/** The answer of amethyst_friends_tags. `off`: who took themselves off a workout of mine. */
export function readTags(v: unknown): Together & { off: { workout: string; who: number }[] } {
  const t = obj(v)
  const ids = (x: unknown) => [...new Set(arr(x, 10).filter((id): id is number => typeof id === 'number'))]
  return {
    me: int(t.me, 9e15),
    toMe: arr(t.to_me, 20).flatMap((raw): TaggedMe[] => readFeed([raw]).map((f) => ({ ...f, at: time(obj(raw).at) }))),
    theirs: Object.fromEntries(
      arr(t.theirs, 300).flatMap((raw): [string, number[]][] => {
        const { person, workout, who } = obj(raw)
        const [id, all] = [str(workout, 64), ids(who)]
        return typeof person === 'number' && id && all.length ? [[workoutKey({ person, id }), all]] : []
      }),
    ),
    people: people(t.people, (p) => p),
    off: arr(t.off, 300).flatMap((raw) => {
      const { workout, who } = obj(raw)
      const id = str(workout, 64)
      return id && typeof who === 'number' ? [{ workout: id, who }] : []
    }),
  }
}

/** The answer of amethyst_friends_photos: who has one, and which. With the picture, if this phone didn't have that one. */
export const readPhotos = (v: unknown): { person: number; v: string; url?: string }[] =>
  arr(v, 300).flatMap((raw) => {
    const p = obj(raw)
    const version = str(p.v, 40)
    return typeof p.person === 'number' && version ? [{ person: p.person, v: version, url: typeof p.photo === 'string' ? photoOf(p.photo) : undefined }] : []
  })

/** The answer of amethyst_friends_state. */
export function readState(v: unknown) {
  const s = obj(v)
  const me = obj(s.me)
  return {
    me: { name: cleanName(me.name), sharing: me.sharing === true },
    /** workouts of mine that are there */
    shared: int(me.shared, 1e6),
    friends: people<Friend>(s.friends, (p, raw) => ({ ...p, since: time(raw.since), sharing: raw.sharing === true, board: readBoard(raw.board) })),
    askedMe: people(s.asked_me, (p) => p),
    iAsked: people(s.i_asked, (p) => p),
  }
}

export const readFeed = (v: unknown): FriendWorkout[] =>
  arr(v, 200).flatMap((raw) => {
    const f = obj(raw)
    const w = readWorkout(f.data)
    const id = str(f.id, 64)
    return w && id && typeof f.person === 'number' ? [{ person: f.person, id, w }] : []
  })

// ------------------------------------------------------------------ showing it

/** The exercise of an entry: one of the app's, or theirs. */
export function sharedEx(e: SharedExercise, exercises: Map<string, Exercise>): Exercise {
  const known = e.own ? undefined : exercises.get(e.ex)
  if (known) return known
  // theirs, or one this version of the app doesn't know yet: BARBELL_BENCH_PRESS says enough
  const name = e.own?.en ?? e.ex.replace(/_+/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
  const o = e.own ?? { en: name, es: name, g: '', eq: [], pm: [], sm: [], t: 'wr' as const }
  return { ...o, id: e.ex, c: 'strength', st: '', sx: 0, custom: true }
}

/** Whether the weight is for one of two dumbbells, and of what. */
export const sharedPair = (e: SharedExercise, exercises: Map<string, Exercise>) => pairOf(sharedEx(e, exercises))

/** The workout in the app's own shape, for the screens and sums that work on one, with its records and exercises. */
export function asSession(w: SharedWorkout, id: string, exercises: Map<string, Exercise>): { s: Session; records: Map<string, RecordKind[]>; exercises: Map<string, Exercise> } {
  const records = new Map<string, RecordKind[]>()
  const all = new Map<string, Exercise>()
  const entries = w.entries.map((e, i): Entry => {
    // theirs can't be mistaken for one of mine with the same id
    const ex = e.own ? `friend:${i}` : e.ex
    all.set(ex, sharedEx(e, exercises))
    return {
      id: `${id}:${i}`,
      ex,
      ...(e.ss ? { ss: e.ss } : {}),
      ...(e.both ? { both: true as const } : {}),
      sets: e.sets.map((x, j) => {
        const sid = `${id}:${i}:${j}`
        if (x.rec) records.set(sid, x.rec)
        return { id: sid, type: x.y ?? 'n', w: x.w, r: x.r, t: x.t, d: x.d, done: true }
      }),
    }
  })
  return { s: { id, name: w.name, start: w.start, end: w.end, entries }, records, exercises: all }
}

// ------------------------------------------------------------------ keeping it

/** An exercise they made up, as one of mine: only with the muscles and the equipment this app knows. */
function adopt(o: OwnExercise): Exercise {
  const known = (list: string[], all: object) => list.filter((x) => Object.keys(all).includes(x))
  const [eq, pm] = [known(o.eq, EQUIPMENT_LABEL), known(o.pm, MUSCLE_LABEL)]
  return {
    id: `c:${uid()}`,
    en: o.en,
    es: o.es,
    g: GROUPS.value.includes(o.g) ? o.g : 'Total Body',
    c: o.t === 'dist' ? 'cardio' : 'strength',
    eq: eq.length ? eq : ['bodyweight'],
    pm: pm.length ? pm : ['full body'],
    sm: known(o.sm, MUSCLE_LABEL),
    t: o.t,
    st: 'Total Body',
    sx: 0,
    custom: true,
  }
}

interface Adopted {
  /** the exercises they made up that I didn't have, to save as well */
  made: Exercise[]
  /** what this version of the app doesn't know, which stays out */
  left: Exercise[]
}

/** Their workout with exercises of mine. For what they made up: the one I have with that name, or else a new one. */
function withMine(w: SharedWorkout, exercises: Map<string, Exercise>): Adopted & { s: Session } {
  const { s, exercises: theirs } = asSession(w, '', exercises)
  // a name in another alphabet has nothing left after norm()
  const key = (n: string) => norm(n) || n.trim().toLowerCase()
  const byName = new Map<string, string>()
  const call = (n: string, id: string) => byName.has(key(n)) || byName.set(key(n), id)
  // the ones I made come first in the list, and win
  if (w.entries.some((e) => e.own))
    for (const x of exercises.values()) {
      call(x.en, x.id)
      call(x.es, x.id)
    }
  const made: Exercise[] = []
  const left: Exercise[] = []
  const entries = s.entries.flatMap((e, i): Entry[] => {
    if (exercises.has(e.ex)) return [e]
    const own = w.entries[i].own
    if (!own) {
      left.push(theirs.get(e.ex)!)
      return []
    }
    let id = byName.get(key(own.en)) ?? byName.get(key(own.es))
    if (!id) {
      const x = adopt(own)
      made.push(x)
      id = x.id
      call(x.en, id)
    }
    return [{ ...e, ex: id }]
  })
  return { s: { ...s, entries }, made, left }
}

/** Their workout as a routine of mine. */
export function theirRoutine(w: SharedWorkout, name: string, exercises: Map<string, Exercise>): Adopted & { routine: Routine } {
  const { s, made, left } = withMine(w, exercises)
  return { routine: routineFromSession(s, name), made, left }
}

/**
 * A friend's workout that I was at, to change it to what I did: their sets, at their time, with everybody who was there.
 * It isn't a workout of mine until it's saved (saveCopy).
 */
export function theirWorkout(f: FriendWorkout, all: Partner[], exercises: Map<string, Exercise>): Adopted & { session: Session } {
  const { s, made, left } = withMine(f.w, exercises)
  const groups = new Map<string, string>()
  const group = (ss: string) => groups.get(ss) ?? (groups.set(ss, uid()), groups.get(ss)!)
  return {
    session: {
      id: uid(),
      name: f.w.name,
      start: f.w.start,
      entries: s.entries.map((e) => ({ ...e, id: uid(), ...(e.ss ? { ss: group(e.ss) } : {}), sets: e.sets.map((x) => ({ ...x, id: uid() })) })),
      ...(all.length ? { with: all } : {}),
      from: workoutKey(f),
      copy: { end: f.w.end, made: made.map((x) => x.id) },
    },
    made,
    left,
  }
}
