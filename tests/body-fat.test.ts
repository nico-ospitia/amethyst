import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fatShift } from '../src/lib/body-fat'
import { MINOR } from '../src/lib/body-state'
import { type BodyData, deform, kindOf, MASK_MUSCLES, parseBody, parseFat, type Sex, stateScales, vertexNormals, withHair } from '../src/lib/body3d'
import { type HairEntry, parseHair } from '../src/lib/hair'

const file = (path: string) => {
  const b = readFileSync(new URL(`../public/data/${path}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
const json = (path: string) => JSON.parse(readFileSync(new URL(`../public/data/${path}`, import.meta.url), 'utf8'))
const meta = json('body.json')
const body: BodyData = { ...parseBody(meta, file('body.bin')), fat: parseFat(file('fat.bin'), meta.vertices) }
const styles = json('hair.json').styles as Record<string, Record<Sex, HairEntry>>

/** These muscles left alone for a month (all of them, without any), the rest trained. */
const skipped = (...muscles: string[]) => new Map(MASK_MUSCLES.filter((m) => !MINOR.has(m)).map((m) => [m, !muscles.length || muscles.includes(m) ? 1 : 0]))
const rested = new Map([...skipped()].map(([m]) => [m, 0]))
const shape = (b: BodyData, sex: Sex, idle: Map<string, number>, fat = true) =>
  deform(b, sex, stateScales({ pump: new Map(), idle, fat }), undefined, fat ? fatShift(b, sex, idle) : null)

/** How wide (axis 0) or deep (2) a part of the body is. */
const size = (pos: Float32Array, kind: string, axis: number) => {
  let lo = Infinity
  let hi = -Infinity
  for (let v = 0; v < body.vertices; v++) {
    const r = body.regions[body.regionIdx[v * 4]].name
    if (body.regionW[v * 4] < 200 || kindOf(r) !== kind || r.endsWith('.R')) continue
    lo = Math.min(lo, pos[v * 3 + axis])
    hi = Math.max(hi, pos[v * 3 + axis])
  }
  return hi - lo
}

/** The share of the hair that is under the skin (1 cm or more). */
function under(hairy: BodyData, pos: Float32Array) {
  const n = vertexNormals(pos.slice(0, body.vertices * 3), body.tris)
  let deep = 0
  let seen = 0
  for (let h = body.vertices; h < hairy.vertices; h += 5, seen++) {
    let best = Infinity
    let at = 0
    for (let v = 0; v < body.vertices; v++) {
      const d = (pos[v * 3] - pos[h * 3]) ** 2 + (pos[v * 3 + 1] - pos[h * 3 + 1]) ** 2 + (pos[v * 3 + 2] - pos[h * 3 + 2]) ** 2
      if (d < best) [best, at] = [d, v]
    }
    let out = 0
    for (let k = 0; k < 3; k++) out += (pos[h * 3 + k] - pos[at * 3 + k]) * n[at * 3 + k]
    if (out < -0.01) deep++
  }
  return deep / seen
}

describe.each(['m', 'f'] as const)('on who is fat (%s), the muscles left alone', (sex) => {
  const now = shape(body, sex, rested)

  it('get fat instead of thin', () => {
    const fat = shape(body, sex, skipped())
    const thin = shape(body, sex, skipped(), false)
    for (const kind of ['chest', 'abs', 'pelvis', 'upperarm', 'thigh', 'calf']) {
      expect(size(fat, kind, 2), kind).toBeGreaterThan(size(now, kind, 2) * 1.05)
      expect(size(thin, kind, 2), kind).toBeLessThan(size(now, kind, 2) * 0.8)
    }
    // the belly most of all
    expect(size(fat, 'abs', 2)).toBeGreaterThan(size(now, 'abs', 2) * 1.8)
  })

  it('and only them: who never trains the abs has a belly and nothing else', () => {
    const belly = shape(body, sex, skipped('abdominals', 'obliques'))
    expect(size(belly, 'abs', 2)).toBeGreaterThan(size(now, 'abs', 2) * 1.2)
    for (const kind of ['upperarm', 'forearm', 'calf', 'foot', 'head']) for (const axis of [0, 2]) expect(size(belly, kind, axis), kind).toBeCloseTo(size(now, kind, axis), 3)
    expect(fatShift(body, sex, rested)).toBeNull()
  })

  it('take the hair on the neck and the back with them', () => {
    for (const style of ['long', 'locs']) {
      const hairy = withHair(body, sex, parseHair(styles[style][sex], file(styles[style][sex].file)))
      expect(under(hairy, shape(hairy, sex, skipped())), style).toBeLessThan(under(hairy, shape(hairy, sex, rested)) + 0.01)
    }
  })
})
