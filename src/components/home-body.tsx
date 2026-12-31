import { lookOf } from '../lib/avatar'
import type { MuscleLooks } from '../lib/body3d'
import { BODY } from '../lib/flight'
import { tr } from '../lib/i18n'
import { go } from '../lib/router'
import { settings } from '../lib/state'
import { Body3D } from './body3d'
import { bodyOn, useBodyNow } from './body-state-ui'
import { NO_WORK, usePicture } from './resting-body'

/*
 * The avatar on Home, as the body is now: what's recovering, red and swollen. A finger turns it, and a tap opens its own
 * page (screens/body.tsx), with how long each part will take.
 */

const AS_IT_IS: MuscleLooks = { pump: new Map(), idle: new Map() }
const open = () => go('body')

export function HomeBody() {
  const { looks } = useBodyNow()
  const on = bodyOn.value
  const now = on ? looks : AS_IT_IS
  const src = usePicture(now)
  return (
    <div class="home-body">
      <div class="home-figure" data-photo={BODY}>
        <Body3D work={NO_WORK} look={lookOf(settings.value)} looks={now} label={tr('Your body today')} poster={src} onTap={on ? open : undefined} />
      </div>
      {on && (
        <button class="sr-only" onClick={open}>
          {tr('Your body today')}
        </button>
      )}
    </div>
  )
}
