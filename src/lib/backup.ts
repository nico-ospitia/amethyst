import { batch } from '@preact/signals'
import * as db from './db'
import { customExercises, getEx, reindex } from './exercises'
import { cleanName } from './friend-data'
import { friendsOn } from './friends'
import { msg, tr } from './i18n'
import { pairFor } from './pairs'
import { readPhoto } from './photo'
import { isSecret } from './secret'
import { body, flush, hasData, markChanged, routines, sessions, settings, updateSettings } from './state'
import type { BodyEntry, Exercise, Routine, Session, Settings } from './types'
import { fmtDuration } from './units'
import { localStamp } from './util'

export interface BackupFile {
  app: 'amethyst'
  version: 1
  exportedAt: number
  settings: Settings
  sessions: Session[]
  routines: Routine[]
  body: BodyEntry[]
  customExercises: Exercise[]
  /** only in those from before accounts: the place that phone had in Friends */
  friends?: FriendsPlace
}
export interface FriendsPlace {
  secret: string
  name: string
}

/** Everything the user created, as saved in backup files and cloud copies. */
export async function backupData(): Promise<BackupFile> {
  await flush()
  return {
    app: 'amethyst',
    version: 1,
    exportedAt: Date.now(),
    settings: settings.value,
    sessions: sessions.value,
    routines: routines.value,
    body: body.value,
    customExercises: customExercises.value,
  }
}

export async function backupJson(): Promise<Blob> {
  return new Blob([JSON.stringify(await backupData())], { type: 'application/json' })
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** One row per set, metric units, dates in the phone's time. weight_of: for two-dumbbell exercises, whether weight_kg is one dumbbell or both. */
export function setsCsv(): Blob {
  const rows = [['date', 'workout', 'exercise', 'strava_name', 'set', 'type', 'weight_kg', 'reps', 'time', 'distance_m', 'rpe', 'set_note', 'exercise_note', 'tags', 'weight_of']]
  const list = [...sessions.value].filter((s) => s.end).sort((a, b) => a.start - b.start)
  for (const s of list) {
    const date = localStamp(s.start).replace('T', ' ')
    for (const e of s.entries) {
      const ex = getEx(e.ex)
      const pair = pairFor(e.ex)
      const of = pair ? `${e.both ? 'both' : 'one'}_${pair}${e.both ? 's' : ''}` : ''
      e.sets.forEach((set, i) => {
        if (!set.done) return
        rows.push([date, s.name, ex.en, ex.st, String(i + 1), set.type, String(set.w ?? ''), String(set.r ?? ''), set.t ? fmtDuration(set.t) : '', String(set.d ?? ''), String(set.rpe ?? ''), set.note ?? '', e.note ?? '', (s.tags ?? []).join('; '), of])
      })
    }
  }
  return new Blob([rows.map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' })
}

/** Save a file: share sheet where supported (iOS home-screen apps), otherwise a download. */
export async function saveFile(blob: Blob, name: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], name, { type: blob.type })
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (nav.canShare?.({ files: [file] }) && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
    try {
      await nav.share({ files: [file], title: name })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}

/** What the copy had or, keeping what's on the phone, what was new of it. */
export interface ImportResult {
  sessions: number
  routines: number
  body: number
  exercises: number
  /** the copy is from before accounts and has a place in Friends, and this phone isn't anybody there yet */
  friends?: FriendsPlace
}

const NOT_A_BACKUP = msg('This is not an Amethyst backup file.')

export async function importBackup(file: File): Promise<ImportResult> {
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error(tr(NOT_A_BACKUP))
  }
  return importBackupData(data)
}

/**
 * Merge a backup into the current data. Items with the same id are replaced by the backup's copy, except a workout
 * that was still in progress when the backup was made: the one on this phone has everything logged since then.
 * `keep`: what's on this phone stays as it is, its settings too, and only what it doesn't have comes.
 */
export async function importBackupData(raw: unknown, keep = false): Promise<ImportResult> {
  const data = (raw ?? {}) as Partial<BackupFile>
  if (data.app !== 'amethyst' || !Array.isArray(data.sessions)) throw new Error(tr(NOT_A_BACKUP))
  const used = keep && hasData()
  const merge = <T extends { id: string }>(cur: T[], inc: T[] = []) => {
    const m = new Map(cur.map((x) => [x.id, x]))
    for (const x of inc) if (x && typeof x.id === 'string' && !(keep && m.has(x.id))) m.set(x.id, x)
    return [...m.values()]
  }
  const here = new Set(sessions.value.map((x) => x.id))
  const s = merge(
    sessions.value,
    data.sessions.filter((x) => x?.end || !here.has(x?.id)),
  )
  const r = merge(routines.value, data.routines)
  const b = merge(body.value, data.body)
  const x = merge(customExercises.value, data.customExercises)
  const count = (inc: unknown[] | undefined, all: unknown[], before: unknown[]) => (keep ? all.length - before.length : (inc?.length ?? 0))
  const came = {
    sessions: count(data.sessions, s, sessions.value),
    routines: count(data.routines, r, routines.value),
    body: count(data.body, b, body.value),
    exercises: count(data.customExercises, x, customExercises.value),
  }
  await Promise.all([db.putMany('sessions', s), db.putMany('routines', r), db.putMany('body', b), db.putMany('exercises', x)])
  x.forEach(reindex)
  batch(() => {
    sessions.value = s
    routines.value = r
    body.value = b
    customExercises.value = x
  })
  if (data.settings)
    await updateSettings({
      ...data.settings,
      ...(used && settings.value),
      lastBackup: settings.value.lastBackup,
      photo: (used && settings.value.photo) || (readPhoto(data.settings.photo) ?? settings.value.photo),
    })
  markChanged()
  const was = data.friends
  return {
    ...(isSecret(was?.secret) && !friendsOn.value ? { friends: { secret: was.secret, name: cleanName(was.name) || '?' } } : {}),
    ...came,
  }
}
