import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SHARE_BG, defaultAvatar, HAIR_COLORS, isLight, lookKey, lookOf, OUTFIT_COLORS, OUTFITS, SHARE_BACKGROUNDS, shareBgOf, SKIN_COLORS } from '../src/lib/avatar'
import { bounds, deform, parseBody, regionScales, withHair } from '../src/lib/body3d'
import { HAIR, HAIR_STYLES, type HairEntry, parseHair, STUBBLE, TIE } from '../src/lib/hair'
import { outfitField } from '../src/lib/outfit'
import { cardTheme } from '../src/lib/share-card'

const file = (path: string) => {
  const b = readFileSync(new URL(`../public/data/${path}`, import.meta.url))
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer
}
const body = parseBody(JSON.parse(readFileSync(new URL('../public/data/body.json', import.meta.url), 'utf8')), file('body.bin'))
const index = JSON.parse(readFileSync(new URL('../public/data/hair.json', import.meta.url), 'utf8')) as { styles: Record<string, Record<'m' | 'f', HairEntry>> }
const hairOf = (style: string, sex: 'm' | 'f') => parseHair(index.styles[style][sex], file(index.styles[style][sex].file))
const regionNamed = (name: string) => body.regions.findIndex((r) => r.name === name)
const kindOf = (v: number) => body.regions[body.regionIdx[v * 4]].name.split('.')[0]

describe('hairstyles', () => {
  it('has 16 styles, for the man and the woman, plus bald', () => {
    const styles = HAIR_STYLES.filter((s) => s !== 'none')
    expect(styles.length).toBe(16)
    expect(Object.keys(index.styles).sort()).toEqual([...styles].sort())
  })

  it('unpacks into a clean mesh around the head, bound to the head, neck and chest', { timeout: 60_000 }, () => {
    const allowed = ['head', 'neck', 'chest', 'shoulder.L', 'shoulder.R'].map(regionNamed)
    for (const style of HAIR_STYLES.filter((s) => s !== 'none'))
      for (const sex of ['m', 'f'] as const) {
        const h = hairOf(style, sex)
        expect(h.vertices).toBeGreaterThan(500)
        expect(Math.max(...h.tris)).toBeLessThan(h.vertices)
        const head = bounds(body.pos[sex].filter((_, i) => body.regionIdx[Math.floor(i / 3) * 4] === regionNamed('head')))
        const b = bounds(h.pos)
        // over the head, never below the shoulders' height minus a bit (long hair) or far to the sides
        expect(b.max[1]).toBeGreaterThan(head.max[1])
        expect(b.max[1]).toBeLessThan(head.max[1] + 0.1)
        expect(b.min[1]).toBeGreaterThan(head.min[1] - 0.3)
        expect(Math.max(-b.min[0], b.max[0])).toBeLessThan(0.2)
        for (let v = 0; v < h.vertices; v++) {
          expect(allowed).toContain(h.regionA[v])
          expect(h.ao[v]).toBeGreaterThanOrEqual(0)
          expect(h.ao[v]).toBeLessThanOrEqual(1)
          expect([HAIR, TIE, STUBBLE]).toContain(h.material[v])
        }
        if (h.flow) for (let v = 0; v < h.vertices; v += 37) expect(Math.hypot(h.flow[v * 3], h.flow[v * 3 + 1], h.flow[v * 3 + 2])).toBeCloseTo(1, 4)
        // a hair tie only where hair is tied, and skin showing through only where it's shaved
        if (h.material.includes(TIE)) expect(['ponytail', 'bun', 'braids']).toContain(style)
        expect(h.material.includes(STUBBLE)).toBe(style === 'undercut')
      }
  })

  it('grows and shrinks with the head, and never moves the body off its axis', () => {
    const long = withHair(body, 'f', hairOf('long', 'f'))
    expect(long.vertices).toBe(body.vertices + long.hair!.vertices)
    const huge = regionScales(new Map([['chest', 1], ['quadriceps', 1], ['biceps', 1]]))
    const alone = deform(body, 'f', huge)
    const withLong = deform(long, 'f', huge)
    // the body's own vertices land in exactly the same place
    for (let i = 0; i < alone.length; i += 301) expect(withLong[i]).toBeCloseTo(alone[i], 6)
    // the hair stays on the (smaller) head: its top is just above the scalp
    const scalp = bounds(alone.filter((_, i) => body.regionIdx[Math.floor(i / 3) * 4] === regionNamed('head')))
    const hair = bounds(withLong.subarray(body.vertices * 3))
    expect(hair.max[1] - scalp.max[1]).toBeGreaterThan(0)
    expect(hair.max[1] - scalp.max[1]).toBeLessThan(0.05)
  })
})

describe('outfits', () => {
  /** whether the outfit covers vertex v (as the shader joins the four limits) */
  const coverage = (sex: 'm' | 'f', outfit: (typeof OUTFITS)[number]) => {
    const { limits, join } = outfitField(body, sex, outfit)
    return (v: number) => {
      const a = Math.min(limits[v * 4], limits[v * 4 + 1])
      const b = Math.min(limits[v * 4 + 2], limits[v * 4 + 3])
      return (join ? Math.min(a, b) : Math.max(a, b)) > 0
    }
  }
  /** the vertex nearest to a point on the front (or back) of the body */
  const at = (sex: 'm' | 'f', x: number, y: number, side: 'front' | 'back') => {
    const p = body.pos[sex]
    let best = -1
    let score = Infinity
    for (let v = 0; v < body.vertices; v++) {
      if (body.material[v] !== 0) continue
      const d = Math.hypot(p[v * 3] - x, p[v * 3 + 1] - y)
      const z = side === 'front' ? -p[v * 3 + 2] : p[v * 3 + 2]
      if (d < 0.012 && z < score) {
        score = z
        best = v
      }
    }
    return best
  }

  it('never covers the hands, arms, head or feet', () => {
    for (const sex of ['m', 'f'] as const)
      for (const outfit of OUTFITS) {
        const on = coverage(sex, outfit)
        for (let v = 0; v < body.vertices; v++)
          if (['hand', 'forearm', 'head', 'foot', 'calf'].includes(kindOf(v)) && body.regionW[v * 4] > 200) expect(on(v), `${sex} ${outfit} ${kindOf(v)}`).toBe(false)
      }
  })

  it('covers what each outfit should', () => {
    const crotch = { m: 0.04, f: -0.05 }
    const navel = { m: 0.22, f: 0.12 }
    const thigh = { m: -0.05, f: -0.14 }
    const bust = { m: [0.06, 0.445], f: [0.1, 0.342] }
    for (const sex of ['m', 'f'] as const) {
      const front = (o: (typeof OUTFITS)[number], x: number, y: number) => coverage(sex, o)(at(sex, x, y, 'front'))
      for (const o of OUTFITS) expect(front(o, 0, crotch[sex]), `${sex} ${o} crotch`).toBe(true)
      expect(front('shorts', 0.09, thigh[sex])).toBe(true)
      expect(front('tanga', 0.09, thigh[sex])).toBe(false)
      expect(front('body', 0, navel[sex])).toBe(true)
      expect(front('tanga', 0, navel[sex])).toBe(false)
      // the woman always wears a top; the man is bare-chested except in the bodysuit
      expect(front('body', bust[sex][0], bust[sex][1])).toBe(true)
      expect(front('shorts', bust[sex][0], bust[sex][1])).toBe(sex === 'f')
      expect(front('tanga', bust[sex][0], bust[sex][1])).toBe(sex === 'f')
    }
  })
})

describe('avatar settings', () => {
  it('fills in a look for each body, and ignores anything unknown', () => {
    expect(lookOf({})).toEqual({ sex: 'm', ...defaultAvatar('m') })
    expect(lookOf({ sex: 'female' }).hair).toBe('ponytail')
    expect(lookOf({ sex: 'female', avatar: { hair: 'afro', outfit: 'tanga', hairColor: '#ABCDEF' } })).toMatchObject({ hair: 'afro', outfit: 'tanga', hairColor: '#abcdef' })
    const junk = lookOf({ avatar: { hair: 'mullet', outfit: 'tuxedo', outfitColor: 'red', hairColor: '#12345', skinColor: 7 } as never })
    expect(junk).toEqual({ sex: 'm', ...defaultAvatar('m') })
    expect(lookKey(lookOf({ avatar: { hairColor: '#000000' } }))).not.toBe(lookKey(lookOf({})))
    expect(HAIR_COLORS.length).toBeGreaterThanOrEqual(5)
    expect(SKIN_COLORS.length).toBeGreaterThanOrEqual(5)
    expect(OUTFIT_COLORS.length).toBeGreaterThanOrEqual(5)
  })

  it('takes any skin colour, and the first one changes no picture drawn before there were more', () => {
    expect(lookOf({ avatar: { skinColor: '#50301F' } }).skinColor).toBe('#50301f')
    expect(lookKey(lookOf({}))).toBe('m:shorts:#5014a0:crop:#3d2618')
    // the violet of before, picked by name, is today's
    expect(lookOf({ avatar: { outfitColor: '#3D1FB0', hairColor: '#7b4fe0' } })).toMatchObject({ outfitColor: OUTFIT_COLORS[0].value, hairColor: HAIR_COLORS[7].value })
    expect(shareBgOf({ shareBg: '#5b34e0' })).toBe(SHARE_BACKGROUNDS[0].value)
    expect(new Set(SKIN_COLORS.map((c) => lookKey(lookOf({ avatar: { skinColor: c.value } })))).size).toBe(SKIN_COLORS.length)
  })

  it('remembers the share background, violet by default', () => {
    expect(shareBgOf({})).toBe(DEFAULT_SHARE_BG)
    expect(shareBgOf({ shareBg: '#F3F0F8' })).toBe('#f3f0f8')
    expect(shareBgOf({ shareBg: 'nope' })).toBe(DEFAULT_SHARE_BG)
  })

  it('writes in ink on light backgrounds and in white on dark ones', () => {
    for (const bg of SHARE_BACKGROUNDS) expect(cardTheme(bg.value).ink).toBe(isLight(bg.value) ? '#1e0c2e' : '#ffffff')
    expect(isLight('#5b34e0')).toBe(false)
    expect(isLight('#f3f0f8')).toBe(true)
    expect(isLight('#ff6a52')).toBe(true)
  })
})
