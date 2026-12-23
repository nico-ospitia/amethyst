import { signal } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { useEffect } from 'preact/hooks'
import { type Look, lookOf, skinKey } from '../lib/avatar'
import { evenWork } from '../lib/body3d'
import * as db from '../lib/db'
import { loadHair } from '../lib/hair'
import { avatarFace, saveFace, settings } from '../lib/state'
import { hairThumbnails } from './body3d'

/** What shows in the picture: the skin, the hair and the bodysuit's straps (shorts and a thong stay out of it). */
const faceKey = (l: Look) => `1:${l.sex}:${l.hair}:${l.hairColor}:${l.outfit === 'body' ? l.outfitColor : ''}${skinKey(l)}`

/** Draws the head of an avatar. Fails without its hair file (offline the first time); nothing comes if this phone can't draw 3D. */
async function drawHead(look: Look, onDone: (url: string) => void, signal?: AbortSignal) {
  await loadHair(look.hair, look.sex)
  if (signal?.aborted) return
  await hairThumbnails(look, [look.hair], { size: 150, work: evenWork(), amount: 0.3, angle: 0.72, signal }, (_, url) => onDone(url))
}

/**
 * The head of your avatar. It's drawn once and kept in the phone, and drawn again when its hair or colors change.
 * `children`: what to show until there's one (or if this phone can't draw 3D).
 */
export function Face({ children }: { children?: ComponentChildren }) {
  const look = lookOf(settings.value)
  const key = faceKey(look)
  const face = avatarFace.value
  useEffect(() => {
    if (avatarFace.peek()?.key === key) return
    const stop = new AbortController()
    // after the screen is in place, and once a color stops changing
    const wait = setTimeout(async () => {
      try {
        await drawHead(look, (url) => saveFace({ key, url }), stop.signal)
      } catch {
        // next time
      }
    }, 300)
    return () => {
      clearTimeout(wait)
      stop.abort()
    }
  }, [key])
  return face ? (
    <span key={face.key} class="face">
      <img src={face.url} alt="" />
    </span>
  ) : (
    <>{children}</>
  )
}

// ------------------------------------------------------------------ friends
/** The heads of others, by what shows in them. They're drawn one after the other and kept in the phone, the last ones. */
const heads = signal<Record<string, string>>({})
const KEPT = 80
const asked = new Set<string>()
let drawing: Promise<void> | null = null

function ask(look: Look, key: string) {
  if (asked.has(key)) return
  asked.add(key)
  drawing ??= db.getKV<Record<string, string>>('heads').then((kept) => void (heads.value = { ...kept, ...heads.peek() }))
  drawing = drawing
    .then(async () => {
      if (heads.peek()[key]) return
      await drawHead(look, (url) => (heads.value = Object.fromEntries([...Object.entries(heads.peek()), [key, url]].slice(-KEPT))))
      await db.setKV('heads', heads.peek())
    })
    // the next time the app is opened
    .catch(() => {})
}

/** The head of somebody's avatar, or their initial until there's a picture. */
export function PersonFace({ who, size = 44 }: { who: { name: string; look: Look }; size?: number }) {
  const key = faceKey(who.look)
  const url = heads.value[key]
  useEffect(() => ask(who.look, key), [key])
  return (
    <span class="fr-head" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
      {url ? (
        <span class="face">
          <img src={url} alt="" />
        </span>
      ) : (
        <span class="fr-initial">{([...who.name][0] ?? '').toUpperCase()}</span>
      )}
    </span>
  )
}
