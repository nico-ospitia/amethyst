import type { Exercise, Session, Settings, SetEntry } from './types'
import { distUnit, fmtDuration, fmtWeight, metersTo, weightUnit } from './units'

/**
 * Text for Strava's "Import → Text" in the strength log.
 * One block per exercise: Strava's exact exercise name, then one line per set, e.g.
 *
 *   Barbell Bench Press
 *   Set 1: 10 reps, 60 kg
 *   Set 2: 8 reps, 65 kg
 */
export interface StravaExport {
  text: string
  /** exercises Strava doesn't have, exported under the closest Strava exercise */
  mapped: { name: string; strava: string }[]
}

function setLine(i: number, s: SetEntry, ex: Exercise, u: Settings['units']): string | null {
  const wu = weightUnit(u)
  const w = s.w ? `${fmtWeight(s.w, u)} ${wu}` : ''
  const parts: string[] = []
  switch (ex.t) {
    case 'wr':
      if (!s.r) return null
      parts.push(`${s.r} reps`, w || 'bodyweight')
      break
    case 'reps':
      if (!s.r) return null
      parts.push(`${s.r} reps`, s.w ? `+${w}` : 'bodyweight')
      break
    case 'assist':
      if (!s.r) return null
      parts.push(`${s.r} reps`, s.w ? `${w} assistance` : 'bodyweight')
      break
    case 'time':
      if (!s.t) return null
      parts.push(`${fmtDuration(s.t)}${s.t < 60 ? ' sec' : ''}`)
      if (s.w) parts.push(w)
      break
    case 'dist':
      if (!s.d && !s.t) return null
      if (s.d) parts.push(`${metersTo(s.d, u, ex.t)} ${distUnit(u, ex.t)}`)
      if (s.t) parts.push(fmtDuration(s.t))
      break
    case 'wdist':
      if (!s.d && !s.t) return null
      if (s.d) parts.push(`${metersTo(s.d, u, ex.t)} ${distUnit(u, ex.t)}`)
      if (s.t) parts.push(fmtDuration(s.t))
      if (s.w) parts.push(w)
      break
  }
  return `Set ${i}: ${parts.join(', ')}`
}

export function stravaExport(
  session: Session,
  getEx: (id: string) => Exercise,
  opts: { units: Settings['units']; warmups: boolean; notes?: boolean },
): StravaExport {
  const blocks: string[] = []
  const mapped = new Map<string, string>()
  // merge repeated entries of the same exercise into one block, keeping first-seen order
  const order: string[] = []
  const sets = new Map<string, SetEntry[]>()
  const notes = new Map<string, string[]>()
  for (const e of session.entries) {
    const done = e.sets.filter((s) => s.done && (opts.warmups || s.type !== 'w'))
    if (!done.length) continue
    if (!sets.has(e.ex)) {
      order.push(e.ex)
      sets.set(e.ex, [])
      notes.set(e.ex, [])
    }
    sets.get(e.ex)!.push(...done)
    if (e.note) notes.get(e.ex)!.push(e.note.replace(/\s+/g, ' ').trim())
  }
  for (const id of order) {
    const ex = getEx(id)
    const lines: string[] = []
    let n = 0
    for (const s of sets.get(id)!) {
      const line = setLine(n + 1, s, ex, opts.units)
      if (line) {
        n++
        lines.push(opts.notes && s.note ? `${line} (${s.note.replace(/\s+/g, ' ').trim()})` : line)
      }
    }
    if (!lines.length) continue
    if (!ex.sx) mapped.set(ex.en, ex.st)
    const head = opts.notes && notes.get(id)!.length ? `${ex.st} (${notes.get(id)!.join('; ')})` : ex.st
    blocks.push([head, ...lines].join('\n'))
  }
  return { text: blocks.join('\n\n'), mapped: [...mapped].map(([name, strava]) => ({ name, strava })) }
}
