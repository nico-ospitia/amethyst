import { signal } from '@preact/signals'
import { tr } from './i18n'

/**
 * The rest between sets. It only counts down: nothing waits for it, so it can be skipped, ignored
 * or turned off (Settings → Workout). It starts when a set is ticked and clears itself shortly after it runs out.
 */
export interface Rest {
  /** ms timestamps */
  start: number
  end: number
  /** the set whose tick started it: unticking that set cancels the rest */
  setId?: string
  /** ran out: shown for a moment, then cleared */
  over?: boolean
}

export const rest = signal<Rest | null>(null)

/** Seconds of rest after each set; 0 = no timer. */
export const REST_CHOICES = [0, 60, 90, 120, 180] as const
export const DEFAULT_REST = 90
export const restLabel = (secs: number) => (secs ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : tr('Off'))

/** How long "Rest over" stays up before the timer clears itself. */
export const OVER_MS = 6000
/** A rest that ran out this long ago (phone locked, app in the background) ends without a sound. */
const LATE_MS = 5000

let endTimer: ReturnType<typeof setTimeout> | undefined
let clearTimer: ReturnType<typeof setTimeout> | undefined
let soundOn: () => boolean = () => true
let audio: AudioContext | undefined

function clearTimers() {
  clearTimeout(endTimer)
  clearTimeout(clearTimer)
}

/**
 * An iPhone only lets a page make sound after a tap, so the audio is opened while a set is being ticked.
 * "ambient": the chime mixes with the music you're listening to instead of stopping it, and follows the silent switch.
 */
export function primeRestSound() {
  if (typeof window === 'undefined') return
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    if (nav.audioSession) nav.audioSession.type = 'ambient'
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    audio ??= new AC()
    if (audio.state === 'suspended') void audio.resume()
  } catch {
    /* this browser can't play sound: the timer still works */
  }
}

/** Two short, soft notes. */
function chime() {
  const ctx = audio
  if (!ctx || ctx.state !== 'running') return
  const t0 = ctx.currentTime + 0.02
  ;[880, 1318.5].forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = freq
    const t = t0 + i * 0.17
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.28, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6)
    osc.connect(gain).connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.65)
  })
}

function schedule() {
  clearTimers()
  const r = rest.value
  if (!r || r.over) return
  endTimer = setTimeout(
    () => {
      rest.value = { ...r, over: true }
      if (Date.now() - r.end < LATE_MS) {
        if (soundOn()) chime()
        if (typeof navigator !== 'undefined') navigator.vibrate?.([180, 90, 180])
      }
      clearTimer = setTimeout(() => (rest.value = null), OVER_MS)
    },
    Math.max(0, r.end - Date.now()),
  )
}

/** Starts (or restarts) a rest of `secs` seconds. Call it from the tap that ticked the set. */
export function startRest(secs: number, opts: { setId?: string; sound?: () => boolean } = {}) {
  if (opts.sound) soundOn = opts.sound
  if (soundOn()) primeRestSound()
  const now = Date.now()
  rest.value = { start: now, end: now + secs * 1000, setId: opts.setId }
  schedule()
}

/** Adds seconds to the rest in progress (or takes them away, with a negative number); at zero it just ends. */
export function addRest(secs: number) {
  const r = rest.value
  if (!r || r.over) return
  const end = r.end + secs * 1000
  if (end <= Date.now()) return stopRest()
  rest.value = { ...r, end }
  schedule()
}

/** A new length for the rest in progress, counted from when it started. */
export function setRestLength(secs: number) {
  const r = rest.value
  if (!r || r.over) return
  const end = r.start + secs * 1000
  if (end <= Date.now()) return stopRest()
  rest.value = { ...r, end }
  schedule()
}

export function stopRest() {
  clearTimers()
  rest.value = null
}

/** Whole seconds left, rounded up (0 once over). */
export const restLeft = (r: Rest, now = Date.now()) => Math.max(0, Math.ceil((r.end - now) / 1000))

/** Share of the rest still to go, 1 → 0. */
export const restShare = (r: Rest, now = Date.now()) => (r.over ? 0 : Math.min(1, Math.max(0, (r.end - now) / Math.max(1, r.end - r.start))))
