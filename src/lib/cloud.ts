import { effect, signal } from '@preact/signals'
import { accountCall } from './account'
import { backupData, type BackupFile, importBackupData, type ImportResult } from './backup'
import * as db from './db'
import { tr } from './i18n'
import { account, activeSession, dataVersion, hasData } from './state'
import { RpcError } from './supabase'

/**
 * Cloud backup: after every change to saved data (finishing a workout, editing history, routines, body stats, settings)
 * a full copy of the backup file goes to the account (supabase/accounts.sql), where another phone finds it. Uploads that
 * fail (no signal at the gym) are retried later, also after the app restarts.
 */
export interface CloudState {
  /** the backup key of before accounts, until its copies are in the account (enter.ts) */
  key?: string
  /** the account may have something that this phone doesn't: until it's here nothing is saved, as it would look like the newest */
  behind?: boolean
  /** the last copy that was saved from here or taken: when, with how many workouts, and which one */
  lastUpload?: number
  lastWorkouts?: number
  lastId?: number
  /** changes not uploaded yet */
  dirty?: boolean
}

export interface CloudCopy {
  id: number
  created_at: string
  workouts: number
  last_workout: string | null
  bytes: number
}

/** idle: up to date or about to upload · waiting: offline, retrying · error: needs attention */
export type CloudStatus = 'idle' | 'uploading' | 'waiting' | 'error'

export const cloud = signal<CloudState>({})
export const cloudStatus = signal<CloudStatus>('idle')
export const cloudMessage = signal('')

export function cloudErrorText(e: unknown): string {
  if (!(e instanceof RpcError)) return tr('Something went wrong. Try again.')
  const { kind, code, status } = e
  if (kind === 'offline') return tr("You're offline. It will back up when you're online.")
  if (kind === 'unreachable' || status >= 500) return tr("Can't reach the backup server right now. It will try again.")
  if (code === 'unknown_secret') return tr('This phone is no longer in your account. Log in again.')
  if (code === 'too_big' || status === 413) return tr('Your data is too big for a cloud copy. Save a backup file instead.')
  if (code === 'full') return tr("There's no more room for copies right now. Save a backup file too.")
  return tr('The backup server refused the copy ({detail}).', { detail: `${status}${code ? `: ${code}` : ''}` })
}

function summary(data: BackupFile) {
  let workouts = 0
  let last = 0
  for (const s of data.sessions)
    if (s.end) {
      workouts++
      last = Math.max(last, s.end)
    }
  return { workouts, last: last ? new Date(last).toISOString() : null }
}

/** The account's copies, newest first. */
export const listCopies = (): Promise<CloudCopy[]> => accountCall('copy_list')
const getCopy = (id: number): Promise<{ workouts: number; data: unknown } | null> => accountCall('copy_get', { p_id: id })

// ------------------------------------------------------------------ local state
export async function saveCloud(patch: Partial<CloudState>): Promise<void> {
  cloud.value = { ...cloud.value, ...patch }
  await db.setKV('cloud', cloud.value)
}

/** Whether what's on this phone can be saved now: it's in its account, and it has what the account had. */
const allowed = () => !!account.peek().secret && !account.peek().whose && !cloud.peek().behind

let debounce: ReturnType<typeof setTimeout> | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let failures = 0
let inflight: Promise<void> | null = null
/** someone asked to upload even without changes (the Back up now button) */
let pendingForce = false
/** data changed while uploading: go again */
let rerun = false

function schedule(ms: number) {
  clearTimeout(debounce)
  debounce = setTimeout(() => void backUpNow(), ms)
}

/** Upload a copy now if there are changes (or always, with force). Resolves when done or failed. */
export function backUpNow(force = false): Promise<void> {
  if (!allowed()) return Promise.resolve()
  if (force) pendingForce = true
  if (inflight) {
    rerun = true
    return inflight
  }
  inflight = (async () => {
    do {
      rerun = false
      const forced = pendingForce
      pendingForce = false
      if (forced || cloud.peek().dirty) await upload(forced)
    } while (rerun && allowed() && cloudStatus.peek() === 'idle')
  })().finally(() => (inflight = null))
  return inflight
}

async function upload(forced: boolean) {
  const { secret } = account.peek()
  clearTimeout(retry)
  const version = dataVersion.peek()
  const data = await backupData()
  const sum = summary(data)
  // a phone that was emptied must not become the newest copy by itself
  if (!forced && sum.workouts === 0 && (cloud.peek().lastWorkouts ?? 0) > 0) {
    cloudStatus.value = 'idle'
    await saveCloud({ dirty: false })
    return
  }
  cloudStatus.value = 'uploading'
  try {
    const { id } = await accountCall<{ id: number }>('copy_save', { p_data: data, p_workouts: sum.workouts, p_last_workout: sum.last })
    // logged out meanwhile: it's no longer this phone's business
    if (account.peek().secret !== secret) return
    failures = 0
    cloudMessage.value = ''
    cloudStatus.value = 'idle'
    const changedMeanwhile = dataVersion.peek() !== version
    await saveCloud({ lastUpload: Date.now(), lastWorkouts: sum.workouts, lastId: id, dirty: changedMeanwhile })
    if (changedMeanwhile) rerun = true
  } catch (e) {
    if (account.peek().secret !== secret) return void (cloudStatus.value = 'idle')
    couldNot(e)
    failures++
    const delays = [15_000, 60_000, 180_000, 600_000]
    retry = setTimeout(() => void backUpNow(), delays[Math.min(failures, delays.length) - 1])
  }
}

async function markDirty() {
  if (!cloud.peek().dirty) await saveCloud({ dirty: true })
  schedule(1500)
}

/** Says why there's no copy. */
export function couldNot(e: unknown): void {
  cloudMessage.value = cloudErrorText(e)
  cloudStatus.value = e instanceof RpcError && e.kind !== 'refused' ? 'waiting' : 'error'
}

// ------------------------------------------------------------------ actions
/** This phone has just got into an account. */
export async function openCloud(): Promise<void> {
  failures = 0
  cloudMessage.value = ''
  cloudStatus.value = 'idle'
  await saveCloud({ behind: true, dirty: true })
}

/** Forget it all: this phone leaves its account. */
export async function resetCloud(): Promise<void> {
  clearTimeout(debounce)
  clearTimeout(retry)
  failures = 0
  pendingForce = false
  cloudMessage.value = ''
  cloudStatus.value = 'idle'
  cloud.value = {}
  await db.setKV('cloud', {})
}

/** Brings what the account has and this phone doesn't, from its newest copy. What's here stays as it is. */
export async function catchUp(): Promise<ImportResult | undefined> {
  const { secret } = account.peek()
  const [newest] = await listCopies()
  // (its own last one: another phone hasn't saved anything since)
  const copy = newest && newest.id !== cloud.peek().lastId ? await getCopy(newest.id) : null
  if (account.peek().secret !== secret) return undefined
  cloudStatus.value = 'idle'
  const came = copy ? await importBackupData(copy.data, true) : undefined
  await saveCloud({ behind: false, ...(copy && { lastUpload: Date.parse(newest.created_at), lastWorkouts: newest.workouts, lastId: newest.id }) })
  return came
}

/** Adds one of the account's copies to this phone's data: what's in both, as it was then. Null when it's no longer there. */
export async function restoreCopy(id: number): Promise<ImportResult | null> {
  const copy = await getCopy(id)
  return copy && importBackupData(copy.data)
}

/** Whether nothing would be lost if this phone was emptied, after saving what wasn't. */
export async function allSaved(): Promise<boolean> {
  if (!allowed()) return !hasData()
  // (a workout in progress goes in the copies, but it doesn't make new ones)
  if (cloud.peek().dirty || activeSession.peek()) {
    await backUpNow(true)
    return cloudStatus.peek() === 'idle' && !cloud.peek().dirty
  }
  return true
}

// ------------------------------------------------------------------ start
let started = false
export async function startCloud(): Promise<void> {
  if (started) return
  started = true
  cloud.value = (await db.getKV<CloudState>('cloud')) ?? {}
  // every change to saved data → upload shortly after (dataVersion starts at 0 for this launch)
  effect(() => {
    if (dataVersion.value > 0) void markDirty()
  })
  const wake = (ms: number) => cloud.peek().dirty && schedule(ms)
  addEventListener('online', () => wake(500))
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && wake(1000))
  wake(2000)
}
