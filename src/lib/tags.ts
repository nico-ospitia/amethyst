import { computed, signal } from '@preact/signals'
import { routines, saveMany, sessions, settings, updateSettings } from './state'
import type { Routine, Session } from './types'

/**
 * Workout tags, Letterboxd style: free text ("Personal trainer", "Ana", "Hotel gym") created on the fly,
 * compared without case, kept in the user's spelling.
 */
export const normTag = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 40)
export const tagKey = (s: string) =>
  normTag(s)
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')

export interface TagInfo {
  name: string
  /** finished workouts with this tag */
  count: number
  /** start of the latest workout with this tag */
  last: number
}

/** Every tag (created, on workouts or on routines), most used first. */
export const allTags = computed<TagInfo[]>(() => {
  const m = new Map<string, TagInfo>()
  const touch = (name: string) => {
    const k = tagKey(name)
    if (!k) return null
    let t = m.get(k)
    if (!t) m.set(k, (t = { name: normTag(name), count: 0, last: 0 }))
    return t
  }
  for (const t of settings.value.tags ?? []) touch(t)
  for (const r of routines.value) for (const t of r.tags ?? []) touch(t)
  for (const s of sessions.value)
    for (const t of s.tags ?? []) {
      const info = touch(t)
      if (info && s.end) {
        info.count++
        info.last = Math.max(info.last, s.start)
      }
    }
  return [...m.values()].sort((a, b) => b.count - a.count || b.last - a.last || a.name.localeCompare(b.name))
})

export const hasTag = (tags: string[] | undefined, name: string) => !!tags?.some((t) => tagKey(t) === tagKey(name))

/** The existing spelling of a tag, or the cleaned-up new one. */
export function canonicalTag(name: string): string {
  const k = tagKey(name)
  return allTags.value.find((t) => tagKey(t.name) === k)?.name ?? normTag(name)
}

/** Remember a newly created tag so it is offered even before any workout uses it. */
export async function rememberTag(name: string): Promise<string> {
  const c = canonicalTag(name)
  if (!c) return c
  const list = settings.value.tags ?? []
  if (!list.some((t) => tagKey(t) === tagKey(c))) await updateSettings({ tags: [...list, c] })
  return c
}

export type TagMode = 'any' | 'all'

export function matchesTags(s: Pick<Session, 'tags'>, selected: string[], mode: TagMode): boolean {
  if (!selected.length) return true
  return mode === 'all' ? selected.every((t) => hasTag(s.tags, t)) : selected.some((t) => hasTag(s.tags, t))
}

/** What the History tab shows (history-filter.ts): kept while you open a workout and come back. */
export interface HistoryFilter {
  names: string[]
  tags: string[]
  /** with several tags: the workouts with any of them, or only with all */
  mode: TagMode
  /** keys of BODY_GROUPS */
  muscles: string[]
  /** only the ones with records */
  records: boolean
}
export const NO_FILTER: HistoryFilter = { names: [], tags: [], mode: 'any', muscles: [], records: false }
export const historyFilter = signal<HistoryFilter>(NO_FILTER)

function rewrite(fn: (tags: string[]) => string[] | null): { s: Session[]; r: Routine[] } {
  const s: Session[] = []
  const r: Routine[] = []
  for (const x of sessions.value) {
    const t = x.tags?.length ? fn(x.tags) : null
    if (t) s.push({ ...x, tags: t })
  }
  for (const x of routines.value) {
    const t = x.tags?.length ? fn(x.tags) : null
    if (t) r.push({ ...x, tags: t })
  }
  return { s, r }
}

/** Rename a tag everywhere. Renaming onto an existing tag merges the two. */
export async function renameTag(from: string, to: string): Promise<string | null> {
  const target = normTag(to)
  if (!target || tagKey(target) === tagKey(from) && target === normTag(from)) return null
  const other = allTags.value.find((t) => tagKey(t.name) === tagKey(target) && tagKey(t.name) !== tagKey(from))
  const name = other?.name ?? target
  const { s, r } = rewrite((tags) => {
    if (!hasTag(tags, from)) return null
    const out: string[] = []
    for (const t of tags) {
      const n = tagKey(t) === tagKey(from) ? name : t
      if (!out.some((o) => tagKey(o) === tagKey(n))) out.push(n)
    }
    return out
  })
  await saveMany(s, r)
  const list = (settings.value.tags ?? []).filter((t) => tagKey(t) !== tagKey(from) && tagKey(t) !== tagKey(name))
  await updateSettings({ tags: [...list, name] })
  const f = historyFilter.value
  if (hasTag(f.tags, from)) historyFilter.value = { ...f, tags: [...new Set(f.tags.map((t) => (tagKey(t) === tagKey(from) ? name : t)))] }
  return name
}

/** Remove a tag from every workout and routine. */
export async function deleteTag(name: string): Promise<void> {
  const { s, r } = rewrite((tags) => (hasTag(tags, name) ? tags.filter((t) => tagKey(t) !== tagKey(name)) : null))
  await saveMany(s, r)
  await updateSettings({ tags: (settings.value.tags ?? []).filter((t) => tagKey(t) !== tagKey(name)) })
  const f = historyFilter.value
  if (hasTag(f.tags, name)) historyFilter.value = { ...f, tags: f.tags.filter((t) => tagKey(t) !== tagKey(name)) }
}
