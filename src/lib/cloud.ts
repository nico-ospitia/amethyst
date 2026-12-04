import { effect, signal } from '@preact/signals'
import { backupData, type BackupFile, importBackupData, type ImportResult } from './backup'
import { CLOUD_API_KEY, CLOUD_URL } from './cloud-config'
import { generateKey } from './cloud-key'
import * as db from './db'
import { tr } from './i18n'
import { dataVersion } from './state'

/**
 * Cloud backup: after every change to saved data (finishing a workout, editing history, routines,
 * body stats, settings) a full copy of the backup file is uploaded to the Supabase project in
 * cloud-config.ts. Copies are protected by a backup key that only this phone (and the person) knows.
 * Uploads that fail (no signal at the gym) are retried later, also after the app restarts.
 */
export interface CloudState {
  key?: string
  /** when the last copy was saved */
  lastUpload?: number
  /** workouts in the last saved copy */
  lastWorkouts?: number
  /** changes not uploaded yet */
  dirty?: boolean
  /** last time the app checked the backup (keeps a free project from being paused for inactivity) */
  lastCheck?: number
}

export interface CloudCopy {
  id: number
  created_at: string
  workouts: number
  last_workout: string | null
  bytes: number
}

/** off: no key on this phone · idle: up to date or about to upload · waiting: offline, retrying · error: needs attention */
export type CloudStatus = 'off' | 'idle' | 'uploading' | 'waiting' | 'error'

export const cloud = signal<CloudState>({})
export const cloudStatus = signal<CloudStatus>('off')
export const cloudMessage = signal('')

export type CloudErrorCode = 'offline' | 'unavailable' | 'wrong_key' | 'bad_key' | 'too_big' | 'server'
export class CloudError extends Error {
  constructor(
    public code: CloudErrorCode,
    message: string,
  ) {
    super(message)
  }
}

export const cloudErrorText = (e: unknown) => (e instanceof CloudError ? e.message : tr('Something went wrong. Try again.'))

// ------------------------------------------------------------------ API
async function rpc<T>(fn: string, args: Record<string, unknown>, timeoutMs = 45_000): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new CloudError('offline', tr("You're offline. It will back up when you're online."))
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(`${CLOUD_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: CLOUD_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: ctl.signal,
      cache: 'no-store',
    })
  } catch {
    // no connection after all, a timeout, or the server is unreachable
    throw new CloudError('offline', tr("Can't reach the backup server right now. It will try again."))
  } finally {
    clearTimeout(timer)
  }
  const text = await res.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    /* not JSON */
  }
  if (res.ok) return body as T
  const code = (body as { message?: string } | null)?.message ?? ''
  if (code === 'wrong_key') throw new CloudError('wrong_key', tr("This backup key doesn't match your cloud backup."))
  if (code === 'bad_key') throw new CloudError('bad_key', tr("That doesn't look like a backup key."))
  if (code === 'too_big' || res.status === 413) throw new CloudError('too_big', tr('Your data is too big for a cloud copy. Save a backup file instead.'))
  if (res.status >= 500)
    throw new CloudError('unavailable', tr('The backup server is not answering. If Supabase paused the project, open supabase.com and resume it.'))
  throw new CloudError('server', tr('The backup server refused the copy ({detail}).', { detail: `${res.status}${code ? `: ${code}` : ''}` }))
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

async function save(key: string, data: BackupFile) {
  const sum = summary(data)
  await rpc('amethyst_backup_save', { p_key: key, p_data: data, p_workouts: sum.workouts, p_last_workout: sum.last })
  return sum
}

export async function listCopies(key: string): Promise<{ claimed: boolean; copies: CloudCopy[] }> {
  return rpc('amethyst_backup_list', { p_key: key })
}

// ------------------------------------------------------------------ local state
async function persist(patch: Partial<CloudState>) {
  cloud.value = { ...cloud.value, ...patch }
  await db.setKV('cloud', cloud.value)
}

let debounce: ReturnType<typeof setTimeout> | undefined
let retry: ReturnType<typeof setTimeout> | undefined
let failures = 0
let inflight: Promise<void> | null = null
/** someone asked to upload even without changes (the Back up now button) */
let pendingForce = false
/** data changed while uploading: go again */
let rerun = false
/** the cloud refused this phone's key: stop trying until the person reconnects */
let keyRejected = false

function schedule(ms: number) {
  clearTimeout(debounce)
  debounce = setTimeout(() => void backUpNow(), ms)
}

function stopTimers() {
  clearTimeout(debounce)
  clearTimeout(retry)
}

/** Upload a copy now if there are changes (or always, with force). Resolves when done or failed. */
export function backUpNow(force = false): Promise<void> {
  if (!cloud.peek().key || keyRejected) return Promise.resolve()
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
    } while (rerun && cloud.peek().key && cloudStatus.peek() === 'idle')
  })().finally(() => (inflight = null))
  return inflight
}

const rejectedText = () => tr("This phone's backup key no longer matches your cloud backup. Turn cloud backup off, then connect again with your key.")

async function upload(forced: boolean) {
  const key = cloud.peek().key
  if (!key) return
  clearTimeout(retry)
  const version = dataVersion.peek()
  const data = await backupData()
  const sum = summary(data)
  // a phone that was emptied must not become the newest copy by itself
  if (!forced && sum.workouts === 0 && (cloud.peek().lastWorkouts ?? 0) > 0) {
    cloudStatus.value = 'idle'
    await persist({ dirty: false })
    return
  }
  cloudStatus.value = 'uploading'
  try {
    await save(key, data)
    failures = 0
    cloudMessage.value = ''
    cloudStatus.value = 'idle'
    const changedMeanwhile = dataVersion.peek() !== version
    await persist({ lastUpload: Date.now(), lastWorkouts: sum.workouts, lastCheck: Date.now(), dirty: changedMeanwhile })
    if (changedMeanwhile) rerun = true
  } catch (e) {
    const err = e instanceof CloudError ? e : new CloudError('server', tr('Backup failed.'))
    cloudMessage.value = err.message
    if (err.code === 'wrong_key' || err.code === 'bad_key') {
      keyRejected = true
      cloudMessage.value = rejectedText()
      cloudStatus.value = 'error'
      return
    }
    cloudStatus.value = err.code === 'offline' ? 'waiting' : 'error'
    failures++
    const delays = [15_000, 60_000, 180_000, 600_000]
    retry = setTimeout(() => void backUpNow(), delays[Math.min(failures, delays.length) - 1])
  }
}

async function markDirty() {
  if (!cloud.peek().key) return
  if (!cloud.peek().dirty) await persist({ dirty: true })
  if (!keyRejected) schedule(1500)
}

function connected() {
  failures = 0
  keyRejected = false
  cloudMessage.value = ''
  cloudStatus.value = 'idle'
}

// ------------------------------------------------------------------ actions
/** Create a key and save the first copy. `taken` when the cloud backup already belongs to another key. */
export async function turnOn(): Promise<{ key: string } | { taken: true }> {
  const key = generateKey()
  let sum: { workouts: number }
  try {
    sum = await save(key, await backupData())
  } catch (e) {
    if (e instanceof CloudError && e.code === 'wrong_key') return { taken: true }
    throw e
  }
  connected()
  await persist({ key, lastUpload: Date.now(), lastWorkouts: sum.workouts, lastCheck: Date.now(), dirty: false })
  return { key }
}

/** Use an existing key on this phone without restoring (the cloud has no copies yet). */
export async function useKey(key: string): Promise<void> {
  connected()
  await persist({ key, dirty: true, lastUpload: undefined, lastWorkouts: undefined })
  await backUpNow(true)
}

/** Add a cloud copy to this phone's data and keep backing up with that key. */
export async function restoreCopy(key: string, id: number | null): Promise<ImportResult & { workouts: number }> {
  const copy = await rpc<{ id: number; created_at: string; workouts: number; data: unknown } | null>('amethyst_backup_get', { p_key: key, p_id: id })
  if (!copy) throw new CloudError('server', tr('That copy is no longer in the cloud.'))
  const result = await importBackupData(copy.data)
  connected()
  await persist({ key, lastUpload: Date.parse(copy.created_at), lastWorkouts: copy.workouts, lastCheck: Date.now(), dirty: true })
  schedule(1500) // the merged data becomes the newest copy
  return { ...result, workouts: copy.workouts }
}

/** Stop backing up this phone; optionally delete every cloud copy first. */
export async function turnOff(deleteCopies: boolean): Promise<void> {
  const key = cloud.peek().key
  if (deleteCopies && key) await rpc('amethyst_backup_delete_all', { p_key: key })
  resetCloud()
  await db.setKV('cloud', {})
}

/** Forget the cloud state in memory (after the local data was erased). */
export function resetCloud(): void {
  stopTimers()
  failures = 0
  keyRejected = false
  pendingForce = false
  cloud.value = {}
  cloudMessage.value = ''
  cloudStatus.value = 'off'
}

// ------------------------------------------------------------------ start
let started = false
export async function startCloud(): Promise<void> {
  if (started) return
  started = true
  const st = (await db.getKV<CloudState>('cloud')) ?? {}
  cloud.value = st
  cloudStatus.value = st.key ? 'idle' : 'off'
  // every change to saved data → upload shortly after (dataVersion starts at 0 for this launch)
  effect(() => {
    if (dataVersion.value > 0) void markDirty()
  })
  addEventListener('online', () => {
    if (cloud.peek().key && cloud.peek().dirty) schedule(500)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && cloud.peek().key && cloud.peek().dirty) schedule(1000)
  })
  if (!st.key) return
  if (st.dirty) schedule(2000)
  else if (!st.lastCheck || Date.now() - st.lastCheck > 6 * 3_600_000) void check()
}

/** Light request when the app opens: confirms the key still works and counts as activity for the project. */
async function check() {
  const key = cloud.peek().key
  if (!key) return
  try {
    await listCopies(key)
    await persist({ lastCheck: Date.now() })
  } catch (e) {
    if (e instanceof CloudError && e.code === 'wrong_key') {
      keyRejected = true
      cloudMessage.value = rejectedText()
      cloudStatus.value = 'error'
    }
  }
}
