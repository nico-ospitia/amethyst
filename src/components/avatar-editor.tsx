import { Check, ChevronRight, RotateCcw } from 'lucide-preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { type Avatar, HAIR_COLORS, type Look, lookOf, type Outfit, OUTFIT_COLORS, SKIN_COLORS, skinKey, type Swatch } from '../lib/avatar'
import { evenWork } from '../lib/body3d'
import { HAIR_STYLES, type HairStyle } from '../lib/hair'
import { msg, tr } from '../lib/i18n'
import { settings, updateSettings } from '../lib/state'
import { Body3D, hairThumbnails } from './body3d'
import { AvatarFace } from './face'
import { Segmented, Sheet } from './ui'

/*
 * Settings → Your body → Avatar: the 3D body's skin, what it wears and its hair. Every change shows at once on the
 * turning body at the top and is saved right away.
 */

export const HAIR_LABEL: Record<HairStyle, string> = {
  none: msg('Bald'),
  buzz: msg('Buzz cut'),
  crop: msg('Short'),
  undercut: msg('Undercut'),
  quiff: msg('Quiff'),
  slick: msg('Slicked back'),
  pixie: msg('Pixie'),
  curly: msg('Curly'),
  afro: msg('Afro'),
  mohawk: msg('Mohawk'),
  bob: msg('Bob'),
  wavy: msg('Wavy'),
  long: msg('Long'),
  braids: msg('Braids'),
  locs: msg('Dreadlocks'),
  ponytail: msg('Ponytail'),
  bun: msg('Bun'),
}

export const OUTFIT_LABEL: Record<Outfit, string> = {
  shorts: msg('Shorts'),
  tanga: msg('Thong'),
  body: msg('Bodysuit'),
}

/** An evenly, lightly trained body for the previews: neither skinny nor huge. */
const WORK = evenWork()
const AMOUNT = 0.3
const THUMB = 168

/** Head close-ups of every hairstyle, by what shows in them; the last few looks are kept while the app is open. */
const shots = new Map<string, Map<HairStyle, string>>()
const KEEP = 6
/** What a close-up shows besides the hair: the skin and the bodysuit's straps; shorts and a thong stay out of the picture. */
const shotKey = (l: Look) => `${l.sex}:${l.hairColor}:${l.outfit === 'body' ? l.outfitColor : ''}${skinKey(l)}`

/**
 * The hairstyles' close-ups for this look, filled in as they're drawn (after a short pause while a color is
 * dragged). Until a new one is ready, the one shown before stays, so the tiles never go blank.
 */
function useHairShots(look: Look, styles: readonly HairStyle[], delay: number): Map<HairStyle, string> {
  const key = shotKey(look)
  const [, redraw] = useState(0)
  const shown = useRef(new Map<HairStyle, string>())
  useEffect(() => {
    let have = shots.get(key)
    if (have && styles.every((s) => have!.has(s))) return redraw((n) => n + 1)
    const stop = new AbortController()
    const timer = setTimeout(() => {
      if (!have) {
        shots.set(key, (have = new Map()))
        while (shots.size > KEEP) shots.delete(shots.keys().next().value!)
      }
      const todo = styles.filter((s) => !have!.has(s))
      hairThumbnails(look, todo, { size: THUMB, work: WORK, amount: AMOUNT, signal: stop.signal }, (style, url) => {
        have!.set(style, url)
        redraw((n) => n + 1)
      }).catch(() => {})
    }, delay)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [key, styles.join()])
  const now = new Map(shown.current)
  shots.get(key)?.forEach((url, style) => now.set(style, url))
  shown.current = now
  return now
}

/** A row of color swatches plus one for any color. */
export function Swatches(props: { label: string; value: string; options: Swatch[]; onChange: (v: string) => void; onPick?: (v: string) => void }) {
  const custom = !props.options.some((o) => o.value === props.value)
  return (
    <div class="swatches" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === props.value}
          aria-label={tr(o.name)}
          title={tr(o.name)}
          class={`swatch ${o.value === props.value ? 'on' : ''}`}
          style={{ '--c': o.value }}
          onClick={() => props.onChange(o.value)}
        />
      ))}
      <label class={`swatch swatch-any ${custom ? 'on' : ''}`} style={custom ? { '--c': props.value } : undefined} title={tr('Any color')}>
        <input
          type="color"
          value={props.value}
          aria-label={tr('Any color')}
          // while dragging: only the preview; the choice is saved when the picker closes
          onInput={(e) => (props.onPick ?? props.onChange)(e.currentTarget.value)}
          onChange={(e) => props.onChange(e.currentTarget.value)}
        />
      </label>
    </div>
  )
}

/** The row in Settings: the avatar's head, what it wears, and a way into the editor. */
export function AvatarRow() {
  const [open, setOpen] = useState(false)
  const look = lookOf(settings.value)
  return (
    <>
      <button class="avatar-row" onClick={() => setOpen(true)}>
        <span class="avatar-face" aria-hidden="true">
          <AvatarFace />
        </span>
        <span class="grow">
          <span class="avatar-row-title">{tr('Avatar')}</span>
          <span class="muted small-text">
            {tr(HAIR_LABEL[look.hair])} · {tr(OUTFIT_LABEL[look.outfit])}
          </span>
        </span>
        <ChevronRight size={18} class="chev" aria-hidden="true" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={tr('Avatar')} full class="avatar-sheet">
        {open && <AvatarEditor />}
      </Sheet>
    </>
  )
}

function AvatarEditor() {
  const saved = lookOf(settings.value)
  // a color being dragged in the picker, shown before it's saved
  const [trying, setTrying] = useState<Partial<Avatar>>({})
  const look: Look = { ...saved, ...trying }
  const save = (patch: Partial<Avatar>) => {
    setTrying({})
    void updateSettings({ avatar: { ...settings.value.avatar, ...patch } })
  }
  const shots = useHairShots(look, HAIR_STYLES, 250)
  const isDefault = !settings.value.avatar || Object.keys(settings.value.avatar).length === 0
  return (
    <div class="avatar-editor">
      <div class="avatar-stage">
        <Body3D work={WORK} amount={AMOUNT} look={look} label={tr('Your avatar: {hair}, {outfit}', { hair: tr(HAIR_LABEL[look.hair]), outfit: tr(OUTFIT_LABEL[look.outfit]) })} />
      </div>

      <h3 class="section-label">{tr('Skin color')}</h3>
      <Swatches label={tr('Skin color')} value={look.skinColor} options={SKIN_COLORS} onChange={(skinColor) => save({ skinColor })} onPick={(skinColor) => setTrying({ skinColor })} />

      <h3 class="section-label">{tr('Outfit')}</h3>
      <Segmented label={tr('Outfit')} value={look.outfit} options={(Object.keys(OUTFIT_LABEL) as Outfit[]).map((o) => ({ value: o, label: tr(OUTFIT_LABEL[o]) }))} onChange={(outfit) => save({ outfit })} />
      <Swatches
        label={tr('Outfit color')}
        value={look.outfitColor}
        options={OUTFIT_COLORS}
        onChange={(outfitColor) => save({ outfitColor })}
        onPick={(outfitColor) => setTrying({ outfitColor })}
      />

      <h3 class="section-label">{tr('Hairstyle')}</h3>
      <div class="hair-grid" role="radiogroup" aria-label={tr('Hairstyle')}>
        {HAIR_STYLES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={look.hair === s}
            class={`hair-tile ${look.hair === s ? 'on' : ''}`}
            onClick={() => save({ hair: s })}
          >
            <span class="hair-shot" aria-hidden="true">
              {shots.get(s) && <img src={shots.get(s)} alt="" />}
              {look.hair === s && (
                <i class="hair-check">
                  <Check size={14} strokeWidth={3} />
                </i>
              )}
            </span>
            <span class="hair-name">{tr(HAIR_LABEL[s])}</span>
          </button>
        ))}
      </div>

      <h3 class="section-label">{tr('Hair color')}</h3>
      <Swatches label={tr('Hair color')} value={look.hairColor} options={HAIR_COLORS} onChange={(hairColor) => save({ hairColor })} onPick={(hairColor) => setTrying({ hairColor })} />

      {!isDefault && (
        <button
          class="btn btn-ghost wide avatar-reset"
          onClick={() => {
            setTrying({})
            void updateSettings({ avatar: undefined })
          }}
        >
          <RotateCcw size={16} /> {tr('Back to the default look')}
        </button>
      )}
    </div>
  )
}
