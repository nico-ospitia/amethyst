import { readdirSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { describe as describeThing, THINGS } from '../src/lib/equivalents'
import { ES, ES_NOUNS } from '../src/lib/es'
import { listAnd, tr, trIn, uiLang } from '../src/lib/i18n'
import { defaultWorkoutName, fmtMonth, plural, relativeDay, weekdayLetter, workoutName } from '../src/lib/util'

// Every source file, read as text: the texts the app shows are the literals passed to tr(), trIn() and msg().
const SRC = new URL('../src/', import.meta.url)
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f))
const code = files.map((f) => [f, readFileSync(new URL(f, SRC), 'utf8')] as const)

/** The string value of a JS string literal written with ' or ". */
const unquote = (lit: string) => lit.slice(1, -1).replace(/\\(.)/g, '$1')
const STR = String.raw`('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")`

const used = new Map<string, string>()
const contextKeys = new Set<string>()
const nouns = new Set<string>()
for (const [f, s] of code) {
  for (const m of s.matchAll(new RegExp(String.raw`\b(?:tr|msg)\(\s*` + STR, 'g'))) used.set(unquote(m[1]), f)
  for (const m of s.matchAll(new RegExp(String.raw`\btrIn\(\s*` + STR + String.raw`\s*,\s*` + STR, 'g'))) used.set(unquote(m[2]), f)
  for (const m of s.matchAll(/\bplural\((?:[^()]|\([^()]*\))*?,\s*'([a-z ]+)'/g)) nouns.add(m[1])
  for (const m of s.matchAll(/trIn\(\s*'(\w+)'/g)) contextKeys.add(m[1])
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

afterEach(() => {
  uiLang.value = 'en'
})

describe('Spanish dictionary', () => {
  it('finds the texts in the source', () => {
    expect(used.size).toBeGreaterThan(600)
    expect(used.get('Finish workout')).toBe('screens/session.tsx')
  })

  it('has a translation for every text in the app', () => {
    const missing = [...used].filter(([en]) => !(en in ES)).map(([en, f]) => `${f}: ${en}`)
    expect(missing).toEqual([])
  })

  it('keeps every {placeholder} of the English text', () => {
    const wrong = Object.entries(ES).filter(([en, es]) => placeholders(en.replace(/^\w+\|/, '')).join() !== placeholders(es).join())
    expect(wrong).toEqual([])
  })

  it('has no translations left over from texts the app no longer shows', () => {
    const stale = Object.keys(ES).filter((k) => {
      const [ctx, en] = k.includes('|') ? k.split('|') : ['', k]
      return !used.has(en) || (ctx !== '' && !contextKeys.has(ctx))
    })
    expect(stale).toEqual([])
    expect(Object.values(ES).every((es) => es.trim() === es && es.length > 0)).toBe(true)
  })

  it('uses only fixed texts as keys, never built ones', () => {
    const built = code.flatMap(([f, s]) => [...s.matchAll(/\b(?:tr|msg|trIn)\(\s*`/g)].map(() => f))
    expect(built).toEqual([])
  })

  it('knows the Spanish of every noun that is counted', () => {
    expect([...nouns].filter((n) => !ES_NOUNS[n])).toEqual([])
    expect(Object.keys(ES_NOUNS).filter((n) => !nouns.has(n))).toEqual([])
  })
})

describe('switching language', () => {
  it('speaks English by default and Spanish when asked', () => {
    expect(tr('Finish workout')).toBe('Finish workout')
    uiLang.value = 'es'
    expect(tr('Finish workout')).toBe('Terminar entrenamiento')
    expect(tr('Untranslated text')).toBe('Untranslated text')
  })

  it('fills in placeholders in both languages', () => {
    expect(tr('set {n} of {name}', { n: 2, name: 'Squat' })).toBe('set 2 of Squat')
    expect(tr('Rest {time}', { time: '1:30' })).toBe('Rest 1:30')
    uiLang.value = 'es'
    expect(tr('set {n} of {name}', { n: 2, name: 'Sentadilla' })).toBe('serie 2 de Sentadilla')
    expect(tr('Rest {time}', { time: '1:30' })).toBe('Descanso 1:30')
    expect(tr('Superset · next: {name}, set {n}', { name: 'Remo', n: 3 })).toBe('Superserie · sigue: Remo, serie 3')
  })

  it('gives a short label to the Workout tab only', () => {
    expect(trIn('tab', 'Workout')).toBe('Workout')
    uiLang.value = 'es'
    expect(trIn('tab', 'Workout')).toBe('Entrenar')
    expect(tr('Workout')).toBe('Entrenamiento')
    expect(trIn('tab', 'History')).toBe('Historial')
  })

  it('counts in Spanish', () => {
    expect(plural(1, 'set')).toBe('1 set')
    expect(plural(3, 'new record')).toBe('3 new records')
    uiLang.value = 'es'
    expect(plural(1, 'set')).toBe('1 serie')
    expect(plural(3, 'new record')).toBe('3 récords nuevos')
    expect(listAnd(['Pierna', 'Empuje', 'Correr'])).toBe('Pierna, Empuje y Correr')
  })

  it('writes dates in Spanish', () => {
    const d = new Date(2026, 10, 24, 18, 10).getTime()
    expect(fmtMonth(d)).toBe('November 2026')
    expect(weekdayLetter(3)).toBe('W')
    uiLang.value = 'es'
    expect(fmtMonth(d)).toBe('Noviembre de 2026')
    expect([0, 1, 2, 3, 4, 5, 6].map(weekdayLetter).join('')).toBe('DLMXJVS')
    expect(relativeDay(Date.now())).toBe('hoy')
  })

  it('shows the names a workout got on its own in the current language', () => {
    const evening = new Date(2026, 10, 24, 18).getTime()
    expect(defaultWorkoutName(evening)).toBe('Evening workout')
    uiLang.value = 'es'
    expect(defaultWorkoutName(evening)).toBe('Entrenamiento de la noche')
    expect(workoutName('Evening workout')).toBe('Entrenamiento de la noche')
    expect(workoutName('Pull day')).toBe('Pull day')
    uiLang.value = 'en'
    expect(workoutName('Entrenamiento de la noche')).toBe('Evening workout')
  })

  it('compares the weight with things in Spanish', () => {
    const oscar = THINGS.find((t) => t.id === 'oscar')!
    const e = describeThing(oscar, 600)
    expect(e.text).toBe('156 Oscar statuettes')
    uiLang.value = 'es'
    expect(e.text).toBe('156 estatuillas del Óscar')
    expect(e.about).toBe('Un Óscar pesa 8½ lb (3.85 kg).')
  })
})
