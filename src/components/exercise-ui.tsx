import { batch, type Signal, signal, useComputed } from '@preact/signals'
import { Check, Link2, Search, SlidersHorizontal, X } from 'lucide-preact'
import { flushSync } from 'preact/compat'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  activeFilterCount,
  allExercises,
  CATEGORY_LABEL,
  EMPTY_FILTERS,
  EQUIPMENT_LABEL,
  EQUIPMENT_ORDER,
  exAltName,
  exName,
  type Filters,
  GROUPS,
  groupLabel,
  imgUrl,
  label,
  MUSCLE_CHIPS,
  MUSCLE_LABEL,
  norm,
  search,
} from '../lib/exercises'
import { didYouMean } from '../lib/did-you-mean'
import { tr, uiLang } from '../lib/i18n'
import { EASE, glide } from '../lib/motion'
import { moveOf } from '../lib/moves'
import { settings, usage } from '../lib/state'
import type { Exercise, Settings } from '../lib/types'
import { plural } from '../lib/util'
import { MoveStill } from './move3d'
import { openPreview, useLongPress } from './photos'
import { Chip, Sheet, Toggle } from './ui'

/** The thumbnails already seen: they come back sharp at once. */
const sharp = new Set<string>()

/** The small photo of an exercise, or the 3D body doing it. The first time it comes into focus as it loads. */
export function Thumb({ ex, size = 52, h }: { ex: Exercise; size?: number; h?: number }) {
  const src = imgUrl(ex, 't')
  const move = moveOf(ex)
  const [failed, setFailed] = useState(false)
  const initials = ex.en
    .split(' ')
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
  const blank = <span class="thumb-ph">{initials}</span>
  return (
    <span class="thumb" style={{ width: `${size}px`, height: `${h ?? Math.round(size * 0.78)}px` }}>
      {src && !failed ? (
        <img
          src={src}
          class={sharp.has(src) ? '' : 'soft'}
          alt=""
          loading="lazy"
          decoding="async"
          data-photo={ex.id}
          onLoad={(e) => {
            sharp.add(src)
            e.currentTarget.classList.remove('soft')
          }}
          onError={() => setFailed(true)}
        />
      ) : move ? (
        <MoveStill id={move} ex={ex}>
          {blank}
        </MoveStill>
      ) : (
        blank
      )}
    </span>
  )
}

export function StravaBadge({ ex }: { ex: Exercise }) {
  return ex.sx ? (
    <span class="badge badge-strava" title={tr('Same name in Strava')}>
      Strava
    </span>
  ) : (
    <span class="badge badge-near" title={tr('Exported to Strava as {name}', { name: ex.st })}>
      ≈ {ex.st}
    </span>
  )
}

export function ExerciseRow(props: {
  ex: Exercise
  lang: Settings['lang']
  onClick: () => void
  /** tap on the photo or long-press the row: big preview */
  onPreview?: () => void
  selected?: boolean
  right?: preact.ComponentChildren
  /** instead of its muscles and equipment */
  meta?: preact.ComponentChildren
  /** a button after the row's main one (e.g. swap) */
  after?: preact.ComponentChildren
}) {
  const { ex, lang } = props
  const muscles = ex.pm
    .slice(0, 2)
    .map((m) => label(MUSCLE_LABEL, m, lang))
    .join(', ')
  const eq = ex.eq.filter((e) => e !== 'bodyweight' || ex.eq.length === 1)[0]
  const press = useLongPress(() => props.onPreview?.())
  return (
    <div class={`ex-row ${props.selected ? 'selected' : ''}`}>
      {props.onPreview ? (
        <button class="thumb-btn" onClick={props.onPreview} aria-label={tr('Preview {name}', { name: exName(ex, lang) })}>
          <Thumb ex={ex} />
        </button>
      ) : (
        <Thumb ex={ex} />
      )}
      <button class="ex-row-main" onClick={props.onClick} aria-pressed={props.selected} {...(props.onPreview ? press : {})}>
        <span class="ex-row-text grow">
          <span class="ex-row-name">{exName(ex, lang)}</span>
          <span class="ex-row-alt">{exAltName(ex, lang)}</span>
          <span class="ex-row-meta">
            {props.meta ?? (
              <>
                {muscles}
                {eq ? ` · ${label(EQUIPMENT_LABEL, eq, lang)}` : ''}
                {ex.custom ? ` · ${tr('Custom')}` : ''}
              </>
            )}
          </span>
        </span>
        {props.right ?? (props.selected ? <span class="check-dot"><Check size={16} /></span> : null)}
      </button>
      {props.after}
    </div>
  )
}

function FilterSheet(props: { open: boolean; onClose: () => void; filters: Filters; onChange: (f: Filters) => void }) {
  const lang = settings.value.lang
  const f = props.filters
  const toggle = (key: keyof Filters, v: string) => {
    const cur = f[key] as string[]
    props.onChange({ ...f, [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] })
  }
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={tr('Filters')}
      full
      footer={
        <div class="row-gap">
          <button class="btn btn-ghost grow" onClick={() => props.onChange({ ...EMPTY_FILTERS })}>
            {tr('Clear all')}
          </button>
          <button class="btn btn-primary grow" onClick={props.onClose}>
            {tr('Show results')}
          </button>
        </div>
      }
    >
      <h3 class="section-label">{tr('Muscle')}</h3>
      <div class="chips">
        {MUSCLE_CHIPS.map((m) => (
          <Chip key={m.key} on={f.muscles.includes(m.key)} onClick={() => toggle('muscles', m.key)}>
            {lang === 'es' ? `${m.es} · ${m.en}` : m.en}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">{tr('Equipment')}</h3>
      <div class="chips">
        {EQUIPMENT_ORDER.map((e) => (
          <Chip key={e} on={f.equipment.includes(e)} onClick={() => toggle('equipment', e)}>
            {lang === 'es' ? `${EQUIPMENT_LABEL[e].es} · ${EQUIPMENT_LABEL[e].en}` : EQUIPMENT_LABEL[e].en}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">{tr('Movement')}</h3>
      <div class="chips">
        {[...GROUPS.value].sort().map((g) => (
          <Chip key={g} on={f.groups.includes(g)} onClick={() => toggle('groups', g)}>
            {lang === 'es' ? `${groupLabel(g, 'es')} · ${g}` : g}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">{tr('Type')}</h3>
      <div class="chips">
        {Object.keys(CATEGORY_LABEL).map((c) => (
          <Chip key={c} on={f.categories.includes(c)} onClick={() => toggle('categories', c)}>
            {label(CATEGORY_LABEL, c, lang)}
          </Chip>
        ))}
      </div>
      <div class="card flat" style={{ marginTop: '16px' }}>
        <Toggle label={tr('Only exercises in Strava')} hint={tr('Same name in Strava\'s exercise list')} checked={f.stravaOnly} onChange={(v) => props.onChange({ ...f, stravaOnly: v })} />
        <Toggle label={tr('Only with photos')} checked={f.photoOnly} onChange={(v) => props.onChange({ ...f, photoOnly: v })} />
      </div>
    </Sheet>
  )
}

/** "Did you mean: squat or split?", each one a button that searches it. */
function DidYouMean(props: { options: string[]; onPick: (query: string) => void }) {
  const [a, b] = props.options
  if (!a) return null
  let text = b ? tr('Did you mean: {a} or {b}?') : tr('Did you mean: {a}?')
  // "remo u overhead"
  if (b && uiLang.value === 'es' && /^h?o/.test(norm(b))) text = text.replace(' o {b}', ' u {b}')
  return (
    <p class="did-you-mean">
      {text.split(/(\{[ab]\})/).map((part) =>
        part === '{a}' || part === '{b}' ? (
          <button key={part} onClick={() => props.onPick(part === '{a}' ? a : b)}>
            {part === '{a}' ? a : b}
          </button>
        ) : (
          part
        ),
      )}
    </p>
  )
}

/** Search box + filter chips + results, used by the library tab and the picker sheet. */
/** What the list is showing: the search, the filters and how many. */
export interface BrowserState {
  query: Signal<string>
  filters: Signal<Filters>
  limit: Signal<number>
}
const STEP = 60
export const browserState = (): BrowserState => ({ query: signal(''), filters: signal({ ...EMPTY_FILTERS }), limit: signal(STEP) })

export function ExerciseBrowser(props: {
  onPick: (ex: Exercise) => void
  /** kept by the page, to find the list as it was on coming back to it */
  state?: BrowserState
  /** in the preview: "Select" (picker) instead of a link to the exercise page (library) */
  pickInPreview?: boolean
  selected?: string[]
  autoFocus?: boolean
  header?: preact.ComponentChildren
  /** shown above the results while nothing is searched or filtered */
  idle?: preact.ComponentChildren
}) {
  const own = useMemo(browserState, [])
  const { query, filters, limit } = props.state ?? own
  const [showFilters, setShowFilters] = useState(false)
  const lang = settings.value.lang
  const results = useComputed(() => search(allExercises.value, query.value, filters.value, settings.value.lang, usage.value))
  const options = useComputed(() => (results.value.length ? [] : didYouMean(allExercises.value, query.value, filters.value, settings.value.lang)))
  // what stays in the list slides to its new place, and what's new fades in
  const box = useRef<HTMLDivElement>(null)
  const change = (fn: () => void) =>
    glide(
      () => box.current?.querySelectorAll<HTMLElement>('.ex-row') ?? [],
      () =>
        flushSync(() =>
          batch(() => {
            fn()
            limit.value = STEP
          }),
        ),
      260,
      EASE.out,
      0,
    )
  const find = (q: string) => change(() => (query.value = q))
  const filter = (f: Filters) => change(() => (filters.value = f))
  const f = filters.value
  const nf = activeFilterCount(f)
  const quick = useMemo(() => MUSCLE_CHIPS.slice(0, 11), [])
  const list = results.value
  return (
    <div class="browser">
      <div class="browser-head">
        <div class="search">
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            inputMode="search"
            placeholder={tr('Search: row, squat…')}
            aria-label={tr('Search exercises in English or Spanish')}
            value={query.value}
            onInput={(e) => find(e.currentTarget.value)}
            autofocus={props.autoFocus}
            autoComplete="off"
            enterKeyHint="search"
          />
          {query.value && (
            <button class="icon-btn small" aria-label={tr('Clear search')} onClick={() => find('')}>
              <X size={16} />
            </button>
          )}
        </div>
      </div>
      <div class="chips scroll-x" role="group" aria-label={tr('Quick filters')}>
        <Chip on={nf > 0} onClick={() => setShowFilters(true)} count={nf}>
          <SlidersHorizontal size={14} /> {tr('Filters')}
        </Chip>
        {quick.map((m) => (
          <Chip
            key={m.key}
            on={f.muscles.includes(m.key)}
            onClick={() =>
              filter({ ...f, muscles: f.muscles.includes(m.key) ? f.muscles.filter((x) => x !== m.key) : [...f.muscles, m.key] })
            }
          >
            {lang === 'es' ? m.es : m.en}
          </Chip>
        ))}
      </div>
      {props.header}
      {!query.value.trim() && !nf && props.idle}
      <p class="result-count muted" aria-live="polite">
        {plural(list.length, 'exercise')}
        {nf ? ` · ${plural(nf, 'filter')}` : ''}
        {nf > 0 && (
          <button class="btn-text" onClick={() => filter({ ...EMPTY_FILTERS })}>
            {tr('Clear')}
          </button>
        )}
      </p>
      <div class="ex-list" ref={box}>
        {list.slice(0, limit.value).map((ex) => (
          <ExerciseRow
            key={ex.id}
            ex={ex}
            lang={lang}
            onClick={() => props.onPick(ex)}
            onPreview={() =>
              openPreview(
                props.pickInPreview
                  ? { ex, onPick: () => props.onPick(ex), picked: props.selected?.includes(ex.id) }
                  : { ex, details: true },
              )
            }
            selected={props.selected?.includes(ex.id)}
          />
        ))}
        {list.length > limit.value && (
          <button class="btn btn-ghost wide" onClick={() => (limit.value += 80)}>
            {tr('Show more ({n})', { n: list.length - limit.value })}
          </button>
        )}
        {!list.length && (
          <div class="empty small">
            <p>{tr('No exercises match.')}</p>
            <DidYouMean options={options.value} onPick={find} />
            <p class="muted">{tr('Try the other language, fewer words, or clear filters. You can also create a custom exercise.')}</p>
          </div>
        )}
      </div>
      <FilterSheet open={showFilters} onClose={() => setShowFilters(false)} filters={f} onChange={filter} />
    </div>
  )
}

/** Full-screen sheet to pick one or several exercises; several can be added as one superset. */
export function ExercisePicker(props: {
  open: boolean
  onClose: () => void
  onDone: (ids: string[], asSuperset?: boolean) => void
  multi?: boolean
  title?: string
  /** above the list: exercises suggested for this workout (body-state-ui.tsx) */
  suggest?: (pick: (ex: Exercise) => void, selected: string[]) => preact.ComponentChildren
}) {
  const [sel, setSel] = useState<string[]>([])
  useEffect(() => {
    if (props.open) setSel([])
  }, [props.open])
  const pick = (ex: Exercise) => {
    if (!props.multi) {
      props.onDone([ex.id])
      return
    }
    setSel((s) => (s.includes(ex.id) ? s.filter((x) => x !== ex.id) : [...s, ex.id]))
  }
  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={props.title ?? tr('Add exercises')}
      full
      class="picker"
      footer={
        props.multi && sel.length ? (
          <div class="picker-actions">
            <button class="btn btn-primary grow" onClick={() => props.onDone(sel)}>
              {tr('Add {exercises}', { exercises: plural(sel.length, 'exercise') })}
            </button>
            {sel.length > 1 && (
              <button class="btn btn-ghost grow" onClick={() => props.onDone(sel, true)}>
                <Link2 size={18} /> {tr('Add as superset')}
              </button>
            )}
          </div>
        ) : undefined
      }
    >
      {props.open && (
        <>
          {props.multi && <p class="muted small-text picker-hint">{tr('Tap to select several. Tap a photo, or press and hold a row, to see it bigger.')}</p>}
          <ExerciseBrowser onPick={pick} pickInPreview selected={sel} idle={props.suggest?.(pick, sel)} />
        </>
      )}
    </Sheet>
  )
}
