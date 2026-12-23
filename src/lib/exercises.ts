import { computed, signal } from '@preact/signals'
import type { Exercise, Settings } from './types'

/** Base library (Strava's exercises + the open exercise database), loaded once from data/exercises.json. */
export const library = signal<Exercise[]>([])
export const libraryError = signal<string | null>(null)
export const customExercises = signal<Exercise[]>([])
export const MUSCLES_ORDER = signal<string[]>([])
export const GROUPS = signal<string[]>([])

export const allExercises = computed(() => [...customExercises.value.map(withPicture), ...library.value])
export const exById = computed(() => {
  const m = new Map<string, Exercise>()
  for (const e of allExercises.value) m.set(e.id, e)
  return m
})

const UNKNOWN: Exercise = { id: '?', en: 'Unknown exercise', es: 'Ejercicio desconocido', g: 'Total Body', c: 'strength', eq: [], pm: [], sm: [], t: 'wr', st: 'Total Body', sx: 0 }
export const getEx = (id: string): Exercise => exById.value.get(id) ?? { ...UNKNOWN, id }

export async function loadLibrary(): Promise<void> {
  try {
    const res = await fetch('data/exercises.json')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as { groups: string[]; muscles: string[]; ex: Exercise[] }
    GROUPS.value = data.groups
    MUSCLES_ORDER.value = data.muscles
    library.value = data.ex
    buildIndex(data.ex)
  } catch (e) {
    libraryError.value = String(e)
  }
}

/** How each exercise is done and, for those not in the open database, the pages that explain it: their name and address. */
export interface Instructions {
  steps: Record<string, string[]>
  from: Record<string, [name: string, url: string][]>
}
let inEnglish: Promise<Instructions> | null = null
let inSpanish: Promise<Instructions['steps']> | null = null
const getJson = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
/** In the app's language. The Spanish steps are another file, asked for only when they are needed; without it, they are in English. */
export async function loadInstructions(lang: Settings['lang']): Promise<Instructions> {
  inEnglish ??= getJson('data/instructions.json')
    // a copy from before they had sources is not this one
    .then((x: Instructions) => (x.steps ? x : Promise.reject('old')))
    .catch(() => ((inEnglish = null), { steps: {}, from: {} }))
  if (lang !== 'es') return inEnglish
  inSpanish ??= getJson('data/instructions-es.json').catch(() => ((inSpanish = null), {}))
  const [en, es] = await Promise.all([inEnglish, inSpanish])
  return { steps: { ...en.steps, ...es }, from: en.from }
}

export const imgUrl = (ex: Exercise, which: 't' | '0' | '1') => (ex.img ? `img/ex/${encodeURIComponent(ex.img)}/${which}.webp` : undefined)

export const exName = (ex: Exercise, lang: Settings['lang']) => (lang === 'es' ? ex.es : ex.en)
export const exAltName = (ex: Exercise, lang: Settings['lang']) => (lang === 'es' ? ex.en : ex.es)

// ------------------------------------------------------------------ labels (EN / ES)
export const MUSCLE_CHIPS: { key: string; en: string; es: string; muscles: string[] }[] = [
  { key: 'chest', en: 'Chest', es: 'Pecho', muscles: ['chest'] },
  { key: 'back', en: 'Back', es: 'Espalda', muscles: ['lats', 'middle back'] },
  { key: 'shoulders', en: 'Shoulders', es: 'Hombros', muscles: ['front delts', 'side delts', 'rear delts', 'shoulders'] },
  { key: 'biceps', en: 'Biceps', es: 'Bíceps', muscles: ['biceps'] },
  { key: 'triceps', en: 'Triceps', es: 'Tríceps', muscles: ['triceps'] },
  { key: 'forearms', en: 'Forearms', es: 'Antebrazos', muscles: ['forearms'] },
  { key: 'abs', en: 'Abs', es: 'Abdomen', muscles: ['abdominals', 'obliques'] },
  { key: 'quads', en: 'Quads', es: 'Cuádriceps', muscles: ['quadriceps'] },
  { key: 'hamstrings', en: 'Hamstrings', es: 'Isquiotibiales', muscles: ['hamstrings'] },
  { key: 'glutes', en: 'Glutes', es: 'Glúteos', muscles: ['glutes'] },
  { key: 'calves', en: 'Calves', es: 'Pantorrillas', muscles: ['calves'] },
  // the rest only in the filter sheet
  { key: 'frontdelts', en: 'Front delts', es: 'Deltoides anterior', muscles: ['front delts'] },
  { key: 'sidedelts', en: 'Side delts', es: 'Deltoides lateral', muscles: ['side delts'] },
  { key: 'reardelts', en: 'Rear delts', es: 'Deltoides posterior', muscles: ['rear delts'] },
  { key: 'traps', en: 'Traps', es: 'Trapecios', muscles: ['traps'] },
  { key: 'lats', en: 'Lats', es: 'Dorsales', muscles: ['lats'] },
  { key: 'midback', en: 'Mid back', es: 'Espalda media', muscles: ['middle back'] },
  { key: 'lowerback', en: 'Lower back', es: 'Lumbares', muscles: ['lower back'] },
  { key: 'obliques', en: 'Obliques', es: 'Oblicuos', muscles: ['obliques'] },
  { key: 'hipflexors', en: 'Hip flexors', es: 'Flexores de cadera', muscles: ['hip flexors'] },
  { key: 'adductors', en: 'Adductors', es: 'Aductores', muscles: ['adductors'] },
  { key: 'abductors', en: 'Abductors', es: 'Abductores', muscles: ['abductors'] },
  { key: 'shins', en: 'Shins', es: 'Tibiales', muscles: ['shins'] },
  { key: 'neck', en: 'Neck', es: 'Cuello', muscles: ['neck'] },
]

export const MUSCLE_LABEL: Record<string, { en: string; es: string }> = {
  neck: { en: 'Neck', es: 'Cuello' },
  traps: { en: 'Traps', es: 'Trapecios' },
  'front delts': { en: 'Front delts', es: 'Deltoides anterior' },
  'side delts': { en: 'Side delts', es: 'Deltoides lateral' },
  'rear delts': { en: 'Rear delts', es: 'Deltoides posterior' },
  chest: { en: 'Chest', es: 'Pecho' },
  biceps: { en: 'Biceps', es: 'Bíceps' },
  triceps: { en: 'Triceps', es: 'Tríceps' },
  forearms: { en: 'Forearms', es: 'Antebrazos' },
  lats: { en: 'Lats', es: 'Dorsales' },
  'middle back': { en: 'Mid back', es: 'Espalda media' },
  'lower back': { en: 'Lower back', es: 'Lumbares' },
  abdominals: { en: 'Abs', es: 'Abdomen' },
  obliques: { en: 'Obliques', es: 'Oblicuos' },
  'hip flexors': { en: 'Hip flexors', es: 'Flexores de cadera' },
  glutes: { en: 'Glutes', es: 'Glúteos' },
  abductors: { en: 'Abductors', es: 'Abductores' },
  adductors: { en: 'Adductors', es: 'Aductores' },
  quadriceps: { en: 'Quads', es: 'Cuádriceps' },
  hamstrings: { en: 'Hamstrings', es: 'Isquiotibiales' },
  calves: { en: 'Calves', es: 'Pantorrillas' },
  shins: { en: 'Shins', es: 'Tibiales' },
  'full body': { en: 'Full body', es: 'Cuerpo completo' },
  // custom exercises made before the delts were split
  shoulders: { en: 'Shoulders', es: 'Hombros' },
}

export const EQUIPMENT_LABEL: Record<string, { en: string; es: string }> = {
  barbell: { en: 'Barbell', es: 'Barra' },
  dumbbell: { en: 'Dumbbell', es: 'Mancuernas' },
  kettlebell: { en: 'Kettlebell', es: 'Kettlebell' },
  cable: { en: 'Cable', es: 'Polea' },
  machine: { en: 'Machine', es: 'Máquina' },
  'smith machine': { en: 'Smith machine', es: 'Máquina Smith' },
  'ez bar': { en: 'EZ bar', es: 'Barra Z' },
  'trap bar': { en: 'Trap bar', es: 'Barra hexagonal' },
  landmine: { en: 'Landmine', es: 'Landmine' },
  bodyweight: { en: 'Bodyweight', es: 'Peso corporal' },
  'pull-up bar': { en: 'Pull-up bar', es: 'Barra de dominadas' },
  band: { en: 'Band', es: 'Banda' },
  'medicine ball': { en: 'Medicine ball', es: 'Balón medicinal' },
  'swiss ball': { en: 'Swiss ball', es: 'Fitball' },
  plate: { en: 'Plate', es: 'Disco' },
  suspension: { en: 'Suspension (TRX)', es: 'Suspensión (TRX)' },
  sled: { en: 'Sled', es: 'Trineo' },
  sandbag: { en: 'Sandbag', es: 'Saco de arena' },
  box: { en: 'Box', es: 'Cajón' },
  'foam roller': { en: 'Foam roller', es: 'Rodillo' },
  'cardio machine': { en: 'Cardio machine', es: 'Máquina de cardio' },
  other: { en: 'Other', es: 'Otro' },
}

export const EQUIPMENT_ORDER = Object.keys(EQUIPMENT_LABEL)

export const CATEGORY_LABEL: Record<string, { en: string; es: string }> = {
  strength: { en: 'Strength', es: 'Fuerza' },
  cardio: { en: 'Cardio', es: 'Cardio' },
  stretching: { en: 'Stretching', es: 'Estiramiento' },
  plyometrics: { en: 'Plyometrics', es: 'Pliometría' },
  olympic: { en: 'Olympic lifting', es: 'Halterofilia' },
  powerlifting: { en: 'Powerlifting', es: 'Powerlifting' },
  strongman: { en: 'Strongman', es: 'Strongman' },
}

export const GROUP_ES: Record<string, string> = {
  'Bench Press': 'Press de banca', 'Calf Raise': 'Pantorrillas', Cardio: 'Cardio', Carry: 'Acarreos',
  Chop: 'Leñador', Core: 'Core', Curl: 'Curl', Deadlift: 'Peso muerto', Flye: 'Aperturas',
  'Hip Raise': 'Elevación de cadera', 'Hip Stability': 'Estabilidad de cadera', 'Hip Swing': 'Swing',
  Hyperextension: 'Hiperextensión', 'Lateral Raise': 'Elevaciones de hombro', 'Leg Curl': 'Curl femoral',
  'Leg Raise': 'Elevación de piernas', Lunge: 'Zancadas', 'Olympic Lift': 'Olímpicos', Plank: 'Plancha',
  Plyo: 'Pliometría', 'Pull Up': 'Dominadas y jalones', 'Push Up': 'Flexiones', Row: 'Remo',
  'Shoulder Press': 'Press de hombros', 'Shoulder Stability': 'Estabilidad de hombro', Shrug: 'Encogimientos',
  'Sit Up': 'Abdominales', Squat: 'Sentadillas', 'Total Body': 'Cuerpo completo',
  'Triceps Extension': 'Tríceps', 'Warm Up': 'Calentamiento y estiramientos', 'Hip Thrust': 'Hip thrust',
  'Lower Leg': 'Tibiales', 'Quad Extension': 'Extensión de cuádriceps',
}

export const label = (map: Record<string, { en: string; es: string }>, key: string, lang: Settings['lang']) =>
  map[key]?.[lang] ?? key
export const groupLabel = (g: string, lang: Settings['lang']) => (lang === 'es' ? (GROUP_ES[g] ?? g) : g)

// ------------------------------------------------------------------ search
/** lowercase, strip accents, collapse punctuation */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Multi-word phrases rewritten before tokenising the query. */
const PHRASES: [RegExp, string][] = [
  [/\bpesa rusa\b/g, 'kettlebell'],
  [/\bbarra z\b/g, 'ez'],
  [/\bbarra ez\b/g, 'ez'],
  [/\bpush ups?\b/g, 'push'],
  [/\bpull ups?\b/g, 'pull'],
  [/\bchin ups?\b/g, 'chin'],
  [/\bsit ups?\b/g, 'sit'],
  [/\bpeso muerto\b/g, 'deadlift'],
  [/\bde pie\b/g, 'standing'],
  [/\bpress banca\b/g, 'bench press'],
]

/** Bilingual synonym groups (single tokens, already normalised). */
export const SYNONYMS: string[][] = [
  ['dumbbell', 'dumbbells', 'db', 'mancuerna', 'mancuernas', 'pesa', 'pesas'],
  ['barbell', 'bb', 'barra'],
  ['kettlebell', 'kettlebells', 'kb'],
  ['cable', 'cables', 'polea', 'poleas'],
  ['machine', 'maquina', 'maquinas'],
  ['band', 'banded', 'bands', 'banda', 'bandas', 'liga', 'ligas', 'elastico', 'elastica'],
  ['smith', 'multipower'],
  ['bench', 'banco'],
  ['incline', 'inclinado', 'inclinada'],
  ['decline', 'declinado', 'declinada'],
  ['seated', 'sentado', 'sentada'],
  ['standing', 'parado', 'parada'],
  ['lying', 'acostado', 'acostada', 'tumbado', 'tumbada'],
  ['squat', 'squats', 'sentadilla', 'sentadillas'],
  ['lunge', 'lunges', 'zancada', 'zancadas', 'estocada', 'estocadas', 'desplante', 'desplantes'],
  ['deadlift', 'deadlifts', 'rdl'],
  ['row', 'rows', 'remo', 'remos'],
  ['curl', 'curls'],
  ['push', 'pushup', 'pushups', 'flexion', 'flexiones', 'lagartija', 'lagartijas'],
  ['pull', 'pullup', 'pullups', 'dominada', 'dominadas'],
  ['chin', 'chinup', 'chinups', 'supina'],
  ['dip', 'dips', 'fondo', 'fondos'],
  ['fly', 'flye', 'flyes', 'flys', 'apertura', 'aperturas'],
  ['raise', 'raises', 'elevacion', 'elevaciones'],
  ['calf', 'calves', 'pantorrilla', 'pantorrillas', 'gemelo', 'gemelos'],
  ['glute', 'glutes', 'gluteo', 'gluteos'],
  ['hamstring', 'hamstrings', 'femoral', 'femorales', 'isquio', 'isquiotibiales'],
  ['quad', 'quads', 'quadriceps', 'cuadriceps'],
  ['abs', 'ab', 'abdominal', 'abdominales', 'crunch', 'crunches'],
  ['chest', 'pecho', 'pectoral', 'pectorales'],
  ['back', 'espalda'],
  ['shoulder', 'shoulders', 'hombro', 'hombros', 'deltoid', 'deltoides'],
  ['biceps', 'bicep'],
  ['triceps', 'tricep'],
  ['forearm', 'forearms', 'antebrazo', 'antebrazos', 'wrist', 'muneca'],
  ['lat', 'lats', 'dorsal', 'dorsales'],
  ['trap', 'traps', 'trapecio', 'trapecios'],
  ['neck', 'cuello'],
  ['plank', 'plancha'],
  ['twist', 'giro'],
  ['jump', 'jumps', 'salto', 'saltos'],
  ['run', 'running', 'correr', 'trotar', 'jogging'],
  ['walk', 'walking', 'caminata', 'caminar'],
  ['stretch', 'stretching', 'estiramiento', 'estiramientos'],
  ['pulldown', 'jalon'],
  ['pushdown', 'pressdown'],
  ['hip', 'cadera'],
  ['bridge', 'puente'],
  ['shrug', 'shrugs', 'encogimiento'],
  ['kickback', 'patada'],
  ['rope', 'cuerda'],
  ['plate', 'disco'],
  ['sled', 'trineo'],
  ['box', 'cajon'],
  ['step', 'escalon'],
  ['bike', 'bicicleta', 'bicycle'],
  ['leg', 'legs', 'pierna', 'piernas'],
  ['arm', 'arms', 'brazo', 'brazos'],
  ['single', 'one', 'unilateral'],
  ['skull', 'rompecraneos', 'frances'],
]
const SYN_INDEX = new Map<string, string[]>()
for (const group of SYNONYMS) for (const w of group) SYN_INDEX.set(w, group)

interface Indexed {
  en: string[]
  es: string[]
  /** aliases (both languages) */
  al: string[]
  alFull: string[]
  enFull: string
  esFull: string
}
const INDEX = new Map<string, Indexed>()

function indexOne(e: Exercise): Indexed {
  const enFull = norm(e.en)
  const esFull = norm(e.es)
  const alFull = [...(e.ae ?? []), ...(e.as ?? [])].map(norm).filter(Boolean)
  const al = alFull.join(' ').split(' ').filter(Boolean)
  const ix = { en: enFull.split(' '), es: esFull.split(' '), al, alFull, enFull, esFull }
  INDEX.set(e.id, ix)
  return ix
}
function buildIndex(list: Exercise[]) {
  for (const e of list) indexOne(e)
}
const getIndex = (e: Exercise) => INDEX.get(e.id) ?? indexOne(e)
export const reindex = (e: Exercise) => indexOne(e)

/** The words of a search, each with the other ways to say it. */
export function queryTokens(q: string): string[][] {
  let s = norm(q)
  for (const [re, rep] of PHRASES) s = s.replace(re, rep)
  return s
    .split(' ')
    .filter(Boolean)
    .map((t) => SYN_INDEX.get(t) ?? [t])
}

const tokenHit = (alts: string[], toks: string[]) => toks.some((tk) => alts.some((a) => tk.startsWith(a)))

/** Whether every word of a search (queryTokens) is in the exercise's names or aliases, in either language. */
export function matches(e: Exercise, words: string[][]): boolean {
  const ix = getIndex(e)
  return words.every((alts) => tokenHit(alts, ix.en) || tokenHit(alts, ix.es) || tokenHit(alts, ix.al))
}

// ------------------------------------------------------------------ what yours look like
const SMALL_WORDS = new Set(['a', 'al', 'and', 'con', 'de', 'del', 'el', 'en', 'in', 'la', 'las', 'los', 'of', 'on', 'the', 'to', 'with', 'y'])
/** The words of a name that matter, each with the other ways to say it, and in the singular. */
const nameWords = (name: string) =>
  queryTokens(name)
    .filter(([w]) => !SMALL_WORDS.has(w))
    .map((alts) => (alts.length > 1 ? alts : [alts[0].replace(/(ss)es$|([^s])s$/, '$1$2')]))
/** The same for "Chest Press Machine" and "Machine chest-press". */
const nameKey = (name: string) => [...new Set(nameWords(name).map(([w]) => w))].sort().join(' ')

/** The words of a name that say what it's done with, and how the lists of equipment call it. */
const GEAR_WORDS: Record<string, string> = {
  dumbbell: 'dumbbell', barbell: 'barbell', ez: 'barbell', kettlebell: 'kettlebell', cable: 'machine', machine: 'machine', smith: 'machine',
  band: 'band', plate: 'plate', landmine: 'landmine', trx: 'suspension', sandbag: 'sandbag', sled: 'sled',
}
/** A cable and a Smith machine are machines too. */
const gearKind = (q: string) => (/machine|cable/.test(q) ? 'machine' : q === 'ez bar' ? 'barbell' : q)
/** What one of yours is done with, as far as it says. */
function gearOf(ex: Exercise): string[] {
  const named = [ex.en, ex.es].flatMap(nameWords).flatMap(([w]) => GEAR_WORDS[w] ?? [])
  if (named.length) return named
  // saved without choosing any, they say bodyweight
  return ex.t === 'wr' && ex.eq.join() === 'bodyweight' ? [] : ex.eq.map(gearKind)
}
const sameGear = (ex: Exercise, eq: string[]) => {
  const own = gearOf(ex)
  return !own.length || !eq.length || eq.some((q) => own.includes(gearKind(q)))
}

/** The library's exercise that one of yours is: with the same name in either language or (`also`) known by it. */
export function twinOf(ex: Exercise, also = true): Exercise | undefined {
  const find = (names: (x: Exercise) => string[]) => {
    for (const name of [ex.en, ex.es]) {
      const [key, words] = [nameKey(name), nameWords(name)]
      const twin = key && library.value.find((x) => matches(x, words) && names(x).some((n) => nameKey(n) === key) && sameGear(ex, x.eq))
      if (twin) return twin
    }
  }
  return find((x) => [x.en, x.es]) ?? (also ? find((x) => [...(x.ae ?? []), ...(x.as ?? [])]) : undefined)
}

/**
 * One of yours with the photo or the drawing of the library's exercise that it is or, if that one is done with the same
 * equipment, of the closest from Strava's list.
 */
export function withPicture(ex: Exercise): Exercise {
  let like = twinOf(ex)
  if (!like) {
    const near = library.value.find((x) => x.sx && x.st === ex.st)
    // some general ones ("Row") don't say what they're done with, but their photo is another one's
    const eq = near?.eq.length ? near.eq : ((near?.img && library.value.find((x) => x.img === near.img && x.eq.length)?.eq) || [])
    // the ones saved without choosing any have "Total Body"
    if (near && near.id !== 'TOTAL_BODY_GENERIC' && sameGear(ex, eq)) like = near
  }
  return { ...ex, img: like?.img, like: like?.id }
}

export interface Filters {
  muscles: string[] // MUSCLE_CHIPS keys
  equipment: string[]
  groups: string[]
  categories: string[]
  stravaOnly: boolean
  photoOnly: boolean
}
export const EMPTY_FILTERS: Filters = { muscles: [], equipment: [], groups: [], categories: [], stravaOnly: false, photoOnly: false }

export const activeFilterCount = (f: Filters) =>
  f.muscles.length + f.equipment.length + f.groups.length + f.categories.length + (f.stravaOnly ? 1 : 0) + (f.photoOnly ? 1 : 0)

export function passesFilters(e: Exercise, f: Filters): boolean {
  if (f.stravaOnly && !e.sx) return false
  if (f.photoOnly && !e.img) return false
  if (f.categories.length && !f.categories.includes(e.c)) return false
  if (f.groups.length && !f.groups.includes(e.g)) return false
  if (f.equipment.length && !e.eq.some((q) => f.equipment.includes(q))) return false
  if (f.muscles.length) {
    const wanted = MUSCLE_CHIPS.filter((m) => f.muscles.includes(m.key)).flatMap((m) => m.muscles)
    if (!e.pm.some((m) => wanted.includes(m))) return false
  }
  return true
}

/**
 * Search the library. Every query word must match (prefix) a word of the English or Spanish
 * name or an alias; synonyms work across languages ("remo mancuerna" finds "Dumbbell Row").
 * Results matching the selected language rank first.
 */
export function search(
  list: Exercise[],
  query: string,
  filters: Filters,
  lang: Settings['lang'],
  usage: Map<string, number>,
): Exercise[] {
  const q = queryTokens(query)
  const nq = norm(query)
  const out: { e: Exercise; s: number }[] = []
  for (const e of list) {
    if (!passesFilters(e, filters)) continue
    let s = 0
    if (q.length) {
      const ix = getIndex(e)
      const primary = lang === 'es' ? ix.es : ix.en
      const secondary = lang === 'es' ? ix.en : ix.es
      let ok = true
      let inPrimary = 0
      for (const alts of q) {
        if (tokenHit(alts, primary)) inPrimary++
        else if (!tokenHit(alts, secondary) && !tokenHit(alts, ix.al)) {
          ok = false
          break
        }
      }
      if (!ok) continue
      const full = lang === 'es' ? ix.esFull : ix.enFull
      const other = lang === 'es' ? ix.enFull : ix.esFull
      s += inPrimary * 4
      if (inPrimary === q.length) s += 6
      if (full.startsWith(nq)) s += 12
      else if (full.includes(nq)) s += 5
      else if (other.startsWith(nq)) s += 6
      if (full === nq || other === nq) s += 20
      if (ix.alFull.some((a) => a === nq)) s += 18
      else if (ix.alFull.some((a) => a.startsWith(nq))) s += 8
      s -= Math.min(full.split(' ').length, 10) * 0.6
    }
    if (e.sx) s += 1.5
    const used = usage.get(e.id)
    if (used) s += Math.min(8, 2 + Math.log2(used + 1) * 2)
    out.push({ e, s })
  }
  out.sort((a, b) => b.s - a.s || (lang === 'es' ? a.e.es : a.e.en).localeCompare(lang === 'es' ? b.e.es : b.e.en))
  return out.map((o) => o.e)
}
