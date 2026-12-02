import { useState } from 'preact/hooks'
import type { Sex } from '../lib/body3d'
import { label, MUSCLE_LABEL } from '../lib/exercises'
import { fmtSets, MUSCLE_ORDER } from '../lib/muscles'
import { settings } from '../lib/state'
import type { Settings } from '../lib/types'
import { Body3D } from './body3d'
import { Segmented } from './ui'

const SEXES: { value: Sex; label: string }[] = [
  { value: 'm', label: 'Man' },
  { value: 'f', label: 'Woman' },
]

/**
 * The muscles worked, as a 3D body that bulks up where you trained and shrinks where you didn't,
 * plus the list of muscles with their sets. `work` = sets per muscle (main 1, secondary ½).
 */
export function MuscleMap(props: {
  work: Map<string, number>
  lang: Settings['lang']
  list?: boolean
  /** one exercise: `work` is its share per muscle (1 main, ½ secondary) */
  roles?: boolean
}) {
  const { work, lang } = props
  const [sex, setSex] = useState<Sex>(settings.value.sex === 'female' ? 'f' : 'm')
  const rows = MUSCLE_ORDER.filter((m) => (work.get(m) ?? 0) > 0).sort((a, b) => work.get(b)! - work.get(a)!)
  const name = (m: string) => label(MUSCLE_LABEL, m, lang)
  const summary = rows.length
    ? props.roles
      ? `Body with ${rows.filter((m) => work.get(m)! >= 1).map(name).join(', ')} pumped up`
      : `Body pumped up where you trained, most: ${rows.slice(0, 4).map(name).join(', ')}`
    : 'Body with no muscles worked'
  return (
    <div class="muscle-map">
      <Body3D work={work} sex={sex} label={summary} />
      <div class="mm-tools">
        <Segmented small label="Body" value={sex} options={SEXES} onChange={setSex} />
        <span class="muted small-text">Drag to turn</span>
      </div>
      {props.list !== false && rows.length > 0 && (
        <ul class="mm-list" aria-label="Sets per muscle">
          {rows.map((m) => (
            <li key={m} class="mm-row">
              <span class="grow">{name(m)}</span>
              <span class="muted">{props.roles ? (work.get(m)! >= 1 ? 'main' : 'secondary') : fmtSets(work.get(m)!)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
