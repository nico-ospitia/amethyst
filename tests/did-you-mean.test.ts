import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { didYouMean } from '../src/lib/did-you-mean'
import { EMPTY_FILTERS, type Filters, search } from '../src/lib/exercises'
import type { Exercise } from '../src/lib/types'

const lib = (JSON.parse(readFileSync(new URL('../public/data/exercises.json', import.meta.url), 'utf8')) as { ex: Exercise[] }).ex
const ask = (q: string, lang: 'en' | 'es' = 'en', filters: Filters = EMPTY_FILTERS) => didYouMean(lib, q, filters, lang)
const found = (q: string, lang: 'en' | 'es', filters: Filters = EMPTY_FILTERS) => search(lib, q, filters, lang, new Map()).length

describe('did you mean', () => {
  it('fixes spelling mistakes in English', () => {
    expect(ask('sqaut')[0]).toBe('squat')
    expect(ask('dumbel')[0]).toBe('dumbbell')
    expect(ask('shouder press')[0]).toBe('shoulder press')
    expect(ask('romanain deadlift')[0]).toBe('romanian deadlift')
    expect(ask('leg extention')[0]).toBe('leg extension')
  })
  it('fixes spelling mistakes in Spanish, made by ear too, and writes the accents', () => {
    expect(ask('sentadiya', 'es')[0]).toBe('sentadilla')
    expect(ask('press vanca', 'es')[0]).toBe('press banca')
    expect(ask('extencion de tricep', 'es')[0]).toBe('extensión de tricep')
    expect(ask('sentadila bulgra', 'es')[0]).toBe('sentadilla búlgara')
    expect(ask('kuadriceps', 'es')[0]).toBe('cuádriceps')
  })
  it('understands either language whatever the app speaks', () => {
    expect(ask('mancuerma', 'en')[0]).toBe('mancuerna')
    expect(ask('deadlfit', 'es')[0]).toBe('deadlift')
  })
  it('splits and joins words', () => {
    expect(ask('pesomuerto', 'es')[0]).toBe('peso muerto')
    expect(ask('dumbbell benchpress')[0]).toBe('dumbbell bench press')
    expect(ask('dead lft')).toContain('deadlift')
  })
  it('drops a word when all of them together find nothing', () => {
    expect(ask('press banca xyz', 'es')[0]).toBe('press banca')
    expect(ask('remo sentadilla polea', 'es')[0]).toBe('remo polea')
  })
  it('only suggests what finds something, with the filters on too, and at most two', () => {
    const filters = { ...EMPTY_FILTERS, equipment: ['kettlebell'] }
    for (const [q, lang] of [['planca', 'es'], ['rwo', 'en'], ['vicep', 'es'], ['hip thrsut', 'en'], ['zancda', 'es']] as const) {
      expect(found(q, lang)).toBe(0)
      const plain = ask(q, lang)
      expect(plain.length).toBeGreaterThan(0)
      expect(plain.length).toBeLessThanOrEqual(2)
      for (const s of plain) expect(found(s, lang)).toBeGreaterThan(0)
      for (const s of ask(q, lang, filters)) expect(found(s, lang, filters)).toBeGreaterThan(0)
    }
  })
  it('says nothing when nothing is close', () => {
    expect(ask('xyzzy')).toEqual([])
    expect(ask('qqqq')).toEqual([])
    expect(ask('   ')).toEqual([])
  })
})
