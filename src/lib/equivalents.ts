import { sessionTotals } from './stats'
import type { Session } from './types'

/*
 * "That's the weight of 156 Oscar statuettes": things with a known weight to compare the volume
 * lifted with. Weights come from the makers, museums, NASA, sports rules and the like; the ones
 * that vary (animals, fruit, clouds) are averages and say "about".
 */
export interface Thing {
  id: string
  one: string
  many: string
  /** kg */
  kg: number
  /** the fact behind the weight, shown under the comparison */
  about: string
  /** for "59% of a Perseverance Mars rover" (big things only) */
  a?: string
  /** tiny things are only used by the million (or at least the thousand) */
  tiny?: boolean
}

export const THINGS: Thing[] = [
  // tiny
  { id: 'pubic', one: 'pubic hair', many: 'pubic hairs', kg: 3e-7, tiny: true, about: 'About 0.3 mg each, by our maths: 3 cm long and 0.1 mm thick.' },
  { id: 'mosquito', one: 'mosquito', many: 'mosquitoes', kg: 2.5e-6, tiny: true, about: 'A mosquito weighs about 2.5 mg.' },
  { id: 'feather', one: 'chicken feather', many: 'chicken feathers', kg: 5e-5, tiny: true, about: 'About 0.05 g each: the 6,636 feathers plucked from one chicken weighed 340 g.' },
  { id: 'bee', one: 'honeybee', many: 'honeybees', kg: 1e-4, tiny: true, about: 'A worker honeybee weighs about 0.1 g.' },
  { id: 'carat', one: '1-carat diamond', many: '1-carat diamonds', kg: 2e-4, tiny: true, about: 'A carat is exactly 0.2 g.' },
  { id: 'tictac', one: 'Tic Tac', many: 'Tic Tacs', kg: 4.9e-4, tiny: true, about: 'One Tic Tac weighs 0.49 g.' },
  { id: 'lego', one: 'LEGO 2×4 brick', many: 'LEGO 2×4 bricks', kg: 2.3e-3, tiny: true, about: 'A classic 2×4 LEGO brick weighs about 2.3 g.' },
  { id: 'penny', one: 'US penny', many: 'US pennies', kg: 2.5e-3, tiny: true, about: 'A penny has weighed 2.5 g since 1982.' },
  { id: 'pingpong', one: 'ping-pong ball', many: 'ping-pong balls', kg: 2.7e-3, tiny: true, about: 'The rules say a table tennis ball weighs 2.7 g.' },
  { id: 'airpod', one: 'AirPods Pro earbud', many: 'AirPods Pro earbuds', kg: 5.3e-3, tiny: true, about: 'An AirPods Pro 2 earbud weighs 5.3 g.' },
  // hand-sized to car-sized
  { id: 'banana', one: 'medium banana', many: 'medium bananas', kg: 0.118, about: 'A medium banana is about 118 g, peeled.' },
  { id: 'einstein', one: "Einstein's brain", many: "Einstein's brains", kg: 1.23, about: "Einstein's brain weighed 1,230 g at his autopsy in 1955." },
  { id: 'ostrich', one: 'ostrich egg', many: 'ostrich eggs', kg: 1.4, about: 'An ostrich egg weighs about 1.4 kg.' },
  { id: 'oscar', one: 'Oscar statuette', many: 'Oscar statuettes', kg: 3.85, about: 'An Oscar weighs 8½ lb (3.85 kg).' },
  { id: 'worldcup', one: 'FIFA World Cup trophy', many: 'FIFA World Cup trophies', kg: 6.175, about: 'The World Cup trophy is 6.175 kg of 18-carat gold.' },
  { id: 'giraffe', one: "giraffe's heart", many: 'giraffe hearts', kg: 11, about: "A giraffe's heart weighs about 11 kg." },
  { id: 'stanley', one: 'Stanley Cup', many: 'Stanley Cups', kg: 15.5, about: 'The Stanley Cup weighs 34½ lb (15.5 kg).' },
  { id: 'coffee', one: 'sack of Colombian coffee', many: 'sacks of Colombian coffee', kg: 70, about: 'Colombia exports its green coffee in 70 kg sacks.' },
  { id: 'sputnik', one: 'Sputnik 1', many: 'Sputnik 1 satellites', kg: 83.6, about: 'Sputnik 1, the first satellite, weighed 83.6 kg.' },
  { id: 'whaleheart', one: "blue whale's heart", many: 'blue whale hearts', kg: 180, about: "The blue whale's heart at the Royal Ontario Museum weighs 180 kg." },
  { id: 'harambe', one: 'Harambe', many: 'Harambes', kg: 190, about: 'Harambe, the Cincinnati Zoo gorilla, weighed 419 lb (190 kg).' },
  { id: 'konishiki', one: 'Konishiki', many: 'Konishikis', kg: 287, about: 'Konishiki, the sumo wrestler, weighed 287 kg at his heaviest.' },
  { id: 'steinway', one: 'Steinway concert grand', many: 'Steinway concert grands', kg: 480, a: 'a Steinway concert grand', about: 'A Steinway Model D concert grand piano weighs 480 kg.' },
  { id: 'libertybell', one: 'Liberty Bell', many: 'Liberty Bells', kg: 943, a: 'the Liberty Bell', about: 'The Liberty Bell weighs 2,080 lb (943 kg).' },
  { id: 'perseverance', one: 'Perseverance Mars rover', many: 'Perseverance Mars rovers', kg: 1025, a: 'the Perseverance Mars rover', about: 'NASA’s Perseverance rover weighs 1,025 kg on Earth.' },
  { id: 'delorean', one: 'DeLorean DMC-12', many: 'DeLorean DMC-12s', kg: 1230, a: 'a DeLorean DMC-12', about: 'A DeLorean DMC-12 weighs 1,230 kg, flux capacitor not included.' },
  // huge
  { id: 'hubble', one: 'Hubble Space Telescope', many: 'Hubble Space Telescopes', kg: 12_200, a: 'the Hubble Space Telescope', about: 'Hubble has weighed 12,200 kg since its last repair in 2009.' },
  { id: 'bigben', one: 'Big Ben bell', many: 'Big Ben bells', kg: 13_700, a: 'Big Ben', about: 'Big Ben, the Great Bell, weighs 13.7 tonnes.' },
  { id: 'cloud', one: 'cumulus cloud', many: 'cumulus clouds', kg: 500_000, a: 'a cumulus cloud', about: 'The water in a 1 km cumulus cloud weighs about 500 tonnes.' },
  { id: 'pool', one: 'Olympic pool of water', many: 'Olympic pools of water', kg: 2_500_000, a: 'an Olympic pool of water', about: 'An Olympic pool, 50 × 25 × 2 m, holds 2,500 tonnes of water.' },
  { id: 'eiffel', one: 'Eiffel Tower', many: 'Eiffel Towers', kg: 10_100_000, a: 'the Eiffel Tower', about: 'The Eiffel Tower weighs 10,100 tonnes.' },
]

export interface Equivalent {
  thing: Thing
  /** how many of the thing the volume weighs */
  count: number
  /** "156 Oscar statuettes", "10.2 million Tic Tacs", "59% of the Perseverance Mars rover" */
  text: string
}

/** Useful comparisons only: tiny things by the thousand, others 1–5,000 of them, big ones from 1% (giants) or 50%. */
export function fits(t: Thing, kg: number): boolean {
  const n = kg / t.kg
  if (t.tiny) return n >= 1000
  if (n >= 1 && n <= 5000) return true
  if (!t.a) return false
  return n >= (t.kg >= 100_000 ? 0.01 : 0.5) && n < 1
}

export function fmtCount(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} billion`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} million`
  if (n >= 10) return Math.round(n).toLocaleString('en-US')
  return String(Math.round(n * 10) / 10)
}

export function describe(t: Thing, kg: number): Equivalent {
  const count = kg / t.kg
  if (count < 1) {
    const pct = count * 100
    return { thing: t, count, text: `${pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct)}% of ${t.a}` }
  }
  const shown = fmtCount(count)
  return { thing: t, count, text: `${shown} ${shown === '1' ? t.one : t.many}` }
}

/** FNV-1a: a stable "random" number from a session id. */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** A comparison for `kg`, picked at random (stable for the same seed), avoiding the things in `avoid`. */
export function pickEquivalent(kg: number, seed: string, avoid: string[] = []): Equivalent | null {
  if (!(kg > 0)) return null
  const all = THINGS.filter((t) => fits(t, kg))
  if (!all.length) return null
  const fresh = all.filter((t) => !avoid.includes(t.id))
  const list = fresh.length ? fresh : all
  return describe(list[hash(seed) % list.length], kg)
}

/** How many recent workouts can't repeat a comparison. */
export const NO_REPEAT = 10

/** One comparison per finished workout, oldest first, never the same as one of the last few workouts. */
export function workoutEquivalents(sessions: Session[]): Map<string, Equivalent> {
  const out = new Map<string, Equivalent>()
  const recent: string[] = []
  const done = sessions.filter((s) => s.end).sort((a, b) => a.start - b.start)
  for (const s of done) {
    const e = pickEquivalent(sessionTotals(s).volume, s.id, recent)
    if (!e) continue
    out.set(s.id, e)
    recent.push(e.thing.id)
    if (recent.length > NO_REPEAT) recent.shift()
  }
  return out
}
