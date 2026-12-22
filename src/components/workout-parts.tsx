import { StickyNote, Trophy } from 'lucide-preact'
import { exName } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { PAIR_LABEL, pairOf } from '../lib/pairs'
import { settings } from '../lib/state'
import { RECORD_LABEL, type RecordKind } from '../lib/stats'
import type { Exercise, Session, SetEntry } from '../lib/types'
import { supersetLetter } from '../lib/workout'
import { fmtSetShort, typeTag } from '../screens/session'

/** The records of a workout, in gold (on the Summary, and on a friend's workout). */
export function RecordsCard({ recs }: { recs: { ex: Exercise; x: SetEntry; kinds: RecordKind[] }[] }) {
  const { lang, units } = settings.value
  return (
    <section class="card rec-card">
      <h2 class="records-head">{tr('New records')}</h2>
      <ul class="rec-list">
        {recs.map(({ ex, x, kinds }) => (
          <li key={x.id}>
            <i class="rec-shine" />
            <span class="rec-cup">
              <Trophy size={18} aria-hidden="true" />
            </span>
            <span class="rec-name">
              {exName(ex, lang)} <b class="tnum">{fmtSetShort(x, ex, units)}</b>
              <small>{kinds.map((k) => tr(RECORD_LABEL[k])).join(' · ')}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The exercises of a workout with their sets, the records in gold. `onEx`: opens one's page (nothing to open for some). */
export function SetsByExercise(props: { s: Session; records: Map<string, RecordKind[]>; exOf: (id: string) => Exercise; onEx: (id: string) => void; opens?: (id: string) => boolean }) {
  const { s, records } = props
  const { lang, units } = settings.value
  return (
    <>
      {s.entries.map((e, ei) => {
        const ex = props.exOf(e.ex)
        const pair = pairOf(ex)
        let n = 0
        let pos = 1
        while (e.ss && ei - pos >= 0 && s.entries[ei - pos].ss === e.ss) pos++
        const labels = e.sets.map((x) => (x.type === 'w' ? typeTag('w') : `${++n}${x.type === 'd' ? ` ${tr('drop')}` : x.type === 'f' ? ` ${tr('fail')}` : ''}`))
        const name = (
          <>
            {e.ss && (
              <span class="ss-tag">
                {supersetLetter(s.entries, e.ss)}
                {pos}
              </span>
            )}
            {exName(ex, lang)}
            {pair && <span class="pair-note"> · {tr(e.both ? PAIR_LABEL[pair].both : PAIR_LABEL[pair].one)}</span>}
          </>
        )
        return (
          <div class="sum-ex" key={e.id}>
            {!props.opens || props.opens(e.ex) ? (
              <button class="link-like" onClick={() => props.onEx(e.ex)}>
                {name}
              </button>
            ) : (
              <span class="link-like">{name}</span>
            )}
            <div class="sum-sets">
              {e.sets.map((x, i) => (
                <span key={x.id} class={`sum-set ${x.type !== 'n' ? 't-' + x.type : ''} ${records.has(x.id) ? 'rec' : ''}`}>
                  {x.type === 'w' ? `${labels[i]} ` : `${labels[i]}. `}
                  {fmtSetShort(x, ex, units)}
                  {x.rpe ? ` @${x.rpe}` : ''}
                  {x.note ? ' *' : ''}
                </span>
              ))}
            </div>
            {e.note && (
              <p class="note-line">
                <StickyNote size={13} aria-hidden="true" /> {e.note}
              </p>
            )}
            {e.sets.map((x, i) =>
              x.note ? (
                <p class="note-line" key={x.id}>
                  <StickyNote size={13} aria-hidden="true" /> {tr('Set {n}: {note}', { n: labels[i], note: x.note })}
                </p>
              ) : null,
            )}
          </div>
        )
      })}
    </>
  )
}
