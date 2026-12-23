import { Camera, Image as ImageIcon, Trash2, UserRound, ZoomIn, ZoomOut } from 'lucide-preact'
import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { friendsOn } from '../lib/friends'
import { tr } from '../lib/i18n'
import { cropSquare, type Crop, firstCrop, keepIn, makePhoto, MAX_ZOOM, openPicture } from '../lib/photo'
import { settings, updateSettings } from '../lib/state'
import { Face } from './face'
import { openMenu, Sheet, toast } from './ui'

/** What stands for you in the app, in Settings: tap it to put a photo, from the camera or the phone's, or to go back to the avatar. */
export function PhotoButton() {
  const [picture, setPicture] = useState<HTMLImageElement | null>(null)
  const camera = useRef<HTMLInputElement>(null)
  const album = useRef<HTMLInputElement>(null)
  // the picture is only needed until the photo is made
  useEffect(() => () => void (picture && URL.revokeObjectURL(picture.src)), [picture])
  const pick = async (e: TargetedEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0]
    e.currentTarget.value = ''
    if (!file) return
    try {
      setPicture(await openPicture(file))
    } catch {
      toast(tr("That picture can't be opened. Try another one."), 'error')
    }
  }
  const menu = () =>
    openMenu(
      [
        { label: tr('Take a photo'), icon: <Camera size={18} />, run: () => camera.current?.click() },
        { label: tr('Choose from your photos'), icon: <ImageIcon size={18} />, run: () => album.current?.click() },
        ...(settings.value.photo
          ? [{ label: tr('Remove the photo'), hint: tr('Your avatar takes its place again'), icon: <Trash2 size={18} />, danger: true, run: () => void updateSettings({ photo: undefined }) }]
          : []),
      ],
      tr('Profile photo'),
    )
  return (
    <>
      <button class="photo-btn" aria-label={tr('Profile photo')} onClick={menu}>
        <Face>
          <span class="fr-initial">
            <UserRound size={26} />
          </span>
        </Face>
        <span class="photo-badge" aria-hidden="true">
          <Camera size={14} strokeWidth={2.4} />
        </span>
      </button>
      <input ref={camera} class="photo-camera" type="file" accept="image/*" capture="user" hidden onChange={pick} />
      <input ref={album} class="photo-album" type="file" accept="image/*" hidden onChange={pick} />
      <Sheet open={!!picture} onClose={() => setPicture(null)} title={tr('Profile photo')} class="crop-sheet">
        {picture && (
          <Cropper
            picture={picture}
            onDone={(photo) => {
              setPicture(null)
              void updateSettings({ photo })
            }}
          />
        )}
      </Sheet>
    </>
  )
}

/** Choosing what shows in the circle: one finger moves the picture, two or the slider make it bigger. */
function Cropper({ picture, onDone }: { picture: HTMLImageElement; onDone: (photo: string) => void }) {
  const [w, h] = [picture.naturalWidth, picture.naturalHeight]
  const [crop, setCrop] = useState<Crop>(() => firstCrop(w, h))
  const stage = useRef<HTMLDivElement>(null)
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const { x, y, side } = cropSquare(crop, w, h)

  /** The middle of the fingers and how far apart they are. */
  const hand = () => {
    const [a, b = a] = [...fingers.current.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) }
  }
  const move = (e: PointerEvent) => {
    if (!fingers.current.has(e.pointerId) || !stage.current) return
    const from = hand()
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const to = hand()
    const width = stage.current.clientWidth
    setCrop((c) => {
      // the picture's pixels under one of the screen's
      const scale = Math.min(w, h) / c.zoom / width
      return keepIn({ x: c.x - ((to.x - from.x) * scale) / w, y: c.y - ((to.y - from.y) * scale) / h, zoom: c.zoom * (from.apart && to.apart ? to.apart / from.apart : 1) }, w, h)
    })
  }
  const lift = (e: PointerEvent) => void fingers.current.delete(e.pointerId)

  return (
    <>
      <div
        ref={stage}
        class="crop own-drag"
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button) return
          e.currentTarget.setPointerCapture(e.pointerId)
          if (fingers.current.size < 2) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        }}
        onPointerMove={move}
        onPointerUp={lift}
        onPointerCancel={lift}
      >
        <img src={picture.src} alt="" draggable={false} style={{ width: `${(w / side) * 100}%`, left: `${(-x / side) * 100}%`, top: `${(-y / side) * 100}%` }} />
      </div>
      <div class="crop-zoom">
        <ZoomOut size={18} aria-hidden="true" />
        <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={crop.zoom} aria-label={tr('Zoom')} onInput={(e) => setCrop(keepIn({ ...crop, zoom: Number(e.currentTarget.value) }, w, h))} />
        <ZoomIn size={18} aria-hidden="true" />
      </div>
      <p class="crop-hint muted small-text">
        {tr('Drag it to choose what shows.')} {friendsOn.value && tr('Your friends see it too.')}
      </p>
      <button class="btn btn-primary wide" onClick={() => onDone(makePhoto(picture, crop))}>
        {tr('Use this photo')}
      </button>
    </>
  )
}
