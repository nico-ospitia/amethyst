import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { lookKey, lookOf } from '../lib/avatar'
import type { MuscleLooks } from '../lib/body3d'
import { place, type Placed, type Resting, resting } from '../lib/callouts'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { settings } from '../lib/state'
import { plural } from '../lib/util'
import { Body3D, bodyPoster, looksKey, type Where } from './body3d'
import { bodyOn, groupName, useBodyNow } from './body-state-ui'

/*
 * The avatar on Home, as the body is now: what's recovering, red and swollen. A finger turns it; a tap puts a label on
 * each part that's recovering, for a moment, and they open the body's own page.
 */

/** Points: how big its picture is drawn (it's shown at the size there's room for). */
const W = 237
const H = 316
const pictures = new Map<string, string>()
const NO_WORK = new Map<string, number>()
const AS_IT_IS: MuscleLooks = { pump: new Map(), idle: new Map() }

/** Its still picture, until it's touched. It changes in steps, not every few minutes. */
function usePicture(looks: MuscleLooks) {
  const look = lookOf(settings.value)
  const step = (m: Map<string, number>) => new Map([...m].map(([k, v]) => [k, Math.round(v * 8) / 8]))
  const shown = useMemo(() => ({ ...looks, pump: step(looks.pump), idle: step(looks.idle) }), [looksKey(looks)])
  const key = `${lookKey(look)}|${looksKey(shown)}`
  const [src, setSrc] = useState(() => pictures.get(key) ?? null)
  useEffect(() => {
    const have = pictures.get(key)
    if (have) return setSrc(have)
    let alive = true
    const px = Math.min(3, Math.max(2, devicePixelRatio))
    bodyPoster(NO_WORK, look, W * px, H * px, { looks: shown })
      .then((url) => {
        if (!url) return
        pictures.set(key, url)
        if (alive) setSrc(url)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [key])
  return src
}

/** "20 h", "2 days" */
const timeLeft = (h: number) => (h < 24 ? tr('{n} h', { n: Math.max(1, Math.round(h)) }) : plural(Math.round(h / 24), 'day'))
const nameOf = (key: string) => (key === 'arms' ? tr('Arms') : key === 'legs' ? tr('Legs') : groupName(key))

/** Not trained for this many days, it says something about it. */
const AWAY = 14
/** Where the lines start, from the side of the page. */
const EDGE = 48

interface Said {
  labels: (Placed & Resting)[]
  text?: string
  w: number
  h: number
}

export function HomeBody() {
  const { state, groups, looks } = useBodyNow()
  const on = bodyOn.value
  const now = on ? looks : AS_IT_IS
  const src = usePicture(now)
  const box = useRef<HTMLDivElement>(null)
  const [said, setSaid] = useState<Said | null>(null)
  const [open, setOpen] = useState(false)

  const tap = (where: Where | null) => {
    if (open) return setOpen(false)
    const el = box.current!
    const list = resting(groups)
    const away = state.first != null && groups.every((g) => g.ago >= AWAY)
    const { clientWidth: w, clientHeight: h } = el
    const body = el.querySelector('.body3d')!
    const [out, mine] = [el.getBoundingClientRect(), body.getBoundingClientRect()]
    // from the body's box to the page's, where the lines start under the labels
    const dx = mine.left - out.left
    const at = place(list.map((r) => ({ key: r.key, spots: where?.(r.muscles) ?? null })), mine.width, h, dx - EDGE)
    const labels = at.map((p) => ({ ...list.find((r) => r.key === p.key)!, ...p, to: p.to && { ...p.to, x: p.to.x + dx } }))
    setSaid({ labels, w, h, text: list.length ? undefined : away ? tr('Remember me?') : tr('All ready') })
    setOpen(true)
  }
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => box.current?.contains(e.target as Node) || setOpen(false)
    document.addEventListener('pointerdown', away, true)
    const t = setTimeout(() => setOpen(false), 4200 + 400 * Math.max(0, (said?.labels.length ?? 0) - 3))
    return () => {
      document.removeEventListener('pointerdown', away, true)
      clearTimeout(t)
    }
  }, [open, said])

  return (
    <div ref={box} class="home-body">
      <div class="home-figure">
        <Body3D work={NO_WORK} look={lookOf(settings.value)} looks={now} label={tr('Your body today')} poster={src} onTap={on ? tap : undefined} onTurn={() => setOpen(false)} />
      </div>
      {on && (
        <button class="sr-only" onClick={() => go('body')}>
          {tr('Your body today')}
        </button>
      )}
      <div class={`says ${open ? 'on' : ''}`} role="status" inert={!open}>
        {said && (
          <>
            <svg width={said.w} height={said.h} aria-hidden="true">
              {said.labels.map(
                (l, i) =>
                  l.to && (
                    <g key={l.key} class={l.to.seen ? '' : 'behind'} style={{ '--n': i }}>
                      <line x1={l.side ? said.w - EDGE : EDGE} y1={l.y} x2={l.to.x} y2={l.to.y} />
                      <circle cx={l.to.x} cy={l.to.y} r="3.5" />
                    </g>
                  ),
              )}
            </svg>
            {said.labels.map((l, i) => (
              <button key={l.key} class={`say ${l.side ? 'right' : 'left'}`} style={{ top: l.y, '--n': i }} onClick={() => go('body')}>
                <b>{nameOf(l.key)}</b> {timeLeft(l.hours)}
              </button>
            ))}
            {said.text && (
              <button class="say alone" onClick={() => go('body')}>
                <b>{said.text}</b>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
