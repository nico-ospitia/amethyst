import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { type Look, lookKey } from '../lib/avatar'
import { type BodyData, bounds, deform, loadBody, type MuscleLooks, pumpLevels, regionScales, type Scale, stateScales, type Vec3, vertexLevels, vertexNormals, withHair } from '../lib/body3d'
import { type Camera, type Hit, hitPoint, muscleLevels, pickMuscle, project } from '../lib/body-pick'
import { bodyAt, type Finale } from '../lib/finale'
import { HAIR, type HairStyle, loadHair, TIE } from '../lib/hair'
import { tr } from '../lib/i18n'
import { clamp, reducedMotion } from '../lib/motion'
import { outfitField } from '../lib/outfit'

/*
 * A small WebGL viewer for the 3D body: one mesh (body + hairstyle), soft studio lighting, drag to turn it, tap a
 * muscle to light it up and read about it, slow turntable when idle (unless the phone asks for reduced motion).
 * No 3D library needed. The outfit is
 * painted on the skin (outfit.ts) and the hair gets a strand-like sheen (Kajiya–Kay).
 */

const VS = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute vec4 aWear;
attribute float aGlow;
attribute float aLit;
attribute vec4 aHair;
uniform mat4 uProj;
uniform mat4 uView;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
varying vec4 vWear;
varying vec2 vGlow;
varying vec4 vHair;
void main() {
  vN = aNormal;
  vColor = aColor;
  vWorld = aPos;
  vWear = aWear;
  vGlow = vec2(aGlow, aLit);
  vHair = aHair;
  gl_Position = uProj * uView * vec4(aPos, 1.0);
}`

const FS = `
precision mediump float;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
varying vec4 vWear;
varying vec2 vGlow;
varying vec4 vHair;
uniform vec3 uEye;
uniform float uJoin;
uniform float uGlow;
uniform vec3 uGlowColor;
uniform vec3 uClothColor;
uniform float uRed;
uniform vec3 uRedColor;
uniform float uLit;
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
  float red = vGlow.x * uRed * (1.0 - 0.4 * cloth);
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
  float g = vGlow.x * uGlow * (1.0 - cloth);
  c *= mix(vec3(1.0), vec3(1.25, 0.9, 0.7), g);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.5);
  c += uGlowColor * g * (0.1 + 2.2 * rim);
  c += pow(uRedColor, vec3(2.2)) * red * (0.02 + 0.45 * rim);
  // the muscle under the finger: violet light, also through the clothes
  float lit = smoothstep(0.15, 0.75, vGlow.y) * uLit;
  c = mix(c, vec3(0.32, 0.17, 1.0) * (0.35 + 0.8 * dk) + vec3(0.12, 0.09, 0.2), 0.62 * lit);
  c += vec3(0.5, 0.36, 1.0) * lit * (0.06 + 0.9 * rim);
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
  /** per vertex: how much of it is the muscle under the finger */
  lit: WebGLBuffer
  idx: WebGLBuffer
  count: number
  mesh: Mesh | null
  /** the vertices as they're drawn now, and their normals */
  shape: Float32Array<ArrayBuffer>
  normals: Float32Array<ArrayBuffer>
  /** 0 = no glow (the app), up to 1 in the share video */
  glow: number
  /** 1 when the levels are how pumped each part is (recovering muscles in red) */
  red: number
  /** 0–1: the light on the muscle under the finger */
  light: number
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
    lit: gl.createBuffer()!,
    idx: gl.createBuffer()!,
    count: 0,
    mesh: null,
    shape: new Float32Array(0),
    normals: new Float32Array(0),
    glow: 0,
    red: 0,
    light: 0,
    height: 1.7,
    width: 0.6,
    head: { min: [-0.1, 1.5, -0.1], max: [0.1, 1.75, 0.1], top: 1.75 },
  }
}

/** The look's mesh, its colours and outfit (once), and per vertex how worked (or how pumped) its muscles are. */
function uploadStatic(st: GLState, mesh: Mesh, levels: Float32Array) {
  const { gl } = st
  for (let v = mesh.body.core ?? mesh.body.vertices; v < mesh.body.vertices; v++) levels[v] = 0
  gl.bindBuffer(gl.ARRAY_BUFFER, st.levels)
  gl.bufferData(gl.ARRAY_BUFFER, levels, gl.DYNAMIC_DRAW)
  if (st.mesh === mesh) return
  st.mesh = mesh
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.idx)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.body.tris, gl.STATIC_DRAW)
  st.count = mesh.body.tris.length
  for (const [buf, data] of [
    [st.col, mesh.color],
    [st.wear, mesh.wear],
    [st.hair, mesh.hair],
  ] as const) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  }
}

/** The body's shape for these scales, in the same memory as the last one. */
function uploadShape(st: GLState, scales: Record<string, Scale>) {
  const { gl } = st
  const mesh = st.mesh!
  const n = mesh.body.vertices * 3
  if (st.shape.length !== n) {
    st.shape = new Float32Array(n)
    st.normals = new Float32Array(n)
  }
  const pos = deform(mesh.body, mesh.look.sex, scales, st.shape)
  for (const [buf, data] of [
    [st.pos, pos],
    [st.nrm, vertexNormals(pos, mesh.body.tris, st.normals)],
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

/** The whole body with some air around it, closer (small, on a card) or only its head. */
type Framing = 'body' | 'card' | 'head'
const FOV = (28 * Math.PI) / 180

function cameraOf(st: GLState, angle: number, aspect: number, framing: Framing): Camera & { dist: number } {
  let target: Vec3
  let dist: number
  let lift: number
  if (framing === 'head') {
    // a close-up of the head from just under the chin to the top of the hair (long hair runs out of the picture)
    const { min, max, top } = st.head
    const bottom = min[1] - 0.03
    const tall = top - bottom
    target = [(min[0] + max[0]) / 2, bottom + tall * 0.5, (min[2] + max[2]) / 2]
    dist = Math.max((tall * 0.6) / Math.tan(FOV / 2), ((max[2] - min[2]) * 0.75) / (Math.tan(FOV / 2) * aspect))
    lift = 0.06
  } else {
    // fit the whole body (height, and width for very wide bodies) with a margin
    const air = framing === 'card' ? 0.55 : 0.62
    target = [0, st.height * 0.5, 0]
    dist = Math.max((st.height * air) / Math.tan(FOV / 2), (st.width * air) / (Math.tan(FOV / 2) * aspect))
    lift = 0.12
  }
  const eye: Vec3 = [target[0] + Math.sin(angle) * dist, target[1] + dist * lift, target[2] + Math.cos(angle) * dist]
  return { eye, target, fov: FOV, aspect, dist }
}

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
  const { eye, target, dist, fov, aspect } = cameraOf(st, angle, w / Math.max(h, 1), framing)
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uProj'), false, perspective(fov, aspect, dist * 0.2, dist * 4))
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uView'), false, lookAt(eye, target, [0, 1, 0]))
  gl.uniform3fv(gl.getUniformLocation(prog, 'uEye'), eye)
  gl.uniform3fv(gl.getUniformLocation(prog, 'uClothColor'), hex(st.mesh.look.outfitColor))
  gl.uniform1f(gl.getUniformLocation(prog, 'uJoin'), st.mesh.join)
  gl.uniform1f(gl.getUniformLocation(prog, 'uGlow'), st.glow)
  gl.uniform3fv(gl.getUniformLocation(prog, 'uGlowColor'), GLOW)
  gl.uniform1f(gl.getUniformLocation(prog, 'uRed'), st.red)
  gl.uniform3fv(gl.getUniformLocation(prog, 'uRedColor'), RED)
  gl.uniform1f(gl.getUniformLocation(prog, 'uLit'), st.light)
  for (const [name, buf, size] of [
    ['aPos', st.pos, 3],
    ['aNormal', st.nrm, 3],
    ['aColor', st.col, 3],
    ['aWear', st.wear, 4],
    ['aGlow', st.levels, 1],
    ['aLit', st.lit, 1],
    ['aHair', st.hair, 4],
  ] as const) {
    const loc = gl.getAttribLocation(prog, name)
    if (loc < 0) continue
    if (buf === st.lit && !st.light) {
      gl.disableVertexAttribArray(loc)
      continue
    }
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
  framing: Framing = 'body',
): Promise<HTMLCanvasElement | null> {
  const mesh = await buildMesh(look)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const st = setup(canvas, true)
  if (!st) return null
  upload(st, mesh, work, amount, looks)
  draw(st, angle, true, framing)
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
  uploadShape(st, regionScales(work))
  const fit = { height: st.height, width: st.width }
  let shape = 1
  return {
    frame(amount: number, angle: number, glow: number): HTMLCanvasElement {
      if (amount !== shape) {
        uploadShape(st, regionScales(work, amount))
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

/** Where the body on a card faces: its still picture, and the live one that takes its place when it's touched. */
const CARD_ANGLE = 0.5

/** A still picture of the body for a card (Body3D's `poster`), as a PNG data URL. The WebGL context is freed right away. */
export async function bodyPoster(work: Map<string, number>, look: Look, w: number, h: number, looks?: MuscleLooks): Promise<string | null> {
  const canvas = await renderBodySnapshot(work, look, w, h, CARD_ANGLE, 1, looks, 'card')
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

/** How long a touch can last and still be a tap (ms), and how far it can go (px). */
const TAP = 500
const SLOP = 7

/**
 * The body, bulked up where `work` (sets per muscle) says, wearing `look`. Drag to turn it.
 * `amount` (0–1) grows it only part of the way, like regionScales. With `looks`, the body as its muscles are now.
 * With `finale`, it grows into the workout as you watch, once.
 * With `tip`, tapping a muscle lights it up and shows what `tip` says about it in a bubble, which follows it as it turns.
 * With `poster`, that picture (bodyPoster) stands in for it until it's touched, and it doesn't turn by itself;
 * `onMiss` is a tap next to the muscles.
 */
export function Body3D(props: {
  work: Map<string, number>
  look: Look
  label: string
  amount?: number
  looks?: MuscleLooks
  finale?: Finale | null
  tip?: (muscle: string) => ComponentChildren
  poster?: string | null
  onMiss?: () => void
}) {
  const latest = useRef(props)
  latest.current = props
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const st = useRef<GLState | null>(null)
  const card = props.poster !== undefined
  const framing: Framing = card ? 'card' : 'body'
  const angle = useRef(card ? CARD_ANGLE : 0.35)
  /** the finale is on: the size of the finished body, which the camera keeps, and how much of it is drawn now */
  const growing = useRef<{ height: number; width: number; amount: number } | null>(null)
  /** the muscle under the finger, where it was touched and how lit it is */
  const pick = useRef<{ hit: Hit | null; light: number; at: number }>({ hit: null, light: 0, at: 0 })
  const [muscle, setMuscle] = useState<string | null>(null)
  /** a tap that came before the body was ready */
  const early = useRef<[number, number] | null>(null)
  /** something changed since the last frame */
  const dirty = useRef(true)
  /** when it may go on turning by itself */
  const idleUntil = useRef(0)
  const dragging = useRef(false)
  const [live, setLive] = useState(!card)
  const [failed, setFailed] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [shown, setShown] = useState(false)
  const workKey = [...props.work].map(([k, v]) => `${k}:${v}`).join() + looksKey(props.looks)
  const key = lookKey(props.look)

  // start WebGL once
  useEffect(() => {
    if (!live || !canvas.current) return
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
  }, [live])

  const tap = (x: number, y: number) => {
    const s = st.current
    const el = box.current
    const p = latest.current
    if (!el || !p.tip) return
    if (!s?.mesh) {
      early.current = [x, y]
      return
    }
    const { clientWidth: w, clientHeight: h } = el
    const { body, look } = s.mesh
    const got = pickMuscle(body, look.sex, s.shape, cameraOf(s, angle.current, w / Math.max(1, h), framing), x, y, w, h)
    if (!got || got.muscle === muscleNow.current) {
      if (!got && !muscleNow.current) p.onMiss?.()
      setMuscle(null)
      return
    }
    s.gl.bindBuffer(s.gl.ARRAY_BUFFER, s.lit)
    s.gl.bufferData(s.gl.ARRAY_BUFFER, muscleLevels(body, look.sex, got.muscle), s.gl.DYNAMIC_DRAW)
    pick.current = { hit: got.hit, light: Math.min(pick.current.light, 0.35), at: performance.now() }
    setMuscle(got.muscle)
  }
  const muscleNow = useRef(muscle)
  muscleNow.current = muscle
  dirty.current = true

  // a tap anywhere else puts the bubble away
  useEffect(() => {
    if (!muscle) return
    const away = (e: Event) => box.current?.contains(e.target as Node) || setMuscle(null)
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [muscle])

  // reshape when the workout, the body or its look changes (the newest wins if a hairstyle is still loading)
  useEffect(() => {
    if (!ready) return
    let alive = true
    const reshape = (mesh: Mesh) => {
      const s = st.current
      if (!alive || !s) return
      upload(s, mesh, props.work, props.amount ?? 1, props.looks)
      if (props.finale && !props.finale.over) {
        growing.current = { height: s.height, width: s.width, amount: 1 }
        props.finale.start()
      } else draw(s, angle.current, false, framing)
      dirty.current = true
      setShown(true)
      if (early.current) tap(...early.current)
      early.current = null
    }
    const have = st.current?.mesh
    if (have && lookKey(have.look) === key) reshape(have)
    else
      buildMesh(props.look)
        .then(reshape)
        .catch(() => alive && setFailed(tr("Couldn't load the 3D body.")))
    return () => {
      alive = false
    }
  }, [ready, workKey, key, props.amount])

  // drag it to turn it, tap a muscle
  useEffect(() => {
    const el = box.current!
    let down: { x: number; y: number; t: number; id: number } | null = null
    let lastX = 0
    const start = (e: PointerEvent) => {
      if (!e.isPrimary) return
      dragging.current = false
      // its picture gives way to the real one as soon as a finger lands on it
      setLive(true)
      down = { x: e.clientX, y: e.clientY, t: e.timeStamp, id: e.pointerId }
      lastX = e.clientX
      el.setPointerCapture(e.pointerId)
      idleUntil.current = Infinity
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId !== down?.id) return
      if (!dragging.current) {
        if (Math.abs(e.clientX - down.x) < SLOP) return
        dragging.current = true
        lastX = e.clientX
      }
      angle.current += (e.clientX - lastX) * 0.012
      lastX = e.clientX
      dirty.current = true
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== down?.id) return
      const still = !dragging.current && Math.hypot(e.clientX - down.x, e.clientY - down.y) < SLOP && e.timeStamp - down.t < TAP
      down = null
      dragging.current = false
      idleUntil.current = performance.now() + 2500
      if (e.type === 'pointerup' && still && !growing.current) {
        const r = el.getBoundingClientRect()
        tap(e.clientX - r.left, e.clientY - r.top)
      }
    }
    el.addEventListener('pointerdown', start)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
    return () => {
      el.removeEventListener('pointerdown', start)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', end)
      el.removeEventListener('pointercancel', end)
    }
  }, [])

  // turntable, and the bubble that follows its muscle
  useEffect(() => {
    if (!ready) return
    const el = box.current!
    const still = reducedMotion()
    let raf = 0
    let visible = true
    let last = performance.now()
    let size = 0
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(t - last, 64)
      last = t
      const s = st.current
      if (!s?.mesh || !visible) return
      const p = pick.current
      const on = muscleNow.current != null
      const idle = t > idleUntil.current && !on
      const g = growing.current
      if (g && latest.current.finale) {
        const at = bodyAt(latest.current.finale.t)
        if (at.amount !== g.amount) {
          uploadShape(s, regionScales(latest.current.work, at.amount))
          Object.assign(s, { height: g.height, width: g.width })
          g.amount = at.amount
        }
        s.glow = at.glow
        if (idle) angle.current = at.angle
        if (latest.current.finale.over) growing.current = null
        dirty.current = true
      } else if (!still && !card && idle) {
        angle.current += dt * 0.00045
        dirty.current = true
      }
      // the light comes on fast, breathes while the bubble is open and goes out
      if (on || p.light) {
        p.light += ((on ? 1 : 0) - p.light) * (1 - Math.exp(-dt / 55))
        if (!on && p.light < 0.02) p.light = 0
        s.light = p.light * (still ? 1 : 0.88 + 0.12 * Math.cos((t - p.at) / 420))
        dirty.current = true
      }
      const fits = el.clientWidth * 10_000 + el.clientHeight
      if (fits !== size) dirty.current = true
      size = fits
      if (!dirty.current) return
      dirty.current = false
      draw(s, angle.current, false, framing)
      if (!on || !p.hit || !bubble.current) return
      const cam = cameraOf(s, angle.current, el.clientWidth / Math.max(1, el.clientHeight), framing)
      follow(bubble.current, el, project(cam, hitPoint(s.shape, s.mesh.body.tris, p.hit)))
    }
    raf = requestAnimationFrame(frame)
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      dirty.current = true
    })
    io.observe(el)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
    }
  }, [ready])

  return (
    <div ref={box} class={`body3d ${card ? 'on-card' : ''}`}>
      {card && !shown && props.poster && <img src={props.poster} alt="" draggable={false} />}
      {live && <canvas ref={canvas} role="img" aria-label={props.label} />}
      {!shown && !failed && !card && <p class="body3d-msg muted small-text">{tr('Loading the 3D body…')}</p>}
      {failed && !card && <p class="body3d-msg muted small-text">{failed}</p>}
      {muscle && props.tip && (
        <div ref={bubble} class="muscle-tip" key={muscle}>
          <div role="status">{props.tip(muscle)}</div>
        </div>
      )}
    </div>
  )
}

/** Puts the bubble's pin at `at` (0–1 of the picture), with the bubble over it, or under it when there's no room above. */
function follow(tip: HTMLElement, el: HTMLElement, at: [number, number]) {
  const [w, h] = [el.clientWidth, el.clientHeight]
  const [x, y] = [clamp(at[0]) * w, clamp(at[1]) * h]
  const said = tip.firstElementChild as HTMLElement
  const r = el.getBoundingClientRect()
  const wide = said.offsetWidth
  // inside the screen, and the pin never past its corners
  const left = clamp(r.left + x - wide / 2, 12, innerWidth - 12 - wide) - r.left - x
  tip.classList.toggle('below', r.top + y - said.offsetHeight - 24 < 60)
  tip.style.transform = `translate(${x}px, ${y}px)`
  tip.style.setProperty('--tl', `${clamp(left, 22 - wide, -22)}px`)
}
