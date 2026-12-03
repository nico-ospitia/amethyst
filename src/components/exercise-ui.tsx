import { useComputed, useSignal } from '@preact/signals'
import { Check, Link2, Search, SlidersHorizontal, X } from 'lucide-preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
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
  search,
} from '../lib/exercises'
import { settings, updateSettings, usage } from '../lib/state'
import type { Exercise, Settings } from '../lib/types'
import { openPreview, useLongPress } from './photos'
import { Chip, Segmented, Sheet, Toggle } from './ui'

export function Thumb({ ex, size = 52, h }: { ex: Exercise; size?: number; h?: number }) {
  const src = imgUrl(ex, 't')
  const [failed, setFailed] = useState(false)
  const initials = ex.en
    .split(' ')
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
  return (
    <span class="thumb" style={{ width: `${size}px`, height: `${h ?? Math.round(size * 0.78)}px` }}>
      {src && !failed ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} /> : <span class="thumb-ph">{initials}</span>}
    </span>
  )
}

export function StravaBadge({ ex }: { ex: Exercise }) {
  return ex.sx ? (
    <span class="badge badge-strava" title="Same name in Strava">
      Strava
    </span>
  ) : (
    <span class="badge badge-near" title={`Exported to Strava as ${ex.st}`}>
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
        <button class="thumb-btn" onClick={props.onPreview} aria-label={`Preview ${exName(ex, lang)}`}>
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
            {muscles}
            {eq ? ` · ${label(EQUIPMENT_LABEL, eq, lang)}` : ''}
            {ex.custom ? ' · Custom' : ''}
          </span>
        </span>
        {props.right ?? (props.selected ? <span class="check-dot"><Check size={16} /></span> : ex.sx ? <span class="badge badge-strava">Strava</span> : null)}
      </button>
    </div>
  )
}

const LANG_OPTIONS: { value: Settings['lang']; label: string }[] = [
  { value: 'en', label: 'EN' },
  { value: 'es', label: 'ES' },
]

export function LangToggle() {
  return <Segmented small label="Exercise name language" value={settings.value.lang} options={LANG_OPTIONS} onChange={(v) => updateSettings({ lang: v })} />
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
      title="Filters"
      full
      footer={
        <div class="row-gap">
          <button class="btn btn-ghost grow" onClick={() => props.onChange({ ...EMPTY_FILTERS })}>
            Clear all
          </button>
          <button class="btn btn-primary grow" onClick={props.onClose}>
            Show results
          </button>
        </div>
      }
    >
      <h3 class="section-label">Muscle</h3>
      <div class="chips">
        {MUSCLE_CHIPS.map((m) => (
          <Chip key={m.key} on={f.muscles.includes(m.key)} onClick={() => toggle('muscles', m.key)}>
            {lang === 'es' ? `${m.es} · ${m.en}` : m.en}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">Equipment</h3>
      <div class="chips">
        {EQUIPMENT_ORDER.map((e) => (
          <Chip key={e} on={f.equipment.includes(e)} onClick={() => toggle('equipment', e)}>
            {lang === 'es' ? `${EQUIPMENT_LABEL[e].es} · ${EQUIPMENT_LABEL[e].en}` : EQUIPMENT_LABEL[e].en}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">Movement</h3>
      <div class="chips">
        {[...GROUPS.value].sort().map((g) => (
          <Chip key={g} on={f.groups.includes(g)} onClick={() => toggle('groups', g)}>
            {lang === 'es' ? `${groupLabel(g, 'es')} · ${g}` : g}
          </Chip>
        ))}
      </div>
      <h3 class="section-label">Type</h3>
      <div class="chips">
        {Object.keys(CATEGORY_LABEL).map((c) => (
          <Chip key={c} on={f.categories.includes(c)} onClick={() => toggle('categories', c)}>
            {label(CATEGORY_LABEL, c, lang)}
          </Chip>
        ))}
      </div>
      <div class="card flat" style={{ marginTop: '16px' }}>
        <Toggle label="Only exercises in Strava" hint="Same name in Strava's exercise list" checked={f.stravaOnly} onChange={(v) => props.onChange({ ...f, stravaOnly: v })} />
        <Toggle label="Only with photos" checked={f.photoOnly} onChange={(v) => props.onChange({ ...f, photoOnly: v })} />
      </div>
    </Sheet>
  )
}

/** Search box + filter chips + results, used by the library tab and the picker sheet. */
export function ExerciseBrowser(props: {
  onPick: (ex: Exercise) => void
  /** in the preview: "Select" (picker) instead of a link to the exercise page (library) */
  pickInPreview?: boolean
  selected?: string[]
  autoFocus?: boolean
  limitStep?: number
  header?: preact.ComponentChildren
}) {
  const query = useSignal('')
  const filters = useSignal<Filters>({ ...EMPTY_FILTERS })
  const [showFilters, setShowFilters] = useState(false)
  const [limit, setLimit] = useState(props.limitStep ?? 60)
  const lang = settings.value.lang
  const results = useComputed(() => search(allExercises.value, query.value, filters.value, settings.value.lang, usage.value))
  useEffect(() => setLimit(props.limitStep ?? 60), [query.value, filters.value])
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
            placeholder={lang === 'es' ? 'Buscar: remo, sentadilla…' : 'Search: row, squat…'}
            aria-label="Search exercises in English or Spanish"
            value={query.value}
            onInput={(e) => (query.value = e.currentTarget.value)}
            autofocus={props.autoFocus}
            autoComplete="off"
            enterKeyHint="search"
          />
          {query.value && (
            <button class="icon-btn small" aria-label="Clear search" onClick={() => (query.value = '')}>
              <X size={16} />
            </button>
          )}
        </div>
        <LangToggle />
      </div>
      <div class="chips scroll-x" role="group" aria-label="Quick filters">
        <Chip on={nf > 0} onClick={() => setShowFilters(true)} count={nf}>
          <SlidersHorizontal size={14} /> Filters
        </Chip>
        {quick.map((m) => (
          <Chip
            key={m.key}
            on={f.muscles.includes(m.key)}
            onClick={() =>
              (filters.value = { ...f, muscles: f.muscles.includes(m.key) ? f.muscles.filter((x) => x !== m.key) : [...f.muscles, m.key] })
            }
          >
            {lang === 'es' ? m.es : m.en}
          </Chip>
        ))}
      </div>
      {props.header}
      <p class="result-count muted" aria-live="polite">
        {list.length} {list.length === 1 ? 'exercise' : 'exercises'}
        {nf ? ` · ${nf} filter${nf > 1 ? 's' : ''}` : ''}
        {nf > 0 && (
          <button class="btn-text" onClick={() => (filters.value = { ...EMPTY_FILTERS })}>
            Clear
          </button>
        )}
      </p>
      <div class="ex-list">
        {list.slice(0, limit).map((ex) => (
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
        {list.length > limit && (
          <button class="btn btn-ghost wide" onClick={() => setLimit(limit + 80)}>
            Show more ({list.length - limit})
          </button>
        )}
        {!list.length && (
          <div class="empty small">
            <p>No exercises match.</p>
            <p class="muted">Try the other language, fewer words, or clear filters. You can also create a custom exercise.</p>
          </div>
        )}
      </div>
      <FilterSheet open={showFilters} onClose={() => setShowFilters(false)} filters={f} onChange={(v) => (filters.value = v)} />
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
      title={props.title ?? 'Add exercises'}
      full
      class="picker"
      footer={
        props.multi && sel.length ? (
          <div class="picker-actions">
            <button class="btn btn-primary grow" onClick={() => props.onDone(sel)}>
              Add {sel.length} {sel.length === 1 ? 'exercise' : 'exercises'}
            </button>
            {sel.length > 1 && (
              <button class="btn btn-ghost grow" onClick={() => props.onDone(sel, true)}>
                <Link2 size={18} /> Add as superset
              </button>
            )}
          </div>
        ) : undefined
      }
    >
      {props.open && (
        <>
          {props.multi && <p class="muted small-text picker-hint">Tap to select several. Tap a photo, or press and hold a row, to see it bigger.</p>}
          <ExerciseBrowser onPick={pick} pickInPreview selected={sel} />
        </>
      )}
    </Sheet>
  )
}
