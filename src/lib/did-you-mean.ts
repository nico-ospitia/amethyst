import { type Filters, matches, norm, passesFilters, queryTokens, SYNONYMS } from './exercises'
import type { Exercise, Settings } from './types'

/** A word the search knows: in how many names it is, by language, and how each one writes it ("biceps", "bíceps"). */
interface Word {
  en: number
  es: number
  text: { en?: string; es?: string }
}

/** Synonyms that are in no exercise's name, so nothing else says how they're written. */
const WRITTEN: Record<string, string> = { muneca: 'muñeca', elastico: 'elástico', elastica: 'elástica', gluteo: 'glúteo', maquinas: 'máquinas', frances: 'francés', rompecraneos: 'rompecráneos', cajon: 'cajón', escalon: 'escalón', jalon: 'jalón', flexion: 'flexión', elevacion: 'elevación' }

const known = new WeakMap<Exercise[], Map<string, Word>>()

/** Every word in the names and aliases of `list`, plus the synonyms the search understands. */
function vocabulary(list: Exercise[]): Map<string, Word> {
  let words = known.get(list)
  if (words) return words
  words = new Map()
  const add = (name: string, lang: 'en' | 'es') => {
    for (const text of name.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
      const key = norm(text)
      if (key.length < 3 || /^\d/.test(key) || key.includes(' ')) continue
      const w = words!.get(key) ?? { en: 0, es: 0, text: {} }
      // written with and without its accent: with it
      if (!w.text[lang] || w.text[lang] === key) w.text[lang] = text
      w[lang]++
      words!.set(key, w)
    }
  }
  for (const e of list) {
    add(e.en, 'en')
    add(e.es, 'es')
    for (const a of e.ae ?? []) add(a, 'en')
    for (const a of e.as ?? []) add(a, 'es')
  }
  for (const group of SYNONYMS) {
    const most = Math.max(0, ...group.map((w) => (words!.get(w)?.en ?? 0) + (words!.get(w)?.es ?? 0)))
    if (most) for (const w of group) if (w.length > 2 && !words.has(w)) words.set(w, { en: most / 4, es: most / 4, text: { en: WRITTEN[w] ?? w, es: WRITTEN[w] ?? w } })
  }
  known.set(list, words)
  return words
}

/** How a word sounds, for mistakes made by ear: "vicep", "sentadiya", "extencion", "jimnasio". */
const sound = (s: string): string =>
  s
    .replace(/[cs]h/g, '%')
    .replace(/ph/g, 'f')
    .replace(/h/g, '')
    .replace(/qu(?=[ei])|ck/g, 'k')
    .replace(/c(?=[eiy])|z/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/v/g, 'b')
    .replace(/ll/g, 'y')
    .replace(/g(?=[ei])/g, 'j')
    .replace(/(.)\1+/g, '$1')

/** Edits (a letter more, less or different, or two swapped) from `a` to `b`, or to the start of `b` if it's unfinished. */
function edits(a: string, b: string): { whole: number; start: number } {
  let two: number[] = []
  let one = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(one[j] + 1, row[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, two[j - 2] + 1)
      row.push(d)
    }
    two = one
    one = row
  }
  return { whole: one[b.length], start: Math.min(...one) }
}

const mostEdits = (len: number) => (len < 4 ? 1 : len < 6 ? 1.6 : len < 9 ? 2.3 : 3.2)

/** The known words closest to a misspelled one, best first; 0 is the same word. */
function closest(typed: string, words: Map<string, Word>, lang: Settings['lang']): { word: string; cost: number }[] {
  const out: { word: string; cost: number }[] = []
  const heard = sound(typed)
  const far = { whole: 99, start: 99 }
  for (const [word, w] of words) {
    if (word === typed || word.length < typed.length - 3) continue
    const spelled = edits(typed, word)
    const sounded = heard.length > 2 ? edits(heard, sound(word)) : far
    let cost = Math.min(spelled.whole, sounded.whole + 0.4)
    // still typing it: "dumbel" on the way to "dumbbells"
    if (typed.length > 3) cost = Math.min(cost, spelled.start + 0.5, sounded.start + 0.8)
    if (cost > mostEdits(typed.length)) continue
    // people rarely miss the first letter, and mean common words more often than rare ones
    if (word[0] !== typed[0] && sound(word)[0] !== heard[0]) cost += 0.6
    cost -= Math.min(0.4, Math.log10(1 + w.en + w.es) * 0.16) + (w[lang] ? 0.12 : 0)
    out.push({ word, cost })
  }
  return out.sort((a, b) => a.cost - b.cost).slice(0, 12)
}

const groupOf = (word: string) => SYNONYMS.findIndex((g) => g.includes(word))
/** Two ways to write the same thing ("squat", "squats", "sentadilla"): suggesting both says nothing. */
const sameWord = (a: string, b: string) => a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1)) || (groupOf(a) >= 0 && groupOf(a) === groupOf(b))

/**
 * For a search that finds nothing: one or two searches like it that do find something with the same filters,
 * the likeliest first. Works with mistakes in English and Spanish, words run together or split, and one word too many.
 */
export function didYouMean(list: Exercise[], query: string, filters: Filters, lang: Settings['lang']): string[] {
  const pool = list.filter((e) => passesFilters(e, filters))
  const typed = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const keys = typed.map(norm)
  if (!pool.length || !keys.join('')) return []
  const words = vocabulary(list)
  const finds = (q: string) => {
    const t = queryTokens(q)
    return t.length > 0 && pool.some((e) => matches(e, t))
  }
  const show = (word: string) => words.get(word)?.text[lang] ?? words.get(word)?.text[lang === 'es' ? 'en' : 'es'] ?? word
  const swap = (at: number, count: number, by: string[]) => [...typed.slice(0, at), ...by.map(show), ...typed.slice(at + count)]
  const options: { words: string[]; cost: number; key: string }[] = []
  const add = (list: string[], cost: number, key: string) => void (list.length && options.push({ words: list, cost, key }))

  const unknown = keys.map((k, i) => (finds(k) ? -1 : i)).filter((i) => i >= 0)
  // "dead lift", "benchpress": a space too many, or one missing
  keys.forEach((k, i) => {
    if (i + 1 < keys.length) {
      const joined = k + keys[i + 1]
      if (words.has(joined)) add(swap(i, 2, [joined]), 0.3, joined)
      else if (unknown.includes(i) || unknown.includes(i + 1)) for (const c of closest(joined, words, lang).slice(0, 1)) add(swap(i, 2, [c.word]), c.cost + 0.5, c.word)
    }
    for (let c = 3; c <= k.length - 3; c++) if (words.has(k.slice(0, c)) && words.has(k.slice(c))) add(swap(i, 1, [k.slice(0, c), k.slice(c)]), 0.3, k)
  })
  if (unknown.length) {
    // the closest word for each misspelled one; the alternatives change only the first
    const near = unknown.map((i) => closest(keys[i], words, lang).filter((c) => finds(show(c.word))))
    if (near.every((n) => n.length)) {
      for (const alt of near[0]) {
        const fixed = [...typed]
        fixed[unknown[0]] = show(alt.word)
        unknown.slice(1).forEach((i, k) => (fixed[i] = show(near[k + 1][0].word)))
        add(fixed, alt.cost, alt.word)
      }
    }
    if (unknown.length < keys.length) add(typed.filter((_, i) => !unknown.includes(i)), 5, keys.filter((_, i) => !unknown.includes(i)).join(' '))
  } else {
    // every word is fine but no exercise has them all: with as many of them as possible, the first ones before the last
    const n = Math.min(keys.length, 6)
    for (let some = 1; some < 2 ** n - 1; some++) {
      const kept = typed.filter((_, i) => i < n && (some >> i) & 1)
      add(kept, 6 + (n - kept.length) * 2 + some * 0.001, kept.join(' '))
    }
  }

  const out: typeof options = []
  for (const o of options.sort((a, b) => a.cost - b.cost)) {
    if (out.length && (o.cost > out[0].cost + 0.8 || sameWord(o.key, out[0].key))) continue
    if (!finds(o.words.join(' '))) continue
    out.push(o)
    if (out.length === 2) break
  }
  return out.map((o) => o.words.join(' '))
}
