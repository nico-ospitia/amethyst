import { batch } from '@preact/signals'
import * as db from './db'
import { customExercises, reindex } from './exercises'
import { readPhoto } from './photo'
import { body, flush, hasData, markChanged, routines, sessions, settings, updateSettings } from './state'
import type { BodyEntry, Exercise, Routine, Session, Settings } from './types'

/*
 * The copies of everything the person made: what goes in one, and what a phone takes from it when it gets into the
 * account that keeps them (cloud.ts).
 */
export interface Backup {
  app: 'amethyst'
  version: 1
  exportedAt: number
  settings: Settings
  sessions: Session[]
  routines: Routine[]
  body: BodyEntry[]
  customExercises: Exercise[]
}

/** Everything on this phone, as it is now. */
export async function backupData(): Promise<Backup> {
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

/** What was new of a copy. */
export interface ImportResult {
  sessions: number
  routines: number
  body: number
  exercises: number
}

/** Takes from a copy what this phone doesn't have. What's on it stays as it is, its settings too. */
export async function importBackupData(raw: unknown): Promise<ImportResult> {
  const data = (raw ?? {}) as Partial<Backup>
  if (data.app !== 'amethyst' || !Array.isArray(data.sessions)) throw new Error('not a copy')
  const used = hasData()
  const merge = <T extends { id: string }>(cur: T[], inc: T[] = []) => {
    const m = new Map(cur.map((x) => [x.id, x]))
    for (const x of inc) if (x && typeof x.id === 'string' && !m.has(x.id)) m.set(x.id, x)
    return [...m.values()]
  }
  const s = merge(sessions.value, data.sessions)
  const r = merge(routines.value, data.routines)
  const b = merge(body.value, data.body)
  const x = merge(customExercises.value, data.customExercises)
  const came = {
    sessions: s.length - sessions.value.length,
    routines: r.length - routines.value.length,
    body: b.length - body.value.length,
    exercises: x.length - customExercises.value.length,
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
      photo: (used && settings.value.photo) || (readPhoto(data.settings.photo) ?? settings.value.photo),
    })
  markChanged()
  return came
}
