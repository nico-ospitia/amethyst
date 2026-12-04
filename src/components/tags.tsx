import { Check, Pencil, Plus, Tag, Trash2, X } from 'lucide-preact'
import { useMemo, useState } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { allTags, deleteTag, hasTag, normTag, rememberTag, renameTag, tagKey } from '../lib/tags'
import { plural, relativeDay } from '../lib/util'
import { confirm, Sheet, toast } from './ui'

export function TagChips(props: { tags?: string[]; small?: boolean }) {
  if (!props.tags?.length) return null
  return (
    <span class={`tag-chips ${props.small ? 'small' : ''}`}>
      {props.tags.map((t) => (
        <span key={t} class="tag-chip">
          <Tag size={props.small ? 11 : 13} aria-hidden="true" />
          {t}
        </span>
      ))}
    </span>
  )
}

function PickerBody(props: { value: string[]; onChange: (tags: string[]) => void; onDone: () => void }) {
  const [q, setQ] = useState('')
  const list = allTags.value
  const nq = tagKey(q)
  const shown = nq ? list.filter((t) => tagKey(t.name).includes(nq)) : list
  const exact = list.some((t) => tagKey(t.name) === nq)
  const toggle = (name: string) =>
    props.onChange(hasTag(props.value, name) ? props.value.filter((t) => tagKey(t) !== tagKey(name)) : [...props.value, name])
  const create = async () => {
    const name = normTag(q)
    if (!name) return
    const c = await rememberTag(name)
    if (!hasTag(props.value, c)) props.onChange([...props.value, c])
    setQ('')
  }
  return (
    <>
      <form
        class="tag-new"
        onSubmit={(e) => {
          e.preventDefault()
          if (nq && exact) {
            const t = list.find((x) => tagKey(x.name) === nq)!
            if (!hasTag(props.value, t.name)) toggle(t.name)
            setQ('')
          } else void create()
        }}
      >
        <Tag size={18} aria-hidden="true" />
        <input
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
          placeholder={tr('Search or create: Personal trainer, Ana…')}
          aria-label={tr('Search or create a tag')}
          maxLength={40}
          enterKeyHint="done"
          autoComplete="off"
        />
      </form>
      {nq && !exact && (
        <button class="btn btn-primary wide create-tag" onClick={create}>
          <Plus size={18} /> {tr('Create “{tag}”', { tag: normTag(q) })}
        </button>
      )}
      {shown.length > 0 ? (
        <ul class="tag-list" aria-label={tr('Tags')}>
          {shown.map((t) => {
            const on = hasTag(props.value, t.name)
            return (
              <li key={t.name}>
                <button class={`tag-option ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(t.name)}>
                  <span class="tag-check" aria-hidden="true">
                    {on ? <Check size={16} strokeWidth={3} /> : <Tag size={15} />}
                  </span>
                  <span class="grow">{t.name}</span>
                  <span class="muted small-text">{t.count ? plural(t.count, 'workout') : tr('new')}</span>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        !nq && (
          <p class="muted small-text">
            {tr('Tags group your workouts: who you trained with (“Personal trainer”, a friend\'s name), where (“Home gym”) or anything else. Type one above to create it.')}
          </p>
        )
      )}
      <button class="btn btn-ghost wide" onClick={props.onDone}>
        {tr('Done')}
      </button>
    </>
  )
}

/** Pick tags for a workout or a routine; new tags are created by typing them. */
export function TagPicker(props: { open: boolean; onClose: () => void; value: string[]; onChange: (tags: string[]) => void; title?: string }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title={props.title ?? tr('Tags')}>
      {props.open && <PickerBody value={props.value} onChange={props.onChange} onDone={props.onClose} />}
    </Sheet>
  )
}

/** Tag chips plus an edit button, used on workouts and routines. */
export function TagRow(props: { tags?: string[]; onChange: (tags: string[] | undefined) => void; hint?: string }) {
  const [open, setOpen] = useState(false)
  const tags = props.tags ?? []
  return (
    <div class="tag-row">
      {tags.length > 0 ? (
        <button class="tag-row-btn" onClick={() => setOpen(true)} aria-label={tr('Tags: {tags}. Edit tags', { tags: tags.join(', ') })}>
          <TagChips tags={tags} />
          <span class="tag-edit">
            <Pencil size={14} /> {tr('Edit')}
          </span>
        </button>
      ) : (
        <button class="chip chip-add" onClick={() => setOpen(true)}>
          <Tag size={14} /> <span class="chip-text">{props.hint ?? tr('Add tags')}</span>
        </button>
      )}
      <TagPicker open={open} onClose={() => setOpen(false)} value={tags} onChange={(t) => props.onChange(t.length ? t : undefined)} />
    </div>
  )
}

function ManageRow(props: { name: string; count: number; last: number; onShow?: (tag: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(props.name)
  if (editing)
    return (
      <li class="manage-row">
        <form
          class="row-gap grow"
          onSubmit={async (e) => {
            e.preventDefault()
            const merged = allTags.value.some((t) => tagKey(t.name) === tagKey(text) && tagKey(t.name) !== tagKey(props.name))
            if (
              merged &&
              !(await confirm(tr('Merge into “{tag}”?', { tag: normTag(text) }), {
                body: tr('Workouts tagged “{old}” will get “{tag}” instead.', { old: props.name, tag: normTag(text) }),
                ok: tr('Merge'),
              }))
            )
              return
            const name = await renameTag(props.name, text)
            if (name) toast(merged ? tr('Merged into “{tag}”', { tag: name }) : tr('Renamed to “{tag}”', { tag: name }))
            setEditing(false)
          }}
        >
          <input class="grow" value={text} onInput={(e) => setText(e.currentTarget.value)} aria-label={tr('New name for {tag}', { tag: props.name })} maxLength={40} autofocus />
          <button class="icon-btn small" type="submit" aria-label={tr('Save name')}>
            <Check size={18} />
          </button>
          <button class="icon-btn small" type="button" aria-label={tr('Cancel')} onClick={() => (setText(props.name), setEditing(false))}>
            <X size={18} />
          </button>
        </form>
      </li>
    )
  return (
    <li class="manage-row">
      <button class="grow manage-main" onClick={() => props.onShow?.(props.name)} disabled={!props.onShow || !props.count}>
        <span class="tag-chip">
          <Tag size={13} aria-hidden="true" />
          {props.name}
        </span>
        <span class="muted small-text block">
          {props.count ? `${plural(props.count, 'workout')} · ${tr('last {date}', { date: relativeDay(props.last) })}` : tr('Not used yet')}
        </span>
      </button>
      <button class="icon-btn small" aria-label={tr('Rename {tag}', { tag: props.name })} onClick={() => setEditing(true)}>
        <Pencil size={17} />
      </button>
      <button
        class="icon-btn small danger"
        aria-label={tr('Delete {tag}', { tag: props.name })}
        onClick={async () => {
          if (
            !(await confirm(tr('Delete “{name}”?', { name: props.name }), {
              body: props.count ? tr('It will be removed from {workouts}. The workouts stay.', { workouts: plural(props.count, 'workout') }) : undefined,
              ok: tr('Delete'),
              danger: true,
            }))
          )
            return
          await deleteTag(props.name)
          toast(tr('Tag deleted'))
        }}
      >
        <Trash2 size={17} />
      </button>
    </li>
  )
}

/** All tags with how often they are used; rename, merge or delete them. */
export function ManageTags(props: { open: boolean; onClose: () => void; onShow?: (tag: string) => void }) {
  const list = allTags.value
  const total = useMemo(() => list.length, [list])
  return (
    <Sheet open={props.open} onClose={props.onClose} title={tr('Tags ({n})', { n: total })}>
      {list.length ? (
        <ul class="manage-list">
          {list.map((t) => (
            <ManageRow key={t.name} name={t.name} count={t.count} last={t.last} onShow={props.onShow} />
          ))}
        </ul>
      ) : (
        <p class="muted">{tr('No tags yet. Add one to a workout (for example “Personal trainer”) and it shows up here.')}</p>
      )}
    </Sheet>
  )
}
