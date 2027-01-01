import { batch, computed, effect, signal } from '@preact/signals'
import { EQUIPMENT_CHOICES } from './body-state'
import { cloud } from './cloud'
import * as db from './db'
import { isInstalled, onIPhone } from './device'
import { gate } from './enter'
import { isName, tidyName } from './friend-data'
import { bmi, type Sex } from './health'
import { answer } from './google'
import { offer } from './install'
import { account, body, deleteBody, ready, saveBody, sessions, settings, updateSettings } from './state'
import type { Level, Place } from './templates'
import type { Settings } from './types'
import { uid } from './util'
import { bornAround, type Sign } from './zodiac'

/*
 * The first time somebody opens the app on a phone (screens/first.tsx): what it asks, what they've said so far, and
 * what each answer sets in the app. The account comes last, when there's something to keep; until then it's only on this
 * phone, and closing the app halfway loses nothing.
 */

export type Ask = 'lang' | 'home' | 'name' | 'avatar' | 'units' | 'height' | 'weight' | 'age' | 'sign' | 'level' | 'days' | 'place' | 'account' | 'ready'
const ORDER: Ask[] = ['lang', 'home', 'name', 'avatar', 'units', 'height', 'weight', 'age', 'sign', 'level', 'days', 'place', 'account', 'ready']
/** The ones that can be left without an answer. */
export const SKIP: readonly Ask[] = ['home', 'name', 'weight', 'age', 'sign', 'place']

export interface Answers {
  /** the page they're on */
  at: Ask
  /** goes with their weight, so that saving it again changes it instead of adding another */
  id: string
  name: string
  sex: Sex
  units: Settings['units']
  /** cm and kg; until they say, what's usual (heightOf, weightOf) */
  height?: number
  weight?: number
  age: number
  sign?: Sign
  level: Level
  days: number
  place: Place
  /** the kinds of GEAR they have */
  gear: string[]
  skipped: Ask[]
}

/** Where the rulers begin: a man or a woman of the usual height, neither thin nor fat for it. */
export const heightOf = (a: Answers) => a.height ?? (a.sex === 'male' ? 176 : 163)
export const weightOf = (a: Answers) => a.weight ?? Math.round(23 * (heightOf(a) / 100) ** 2)

/** The equipment it asks about. Who has a barbell has plates for it. */
export const GEAR: Record<string, string[]> = {
  dumbbell: ['dumbbell'],
  barbell: ['barbell', 'plate'],
  'pull-up bar': ['pull-up bar'],
  band: ['band'],
  kettlebell: ['kettlebell'],
  cable: ['cable'],
  machine: ['machine'],
  'smith machine': ['smith machine'],
}
/** What there usually is in each place: in the middle one, what the library's routines for it need. */
export const GEAR_OF: Record<Place, string[]> = { home: [], basic: ['dumbbell', 'barbell', 'pull-up bar'], gym: Object.keys(GEAR) }

/** Pounds are for the United States; everybody else gets kilos. */
function usualUnits(): Settings['units'] {
  try {
    return new Intl.Locale(navigator.language).maximize().region === 'US' ? 'imperial' : 'metric'
  } catch {
    return 'metric'
  }
}
export const blankAnswers = (): Answers => ({
  at: 'lang',
  id: uid(),
  name: '',
  sex: 'male',
  units: usualUnits(),
  age: 29,
  level: 1,
  days: 3,
  place: 'gym',
  gear: GEAR_OF.gym,
  skipped: [],
})

/** What they've said, once it's known whether they had begun. */
export const answers = signal<Answers | null>(null)
/** Nothing of anybody on this phone, and nobody has been asked. */
const blank = computed(() => ready.value && !settings.value.onboarded && !settings.value.height && !sessions.value.length && !body.value.length)
/** It's all saved, and the last page is still up. */
const saved = signal(false)
/** They have an account: it's being got into (screens/enter.tsx), instead of the questions. */
export const entering = signal(false)
/** All of this is up, in place of the app. */
export const firstRun = computed(() => blank.value || saved.value || entering.value)

effect(() => {
  if (blank.value) void begin()
  // the account they got into had all of this
  else if (!saved.peek() && answers.peek()) void forget()
})
async function begin() {
  const kept = await db.getKV<Answers>('first')
  // a phone nobody has used speaks its own language; after logging out, it's still the one that was chosen
  if (!(await db.getKV('settings'))) await updateSettings({ lang: /^es/i.test(navigator.language) ? 'es' : 'en' })
  batch(() => {
    // it was in an account, or what's in it hasn't come yet; or they're back from Google
    const { username, secret } = account.peek()
    if ((username && (!secret || cloud.peek().behind)) || answer.peek()) entering.value = true
    answers.value ??= { ...blankAnswers(), ...kept }
  })
}
async function forget() {
  answers.value = null
  await db.remove('kv', 'first')
}
/** In the account, and what it had is here. If that was nothing, the questions go on. */
export function entered(): void {
  batch(() => {
    gate.value = false
    entering.value = false
    if (blank.peek() && answers.peek()?.at === 'lang') turn(1)
  })
}

export const say = (more: Partial<Answers>) => void (answers.value = { ...answers.peek()!, ...more })

/** Without a connection there's no making an account: it's asked for when it's back, as to everybody (enter.ts). */
const online = signal(true)
if (typeof window !== 'undefined') {
  const look = () => (online.value = navigator.onLine !== false)
  look()
  addEventListener('online', look)
  addEventListener('offline', look)
}
/** The pages for this phone. Installing the app only where the phone can and it hasn't; the account, to who isn't in one. */
export const pages = computed(() =>
  ORDER.filter((q) => (q === 'home' ? !isInstalled() && (onIPhone() || !!offer.value) : q === 'account' ? online.value && !account.value.secret : true)),
)
/** The page they're on: if it isn't there any more, the one after it. */
export const pageOf = (a: Answers, list = pages.value): Ask => ORDER.slice(ORDER.indexOf(a.at)).find((q) => list.includes(q)) ?? 'ready'

/** Turns the page, one forward or one back. What's been said is kept, in case the app is closed. */
export function turn(by: 1 | -1, more: Partial<Answers> = {}): void {
  const list = pages.value
  const i = list.indexOf(pageOf(answers.peek()!)) + by
  say({ ...more, at: list[Math.min(list.length - 1, Math.max(0, i))] })
  void db.setKV('first', answers.peek())
}

/** How many of the geode's points are out on a page: one for each answer before it. */
export const pointsAt = (q: Ask, list = pages.value): number => (q === 'ready' ? 12 : Math.min(12, list.slice(0, list.indexOf(q)).filter((x) => x !== 'home').length))

/** What each answer sets in the app. */
export function settingsOf(a: Answers, now = Date.now()): Partial<Settings> {
  const said = (q: Ask) => !a.skipped.includes(q)
  const name = tidyName(a.name)
  const has = a.gear.flatMap((g) => GEAR[g] ?? [])
  const missing = Object.keys(GEAR).filter((g) => !a.gear.includes(g)).flatMap((g) => GEAR[g])
  const sign = said('sign') ? a.sign : undefined
  return {
    name: said('name') && isName(name) ? name : undefined,
    sex: a.sex,
    units: a.units,
    height: Math.round(heightOf(a) * 10) / 10,
    born: said('age') ? bornAround(a.age, sign, now) : undefined,
    sign,
    level: a.level,
    goal: a.days,
    // a gym has more than what's asked: only what isn't there is taken away
    equipment: !said('place') || (a.place === 'gym' && !missing.length) ? undefined : a.place === 'gym' ? EQUIPMENT_CHOICES.filter((q) => !missing.includes(q)) : has,
  }
}

/** Everything they said, saved where the app keeps it. Again if they went back and changed something. */
export async function saveAnswers(): Promise<void> {
  const a = answers.peek()!
  saved.value = true
  await updateSettings({ ...settingsOf(a), ...(pages.peek().includes('home') && { installDismissed: true }) })
  if (!a.skipped.includes('weight')) await saveBody({ id: a.id, date: Date.now(), weight: weightOf(a), m: {} })
  else if (body.peek().some((b) => b.id === a.id)) await deleteBody(a.id)
}

/** The last page is closed, and the app opens. */
export async function endFirstRun(): Promise<void> {
  if (!saved.peek()) await saveAnswers()
  await updateSettings({ onboarded: true })
  await db.remove('kv', 'first')
  batch(() => {
    gate.value = false
    answers.value = null
    saved.value = false
  })
}

// from thin to fat: a step of the small body for each of these BMIs
const THIN = [16, 23]
const FAT = [23, 24.3, 25.6, 27.1, 28.6, 30.3, 32, 34, 36, 38.5, 41]
/** How thin (−1) or fat (1) somebody looks. */
export function bulkOf(kg: number, cm: number): number {
  const x = bmi(kg, cm)
  if (x <= THIN[1]) return Math.max(-1, (x - THIN[1]) / (THIN[1] - THIN[0]))
  const i = FAT.findIndex((b) => x < b)
  return i < 0 ? 1 : (i - 1 + (x - FAT[i - 1]) / (FAT[i] - FAT[i - 1])) / (FAT.length - 1)
}
