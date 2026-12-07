import { useEffect, useRef, useState } from 'preact/hooks'
import { type BodyData, bounds, deform, loadBody, regionScales, type Scale, type Sex, vertexLevels, vertexNormals } from '../lib/body3d'
import { tr } from '../lib/i18n'

/*
 * A small WebGL viewer for the 3D body: one mesh, soft studio lighting, drag to turn it, slow
 * turntable when idle (unless the phone asks for reduced motion). No 3D library needed.
 */

const VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute float aRest;
attribute vec2 aCloth;
attribute float aGlow;
uniform mat4 uProj;
uniform mat4 uView;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
varying float vRest;
varying vec2 vCloth;
varying float vGlow;
void main() {
  vN = aNormal;
  vGlow = aGlow;
  vColor = aColor;
  vWorld = aPos;
  vRest = aRest;
  vCloth = aCloth;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`

const FS = `
precision mediump float;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
varying float vRest;
varying vec2 vCloth;
varying float vGlow;
uniform vec3 uEye;
uniform float uGlow;
uniform vec3 uGlowColor;
uniform vec2 uShorts;
uniform vec2 uTop;
uniform vec3 uClothColor;
float band(float y, vec2 r) {
  return smoothstep(r.x - 0.002, r.x + 0.002, y) * (1.0 - smoothstep(r.y - 0.002, r.y + 0.002, y));
}
void main() {
  // clothes follow the rest height, so their edges stay straight lines on the body
  float cloth = max(band(vRest, uShorts) * step(0.5, vCloth.x), band(vRest, uTop) * step(0.5, vCloth.y));
  vec3 albedo = mix(vColor, uClothColor, cloth);
  vec3 n = normalize(vN);
  vec3 v = normalize(uEye - vWorld);
  if (dot(n, v) < 0.0) n = -n;
  vec3 key = normalize(vec3(0.55, 0.75, 0.7));
  vec3 fill = normalize(vec3(-0.8, 0.25, 0.35));
  vec3 back = normalize(vec3(0.0, 0.4, -1.0));
  float wrap = 0.4;
  float dk = max(0.0, (dot(n, key) + wrap) / (1.0 + wrap));
  float df = max(0.0, (dot(n, fill) + wrap) / (1.0 + wrap));
  float db = max(0.0, dot(n, back));
  float hemi = 0.5 + 0.5 * n.y;
  vec3 base = pow(albedo, vec3(2.2));
  vec3 amb = mix(vec3(0.16, 0.13, 0.18), vec3(0.36, 0.34, 0.42), hemi);
  vec3 c = base * (amb + vec3(1.0, 0.94, 0.86) * dk + vec3(0.5, 0.55, 0.75) * df * 0.4 + vec3(0.7, 0.6, 1.0) * db * 0.35);
  vec3 h = normalize(key + v);
  c += vec3(0.1 * (1.0 - cloth * 0.6)) * pow(max(dot(n, h), 0.0), 28.0);
  c += vec3(0.8, 0.72, 1.0) * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.22;
  // the share video: worked muscles flush warm and glow gold, strongest at the edges (skin only, not clothes)
  float g = vGlow * uGlow * (1.0 - cloth);
  c *= mix(vec3(1.0), vec3(1.25, 0.9, 0.7), g);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.5);
  c += uGlowColor * g * (0.1 + 2.2 * rim);
  gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`

const COLORS: Record<number, [number, number, number]> = {
  0: hex('#c8977a'), // skin
  3: hex('#efebe4'), // eye
  4: hex('#3b2a22'), // iris
}
const CLOTH = hex('#3d1fb0')
/** linear RGB of the glow on worked muscles in the share video: warm gold */
const GLOW: [number, number, number] = [1.0, 0.5, 0.08]

function hex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

// ------------------------------------------------------------------ tiny matrix helpers (column-major)
function perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovy / 2)
  const nf = 1 / (near - far)
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0])
}

function lookAt(eye: number[], target: number[], up: number[]): Float32Array {
  const z = norm([eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]])
  const x = norm(cross(up, z))
  const y = cross(z, x)
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1])
}
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: number[]) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

interface GLState {
  gl: WebGLRenderingContext
  prog: WebGLProgram
  pos: WebGLBuffer
  nrm: WebGLBuffer
  col: WebGLBuffer
  rest: WebGLBuffer
  cloth: WebGLBuffer
  /** per vertex: how worked its muscles are (lights up in the share video) */
  levels: WebGLBuffer
  idx: WebGLBuffer
  count: number
  /** 0 = no glow (the app), up to 1 in the share video */
  glow: number
  height: number
  width: number
  sex: Sex
  clothes: BodyData['clothes']
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
  return s
}

function setup(canvas: HTMLCanvasElement, body: BodyData, keep = false): GLState | null {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: keep })
  if (!gl) return null
  const prog = gl.createProgram()!
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS))
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
  const idx = gl.createBuffer()!
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, body.tris, gl.STATIC_DRAW)
  const cloth = gl.createBuffer()!
  const bits = new Float32Array(body.vertices * 2)
  for (let v = 0; v < body.vertices; v++) {
    bits[v * 2] = body.cloth[v] & 1 ? 1 : 0
    bits[v * 2 + 1] = body.cloth[v] & 2 ? 1 : 0
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, cloth)
  gl.bufferData(gl.ARRAY_BUFFER, bits, gl.STATIC_DRAW)
  return {
    gl,
    prog,
    pos: gl.createBuffer()!,
    nrm: gl.createBuffer()!,
    col: gl.createBuffer()!,
    rest: gl.createBuffer()!,
    cloth,
    levels: gl.createBuffer()!,
    idx,
    count: body.tris.length,
    glow: 0,
    height: 1.7,
    width: 0.6,
    sex: 'm',
    clothes: body.clothes,
  }
}

/** What doesn't change while the body grows: colours, rest heights (for the clothes) and how worked each part is. */
function uploadStatic(st: GLState, body: BodyData, sex: Sex, work: Map<string, number>) {
  const { gl } = st
  const col = new Float32Array(body.vertices * 3)
  const rest = new Float32Array(body.vertices)
  const src = body.pos[sex]
  for (let v = 0; v < body.vertices; v++) {
    col.set(COLORS[body.material[v]] ?? COLORS[0], v * 3)
    rest[v] = src[v * 3 + 1]
  }
  st.sex = sex
  for (const [buf, data] of [
    [st.col, col],
    [st.rest, rest],
    [st.levels, vertexLevels(body, work)],
  ] as const) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  }
}

/** The body's shape for these scales; `out` is reused between frames of the video. */
function uploadShape(st: GLState, body: BodyData, sex: Sex, scales: Record<string, Scale>, out?: Float32Array<ArrayBuffer>) {
  const { gl } = st
  const pos = deform(body, sex, scales, out)
  for (const [buf, data] of [
    [st.pos, pos],
    [st.nrm, vertexNormals(pos, body.tris)],
  ] as const) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
  }
  const b = bounds(pos)
  st.height = b.max[1]
  st.width = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2])
}

function upload(st: GLState, body: BodyData, sex: Sex, work: Map<string, number>) {
  uploadStatic(st, body, sex, work)
  uploadShape(st, body, sex, regionScales(work))
}

function draw(st: GLState, angle: number, fixed = false) {
  const { gl, prog } = st
  const canvas = gl.canvas as HTMLCanvasElement
  let w = canvas.width
  let h = canvas.height
  if (!fixed) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = Math.round(canvas.clientWidth * dpr)
    h = Math.round(canvas.clientHeight * dpr)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
  }
  gl.viewport(0, 0, w, h)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
  gl.enable(gl.DEPTH_TEST)
  gl.useProgram(prog)
  const aspect = w / Math.max(h, 1)
  const fov = (28 * Math.PI) / 180
  const cy = st.height * 0.5
  // fit the whole body (height, and width for very wide bodies) with a margin
  const fitH = (st.height * 0.62) / Math.tan(fov / 2)
  const fitW = (st.width * 0.62) / (Math.tan(fov / 2) * aspect)
  const dist = Math.max(fitH, fitW)
  const eye = [Math.sin(angle) * dist, cy + dist * 0.12, Math.cos(angle) * dist]
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uProj'), false, perspective(fov, aspect, dist * 0.2, dist * 4))
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uView'), false, lookAt(eye, [0, cy, 0], [0, 1, 0]))
  gl.uniform3fv(gl.getUniformLocation(prog, 'uEye'), eye)
  const cl = st.clothes[st.sex]
  gl.uniform2fv(gl.getUniformLocation(prog, 'uShorts'), cl.shorts)
  gl.uniform2fv(gl.getUniformLocation(prog, 'uTop'), st.sex === 'f' ? cl.top : [9, -9])
  gl.uniform3fv(gl.getUniformLocation(prog, 'uClothColor'), CLOTH)
  gl.uniform1f(gl.getUniformLocation(prog, 'uGlow'), st.glow)
  gl.uniform3fv(gl.getUniformLocation(prog, 'uGlowColor'), GLOW)
  for (const [name, buf, size] of [
    ['aPos', st.pos, 3],
    ['aNormal', st.nrm, 3],
    ['aColor', st.col, 3],
    ['aRest', st.rest, 1],
    ['aCloth', st.cloth, 2],
    ['aGlow', st.levels, 1],
  ] as const) {
    const loc = gl.getAttribLocation(prog, name)
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0)
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.idx)
  gl.drawElements(gl.TRIANGLES, st.count, gl.UNSIGNED_SHORT, 0)
}

/** The body drawn once into an offscreen canvas of `w` × `h` pixels (for the share image). */
export async function renderBodySnapshot(work: Map<string, number>, sex: Sex, w: number, h: number, angle = 0.5): Promise<HTMLCanvasElement | null> {
  const body = await loadBody()
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const st = setup(canvas, body, true)
  if (!st) return null
  upload(st, body, sex, work)
  draw(st, angle, true)
  return canvas
}

/**
 * The body frame by frame, for the share video: `frame(amount, angle, glow)` grows it from untrained (0) to
 * the whole workout (1), turns it and lights up the worked muscles (glow 0–1). The camera stays framed for the
 * finished body, so it visibly grows. Call `dispose()` at the end to free the WebGL context.
 */
export async function bodyAnimator(work: Map<string, number>, sex: Sex, w: number, h: number) {
  const body = await loadBody()
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const st = setup(canvas, body, true)
  if (!st) return null
  uploadStatic(st, body, sex, work)
  const buf = new Float32Array(body.vertices * 3)
  uploadShape(st, body, sex, regionScales(work), buf)
  const fit = { height: st.height, width: st.width }
  let shape = 1
  return {
    frame(amount: number, angle: number, glow: number): HTMLCanvasElement {
      if (amount !== shape) {
        uploadShape(st, body, sex, regionScales(work, amount), buf)
        shape = amount
      }
      st.height = fit.height
      st.width = fit.width
      st.glow = glow
      draw(st, angle, true)
      return canvas
    },
    dispose() {
      st.gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

/** A still picture of the body as a PNG data URL, for small thumbnails. The WebGL context is freed right away. */
export async function bodyThumbnail(work: Map<string, number>, sex: Sex, w: number, h: number, angle = 0.5): Promise<string | null> {
  const canvas = await renderBodySnapshot(work, sex, w, h, angle)
  if (!canvas) return null
  try {
    return canvas.toDataURL('image/png')
  } finally {
    canvas.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/** The body, bulked up where `work` (sets per muscle) says. Drag to turn it. */
export function Body3D(props: { work: Map<string, number>; sex: Sex; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useRef<GLState | null>(null)
  const body = useRef<BodyData | null>(null)
  const angle = useRef(0.35)
  const [failed, setFailed] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const workKey = [...props.work].map(([k, v]) => `${k}:${v}`).join()

  // load the mesh and start WebGL once
  useEffect(() => {
    let alive = true
    loadBody()
      .then((b) => {
        if (!alive || !canvas.current) return
        body.current = b
        const s = setup(canvas.current, b)
        if (!s) {
          setFailed(tr("This phone can't draw 3D right now."))
          return
        }
        st.current = s
        setReady(true)
      })
      .catch(() => alive && setFailed(tr("Couldn't load the 3D body.")))
    return () => {
      alive = false
      st.current?.gl.getExtension('WEBGL_lose_context')?.loseContext()
      st.current = null
    }
  }, [])

  // reshape when the workout or the body changes
  useEffect(() => {
    if (!ready || !st.current || !body.current) return
    upload(st.current, body.current, props.sex, props.work)
    draw(st.current, angle.current)
  }, [ready, workKey, props.sex])

  // turntable + drag
  useEffect(() => {
    if (!ready) return
    const el = canvas.current!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0
    let visible = true
    let last = performance.now()
    let dragX: number | null = null
    let idleUntil = 0
    const frame = (now: number) => {
      const dt = Math.min(now - last, 64)
      last = now
      if (!still && dragX == null && now > idleUntil) angle.current += dt * 0.00045
      if (st.current && visible) draw(st.current, angle.current)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(el)
    const down = (e: PointerEvent) => {
      dragX = e.clientX
      el.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (dragX == null) return
      angle.current += (e.clientX - dragX) * 0.012
      dragX = e.clientX
    }
    const up = () => {
      dragX = null
      idleUntil = performance.now() + 2500
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [ready])

  return (
    <div class="body3d">
      <canvas ref={canvas} role="img" aria-label={props.label} />
      {!ready && !failed && <p class="body3d-msg muted small-text">{tr('Loading the 3D body…')}</p>}
      {failed && <p class="body3d-msg muted small-text">{failed}</p>}
    </div>
  )
}
