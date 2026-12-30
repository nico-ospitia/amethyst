/*
 * One amethyst point, drawn: six sides, of which three are seen, and the three faces of its tip. The geode (geode.tsx),
 * the history of an exercise (ex-history.tsx) and the first run (stones.tsx) are made of these.
 */

export type Tint = [turn: number, saturation: number, light: number]
/** The amethyst of Siberia: how its colour turns (degrees), its saturation and its light. */
export const SIBERIA: Tint = [17, 1, -5]

/** A colour of the stone. */
export const inTint = ([turn, sat, light]: Tint, h: number, s: number, l: number) => `hsl(${h + turn} ${s * sat}% ${Math.min(100, l + light)}%)`

export const pts = (...p: [number, number][]) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/** The light on each face, for the crystals with the same `id`. `gold`: the ones with a golden tip. */
export function CrystalInk({ id, tint = SIBERIA, gold }: { id: string; tint?: Tint; gold?: boolean }) {
  const c = (h: number, s: number, l: number) => inTint(tint, h, s, l)
  const grad = (name: string, a: string, b: string) => (
    <linearGradient id={id + name} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color={a} />
      <stop offset="1" stop-color={b} />
    </linearGradient>
  )
  const shade = (name: string, first: number, o0: number, o1: number) => (
    <linearGradient id={id + name} x1="0" y1="0" x2="0" y2="1">
      <stop offset={first} stop-color={c(253, 80, 48)} stop-opacity={o0} />
      <stop offset="1" stop-color={c(253, 76, 26)} stop-opacity={o1} />
    </linearGradient>
  )
  return (
    <defs>
      {grad('l', c(256, 100, 90), c(257, 84, 63))}
      {grad('f', c(255, 93, 77), c(255, 69, 52))}
      {grad('r', c(258, 73, 57), c(255, 68, 36))}
      {gold ? grad('tl', '#fffdf0', '#ffe79c') : grad('tl', '#ffffff', c(258, 100, 94))}
      {gold ? grad('tf', '#ffe9a6', '#ffcf55') : grad('tf', c(258, 100, 95), c(259, 100, 83))}
      {gold ? grad('tr', '#ffc23a', '#e2920c') : grad('tr', c(257, 92, 75), c(258, 77, 60))}
      {shade('root', 0.5, 0, 0.7)}
      {shade('far', 0, 0.2, 0.86)}
    </defs>
  )
}

/** The outline of a point as tall as `l` and as wide as `w`; without its tip, only up to where that begins. */
export const outline = (l: number, w: number, tip = true) =>
  pts([-w / 2, 0], [-w * 0.17, 4], [w * 0.25, 3], [w / 2, 0], [w / 2, -l + w * 0.72], ...(tip ? [[w * 0.05, -l] as [number, number]] : [[w * 0.25, -l + w], [-w * 0.17, -l + w * 1.12]] as [number, number][]), [-w / 2, -l + w * 0.86])

/** A point standing on 0,0. `shade`: how much less light there is near the rock, or on the ones behind. */
export function Crystal({ length: l, width: w, id, shade = 'root' }: { length: number; width: number; id: string; shade?: 'root' | 'far' }) {
  const [L, R, a, b] = [-w / 2, w / 2, -w * 0.17, w * 0.25]
  const tip: [number, number] = [w * 0.05, -l]
  const [sl, sa, sb, sr] = [-l + w * 0.86, -l + w * 1.12, -l + w, -l + w * 0.72]
  return (
    <>
      <polygon points={pts([L, 0], [a, 4], [a, sa], [L, sl])} fill={`url(#${id}l)`} />
      <polygon points={pts([b, 3], [R, 0], [R, sr], [b, sb])} fill={`url(#${id}r)`} />
      <polygon points={pts([a, 4], [b, 3], [b, sb], [a, sa])} fill={`url(#${id}f)`} />
      <polygon points={pts([L, sl], [a, sa], tip)} fill={`url(#${id}tl)`} />
      <polygon points={pts([b, sb], [R, sr], tip)} fill={`url(#${id}tr)`} />
      <polygon points={pts([a, sa], [b, sb], tip)} fill={`url(#${id}tf)`} />
      <polyline points={pts([a, 2], [a, sa], tip)} fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1" stroke-linejoin="round" />
      <polygon points={outline(l, w)} fill={`url(#${id}${shade})`} />
    </>
  )
}
