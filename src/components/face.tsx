import { signal } from '@preact/signals'
import type { ComponentChildren } from 'preact'
import { useEffect } from 'preact/hooks'
import { type Look, lookOf, skinKey } from '../lib/avatar'
import { evenWork } from '../lib/body3d'
import * as db from '../lib/db'
import { loadHair } from '../lib/hair'
import { photos } from '../lib/friends'
import { avatarFace, saveFace, settings } from '../lib/state'
import { hairThumbnails } from './body3d'

/** What shows in the picture: the skin, the hair and the bodysuit's straps (shorts and a thong stay out of it). */
const faceKey = (l: Look) => `1:${l.sex}:${l.hair}:${l.hairColor}:${l.outfit === 'body' ? l.outfitColor : ''}${skinKey(l)}`

/** Draws the head of an avatar. Fails without its hair file (offline the first time); nothing comes if this phone can't draw 3D. */
export async function drawHead(look: Look, onDone: (url: string) => void, { signal, size = 150, angle = 0.72 }: { signal?: AbortSignal; size?: number; angle?: number } = {}) {
  await loadHair(look.hair, look.sex)
  if (signal?.aborted) return
  await hairThumbnails(look, [look.hair], { size, work: evenWork(), amount: 0.3, angle, signal }, (_, url) => onDone(url))
}

const Picture = ({ url }: { url: string }) => (
  <span class="face">
    <img src={url} alt="" />
  </span>
)

/** What stands for you: your photo, or the head of your avatar if you didn't put one. */
export function Face({ children }: { children?: ComponentChildren }) {
  const { photo } = settings.value
  return photo ? <Picture key={photo} url={photo} /> : <AvatarFace>{children}</AvatarFace>
}

/**
 * The head of your avatar. It's drawn once and kept in the phone, and drawn again when its hair or colors change.
 * `children`: what to show until there's one (or if this phone can't draw 3D).
 */
export function AvatarFace({ children }: { children?: ComponentChildren }) {
  const look = lookOf(settings.value)
  const key = faceKey(look)
  const face = avatarFace.value
  useEffect(() => {
    if (avatarFace.peek()?.key === key) return
    const stop = new AbortController()
    // after the screen is in place, and once a color stops changing
    const wait = setTimeout(async () => {
      try {
        await drawHead(look, (url) => saveFace({ key, url }), stop)
      } catch {
        // next time
      }
    }, 300)
    return () => {
      clearTimeout(wait)
      stop.abort()
    }
  }, [key])
  return face ? <Picture key={face.key} url={face.url} /> : <>{children}</>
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

/** Somebody's photo or the head of their avatar, or their initial until there's a picture. */
export function PersonFace({ who, size = 44 }: { who: { id: number; name: string; look: Look }; size?: number }) {
  const key = faceKey(who.look)
  const photo = photos.value[who.id]?.url
  const url = photo ?? heads.value[key]
  useEffect(() => {
    if (!photo) ask(who.look, key)
  }, [key, !photo])
  return (
    <span class="fr-head" style={{ width: `${size}px`, height: `${size}px` }} aria-hidden="true">
      {url ? (
        <Picture url={url} />
      ) : (
        <span class="fr-initial">{([...who.name][0] ?? '').toUpperCase()}</span>
      )}
    </span>
  )
}
