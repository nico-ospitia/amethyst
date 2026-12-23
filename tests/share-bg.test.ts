import { afterEach, describe, expect, it, vi } from 'vitest'
import { luminance, SHARE_BACKGROUNDS } from '../src/lib/avatar'
import { drawCrystal, oklch, rgba } from '../src/lib/share-bg'
import { CARD, cardSizeOf, cardTheme } from '../src/lib/share-card'

const hex = (css: string) => {
  const [r, g, b] = css.match(/\d+/g)!.map(Number)
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** a 2D context that only remembers what it was asked to paint */
function fakeCanvas() {
  const fills: string[] = []
  /** where each facet is (the middle of its corners) */
  const at: [number, number][] = []
  let path: number[][] = []
  const rects: number[][] = []
  const gradient = () => ({ addColorStop: () => {} })
  let fillStyle: unknown = ''
  const ctx = {
    save() {},
    restore() {},
    beginPath() {
      path = []
    },
    moveTo(x: number, y: number) {
      path.push([x, y])
    },
    lineTo(x: number, y: number) {
      path.push([x, y])
    },
    closePath() {},
    stroke() {},
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    createPattern: () => 'pattern',
    fill() {
      if (typeof fillStyle !== 'string') return
      fills.push(fillStyle)
      at.push([path.reduce((s, p) => s + p[0], 0) / path.length, path.reduce((s, p) => s + p[1], 0) / path.length])
    },
    fillRect(...r: number[]) {
      rects.push(r)
    },
    get fillStyle() {
      return fillStyle
    },
    set fillStyle(v) {
      fillStyle = v
    },
  } as Record<string, unknown>
  const noise = { width: 0, height: 0, getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) }
  vi.stubGlobal('document', { createElement: () => noise })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fills, at, rects }
}

afterEach(() => vi.unstubAllGlobals())

describe('share background', () => {
  it('converts colours to OKLCH and back', () => {
    for (const bg of SHARE_BACKGROUNDS) {
      const back = hex(rgba(oklch(bg.value)))
      const [a, b] = [bg.value, back].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
      a.forEach((c, i) => expect(Math.abs(c - b[i])).toBeLessThanOrEqual(1))
    }
  })

  it('covers the whole card in facets that keep the text readable', () => {
    for (const bg of SHARE_BACKGROUNDS) {
      const { ctx, fills, at, rects } = fakeCanvas()
      drawCrystal(ctx, bg.value, 1080, 1920, 540, 740)
      expect(rects[0]).toEqual([0, 0, 1080, 1920])
      // 7 × 12 cells, two facets each
      expect(fills.length).toBe(168)
      const ink = cardTheme(bg.value).ink
      const ratios = fills.map((f) => contrast(ink, hex(f)))
      // behind the body the facets catch the most light, but no text goes there: 3:1 at worst
      expect(Math.min(...ratios), bg.name).toBeGreaterThan(3)
      // under the header and title, and under the stats and footer, the text keeps most of the contrast it has on
      // the flat colour (these facets are painted see-through and the edges are darkened after, so it is more)
      const text = ratios.filter((_, i) => at[i][1] < 420 || at[i][1] > 1380)
      expect(text.length).toBeGreaterThan(40)
      expect(Math.min(...text), bg.name).toBeGreaterThan(Math.max(3.5, 0.7 * contrast(ink, bg.value)))
    }
  })

  it('draws the same crystal every time', () => {
    const one = fakeCanvas()
    drawCrystal(one.ctx, '#5b34e0', 1080, 1920, 540, 740)
    const two = fakeCanvas()
    drawCrystal(two.ctx, '#5b34e0', 1080, 1920, 540, 740)
    expect(two.fills).toEqual(one.fills)
  })
})

describe('the size of the share image', () => {
  it('is a story unless Settings says a post', () => {
    expect(cardSizeOf({})).toBe('9:16')
    expect(cardSizeOf({ shareSize: '9:16' })).toBe('9:16')
    expect(cardSizeOf({ shareSize: '4:5' })).toBe('4:5')
    // from a backup of a later version
    expect(cardSizeOf({ shareSize: '1:1' as never })).toBe('9:16')
  })
  it('has the proportions it says, with everything in order inside', () => {
    for (const [size, at] of Object.entries(CARD)) {
      const [w, h] = size.split(':').map(Number)
      expect(1080 / at.h).toBeCloseTo(w / h, 5)
      const order = [at.head ?? 0, at.name, at.stats, at.stats + at.tile, at.weigh, at.records, at.foot, at.h]
      expect(order).toEqual([...order].sort((a, b) => a - b))
    }
  })
})
