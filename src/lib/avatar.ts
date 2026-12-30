import type { Sex } from './body3d'
import { HAIR_STYLES, type HairStyle } from './hair'
import { msg } from './i18n'
import type { Settings } from './types'

/*
 * How the 3D body looks: its skin, what it wears, the outfit's colour, the hairstyle and the hair colour.
 * Chosen in Settings → Your body → Avatar; unset parts follow the body (a crop for the man, a ponytail
 * for the woman).
 */

export type Outfit = 'shorts' | 'tanga' | 'body'
export const OUTFITS: Outfit[] = ['shorts', 'tanga', 'body']

export interface Avatar {
  /** #rrggbb */
  skinColor: string
  outfit: Outfit
  /** #rrggbb */
  outfitColor: string
  hair: HairStyle
  /** #rrggbb */
  hairColor: string
}

/** The avatar plus the body it's on: everything the 3D view needs to draw it. */
export interface Look extends Avatar {
  sex: Sex
}

export interface Swatch {
  value: string
  /** English, shown with tr() */
  name: string
}

export const SKIN_COLORS: Swatch[] = [
  { value: '#f0cdb6', name: msg('Porcelain') },
  { value: '#e0b092', name: msg('Fair') },
  { value: '#c8977a', name: msg('Tan') },
  { value: '#b48a64', name: msg('Olive') },
  { value: '#9a6442', name: msg('Caramel') },
  { value: '#7d4c33', name: msg('Brown') },
  { value: '#613c2a', name: msg('Cocoa') },
  { value: '#472c21', name: msg('Ebony') },
]
/** the one that every avatar had before it could be chosen */
const FIRST_SKIN = SKIN_COLORS[2].value

export const HAIR_COLORS: Swatch[] = [
  { value: '#1c1714', name: msg('Black') },
  { value: '#3d2618', name: msg('Dark brown') },
  { value: '#7a4a2a', name: msg('Chestnut') },
  { value: '#d8b06a', name: msg('Blonde') },
  { value: '#a8461f', name: msg('Copper') },
  { value: '#9c9a98', name: msg('Silver') },
  { value: '#ece3cf', name: msg('Platinum') },
  { value: '#9250e0', name: msg('Amethyst') },
]

export const OUTFIT_COLORS: Swatch[] = [
  { value: '#5014a0', name: msg('Amethyst') },
  { value: '#17161c', name: msg('Black') },
  { value: '#f1efe9', name: msg('White') },
  { value: '#7c7f88', name: msg('Gray') },
  { value: '#c8202f', name: msg('Red') },
  { value: '#1c2b5e', name: msg('Navy') },
  { value: '#17855a', name: msg('Green') },
  { value: '#f0559a', name: msg('Pink') },
  { value: '#e3a623', name: msg('Gold') },
]

/** Backgrounds of the share image and video. */
export const SHARE_BACKGROUNDS: Swatch[] = [
  { value: '#6a1cc0', name: msg('Amethyst') },
  { value: '#1b1442', name: msg('Midnight') },
  { value: '#0c0b10', name: msg('Black') },
  { value: '#34343c', name: msg('Graphite') },
  { value: '#f3f0f8', name: msg('Pearl') },
  { value: '#ecdfc8', name: msg('Sand') },
  { value: '#f2a7c3', name: msg('Rose') },
  { value: '#ff6a52', name: msg('Coral') },
  { value: '#1667d9', name: msg('Ocean') },
  { value: '#146b4b', name: msg('Forest') },
]

export const DEFAULT_SHARE_BG = SHARE_BACKGROUNDS[0].value

const COLOR = /^#[0-9a-f]{6}$/i
export const isColor = (c: unknown): c is string => typeof c === 'string' && COLOR.test(c)

/** The app's violet used to be bluer: whoever picked it back then has today's. */
const TODAY: Record<string, string> = { '#7b4fe0': '#9250e0', '#3d1fb0': '#5014a0', '#5b34e0': '#6a1cc0' }
const colorOf = (c: unknown, or: string) => (isColor(c) ? (TODAY[c.toLowerCase()] ?? c.toLowerCase()) : or)

export const sexOf = (st: Pick<Settings, 'sex'>): Sex => (st.sex === 'female' ? 'f' : 'm')

export function defaultAvatar(sex: Sex): Avatar {
  return { skinColor: FIRST_SKIN, outfit: 'shorts', outfitColor: OUTFIT_COLORS[0].value, hair: sex === 'f' ? 'ponytail' : 'crop', hairColor: HAIR_COLORS[1].value }
}

/** The look chosen in Settings, with anything unset or unknown (an old backup…) filled in for this body. */
export function lookOf(st: Pick<Settings, 'sex' | 'avatar'>): Look {
  const sex = sexOf(st)
  const d = defaultAvatar(sex)
  const a = st.avatar ?? {}
  return {
    sex,
    skinColor: colorOf(a.skinColor, d.skinColor),
    outfit: OUTFITS.includes(a.outfit as Outfit) ? (a.outfit as Outfit) : d.outfit,
    outfitColor: colorOf(a.outfitColor, d.outfitColor),
    hair: (HAIR_STYLES as readonly string[]).includes(a.hair as string) ? (a.hair as HairStyle) : d.hair,
    hairColor: colorOf(a.hairColor, d.hairColor),
  }
}

/** The skin in the key of a drawn picture: nothing for the first colour, so the pictures drawn before there were more still serve. */
export const skinKey = (l: Look) => (l.skinColor === FIRST_SKIN ? '' : `:${l.skinColor}`)

/** Changes when anything in the picture changes (for caches of drawn bodies). */
export const lookKey = (l: Look) => `${l.sex}:${l.outfit}:${l.outfitColor}:${l.hair}:${l.hairColor}${skinKey(l)}`

export const shareBgOf = (st: Pick<Settings, 'shareBg'>): string => colorOf(st.shareBg, DEFAULT_SHARE_BG)

/** 0–1 relative luminance of a #rrggbb colour (WCAG). */
export function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  return 0.2126 * lin(((n >> 16) & 255) / 255) + 0.7152 * lin(((n >> 8) & 255) / 255) + 0.0722 * lin((n & 255) / 255)
}

/** Whether dark text reads better than white on this colour. */
export const isLight = (hex: string) => luminance(hex) > 0.2
