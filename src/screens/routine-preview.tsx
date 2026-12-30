import { Copy, Ellipsis, Pencil, Play, StickyNote, Trash2 } from 'lucide-preact'
import { useMemo } from 'preact/hooks'
import { MuscleMap } from '../components/body-map'
import { groupNames } from '../components/body-state-ui'
import { ExerciseRow } from '../components/exercise-ui'
import { openPreview } from '../components/photos'
import { Tick } from '../components/tick'
import { confirm, Empty, FloatBar, InfoHeading, openMenu, toast, TopBar } from '../components/ui'
import { getEx } from '../lib/exercises'
import { msg, tr } from '../lib/i18n'
import { copyOf, gearFor, gearName, levelOf, mainGroups, routineMinutes, routineOf, routineWork, takeCopy, templatePlace } from '../lib/plan'
import { restLabel } from '../lib/rest'
import { back, backTo, go, goOver } from '../lib/router'
import { activeSession, deleteRoutine, routines, saveRoutine, settings } from '../lib/state'
import { type Level, templateOf } from '../lib/templates'
import type { RoutineItem } from '../lib/types'
import { plural, relativeDay, uid } from '../lib/util'
import { blocks, fillWorkout, startWorkout } from '../lib/workout'

/** Who each level is for. */
const FOR: Record<Level, string> = {
  1: msg('To start, or to come back after a break.'),
  2: msg('After a few months of training.'),
  3: msg('After a year or more of training.'),
}

/**
 * A routine before doing, changing or copying it: how long it takes, what it works, its level, what it needs and its
 * exercises. `id`: one of mine or one of the library.
 */
export function RoutinePreviewScreen({ id }: { id: string }) {
  const { lang, units } = settings.value
  const t = templateOf(id)
  const r = useMemo(() => (t ? routineOf(t) : routines.value.find((x) => x.id === id)), [id, routines.value, lang, units])
  const work = useMemo(() => routineWork(r?.items ?? []), [r])
  if (!r)
    return (
      <>
        <TopBar back title={tr('Routine')} />
        <Empty title={tr('Routine not found')}>{tr('It may have been deleted.')}</Empty>
      </>
    )

  // a workout just started, with nothing in it yet, takes it in
  const going = activeSession.value
  const fills = !!going && !going.entries.length
  // called like the library's, its name already says what it works
  const lib = t ?? templateOf(r.from ?? '')
  const start = async () => {
    if (going && !fills) {
      toast(tr('Finish or discard the current workout first'))
      return go('session', going.id)
    }
    const mine = t ? await takeCopy(t) : r
    if (!going) return goOver('session', startWorkout({ routine: mine }).id)
    fillWorkout(going.id, mine)
    backTo('session', going.id)
  }
  /** …and this page is now that of my copy */
  const copy = async () => {
    const had = !!copyOf(t!)
    const mine = await takeCopy(t!)
    toast(had ? tr('You already had it in your routines') : tr('Copied to your routines'))
    go('preview', mine.id, true)
  }
  const menu = () =>
    openMenu(
      [
        {
          label: tr('Duplicate'),
          icon: <Copy size={18} />,
          run: async () => {
            const now = Date.now()
            await saveRoutine({ ...structuredClone(r), id: uid(), name: tr('{name} (copy)', { name: r.name }), created: now, updated: now, lastUsed: undefined })
            toast(tr('Copied to your routines'))
          },
        },
        {
          label: tr('Delete routine'),
          danger: true,
          icon: <Trash2 size={18} />,
          run: async () => {
            if (!(await confirm(tr('Delete “{name}”?', { name: r.name }), { ok: tr('Delete'), danger: true }))) return
            await deleteRoutine(r.id)
            back('workout')
          },
        },
      ],
      r.name,
    )

  const sets = r.items.reduce((n, it) => n + it.sets, 0)
  const level = levelOf(r)
  const gear = gearFor(r)
  return (
    <div class="summary">
      <TopBar
        large
        back
        kicker={t ? tr('Routine library') : r.lastUsed ? tr('Last done {when}', { when: relativeDay(r.lastUsed) }) : tr('Routine')}
        title={r.name}
        sub={lib && r.name === routineOf(lib).name ? templatePlace(lib) : groupNames(mainGroups(r)) || undefined}
        right={
          !t && (
            <button class="icon-btn" aria-label={tr('Options for {name}', { name: r.name })} onClick={menu}>
              <Ellipsis size={22} />
            </button>
          )
        }
      />
      {work.size > 0 && (
        <div class="sum-hero">
          <MuscleMap work={work} lang={lang} list={false} />
        </div>
      )}
      <div class="page plan">
        {r.items.length === 0 && <Empty title={tr('No exercises yet')}>{tr('Add the exercises you do in this routine.')}</Empty>}
        {r.items.length > 0 && (
          <>
            <div class="sum-stats plan-stats">
              <div class="sum-stat">
                <span>{tr('Duration')}</span>
                <b>
                  ~{routineMinutes(r)}
                  <small>min</small>
                </b>
              </div>
              <div class="sum-stat">
                <span>{tr('Exercises')}</span>
                <b>{r.items.length}</b>
              </div>
              <div class="sum-stat">
                <span>{tr('Sets')}</span>
                <b>{sets}</b>
              </div>
              <div class="sum-stat">
                <span>{tr('Level')}</span>
                <b>{level}</b>
              </div>
            </div>
            <section class="card plan-needs">
              <h2>{tr('What you need')}</h2>
              {gear.length ? (
                <ul class="gear">
                  {gear.map((g) => (
                    <li key={g}>{gearName(g)}</li>
                  ))}
                </ul>
              ) : (
                <p class="muted small-text">{tr('Nothing: your own weight will do.')}</p>
              )}
              <InfoHeading title={tr('Level {n}', { n: level })}>
                {t
                  ? tr('When you do the most reps of the range in every set, add 2 to 10% of weight, or go for a harder variant. When all of it gets easy, move up a level.')
                  : tr('An estimate, from how many sets it has and how hard its exercises are.')}
              </InfoHeading>
              <p class="muted small-text">{tr(FOR[level])}</p>
            </section>
            {r.note && (
              <div class="card">
                <p class="note-line">
                  <StickyNote size={13} aria-hidden="true" /> {r.note}
                </p>
              </div>
            )}
            <h2 class="plan-title">{tr('Exercises')}</h2>
            {blocks(r.items).map((b) =>
              b.length > 1 ? (
                <div key={b[0].id} class="superset">
                  <div class="superset-label">{tr('Superset · {exercises}', { exercises: plural(b.length, 'exercise') })}</div>
                  {b.map((it) => (
                    <Item key={it.id} it={it} />
                  ))}
                </div>
              ) : (
                <Item key={b[0].id} it={b[0]} />
              ),
            )}
            {work.size > 0 && (
              <section class="card">
                <InfoHeading title={tr('Sets per muscle')}>{tr('Main muscles count 1 set, secondary ½.')}</InfoHeading>
                <MuscleMap work={work} lang={lang} body={false} />
              </section>
            )}
          </>
        )}
      </div>
      <FloatBar>
        <div class="plan-bar">
          {t ? (
            <button class="btn glass" onClick={copy}>
              <Copy size={18} /> {tr('Copy')}
            </button>
          ) : (
            <button class="btn glass" onClick={() => go('routine', r.id)}>
              <Pencil size={18} /> {tr('Edit')}
            </button>
          )}
          <button class="btn btn-primary" onClick={start} disabled={!r.items.length}>
            <Play size={18} fill="currentColor" /> {fills ? tr('Use it now') : tr('Start now')}
            <Tick leaves />
          </button>
        </div>
      </FloatBar>
    </div>
  )
}

/** An exercise with what to do of it. A tap shows it big. */
function Item({ it }: { it: RoutineItem }) {
  const ex = getEx(it.ex)
  const show = () => openPreview({ ex, details: true })
  return (
    <ExerciseRow
      ex={ex}
      lang={settings.value.lang}
      onClick={show}
      onPreview={show}
      right={<span />}
      meta={
        <>
          <span class="plan-dose">
            <b class="tnum">{it.reps ? `${it.sets} × ${it.reps}` : plural(it.sets, 'set')}</b>
            {!!it.rest && ` · ${tr('rest {time}', { time: restLabel(it.rest) })}`}
          </span>
          {it.note && (
            <span class="plan-note">
              <StickyNote size={12} aria-hidden="true" /> {it.note}
            </span>
          )}
        </>
      }
    />
  )
}
