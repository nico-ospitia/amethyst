import { describe, expect, it } from 'vitest'
import { initStorage } from '../src/lib/db'
import { routines, sessions } from '../src/lib/state'
import { allTags, deleteTag, matchesTags, renameTag, tagKey } from '../src/lib/tags'
import type { Session } from '../src/lib/types'

const mk = (id: string, start: number, tags: string[]): Session => ({ id, name: id, start, end: start + 1, entries: [], tags })

describe('tags', () => {
  it('compares tags without case, accents or extra spaces', () => {
    expect(tagKey('  Personal   Trainer ')).toBe(tagKey('personal trainer'))
    expect(tagKey('María')).toBe(tagKey('maria'))
  })

  it('filters workouts by any or all selected tags', () => {
    const s = { tags: ['Personal trainer', 'Ana'] }
    expect(matchesTags(s, [], 'any')).toBe(true)
    expect(matchesTags(s, ['ana', 'Home gym'], 'any')).toBe(true)
    expect(matchesTags(s, ['ana', 'Home gym'], 'all')).toBe(false)
    expect(matchesTags(s, ['ANA', 'personal trainer'], 'all')).toBe(true)
    expect(matchesTags({}, ['Ana'], 'any')).toBe(false)
  })

  it('counts, renames, merges and deletes tags everywhere', async () => {
    await initStorage() // no IndexedDB in node: in-memory storage
    sessions.value = [mk('a', 1, ['Personal trainer', 'Ana']), mk('b', 2, ['personal trainer']), mk('c', 3, ['Home gym'])]
    routines.value = [{ id: 'r', name: 'PT', items: [], created: 0, updated: 0, tags: ['Personal trainer'] }]
    expect(allTags.value.map((t) => [t.name, t.count])).toEqual([
      ['Personal trainer', 2],
      ['Home gym', 1],
      ['Ana', 1],
    ])

    await renameTag('personal trainer', 'Coach Luis')
    expect(sessions.value.map((s) => s.tags)).toEqual([['Coach Luis', 'Ana'], ['Coach Luis'], ['Home gym']])
    expect(routines.value[0].tags).toEqual(['Coach Luis'])

    await renameTag('Ana', 'coach luis') // merges into the existing tag
    expect(sessions.value[0].tags).toEqual(['Coach Luis'])

    await deleteTag('home gym')
    expect(sessions.value[2].tags).toEqual([])
    expect(allTags.value.map((t) => t.name)).toEqual(['Coach Luis'])
  })
})
