import type { Outfit } from './avatar'
import type { BodyData, Sex } from './body3d'

/*
 * What the 3D body wears, painted on the skin: for each vertex, a number that is > 0 where the outfit
 * covers it and < 0 where it doesn't, roughly the distance to the garment's edge in metres. The shader
 * draws the edge where it crosses 0, so edges are clean lines even between vertices. Measured on the rest
 * pose of the MakeHuman man and woman (y up, z to the front, metres); the clothes then bulk up with the body.
 *
 *   shorts: the classic look, with a sports top for the woman
 *   tanga:  a high-cut brief with thin sides and a cheeky back, plus a bandeau top for the woman
 *   body:   a one-piece — a wrestling singlet for the man, a leotard for the woman
 */

interface Fit {
  /** lowest point of the crotch */
  crotch: number
  /** z of the plane between front and back, at the hips and at the chest */
  hipMid: number
  chestMid: number
  shorts: { hem: number; waist: number }
  /** sports top (the woman, with the shorts) */
  top?: { low: number; high: number }
  brief: {
    /** waistband height at the centre and at the sides */
    waist: number
    side: number
    /** width of the band over the hips */
    string: number
    /** half widths of the crotch, at the front and the back */
    gusset: number
    gussetBack: number
    /** |x| where the leg openings meet the band, at the front and the back */
    reach: number
    reachBack: number
  }
  /** bandeau bikini top (the woman, with the tanga) */
  bandeau?: { low: number; high: number; cup: number; cupX: number; back: number }
  one: {
    /** leg openings: a hem like the shorts' (the man), or cut like the brief, from `side` (the woman) */
    hem?: number
    side?: number
    reach?: number
    reachBack?: number
    /** necklines: an elliptic scoop from the top of the shoulders down to `front` / `back`, `neck` wide */
    shoulder: number
    front: number
    back: number
    neck: number
    /** straps up to |x| = strap; the armholes round off down to `arm` */
    strap: number
    armTop: number
    arm: number
    armRound: number
  }
}

const FIT: Record<Sex, Fit> = {
  m: {
    crotch: 0.013,
    hipMid: 0.02,
    chestMid: 0.03,
    shorts: { hem: -0.0735, waist: 0.2421 },
    brief: { waist: 0.138, side: 0.158, string: 0.016, gusset: 0.03, gussetBack: 0.026, reach: 0.125, reachBack: 0.105 },
    one: { hem: -0.045, shoulder: 0.7, front: 0.535, back: 0.565, neck: 0.075, strap: 0.118, armTop: 0.6, arm: 0.44, armRound: 0.055 },
  },
  f: {
    crotch: -0.0837,
    hipMid: 0.02,
    chestMid: 0.04,
    shorts: { hem: -0.1591, waist: 0.1368 },
    top: { low: 0.2434, high: 0.4086 },
    brief: { waist: 0.022, side: 0.058, string: 0.012, gusset: 0.022, gussetBack: 0.013, reach: 0.105, reachBack: 0.066 },
    bandeau: { low: 0.262, high: 0.352, cup: 0.04, cupX: 0.096, back: 0.305 },
    one: { side: 0.07, reach: 0.11, reachBack: 0.11, shoulder: 0.56, front: 0.4, back: 0.355, neck: 0.062, strap: 0.096, armTop: 0.475, arm: 0.35, armRound: 0.05 },
  },
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** 0 at the back, 1 at the front (z), blended over 8 cm around the middle plane. */
const frontness = (z: number, mid: number) => smooth(mid - 0.04, mid + 0.04, z)

/**
 * Leg openings of a brief: from the crotch (under it, between the legs) they rise straight up and out
 * to the band over the hips, steeper and narrower at the back (a cheeky cut).
 */
function legEdge(ax: number, z: number, f: Fit, side: number, reach: number, reachBack: number, gusset: number, gussetBack: number): number {
  const low = f.crotch - 0.03
  const up = (g: number, r: number) => mix(low, side, clamp01((ax - g) / (r - g)))
  return mix(up(gussetBack, reachBack), up(gusset, reach), frontness(z, f.hipMid))
}

/** A piece of clothing as two limits, each > 0 on its covered side: it covers where both are > 0. */
type Limits = [number, number]

function brief(ax: number, y: number, z: number, f: Fit): Limits {
  const b = f.brief
  // the waistband dips a little at the centre, front and back
  const waist = mix(b.waist, b.side, smooth(0, b.reach, ax))
  return [y - legEdge(ax, z, f, b.side - b.string, b.reach, b.reachBack, b.gusset, b.gussetBack), waist - y]
}

function bandeau(ax: number, y: number, z: number, f: Fit): Limits {
  const b = f.bandeau!
  // a sweetheart top: higher over each breast, dipping between them, a narrow band at the back
  const front = b.high + b.cup * Math.exp(-(((ax - b.cupX) / 0.045) ** 2)) - 0.012 * Math.exp(-((ax / 0.03) ** 2))
  return [y - b.low, mix(b.back, front, frontness(z, f.chestMid)) - y]
}

/** > 0 outside an axis-aligned ellipse, about the distance to it near the edge. */
const outside = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry)

/** The one-piece's three limits: leg openings, neckline and armholes. */
function onePiece(ax: number, y: number, z: number, f: Fit): [number, number, number] {
  const o = f.one
  // neckline: an elliptic scoop, deeper at the back for the woman
  const depth = mix(o.shoulder - o.back, o.shoulder - o.front, frontness(z, f.chestMid))
  const neck = y >= o.shoulder ? ax - o.neck : outside(ax, y, 0, o.shoulder, o.neck, depth)
  // armholes: straight up beside the strap, rounding off into a horizontal line under the arm
  const cx = o.strap + o.armRound
  const arm = y >= o.armTop ? o.strap - ax : ax <= cx ? outside(ax, y, cx, o.armTop, o.armRound, o.armTop - o.arm) : o.arm - y
  const legs = o.hem != null ? y - o.hem : y - legEdge(ax, z, f, o.side!, o.reach!, o.reachBack!, f.brief.gusset, f.brief.gussetBack + 0.006)
  return [legs, neck, arm]
}

/**
 * Body parts a piece never covers (by region kind), so a hand at the height of the hips stays bare. Only
 * these, not the parts it may cover: the limits draw every edge on the torso, and region borders there
 * (pelvis to thigh…) would make them wobble.
 */
const LIMBS = ['upperarm', 'forearm', 'hand', 'head', 'neck', 'calf', 'foot']
const NOT_TOP = [...LIMBS, 'shoulder']
/** A top ends where the skin starts to go with the arm: raising the arms (pose.ts) doesn't pull its corners up. */
const TOP_SHARE = 0.17

/**
 * The outfit on each vertex of the body, in rest pose: four limits per vertex, kept apart so that a piece
 * narrower than the triangles (the brief's band over the hips) still shows — the shader combines them after
 * interpolating. `join` 0: two pieces, each between two limits (covered where either piece is); 1: one piece
 * inside all four.
 */
export function outfitField(body: BodyData, sex: Sex, outfit: Outfit): { limits: Float32Array; join: 0 | 1 } {
  const f = FIT[sex]
  const kinds = body.regions.map((r) => r.name.split('.')[0])
  const p = body.pos[sex]
  const out = new Float32Array(body.vertices * 4).fill(-1)
  const share = (v: number, parts: string[]) => {
    let w = 0
    for (let k = 0; k < 4; k++) if (parts.includes(kinds[body.regionIdx[v * 4 + k]])) w += body.regionW[v * 4 + k]
    return w / 255
  }
  // nothing where those parts are more than `most` of the skin's weight; the limits decide the rest
  const put = (v: number, at: number, limits: number[], never: string[], most = 0.5) => {
    const m = (most - share(v, never)) * 0.08
    limits.forEach((l, i) => (out[v * 4 + at + i] = Math.min(l, m)))
  }
  const join = outfit === 'body' ? 1 : 0
  for (let v = 0; v < body.vertices; v++) {
    if (body.material[v] !== 0) continue
    const ax = Math.abs(p[v * 3])
    const y = p[v * 3 + 1]
    const z = p[v * 3 + 2]
    if (outfit === 'shorts') {
      put(v, 0, [y - f.shorts.hem, f.shorts.waist - y], LIMBS)
      if (f.top) put(v, 2, [y - f.top.low, f.top.high - y], NOT_TOP, TOP_SHARE)
    } else if (outfit === 'tanga') {
      put(v, 0, brief(ax, y, z, f), LIMBS)
      if (f.bandeau) put(v, 2, bandeau(ax, y, z, f), NOT_TOP, TOP_SHARE)
    } else {
      const [legs, neck, arm] = onePiece(ax, y, z, f)
      put(v, 0, [legs, neck, arm, 1], LIMBS)
    }
  }
  return { limits: out, join }
}
