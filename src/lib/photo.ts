import { clamp } from './motion'

/*
 * The profile photo: a square of a picture from the phone, made small enough to keep in the settings (so it's in the
 * backups too) and to show to friends. It's drawn again from its pixels, so where and when it was taken stay out of it.
 */

/** Its side, in pixels. */
export const PHOTO_SIZE = 256
/** It always weighs less than this, in bytes. */
export const PHOTO_BYTES = 40_000
export const MAX_ZOOM = 5

/** Which square of the picture: its middle, as a share of the width and the height, and 1 = the largest that fits. */
export interface Crop {
  x: number
  y: number
  zoom: number
}

/** The same, without leaving the picture. */
export function keepIn(c: Crop, w: number, h: number): Crop {
  const zoom = clamp(c.zoom, 1, MAX_ZOOM)
  const half = Math.min(w, h) / zoom / 2
  return { x: clamp(c.x, half / w, 1 - half / w), y: clamp(c.y, half / h, 1 - half / h), zoom }
}

/** Where it starts: as large as it gets and, in a tall picture, over the middle: that's where faces are. */
export const firstCrop = (w: number, h: number): Crop => keepIn({ x: 0.5, y: h > w ? 0.42 : 0.5, zoom: 1 }, w, h)

/** That square in the picture's pixels. */
export function cropSquare(c: Crop, w: number, h: number): { x: number; y: number; side: number } {
  const side = Math.min(w, h) / c.zoom
  return { x: c.x * w - side / 2, y: c.y * h - side / 2, side }
}

/** The picture in a file, ready to draw. Fails if this browser can't read it. */
export async function openPicture(file: Blob): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = URL.createObjectURL(file)
  try {
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('empty')
    return img
  } catch (e) {
    URL.revokeObjectURL(img.src)
    throw e
  }
}

/** The photo, from that square of the picture. */
export function makePhoto(img: HTMLImageElement, crop: Crop): string {
  let from: CanvasImageSource = img
  let { x, y, side } = cropSquare(crop, img.naturalWidth, img.naturalHeight)
  const sizes = [PHOTO_SIZE]
  // little by little: in one go, browsers skip pixels and it comes out jagged
  while (sizes[0] * 2 < side && sizes[0] < 2048) sizes.unshift(sizes[0] * 2)
  let canvas!: HTMLCanvasElement
  for (const size of sizes) {
    canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d')!
    g.imageSmoothingQuality = 'high'
    // what's see-through would come out black
    g.fillStyle = '#fff'
    g.fillRect(0, 0, size, size)
    g.drawImage(from, x, y, side, side, 0, 0, size, size)
    from = canvas
    x = y = 0
    side = size
  }
  // (Safari can't make WebP)
  let url = ''
  for (const quality of [0.75, 0.6, 0.45, 0.3, 0.15]) {
    url = canvas.toDataURL('image/jpeg', quality)
    if (photoWeight(url) < PHOTO_BYTES) break
  }
  return url
}

export const photoWeight = (url: string) => Math.floor(((url.length - url.indexOf(',') - 1) * 3) / 4)

/** A photo that comes from a file or from another phone: only a small JPEG or WebP, and nothing that has to be fetched. */
export const readPhoto = (v: unknown): string | undefined =>
  typeof v === 'string' && v.length < 56_000 && /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v) ? v : undefined

/** How it travels: only the base64. */
export const photoData = (url: string) => url.slice(url.indexOf(',') + 1)
export const photoOf = (data: string) => readPhoto(`data:image/${data.startsWith('UklGR') ? 'webp' : 'jpeg'};base64,${data}`)
