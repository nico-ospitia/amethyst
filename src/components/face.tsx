import type { ComponentChildren } from 'preact'
import { useEffect } from 'preact/hooks'
import { type Look, lookOf } from '../lib/avatar'
import { evenWork } from '../lib/body3d'
import { loadHair } from '../lib/hair'
import { avatarFace, saveFace, settings } from '../lib/state'
import { hairThumbnails } from './body3d'

/** What shows in the picture: the hair, and the bodysuit's straps (shorts and a thong stay out of it). */
const faceKey = (l: Look) => `1:${l.sex}:${l.hair}:${l.hairColor}:${l.outfit === 'body' ? l.outfitColor : ''}`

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
        await loadHair(look.hair, look.sex)
        if (stop.signal.aborted) return
        await hairThumbnails(look, [look.hair], { size: 150, work: evenWork(), amount: 0.3, angle: 0.72, signal: stop.signal }, (_, url) => saveFace({ key, url }))
      } catch {
        // no hair file yet (offline the first time): next time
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
