import { Dumbbell, Trophy } from 'lucide-preact'
import { useMemo, useRef, useState } from 'preact/hooks'
import { HistoryFilters } from '../components/history-filters'
import { useStill } from '../components/move3d'
import { ManageTags, TagChips } from '../components/tags'
import { WithHeads } from '../components/together'
import { Empty, TopBar } from '../components/ui'
import { exById } from '../lib/exercises'
import { bodyAfter } from '../lib/flight'
import { matesOf } from '../lib/friends'
import { matches, type Past, pastOf } from '../lib/history-filter'
import { tr } from '../lib/i18n'
import { pairs } from '../lib/pairs'
import { go } from '../lib/router'
import { history, settings } from '../lib/state'
import { recordSets } from '../lib/stats'
import { afterShot, drawBigAfter } from '../lib/stills'
import { historyFilter, NO_FILTER } from '../lib/tags'
import { kgTo, weightUnit } from '../lib/units'
import { capitalize, DAY, dateFormat, fmtMonth, fmtShortDate, plural, startOfDay } from '../lib/util'

/** "Today", "Yesterday", "Dec 28". */
function dayOf(ts: number): string {
  const ago = Math.round((startOfDay(Date.now()) - startOfDay(ts)) / DAY)
  return capitalize(ago === 0 ? tr('today') : ago === 1 ? tr('yesterday') : fmtShortDate(ts))
}

/** "December", and the year if it isn't this one. */
const monthOf = (ts: number) =>
  new Date(ts).getFullYear() === new Date().getFullYear() ? capitalize(dateFormat({ month: 'long' }).format(ts)) : fmtMonth(ts)

/** A workout: what it was, and the body as it left it. */
function PastCard({ p }: { p: Past }) {
  const { s } = p
  const u = settings.value.units
  const { box, url, fresh } = useStill(useMemo(() => afterShot(s), [s]))
  const mates = matesOf(s)
  /** while the finger is on it, its body is drawn as big as on its page */
  const press = useRef(0)
  const lift = () => {
    clearTimeout(press.current)
    press.current = 0
  }
  return (
    <button
      class="card hist with-body"
      onPointerDown={() => (press.current = window.setTimeout(drawBigAfter, 60, s, () => press.current > 0))}
      onPointerCancel={lift}
      onClick={() => (lift(), go('summary', s.id))}
    >
      <span class="hist-text">
        <strong>{p.name}</strong>
        <span class="muted small-text">{dayOf(s.start)}</span>
        <span class="hist-volume">
          {/* without weights, how long it took */}
          {p.volume > 0 ? `${Math.round(kgTo(p.volume, u)).toLocaleString('en-US')} ${weightUnit(u)}` : `${Math.round(p.duration / 60000)} min`}
          {p.records > 0 && <Trophy size={16} strokeWidth={2.2} role="img" aria-label={plural(p.records, 'new record')} />}
        </span>
        {(s.tags?.length || mates.length) ? (
          <span class="hist-tags">
            <WithHeads all={mates} />
            <TagChips tags={s.tags} small />
          </span>
        ) : null}
      </span>
      <span ref={box} class="hist-body" data-photo={bodyAfter(s.id)}>
        {url && <img src={url} class={fresh ? 'fresh' : ''} alt="" draggable={false} />}
      </span>
    </button>
  )
}

export function HistoryScreen() {
  const f = historyFilter.value
  const { lang } = settings.value
  const [editing, setEditing] = useState(false)
  const all = useMemo(() => {
    const records = recordSets(history.value, exById.value)
    return history.value.map((s) => pastOf(s, exById.value, records))
  }, [history.value, exById.value, pairs.value, lang])
  const list = useMemo(() => all.filter((p) => matches(p, f)), [all, f])
  const months = useMemo(() => {
    const m = new Map<string, Past[]>()
    for (const p of list) {
      const k = monthOf(p.s.start)
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(p)
    }
    return [...m]
  }, [list])
  return (
    <div>
      <TopBar
        large
        title={tr('History')}
        sub={all.length ? <span aria-live="polite">{list.length < all.length ? tr('{n} of {all}', { n: list.length, all: plural(all.length, 'workout') }) : plural(all.length, 'workout')}</span> : undefined}
      />
      <div class="page">
        {all.length ? <HistoryFilters all={all} onEditTags={() => setEditing(true)} /> : <Empty title={tr('No workouts yet')} icon={<Dumbbell size={36} />} />}
        {all.length > 0 && !list.length && <p class="muted">{tr('Nothing like that yet')}</p>}
        {months.map(([month, items]) => (
          <section key={month} class="hist-month">
            <h2 class="month">{month}</h2>
            {items.map((p) => (
              <PastCard key={p.s.id} p={p} />
            ))}
          </section>
        ))}
      </div>
      <ManageTags
        open={editing}
        onClose={() => setEditing(false)}
        onShow={(tag) => {
          historyFilter.value = { ...NO_FILTER, tags: [tag] }
          setEditing(false)
        }}
      />
    </div>
  )
}
