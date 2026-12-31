import { lookOf } from '../lib/avatar'
import { label, MUSCLE_LABEL } from '../lib/exercises'
import type { Finale } from '../lib/finale'
import { tr } from '../lib/i18n'
import { fmtSets, MUSCLE_ORDER } from '../lib/muscles'
import { settings } from '../lib/state'
import type { Settings } from '../lib/types'
import { muscleTip } from './body-state-ui'
import { Body3D, type First } from './body3d'

/**
 * The muscles worked, as a 3D body that bulks up where you trained and shrinks where you didn't,
 * plus the list of muscles with their sets. `work` = sets per muscle (main 1, secondary ½).
 */
export function MuscleMap(props: {
  work: Map<string, number>
  lang: Settings['lang']
  list?: boolean
  /** false: only the list (the body is shown elsewhere) */
  body?: boolean
  /** one exercise: `work` is its share per muscle (1 main, ½ secondary) */
  roles?: boolean
  /** the end of a workout: the body grows into it */
  finale?: Finale | null
  /** see Body3D */
  first?: First | null
  photo?: string
}) {
  const { work, lang } = props
  // a man unless Settings → Your body says otherwise, dressed as chosen there
  const look = lookOf(settings.value)
  const rows = MUSCLE_ORDER.filter((m) => (work.get(m) ?? 0) > 0).sort((a, b) => work.get(b)! - work.get(a)!)
  const name = (m: string) => label(MUSCLE_LABEL, m, lang)
  const summary = rows.length
    ? props.roles
      ? tr('Body with {muscles} pumped up', { muscles: rows.filter((m) => work.get(m)! >= 1).map(name).join(', ') })
      : tr('Body pumped up where you trained, most: {muscles}', { muscles: rows.slice(0, 4).map(name).join(', ') })
    : tr('Body with no muscles worked')
  return (
    <div class="muscle-map">
      {props.body !== false && <Body3D work={work} look={look} label={summary} finale={props.finale} first={props.first} photo={props.photo} tip={muscleTip} />}
      {props.list !== false && rows.length > 0 && (
        <ul class="mm-list" aria-label={tr('Sets per muscle')}>
          {rows.map((m) => (
            <li key={m} class="mm-row">
              <span class="grow">{name(m)}</span>
              <span class="muted">{props.roles ? (work.get(m)! >= 1 ? tr('main') : tr('secondary')) : fmtSets(work.get(m)!)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
