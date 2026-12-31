import type { Avatar } from './avatar'
import type { PlateSetup } from './plates'
import type { Level } from './templates'
import type { Sign } from './zodiac'

/** How an exercise is measured. */
export type Tracking =
  | 'wr' //     weight × reps
  | 'reps' //   reps (bodyweight, optional added weight)
  | 'time' //   duration (optional added weight)
  | 'dist' //   distance + duration (cardio)
  | 'wdist' //  weight × distance (carries, sleds)
  | 'assist' // assistance weight × reps (lower assistance = harder)

/** n = normal, w = warm-up, d = drop set, f = to failure */
export type SetType = 'n' | 'w' | 'd' | 'f'

export interface Exercise {
  id: string
  en: string
  es: string
  /** extra English / Spanish search aliases */
  ae?: string[]
  as?: string[]
  /** movement group (Strava's exercise groups) */
  g: string
  /** category: strength, cardio, stretching, plyometrics, olympic, strongman, powerlifting */
  c: string
  eq: string[]
  /** what it needs besides: a bench, a rack… ("a|b" is either of them) */
  nd?: string[]
  /** primary / secondary muscles */
  pm: string[]
  sm: string[]
  t: Tracking
  /** Strava exercise name used in the export */
  st: string
  /** 1 = this exact exercise exists in Strava, 0 = `st` is the closest Strava exercise */
  sx: 0 | 1
  /** photo folder under img/ex/ */
  img?: string
  mech?: string
  lvl?: string
  custom?: boolean
  /** one of yours: the library's exercise whose photo or drawing it shows (not saved: exercises.ts works it out) */
  like?: string
}

export interface SetEntry {
  id: string
  type: SetType
  /** weight in kg (added weight for bodyweight moves, assistance for assisted moves) */
  w?: number
  r?: number
  /** seconds */
  t?: number
  /** meters */
  d?: number
  rpe?: number
  /** free text: tempo, drop-set weights, how it felt… */
  note?: string
  done: boolean
  at?: number
}

export interface Entry {
  id: string
  ex: string
  /** superset group id: consecutive entries sharing it form a superset */
  ss?: string
  note?: string
  /** target from the routine, e.g. "8–12" reps */
  target?: string
  /** seconds of rest after each set, from the routine; unset = as in Settings, 0 = straight on to the next exercise */
  rest?: number
  /**
   * Two-dumbbell (or kettlebell) exercises: the weights are for both together. Unset = per dumbbell,
   * so the load is twice the weight logged. See pairs.ts.
   */
  both?: true
  /** its weights are typed and shown in this unit while it's logged. Unset = the one in Settings, as everywhere else */
  unit?: 'kg' | 'lb'
  sets: SetEntry[]
}

/** A friend (Friends) who was at a workout. The name stays, for when they are no longer in your friends. */
export interface Partner {
  id: number
  name: string
}

export interface Session {
  id: string
  name: string
  start: number
  /** undefined while the workout is in progress */
  end?: number
  entries: Entry[]
  note?: string
  routineId?: string
  /** free tags, e.g. "Personal trainer", the name of a training partner */
  tags?: string[]
  /** friends who trained with you: they're told once the workout is shared */
  with?: Partner[]
  /** the friend's workout this one was copied from: person/workout */
  from?: string
  /**
   * A friend's workout still being changed to what you did, so not one of yours yet (it has no `end`): when theirs
   * ended, and the exercises made only for it.
   */
  copy?: { end: number; made: string[] }
}

export interface RoutineItem {
  id: string
  ex: string
  ss?: string
  sets: number
  /** free text target, e.g. "8-12" */
  reps?: string
  /** seconds of rest after each set; unset = as in Settings, 0 = straight on to the next exercise */
  rest?: number
  note?: string
}

export interface Routine {
  id: string
  name: string
  note?: string
  items: RoutineItem[]
  /** tags given to every workout started from this routine */
  tags?: string[]
  /** the routine of the library it's a copy of (templates.ts) */
  from?: string
  created: number
  updated: number
  lastUsed?: number
}

export interface BodyEntry {
  id: string
  date: number
  /** kg */
  weight?: number
  /** % */
  fat?: number
  /** measurements in cm */
  m: Record<string, number>
  /** bust cup size (a letter, so not with the cm measurements) */
  cup?: string
  note?: string
}

/** The account this phone is in, or was in last. */
export interface Account {
  id?: string
  username?: string
  email?: string
  /** what this phone says who it is with. Without it nobody is in */
  secret?: string
  /** the data on this phone is of this other username, and it's still to be said what happens to it */
  whose?: string
  /** when the server last said it was all right */
  checked?: number
}

export interface Settings {
  units: 'metric' | 'imperial'
  lang: 'en' | 'es'
  theme: 'system' | 'light' | 'dark'
  rpe: boolean
  stravaWarmups: boolean
  keepAwake: boolean
  lastBackup?: number
  installDismissed?: boolean
  /** tags created by the user (also kept when no workout uses them) */
  tags?: string[]
  /** plate calculator: unit of the gym's plates and the bar/plates/collars per unit */
  plateUnit?: 'kg' | 'lb'
  plates?: Partial<Record<'kg' | 'lb', PlateSetup>>
  /** cm; for BMI and waist-to-height */
  height?: number
  /** body fat ranges differ for men and women; also picks the 3D body (a man when unset) */
  sex?: 'male' | 'female'
  /** the first-run questions were answered or skipped */
  onboarded?: boolean
  /** first name for the greeting on the home screen (optional) */
  name?: string
  /** a photo in place of the avatar's head on the profile button and in Friends: a small JPEG, as a data URL (photo.ts) */
  photo?: string
  /** seconds of rest timer after each ticked set; 0 = no timer */
  restSecs?: number
  /** a chime when the rest is over */
  restSound?: boolean
  /** how the 3D body looks: skin, outfit and its colour, hairstyle and hair colour (unset parts follow the body) */
  avatar?: Partial<Avatar>
  /** #rrggbb background of the share image and video */
  shareBg?: string
  /** their shape: a phone story unless it says a post */
  shareSize?: '9:16' | '4:5'
  /** how each muscle is doing (Home, its own screen) and exercises to train next: on unless false */
  bodyState?: boolean
  /** the avatar thins the muscles left untrained for a week or more, or fattens them (isFat): on unless false */
  bodyThin?: boolean
  /** the description and the text for Strava at the end of a workout's summary: shown unless false */
  stravaCards?: boolean
  /** equipment at hand, for the suggested exercises (unset = a full gym; bodyweight is always there) */
  equipment?: string[]
  /** a birthday that fits the age they said ("1997-05-05", zodiac.ts), for the body fat ranges */
  born?: string
  /** their sign of the zodiac */
  sign?: Sign
  /** how long they had trained when they came, 1 to 3: the level the library of routines opens on, until their workouts say more */
  level?: Level
  /** workouts a week they're after */
  goal?: number
}

export const DEFAULT_SETTINGS: Settings = {
  units: 'metric',
  lang: 'en',
  theme: 'system',
  rpe: true,
  stravaWarmups: false,
  keepAwake: true,
  restSecs: 90,
  restSound: true,
}
