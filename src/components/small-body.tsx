import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { lookOf } from '../lib/avatar'
import { fatShift } from '../lib/body-fat'
import { buildMesh, draw, free, type GLState, type Mesh, onLost, setup, uploadPositions, uploadStatic } from '../lib/body-gl'
import { deform, stateScales } from '../lib/body3d'
import { MINOR } from '../lib/body-state'
import type { Sex } from '../lib/health'
import { EASE, move } from '../lib/motion'
import { MUSCLE_ORDER } from '../lib/muscles'

/** On the screen (px); it's drawn three times as big. */
const [W, H] = [96, 118]
/** The camera's: it doesn't step back from who gets fat (m). */
const FRAME = { height: 1.78, width: 0.5 }

/** The body as thin as it gets, as it is and as fat as it gets. */
const shapes = new WeakMap<Mesh, Float32Array[]>()
function shapesOf(mesh: Mesh): Float32Array[] {
  let all = shapes.get(mesh)
  if (!all) {
    const { body, look } = mesh
    const idle = (k: number) => new Map(MUSCLE_ORDER.filter((m) => !MINOR.has(m)).map((m) => [m as string, k]))
    const shape = (k: number, fat: boolean) => deform(body, look.sex, stateScales({ pump: new Map(), idle: idle(k), fat }), undefined, fat ? fatShift(body, look.sex, idle(k)) : null)
    shapes.set(mesh, (all = [shape(1, false), shape(0, false), shape(1, true)]))
  }
  return all
}

/**
 * The avatar, small, standing on what's under it: as tall as they are, and as thin (−1) or as fat (1), while they say
 * so. `says`: what it says. Nothing where there's no WebGL.
 */
export function SmallBody({ sex, height, bulk, on, says }: { sex: Sex; height: number; bulk: number; on: boolean; says?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const gl = useRef<GLState | null>(null)
  const bubble = useRef<HTMLParagraphElement>(null)
  const now = useRef(bulk)
  now.current = bulk
  const [lost, setLost] = useState(0)
  const [drawn, setDrawn] = useState(false)
  const paint = () => {
    const st = gl.current
    if (!st?.mesh) return
    const [thin, as, fat] = shapesOf(st.mesh)
    const to = now.current < 0 ? thin : fat
    const k = Math.abs(now.current)
    uploadPositions(st, (out) => {
      for (let i = 0; i < out.length; i++) out[i] = as[i] + (to[i] - as[i]) * k
    })
    Object.assign(st, FRAME)
    draw(st, 0.42, true, 'card')
  }
  useEffect(() => {
    const st = (gl.current = setup(canvas.current!, true))
    if (!st) return
    let gone = false
    buildMesh(lookOf({ sex }))
      .then((mesh) => {
        if (gone) return
        uploadStatic(st, mesh, new Float32Array(mesh.body.vertices))
        paint()
        setDrawn(true)
      })
      // without the body's files (offline, the first time) there's nobody
      .catch(() => {})
    const stop = onLost(canvas.current!, () => setLost((n) => n + 1))
    return () => {
      gone = true
      stop()
      free(st.gl)
      gl.current = null
      setDrawn(false)
    }
  }, [sex, lost])
  useLayoutEffect(paint, [bulk])
  useLayoutEffect(() => void (says && move(bubble.current, [{ transform: 'scale(0.86)', opacity: 0 }, { transform: 'none', opacity: 1 }], 260, EASE.back)), [says])
  // 1.76 m is the size it's drawn at; whoever is taller is also a bit wider
  const tall = Math.min(1.16, Math.max(0.76, height / 176))
  return (
    <div class={`small-body ${on && drawn ? 'on' : ''}`} style={{ '--head': `${Math.round(H * 0.94 * tall)}px` }}>
      <i class="small-floor" />
      <canvas key={`${sex}${lost}`} ref={canvas} width={W * 3} height={H * 3} style={{ width: `${W}px`, height: `${H}px`, transform: `scale(${Math.sqrt(tall).toFixed(3)}, ${tall.toFixed(3)})` }} aria-hidden="true" />
      {says && (
        <p ref={bubble} class="bubble" role="status">
          {says}
        </p>
      )}
    </div>
  )
}
