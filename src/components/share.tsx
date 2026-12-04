import { Download, Share } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { tr } from '../lib/i18n'
import { type CardData, cardBlob, drawWorkoutCard } from '../lib/share-card'
import { compact, kgTo, weightUnit } from '../lib/units'
import { Sheet, toast } from './ui'

/** Preview of the workout image with Share (to other apps) and Save image. */
export function ShareSheet(props: { open: boolean; onClose: () => void; data: CardData }) {
  return (
    <Sheet open={props.open} onClose={props.onClose} title={tr('Share workout')}>
      {props.open && <ShareBody data={props.data} />}
    </Sheet>
  )
}

function ShareBody({ data }: { data: CardData }) {
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    let url = ''
    drawWorkoutCard(data)
      .then(cardBlob)
      .then((blob) => {
        if (!alive) return
        url = URL.createObjectURL(blob)
        setImg({ url, blob })
      })
      .catch(() => alive && setFailed(true))
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [])
  const name = `amethyst-${new Date(data.start).toISOString().slice(0, 10)}.png`
  const file = img ? new File([img.blob], name, { type: 'image/png' }) : null
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  const canShare = !!file && !!nav.canShare?.({ files: [file] })
  const text = tr('{name}: {volume} lifted{equivalent}. Logged with Amethyst: {url}', {
    name: data.name,
    volume: `${compact(kgTo(data.volumeKg, data.units))} ${weightUnit(data.units)}`,
    equivalent: data.equivalent ? tr(', the weight of {thing}', { thing: data.equivalent.text }) : '',
    url: `https://${data.appUrl}/`,
  })
  return (
    <div class="share">
      {img ? (
        <img class="share-preview" src={img.url} alt={tr('Image of the workout {name}', { name: data.name })} />
      ) : (
        <div class="share-preview share-wait muted">{failed ? tr("Couldn't make the image.") : tr('Making the image…')}</div>
      )}
      <div class="row-gap">
        {canShare && (
          <button
            class="btn btn-primary grow"
            onClick={async () => {
              try {
                await navigator.share({ files: [file!], text })
              } catch (e) {
                if ((e as Error).name !== 'AbortError') toast(tr("Couldn't share. Save the image instead."), 'error')
              }
            }}
          >
            <Share size={18} /> {tr('Share')}
          </button>
        )}
        <button
          class={`btn ${canShare ? 'btn-ghost' : 'btn-primary'} grow`}
          disabled={!img}
          onClick={() => {
            const a = document.createElement('a')
            a.href = img!.url
            a.download = name
            document.body.append(a)
            a.click()
            a.remove()
          }}
        >
          <Download size={18} /> {tr('Save image')}
        </button>
      </div>
    </div>
  )
}
