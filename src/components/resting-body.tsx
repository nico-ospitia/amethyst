import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { lookKey, lookOf } from '../lib/avatar'
import { looksKey, type MuscleLooks } from '../lib/body3d'
import type { GroupState } from '../lib/body-state'
import { place, type Placed, type Resting, resting } from '../lib/callouts'
import { BODY } from '../lib/flight'
import { tr } from '../lib/i18n'
import { settings } from '../lib/state'
import { plural } from '../lib/util'
import { Body3D, bodyPoster, type Where } from './body3d'
import { groupName, muscleTip } from './body-state-ui'

/*
 * The body as its muscles are, with a line to each part that's recovering and how long it will take: the top of its own
 * page (screens/body.tsx). Home shows the same picture of it, so it flies from there to here.
 */

/** Points: how big its picture is drawn (it's shown at the size there's room for). */
const W = 237
const H = 316
const pictures = new Map<string, string>()
export const NO_WORK = new Map<string, number>()

/** The looks, changing in steps and not every few minutes. */
export function useSteps(looks: MuscleLooks): MuscleLooks {
  const step = (m: Map<string, number>) => new Map([...m].map(([k, v]) => [k, Math.round(v * 8) / 8]))
  const now = { ...looks, pump: step(looks.pump), idle: step(looks.idle) }
  return useMemo(() => now, [looksKey(now)])
}

/** The picture of the body with those looks, as it stands on its own page or, `alive`, on Home. */
const keyOf = (looks: MuscleLooks, alive: boolean) => `${lookKey(lookOf(settings.value))}|${looksKey(looks)}|${alive}`
export async function takePicture(looks: MuscleLooks, alive = false): Promise<string | null> {
  const key = keyOf(looks, alive)
  const have = pictures.get(key)
  if (have) return have
  const px = Math.min(3, Math.max(2, devicePixelRatio))
  const url = await bodyPoster(NO_WORK, lookOf(settings.value), W * px, H * px, { looks, alive }).catch(() => null)
  if (url) pictures.set(key, url)
  return url
}

/** The same, for whoever shows it. */
export function usePicture(looks: MuscleLooks, alive = false) {
  const key = keyOf(looks, alive)
  const [src, setSrc] = useState(() => pictures.get(key) ?? null)
  useEffect(() => {
    let on = true
    void takePicture(looks, alive).then((url) => on && url && setSrc(url))
    return () => {
      on = false
    }
  }, [key])
  return src
}

/** "20 h", "2 days" */
const timeLeft = (h: number) => (h < 24 ? tr('{n} h', { n: Math.max(1, Math.round(h)) }) : plural(Math.round(h / 24), 'day'))
const nameOf = (key: string) => (key === 'arms' ? tr('Arms') : key === 'legs' ? tr('Legs') : groupName(key))

/** Not trained for this many days, it says something about it. */
const AWAY = 14
/** Where the lines start, from the side of the box. */
const EDGE = 48

/** The labels around the body in `el`, and where the line of each one ends. */
function around(el: HTMLElement, list: Resting[], where: Where | null): Placed[] {
  const [out, mine] = [el.getBoundingClientRect(), el.querySelector('.body3d')!.getBoundingClientRect()]
  // from the body's box to this one, where the lines start under the labels
  const dx = mine.left - out.left
  const at = place(list.map((r) => ({ key: r.key, spots: where?.(r.muscles) ?? null })), mine.width, mine.height, dx - EDGE)
  return at.map((p) => ({ ...p, to: p.to && { ...p.to, x: p.to.x + dx } }))
}

/** `now`: its looks at this moment, for its picture; `looks` and `groups`, at the moment on the screen. */
export function RestingBody(props: { now: MuscleLooks; looks: MuscleLooks; groups: GroupState[]; everTrained: boolean; label: string }) {
  const { groups } = props
  const src = usePicture(useSteps(props.now))
  const box = useRef<HTMLDivElement>(null)
  /** how to find the muscles in the picture; null while it turns */
  const [still, setStill] = useState<{ where: Where | null } | null>(null)
  const list = resting(groups)
  /** each label stays in its place while others come and go */
  const last = useRef<{ still: object; all: Placed[] } | null>(null)
  const all = useMemo(() => {
    if (!still || !box.current) return []
    const had = last.current?.still === still ? last.current.all : []
    const put = list.every((r) => had.some((p) => p.key === r.key)) ? had : around(box.current, list, still.where)
    last.current = { still, all: put }
    return put
  }, [still, list.map((r) => r.key).join()])
  const width = useWidth(box, () => setStill((s) => s && { ...s }))
  const labels = all.flatMap((p) => {
    const r = list.find((x) => x.key === p.key)
    return r ? [{ ...p, hours: r.hours }] : []
  })
  const alone = list.length ? '' : props.everTrained && groups.every((g) => g.ago >= AWAY) ? tr('Remember me?') : tr('All ready')

  return (
    <div ref={box} class="body-now">
      <div class="home-figure" data-photo={BODY}>
        <Body3D
          work={NO_WORK}
          look={lookOf(settings.value)}
          looks={props.looks}
          label={props.label}
          poster={src}
          tip={muscleTip}
          onTurn={() => setStill(null)}
          onStill={(where) => setStill({ where })}
        />
      </div>
      {/* the lists under it say the same to who can't see it */}
      <div class={`says ${still ? 'on' : ''}`} aria-hidden="true">
        <svg>
          {labels.map(
            (l, i) =>
              l.to && (
                <g key={l.key} class={l.to.seen ? '' : 'behind'} style={{ '--n': i }}>
                  <line x1={l.side ? width - EDGE : EDGE} y1={l.y} x2={l.to.x} y2={l.to.y} />
                  <circle cx={l.to.x} cy={l.to.y} r="3.5" />
                </g>
              ),
          )}
        </svg>
        {labels.map((l, i) => (
          <span key={l.key} class={`say ${l.side ? 'right' : 'left'}`} style={{ top: l.y, '--n': i }}>
            <b>{nameOf(l.key)}</b> {timeLeft(l.hours)}
          </span>
        ))}
        {still && alone && (
          <span class="say alone">
            <b>{alone}</b>
          </span>
        )}
      </div>
    </div>
  )
}

/** How wide it is, and `changed` when that changes (the phone was turned). */
function useWidth(el: { current: HTMLElement | null }, changed: () => void): number {
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    setW(el.current!.clientWidth)
    const o = new ResizeObserver(([e]) => {
      const now = Math.round(e.contentRect.width)
      setW((was) => {
        if (was && was !== now) changed()
        return now
      })
    })
    o.observe(el.current!)
    return () => o.disconnect()
  }, [])
  return w
}
