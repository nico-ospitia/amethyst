import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Instructions } from '../src/lib/exercises'
import type { Exercise } from '../src/lib/types'

const data = <T>(name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8')) as T
const { ex: exercises } = data<{ ex: Exercise[] }>('exercises.json')
const { steps, from } = data<Instructions>('instructions.json')

describe('how each exercise is done', () => {
  it('is there for all of them, and for nothing else', () => {
    expect(Object.keys(steps).sort()).toEqual(exercises.map((e) => e.id).sort())
    for (const [id, list] of Object.entries(steps)) {
      expect(list.length, id).toBeGreaterThan(0)
      for (const s of list) expect(s.trim().length, id).toBeGreaterThan(5)
    }
  })

  it('says where it comes from when it was written for the app', () => {
    const wrong: string[] = []
    for (const [id, pages] of Object.entries(from)) {
      if (!steps[id]) wrong.push(`${id}: no steps`)
      for (const [name, url] of pages) if (!name || !/^https:\/\/[^\s"<>]+$/.test(url)) wrong.push(`${id}: ${name} ${url}`)
      if (new Set(pages.map(([, url]) => url)).size !== pages.length) wrong.push(`${id}: the same page twice`)
    }
    expect(wrong).toEqual([])
    // nobody explains this one: its page in the app says so
    expect(Object.keys(from).filter((id) => !from[id].length)).toEqual(['CALF_BIASED_HAMSTRING_SCOOP'])
  })

  it('takes a few short steps', () => {
    const wrong: string[] = []
    for (const id of Object.keys(from)) {
      if (steps[id].length < 2 || steps[id].length > 6) wrong.push(`${id}: ${steps[id].length} steps`)
      for (const s of steps[id]) if (s.length > 220 || !/^[A-Z].*[.!]$/.test(s)) wrong.push(`${id}: ${s}`)
    }
    expect(wrong).toEqual([])
  })
})
