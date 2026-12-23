import { useEffect, useRef, useState } from 'preact/hooks'
import { type Look, lookKey } from '../lib/avatar'
import type { ReactionKind } from '../lib/friend-data'
import { playSticker } from '../lib/stickers'

/** Where the 3D body can't be drawn. */
const PLAIN: Record<ReactionKind, string> = {
  gorilla: '🦍',
  chicken: '🍗',
  legday: '🦵',
  dead: '💀',
  ambulance: '🚑',
  egolift: '🏋️',
  melting: '🫠',
  scream: '😱',
  protein: '🥤',
  natty: '💉',
  horse: '🐴',
  lowerback: '🤕',
  vomit: '🤮',
  injured: '🩼',
}

/** A reaction, acted out by an avatar (stickers.ts). It's as wide as its place; its name goes next to it. */
export function Sticker({ look, kind }: { look: Look; kind: ReactionKind }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // null: it's being drawn
  const [there, setThere] = useState<boolean | null>(null)
  const key = lookKey(look)
  useEffect(() => {
    setThere(null)
    return playSticker(canvas.current!, look, kind, setThere)
  }, [key, kind])
  return (
    <span class={`sticker ${there == null ? 'wait' : ''}`} aria-hidden="true">
      <canvas ref={canvas} class={there ? 'on' : ''} />
      {there === false && <i>{PLAIN[kind]}</i>}
    </span>
  )
}
