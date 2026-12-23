import { ArrowDown, ArrowLeftRight, ArrowUp, Check, Ellipsis, History, LibraryBig, Link2, Minus, Play, Plus, Timer, Trash2, Unlink2 } from 'lucide-preact'
import { Fragment } from 'preact'
import { useState } from 'preact/hooks'
import { ExercisePicker, Thumb } from '../components/exercise-ui'
import { ReplacePicker } from '../components/replace'
import { PastWorkouts } from '../components/routine-ui'
import { useSorter } from '../components/sorter'
import { TagRow } from '../components/tags'
import { confirm, Empty, openMenu, toast, TopBar } from '../components/ui'
import { exAltName, exName, getEx } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { restOf } from '../lib/plan'
import { replaceItem } from '../lib/replace'
import { restLabel } from '../lib/rest'
import { back, backTo, go, goOver } from '../lib/router'
import { activeSession, deleteRoutine, history, routines, saveRoutine, settings } from '../lib/state'
import type { Routine, RoutineItem } from '../lib/types'
import { plural, uid, workoutName } from '../lib/util'
import { blocks, fixSupersets, linkWithNext, moveItem, routineFromSession, startWorkout, suggestedSets, ungroup } from '../lib/workout'

/** The rests an exercise of a routine can have, in seconds. */
const RESTS = [45, 60, 75, 90, 120, 150, 180]

export function RoutineScreen({ id }: { id: string }) {
  const existing = routines.value.find((r) => r.id === id)
  const [draft, setDraft] = useState<Routine>(() =>
    existing ? structuredClone(existing) : { id: uid(), name: '', items: [], created: Date.now(), updated: Date.now() },
  )
  const [picking, setPicking] = useState(false)
  const [past, setPast] = useState(false)
  /** the id of the one being replaced */
  const [replacing, setReplacing] = useState<string | null>(null)
  const lang = settings.value.lang
  const sorter = useSorter({
    items: draft.items.map((x) => ({ id: x.id, ex: x.ex, ss: x.ss, text: [plural(x.sets, 'set'), x.reps && (/^[\d\s–-]+$/.test(x.reps) ? tr('{n} reps', { n: x.reps }) : x.reps)].filter(Boolean).join(' · ') })),
    head: (x) => document.querySelector(`#item-${x} > .item-head`),
    onMove: (from, to) => set((r) => moveItem(r.items, from, to)),
  })
  if (id !== 'new' && !existing)
    return (
      <>
        <TopBar title={tr('Routine')} back />
        <Empty title={tr('Routine not found')} />
      </>
    )

  const set = (fn: (r: Routine) => void) =>
    setDraft((d) => {
      const n = structuredClone(d)
      fn(n)
      return n
    })
  const save = async () => {
    const name = draft.name.trim() || tr('My routine')
    await saveRoutine({ ...draft, name, updated: Date.now() })
    toast(tr('Routine saved'))
    back('workout')
  }
  const itemMenu = (it: RoutineItem, i: number) => {
    const next = draft.items[i + 1]
    openMenu(
      [
        next && (!it.ss || next.ss !== it.ss)
          ? { label: tr('Superset with next exercise'), icon: <Link2 size={18} />, run: () => set((r) => linkWithNext(r.items, i)) }
          : null,
        it.ss
          ? {
              label: tr('Remove from superset'),
              icon: <Unlink2 size={18} />,
              run: () =>
                set((r) => {
                  const [x] = r.items.splice(i, 1)
                  const ss = x.ss
                  delete x.ss
                  let j = i
                  while (j < r.items.length && ss && r.items[j].ss === ss) j++
                  r.items.splice(j, 0, x)
                  fixSupersets(r.items)
                }),
            }
          : null,
        i > 0
          ? {
              label: tr('Move up'),
              icon: <ArrowUp size={18} />,
              run: () =>
                set((r) => {
                  ;[r.items[i - 1], r.items[i]] = [r.items[i], r.items[i - 1]]
                  fixSupersets(r.items)
                }),
            }
          : null,
        next
          ? {
              label: tr('Move down'),
              icon: <ArrowDown size={18} />,
              run: () =>
                set((r) => {
                  ;[r.items[i + 1], r.items[i]] = [r.items[i], r.items[i + 1]]
                  fixSupersets(r.items)
                }),
            }
          : null,
        {
          label: tr('Remove'),
          danger: true,
          icon: <Trash2 size={18} />,
          run: () =>
            set((r) => {
              r.items.splice(i, 1)
              fixSupersets(r.items)
            }),
        },
      ].filter(Boolean) as Parameters<typeof openMenu>[0],
      exName(getEx(it.ex), lang),
    )
  }

  /** Straight on to the next exercise of its superset, or some time after each set. */
  const restMenu = (it: RoutineItem, i: number) => {
    const inside = !!it.ss && draft.items[i + 1]?.ss === it.ss
    const icon = (on: boolean) => (on ? <Check size={18} /> : <span class="menu-icon-pad" />)
    const pick = (rest?: number) => () =>
      set((r) => {
        if (rest == null) delete r.items[i].rest
        else r.items[i].rest = rest
      })
    openMenu(
      [
        { label: tr('As in Settings ({time})', { time: restLabel(restOf({})) }), icon: icon(it.rest == null), run: pick() },
        ...(inside ? [{ label: tr('No rest'), hint: tr('Straight on to the next exercise of the superset'), icon: icon(it.rest === 0), run: pick(0) }] : []),
        ...RESTS.map((n) => ({ label: restLabel(n), icon: icon(it.rest === n), run: pick(n) })),
      ],
      tr('Rest after each set'),
    )
  }

  let index = -1
  return (
    <div>
      <TopBar
        back
        title={existing ? tr('Edit routine') : tr('New routine')}
        right={
          <button class="btn btn-primary btn-sm" onClick={save}>
            {tr('Save')}
          </button>
        }
      />
      <div class="page">
        <label class="field">
          <span>{tr('Name')}</span>
          <input value={draft.name} placeholder={tr('Push day, Legs, Full body…')} onInput={(e) => set((r) => (r.name = e.currentTarget.value))} />
        </label>
        <TagRow tags={draft.tags} onChange={(t) => set((r) => (r.tags = t))} hint={tr('Tags for these workouts (e.g. Personal trainer)')} />
        {draft.items.length === 0 && <Empty title={tr('No exercises yet')}>{tr('Add the exercises you do in this routine.')}</Empty>}
        {blocks(draft.items).map((group, gi, all) => (
          <Fragment key={group[0].id}>
          <div class={group.length > 1 ? 'superset' : ''}>
            {group.length > 1 && (
              <div class="superset-label">
                <span>
                  <Link2 size={14} aria-hidden="true" /> {tr('Superset · {exercises}', { exercises: plural(group.length, 'exercise') })}
                </span>
                <button class="btn-text" onClick={() => set((r) => ungroup(r.items, r.items.findIndex((x) => x.id === group[0].id)))}>
                  {tr('Unlink')}
                </button>
              </div>
            )}
            {group.map(() => {
              index++
              const i = index
              const it = draft.items[i]
              const ex = getEx(it.ex)
              return (
                <div class="card routine-item" key={it.id} id={`item-${it.id}`}>
                  <div class="item-head">
                    <Thumb ex={ex} size={46} h={46} />
                    <span class="grow">
                      <strong class="block">{exName(ex, lang)}</strong>
                      <span class="muted small-text">{exAltName(ex, lang)}</span>
                    </span>
                    <button class="icon-btn" aria-label={tr('Options')} onClick={() => itemMenu(it, i)}>
                      <Ellipsis size={20} />
                    </button>
                    {draft.items.length > 1 && sorter.grip(it.id)}
                  </div>
                  <div class="row-gap item-controls">
                    <div class="stepper" role="group" aria-label={tr('Sets')}>
                      <button class="icon-btn small" aria-label={tr('Fewer sets')} onClick={() => set((r) => (r.items[i].sets = Math.max(1, r.items[i].sets - 1)))}>
                        <Minus size={16} />
                      </button>
                      <span class="tnum">{plural(it.sets, 'set')}</span>
                      <button class="icon-btn small" aria-label={tr('More sets')} onClick={() => set((r) => (r.items[i].sets = Math.min(20, r.items[i].sets + 1)))}>
                        <Plus size={16} />
                      </button>
                    </div>
                    <input
                      class="reps-target"
                      aria-label={tr('Target reps')}
                      placeholder={tr('8–12 reps')}
                      value={it.reps ?? ''}
                      onInput={(e) => set((r) => (r.items[i].reps = e.currentTarget.value || undefined))}
                    />
                    <button class={`item-btn tnum ${it.rest == null ? 'usual' : ''}`} aria-label={tr('Rest after each set: {time}. Change', { time: it.rest === 0 ? tr('No rest') : restLabel(restOf(it)) })} onClick={() => restMenu(it, i)}>
                      <Timer size={15} aria-hidden="true" /> {it.rest === 0 ? '0:00' : restLabel(restOf(it))}
                    </button>
                  </div>
                  <div class="row-gap">
                    <input
                      class="item-note grow"
                      aria-label={tr('Note for {name}', { name: exName(ex, lang) })}
                      placeholder={tr('Note: tempo, grip, drop sets… (copied into each workout)')}
                      value={it.note ?? ''}
                      onInput={(e) => set((r) => (r.items[i].note = e.currentTarget.value || undefined))}
                    />
                    <button class="item-btn" aria-label={tr('Replace {name}', { name: exName(ex, lang) })} onClick={() => setReplacing(it.id)}>
                      <ArrowLeftRight size={15} aria-hidden="true" /> {tr('Replace')}
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          {gi < all.length - 1 && (
            <button
              class="link-chip"
              onClick={() => set((r) => linkWithNext(r.items, r.items.findIndex((x) => x.id === group[group.length - 1].id)))}
            >
              <Link2 size={14} aria-hidden="true" /> {group.length > 1 ? tr('Add next to this superset') : tr('Superset with next')}
            </button>
          )}
          </Fragment>
        ))}
        <button class="btn btn-primary wide" onClick={() => setPicking(true)}>
          <Plus size={18} /> {tr('Add exercises')}
        </button>
        {!draft.items.length && history.value.length > 0 && (
          <button class="btn btn-ghost wide" onClick={() => setPast(true)}>
            <History size={18} /> {tr('From a past workout')}
          </button>
        )}
        {!draft.items.length && (
          <button class="btn btn-ghost wide" onClick={() => go('templates')}>
            <LibraryBig size={18} /> {tr('From the routine library')}
          </button>
        )}
        <textarea class="note-in" rows={2} placeholder={tr('Notes')} value={draft.note ?? ''} onInput={(e) => set((r) => (r.note = e.currentTarget.value || undefined))} />
        {existing && (
          <div class="row-gap">
            <button
              class="btn btn-ghost grow"
              onClick={async () => {
                if (activeSession.value) return toast(tr('Finish or discard the current workout first'))
                const name = draft.name.trim() || tr('My routine')
                await saveRoutine({ ...draft, name, updated: Date.now() })
                goOver('workout', 'session', startWorkout({ routine: { ...draft, name } }).id)
              }}
            >
              <Play size={18} /> {tr('Start now')}
            </button>
            <button
              class="btn btn-ghost danger grow"
              onClick={async () => {
                if (!(await confirm(tr('Delete this routine?'), { ok: tr('Delete'), danger: true }))) return
                await deleteRoutine(draft.id)
                // its preview has nothing to show any more
                backTo('workout')
              }}
            >
              <Trash2 size={18} /> {tr('Delete')}
            </button>
          </div>
        )}
      </div>
      {sorter.view}
      <PastWorkouts
        open={past}
        onClose={() => setPast(false)}
        onPick={(s) => {
          const like = routineFromSession(s, workoutName(s.name))
          set((r) => {
            r.name = r.name.trim() || like.name
            r.items = like.items
          })
          setPast(false)
        }}
      />
      <ExercisePicker
        open={picking}
        multi
        onClose={() => setPicking(false)}
        onDone={(ids, asSuperset) => {
          set((r) => {
            const ss = asSuperset && ids.length > 1 ? uid() : undefined
            for (const ex of ids) r.items.push({ id: uid(), ex, sets: suggestedSets(ex), ...(ss ? { ss } : {}) })
          })
          setPicking(false)
        }}
      />
      <ReplacePicker
        ex={draft.items.find((x) => x.id === replacing)?.ex}
        have={draft.items.map((x) => x.ex)}
        onClose={() => setReplacing(null)}
        onPick={(id) => {
          set((r) => replaceItem(r.items.find((x) => x.id === replacing)!, id))
          setReplacing(null)
        }}
      />
    </div>
  )
}
