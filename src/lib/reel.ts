/*
 * The body doing a move (moves.ts), ready to be drawn: the poses in between are worked out once, as frames of the
 * whole mesh (body, hair and equipment) and its shadow, and the graphics chip blends each frame into the next.
 */

import { compile, FS, GLOW, lookAt, type Mesh, perspective } from './body-gl'
import { type Scale, vertexNormals } from './body3d'
import { gearOf, type GearSpec, type Piece } from './gear'
import { midway, place, type Placed, type Pose, type Rig, rigOf, rotate, type Side, skin, type V3 } from './pose'

/** An exercise as the body does it. */
export interface Move {
  /** the poses it goes through: there and back, or around when it's a `loop` */
  p: Pose[]
  loop?: 1
  /** what it uses */
  g?: GearSpec[]
  /** where it's seen from: degrees from the front toward the body's left, and above the floor's level */
  cam?: number
  up?: number
  /** only what's between these heights (metres) needs to fit in the picture */
  crop?: [number, number]
  /** a position to hold: it gets there and stays */
  hold?: 1
  /** the moment that explains it best in a still picture, as the number of the pose with decimals (default: the last) */
  still?: number
  /** seconds from one pose to the next: the same for all, or one by one */
  t?: number | number[]
  /** how high a foot or a hand is picked up on the way to another place (metres) */
  lift?: number
  /** the hands are closed, or open, or only one is closed; by default closed when there's something in them */
  fists?: 0 | 1 | Side
}

/** What a reaction (acts.ts) adds to its move. `when`: the number of the pose, with decimals. */
export interface Extra {
  /** how the body is built, instead of the usual, and what it turns into (how much, 0–1) */
  scales?: Record<string, Scale>
  into?: [Record<string, Scale>, (when: number) => number]
  /** what moves on the body itself (the mouth), once it's in its pose */
  face?(rig: Rig, at: Placed, pos: Float32Array, when: number): void
  props?(rig: Rig): Piece[]
  /** bends everything between these two vertices, except the pieces that are `stiff` */
  warp?(rig: Rig, at: Placed, pos: Float32Array, from: number, to: number, when: number): void
  /** the colours of the body's vertices */
  paint?(rig: Rig, color: Float32Array): void
  /** the middle of the shadow on the floor, when it isn't under the poses */
  centre?: [number, number]
  /** how much each vertex of the body glows, 0–1, when it's drawn with a glow */
  glow?: Float32Array
}

/** Frames worked out from one pose to the next (the graphics chip fills in the rest). */
export const STEPS = 9
/** The floor's shadow: cells across, and the cells' size in metres. */
const GRID = 72
const CELL = 0.04

interface Frame {
  pos: Float32Array
  nrm: Int8Array
  shade: Uint8Array
  /** turns the strands of the hair with the head (column-major 3×3) */
  head: Float32Array
  /** a sample of its points, to frame the picture */
  sample: Float32Array
}

export interface Reel {
  mesh: Mesh
  rig: Rig
  move: Move
  /** the poses, with the first one again at the end of a loop */
  keys: Placed[]
  /** the number of the last pose (the first is 0) */
  last: number
  /** …and of the last frame: STEPS from one pose to the next */
  end: number
  vertices: number
  tris: Uint16Array
  /** the triangles from this one on are only seen from their front */
  thin: number
  color: Float32Array
  wear: Float32Array
  hair: Float32Array
  glow?: Float32Array
  frame(i: number): Frame
  /** the graphics chip has this frame now, so it needn't be kept twice */
  drop(i: number): void
  /** the middle of the shadow on the floor */
  centre: [number, number]
}

export function reelOf(mesh: Mesh, move: Move, act?: Extra): Reel {
  const { body, look } = mesh
  const posed = (rig: Rig) => {
    const keys: Placed[] = []
    for (const p of move.p) keys.push(place(rig, p, keys[keys.length - 1] ?? null))
    if (move.loop) keys.push(keys[0])
    return keys
  }
  const rig = rigOf(body, look.sex, act?.scales)
  const keys = posed(rig)
  const other = act?.into && rigOf(body, look.sex, act.into[0])
  const others = other && posed(other)
  const pieces = [...gearOf(rig, keys, move.g ?? []), ...(act?.props?.(rig) ?? [])].sort((a, b) => Number(!!a.thin) - Number(!!b.thin))
  const nb = body.vertices
  const vertices = nb + pieces.reduce((n, p) => n + p.count, 0)
  const tris = new Uint16Array(body.tris.length + pieces.reduce((n, p) => n + p.tris.length, 0))
  tris.set(body.tris)
  const color = new Float32Array(vertices * 3)
  color.set(mesh.color)
  act?.paint?.(rig, color)
  const wear = new Float32Array(vertices * 4).fill(-1)
  wear.set(mesh.wear)
  const hair = new Float32Array(vertices * 4)
  hair.set(mesh.hair)
  let v = nb
  let t = body.tris.length
  let thin = tris.length
  const shown = new Uint8Array(vertices).fill(1)
  for (const p of pieces) {
    if (p.thin) thin = Math.min(thin, t)
    if (p.scene) shown.fill(0, v, v + p.count)
    for (const i of p.tris) tris[t++] = i + v
    for (let i = 0; i < p.count; i++) {
      color.set(p.paint.slice(i * 4, i * 4 + 3), (v + i) * 3)
      hair[(v + i) * 4] = p.paint[i * 4 + 3]
    }
    v += p.count
  }
  const fists = typeof move.fists === 'string' ? move.fists : move.fists !== undefined ? !!move.fists : holds(move)
  let glow: Float32Array | undefined
  if (act?.glow) (glow = new Float32Array(vertices)).set(act.glow)
  const last = keys.length - 1
  const end = last * STEPS
  const known: (Frame | undefined)[] = []
  const core = body.core ?? nb
  const hips = keys.map((k) => k.j[0])
  const feet = keys.map((k) => k.j[rig.part.get('head')!])
  const centre = act?.centre ?? ([0, 2].map((i) => {
    const all = [...hips, ...feet].map((p) => p[i])
    return (Math.min(...all) + Math.max(...all)) / 2
  }) as [number, number])
  const frame = (i: number): Frame => {
    const have = known[i]
    if (have) return have
    const k = Math.min(Math.floor(i / STEPS), Math.max(0, keys.length - 2))
    const now = (rig: Rig, keys: Placed[]) => (keys.length > 1 ? midway(rig, keys[k], keys[k + 1], (i - k * STEPS) / STEPS, move.lift) : keys[0])
    let at = now(rig, keys)
    const when = i / STEPS
    const pos = new Float32Array(vertices * 3)
    skin(rig, at, fists, pos)
    const much = act?.into?.[1](when)
    if (much) {
      const to = new Float32Array(nb * 3)
      const then = now(other!, others!)
      skin(other!, then, fists, to)
      for (let a = 0; a < to.length; a++) pos[a] += (to[a] - pos[a]) * much
      at = { ...at, j: at.j.map((p, k) => p.map((x, c) => x + (then.j[k][c] - x) * much) as V3) }
    }
    act?.face?.(rig, at, pos, when)
    let from = nb
    for (const p of pieces) {
      p.put(at, pos, from, when)
      from += p.count
    }
    if (act?.warp) {
      act.warp(rig, at, pos, 0, nb, when)
      from = nb
      for (const p of pieces) {
        if (!p.stiff) act.warp(rig, at, pos, from, from + p.count, when)
        from += p.count
      }
    }
    const n = vertexNormals(pos, tris)
    const nrm = new Int8Array(vertices * 4)
    for (let a = 0; a < vertices; a++) for (let c = 0; c < 3; c++) nrm[a * 4 + c] = Math.round(n[a * 3 + c] * 127)
    const q = at.q[rig.part.get('head')!]
    const head = new Float32Array([...rotate(q, [1, 0, 0]), ...rotate(q, [0, 1, 0]), ...rotate(q, [0, 0, 1])])
    const sample: number[] = []
    for (let a = 0; a < vertices; a += a < nb ? 9 : 3) if (shown[a]) sample.push(pos[a * 3], pos[a * 3 + 1], pos[a * 3 + 2])
    return (known[i] = { pos, nrm, head, shade: shadow(pos, core, nb, shown, centre), sample: new Float32Array(sample) })
  }
  const drop = (i: number) => (known[i] = undefined)
  return { mesh, rig, move, keys, last, end, vertices, tris, thin, color, wear, hair, glow, frame, drop, centre }
}

/** One of several bodies in the same picture, and where it stands (metres). */
export interface Stand {
  reel: Reel
  at: V3
}
type Scene = Reel | Stand[]
const standsOf = (scene: Scene): Stand[] => (Array.isArray(scene) ? scene : [{ reel: scene, at: [0, 0, 0] }])

/** The hands are around something: a bar, a weight, a handle. */
const holds = (m: Move) =>
  (m.g ?? []).some(([kind, ...of]) => /^(barbell|dumbbell|kettlebell|plate|pullbar|handle|landmine|sled|rope|skierg|bike|rotary)$/.test(kind) || (/^(band|cable|straps)$/.test(kind) && !of.some((o) => /ankle|knee|calf|foot/.test(String(o)))))

/** How much of the light each cell of the floor misses: most right under what touches it. */
function shadow(pos: Float32Array, core: number, gear: number, shown: Uint8Array, centre: [number, number]): Uint8Array {
  const near = new Float32Array(GRID * GRID)
  const far = new Float32Array(GRID * GRID)
  const half = (GRID * CELL) / 2
  const cast = (v: number, much: number) => {
    const x = (pos[v * 3] - centre[0] + half) / CELL
    const z = (pos[v * 3 + 2] - centre[1] + half) / CELL
    const i = Math.floor(x)
    const j = Math.floor(z)
    if (i < 1 || j < 1 || i > GRID - 2 || j > GRID - 2) return
    const y = Math.max(0, pos[v * 3 + 1])
    near[j * GRID + i] += much * Math.exp(-y * 16)
    far[j * GRID + i] += much * Math.exp(-y * 1.6)
  }
  for (let v = 0; v < core; v += 2) cast(v, 1)
  for (let v = gear; v < shown.length; v++) if (shown[v]) cast(v, 2)
  const soft = (g: Float32Array, r: number) => {
    const t = new Float32Array(GRID * GRID)
    for (let pass = 0; pass < 2; pass++) {
      for (const [src, dst, step, line] of [
        [g, t, 1, GRID],
        [t, g, GRID, 1],
      ] as const)
        for (let a = 0; a < GRID; a++) {
          let sum = 0
          for (let b = -r; b < GRID; b++) {
            if (b + r < GRID) sum += src[a * line + (b + r) * step]
            if (b - r - 1 >= 0) sum -= src[a * line + (b - r - 1) * step]
            if (b >= 0) dst[a * line + b * step] = sum / (2 * r + 1)
          }
        }
    }
  }
  soft(near, 1)
  soft(far, 4)
  const out = new Uint8Array(GRID * GRID)
  for (let i = 0; i < out.length; i++) out[i] = 255 * (1 - Math.exp(-near[i] * 0.2 - far[i] * 0.075))
  return out
}

// ------------------------------------------------------------------ drawing
const VS = `
attribute vec3 aPos;
attribute vec3 aNext;
attribute vec3 aNormal;
attribute vec3 aNextNormal;
attribute vec3 aColor;
attribute vec4 aWear;
attribute vec4 aHair;
attribute float aGlow;
uniform float uMix;
uniform mat3 uHead;
uniform mat4 uProj;
uniform mat4 uView;
varying vec3 vN;
varying vec3 vColor;
varying vec3 vWorld;
varying vec4 vWear;
varying vec2 vGlow;
varying vec4 vHair;
void main() {
  vec3 p = mix(aPos, aNext, uMix);
  vN = mix(aNormal, aNextNormal, uMix);
  vColor = aColor;
  vWorld = p;
  vWear = aWear;
  vGlow = vec2(aGlow, 0.0);
  vHair = aHair.w > 0.5 ? vec4(uHead * aHair.xyz, aHair.w) : aHair;
  gl_Position = uProj * uView * vec4(p, 1.0);
}`

const FLOOR_VS = `
attribute vec2 aCorner;
uniform mat4 uProj;
uniform mat4 uView;
uniform vec3 uFloor;
varying vec2 vAt;
void main() {
  vAt = aCorner;
  gl_Position = uProj * uView * vec4(uFloor.x + (aCorner.x - 0.5) * uFloor.z, 0.0, uFloor.y + (aCorner.y - 0.5) * uFloor.z, 1.0);
}`
const FLOOR_FS = `
precision mediump float;
varying vec2 vAt;
uniform sampler2D uShade;
uniform sampler2D uNextShade;
uniform float uMix;
uniform vec4 uTint;
void main() {
  float a = mix(texture2D(uShade, vAt).a, texture2D(uNextShade, vAt).a, uMix) * uTint.a;
  gl_FragColor = vec4(uTint.rgb * a, a);
}`

export const FOV = (26 * Math.PI) / 180
/** degrees above the floor's level it's seen from */
const UP = 9

export interface View {
  /** radians from the front toward the body's left, and up */
  angle: number
  up: number
  /** the camera's distance and what it looks at */
  dist: number
  target: V3
}

/** The two frames around a pose, whose number can have decimals. */
const around = (reel: Reel, pose: number): [number, number] => {
  const t = Math.min(Math.max(0, pose * STEPS), reel.end)
  return [Math.floor(t + 1e-6), Math.ceil(t - 1e-6)]
}

/**
 * Where to look at these poses from (their numbers can have decimals): `view(angle)` is as near as it gets with all of
 * them in the picture from that side. `aspect`: the picture's width over its height; `air`: 1 = it touches the edges.
 */
export function frameUp(scene: Scene, poses: number[], aspect: number, air = 1.06): (angle: number) => View {
  const stands = standsOf(scene)
  const up = ((stands[0].reel.move.up ?? UP) * Math.PI) / 180
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const all = stands.flatMap(({ reel, at }) =>
    [...new Set(poses.flatMap((p) => around(reel, p)))].map((i) => {
      const { sample } = reel.frame(i)
      const { crop } = reel.move
      if (!crop) return at.some((v) => v) ? sample.map((v, k) => v + at[k % 3]) : sample
      const [low, high] = crop.map((y) => y * reel.rig.scale)
      return sample.filter((_, k) => {
        const y = sample[k - (k % 3) + 1]
        return y >= low && y <= high
      })
    }),
  )
  for (const s of all)
    for (let i = 0; i < s.length; i += 3)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], s[i + k])
        max[k] = Math.max(max[k], s[i + k])
      }
  const target = min.map((v, k) => (v + max[k]) / 2) as V3
  const tan = Math.tan(FOV / 2)
  return (angle) => {
    const [z, x, y] = axes(angle, up)
    let dist = 0
    for (const s of all)
      for (let i = 0; i < s.length; i += 3) {
        const a = s[i] - target[0]
        const b = s[i + 1] - target[1]
        const c = s[i + 2] - target[2]
        const px = Math.abs(a * x[0] + b * x[1] + c * x[2])
        const py = Math.abs(a * y[0] + b * y[1] + c * y[2])
        dist = Math.max(dist, a * z[0] + b * z[1] + c * z[2] + (air / tan) * Math.max(px / aspect, py))
      }
    return { angle, up, dist, target }
  }
}
/** The camera's own axes: back, right and up. */
function axes(angle: number, up: number): [V3, V3, V3] {
  const z: V3 = [Math.sin(angle) * Math.cos(up), Math.sin(up), Math.cos(angle) * Math.cos(up)]
  const x: V3 = [Math.cos(angle), 0, -Math.sin(angle)]
  const y: V3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]]
  return [z, x, y]
}

/** The colour of the shadow on the floor: on a light or a dark background it's a shadow. */
const SHADOW = [0.07, 0.035, 0.18, 0.5] as const

export interface Stage {
  gl: WebGLRenderingContext
  /** the body, or several of them, at this pose, whose number can have decimals. `glow`: how much what's worked lights up */
  draw(scene: Scene, pose: number, view: View, glow?: number): void
  dispose(): void
}

/** Sets up drawing moves on a canvas. null: this phone can't draw 3D right now. */
export function stageOn(canvas: HTMLCanvasElement, keep = false): Stage | null {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: keep })
  if (!gl) return null
  const aa = !!gl.getExtension('OES_standard_derivatives')
  const link = (vs: string, fs: string) => {
    const p = gl.createProgram()!
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs))
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link')
    return p
  }
  const body = link(VS, aa ? `#extension GL_OES_standard_derivatives : enable\n#define AA 1\n${FS}` : FS)
  const floor = link(FLOOR_VS, FLOOR_FS)
  const buffer = (target: number, data: ArrayBufferView) => {
    const b = gl.createBuffer()!
    gl.bindBuffer(target, b)
    gl.bufferData(target, data as BufferSource, gl.STATIC_DRAW)
    return b
  }
  const corners = buffer(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]))
  /** What the graphics chip has of each body on the screen. */
  interface Loaded {
    fixed: { idx: WebGLBuffer; color: WebGLBuffer; wear: WebGLBuffer; hair: WebGLBuffer; glow?: WebGLBuffer }
    frames: { pos: WebGLBuffer; nrm: WebGLBuffer; shade: WebGLTexture; head: Float32Array }[]
  }
  const loaded = new Map<Reel, Loaded>()
  const load = (reel: Reel): Loaded => {
    const l: Loaded = {
      fixed: {
        idx: buffer(gl.ELEMENT_ARRAY_BUFFER, reel.tris),
        color: buffer(gl.ARRAY_BUFFER, reel.color),
        wear: buffer(gl.ARRAY_BUFFER, reel.wear),
        hair: buffer(gl.ARRAY_BUFFER, reel.hair),
        ...(reel.glow && { glow: buffer(gl.ARRAY_BUFFER, reel.glow) }),
      },
      frames: [],
    }
    loaded.set(reel, l)
    return l
  }
  const unload = (reel: Reel, { fixed, frames }: Loaded) => {
    for (const f of frames) {
      if (!f) continue
      gl.deleteBuffer(f.pos)
      gl.deleteBuffer(f.nrm)
      gl.deleteTexture(f.shade)
    }
    for (const b of Object.values(fixed)) gl.deleteBuffer(b)
    loaded.delete(reel)
  }
  const upload = (reel: Reel, { frames }: Loaded, i: number) => {
    if (frames[i]) return frames[i]
    const f = reel.frame(i)
    const shade = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, shade)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.ALPHA, GRID, GRID, 0, gl.ALPHA, gl.UNSIGNED_BYTE, f.shade)
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, k, v)
    reel.drop(i)
    return (frames[i] = { pos: buffer(gl.ARRAY_BUFFER, f.pos), nrm: buffer(gl.ARRAY_BUFFER, f.nrm), shade, head: f.head })
  }
  const wire = (prog: WebGLProgram, name: string, buf: WebGLBuffer, n: number, type: number, normalized: boolean, stride: number) => {
    const loc = gl.getAttribLocation(prog, name)
    if (loc < 0) return
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, n, type, normalized, stride, 0)
  }
  return {
    gl,
    draw(scene, pose, view, glow = 0) {
      const stands = standsOf(scene)
      for (const [reel, l] of loaded) if (!stands.some((s) => s.reel === reel)) unload(reel, l)
      const w = gl.drawingBufferWidth
      const h = gl.drawingBufferHeight
      const [z] = axes(view.angle, view.up)
      const proj = perspective(FOV, w / Math.max(1, h), view.dist * 0.2, view.dist * 3)
      const all = stands.map(({ reel, at }) => {
        const [i, j] = around(reel, pose)
        const l = loaded.get(reel) ?? load(reel)
        // each body is drawn where it is, and it's the camera that moves over
        const target = view.target.map((v, k) => v - at[k]) as V3
        const eye = target.map((v, k) => v + z[k] * view.dist) as V3
        return { reel, l, high: at[1], u: i === j ? 0 : Math.min(1, Math.max(0, pose * STEPS - i)), a: upload(reel, l, i), b: upload(reel, l, j), eye, cam: lookAt(eye, target, [0, 1, 0]) }
      })
      gl.viewport(0, 0, w, h)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      // the floor first: only its shadow shows
      gl.useProgram(floor)
      gl.disable(gl.DEPTH_TEST)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      const f = (name: string) => gl.getUniformLocation(floor, name)
      gl.uniformMatrix4fv(f('uProj'), false, proj)
      gl.uniform4f(f('uTint'), ...SHADOW)
      gl.uniform1i(f('uShade'), 0)
      gl.uniform1i(f('uNextShade'), 1)
      for (let k = 0; k < 8; k++) gl.disableVertexAttribArray(k)
      wire(floor, 'aCorner', corners, 2, gl.FLOAT, false, 0)
      for (const { reel, high, u, a, b, cam } of all) {
        if (high) continue
        gl.uniformMatrix4fv(f('uView'), false, cam)
        gl.uniform3f(f('uFloor'), reel.centre[0], reel.centre[1], GRID * CELL)
        gl.uniform1f(f('uMix'), u)
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, b.shade)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, a.shade)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      gl.useProgram(body)
      const g = (name: string) => gl.getUniformLocation(body, name)
      gl.uniformMatrix4fv(g('uProj'), false, proj)
      for (const name of ['uRed', 'uLit']) gl.uniform1f(g(name), 0)
      gl.uniform1f(g('uGlow'), glow)
      gl.uniform3fv(g('uGlowColor'), GLOW)
      for (let k = 0; k < 8; k++) gl.disableVertexAttribArray(k)
      for (const { reel, l, u, a, b, eye, cam } of all) {
        // then the wall, which is always behind, and the body with what it holds
        const hexes = reel.mesh.look.outfitColor
        gl.uniformMatrix4fv(g('uView'), false, cam)
        gl.uniform3fv(g('uEye'), eye)
        gl.uniform3fv(g('uClothColor'), [1, 3, 5].map((k) => parseInt(hexes.slice(k, k + 2), 16) / 255))
        gl.uniform1f(g('uJoin'), reel.mesh.join)
        gl.uniform1f(g('uMix'), u)
        gl.uniformMatrix3fv(g('uHead'), false, a.head.map((v, k) => v + (b.head[k] - v) * u))
        wire(body, 'aPos', a.pos, 3, gl.FLOAT, false, 0)
        wire(body, 'aNext', b.pos, 3, gl.FLOAT, false, 0)
        wire(body, 'aNormal', a.nrm, 3, gl.BYTE, true, 4)
        wire(body, 'aNextNormal', b.nrm, 3, gl.BYTE, true, 4)
        wire(body, 'aColor', l.fixed.color, 3, gl.FLOAT, false, 0)
        wire(body, 'aWear', l.fixed.wear, 4, gl.FLOAT, false, 0)
        wire(body, 'aHair', l.fixed.hair, 4, gl.FLOAT, false, 0)
        if (l.fixed.glow) wire(body, 'aGlow', l.fixed.glow, 1, gl.FLOAT, false, 0)
        else {
          const none = gl.getAttribLocation(body, 'aGlow')
          gl.disableVertexAttribArray(none)
          gl.vertexAttrib1f(none, 0)
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, l.fixed.idx)
        if (reel.thin < reel.tris.length) {
          gl.enable(gl.BLEND)
          gl.disable(gl.DEPTH_TEST)
          gl.enable(gl.CULL_FACE)
          gl.drawElements(gl.TRIANGLES, reel.tris.length - reel.thin, gl.UNSIGNED_SHORT, reel.thin * 2)
          gl.disable(gl.CULL_FACE)
        }
        gl.disable(gl.BLEND)
        gl.enable(gl.DEPTH_TEST)
        gl.drawElements(gl.TRIANGLES, reel.thin, gl.UNSIGNED_SHORT, 0)
      }
    },
    dispose() {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
