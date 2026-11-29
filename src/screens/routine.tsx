import { ArrowDown, ArrowUp, Ellipsis, Link2, Minus, Play, Plus, Trash2, Unlink2 } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { ExercisePicker, Thumb } from '../components/exercise-ui'
import { TagRow } from '../components/tags'
import { confirm, Empty, openMenu, toast, TopBar } from '../components/ui'
import { exAltName, exName, getEx } from '../lib/exercises'
import { back, go } from '../lib/router'
import { activeSession, deleteRoutine, routines, saveRoutine, settings } from '../lib/state'
import type { Routine, RoutineItem } from '../lib/types'
import { plural, uid } from '../lib/util'
import { blocks, startWorkout, suggestedSets } from '../lib/workout'

export function RoutineScreen({ id }: { id: string }) {
  const existing = routines.value.find((r) => r.id === id)
  const [draft, setDraft] = useState<Routine>(() =>
    existing ? structuredClone(existing) : { id: uid(), name: '', items: [], created: Date.now(), updated: Date.now() },
  )
  const [picking, setPicking] = useState(false)
  const lang = settings.value.lang
  if (id !== 'new' && !existing)
    return (
      <>
        <TopBar title="Routine" back />
        <Empty title="Routine not found" />
      </>
    )

  const set = (fn: (r: Routine) => void) =>
    setDraft((d) => {
      const n = structuredClone(d)
      fn(n)
      return n
    })
  const save = async () => {
    const name = draft.name.trim() || 'My routine'
    await saveRoutine({ ...draft, name, updated: Date.now() })
    toast('Routine saved')
    back('workout')
  }
  const itemMenu = (it: RoutineItem, i: number) => {
    const next = draft.items[i + 1]
    openMenu(
      [
        it.ss
          ? { label: 'Remove from superset', icon: <Unlink2 size={18} />, run: () => set((r) => (r.items[i].ss = undefined)) }
          : next
            ? {
                label: 'Superset with next exercise',
                icon: <Link2 size={18} />,
                run: () =>
                  set((r) => {
                    const ss = r.items[i + 1].ss ?? uid()
                    r.items[i].ss = ss
                    r.items[i + 1].ss = ss
                  }),
              }
            : null,
        i > 0 ? { label: 'Move up', icon: <ArrowUp size={18} />, run: () => set((r) => ([r.items[i - 1], r.items[i]] = [r.items[i], r.items[i - 1]])) } : null,
        next ? { label: 'Move down', icon: <ArrowDown size={18} />, run: () => set((r) => ([r.items[i + 1], r.items[i]] = [r.items[i], r.items[i + 1]])) } : null,
        { label: 'Remove', danger: true, icon: <Trash2 size={18} />, run: () => set((r) => r.items.splice(i, 1)) },
      ].filter(Boolean) as Parameters<typeof openMenu>[0],
      exName(getEx(it.ex), lang),
    )
  }

  let index = -1
  return (
    <div>
      <TopBar
        back
        title={existing ? 'Edit routine' : 'New routine'}
        right={
          <button class="btn btn-primary btn-sm" onClick={save}>
            Save
          </button>
        }
      />
      <div class="page">
        <label class="field">
          <span>Name</span>
          <input value={draft.name} placeholder="Push day, Legs, Full body…" onInput={(e) => set((r) => (r.name = e.currentTarget.value))} />
        </label>
        <TagRow tags={draft.tags} onChange={(t) => set((r) => (r.tags = t))} hint="Tags for these workouts (e.g. Personal trainer)" />
        {draft.items.length === 0 && <Empty title="No exercises yet">Add the exercises you do in this routine.</Empty>}
        {blocks(draft.items).map((group) => (
          <div class={group.length > 1 ? 'superset' : ''} key={group[0].id}>
            {group.length > 1 && <div class="superset-label">Superset</div>}
            {group.map(() => {
              index++
              const i = index
              const it = draft.items[i]
              const ex = getEx(it.ex)
              return (
                <div class="card routine-item" key={it.id}>
                  <Thumb ex={ex} size={44} />
                  <div class="grow">
                    <strong class="block">{exName(ex, lang)}</strong>
                    <span class="muted small-text">{exAltName(ex, lang)}</span>
                    <div class="row-gap item-controls">
                      <div class="stepper" role="group" aria-label="Sets">
                        <button class="icon-btn small" aria-label="Fewer sets" onClick={() => set((r) => (r.items[i].sets = Math.max(1, r.items[i].sets - 1)))}>
                          <Minus size={16} />
                        </button>
                        <span class="tnum">{plural(it.sets, 'set')}</span>
                        <button class="icon-btn small" aria-label="More sets" onClick={() => set((r) => (r.items[i].sets = Math.min(20, r.items[i].sets + 1)))}>
                          <Plus size={16} />
                        </button>
                      </div>
                      <input
                        class="reps-target"
                        aria-label="Target reps"
                        placeholder="reps, e.g. 8–12"
                        value={it.reps ?? ''}
                        onInput={(e) => set((r) => (r.items[i].reps = e.currentTarget.value || undefined))}
                      />
                    </div>
                    <input
                      class="item-note"
                      aria-label={`Note for ${exName(ex, lang)}`}
                      placeholder="Note: tempo, grip, drop sets… (copied into each workout)"
                      value={it.note ?? ''}
                      onInput={(e) => set((r) => (r.items[i].note = e.currentTarget.value || undefined))}
                    />
                  </div>
                  <button class="icon-btn" aria-label="Options" onClick={() => itemMenu(it, i)}>
                    <Ellipsis size={20} />
                  </button>
                </div>
              )
            })}
          </div>
        ))}
        <button class="btn btn-primary wide" onClick={() => setPicking(true)}>
          <Plus size={18} /> Add exercises
        </button>
        <textarea class="note-in" rows={2} placeholder="Notes" value={draft.note ?? ''} onInput={(e) => set((r) => (r.note = e.currentTarget.value || undefined))} />
        {existing && (
          <div class="row-gap">
            <button
              class="btn btn-ghost grow"
              onClick={async () => {
                if (activeSession.value) return toast('Finish or discard the current workout first')
                await saveRoutine({ ...draft, name: draft.name.trim() || 'My routine', updated: Date.now() })
                const s = startWorkout({ routine: { ...draft, name: draft.name.trim() || 'My routine' } })
                go('session', s.id, true)
              }}
            >
              <Play size={18} /> Start now
            </button>
            <button
              class="btn btn-ghost danger grow"
              onClick={async () => {
                if (!(await confirm('Delete this routine?', { ok: 'Delete', danger: true }))) return
                await deleteRoutine(draft.id)
                back('workout')
              }}
            >
              <Trash2 size={18} /> Delete
            </button>
          </div>
        )}
      </div>
      <ExercisePicker
        open={picking}
        multi
        onClose={() => setPicking(false)}
        onDone={(ids) => {
          set((r) => {
            for (const ex of ids) r.items.push({ id: uid(), ex, sets: suggestedSets(ex) })
          })
          setPicking(false)
        }}
      />
    </div>
  )
}
