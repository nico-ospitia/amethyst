import { uiLang } from './i18n'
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
  /** in Spanish; `of` is the "a"/"the" form with "de": "de un piano de cola Steinway", "del Big Ben" */
  es: { one: string; many: string; of?: string; about: string }
}

export const THINGS: Thing[] = [
  // tiny
  { id: 'pubic', one: 'pubic hair', many: 'pubic hairs', kg: 3e-7, tiny: true, about: 'About 0.3 mg each, by our maths: 3 cm long and 0.1 mm thick.', es: { one: 'vello púbico', many: 'vellos púbicos', about: 'Unos 0.3 mg cada uno, según nuestras cuentas: 3 cm de largo y 0.1 mm de grosor.' } },
  { id: 'mosquito', one: 'mosquito', many: 'mosquitoes', kg: 2.5e-6, tiny: true, about: 'A mosquito weighs about 2.5 mg.', es: { one: 'mosquito', many: 'mosquitos', about: 'Un mosquito pesa unos 2.5 mg.' } },
  { id: 'feather', one: 'chicken feather', many: 'chicken feathers', kg: 5e-5, tiny: true, about: 'About 0.05 g each: the 6,636 feathers plucked from one chicken weighed 340 g.', es: { one: 'pluma de gallina', many: 'plumas de gallina', about: 'Unos 0.05 g cada una: las 6,636 plumas de una gallina pesaron 340 g.' } },
  { id: 'bee', one: 'honeybee', many: 'honeybees', kg: 1e-4, tiny: true, about: 'A worker honeybee weighs about 0.1 g.', es: { one: 'abeja', many: 'abejas', about: 'Una abeja obrera pesa unos 0.1 g.' } },
  { id: 'carat', one: '1-carat diamond', many: '1-carat diamonds', kg: 2e-4, tiny: true, about: 'A carat is exactly 0.2 g.', es: { one: 'diamante de 1 quilate', many: 'diamantes de 1 quilate', about: 'Un quilate pesa exactamente 0.2 g.' } },
  { id: 'tictac', one: 'Tic Tac', many: 'Tic Tacs', kg: 4.9e-4, tiny: true, about: 'One Tic Tac weighs 0.49 g.', es: { one: 'Tic Tac', many: 'Tic Tacs', about: 'Un Tic Tac pesa 0.49 g.' } },
  { id: 'lego', one: 'LEGO 2×4 brick', many: 'LEGO 2×4 bricks', kg: 2.3e-3, tiny: true, about: 'A classic 2×4 LEGO brick weighs about 2.3 g.', es: { one: 'ladrillo LEGO 2×4', many: 'ladrillos LEGO 2×4', about: 'Un ladrillo LEGO clásico de 2×4 pesa unos 2.3 g.' } },
  { id: 'penny', one: 'US penny', many: 'US pennies', kg: 2.5e-3, tiny: true, about: 'A penny has weighed 2.5 g since 1982.', es: { one: 'centavo de dólar', many: 'centavos de dólar', about: 'Una moneda de un centavo de dólar pesa 2.5 g desde 1982.' } },
  { id: 'pingpong', one: 'ping-pong ball', many: 'ping-pong balls', kg: 2.7e-3, tiny: true, about: 'The rules say a table tennis ball weighs 2.7 g.', es: { one: 'pelota de ping-pong', many: 'pelotas de ping-pong', about: 'El reglamento dice que una pelota de tenis de mesa pesa 2.7 g.' } },
  { id: 'airpod', one: 'AirPods Pro earbud', many: 'AirPods Pro earbuds', kg: 5.3e-3, tiny: true, about: 'An AirPods Pro 2 earbud weighs 5.3 g.', es: { one: 'audífono AirPods Pro', many: 'audífonos AirPods Pro', about: 'Un audífono AirPods Pro 2 pesa 5.3 g.' } },
  // hand-sized to car-sized
  { id: 'banana', one: 'medium banana', many: 'medium bananas', kg: 0.118, about: 'A medium banana is about 118 g, peeled.', es: { one: 'banano mediano', many: 'bananos medianos', about: 'Un banano mediano pesa unos 118 g, pelado.' } },
  { id: 'einstein', one: "Einstein's brain", many: "Einstein's brains", kg: 1.23, about: "Einstein's brain weighed 1,230 g at his autopsy in 1955.", es: { one: 'cerebro de Einstein', many: 'cerebros de Einstein', about: 'El cerebro de Einstein pesó 1,230 g en su autopsia, en 1955.' } },
  { id: 'ostrich', one: 'ostrich egg', many: 'ostrich eggs', kg: 1.4, about: 'An ostrich egg weighs about 1.4 kg.', es: { one: 'huevo de avestruz', many: 'huevos de avestruz', about: 'Un huevo de avestruz pesa unos 1.4 kg.' } },
  { id: 'oscar', one: 'Oscar statuette', many: 'Oscar statuettes', kg: 3.85, about: 'An Oscar weighs 8½ lb (3.85 kg).', es: { one: 'estatuilla del Óscar', many: 'estatuillas del Óscar', about: 'Un Óscar pesa 8½ lb (3.85 kg).' } },
  { id: 'worldcup', one: 'FIFA World Cup trophy', many: 'FIFA World Cup trophies', kg: 6.175, about: 'The World Cup trophy is 6.175 kg of 18-carat gold.', es: { one: 'Copa Mundial de la FIFA', many: 'Copas Mundiales de la FIFA', about: 'El trofeo de la Copa Mundial son 6.175 kg de oro de 18 quilates.' } },
  { id: 'giraffe', one: "giraffe's heart", many: 'giraffe hearts', kg: 11, about: "A giraffe's heart weighs about 11 kg.", es: { one: 'corazón de jirafa', many: 'corazones de jirafa', about: 'El corazón de una jirafa pesa unos 11 kg.' } },
  { id: 'stanley', one: 'Stanley Cup', many: 'Stanley Cups', kg: 15.5, about: 'The Stanley Cup weighs 34½ lb (15.5 kg).', es: { one: 'Copa Stanley', many: 'Copas Stanley', about: 'La Copa Stanley pesa 34½ lb (15.5 kg).' } },
  { id: 'coffee', one: 'sack of Colombian coffee', many: 'sacks of Colombian coffee', kg: 70, about: 'Colombia exports its green coffee in 70 kg sacks.', es: { one: 'saco de café colombiano', many: 'sacos de café colombiano', about: 'Colombia exporta su café verde en sacos de 70 kg.' } },
  { id: 'sputnik', one: 'Sputnik 1', many: 'Sputnik 1 satellites', kg: 83.6, about: 'Sputnik 1, the first satellite, weighed 83.6 kg.', es: { one: 'Sputnik 1', many: 'satélites Sputnik 1', about: 'El Sputnik 1, el primer satélite, pesaba 83.6 kg.' } },
  { id: 'whaleheart', one: "blue whale's heart", many: 'blue whale hearts', kg: 180, about: "The blue whale's heart at the Royal Ontario Museum weighs 180 kg.", es: { one: 'corazón de ballena azul', many: 'corazones de ballena azul', about: 'El corazón de ballena azul del Museo Real de Ontario pesa 180 kg.' } },
  { id: 'harambe', one: 'Harambe', many: 'Harambes', kg: 190, about: 'Harambe, the Cincinnati Zoo gorilla, weighed 419 lb (190 kg).', es: { one: 'Harambe', many: 'Harambes', about: 'Harambe, el gorila del zoológico de Cincinnati, pesaba 419 lb (190 kg).' } },
  { id: 'konishiki', one: 'Konishiki', many: 'Konishikis', kg: 287, about: 'Konishiki, the sumo wrestler, weighed 287 kg at his heaviest.', es: { one: 'Konishiki', many: 'Konishikis', about: 'Konishiki, el luchador de sumo, llegó a pesar 287 kg.' } },
  { id: 'steinway', one: 'Steinway concert grand', many: 'Steinway concert grands', kg: 480, a: 'a Steinway concert grand', about: 'A Steinway Model D concert grand piano weighs 480 kg.', es: { one: 'piano de cola Steinway', many: 'pianos de cola Steinway', of: 'de un piano de cola Steinway', about: 'Un piano de cola de concierto Steinway Model D pesa 480 kg.' } },
  { id: 'libertybell', one: 'Liberty Bell', many: 'Liberty Bells', kg: 943, a: 'the Liberty Bell', about: 'The Liberty Bell weighs 2,080 lb (943 kg).', es: { one: 'Campana de la Libertad', many: 'Campanas de la Libertad', of: 'de la Campana de la Libertad', about: 'La Campana de la Libertad pesa 2,080 lb (943 kg).' } },
  { id: 'perseverance', one: 'Perseverance Mars rover', many: 'Perseverance Mars rovers', kg: 1025, a: 'the Perseverance Mars rover', about: 'NASA’s Perseverance rover weighs 1,025 kg on Earth.', es: { one: 'rover marciano Perseverance', many: 'rovers marcianos Perseverance', of: 'del rover marciano Perseverance', about: 'El rover Perseverance de la NASA pesa 1,025 kg en la Tierra.' } },
  { id: 'delorean', one: 'DeLorean DMC-12', many: 'DeLorean DMC-12s', kg: 1230, a: 'a DeLorean DMC-12', about: 'A DeLorean DMC-12 weighs 1,230 kg, flux capacitor not included.', es: { one: 'DeLorean DMC-12', many: 'DeLorean DMC-12', of: 'de un DeLorean DMC-12', about: 'Un DeLorean DMC-12 pesa 1,230 kg, sin contar el condensador de flujo.' } },
  // huge
  { id: 'hubble', one: 'Hubble Space Telescope', many: 'Hubble Space Telescopes', kg: 12_200, a: 'the Hubble Space Telescope', about: 'Hubble has weighed 12,200 kg since its last repair in 2009.', es: { one: 'telescopio espacial Hubble', many: 'telescopios espaciales Hubble', of: 'del telescopio espacial Hubble', about: 'El Hubble pesa 12,200 kg desde su última reparación, en 2009.' } },
  { id: 'bigben', one: 'Big Ben bell', many: 'Big Ben bells', kg: 13_700, a: 'Big Ben', about: 'Big Ben, the Great Bell, weighs 13.7 tonnes.', es: { one: 'campana Big Ben', many: 'campanas Big Ben', of: 'del Big Ben', about: 'El Big Ben, la Gran Campana, pesa 13.7 toneladas.' } },
  { id: 'cloud', one: 'cumulus cloud', many: 'cumulus clouds', kg: 500_000, a: 'a cumulus cloud', about: 'The water in a 1 km cumulus cloud weighs about 500 tonnes.', es: { one: 'nube cúmulo', many: 'nubes cúmulo', of: 'de una nube cúmulo', about: 'El agua de una nube cúmulo de 1 km pesa unas 500 toneladas.' } },
  { id: 'pool', one: 'Olympic pool of water', many: 'Olympic pools of water', kg: 2_500_000, a: 'an Olympic pool of water', about: 'An Olympic pool, 50 × 25 × 2 m, holds 2,500 tonnes of water.', es: { one: 'piscina olímpica de agua', many: 'piscinas olímpicas de agua', of: 'de una piscina olímpica de agua', about: 'Una piscina olímpica, de 50 × 25 × 2 m, tiene 2,500 toneladas de agua.' } },
  { id: 'eiffel', one: 'Eiffel Tower', many: 'Eiffel Towers', kg: 10_100_000, a: 'the Eiffel Tower', about: 'The Eiffel Tower weighs 10,100 tonnes.', es: { one: 'Torre Eiffel', many: 'Torres Eiffel', of: 'de la Torre Eiffel', about: 'La Torre Eiffel pesa 10,100 toneladas.' } },
]

export interface Equivalent {
  thing: Thing
  /** how many of the thing the volume weighs */
  count: number
  /** "156 Oscar statuettes", "10.2 million Tic Tacs", "59% of the Perseverance Mars rover", in the app's language */
  readonly text: string
  /** the fact behind the weight, in the app's language */
  readonly about: string
}

/** Useful comparisons only: tiny things by the thousand, others 1–5,000 of them, big ones from 1% (giants) or 50%. */
export function fits(t: Thing, kg: number): boolean {
  const n = kg / t.kg
  if (t.tiny) return n >= 1000
  if (n >= 1 && n <= 5000) return true
  if (!t.a) return false
  return n >= (t.kg >= 100_000 ? 0.01 : 0.5) && n < 1
}

export function fmtCount(n: number, es = uiLang.value === 'es'): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} ${es ? 'mil millones' : 'billion'}`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} ${es ? 'millones' : 'million'}`
  if (n >= 10) return Math.round(n).toLocaleString('en-US')
  return String(Math.round(n * 10) / 10)
}

function text(t: Thing, count: number): string {
  const es = uiLang.value === 'es'
  if (count < 1) {
    const pct = count * 100
    const p = `${pct < 10 ? Math.round(pct * 10) / 10 : Math.round(pct)}%`
    return es ? `un ${p} ${t.es.of}` : `${p} of ${t.a}`
  }
  const shown = fmtCount(count, es)
  if (!es) return `${shown} ${shown === '1' ? t.one : t.many}`
  // "2.0 millones de mosquitos"
  return `${shown}${count >= 1e6 ? ' de' : ''} ${shown === '1' ? t.es.one : t.es.many}`
}

/** `text` and `about` follow the app's language, also on a comparison kept from before it changed. */
export function describe(t: Thing, kg: number): Equivalent {
  const count = kg / t.kg
  return {
    thing: t,
    count,
    get text() {
      return text(t, count)
    },
    get about() {
      return uiLang.value === 'es' ? t.es.about : t.about
    },
  }
}

/** Its text while the number counts up to it: `k` goes from 0 to 1. */
export function textAt(e: Equivalent, k: number): string {
  return k >= 1 ? e.text : text(e.thing, e.count < 1 ? e.count * k : Math.max(1, e.count * k))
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
