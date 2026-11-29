import { Clock, Dumbbell, Trophy } from 'lucide-preact'
import { useMemo } from 'preact/hooks'
import { Empty, TopBar } from '../components/ui'
import { exById, exName, getEx } from '../lib/exercises'
import { go } from '../lib/router'
import { history, settings } from '../lib/state'
import { recordSets, sessionTotals } from '../lib/stats'
import { compact, kgTo, weightUnit } from '../lib/units'
import { fmtDate, fmtLength, fmtMonth, plural } from '../lib/util'

export function HistoryScreen() {
  const lang = settings.value.lang
  const u = settings.value.units
  const records = useMemo(() => recordSets(history.value, exById.value), [history.value, exById.value])
  const months = useMemo(() => {
    const m = new Map<string, typeof history.value>()
    for (const s of history.value) {
      const k = fmtMonth(s.start)
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(s)
    }
    return [...m]
  }, [history.value])
  return (
    <div>
      <TopBar title="History" sub={history.value.length ? plural(history.value.length, 'workout') : undefined} />
      <div class="page">
        {!history.value.length && (
          <Empty title="No workouts yet" icon={<Dumbbell size={36} />}>
            Finished workouts show up here, with their sets and the text for Strava.
          </Empty>
        )}
        {months.map(([month, list]) => (
          <section key={month}>
            <h2 class="month">
              {month} <span class="muted">· {plural(list.length, 'workout')}</span>
            </h2>
            {list.map((s) => {
              const t = sessionTotals(s)
              const recs = s.entries.reduce((n, e) => n + e.sets.filter((x) => records.has(x.id)).length, 0)
              return (
                <button key={s.id} class="card hist" onClick={() => go('summary', s.id)}>
                  <div class="row-between">
                    <strong>{s.name}</strong>
                    <span class="muted small-text">{fmtDate(s.start)}</span>
                  </div>
                  <div class="hist-meta muted small-text">
                    <span>
                      <Clock size={14} /> {fmtLength(t.duration)}
                    </span>
                    <span>{plural(t.sets, 'set')}</span>
                    {t.volume > 0 && (
                      <span>
                        {compact(kgTo(t.volume, u))} {weightUnit(u)}
                      </span>
                    )}
                    {recs > 0 && (
                      <span class="rec-count">
                        <Trophy size={14} /> {recs}
                      </span>
                    )}
                  </div>
                  <ul class="hist-ex">
                    {s.entries.slice(0, 4).map((e) => (
                      <li key={e.id}>
                        {e.sets.filter((x) => x.type !== 'w').length} × {exName(getEx(e.ex), lang)}
                      </li>
                    ))}
                    {s.entries.length > 4 && <li class="muted">+{s.entries.length - 4} more</li>}
                  </ul>
                </button>
              )
            })}
          </section>
        ))}
      </div>
    </div>
  )
}
