import { useEffect } from 'preact/hooks'
import { lookOf } from '../lib/avatar'
import { BODY } from '../lib/flight'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { covered } from '../lib/splash'
import { settings } from '../lib/state'
import { Body3D } from './body3d'
import { useBodyNow } from './body-state-ui'
import { NO_WORK, takePicture, usePicture, useSteps } from './resting-body'

/*
 * The avatar on Home, as the body is now: what's recovering, red and swollen. It breathes and moves its weight from one
 * leg to the other (lib/stance.ts). A finger turns it, and a tap opens its own page (screens/body.tsx), with how long each
 * part will take.
 */

const open = () => go('body')

export function HomeBody() {
  const looks = useSteps(useBodyNow().looks)
  const src = usePicture(looks, true)
  const hidden = covered.value
  // on its own page it stands another way: that picture has to be there when it's tapped, and this one is first
  useEffect(() => {
    if (!src || hidden) return
    const t = setTimeout(takePicture, 1200, looks)
    return () => clearTimeout(t)
  }, [src, looks, hidden])
  return (
    <div class="home-body">
      <div class="home-figure" data-photo={BODY}>
        <Body3D alive={!hidden} work={NO_WORK} look={lookOf(settings.value)} looks={looks} label={tr('Your body today')} poster={src} onTap={open} />
      </div>
      <button class="sr-only" onClick={open}>
        {tr('Your body today')}
      </button>
    </div>
  )
}
