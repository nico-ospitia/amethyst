/*
 * Drawing the 3D body with WebGL, without a library: the mesh of a look (body, hairstyle and outfit), soft studio
 * lighting, and the outfit painted on the skin (outfit.ts). The hair gets a strand-like sheen (Kajiya–Kay).
 */

import type { Look } from './avatar'
import { fatShift } from './body-fat'
import { type BodyData, bounds, deform, loadBody, type MuscleLooks, pumpLevels, regionScales, type Scale, stateScales, type Vec3, vertexLevels, vertexNormals, withHair } from './body3d'
import type { Camera } from './body-pick'
import { HAIR, loadHair, STUBBLE, TIE } from './hair'
import { outfitField } from './outfit'
import type { Stance } from './stance'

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
#ifdef ALIVE
// how far it goes with a breath and with its weight on one leg (stance.ts)
attribute vec3 breath;
attribute vec3 sway;
attribute vec3 turn;
attribute vec3 breathNormal;
attribute vec3 swayNormal;
uniform vec2 uLife;
#endif
void main() {
  vec3 p = aPos;
  vN = aNormal;
#ifdef ALIVE
  p += uLife.x * breath + uLife.y * (sway + uLife.y * turn);
  vN += uLife.x * breathNormal + uLife.y * swayNormal;
#endif
  vColor = aColor;
  vWorld = p;
  vWear = aWear;
  vGlow = vec2(aGlow, aLit);
  vHair = aHair;
  gl_Position = uProj * uView * vec4(p, 1.0);
}`

export const FS = `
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
uniform float uTurn;
float strand(vec3 t, vec3 h, float e) {
  float d = dot(t, h);
  return pow(max(0.0, 1.0 - d * d), e * 0.5);
}
void main() {
  // a wall (gear.ts): one flat colour that lets the background through, -x is how much it covers
  if (vHair.w < 0.5 && vHair.x < 0.0) {
    gl_FragColor = vec4(vColor * -vHair.x, -vHair.x);
    return;
  }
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
  // the lights go around it with the camera: its back is as bright as its front
  float turned = sin(uTurn);
  float ahead = cos(uTurn);
  mat3 spin = mat3(ahead, 0.0, -turned, 0.0, 1.0, 0.0, turned, 0.0, ahead);
  vec3 key = spin * normalize(vec3(0.55, 0.75, 0.7));
  vec3 fill = spin * normalize(vec3(-0.8, 0.25, 0.35));
  vec3 back = spin * normalize(vec3(0.0, 0.4, -1.0));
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
    // skin, and the metal of the equipment (gear.ts), which says in x how much it shines
    float shine = max(dot(n, h), 0.0);
    c += vec3(0.1 * (1.0 - cloth * 0.6)) * pow(shine, 28.0) + vec3(0.9 * vHair.x) * pow(shine, 48.0);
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

const EYES: Record<number, [number, number, number]> = {
  3: hex('#efebe4'), // eye
  4: hex('#3b2a22'), // iris
}
/** linear RGB of the glow on worked muscles in the share video: warm gold */
export const GLOW: [number, number, number] = [1.0, 0.5, 0.08]
/** muscles still recovering */
const RED = hex('#dc2630')

export function hex(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

// ------------------------------------------------------------------ tiny matrix helpers (column-major)
export function perspective(fovy: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovy / 2)
  const nf = 1 / (near - far)
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0])
}

export function lookAt(eye: number[], target: number[], up: number[]): Float32Array {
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
export interface Mesh {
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
export async function buildMesh(look: Look): Promise<Mesh> {
  const base = await loadBody()
  const hair = await loadHair(look.hair, look.sex).catch(() => null)
  const body = withHair(base, look.sex, hair)
  const n = body.vertices
  const nb = base.vertices
  const hairColor = hex(look.hairColor)
  const skinColor = hex(look.skinColor)
  const shaved = skinColor.map((c, i) => c * 0.55 + hairColor[i] * 0.45)
  const color = new Float32Array(n * 3)
  for (let v = 0; v < n; v++) color.set(body.material[v] === STUBBLE ? shaved : body.material[v] >= HAIR ? hairColor : (EYES[body.material[v]] ?? skinColor), v * 3)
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
const MOVES = ['breath', 'sway', 'turn', 'breathNormal', 'swayNormal'] as const

export interface GLState {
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
  /** only when it moves by itself: how far each point goes (stance.ts), and how much of it now */
  life: { at: [breath: number, sway: number]; go: Record<(typeof MOVES)[number], WebGLBuffer> } | null
  height: number
  width: number
  /** box around the head (without its hair), and the top of the hair */
  head: { min: number[]; max: number[]; top: number }
}

export function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
  return s
}

/** `alive`: it will breathe (stance.ts). */
export function setup(canvas: HTMLCanvasElement, keep = false, alive = false): GLState | null {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: keep })
  if (!gl) return null
  // pixel-wide outfit edges where the GPU can tell how fast the field changes
  const aa = !!gl.getExtension('OES_standard_derivatives')
  const prog = gl.createProgram()!
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, alive ? `#define ALIVE 1\n${VS}` : VS))
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, aa ? `#extension GL_OES_standard_derivatives : enable\n#define AA 1\n${FS}` : FS))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
  const buffer = () => gl.createBuffer()!
  return {
    gl,
    prog,
    pos: buffer(),
    nrm: buffer(),
    col: buffer(),
    wear: buffer(),
    hair: buffer(),
    levels: buffer(),
    lit: buffer(),
    idx: buffer(),
    count: 0,
    mesh: null,
    shape: new Float32Array(0),
    normals: new Float32Array(0),
    glow: 0,
    red: 0,
    light: 0,
    life: alive ? { at: [0, 0], go: { breath: buffer(), sway: buffer(), turn: buffer(), breathNormal: buffer(), swayNormal: buffer() } } : null,
    height: 1.7,
    width: 0.6,
    head: { min: [-0.1, 1.5, -0.1], max: [0.1, 1.75, 0.1], top: 1.75 },
  }
}

/** The look's mesh, its colours and outfit (once), and per vertex how worked (or how pumped) its muscles are. */
export function uploadStatic(st: GLState, mesh: Mesh, levels: Float32Array) {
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

/** The body's shape for these scales, and how far each vertex goes from there (body-fat.ts), in the same memory as the last one. */
export const uploadShape = (st: GLState, scales: Record<string, Scale>, shift?: Float32Array | null) =>
  uploadPositions(st, (out) => deform(st.mesh!.body, st.mesh!.look.sex, scales, out, shift))

/** A shape that `put` writes, vertex by vertex, in the memory of the last one. */
export function uploadPositions(st: GLState, put: (out: Float32Array<ArrayBuffer>) => void) {
  const { gl } = st
  const mesh = st.mesh!
  const n = mesh.body.vertices * 3
  if (st.shape.length !== n) {
    st.shape = new Float32Array(n)
    st.normals = new Float32Array(n)
  }
  const pos = st.shape
  put(pos)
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
export function upload(st: GLState, mesh: Mesh, work: Map<string, number>, amount = 1, looks?: MuscleLooks) {
  st.red = looks ? 1 : 0
  uploadStatic(st, mesh, looks ? pumpLevels(mesh.body, mesh.look.sex, looks.pump) : vertexLevels(mesh.body, work))
  uploadShape(st, looks ? stateScales(looks) : regionScales(work, amount), looks?.fat ? fatShift(mesh.body, mesh.look.sex, looks.idle) : null)
}

/** How each muscle is doing now, on the body standing like somebody alive; and when it moves, how far each point goes. */
export function uploadStance(st: GLState, mesh: Mesh, looks: MuscleLooks, { pos, go }: Stance) {
  const { gl, life } = st
  st.red = 1
  uploadStatic(st, mesh, pumpLevels(mesh.body, mesh.look.sex, looks.pump))
  uploadPositions(st, (out) => out.set(pos))
  if (life)
    for (const name of MOVES) {
      gl.bindBuffer(gl.ARRAY_BUFFER, life.go[name])
      gl.bufferData(gl.ARRAY_BUFFER, go[name], gl.STATIC_DRAW)
    }
}

/** Seconds a breath takes, and going to the other leg and back. */
const BREATH = 2.4
const SWAY = 4.8
/** Puts it as it is after breathing for so many seconds: at 0, still, as in its picture. */
export const breathe = (life: NonNullable<GLState['life']>, seconds: number) =>
  (life.at = [Math.sin((seconds * 2 * Math.PI) / BREATH), Math.sin((seconds * 2 * Math.PI) / SWAY)])

/** The whole body with some air around it, closer (small, on a card) or only its head. */
export type Framing = 'body' | 'card' | 'head'
const FOV = (28 * Math.PI) / 180
/** The angle the lights were set for: the one of its pictures. */
const LIT_AT = 0.5

export function cameraOf(st: GLState, angle: number, aspect: number, framing: Framing): Camera & { dist: number } {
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

export function draw(st: GLState, angle: number, fixed = false, framing: Framing = 'body') {
  const { gl, prog } = st
  const canvas = gl.canvas as HTMLCanvasElement
  let w = canvas.width
  let h = canvas.height
  if (!fixed) {
    // the small one takes the place of a picture as sharp as the screen
    const dpr = Math.min(window.devicePixelRatio || 1, framing === 'card' ? 3 : 2)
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
  gl.uniform1f(gl.getUniformLocation(prog, 'uTurn'), angle - LIT_AT)
  if (st.life) gl.uniform2fv(gl.getUniformLocation(prog, 'uLife'), st.life.at)
  for (const [name, buf, size] of [
    ...(st.life ? MOVES.map((name) => [name, st.life!.go[name], 3] as const) : []),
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

export const free = (gl: WebGLRenderingContext) => gl.getExtension('WEBGL_lose_context')?.loseContext()

/**
 * Calls `again` when the phone takes a canvas's context away (there are too many, or the app spent a while in the
 * background), once the app is on the screen. Returns how to stop watching it.
 */
export function onLost(canvas: HTMLCanvasElement, again: () => void): () => void {
  const lost = () => {
    if (document.hidden) document.addEventListener('visibilitychange', lost, { once: true })
    else again()
  }
  canvas.addEventListener('webglcontextlost', lost)
  return () => {
    canvas.removeEventListener('webglcontextlost', lost)
    document.removeEventListener('visibilitychange', lost)
  }
}
