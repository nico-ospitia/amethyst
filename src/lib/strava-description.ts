import { exName } from './exercises'
import { tr } from './i18n'
import { PAIR_LABEL, pairFor } from './pairs'
import { isWorking, RECORD_LABEL, type RecordKind, sessionTotals } from './stats'
import type { Exercise, Session, SetEntry, Settings } from './types'
import { distUnit, fmtDuration, fmtWeight, kgTo, metersTo, weightUnit } from './units'
import { fmtLength, plural, workoutName } from './util'

/*
 * The text for the description of the Strava activity: what was done, set by set, in the app's language.
 * Unlike the import text (strava.ts), it is for people to read: warm-ups and working sets told apart,
 * drop sets and sets to failure, RPE and an overall effort, records, notes and per-dumbbell weights.
 *
 *   Push day · 1 h 5 min · 12 sets · 6,240 kg lifted
 *   Effort: average RPE 8.5, hardest 10 · 1 set to failure
 *   🏆 New records: 2
 *
 *   Barbell Bench Press
 *   Warm-up: 40 kg × 10
 *   Set 1: 60 kg × 8 · RPE 8 · 🏆 Heaviest
 */

export interface DescriptionOpts {
  getEx: (id: string) => Exercise
  units: Settings['units']
  lang: Settings['lang']
  /** sets that were records when they were done (recordSets over the whole history) */
  records: Map<string, RecordKind[]>
  /** "That's the weight of 2 Harambes" */
  equivalent?: string
  appUrl?: string
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

/** A, B, C… for the supersets in order (as in workout.ts, without its app state) */
const supersetLetter = (entries: { ss?: string }[], ss: string) => String.fromCharCode(65 + Math.max(0, [...new Set(entries.filter((e) => e.ss).map((e) => e.ss))].indexOf(ss)))

/** "60 kg × 8", "12 reps +10 kg", "0:45", "400 m in 1:45" */
function what(s: SetEntry, ex: Exercise, u: Settings['units']): string {
  const w = s.w ? `${fmtWeight(s.w, u)} ${weightUnit(u)}` : ''
  const reps = s.r != null ? tr('{n} reps', { n: s.r }) : ''
  switch (ex.t) {
    case 'wr':
      return w && s.r != null ? `${w} × ${s.r}` : reps || w
    case 'reps':
      return [reps, s.w ? `+${w}` : ''].filter(Boolean).join(' ')
    case 'assist':
      return [reps, s.w ? tr('{weight} assistance', { weight: w }) : ''].filter(Boolean).join(', ')
    case 'time':
      return [s.t != null ? fmtDuration(s.t) : '', s.w ? `+${w}` : ''].filter(Boolean).join(' ')
    case 'dist': {
      const d = s.d != null ? `${metersTo(s.d, u, 'dist')} ${distUnit(u, 'dist')}` : ''
      const t = s.t != null ? fmtDuration(s.t) : ''
      return d && t ? tr('{distance} in {time}', { distance: d, time: t }) : d || t
    }
    case 'wdist':
      return [w, s.d != null ? `${metersTo(s.d, u, 'wdist')} ${distUnit(u, 'wdist')}` : '', s.t != null ? fmtDuration(s.t) : ''].filter(Boolean).join(' · ')
  }
}

export function stravaDescription(s: Session, o: DescriptionOpts): string {
  const u = o.units
  const t = sessionTotals(s)
  const working = s.entries.flatMap((e) => e.sets.filter(isWorking))
  const out: string[] = []

  const vol = t.volume > 0 ? tr('{volume} lifted', { volume: `${Math.round(kgTo(t.volume, u)).toLocaleString('en-US')} ${weightUnit(u)}` }) : ''
  out.push([workoutName(s.name), fmtLength(t.duration), plural(t.sets, 'set'), vol].filter(Boolean).join(' · '))

  // how hard it was: RPE over the working sets, and sets taken to failure
  const rpes = working.map((x) => x.rpe).filter((v): v is number => !!v)
  const fails = working.filter((x) => x.type === 'f').length
  const effort: string[] = []
  if (rpes.length) {
    const avg = Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10
    effort.push(tr('average RPE {avg}, hardest {max}', { avg, max: Math.max(...rpes) }))
  }
  if (fails) effort.push(fails === 1 ? tr('1 set to failure') : tr('{n} sets to failure', { n: fails }))
  if (effort.length) out.push(`${tr('Effort')}: ${effort.join(' · ')}`)

  const recs = working.filter((x) => o.records.has(x.id)).length
  if (recs) out.push(`🏆 ${tr('New records')}: ${recs}`)

  for (const e of s.entries) {
    const done = e.sets.filter((x) => x.done)
    if (!done.length) continue
    const ex = o.getEx(e.ex)
    const pair = pairFor(e.ex)
    const head = [exName(ex, o.lang)]
    if (pair) head.push(tr(e.both ? PAIR_LABEL[pair].both : PAIR_LABEL[pair].one).toLowerCase())
    if (e.ss) head.push(tr('superset {letter}', { letter: supersetLetter(s.entries, e.ss) }))
    const lines = [head.join(' · ')]
    let n = 0
    for (const x of done) {
      const label = x.type === 'w' ? tr('Warm-up') : tr('Set {n}', { n: ++n })
      const extra: string[] = []
      if (x.type === 'd') extra.push(tr('Drop set').toLowerCase())
      if (x.type === 'f') extra.push(tr('To failure').toLowerCase())
      if (x.rpe) extra.push(`RPE ${x.rpe}`)
      const rec = o.records.get(x.id)
      if (rec) extra.push(`🏆 ${rec.map((k) => tr(RECORD_LABEL[k])).join(', ')}`)
      if (x.note) extra.push(`“${oneLine(x.note)}”`)
      lines.push([`${label}: ${what(x, ex, u)}`, ...extra].join(' · '))
    }
    if (e.note) lines.push(`${tr('Note')}: ${oneLine(e.note)}`)
    out.push('', ...lines)
  }

  const end: string[] = []
  if (s.note) end.push(`${tr('Note')}: ${oneLine(s.note)}`)
  if (o.equivalent) end.push(`${o.equivalent}.`)
  if (o.appUrl) end.push(tr('Logged with Amethyst · {url}', { url: o.appUrl }))
  if (end.length) out.push('', ...end)
  return out.join('\n')
}
