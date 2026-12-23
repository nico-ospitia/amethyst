import { ChevronRight, LibraryBig } from 'lucide-preact'
import { useState } from 'preact/hooks'
import { exName, getEx } from '../lib/exercises'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { history, saveRoutine, settings } from '../lib/state'
import { TEMPLATES } from '../lib/templates'
import type { Routine, Session } from '../lib/types'
import { fmtDate, workoutName } from '../lib/util'
import { Sheet, toast } from './ui'

interface SaveProps {
  open: boolean
  onClose: () => void
  /** the name it starts with */
  name: string
  /** something to know before saving it */
  hint?: string
  make: (name: string) => Routine | Promise<Routine>
}

/** Asks for a name and saves the routine `make` builds with it. */
export function SaveRoutine(props: SaveProps) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title={tr('Save as routine')}>
      <SaveForm {...props} />
    </Sheet>
  )
}

function SaveForm(props: SaveProps) {
  const [name, setName] = useState(props.name)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        await saveRoutine(await props.make(name.trim()))
        props.onClose()
        toast(tr('Routine saved'))
      }}
    >
      <label class="field">
        <span>{tr('Routine name')}</span>
        <input value={name} onInput={(e) => setName(e.currentTarget.value)} autofocus />
      </label>
      {props.hint && <p class="muted small-text">{props.hint}</p>}
      <button class="btn btn-primary wide" type="submit" disabled={!name.trim()}>
        {tr('Save routine')}
      </button>
    </form>
  )
}

/** The way to the library of routines. */
export const LibraryCard = () => (
  <button class="card notice" onClick={() => go('templates')}>
    <span class="tile-icon" aria-hidden="true">
      <LibraryBig size={20} />
    </span>
    <span class="grow">
      <strong>{tr('Routine library')}</strong>
      <span class="muted block small-text">{tr('{n} ready to use: at home, with basic gear or at the gym', { n: TEMPLATES.length })}</span>
    </span>
    <ChevronRight size={18} class="chev" aria-hidden="true" />
  </button>
)

/** How many show at first, and with each "Show more". */
const PAGE = 30

/** The finished workouts, newest first, to make a routine from one. */
export function PastWorkouts(props: { open: boolean; onClose: () => void; onPick: (s: Session) => void }) {
  const [limit, setLimit] = useState(PAGE)
  const { lang } = settings.value
  const list = history.value
  return (
    <Sheet open={props.open} onClose={props.onClose} title={tr('From a past workout')}>
      <ul class="plain-list past-list">
        {list.slice(0, limit).map((s) => (
          <li key={s.id}>
            <button class="hist-row" onClick={() => props.onPick(s)}>
              <span class="row-between">
                <strong>{workoutName(s.name)}</strong>
                <span class="muted small-text">{fmtDate(s.start)}</span>
              </span>
              <span class="muted small-text past-ex">{s.entries.map((e) => exName(getEx(e.ex), lang)).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > limit && (
        <button class="btn btn-ghost wide" onClick={() => setLimit(limit + PAGE)}>
          {tr('Show more ({n})', { n: list.length - limit })}
        </button>
      )}
    </Sheet>
  )
}
