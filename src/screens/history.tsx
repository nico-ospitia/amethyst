import { Clock, Dumbbell, Tag, Trophy, X } from 'lucide-preact'
import { useMemo, useState } from 'preact/hooks'
import { ManageTags, TagChips } from '../components/tags'
import { WithLine } from '../components/together'
import { Chip, Empty, Segmented, Stat, TopBar } from '../components/ui'
import { exById, exName, getEx } from '../lib/exercises'
import { matesOf } from '../lib/friends'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { history, settings } from '../lib/state'
import { pairs } from '../lib/pairs'
import { recordSets, sessionTotals } from '../lib/stats'
import { allTags, hasTag, historyFilter, matchesTags, tagKey, type TagMode } from '../lib/tags'
import { compact, kgTo, weightUnit } from '../lib/units'
import { fmtDate, fmtLength, fmtMonth, plural, relativeDay, workoutName } from '../lib/util'

function TagFilterBar(props: { onManage: () => void }) {
  const f = historyFilter.value
  const tags = allTags.value.filter((t) => t.count > 0 || hasTag(f.tags, t.name))
  if (!tags.length)
    return (
      <p class="muted small-text tag-tip">
        <Tag size={14} aria-hidden="true" /> {tr('Tip: tag a workout (for example “Personal trainer” or who you trained with) to filter your history by it.')}
      </p>
    )
  const toggle = (name: string) =>
    (historyFilter.value = { ...f, tags: hasTag(f.tags, name) ? f.tags.filter((t) => tagKey(t) !== tagKey(name)) : [...f.tags, name] })
  return (
    <div class="tag-filter">
      <div class="chips scroll-x" role="group" aria-label={tr('Filter workouts by tag')}>
        <Chip onClick={props.onManage}>
          <Tag size={14} /> {tr('Tags')}
        </Chip>
        {tags.map((t) => (
          <Chip key={t.name} on={hasTag(f.tags, t.name)} onClick={() => toggle(t.name)}>
            {t.name} <span class="chip-n">{t.count}</span>
          </Chip>
        ))}
      </div>
      {f.tags.length > 1 && (
        <div class="row-gap">
          <span class="muted small-text">{tr('Show workouts with')}</span>
          <Segmented
            small
            label={tr('Match')}
            value={f.mode}
            options={[
              { value: 'any' as TagMode, label: tr('any of these') },
              { value: 'all' as TagMode, label: tr('all of these') },
            ]}
            onChange={(mode) => (historyFilter.value = { ...f, mode })}
          />
        </div>
      )}
    </div>
  )
}

export function HistoryScreen() {
  const lang = settings.value.lang
  const u = settings.value.units
  const [manage, setManage] = useState(false)
  const f = historyFilter.value
  const records = useMemo(() => recordSets(history.value, exById.value), [history.value, exById.value])
  const list = useMemo(() => history.value.filter((s) => matchesTags(s, f.tags, f.mode)), [history.value, f])
  const months = useMemo(() => {
    const m = new Map<string, typeof list>()
    for (const s of list) {
      const k = fmtMonth(s.start)
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(s)
    }
    return [...m]
  }, [list, lang])
  const totals = useMemo(
    () =>
      list.reduce(
        (a, s) => {
          const t = sessionTotals(s)
          return { sets: a.sets + t.sets, vol: a.vol + t.volume, dur: a.dur + t.duration }
        },
        { sets: 0, vol: 0, dur: 0 },
      ),
    [list, pairs.value],
  )
  const filtering = f.tags.length > 0
  return (
    <div>
      <TopBar large title={tr('History')} sub={history.value.length ? plural(history.value.length, 'workout') : undefined} />
      <div class="page">
        {!history.value.length ? (
          <Empty title={tr('No workouts yet')} icon={<Dumbbell size={36} />}>
            {tr('Finished workouts show up here, with their sets and the text for Strava.')}
          </Empty>
        ) : (
          <TagFilterBar onManage={() => setManage(true)} />
        )}
        {filtering && (
          <section class="card filter-summary" aria-live="polite">
            <div class="row-between">
              <h2>
                {plural(list.length, 'workout')}{' '}
                {f.tags.length === 1 ? tr('with “{tag}”', { tag: f.tags[0] }) : f.mode === 'all' ? tr('with all these tags') : tr('with any of these tags')}
              </h2>
              <button class="icon-btn small" aria-label={tr('Clear tag filter')} onClick={() => (historyFilter.value = { ...f, tags: [] })}>
                <X size={18} />
              </button>
            </div>
            {list.length > 0 && (
              <div class="stats n3">
                <Stat label={tr('Time')} value={fmtLength(totals.dur)} />
                <Stat label={tr('Sets')} value={compact(totals.sets)} />
                <Stat label={tr('Volume')} value={compact(kgTo(totals.vol, u))} unit={weightUnit(u)} />
              </div>
            )}
            {list.length > 0 && (
              <p class="muted small-text">{tr('Last one {when} · first {date}', { when: relativeDay(list[0].start), date: fmtDate(list[list.length - 1].start) })}</p>
            )}
          </section>
        )}
        {filtering && !list.length && <p class="muted">{tr('No workouts match these tags.')}</p>}
        {months.map(([month, items]) => (
          <section key={month} class="hist-month">
            <h2 class="month">
              {month} <span class="muted">· {plural(items.length, 'workout')}</span>
            </h2>
            {items.map((s) => {
              const t = sessionTotals(s)
              const recs = s.entries.reduce((n, e) => n + e.sets.filter((x) => records.has(x.id)).length, 0)
              return (
                <button key={s.id} class="card hist" onClick={() => go('summary', s.id)}>
                  <div class="row-between">
                    <strong>{workoutName(s.name)}</strong>
                    <span class="muted small-text">{fmtDate(s.start)}</span>
                  </div>
                  <WithLine all={matesOf(s)} />
                  <TagChips tags={s.tags} small />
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
                    {s.entries.length > 4 && <li class="muted">{tr('+{n} more', { n: s.entries.length - 4 })}</li>}
                  </ul>
                </button>
              )
            })}
          </section>
        ))}
      </div>
      <ManageTags
        open={manage}
        onClose={() => setManage(false)}
        onShow={(tag) => {
          historyFilter.value = { tags: [tag], mode: 'any' }
          setManage(false)
        }}
      />
    </div>
  )
}
