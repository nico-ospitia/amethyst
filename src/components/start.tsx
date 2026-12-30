import { signal } from '@preact/signals'
import { ChevronLeft } from 'lucide-preact'
import type { RefObject } from 'preact'
import { useLayoutEffect, useRef } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { EASE, move, reducedMotion } from '../lib/motion'
import { go } from '../lib/router'
import { routines } from '../lib/state'
import type { Routine } from '../lib/types'
import { startWorkout } from '../lib/workout'
import { Library, MyRoutineRows } from './library'
import { Tick } from './tick'
import { Segmented, Sheet } from './ui'

/*
 * What the button on Home asks: from scratch or from a routine, and that one from mine or from the library.
 */

/** What it's asking, null when it's closed. It stays while a routine is looked at, to be there when coming back. */
export const asking = signal<null | 'how' | 'which'>(null)
const from = signal<'mine' | 'library' | null>(null)

const start = (r?: Routine) => {
  asking.value = null
  go('session', startWorkout(r && { routine: r }).id)
}

/** What's in a sheet changes: it comes from its side, and the sheet grows or shrinks to fit. */
function useTurn(ref: RefObject<HTMLElement | null>, step: number) {
  const was = useRef<{ step: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const sheet = ref.current?.closest<HTMLElement>('.sheet')
    if (!sheet) return void (was.current = null)
    const h = sheet.offsetHeight
    const old = was.current
    was.current = { step, h }
    if (!old || old.step === step) return
    move(ref.current, [{ transform: `translateX(${step > old.step ? 40 : -40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 300)
    if (h > old.h) return void move(sheet, [{ transform: `translateY(${h - old.h}px)` }, { transform: 'none' }], 340)
    if (h === old.h || reducedMotion()) return
    // it only gets shorter once it has gone down
    sheet.style.height = `${old.h}px`
    const down = sheet.animate([{ transform: 'none' }, { transform: `translateY(${old.h - h}px)` }], { duration: 300, easing: EASE.out, fill: 'forwards' })
    down.onfinish = down.oncancel = () => {
      sheet.style.height = ''
      down.oncancel = null
      down.cancel()
    }
  }, [step])
}

export function StartSheet() {
  const step = asking.value
  const body = useRef<HTMLDivElement>(null)
  useTurn(body, step === 'which' ? 2 : step ? 1 : 0)
  const part = from.value ?? (routines.value.length ? 'mine' : 'library')
  return (
    <Sheet open={!!step} onClose={() => (asking.value = null)} label={tr('Start workout')} class="start-sheet">
      <div ref={body}>
        {step === 'which' ? (
          <>
            <div class="start-head">
              <button class="icon-btn" aria-label={tr('Back')} onClick={() => (asking.value = 'how')}>
                <ChevronLeft size={24} />
              </button>
              <Segmented
                wide
                label={tr('Routines')}
                value={part}
                options={[
                  { value: 'mine', label: tr('Mine') },
                  { value: 'library', label: tr('Library') },
                ]}
                onChange={(v) => (from.value = v)}
              />
            </div>
            {part === 'mine' ? <MyRoutineRows onStart={start} /> : <Library />}
          </>
        ) : (
          <div class="start-ways">
            <button onClick={() => start()}>
              <Bar />
              <strong>{tr('From scratch')}</strong>
              <Tick leaves />
            </button>
            <button onClick={() => (asking.value = 'which')}>
              <Bar loaded />
              <strong>{tr('A routine')}</strong>
            </button>
          </div>
        )}
      </div>
    </Sheet>
  )
}

/** A bar with its plates on, or with the room for them. Each plate: how tall, how wide. */
const PLATES = [
  [74, 13],
  [74, 13],
  [48, 10],
]
function Bar({ loaded }: { loaded?: boolean }) {
  return (
    <svg class={`start-bar ${loaded ? 'loaded' : ''}`} viewBox="0 0 150 84" aria-hidden="true">
      <rect class="steel" x="2" y="39.8" width="146" height="4.4" rx="2.2" />
      {[-1, 1].flatMap((side) => {
        let x = 28
        return PLATES.map(([h, w], i) => {
          const at = side < 0 ? 75 - x - w : 75 + x
          x += w + 2
          const inset = loaded ? 0 : 0.75
          return <rect key={`${side}${i}`} class={`plate-${i}`} x={at + inset} y={42 - h / 2 + inset} width={w - 2 * inset} height={h - 2 * inset} rx="3.5" />
        })
      })}
      <rect class="stop" x="47" y="34" width="4" height="16" rx="1.5" />
      <rect class="stop" x="99" y="34" width="4" height="16" rx="1.5" />
    </svg>
  )
}
