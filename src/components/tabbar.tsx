import { signal } from '@preact/signals'
import { ChartColumn, Dumbbell, History, ListChecks } from 'lucide-preact'
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks'
import { msg, tr, trIn } from '../lib/i18n'
import { clamp, EASE, lerp, move } from '../lib/motion'
import { onPageScroll, pageEnd, pageTop } from '../lib/page'
import { go, type Tab } from '../lib/router'
import { Glint } from './glint'

const ITEMS: { tab: Tab; label: string; icon: typeof Dumbbell }[] = [
  { tab: 'workout', label: msg('Workout'), icon: Dumbbell },
  { tab: 'history', label: msg('History'), icon: History },
  { tab: 'exercises', label: msg('Exercises'), icon: ListChecks },
  { tab: 'progress', label: msg('Progress'), icon: ChartColumn },
]

/** The tabs are drawn in to the one you're on, out of the way of what you're reading. */
export const tabsSmall = signal(false)

/** Going down a page draws the tabs in; going back up, reaching the top or changing tab brings them back. */
function useDrawIn(tab: string) {
  useEffect(() => {
    const opened = performance.now()
    let last = pageTop()
    let turn = last
    let down = false
    const check = () => {
      // the bounce at either end of the page isn't you going back
      const y = clamp(pageTop(), 0, pageEnd())
      // a page that opens where you left it gets there by itself
      if (performance.now() - opened < 300) turn = last = y
      if (y === last) return
      if (y > last !== down) {
        down = !down
        turn = last
      }
      last = y
      if (y < 24 || turn - y > 16) tabsSmall.value = false
      else if (y - turn > 40) tabsSmall.value = true
    }
    const stop = onPageScroll(check)
    return () => {
      stop()
      tabsSmall.value = false
    }
  }, [tab])
}

/** The tabs: a glass capsule with a lens over the one you're on, which stretches like a drop on its way to another. */
export function TabBar({ current }: { current: string }) {
  const i = ITEMS.findIndex((t) => t.tab === current)
  const small = tabsSmall.value
  const nav = useRef<HTMLElement>(null)
  const was = useRef(i)
  useDrawIn(current)
  useLayoutEffect(() => {
    const from = was.current
    was.current = i
    if (from === i) return
    const far = Math.abs(i - from)
    const at = (n: number, x = 1, y = 1) => `translateX(${n * 100}%) scale(${x}, ${y})`
    const lens = nav.current!.querySelector('.tab-lens')!
    // its styles would still be taking it there when this ends
    for (const a of lens.getAnimations?.() ?? []) a.finish()
    move(
      lens,
      [
        { transform: at(from) },
        { transform: at(lerp(from, i, 0.58), 1.2 + 0.16 * far, 0.88 - 0.02 * far), offset: 0.36 },
        { transform: at(i, 0.95, 1.05), offset: 0.86 },
        { transform: at(i) },
      ],
      400 + 20 * far,
    )
    move(nav.current!.querySelector('.on svg'), [{ transform: 'none' }, { transform: 'translateY(-3px) scale(1.18)', offset: 0.42 }, { transform: 'none' }], 380, EASE.std, 50)
  }, [i])
  return (
    <nav ref={nav} class={`tabbar ${small ? 'small' : ''}`} aria-label={tr('Main')} style={{ '--i': i }}>
      <span class="glass tabs-glass">
        <Glint />
      </span>
      <span class="tab-lens" />
      {ITEMS.map(({ tab, label, icon: Icon }, n) => {
        const on = n === i
        return (
          <button
            key={tab}
            class={on ? 'on' : ''}
            style={{ '--n': n }}
            aria-current={on ? 'page' : undefined}
            aria-label={small && on ? tr('Show the tabs') : undefined}
            onClick={() => (small ? (tabsSmall.value = false) : go(tab, undefined, true))}
          >
            <span class="tab-icon">
              <Icon size={22} />
            </span>
            <span class="tab-name">{trIn('tab', label)}</span>
          </button>
        )
      })}
    </nav>
  )
}
