import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Instructions, loadInstructions } from '../src/lib/exercises'
import type { Exercise } from '../src/lib/types'

const data = <T>(name: string) => JSON.parse(readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8')) as T
const { ex: exercises } = data<{ ex: Exercise[] }>('exercises.json')
const { steps, from } = data<Instructions>('instructions.json')
const spanish = data<Instructions['steps']>('instructions-es.json')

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

  it('is in Spanish too, step by step', () => {
    expect(Object.keys(spanish)).toEqual(Object.keys(steps))
    const wrong: string[] = []
    for (const [id, list] of Object.entries(spanish)) {
      if (list.length !== steps[id].length) wrong.push(`${id}: ${list.length} steps, not ${steps[id].length}`)
      list.forEach((s, i) => {
        if (s === steps[id][i] || !/^[A-ZÁÉÍÓÚÑ¡¿0-9(].*[.!?)]$/.test(s)) wrong.push(`${id}: ${s}`)
        // left in English, or with its measures
        if (/@|\b(the|and|your|with|feet|inch(es)?|lbs?|pulgadas?|libras?|millas?)\b/i.test(s)) wrong.push(`${id}: ${s}`)
      })
    }
    expect(wrong).toEqual([])
  })
})

describe('loading them', () => {
  afterEach(() => vi.unstubAllGlobals())
  const server = (files: Record<string, unknown>) => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => (asked.push(url), { ok: url in files, status: 404, json: async () => files[url] }))
    return asked
  }
  const en = { steps: { a: ['Sit.'], b: ['Stand.'] }, from: { a: [['Site', 'https://site.com']] } }

  // in this order: what loads is kept
  it('follows the language of the app, and stays in English without the Spanish file', async () => {
    let asked = server({ 'data/instructions.json': en })
    expect(await loadInstructions('en')).toEqual(en)
    expect(asked).toEqual(['data/instructions.json'])
    expect(await loadInstructions('es')).toEqual(en)
    asked = server({ 'data/instructions-es.json': { a: ['Siéntate.'], b: ['Ponte de pie.'] } })
    expect(await loadInstructions('es')).toEqual({ steps: { a: ['Siéntate.'], b: ['Ponte de pie.'] }, from: en.from })
    expect(await loadInstructions('es')).toMatchObject({ steps: { a: ['Siéntate.'] } })
    expect((await loadInstructions('en')).steps.a).toEqual(['Sit.'])
    expect(asked).toEqual(['data/instructions-es.json'])
  })
})
