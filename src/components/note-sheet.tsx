import { StickyNote } from 'lucide-preact'
import { useState } from 'preact/hooks'
import type { SetEntry } from '../lib/types'
import { Chip, Segmented, Sheet } from './ui'

export const EXERCISE_NOTE_IDEAS = ['Slow tempo', 'Tempo 3-1-1', 'Paused reps', 'Explosive', 'Drop sets', 'Wide grip', 'Close grip', 'Felt strong', 'Felt tired', 'Some pain']
export const SET_NOTE_IDEAS = ['Slow tempo', 'Paused', 'Explosive', 'Partial reps', 'Spotter helped', 'Felt easy', 'Felt hard', 'Some pain']

const SET_TYPES: { value: SetEntry['type']; label: string }[] = [
  { value: 'n', label: 'Normal' },
  { value: 'w', label: 'Warm-up' },
  { value: 'd', label: 'Drop set' },
  { value: 'f', label: 'Failure' },
]

function NoteForm(props: {
  value?: string
  ideas: string[]
  lastNote?: { date: string; text: string }
  type?: SetEntry['type']
  placeholder: string
  onSave: (note: string | undefined, type?: SetEntry['type']) => void
}) {
  const [text, setText] = useState(props.value ?? '')
  const [type, setType] = useState(props.type)
  const add = (idea: string) => setText((t) => (t.trim() ? `${t.trim().replace(/[.,;]$/, '')}, ${idea.toLowerCase()}` : idea))
  const save = () => props.onSave(text.trim() || undefined, type)
  return (
    <>
      {type && (
        <div class="note-type">
          <span class="field-label">Set type</span>
          <Segmented small label="Set type" value={type} options={SET_TYPES} onChange={setType} />
        </div>
      )}
      <textarea
        class="note-in note-big"
        rows={3}
        placeholder={props.placeholder}
        value={text}
        onInput={(e) => setText(e.currentTarget.value)}
        autofocus
        aria-label="Note"
      />
      <div class="chips note-ideas" role="group" aria-label="Quick notes">
        {props.ideas.map((idea) => (
          <Chip key={idea} onClick={() => add(idea)}>
            + {idea}
          </Chip>
        ))}
      </div>
      {props.lastNote && props.lastNote.text !== text && (
        <button class="last-note" onClick={() => setText(props.lastNote!.text)}>
          <StickyNote size={16} aria-hidden="true" />
          <span class="grow">
            <span class="muted small-text block">Last note · {props.lastNote.date} — tap to reuse</span>
            {props.lastNote.text}
          </span>
        </button>
      )}
      <div class="row-gap note-actions">
        {props.value && (
          <button class="btn btn-ghost danger" onClick={() => props.onSave(undefined, type)}>
            Delete note
          </button>
        )}
        <button class="btn btn-primary grow" onClick={save}>
          Save
        </button>
      </div>
    </>
  )
}

/**
 * Write a note for an exercise in a workout or for a single set (tempo, drop-set weights, grip…).
 * For sets, the same sheet also changes the set type.
 */
export function NoteSheet(props: {
  open: boolean
  onClose: () => void
  title: string
  value?: string
  ideas: string[]
  lastNote?: { date: string; text: string }
  /** pass for set notes to show the set-type picker */
  type?: SetEntry['type']
  placeholder: string
  onSave: (note: string | undefined, type?: SetEntry['type']) => void
}) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.title}>
      {props.open && (
        <NoteForm
          value={props.value}
          ideas={props.ideas}
          lastNote={props.lastNote}
          type={props.type}
          placeholder={props.placeholder}
          onSave={(n, t) => {
            props.onSave(n, t)
            props.onClose()
          }}
        />
      )}
    </Sheet>
  )
}
