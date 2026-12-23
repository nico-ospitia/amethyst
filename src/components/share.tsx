import { Download, ImageDown, Share } from 'lucide-preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { SHARE_BACKGROUNDS } from '../lib/avatar'
import { onIPhone } from '../lib/device'
import { tr } from '../lib/i18n'
import { CARD, CARD_W, type CardData, cardBlob, drawWorkoutCard } from '../lib/share-card'
import { updateSettings } from '../lib/state'
import { compact, kgTo, weightUnit } from '../lib/units'
import { localStamp } from '../lib/util'
import { Swatches } from './avatar-editor'
import { Segmented, Sheet, toast } from './ui'

/** Whether this browser can make the share video: WebCodecs, or at least recording a canvas. */
export const canMakeVideo = () =>
  (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') ||
  (typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype)

/** Preview of the workout as an image or a short video, with Share (to other apps) and Save. */
export function ShareSheet(props: { open: boolean; onClose: () => void; data: CardData }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title={tr('Share workout')}>
      {props.open && <ShareBody data={props.data} />}
    </Sheet>
  )
}

interface Made {
  url: string
  file: File
}

type Kind = 'image' | 'video'

function ShareBody({ data: given }: { data: CardData }) {
  const [kind, setKind] = useState<Kind>('image')
  // the background, chosen here and remembered for next time
  const [bg, setBg] = useState(given.bg)
  const data = useMemo(() => ({ ...given, bg }), [given, bg])
  const [img, setImg] = useState<Made | null>(null)
  const [imgFailed, setImgFailed] = useState(false)
  const [drawing, setDrawing] = useState(true)
  const [video, setVideo] = useState<Made | null>(null)
  const [percent, setPercent] = useState(0)
  const [videoFailed, setVideoFailed] = useState(false)
  const making = useRef<AbortController | null>(null)
  const picking = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const urls = useRef<string[]>([])
  const day = localStamp(data.start).slice(0, 10)
  const made = (blob: Blob, name: string): Made => {
    const url = URL.createObjectURL(blob)
    urls.current.push(url)
    return { url, file: new File([blob], name, { type: blob.type }) }
  }

  // on close, stop making the video and free what was made
  useEffect(
    () => () => {
      making.current?.abort()
      clearTimeout(picking.current)
      urls.current.forEach((u) => URL.revokeObjectURL(u))
    },
    [],
  )

  // the image right away, and again for another background (the old one stays until the new one is ready)
  useEffect(() => {
    let alive = true
    setImgFailed(false)
    setDrawing(true)
    drawWorkoutCard(data)
      .then(cardBlob)
      .then((blob) => alive && setImg(made(blob, `amethyst-${day}.png`)))
      .catch(() => alive && setImgFailed(true))
      .finally(() => alive && setDrawing(false))
    return () => {
      alive = false
    }
  }, [bg])

  const pickBg = (color: string) => {
    clearTimeout(picking.current)
    if (color === bg) return
    // a video with the old background is thrown away; it's made again when it's asked for
    making.current?.abort()
    making.current = null
    setVideo(null)
    setPercent(0)
    setVideoFailed(false)
    setBg(color)
    void updateSettings({ shareBg: color })
  }

  // the video the first time it's asked for (it takes a few seconds)
  useEffect(() => {
    if (kind !== 'video' || making.current) return
    const stop = new AbortController()
    making.current = stop
    import('../lib/share-video')
      .then(({ makeWorkoutVideo }) => makeWorkoutVideo(data, (p) => setPercent(Math.floor(p * 100)), stop.signal))
      .then((v) => !stop.signal.aborted && setVideo(made(v.blob, `amethyst-${day}.${v.ext}`)))
      .catch((e: Error) => !stop.signal.aborted && e.name !== 'AbortError' && setVideoFailed(true))
  }, [kind, bg])

  const cur = kind === 'video' ? video : img
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  const canShare = !!cur && !!nav.canShare?.({ files: [cur.file] })
  // what an iPhone downloads goes to Files. A page can't write to Photos, only the phone's own menu can ("Save Image"),
  // and it offers that for sure when it's given the file and nothing else
  const toPhotos = canShare && onIPhone()
  const save = async () => {
    if (toPhotos)
      try {
        return await navigator.share({ files: [cur!.file] })
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    const a = document.createElement('a')
    a.href = cur!.url
    a.download = cur!.file.name
    document.body.append(a)
    a.click()
    a.remove()
  }
  const text = tr('{name}: {volume} lifted{equivalent}. Logged with Amethyst: {url}', {
    name: data.name,
    volume: `${compact(kgTo(data.volumeKg, data.units))} ${weightUnit(data.units)}`,
    equivalent: data.equivalent ? tr(', the weight of {thing}', { thing: data.equivalent.text }) : '',
    url: `https://${data.appUrl}/`,
  })
  const waiting = kind === 'video' && !video
  return (
    <div class="share">
      {canMakeVideo() && (
        <Segmented
          value={kind}
          options={[
            { value: 'image', label: tr('Image') },
            { value: 'video', label: tr('Video') },
          ]}
          onChange={setKind}
          label={tr('Share as')}
        />
      )}
      <div class="share-stage" style={{ '--shape': CARD_W / CARD[data.size].h }}>
        {kind === 'video' && video ? (
          <video class="share-preview" src={video.url} autoplay muted loop playsInline aria-label={tr('Video of the workout {name}', { name: data.name })} />
        ) : img ? (
          <img class={`share-preview ${waiting || drawing ? 'dim' : ''}`} src={img.url} alt={tr('Image of the workout {name}', { name: data.name })} />
        ) : (
          <div class="share-preview share-wait muted">{imgFailed ? tr("Couldn't make the image.") : tr('Making the image…')}</div>
        )}
        {waiting && (
          <div class="share-making" role="status">
            {videoFailed ? (
              tr("Couldn't make the video.")
            ) : (
              <>
                <span>{tr('Making the video… {percent}%', { percent })}</span>
                <div class="share-bar">
                  <i style={{ width: `${percent}%` }} />
                </div>
              </>
            )}
          </div>
        )}
      </div>
      <Swatches
        label={tr('Background')}
        value={bg}
        options={SHARE_BACKGROUNDS}
        onChange={pickBg}
        // while a color is dragged, wait until it settles: each try draws the whole picture again
        onPick={(color) => {
          clearTimeout(picking.current)
          picking.current = setTimeout(() => pickBg(color), 450)
        }}
      />
      <div class="row-gap">
        {canShare && (
          <button
            class="btn btn-primary grow"
            onClick={async () => {
              try {
                await navigator.share({ files: [cur!.file], text })
              } catch (e) {
                if ((e as Error).name !== 'AbortError') toast(kind === 'video' ? tr("Couldn't share. Save the video instead.") : tr("Couldn't share. Save the image instead."), 'error')
              }
            }}
          >
            <Share size={18} /> {tr('Share')}
          </button>
        )}
        <button
          class={`btn ${canShare ? 'btn-ghost' : 'btn-primary'} grow`}
          disabled={!cur}
          onClick={save}
        >
          {toPhotos ? (
            <>
              <ImageDown size={18} /> {tr('Save to Photos')}
            </>
          ) : (
            <>
              <Download size={18} /> {kind === 'video' ? tr('Save video') : tr('Save image')}
            </>
          )}
        </button>
      </div>
    </div>
  )
}
