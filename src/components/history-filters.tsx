import { Check, ChevronDown, Pencil, Trophy, X } from 'lucide-preact'
import type { ComponentChildren } from 'preact'
import { createPortal } from 'preact/compat'
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { choices, type Facet, type Past, toggled } from '../lib/history-filter'
import { tr } from '../lib/i18n'
import { clamp, EASE, move } from '../lib/motion'
import { allTags, historyFilter, type HistoryFilter, type TagMode } from '../lib/tags'
import { plural } from '../lib/util'
import { groupName } from './body-state-ui'
import { Segmented } from './ui'

/*
 * What History is filtered by: a pill for each thing, which opens a menu to pick one or several. Then the pill says what
 * was picked, and its × takes it off.
 */

const said = (k: Facet, value: string) => (k === 'muscles' ? groupName(value) : value)
const several: Record<Facet, (n: number) => string> = {
  names: (n) => plural(n, 'name'),
  tags: (n) => plural(n, 'tag'),
  muscles: (n) => plural(n, 'muscle'),
}

export function HistoryFilters({ all, onEditTags }: { all: Past[]; onEditTags: () => void }) {
  const f = historyFilter.value
  const set = (change: Partial<HistoryFilter>) => (historyFilter.value = { ...f, ...change })
  const there = useMemo(() => choices(all), [all])
  const row = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<Facet | null>(null)
  const names: Record<Facet, string> = { names: tr('Name'), tags: tr('Tag'), muscles: tr('Muscle') }
  // a pill only if there's something to choose; and the one for tags, to edit them, also when no workout has any
  const shown = (['names', 'tags', 'muscles'] as const).filter((k) => f[k].length || (k === 'tags' ? allTags.value : there[k]).length > (k === 'names' ? 1 : 0))
  return (
    <>
      <div ref={row} class="chips scroll-x facets" role="group" aria-label={tr('Filters')}>
        {shown.map((k) => {
          const on = f[k]
          return (
            <span key={k} class={`facet ${on.length ? 'on' : ''}`} data-facet={k}>
              <button class="facet-open" aria-expanded={open === k} aria-label={on.length ? `${names[k]}: ${on.map((v) => said(k, v)).join(', ')}` : undefined} onClick={() => setOpen(k)}>
                {!on.length ? names[k] : on.length === 1 ? <span>{said(k, on[0])}</span> : several[k](on.length)}
                {!on.length && <ChevronDown size={16} strokeWidth={2.4} aria-hidden="true" />}
              </button>
              {on.length > 0 && (
                <button class="facet-off" aria-label={tr('Clear')} onClick={() => set({ [k]: [] })}>
                  <X size={17} strokeWidth={2.6} aria-hidden="true" />
                </button>
              )}
            </span>
          )
        })}
        {(f.records || all.some((p) => p.records > 0)) && (
          <button class={`facet facet-records ${f.records ? 'on' : ''}`} aria-pressed={f.records} aria-label={tr('Records')} onClick={() => set({ records: !f.records })}>
            <Trophy size={19} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
      {open && (
        <Dropped from={row.current!.querySelector(`[data-facet=${open}]`)!} label={names[open]} onClose={() => setOpen(null)}>
          {there[open].map(({ value, n }) => {
            const on = toggled(f[open], value).length < f[open].length
            return (
              <button key={value} class="choice" aria-pressed={on} onClick={() => set({ [open]: toggled(f[open], value) })}>
                <span>{said(open, value)}</span>
                <small>{n}</small>
                <Check size={19} strokeWidth={2.6} aria-hidden="true" />
              </button>
            )
          })}
          {open === 'tags' && f.tags.length > 1 && (
            <Segmented
              small
              wide
              label={tr('Match')}
              value={f.mode}
              options={[
                { value: 'any' as TagMode, label: tr('any of these') },
                { value: 'all' as TagMode, label: tr('all of these') },
              ]}
              onChange={(mode) => set({ mode })}
            />
          )}
          {open === 'tags' && (
            <button
              class="choice choice-edit"
              onClick={() => {
                setOpen(null)
                onEditTags()
              }}
            >
              <span>{tr('Edit tags')}</span>
              <Pencil size={17} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </Dropped>
      )}
    </>
  )
}

/** A menu under what opened it, over the page. It goes away with a tap anywhere else, which does nothing else. */
function Dropped({ from, label, onClose, children }: { from: Element; label: string; onClose: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current!
    const { left, bottom } = from.getBoundingClientRect()
    el.style.left = `${clamp(left, 12, innerWidth - 12 - el.offsetWidth)}px`
    el.style.top = `${bottom + 8}px`
    el.style.maxHeight = `${Math.min(400, innerHeight - bottom - 32)}px`
    move(el, [{ transform: 'scale(0.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], 220, EASE.out)
    el.querySelector('button')?.focus({ preventScroll: true })
    addEventListener('resize', onClose)
    return () => {
      removeEventListener('resize', onClose)
      from.querySelector('button')?.focus({ preventScroll: true })
    }
  }, [])
  return createPortal(
    <div class="dropped" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div class="dropped-away" onClick={onClose} />
      <div ref={box} class="dropped-menu" role="group" aria-label={label}>
        {children}
      </div>
    </div>,
    document.body,
  )
}
