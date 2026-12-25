import { type BodyData, idleParts, kindOf, MASK_MUSCLES, muscleMasks, type Sex } from './body3d'
import type { HairData } from './hair'

/*
 * The muscles left alone on who is fat (isFat in health.ts): their part of the body goes towards MakeHuman's fat body
 * (fat.bin, made by tools/build_fat.py), instead of getting thin. Each on its own: who never trains the abs has a belly
 * and nothing else.
 */

/** Further than MakeHuman's: too fat, on purpose. */
const FAT = 1.25

/**
 * How far each vertex goes (m) for how idle the muscles are (0–1); null when none is. What isn't on a muscle is as fat as
 * its part of the body: the hands go with the forearms, the feet with the calves and the face with all of it.
 */
export function fatShift(body: BodyData, sex: Sex, idle: Map<string, number>): Float32Array | null {
  const far = body.fat?.[sex]
  if (!far || ![...idle.values()].some(Boolean)) return null
  const parts = idleParts(idle)
  const all = Object.values(parts)
  Object.assign(parts, { hand: parts.forearm, foot: parts.calf, head: all.reduce((a, b) => a + b) / all.length })
  const byRegion = body.regions.map((r) => parts[kindOf(r.name)])
  const masks = muscleMasks(body, sex)
  const M = MASK_MUSCLES.length
  const own = MASK_MUSCLES.map((m) => idle.get(m))
  const core = body.core ?? body.vertices
  const fat = new Float32Array(core)
  for (let v = 0; v < core; v++) {
    let part = 0
    for (let k = v * 4; k < v * 4 + 4; k++) part += (body.regionW[k] / 255) * byRegion[body.regionIdx[k]]
    fat[v] = part
    for (let i = 0; i < M; i++) if (own[i] != null) fat[v] += masks[v * M + i] * (own[i]! - part)
  }
  soften(fat, body.tris, 16)
  const out = new Float32Array(body.vertices * 3)
  for (let v = 0; v < core; v++) for (let k = v * 3; k < v * 3 + 3; k++) out[k] = FAT * fat[v] * far[k]
  if (body.hair) hairShift(body, sex, body.hair, out)
  return out
}

/** Each value turns into the mean of its neighbours' on the skin, `times` over: a belly doesn't end all at once. */
function soften(val: Float32Array, tris: Uint16Array, times: number) {
  // the hair's triangles come last, and don't count
  let end = 0
  while (end < tris.length && tris[end] < val.length) end += 3
  const n = new Float32Array(val.length)
  for (let i = 0; i < end; i++) n[tris[i]] += 2
  const sum = new Float32Array(val.length)
  for (let t = 0; t < times; t++) {
    sum.fill(0)
    for (let i = 0; i < end; i += 3) {
      const a = tris[i]
      const b = tris[i + 1]
      const c = tris[i + 2]
      sum[a] += val[b] + val[c]
      sum[b] += val[c] + val[a]
      sum[c] += val[a] + val[b]
    }
    for (let v = 0; v < val.length; v++) if (n[v]) val[v] = sum[v] / n[v]
  }
}

/** How many points of the skin each vertex of the hair goes with. */
const NEAR = 8
/** For each hairstyle worn on a fat body, those points and how much each counts. */
const lies = new WeakMap<HairData, { on: Uint16Array; w: Float32Array }>()

/** The hair goes with the skin next to it, or a fat neck and back would swallow it. */
function hairShift(body: BodyData, sex: Sex, hair: HairData, shift: Float32Array) {
  let next = lies.get(hair)
  if (!next) lies.set(hair, (next = nextTo(body, sex, hair)))
  const { on, w } = next
  for (let i = 0; i < on.length; i++) {
    const h = body.core! + Math.floor(i / NEAR)
    if (w[i]) for (let k = 0; k < 3; k++) shift[h * 3 + k] += w[i] * shift[on[i] * 3 + k]
  }
}

function nextTo(body: BodyData, sex: Sex, hair: HairData) {
  const pos = body.pos[sex]
  const far = body.fat![sex]
  const core = body.core!
  const apart = (a: number, b: number) => (pos[a * 3] - pos[b * 3]) ** 2 + (pos[a * 3 + 1] - pos[b * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[b * 3 + 2]) ** 2
  // from where the hair ends up to the highest skin that moves (the scalp never does)
  let low = Infinity
  let top = -Infinity
  for (let h = core; h < body.vertices; h++) low = Math.min(low, pos[h * 3 + 1])
  for (let v = 0; v < core; v++) if (Math.hypot(far[v * 3], far[v * 3 + 1], far[v * 3 + 2]) > 0.002) top = Math.max(top, pos[v * 3 + 1])
  // a point of the skin every 2.5 cm: each one's own would make the hair as creased as the fat
  const skin: number[] = []
  for (let v = 0; v < core; v++) {
    const y = pos[v * 3 + 1]
    if (body.material[v] === 0 && y > low - 0.03 && y < top + 0.03 && skin.every((s) => apart(s, v) > 0.025 ** 2)) skin.push(v)
  }
  const on = new Uint16Array(hair.vertices * NEAR)
  const w = new Float32Array(hair.vertices * NEAR)
  const d = new Float32Array(NEAR)
  for (let h = 0; h < hair.vertices; h++) {
    if (pos[(core + h) * 3 + 1] > top) continue
    const at = h * NEAR
    d.fill(Infinity)
    for (const v of skin) {
      const q = apart(v, core + h)
      let k = NEAR - 1
      if (q >= d[k]) continue
      for (; k > 0 && d[k - 1] > q; k--) {
        d[k] = d[k - 1]
        on[at + k] = on[at + k - 1]
      }
      d[k] = q
      on[at + k] = v
    }
    let all = 0
    for (let k = 0; k < NEAR; k++) all += w[at + k] = (d[k] + 2e-4) ** -2
    for (let k = 0; k < NEAR; k++) w[at + k] /= all
  }
  return { on, w }
}
