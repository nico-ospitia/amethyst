import { useMemo } from 'preact/hooks'
import { exName, getEx } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { similar } from '../lib/replace'
import { listed, settings, usage } from '../lib/state'
import type { Exercise } from '../lib/types'
import { ExercisePicker, ExerciseRow } from './exercise-ui'
import { openPreview } from './photos'

/**
 * "Replace exercise": what works the same muscles, first with the same equipment; below, all of them.
 * `ex`: the one to replace, nothing while it's closed. `have`: the others there, not suggested again.
 */
export function ReplacePicker(props: { ex?: string; have: string[]; onClose: () => void; onPick: (id: string) => void }) {
  return (
    <ExercisePicker
      open={!!props.ex}
      title={tr('Replace exercise')}
      suggest={(pick) => props.ex && <Alike ex={getEx(props.ex)} have={props.have} pick={pick} />}
      onClose={props.onClose}
      onDone={([id]) => props.onPick(id)}
    />
  )
}

function Alike({ ex, have, pick }: { ex: Exercise; have: string[]; pick: (ex: Exercise) => void }) {
  const { lang, equipment } = settings.value
  const all = listed.value
  const { same, other } = useMemo(() => similar(ex, all, { equipment, used: usage.value, skip: new Set(have) }), [ex.id, all])
  const list = (title: string, exs: Exercise[]) =>
    exs.length > 0 && (
      <>
        <h3 class="section-label">{title}</h3>
        <div class="ex-list">
          {exs.map((x) => (
            <ExerciseRow key={x.id} ex={x} lang={lang} onClick={() => pick(x)} onPreview={() => openPreview({ ex: x, onPick: () => pick(x) })} />
          ))}
        </div>
      </>
    )
  return (
    <section class="picker-suggest" aria-label={tr('Exercises for the same muscles')}>
      <p class="muted small-text">{tr('In place of {name}, with the same sets.', { name: exName(ex, lang) })}</p>
      {list(tr('Same muscles and equipment'), same)}
      {list(tr('Same muscles, other equipment'), other)}
      <h3 class="section-label">{tr('All exercises')}</h3>
    </section>
  )
}
