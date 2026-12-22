import { useEffect, useRef, useState } from 'preact/hooks'
import { type Look, lookKey } from '../lib/avatar'
import { type BodyData, bounds, deform, loadBody, type MuscleLooks, pumpLevels, regionScales, type Scale, stateScales, vertexLevels, vertexNormals, withHair } from '../lib/body3d'
import { HAIR, type HairStyle, loadHair, TIE } from '../lib/hair'
import { bodyAt, type Finale } from '../lib/finale'
import { tr } from '../lib/i18n'
import { outfitField } from '../lib/outfit'

/*
 * A small WebGL viewer for the 3D body: one mesh (body + hairstyle), soft studio lighting, drag to turn it,
 * slow turntable when idle (unless the phone asks for reduced motion). No 3D library needed. The outfit is
 * painted on the skin (outfit.ts) and the hair gets a strand-like sheen (Kajiya–Kay).
 */

const VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute vec4 aWear;
attribute float aGlow;
attribute vec4 aHair;
uniform mat4 uProj;
uniform mat4 uView;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
varying vec4 vWear;
varying float vGlow;
varying vec4 vHair;
void main() {
  vN = aNormal;
  vColor = aColor;
  vWorld = aPos;
  vWear = aWear;
  vGlow = aGlow;
  vHair = aHair;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`

const FS = `
precision mediump float;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
varying vec4 vWear;
varying float vGlow;
varying vec4 vHair;
uniform vec3 uEye;
uniform float uJoin;
uniform float uGlow;
uniform vec3 uGlowColor;
uniform vec3 uClothColor;
uniform float uRed;
uniform vec3 uRedColor;
float strand(vec3 t, vec3 h, float e) {
  float d = dot(t, h);
  return pow(max(0.0, 1.0 - d * d), e * 0.5);
}
void main() {
  // the outfit (outfit.ts): two pieces each between two limits, or one piece inside all four
  float a = min(vWear.x, vWear.y);
  float b = min(vWear.z, vWear.w);
  float wear = mix(max(a, b), min(a, b), uJoin);
#ifdef AA
  // its edge where that crosses 0, about a pixel wide
  float aa = max(fwidth(wear) * 0.75, 0.00015);
#else
  float aa = 0.0012;
#endif
  float cloth = smoothstep(-aa, aa, wear);
  float hair = step(0.5, vHair.w);
  // hair's own shadow, softened so where it meets the skin it doesn't draw a dark outline
  float ao = mix(1.0, 0.4 + 0.6 * clamp(vHair.w - 1.0, 0.0, 1.0), hair);
  vec3 albedo = mix(vColor, uClothColor, cloth);
  // how the muscles are doing: the ones still recovering turn red (fainter through clothes)
  float red = vGlow * uRed * (1.0 - 0.4 * cloth);
  albedo = mix(albedo, uRedColor, red * 0.94);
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
  vec3 light = amb * ao * ao + (vec3(1.0, 0.94, 0.86) * dk + vec3(0.5, 0.55, 0.75) * df * 0.4) * ao + vec3(0.7, 0.6, 1.0) * db * 0.35 * ao;
  vec3 c = base * light;
  vec3 h = normalize(key + v);
  if (hair > 0.5) {
    float tl = length(vHair.xyz);
    if (tl > 0.1) {
      // strands: a white highlight, and a wider one in the hair's colour shifted toward the roots
      vec3 t = vHair.xyz / tl;
      c += (vec3(0.13) * strand(normalize(t + n * 0.12), h, 110.0) + base * 1.4 * strand(normalize(t - n * 0.18), h, 26.0)) * ao * dk;
    } else {
      // curls: only a soft, broken sheen
      c += (vec3(0.03) + base * 0.5) * pow(max(dot(n, h), 0.0), 8.0) * ao * dk;
    }
  } else {
    c += vec3(0.1 * (1.0 - cloth * 0.6)) * pow(max(dot(n, h), 0.0), 28.0);
  }
  c += vec3(0.8, 0.72, 1.0) * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.22 * mix(1.0, 0.45 * ao, hair);
  // the share video: worked muscles flush warm and glow gold, strongest at the edges (skin only, not clothes)
  float g = vGlow * uGlow * (1.0 - cloth);
  c *= mix(vec3(1.0), vec3(1.25, 0.9, 0.7), g);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.5);
  c += uGlowColor * g * (0.1 + 2.2 * rim);
  c += pow(uRedColor, vec3(2.2)) * red * (0.02 + 0.45 * rim);
  gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`

const SKIN = hex('#c8977a')
const COLORS: Record<number, [number, number, number]> = {
  0: SKIN,
  3: hex('#efebe4'), // eye
  4: hex('#3b2a22'), // iris
}
/** linear RGB of the glow on worked muscles in the share video: warm gold */
const GLOW: [number, number, number] = [1.0, 0.5, 0.08]
/** muscles still recovering */
const RED = hex('#dc2630')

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

// ------------------------------------------------------------------ the mesh of a look
/** What doesn't change while the body grows: the mesh with its hair, colours, outfit and strand directions. */
interface Mesh {
  look: Look
  body: BodyData
  color: Float32Array
  /** four limits per vertex (outfit.ts) and how to join them */
  wear: Float32Array
  join: 0 | 1
  /** per vertex: strand direction (x, y, z) and 1 + ambient occlusion for hair, all 0 elsewhere */
  hair: Float32Array
  /** the head (skin and hair), for the close-ups of the hairstyles */
  headOf: Uint8Array
}

/** The body with the look's hair and outfit. Without the hair file (offline, not downloaded yet) it's drawn bald. */
async function buildMesh(look: Look): Promise<Mesh> {
  const base = await loadBody()
  const hair = await loadHair(look.hair, look.sex).catch(() => null)
  const body = withHair(base, look.sex, hair)
  const n = body.vertices
  const nb = base.vertices
  const hairColor = hex(look.hairColor)
  const color = new Float32Array(n * 3)
  for (let v = 0; v < n; v++) color.set(body.material[v] >= HAIR ? hairColor : (COLORS[body.material[v]] ?? SKIN), v * 3)
  const outfit = outfitField(base, look.sex, look.outfit)
  const wear = new Float32Array(n * 4)
  wear.set(outfit.limits)
  const strands = new Float32Array(n * 4)
  const head = base.regions.findIndex((r) => r.name === 'head')
  const headOf = new Uint8Array(n)
  for (let v = 0; v < nb; v++) if (base.regionIdx[v * 4] === head && base.regionW[v * 4] > 127) headOf[v] = 1
  if (hair)
    for (let v = 0; v < hair.vertices; v++) {
      const i = nb + v
      headOf[i] = 1
      // the hair tie wears the outfit's colour
      wear.fill(hair.material[v] === TIE ? 1 : -1, i * 4, i * 4 + 4)
      if (hair.material[v] === TIE) continue
      if (hair.flow) strands.set(hair.flow.subarray(v * 3, v * 3 + 3), i * 4)
      strands[i * 4 + 3] = 1 + hair.ao[v]
    }
  return { look, body, color, wear, join: outfit.join, hair: strands, headOf }
}

// ------------------------------------------------------------------ WebGL
interface GLState {
  gl: WebGLRenderingContext
  prog: WebGLProgram
  pos: WebGLBuffer
  nrm: WebGLBuffer
  col: WebGLBuffer
  wear: WebGLBuffer
  hair: WebGLBuffer
  /** per vertex: how worked its muscles are (lights up in the share video) */
  levels: WebGLBuffer
  idx: WebGLBuffer
  count: number
  mesh: Mesh | null
  /** 0 = no glow (the app), up to 1 in the share video */
  glow: number
  /** 1 when the levels are how pumped each part is (recovering muscles in red) */
  red: number
  height: number
  width: number
  /** box around the head (without its hair), and the top of the hair */
  head: { min: number[]; max: number[]; top: number }
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
  return s
}

function setup(canvas: HTMLCanvasElement, keep = false): GLState | null {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: keep })
  if (!gl) return null
  // pixel-wide outfit edges where the GPU can tell how fast the field changes
  const aa = !!gl.getExtension('OES_standard_derivatives')
  const prog = gl.createProgram()!
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS))
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, aa ? `#extension GL_OES_standard_derivatives : enable\n#define AA 1\n${FS}` : FS))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
  return {
    gl,
    prog,
    pos: gl.createBuffer()!,
    nrm: gl.createBuffer()!,
    col: gl.createBuffer()!,
    wear: gl.createBuffer()!,
    hair: gl.createBuffer()!,
    levels: gl.createBuffer()!,
    idx: gl.createBuffer()!,
    count: 0,
    mesh: null,
    glow: 0,
    red: 0,
    height: 1.7,
    width: 0.6,
    head: { min: [-0.1, 1.5, -0.1], max: [0.1, 1.75, 0.1], top: 1.75 },
  }
}

/** The look's mesh, its colours and outfit, and per vertex how worked (or how pumped) its muscles are. */
function uploadStatic(st: GLState, mesh: Mesh, levels: Float32Array) {
  const { gl } = st
  for (let v = mesh.body.core ?? mesh.body.vertices; v < mesh.body.vertices; v++) levels[v] = 0
  st.mesh = mesh
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.idx)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.body.tris, gl.STATIC_DRAW)
  st.count = mesh.body.tris.length
  for (const [buf, data] of [
    [st.col, mesh.color],
    [st.wear, mesh.wear],
    [st.hair, mesh.hair],
    [st.levels, levels],
  ] as const) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  }
}

/** The body's shape for these scales; `out` is reused between frames of the video. */
function uploadShape(st: GLState, scales: Record<string, Scale>, out?: Float32Array<ArrayBuffer>) {
  const { gl } = st
  const mesh = st.mesh!
  const pos = deform(mesh.body, mesh.look.sex, scales, out)
  for (const [buf, data] of [
    [st.pos, pos],
    [st.nrm, vertexNormals(pos, mesh.body.tris)],
  ] as const) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW)
  }
  const b = bounds(pos)
  st.height = b.max[1]
  st.width = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2])
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const core = mesh.body.core ?? mesh.body.vertices
  for (let v = 0; v < core; v++)
    if (mesh.headOf[v])
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pos[v * 3 + k])
        max[k] = Math.max(max[k], pos[v * 3 + k])
      }
  let top = max[1]
  for (let v = core; v < mesh.body.vertices; v++) top = Math.max(top, pos[v * 3 + 1])
  st.head = { min, max, top }
}

/** A workout's muscles (bigger the more sets, `amount` as in regionScales), or with `looks` how each muscle is doing now. */
function upload(st: GLState, mesh: Mesh, work: Map<string, number>, amount = 1, looks?: MuscleLooks) {
  st.red = looks ? 1 : 0
  uploadStatic(st, mesh, looks ? pumpLevels(mesh.body, mesh.look.sex, looks.pump) : vertexLevels(mesh.body, work))
  uploadShape(st, looks ? stateScales(looks) : regionScales(work, amount))
}

type Framing = 'body' | 'head'

function draw(st: GLState, angle: number, fixed = false, framing: Framing = 'body') {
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
  if (!st.mesh) return
  gl.enable(gl.DEPTH_TEST)
  gl.useProgram(prog)
  const aspect = w / Math.max(h, 1)
  const fov = (28 * Math.PI) / 180
  let target: number[]
  let dist: number
  let lift: number
  if (framing === 'head') {
    // a close-up of the head from just under the chin to the top of the hair (long hair runs out of the picture)
    const { min, max, top } = st.head
    const bottom = min[1] - 0.03
    const tall = top - bottom
    target = [(min[0] + max[0]) / 2, bottom + tall * 0.5, (min[2] + max[2]) / 2]
    dist = Math.max((tall * 0.6) / Math.tan(fov / 2), ((max[2] - min[2]) * 0.75) / (Math.tan(fov / 2) * aspect))
    lift = 0.06
  } else {
    // fit the whole body (height, and width for very wide bodies) with a margin
    target = [0, st.height * 0.5, 0]
    dist = Math.max((st.height * 0.62) / Math.tan(fov / 2), (st.width * 0.62) / (Math.tan(fov / 2) * aspect))
    lift = 0.12
  }
  const eye = [target[0] + Math.sin(angle) * dist, target[1] + dist * lift, target[2] + Math.cos(angle) * dist]
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uProj'), false, perspective(fov, aspect, dist * 0.2, dist * 4))
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uView'), false, lookAt(eye, target, [0, 1, 0]))
  gl.uniform3fv(gl.getUniformLocation(prog, 'uEye'), eye)
  gl.uniform3fv(gl.getUniformLocation(prog, 'uClothColor'), hex(st.mesh.look.outfitColor))
  gl.uniform1f(gl.getUniformLocation(prog, 'uJoin'), st.mesh.join)
  gl.uniform1f(gl.getUniformLocation(prog, 'uGlow'), st.glow)
  gl.uniform3fv(gl.getUniformLocation(prog, 'uGlowColor'), GLOW)
  gl.uniform1f(gl.getUniformLocation(prog, 'uRed'), st.red)
  gl.uniform3fv(gl.getUniformLocation(prog, 'uRedColor'), RED)
  for (const [name, buf, size] of [
    ['aPos', st.pos, 3],
    ['aNormal', st.nrm, 3],
    ['aColor', st.col, 3],
    ['aWear', st.wear, 4],
    ['aGlow', st.levels, 1],
    ['aHair', st.hair, 4],
  ] as const) {
    const loc = gl.getAttribLocation(prog, name)
    if (loc < 0) continue
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0)
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.idx)
  gl.drawElements(gl.TRIANGLES, st.count, gl.UNSIGNED_SHORT, 0)
}

const free = (gl: WebGLRenderingContext) => gl.getExtension('WEBGL_lose_context')?.loseContext()

/**
 * The body drawn once into an offscreen canvas of `w` × `h` pixels (for the share image). `amount` as in regionScales;
 * with `looks`, the body as its muscles are now instead of the workout.
 */
export async function renderBodySnapshot(
  work: Map<string, number>,
  look: Look,
  w: number,
  h: number,
  angle = 0.5,
  amount = 1,
  looks?: MuscleLooks,
): Promise<HTMLCanvasElement | null> {
  const mesh = await buildMesh(look)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const st = setup(canvas, true)
  if (!st) return null
  upload(st, mesh, work, amount, looks)
  draw(st, angle, true)
  return canvas
}

/**
 * The body frame by frame, for the share video: `frame(amount, angle, glow)` grows it from untrained (0) to
 * the whole workout (1), turns it and lights up the worked muscles (glow 0–1). The camera stays framed for the
 * finished body, so it visibly grows. Call `dispose()` at the end to free the WebGL context.
 */
export async function bodyAnimator(work: Map<string, number>, look: Look, w: number, h: number) {
  const mesh = await buildMesh(look)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const st = setup(canvas, true)
  if (!st) return null
  uploadStatic(st, mesh, vertexLevels(mesh.body, work))
  const buf = new Float32Array(mesh.body.vertices * 3)
  uploadShape(st, regionScales(work), buf)
  const fit = { height: st.height, width: st.width }
  let shape = 1
  return {
    frame(amount: number, angle: number, glow: number): HTMLCanvasElement {
      if (amount !== shape) {
        uploadShape(st, regionScales(work, amount), buf)
        shape = amount
      }
      st.height = fit.height
      st.width = fit.width
      st.glow = glow
      draw(st, angle, true)
      return canvas
    },
    dispose() {
      free(st.gl)
    },
  }
}

/** A still picture of the body as a PNG data URL, for small thumbnails. The WebGL context is freed right away. */
export async function bodyThumbnail(work: Map<string, number>, look: Look, w: number, h: number, angle = 0.5, looks?: MuscleLooks): Promise<string | null> {
  const canvas = await renderBodySnapshot(work, look, w, h, angle, 1, looks)
  if (!canvas) return null
  try {
    return canvas.toDataURL('image/png')
  } finally {
    const gl = canvas.getContext('webgl')
    if (gl) free(gl)
  }
}

export interface HeadShots {
  /** square, in pixels */
  size: number
  /** the body under the head, as in regionScales (the head gets smaller as the body grows) */
  work: Map<string, number>
  amount: number
  /** default: nearly from the side, so a ponytail shows */
  angle?: number
  signal?: AbortSignal
}

/**
 * Close-ups of the head wearing each of `styles`, one WebGL context for all of them, as PNG data URLs.
 * `onEach` gets them as they're made; stops early when `signal` aborts.
 */
export async function hairThumbnails(look: Look, styles: readonly HairStyle[], o: HeadShots, onEach: (style: HairStyle, url: string) => void): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = o.size
  canvas.height = o.size
  const st = setup(canvas, true)
  if (!st) return
  try {
    for (const style of styles) {
      const mesh = await buildMesh({ ...look, hair: style })
      if (o.signal?.aborted) return
      upload(st, mesh, o.work, o.amount)
      draw(st, o.angle ?? 0.95, true, 'head')
      onEach(style, canvas.toDataURL('image/png'))
      // let the page breathe between pictures
      await new Promise((r) => setTimeout(r, 0))
    }
  } finally {
    free(st.gl)
  }
}

/** A short key that changes when the looks do. */
export const looksKey = (l?: MuscleLooks) =>
  l ? [...l.pump, ...[...l.thin].map(([m, v]) => [`~${m}`, v] as const)].map(([m, v]) => `${m}:${v.toFixed(2)}`).join() : ''

/**
 * The body, bulked up where `work` (sets per muscle) says, wearing `look`. Drag to turn it.
 * `amount` (0–1) grows it only part of the way, like regionScales. With `looks`, the body as its muscles are now.
 * With `finale`, it grows into the workout as you watch, once.
 */
export function Body3D(props: { work: Map<string, number>; look: Look; label: string; amount?: number; looks?: MuscleLooks; finale?: Finale | null }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const st = useRef<GLState | null>(null)
  const angle = useRef(0.35)
  /** how the finale is going: the size of the finished body, which the camera keeps, and the shape drawn now */
  const growing = useRef<{ height: number; width: number; amount: number; buf: Float32Array<ArrayBuffer> } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)
  const workKey = [...props.work].map(([k, v]) => `${k}:${v}`).join() + looksKey(props.looks)
  const key = lookKey(props.look)

  // start WebGL once
  useEffect(() => {
    if (!canvas.current) return
    let s: GLState | null = null
    try {
      s = setup(canvas.current)
    } catch {
      s = null
    }
    if (!s) {
      setFailed(tr("This phone can't draw 3D right now."))
      return
    }
    st.current = s
    setReady(true)
    return () => {
      if (st.current) free(st.current.gl)
      st.current = null
    }
  }, [])

  // reshape when the workout, the body or its look changes (the newest wins if a hairstyle is still loading)
  useEffect(() => {
    if (!ready) return
    let alive = true
    buildMesh(props.look)
      .then((mesh) => {
        if (!alive || !st.current) return
        const s = st.current
        upload(s, mesh, props.work, props.amount ?? 1, props.looks)
        if (props.finale && !props.finale.over) {
          growing.current = { height: s.height, width: s.width, amount: 1, buf: new Float32Array(mesh.body.vertices * 3) }
          props.finale.start()
        } else draw(s, angle.current)
        setShown(true)
      })
      .catch(() => alive && setFailed(tr("Couldn't load the 3D body.")))
    return () => {
      alive = false
    }
  }, [ready, workKey, key, props.amount])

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
      const free = dragX == null && now > idleUntil
      const g = growing.current
      if (g && st.current && props.finale) {
        const at = bodyAt(props.finale.t)
        if (at.amount !== g.amount) {
          uploadShape(st.current, regionScales(props.work, at.amount), g.buf)
          Object.assign(st.current, { height: g.height, width: g.width })
          g.amount = at.amount
        }
        st.current.glow = at.glow
        if (free) angle.current = at.angle
        if (props.finale.over) growing.current = null
      } else if (!still && free) angle.current += dt * 0.00045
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
      {!shown && !failed && <p class="body3d-msg muted small-text">{tr('Loading the 3D body…')}</p>}
      {failed && <p class="body3d-msg muted small-text">{failed}</p>}
    </div>
  )
}
